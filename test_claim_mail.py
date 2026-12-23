#!/usr/bin/env python3
"""The insurance claim mail: what it says, what goes with it, and the send.

insurance-claim-mail-contract.md §2 and §7. No real mailbox is ever reached:
the mail server here is a stub on 127.0.0.1 that speaks just enough SMTP for
the real smtplib to upgrade to TLS, log in, address and hand over a message, and
can be told to refuse the password, refuse an address, refuse the size, leave
STARTTLS out of its reply, or say nothing at all. Its certificate is a throwaway
made for 127.0.0.1 in a temp folder at the start of the run and deleted at the
end; the sending side trusts it through `claim_mail.tls_context` and still
checks it, host name included.
Every address is under `.example`, which cannot be delivered anywhere, and the
password is a placeholder, not a credential.

What this file holds, each because it is the promise the feature makes:

  * The mail is the UI spec's §6 template, line for line, and the preview and
    the send are the same text (one renderer).
  * The licence goes only when ticked; a photo is attached, never linked; a URL
    that is not this server's own is never fetched.
  * One press is one mail, and two presses are still one mail.
  * Nothing is written as sent unless the mail server accepted it, and every way
    it can refuse comes back as its own code.
  * The password is in no answer and no log line, and never crosses an
    unencrypted connection: no STARTTLS, no login.

Every check was broken on purpose and seen to go red (mutations listed in the
build report).

    /usr/bin/python3 test_claim_mail.py
"""
import atexit
import base64
import calendar
import contextlib
import email
import email.policy
import io
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL", "SMTP_HOST", "SMTP_PORT", "SMTP_USER",
          "SMTP_PASS", "CLAIM_MAIL_FROM", "CLAIM_MAIL_CC", "CLAIM_MAIL_MAX_MB"):
    os.environ.pop(k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sync_server as S  # noqa: E402
import claim_mail as M  # noqa: E402

fails = []
PLACEHOLDER_PASS = "not-a-real-password"
LOG = io.StringIO()


def check(name, cond, got=None):
    print(("  ok  " if cond else " FAIL ") + name + ("" if cond or got is None else "   got: %s" % (got,)))
    if not cond:
        fails.append(name)


# ------------------------------------------------------------------ a throwaway certificate

CERT_DIR = tempfile.mkdtemp(prefix="claim-mail-tls-")
atexit.register(shutil.rmtree, CERT_DIR, True)
CERT, KEY = os.path.join(CERT_DIR, "cert.pem"), os.path.join(CERT_DIR, "key.pem")


def make_cert():
    """A self-signed certificate for 127.0.0.1, valid one day: the openssl command, else the cryptography
    package. Made fresh each run, never committed: it is a test fixture, not a key of anybody's."""
    try:
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", KEY, "-out", CERT,
                        "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
        return
    except Exception:
        pass
    import datetime
    import ipaddress
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "127.0.0.1")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(minutes=5))
            .not_valid_after(now + datetime.timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
            .sign(key, hashes.SHA256()))
    with open(KEY, "wb") as f:
        f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                  serialization.NoEncryption()))
    with open(CERT, "wb") as f:
        f.write(cert.public_bytes(serialization.Encoding.PEM))


make_cert()
SERVER_TLS = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
SERVER_TLS.load_cert_chain(CERT, KEY)


def trusting_context():
    """What the sender uses in this file: the default context (certificate and host name checked) that also
    trusts the throwaway certificate above, and nothing else differs."""
    ctx = ssl.create_default_context()
    ctx.load_verify_locations(CERT)
    return ctx


M.tls_context = trusting_context

# ------------------------------------------------------------------ a stub mail server

class StubSMTP:
    """Enough of RFC 5321 for smtplib: EHLO, STARTTLS, AUTH PLAIN, MAIL, RCPT, DATA, RSET, QUIT."""

    def __init__(self):
        self.password = PLACEHOLDER_PASS
        self.offer_tls = True         # STARTTLS in the EHLO reply
        self.plain_auths = 0          # AUTH lines that arrived over an unencrypted connection
        self.sessions = []            # per connection, the envelope commands in order: ("RCPT", addr), ("DATA",) ...
        self.refuse = set()          # RCPT addresses answered 550
        self.data_reply = "250 2.0.0 queued"
        self.silent = False          # accept the connection and never speak
        self.data_delay = 0.0
        self.messages = []
        self.logins = []
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(16)
        self.port = self.sock.getsockname()[1]
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self):
        while True:
            conn, _ = self.sock.accept()
            threading.Thread(target=self._one, args=(conn,), daemon=True).start()

    def _one(self, conn):
        io_ = {"conn": conn, "f": conn.makefile("rb"), "tls": False}

        def say(line):
            io_["conn"].sendall((line + "\r\n").encode())
        try:
            if self.silent:
                time.sleep(3)
                return
            say("220 stub.example ESMTP")
            rcpts, sender = [], None
            log = []
            self.sessions.append(log)
            while True:
                f = io_["f"]
                raw = f.readline()
                if not raw:
                    return
                line = raw.decode().rstrip("\r\n")
                cmd = line.upper()
                if cmd.startswith(("EHLO", "HELO")):
                    say("250-stub.example")
                    if self.offer_tls and not io_["tls"]:
                        say("250-STARTTLS")
                    say("250-AUTH PLAIN LOGIN")
                    say("250 SIZE 100000000")
                elif cmd == "STARTTLS" and self.offer_tls and not io_["tls"]:
                    say("220 2.0.0 ready to start TLS")
                    io_["conn"] = SERVER_TLS.wrap_socket(io_["conn"], server_side=True)
                    io_["f"] = io_["conn"].makefile("rb")
                    io_["tls"] = True
                    rcpts, sender = [], None
                elif cmd.startswith("AUTH PLAIN"):
                    if not io_["tls"]:
                        self.plain_auths += 1
                    parts = line.split(" ", 2)
                    blob = parts[2] if len(parts) > 2 else None
                    if blob is None:
                        say("334 ")
                        blob = io_["f"].readline().decode().strip()
                    _, user, pw = base64.b64decode(blob).decode().split("\0")
                    self.logins.append(user)
                    say("235 2.7.0 ok" if pw == self.password else "535 5.7.8 Authentication credentials invalid")
                elif cmd.startswith("MAIL FROM"):
                    sender, rcpts = line.split(":", 1)[1].strip(" <>").split(">")[0], []
                    say("250 ok")
                elif cmd.startswith("RCPT TO"):
                    addr = line.split(":", 1)[1].strip().strip("<>").split(">")[0]
                    log.append(("RCPT", addr))
                    if addr in self.refuse:
                        say("550 5.1.1 no such user")
                    else:
                        rcpts.append(addr)
                        say("250 ok")
                elif cmd == "DATA":
                    log.append(("DATA",))
                    say("354 go ahead")
                    body = []
                    while True:
                        ln = io_["f"].readline()
                        if ln in (b".\r\n", b".\n", b""):
                            break
                        body.append(ln[1:] if ln.startswith(b"..") else ln)
                    time.sleep(self.data_delay)
                    if self.data_reply.startswith("250"):
                        self.messages.append({"from": sender, "rcpts": list(rcpts), "raw": b"".join(body)})
                    say(self.data_reply)
                elif cmd == "RSET":
                    log.append(("RSET",))
                    rcpts = []
                    say("250 ok")
                elif cmd == "NOOP":
                    say("250 ok")
                elif cmd == "QUIT":
                    say("221 bye")
                    return
                else:
                    say("502 not implemented")
        except Exception:
            pass
        finally:
            try:
                io_["conn"].close()
            except Exception:
                pass


stub = StubSMTP()


def mail_env(on=True, **extra):
    for k in ("SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "CLAIM_MAIL_FROM", "CLAIM_MAIL_CC",
              "CLAIM_MAIL_MAX_MB"):
        os.environ.pop(k, None)
    if on:
        os.environ.update({"SMTP_HOST": "127.0.0.1", "SMTP_PORT": str(stub.port), "SMTP_USER": "claims-bot",
                           "SMTP_PASS": PLACEHOLDER_PASS, "CLAIM_MAIL_FROM": "claims@garage.example",
                           "CLAIM_MAIL_CC": "office@garage.example"})
    os.environ.update({k: str(v) for k, v in extra.items()})


# ------------------------------------------------------------------ fixtures

def pic(tag, n=300):
    return "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + tag.encode() + b"\0" * n).decode()


# 4 Dec 2026, 23:40 in India is 18:10 UTC.
ACC = calendar.timegm((2026, 12, 4, 18, 10, 0)) * 1000
GARAGE = {"key": "garage", "name": "Test Garage", "biz": "Test Travels",
          "insurers": [{"id": "ins-1", "name": "Example General Insurance", "email": "claims@insurer.example",
                        "cc": ["agent@broker.example"], "hours": 24},
                       {"id": "ins-2", "name": "No Address Co", "email": "", "cc": [], "hours": None}],
          "policyInsurer": {"POL/123/456": "ins-1"}}
BUS = {"id": "bus-1", "regNo": "RJ14PA1234", "company": "Volvo", "model": "9600", "chassis": "CH123",
       "engine": "EN456",
       "docs": [{"type": "Insurance", "number": "POL/OLD", "expiry": "2026-03-31"},
                {"type": "Insurance", "number": "pol/123/456", "expiry": "2027-03-31", "photo": pic("paper")},
                {"type": "insurance", "number": "REMOVED-1", "expiry": "2030-01-01", "removedAt": 1}]}
DRIVER = {"id": "d1", "name": "Ramesh Kumar",
          "docs": {"license": {"number": "RJ14 20200012345", "expiry": "2028-05-31",
                               "photo": pic("licF"), "photoBack": pic("licB")}}}
INC = {"id": "inc-1", "driverId": "d1", "busId": "bus-1", "type": "accident",
       "note": "Hit the divider while avoiding a truck.", "cost": 4000, "at": ACC,
       "photos": [pic("dmg1"), pic("dmg2")]}

EXPECTED_BODY = """Dear Sir or Madam,

We are writing to tell you of an accident involving a vehicle insured with you.

Policy number: pol/123/456
Insured: Test Travels
Vehicle: RJ14PA1234, Volvo 9600
Chassis number: CH123
Engine number: EN456

Date and time of the accident: 4 Dec 2026, 23:40
Place: NH 48 near Shahpura, towards Jaipur

Driver: Ramesh Kumar
Driving licence: RJ14 20200012345, valid to 31 May 2028

What happened:
Hit the divider while avoiding a truck.

Attached: Damage photo 1, Damage photo 2, Insurance paper

Please send us the claim number, and tell us if you need any further documents.
We have not attached the vehicle's RC.

Supervisor One
Test Travels
"""
LATER = ACC + 86400000


def build(inc=None, claim=None, draft=None, bus=BUS, driver=DRIVER, garage=GARAGE, now=LATER):
    return M.build(inc or INC, claim or {}, draft or {}, bus, driver, garage, "Supervisor One", now,
                   company_cc=["office@garage.example"])


print("The mail, line for line (UI spec §6)")
p, i = build(draft={"place": "NH 48 near Shahpura, towards Jaipur"})
check("the subject", p["subject"] == "Claim intimation: RJ14PA1234, accident on 4 Dec 2026, policy pol/123/456")
check("the body is the template exactly", p["body"] == EXPECTED_BODY)
if p["body"] != EXPECTED_BODY:
    print(p["body"])
check("nothing stops it", p["stoppers"] == [])
check("to the linked insurer, with its agent copied", p["to"] == "claims@insurer.example" and p["cc"] == ["agent@broker.example"])
check("the company copy is said to exist, not shown", p["companyCopy"] is True and "office@garage.example" not in json.dumps(p))
check("the insurer's window, not 48", p["windowHours"] == 24)
check("the paper in force: the one that runs out last, the removed one skipped",
      p["policy"] == {"number": "pol/123/456", "expiry": "2027-03-31"})
check("no link of any kind in the body", "http" not in p["body"] and "data:" not in p["body"])
check("no photo source in the preview", "base64" not in json.dumps(p))

print("\nThe Insurance paper is the policy's document (insurance-tracker-owner-answers.md 3)")
HX = "0123456789abcdef" * 2
DOC, OLD_DOC = "/uploads/%s.pdf" % HX, "/uploads/%s.jpg" % HX[::-1]


def term(expiry, number="POL-123-456", **kw):
    return dict({"id": "po-bus-1-" + expiry, "kind": "policy", "busId": "bus-1", "number": number,
                 "numberKey": M.norm_policy(number), "expiry": expiry, "pdf": []}, **kw)


PAPER_NOW = BUS["docs"][1]
NUM = PAPER_NOW["number"]
check("the document on the record that runs out on the paper's day",
      M.policy_document(PAPER_NOW, [term("2028-03-31", NUM, pdf=[OLD_DOC]), term("2027-03-31", NUM, pdf=[DOC])]) == DOC)
check("no record for that day: the same number's latest",
      M.policy_document(PAPER_NOW, [term("2026-03-31", NUM, pdf=[OLD_DOC]), term("2027-03-30", NUM, pdf=[DOC])]) == DOC)
check("another policy's document is never sent", M.policy_document(PAPER_NOW, [term("2027-03-31", "OTHER/9", pdf=[DOC])]) == PAPER_NOW["photo"])
check("the off-road and in-hand marks are no policy", M.policy_document(PAPER_NOW, [term("2027-03-31", NUM, kind="off", pdf=[DOC])]) == PAPER_NOW["photo"])
check("no document on the record: the paper's own old photo", M.policy_document(PAPER_NOW, [term("2027-03-31", NUM)]) == PAPER_NOW["photo"])
check("neither: nothing", M.policy_document({"number": NUM, "expiry": "2027-03-31"}, [term("2027-03-31", NUM)]) is None
      and M.policy_document(None, [term("2027-03-31", NUM, pdf=[DOC])]) is None)
pd, idoc = M.build(INC, {}, {}, dict(BUS, docs=[{"type": "Insurance", "number": NUM, "expiry": "2027-03-31"}]), DRIVER, GARAGE,
                   "Supervisor One", LATER, policies=[term("2027-03-31", NUM, pdf=[DOC])])
check("held, ticked and named in the mail", [(a["held"], a["ticked"]) for a in pd["attachments"] if a["key"] == "paper"] == [(True, True)]
      and "Attached: Damage photo 1, Damage photo 2, Insurance paper" in pd["body"])
check("its address is not in the preview", HX not in json.dumps(pd) and [i["src"] for i in idoc["items"] if i["key"] == "paper"] == [DOC])

print("\nThe policy an accident falls under: the one in force on its own day (the same cases as test_v2_claimrules.js 6.1e)")
for case in json.load(open(os.path.join(HERE, "test_claim_terms.json"), encoding="utf-8")):
    got = M.policy_on({"id": "b1", "docs": case["docs"]}, [r for r in case["policies"] if not r.get("_deleted")], case["day"])
    got = got and {k: got.get(k) for k in ("number", "expiry", "begins", "doc")}
    check(case["what"], got == case["want"], got)
TWO = {"id": "bus-1", "regNo": "RJ14PA1234", "docs": [{"type": "Insurance", "number": "pol/2", "expiry": "2027-12-10"}]}
OLD_NEW = [term("2026-12-10", "pol/1", start="2025-12-11", pdf=[OLD_DOC]), term("2027-12-10", "pol/2", start="2026-12-11", pdf=[DOC])]
G2 = dict(GARAGE, insurers=[dict(GARAGE["insurers"][0], id="ins-old", name="Old Insurer", email="claims@old.example"),
                            dict(GARAGE["insurers"][0], id="ins-new", name="New Insurer", email="claims@new.example")],
          policyInsurer={M.norm_policy("pol/1"): "ins-old", M.norm_policy("pol/2"): "ins-new"})
pt, it2 = M.build(INC, {}, {}, TWO, DRIVER, G2, "Supervisor One", LATER, policies=OLD_NEW)
check("the mail quotes the old policy, goes to its insurer and carries its document",
      pt["policy"]["number"] == "pol/1" and "policy pol/1" in pt["subject"] and "Policy number: pol/1" in pt["body"] and pt["to"] == "claims@old.example"
      and [i["src"] for i in it2["items"] if i["key"] == "paper"] == [OLD_DOC] and pt["warnings"] == [] and pt["stoppers"] == [], pt["policy"])
pb, _ = M.build(INC, {}, {}, TWO, DRIVER, G2, "Supervisor One", LATER, policies=OLD_NEW[1:])
check("the one before not recorded: said, and it does not stop Send",
      pb["warnings"] == [{"code": "policy_not_begun", "start": "2026-12-11", "accidentDate": "2026-12-04"}] and pb["stoppers"] == [], pb["warnings"])
pm, _ = M.build(INC, {}, {"accidentAt": ACC + 10 * 86400000}, TWO, DRIVER, G2, "Supervisor One", LATER + 10 * 86400000, policies=OLD_NEW)
check("the day put right on the claim moves it to the new policy", pm["policy"]["number"] == "pol/2" and pm["to"] == "claims@new.example")

print("\nThe licence goes only when ticked (owner's answer 7)")
lic = [a for a in p["attachments"] if a["kind"].startswith("lic")]
check("both licence sides are held and unticked by default", len(lic) == 2 and all(a["held"] and not a["ticked"] for a in lic))
check("...and are not named in the mail", "licence, front" not in p["body"])
p2, _ = build(draft={"attach": {"licFront": True, "inc:1": False}})
check("ticked, the front goes and is named", "Driving licence, front" in p2["body"] and "Driving licence, back" not in p2["body"])
check("an unticked damage photo is left out", "Attached: Damage photo 1, Insurance paper, Driving licence, front" in p2["body"])
check("ticking changes the digest", p2["digest"] != p["digest"])

print("\nWhat is missing is said, never dropped")
bare_driver = {"id": "d1", "name": "Ramesh Kumar"}
p3, _ = build(inc=dict(INC, photos=[], note=""), driver=bare_driver,
              bus=dict(BUS, company="", model="", chassis="", docs=[{"type": "Insurance", "number": "pol/123/456"}]))
check("no licence on file", "Driving licence: not on our file" in p3["body"])
check("no note: details to follow", "What happened:\nDetails to follow by phone." in p3["body"])
check("no place: not given", "Place: not given" in p3["body"])
check("no make, no chassis", "Vehicle: RJ14PA1234, make not recorded" in p3["body"] and "Chassis number: not recorded" in p3["body"])
check("nothing attached", "Attached: nothing" in p3["body"])
check("an item the app does not hold is listed, unheld", any(a["kind"] == "paper" and not a["held"] for a in p3["attachments"]))
p4, _ = build(claim={"note": "From the claim"}, draft={"note": ""})
check("a draft's empty note is its own text, not the incident's", "Details to follow by phone." in p4["body"])
p5, _ = build(claim={"note": "Written on the claim"})
check("the claim's note wins over the incident's", "Written on the claim" in p5["body"])
v1inc = dict(INC, photo=pic("v1"))
p6, _ = build(inc=v1inc)
check("v1's single photo is damage photo 1, then v2's", [a["key"] for a in p6["attachments"][:3]] == ["inc:0", "inc:1", "inc:2"]
      and "Damage photo 3" in p6["body"])

print("\nWhat stops Send, in the UI's order")
codes = lambda pr: [s["code"] for s in pr["stoppers"]]  # noqa: E731
check("no bus", codes(build(inc=dict(INC, busId=None), bus=None)[0])[:1] == ["no_bus"])
check("no paper", "no_paper" in codes(build(bus=dict(BUS, docs=[]))[0]))
check("no policy number", "no_policy_number" in codes(build(bus=dict(BUS, docs=[{"type": "Insurance", "expiry": "2027-01-01"}]))[0]))
check("no insurers at all", "no_insurers" in codes(build(garage={"key": "garage"})[0]))
check("not linked", codes(build(garage=dict(GARAGE, policyInsurer={}))[0]) == ["no_insurer"])
check("linked to a removed insurer reads as not linked",
      codes(build(garage=dict(GARAGE, policyInsurer={"POL/123/456": "ins-gone"}))[0]) == ["no_insurer"])
check("no address", codes(build(garage=dict(GARAGE, policyInsurer={"POL/123/456": "ins-2"}))[0]) == ["no_address"])
check("an accident later than now", "accident_in_future" in codes(build(now=ACC - 3600000)[0]))
check("thirteen damage photos", "too_many_photos" in codes(build(draft={"photos": [pic(str(n)) for n in range(11)]})[0]))
exp, _ = build(bus=dict(BUS, docs=[{"type": "Insurance", "number": "pol/123/456", "expiry": "2026-11-03"}]))
check("a policy that ran out before the accident warns, and does not stop",
      exp["warnings"] == [{"code": "policy_expired", "expiry": "2026-11-03", "accidentDate": "2026-12-04"}] and exp["stoppers"] == [])

print("\nAttachments come from this server's storage only (contract §7.3)")
asked = []
try:
    M.load_attachment("https://evil.example/x.jpg", "https://pub.r2.example", "", None,
                      http_get=lambda u, t: asked.append(u) or (b"x", "image/jpeg"))
    refused = False
except M.NotOurs:
    refused = True
check("a foreign URL is refused...", refused)
check("...without being fetched", asked == [])
try:
    M.load_attachment("https://pub.r2.example.evil.example/x.jpg", "https://pub.r2.example", "", None,
                      http_get=lambda u, t: asked.append(u) or (b"x", "image/jpeg"))
    refused = False
except M.NotOurs:
    refused = True
check("a host that only starts with ours is refused too", refused and asked == [])
data, mime = M.load_attachment("https://pub.r2.example/abc.jpg", "https://pub.r2.example", "", None,
                               http_get=lambda u, t: (b"JPEGBYTES", "image/jpeg"))
check("our photo store's URL is fetched", data == b"JPEGBYTES" and mime == "image/jpeg")
data, mime = M.load_attachment(pic("x", 3), "", "", None)
check("an inline picture is decoded from the record", data.startswith(b"\xff\xd8\xff") and mime == "image/jpeg")
files = [{"key": "a", "name": "A", "data": b"0" * 600000}, {"key": "b", "name": "B", "data": b"0" * 600000},
         {"key": "c", "name": "C", "data": b"0" * 10}]
over = M.over_limit(files, 1)
check("the size check names what will not fit, as mailed (base64)", [o["name"] for o in over] == ["B"])

# ------------------------------------------------------------------ the routes

OWNER = S.create_user("Owner One", "owner", "4821")
SUP = S.create_user("Supervisor One", "supervisor", "4822")
STORE = S.create_user("Store One", "store", "4823")
OFFICE = S.create_user("Office One", "office", "4824")


def put(store, rid, data):
    r = S.push([{"store": store, "id": rid, "updatedAt": S.now_ms(), "data": data}], OWNER)
    assert r["applied"] == 1, r


def stored(store, rid):
    c = S.db()
    row = c.execute("SELECT data FROM records WHERE store=? AND id=?", (store, rid)).fetchone()
    c.close()
    return json.loads(row[0]) if row else None


NOW_ACC = S.now_ms() - 2 * 3600000
put("meta", "garage", dict(GARAGE))
put("buses", "bus-1", dict(BUS))
put("drivers", "d1", dict(DRIVER))
for n in range(1, 12):
    put("incidents", "inc-%d" % n, dict(INC, id="inc-%d" % n, at=NOW_ACC))
DRAFT = {"place": "NH 48 near Shahpura, towards Jaipur"}


AUTO = object()


def send(actor, iid, draft=None, digest=AUTO):
    """A press, as the sheet makes it: by default after the preview of the same draft, with its digest."""
    if digest is AUTO:
        digest = preview(actor, iid, draft)[1].get("digest")
    with contextlib.redirect_stdout(LOG):
        st, body = S.claim_send(actor, {"incidentId": iid, "draft": draft if draft is not None else DRAFT,
                                        "digest": digest})
    LOG.write(json.dumps(body))
    return st, body


def preview(actor, iid, draft=None):
    with contextlib.redirect_stdout(LOG):
        st, body = S.claim_preview(actor, {"incidentId": iid, "draft": draft if draft is not None else DRAFT})
    LOG.write(json.dumps(body))
    return st, body


print("\nWho reaches the routes")
check("a storekeeper's preview is refused", preview(STORE, "inc-1")[1].get("code") == "no_permission")
check("an office send is refused 403", send(OFFICE, "inc-1")[0] == 403)
check("no session, 401", S.claim_send(None, {})[0] == 401)
check("no incident id, 400", send(SUP, "")[1].get("code") == "bad_request")
check("a draft over its limit, 400", send(SUP, "inc-1", {"place": "x" * 201})[1].get("code") == "bad_request")

print("\nMail not set up")
mail_env(False)
st, pv = preview(SUP, "inc-1")
check("the preview still works, and says mail is not set", st == 200 and pv["mailSet"] is False and pv["state"] == "draft")
check("a supervisor may send", pv["maySend"] is True)
st, body = send(SUP, "inc-1", digest=pv["digest"])
check("Send is refused 503 mail_not_set", st == 503 and body["code"] == "mail_not_set")
check("...and nothing is written as sent", not (stored("claims", "cl-inc-1") or {}).get("sentAt"))

print("\nOne press, one mail")
mail_env(True)
st, pv = preview(SUP, "inc-1")
before = len(stub.messages)
st, body = send(SUP, "inc-1", digest=pv["digest"])
check("sent: 200, not already", st == 200 and body.get("sent") and body.get("already") is False)
check("the stub received exactly one mail", len(stub.messages) == before + 1)
m = stub.messages[-1]
msg = email.message_from_bytes(m["raw"], policy=email.policy.default)
check("from the company address", msg["From"] == "claims@garage.example" and m["from"] == "claims@garage.example")
check("to the insurer", msg["To"] == "claims@insurer.example")
check("copied to the agent and the company mailbox", msg["Cc"] == "agent@broker.example, office@garage.example"
      and sorted(m["rcpts"]) == sorted(["claims@insurer.example", "agent@broker.example", "office@garage.example"]))
check("the subject is the preview's", msg["Subject"] == pv["subject"])
check("...and is on the Subject line itself, not folded before its first word",
      ("\r\nSubject: " + pv["subject"] + "\r\n").encode() in m["raw"])
text = msg.get_body(preferencelist=("plain",)).get_content()
check("the body is the preview's, byte for byte", text.replace("\r\n", "\n") == pv["body"])
names = [a.get_filename() for a in msg.iter_attachments()]
check("three files attached, the licence not among them",
      names == ["damage-photo-1.jpg", "damage-photo-2.jpg", "insurance-paper.jpg"])
check("the attachments are the photos' bytes", [a.get_content()[:8] for a in msg.iter_attachments()][0].startswith(b"\xff\xd8\xff"))
check("logged in with the configured user", stub.logins[-1] == "claims-bot")
cl = stored("claims", "cl-inc-1")
check("written as sent, by the server", cl.get("sentAt") and cl["sentBy"] == SUP["id"] and cl["sentByName"] == "Supervisor One")
check("with the addresses and the names of what went", cl["sentTo"] == ["claims@insurer.example"]
      and cl["sentCc"] == ["agent@broker.example", "office@garage.example"]
      and cl["sentAttached"] == ["Damage photo 1", "Damage photo 2", "Insurance paper"])
check("and the body as sent", cl["sentBody"] == pv["body"] and cl["sentMessageId"] == msg["Message-ID"])
check("the resolved bus is on the sent claim (its door after the incident goes)", cl["busId"] == "bus-1")
st, body = send(SUP, "inc-1", digest=pv["digest"])
check("a second press: 200 already, with who sent it", st == 200 and body["already"] is True
      and body["sentByName"] == "Supervisor One")
check("...and no second mail", len(stub.messages) == before + 1)
st, again = preview(OWNER, "inc-1")
check("the preview of a sent claim shows what went", again["state"] == "sent" and again["body"] == cl["sentBody"])
page = S.pull(0, actor={"id": OFFICE["id"], "role": "office"})
check("the sent claim never reaches the office", not [r for r in page["records"] if r["store"] == "claims"])

print("\nTwo presses at the same moment")
stub.data_delay = 0.6
before = len(stub.messages)
answers = []
st, pv2 = preview(SUP, "inc-2")
# Each press carries the digest of the preview its own sender saw (the mail is signed with the sender's name).
dg = {a["id"]: preview(a, "inc-2")[1]["digest"] for a in (SUP, OWNER)}
ths = [threading.Thread(target=lambda a=a: answers.append(S.claim_send(a, {"incidentId": "inc-2", "draft": DRAFT,
                                                                             "digest": dg[a["id"]]})))
       for a in (SUP, OWNER)]
with contextlib.redirect_stdout(LOG):
    [t.start() for t in ths]
    [t.join() for t in ths]
stub.data_delay = 0.0
check("exactly one mail went", len(stub.messages) == before + 1)
codes2 = sorted((a[0], a[1].get("code") or ("already" if a[1].get("already") else "sent")) for a in answers)
check("one sent, the other told it is being sent or was sent", codes2[0] == (200, "sent")
      and codes2[1] in ((409, "sending"), (200, "already")))
mine, _ = S._claim_lock("cl-inc-2", SUP)
check("the lock is released afterwards", mine is not None)
if mine:
    S._claim_unlock("cl-inc-2", mine)

print("\nWhat the person saw is what goes")
st, pv3 = preview(SUP, "inc-3")
put("buses", "bus-1", dict(BUS, chassis="CH999"))
before = len(stub.messages)
st, body = send(SUP, "inc-3", digest=pv3["digest"])
check("the bus changed after the preview: 409 preview_changed", st == 409 and body["code"] == "preview_changed")
check("...with the new preview to draw", "CH999" in body["preview"]["body"])
check("...and nothing sent", len(stub.messages) == before and not stored("claims", "cl-inc-3"))
st, body = send(SUP, "inc-3", digest=None)
check("a send with no digest: 409 preview_changed with the mail to show (review finding 3)",
      st == 409 and body["code"] == "preview_changed" and body["preview"]["digest"] and "CH999" in body["preview"]["body"])
st, body = send(SUP, "inc-3", digest="")
check("...an empty digest is no digest, and nothing was sent either time",
      st == 409 and body["code"] == "preview_changed" and len(stub.messages) == before and not stored("claims", "cl-inc-3"))
st, body = send(SUP, "inc-3", digest=body["preview"]["digest"])
check("the press after it, with the digest of what was shown, sends", st == 200 and body.get("sent") is True)

print("\nA mail that went but was not recorded is never sent again (review finding 2)")
S.CLAIM_RECORD_WAIT_S = 0
_put_sent = S._claim_put_sent
tries = []


def flaky(fail_n):
    def put_sent(cid, sent):
        tries.append(cid)
        if len(tries) <= fail_n:
            raise RuntimeError("database blip")
        return _put_sent(cid, sent)
    return put_sent


for w in ("inc-w1", "inc-w2"):
    put("incidents", w, dict(INC, id=w, at=NOW_ACC))
S._claim_put_sent = flaky(2)
before = len(stub.messages)
st, body = send(SUP, "inc-w1", digest=preview(SUP, "inc-w1")[1]["digest"])
S._claim_put_sent = _put_sent
check("the record write failed twice and was tried again: sent and recorded",
      st == 200 and body.get("sent") and len(tries) == 3 and (stored("claims", "cl-inc-w1") or {}).get("sentAt"))
del tries[:]
S._claim_put_sent = flaky(99)
before = len(stub.messages)
st, body = send(SUP, "inc-w2", digest=preview(SUP, "inc-w2")[1]["digest"])
check("every try failed: 500 sent_not_recorded, naming the address it went to",
      st == 500 and body.get("code") == "sent_not_recorded" and body.get("address") == "claims@insurer.example"
      and len(stub.messages) == before + 1 and len(tries) == S.CLAIM_RECORD_TRIES)
st, pvw = preview(OWNER, "inc-w2")
check("the next preview says it went and was not saved, with nothing to send",
      st == 200 and (pvw.get("wentNotRecorded") or {}).get("to") == "claims@insurer.example" and pvw.get("digest") == "")
_ttl = S.CLAIM_LOCK_TTL_MS
S.CLAIM_LOCK_TTL_MS = -1          # every lock is now older than its time
st, body = send(OWNER, "inc-w2", digest="anything")
check("long after the lock's ten minutes, a press is still refused: no second mail",
      st == 409 and body.get("code") == "sent_not_recorded" and len(stub.messages) == before + 1)
mine, held = S._claim_lock("cl-inc-w2", OWNER)
check("...and the marker is not taken over as a stale lock", mine is None and held.get("went") is True)
S.CLAIM_LOCK_TTL_MS = _ttl
S._claim_put_sent = _put_sent
st, body = send(OWNER, "inc-w2", digest="anything")
cl = stored("claims", "cl-inc-w2") or {}
check("once the database answers, the claim is recorded from the marker: 200 already, by who sent it",
      st == 200 and body.get("already") is True and body.get("sentByName") == "Supervisor One"
      and cl.get("sentAt") and cl.get("sentBy") == SUP["id"] and len(stub.messages) == before + 1)
mine, _ = S._claim_lock("cl-inc-w2", OWNER)
check("...and the marker is gone with it", mine is not None)
if mine:
    S._claim_unlock("cl-inc-w2", mine)

print("\nEvery way the mail server refuses, and nothing written as sent")


def refused(iid, code, setup, undo):
    setup()
    before = len(stub.messages)
    try:
        st, body = send(SUP, iid)
    finally:
        undo()
    ok = body.get("code") == code and len(stub.messages) == before \
        and not (stored("claims", "cl-" + iid) or {}).get("sentAt")
    return ok, st, body


logins_before, plain_before = len(stub.logins), stub.plain_auths
ok, st, body = refused("inc-4", "smtp_no_tls", lambda: setattr(stub, "offer_tls", False),
                       lambda: setattr(stub, "offer_tls", True))
check("no STARTTLS in the server's reply: smtp_no_tls, 502", ok and st == 502)
check("...refused before the login: no AUTH reached the server, in the clear or at all",
      len(stub.logins) == logins_before and stub.plain_auths == plain_before)
ok, st, body = refused("inc-4", "smtp_no_tls", lambda: setattr(M, "tls_context", ssl.create_default_context),
                       lambda: setattr(M, "tls_context", trusting_context))
check("a certificate nobody vouches for: smtp_no_tls, and no login (the certificate is checked)",
      ok and len(stub.logins) == logins_before)


class Fake465:
    """smtplib's shape, to see which door port 465 takes. Nothing is connected."""
    seen = []

    class SMTP_SSL:
        def __init__(self, host, port, timeout=None, context=None):
            Fake465.seen.append(("ssl", context is not None and context.verify_mode == ssl.CERT_REQUIRED
                                 and context.check_hostname))

        def login(self, user, pw):
            Fake465.seen.append(("login",))

        does_esmtp = True

        def ehlo_or_helo_if_needed(self):
            pass

        def has_extn(self, name):
            return False

        def mail(self, sender, opts=()):
            return 250, b"ok"

        def rcpt(self, addr):
            return 250, b"ok"

        def data(self, flat):
            return 250, b"queued"

        def rset(self):
            pass

        def quit(self):
            pass

    class SMTP:
        def __init__(self, *a, **k):
            Fake465.seen.append(("plain",))
            raise OSError("port 465 must not open a plain connection")


cfg465 = M.config({"SMTP_HOST": "mail.example", "SMTP_PORT": "465", "SMTP_USER": "u", "SMTP_PASS": "p",
                   "CLAIM_MAIL_FROM": "claims@garage.example"})
try:
    M.send(cfg465, M.make_message(cfg465, "a@b.example", [], "S", "B", []), "a@b.example", ["a@b.example"],
           smtp_module=Fake465)
except M.ClaimRefusal:
    pass
check("port 465 is TLS from the first byte, certificate checked, then the login",
      Fake465.seen == [("ssl", True), ("login",)])
ok, st, body = refused("inc-4", "smtp_auth", lambda: setattr(stub, "password", "other"),
                       lambda: setattr(stub, "password", PLACEHOLDER_PASS))
check("wrong password: smtp_auth, 502", ok and st == 502)
check("...and the lock was released: the next press sends", send(SUP, "inc-4")[1].get("sent") is True)
stub.refuse.add("claims@insurer.example")
before = len(stub.messages)
st, body = send(SUP, "inc-5")
stub.refuse.clear()
check("the insurer's address refused: smtp_address, naming it", st == 502 and body.get("code") == "smtp_address"
      and body.get("address") == "claims@insurer.example")
check("...nothing written as sent, and no copy went either: no mail at all (review finding 4)",
      not (stored("claims", "cl-inc-5") or {}).get("sentAt") and len(stub.messages) == before)
env = stub.sessions[-1]
check("...the insurer was asked first, and refused, the envelope was reset before any copy address or DATA",
      env[:2] == [("RCPT", "claims@insurer.example"), ("RSET",)]
      and not [x for x in env if x == ("DATA",) or (x[0] == "RCPT" and x[1] != "claims@insurer.example")])
stub.refuse.update({"claims@insurer.example", "agent@broker.example", "office@garage.example"})
ok, st, body = refused("inc-5", "smtp_address", lambda: None, stub.refuse.clear)
check("every address refused: smtp_address, and no mail at all", ok)
ok, st, body = refused("inc-6", "smtp_too_large", lambda: setattr(stub, "data_reply", "552 5.3.4 Message size exceeds fixed limit"),
                       lambda: setattr(stub, "data_reply", "250 2.0.0 queued"))
check("552 on the data: smtp_too_large", ok)
closed = socket.socket()
closed.bind(("127.0.0.1", 0))
dead_port = closed.getsockname()[1]
closed.close()
ok, st, body = refused("inc-7", "smtp_unreachable", lambda: os.environ.update(SMTP_PORT=str(dead_port)),
                       lambda: os.environ.update(SMTP_PORT=str(stub.port)))
check("nothing listening: smtp_unreachable, 504", ok and st == 504)
_t = M.SMTP_TIMEOUT_S
M.SMTP_TIMEOUT_S = 1
ok, st, body = refused("inc-7", "smtp_unreachable", lambda: setattr(stub, "silent", True), lambda: setattr(stub, "silent", False))
M.SMTP_TIMEOUT_S = _t
check("a server that never answers: smtp_unreachable after the timeout", ok)
stub.refuse.add("agent@broker.example")
st, body = send(SUP, "inc-7")
stub.refuse.clear()
check("only a copy address refused: the mail went, and the refusal is recorded",
      body.get("sent") and stored("claims", "cl-inc-7")["sentRefused"] == ["agent@broker.example"])

print("\nToo large, refused by name before anything goes (UI §13.1)")
mail_env(True, CLAIM_MAIL_MAX_MB="0.0006")
before = len(stub.messages)
st, body = send(SUP, "inc-8")
mail_env(True)
check("413 too_large with the limit", st == 413 and body["code"] == "too_large" and body["limitMb"] == 0.0006)
check("...naming each item that will not fit", [x["name"] for x in body["items"]] == ["Damage photo 2", "Insurance paper"])
check("...and nothing sent or written", len(stub.messages) == before and not stored("claims", "cl-inc-8"))

print("\nA photo that is not on this server is never fetched")
fetched = []
S.CLAIM_HTTP_GET = lambda u, t: fetched.append(u) or (b"\xff\xd8\xffR2", "image/jpeg")
st, body = send(SUP, "inc-9", dict(DRAFT, photos=["https://evil.example/steal.jpg"]))
check("422 photo_not_on_server, naming it", st == 422 and body["items"] == [{"key": "cl:0", "name": "Damage photo 3"}])
check("...and the address was never asked", fetched == [])
_r2 = (S._USE_R2, S.R2_PUBLIC_URL)
S._USE_R2, S.R2_PUBLIC_URL = True, "https://pub.r2.example"
st, body = send(SUP, "inc-9", dict(DRAFT, photos=["https://pub.r2.example/0123.jpg"]))
check("our photo store's URL is fetched server-side and attached", body.get("sent") and fetched == ["https://pub.r2.example/0123.jpg"])
att = [a.get_content() for a in email.message_from_bytes(stub.messages[-1]["raw"], policy=email.policy.default).iter_attachments()]
check("...as a file, not a link", b"\xff\xd8\xffR2" in att and "pub.r2.example" not in stub.messages[-1]["raw"].decode("latin-1"))


def boom(u, t):
    raise OSError("timed out")


S.CLAIM_HTTP_GET = boom
st, body = send(SUP, "inc-10", dict(DRAFT, photos=["https://pub.r2.example/0456.jpg"]))
check("the photo store not answering: 502 attachment_unreachable", st == 502 and body["code"] == "attachment_unreachable")
S._USE_R2, S.R2_PUBLIC_URL = _r2
S.CLAIM_HTTP_GET = None

print("\nThe policy's PDF goes with the claim")
_pdf, _hex = b"%PDF-1.4 the policy", "a1" * 16
os.makedirs(S.UPLOADS, exist_ok=True)
with open(os.path.join(S.UPLOADS, _hex + ".pdf"), "wb") as f:
    f.write(_pdf)
put("buses", "bus_d", dict(BUS, id="bus_d", docs=[{"type": "Insurance", "number": "pol/123/456", "expiry": "2027-03-31"}]))
put("incidents", "inc-doc", dict(INC, id="inc-doc", busId="bus_d", photos=[]))
_term = {"kind": "policy", "number": "pol/123/456", "numberKey": M.norm_policy("pol/123/456"), "expiry": "2027-03-31"}
# An underscore in LIKE matches any letter: another bus's record must not be read as this one's.
put("policies", "po-busXd-2027-03-31", dict(_term, id="po-busXd-2027-03-31", busId="busXd", pdf=["/uploads/%s.pdf" % ("b2" * 16)]))
st, pvd = preview(SUP, "inc-doc")
check("another bus's policy is not this one's", [a["held"] for a in pvd["attachments"] if a["key"] == "paper"] == [False])
put("policies", "po-bus_d-2027-03-31", dict(_term, id="po-bus_d-2027-03-31", busId="bus_d", pdf=["/uploads/%s.pdf" % _hex]))
st, body = send(SUP, "inc-doc")
check("sent", st == 200 and body.get("sent"))
_files = list(email.message_from_bytes(stub.messages[-1]["raw"], policy=email.policy.default).iter_attachments())
check("one file, the PDF, as a PDF, byte for byte",
      [(a.get_filename(), a.get_content_type(), a.get_content()) for a in _files] == [("insurance-paper.pdf", "application/pdf", _pdf)])
put("incidents", "inc-doc2", dict(INC, id="inc-doc2", busId="bus_d"))
st, body = send(SUP, "inc-doc2", dict(DRAFT, attach={"paper": False}))
check("unticked, it stays here", body.get("sent") and "insurance-paper" not in stub.messages[-1]["raw"].decode("latin-1"))

print("\nThe incident's own state")
put("claims", "cl-inc-11", {"id": "cl-inc-11", "incidentId": "inc-11", "toldOtherWayAt": S.now_ms() - 1000,
                             "toldHow": "phone"})
check("told another way: 409, nothing sent", send(SUP, "inc-11")[1].get("code") == "told_other_way")
check("not on the server yet: 404", send(SUP, "inc-nope")[1].get("code") == "incident_not_on_server")
put("incidents", "inc-s", dict(INC, id="inc-s", type="scratch", at=NOW_ACC))
check("not an accident: 409", send(SUP, "inc-s")[1].get("code") == "not_an_accident")
put("incidents", "inc-d", dict(INC, id="inc-d", at=NOW_ACC, _deleted=True))
check("deleted: 410 incident_gone", send(SUP, "inc-d")[0] == 410)
put("incidents", "inc-nb", dict(INC, id="inc-nb", busId=None, at=NOW_ACC))
st, body = send(SUP, "inc-nb")
check("a stopper refuses with its code and the full list", st == 409 and body["code"] == "no_bus"
      and body["stoppers"][0]["code"] == "no_bus")
st, body = send(SUP, "inc-nb", {"busId": "bus-1"})
check("the bus chosen on the claim clears it", body.get("sent") is True and stored("claims", "cl-inc-nb")["busId"] == "bus-1")

print("\nA crafted value is a clean refusal, never a crash (review finding 5)")
check("an address with a newline after it is not an address", M.is_address("a@b.example\n") is False
      and M.is_address("a@b.example\r\n") is False and M.is_address("a@b.example") is True)
check("...so the insurer list refuses a copy address carrying one",
      M.insurers_problem([{"id": "x", "name": "X", "email": "x@y.example", "cc": ["c@d.example\n"]}]) is not None)
crafted = "data:image/png\r\nBcc: spy@evil.example;base64," + base64.b64encode(b"\x89PNG....").decode()
data, mime = M.load_attachment(crafted, "", "", None)
check("a data: URL's media type with a line break in it is not passed on", mime == "application/octet-stream")
# The two values the review crafted, written past the push guard straight into the database, as a forged row would be.
c = S.db()
g = json.loads(c.execute("SELECT data FROM records WHERE store='meta' AND id='garage'").fetchone()[0])
g["insurers"][0]["cc"] = ["agent@broker.example\n"]
c.execute("UPDATE records SET data=? WHERE store='meta' AND id='garage'", (json.dumps(g),))
c.commit()
c.close()
put("incidents", "inc-x1", dict(INC, id="inc-x1", at=NOW_ACC))
try:
    st, body = send(SUP, "inc-x1", dict(DRAFT, photos=[crafted]))
    crashed = None
except Exception as e:
    st, body, crashed = 0, {}, type(e).__name__
check("a stored copy address with a newline: the send answers, no crash (" + str(crashed) + ")",
      crashed is None and st in (200, 400))
m = stub.messages[-1] if st == 200 else None
check("...the crafted address and the crafted header are in no envelope or header",
      st != 200 or ("spy@evil.example" not in m["raw"].decode("latin-1").split("\r\n\r\n", 1)[0]
                    and all("\n" not in r for r in m["rcpts"])))
put("meta", "garage", dict(GARAGE))
_mk = M.make_message


def bad_header(*a, **k):
    raise M.BadValue("copy addresses")


M.make_message = bad_header
put("incidents", "inc-x2", dict(INC, id="inc-x2", at=NOW_ACC))
try:
    st, body = send(SUP, "inc-x2")
    crashed = None
except Exception as e:
    st, body, crashed = 0, {}, type(e).__name__
M.make_message = _mk
check("a value the mail cannot carry: 400 bad_request naming the field, not a 500 (" + str(crashed) + ")",
      crashed is None and st == 400 and body.get("code") == "bad_request" and body.get("field") == "copy addresses"
      and not (stored("claims", "cl-inc-x2") or {}).get("sentAt"))
mine, _ = S._claim_lock("cl-inc-x2", SUP)
check("...and the lock was released", mine is not None)
if mine:
    S._claim_unlock("cl-inc-x2", mine)

print("\nOver HTTP, and /health")
srv = S.ThreadingHTTPServer(("127.0.0.1", 0), S.Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = "http://127.0.0.1:%d" % srv.server_address[1]


def http(method, path, body=None, token=None):
    req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers=dict({"Content-Type": "application/json"},
                                              **({"Authorization": "Bearer " + token} if token else {})))
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


with contextlib.redirect_stdout(LOG):
    store_tok = S.do_login(STORE["id"], "4823")["token"]
    sup_tok = S.do_login(SUP["id"], "4822")["token"]
    a = http("POST", "/claim/send", {"incidentId": "inc-1"}, store_tok)
    b = http("POST", "/v1/claim/preview", {"incidentId": "inc-1"}, sup_tok)
    c401 = http("POST", "/claim/preview", {"incidentId": "inc-1"})
    h_on = http("GET", "/health")
    mail_env(False)
    h_off = http("GET", "/health")
check("POST /claim/send as a storekeeper: 403 no_permission", a[0] == 403 and a[1].get("code") == "no_permission")
check("POST /v1/claim/preview as a supervisor: 200", b[0] == 200 and b[1].get("ok") is True)
check("no token: 401 with a code", c401[0] == 401 and c401[1].get("code") == "unauthorized")
check("/health says mailSet true when configured", h_on[1].get("mailSet") is True and h_on[1].get("mailMaxMb") == 20)
check("...and false when not", h_off[1].get("mailSet") is False)
check("/health carries no mail host, user or address", not any(x in json.dumps(h_on[1]) for x in
                                                              ("claims-bot", "garage.example", "127.0.0.1:%d" % stub.port)))
srv.shutdown()

print("\nThe password is in no answer and no log line")
check("in this whole run, no login crossed an unencrypted connection", stub.plain_auths == 0 and len(stub.logins) > 5)
check("never in what the routes returned or printed", PLACEHOLDER_PASS not in LOG.getvalue())
check("never in a stored claim", PLACEHOLDER_PASS not in json.dumps([stored("claims", "cl-inc-%d" % n) for n in range(1, 12)]))

print("\nRESULT: " + ("ALL PASS" if not fails else "%d FAILED -> %s" % (len(fails), fails)))
sys.exit(1 if fails else 0)
