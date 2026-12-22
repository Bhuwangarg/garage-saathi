#!/usr/bin/env python3
"""The server keeps which sendings a record has taken, beside the record, and says so only to whose they are.

A phone whose push got no answer sends again what its person has made of the record since, and only the server knows
what it took (contract 4.7, "Sent again"; test_sync_sendings.js has the whole road, with the phones). For that a
record of the paired stores (4.7) keeps the last sending of each page of the app that wrote it, in the column
`records.heard`. What must hold here:

  - a table from before the column gets it at the server's next start, its rows as they were; a table that has it is
    never altered again (ALTER waits for whoever reads the table, and everybody else waits behind it), on Postgres
    for two seconds at most; and a server that cannot add it still takes every push, judged by `base` and `touched`;
  - the list is not in the record: no field of it, no new stamp and no new rev when a sending changed nothing;
  - it is one entry a page, the latest sixteen; a pull tells a person of their own and nobody else's, and says null
    when one of theirs may have been forgotten;
  - one person's sending is not another's, whatever the page is called;
  - on a store judged by its stamp, which sends none of this, the last stamp a person sent the record as it stands under:
    a request of theirs from before it, landing behind it, is the older one;
  - a `sending` not as v2/db.js writes it is no sending: the record is judged by its pair, and nothing is kept.

    /usr/bin/python3 test_sendings_heard.py
"""
import json
import os
import sqlite3
import sys
import tempfile
import types

os.environ["DB_PATH"] = tempfile.mktemp(suffix=".db")
os.environ.pop("ENABLE_DEMO_SEED", None)
for _k in ("DATABASE_URL", "TURSO_URL", "TURSO_DATABASE_URL"):
    os.environ.pop(_k, None)
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import sync_server as S  # noqa: E402

FAILS = []
OWNER, SUP, SUP2 = ({"id": "u-own", "role": "owner"}, {"id": "u-sup", "role": "supervisor"},
                    {"id": "u-sup2", "role": "supervisor"})
CARD = {"id": "j1", "busId": "b1", "problem": "Clutch", "priority": "normal", "status": "open", "remark": "", "closedBy": None}


def check(label, cond, detail=""):
    print("  %s  %s" % ("ok " if cond else "FAIL", label))
    if not cond:
        if detail:
            print("        " + detail)
        FAILS.append(label)


def stored(rid="j1"):
    """(data, stamp, rev, the list) of a job card."""
    c = S.db()
    try:
        d, u, r, h = c.execute("SELECT data, updatedAt, rev, heard FROM records WHERE store='jobcards' AND id=?", (rid,)).fetchone()
    finally:
        c.close()
    return json.loads(d), u, r, json.loads(h) if h else None


def send(actor, page, no, change, rid="j1", touched=None, base=None, **said):
    """One push of the card as it stands with `change` on it, as sending `no` of `page`; the answer."""
    data, at, _, _ = stored(rid)
    upd = max(S.now_ms(), at + 1)
    return S.push([{"store": "jobcards", "id": rid, "data": dict(data, updatedAt=upd, **change), "updatedAt": upd,
                    "base": at if base is None else base, "touched": sorted(change) if touched is None else touched,
                    "sending": dict({"id": [page, no]}, **said)}], actor)


def told(actor, rid="j1", since=0):
    """What a pull says beside the card, `heard`, or "(left out)"; and the pull."""
    p = S.pull(since, actor=dict(actor, name=actor["id"]))
    r = [x for x in p["records"] if x["store"] == "jobcards" and x["id"] == rid]
    return (r[0].get("heard", "(left out)") if r else "(no card)"), p


print("\nA table from before the column")
old = sqlite3.connect(S.DB)
old.execute("CREATE TABLE records(store TEXT, id TEXT, data TEXT, updatedAt BIGINT, rev BIGINT, PRIMARY KEY(store, id))")
old.execute("INSERT INTO records VALUES('jobcards', 'j1', ?, 1000, 7)", (json.dumps(dict(CARD, updatedAt=1000)),))
old.commit()
old.close()
S.bootstrap()
check("the server's start adds it, and the row is as it was", S._HEARD_COL == "heard"
      and stored() == (dict(CARD, updatedAt=1000), 1000, 7, None), repr(stored()))


def start_again(conn):
    """db() on `conn` as in a server that has just started; what S._HEARD_COL came out as."""
    was = S._connect, S._SCHEMA_OK, S._HEARD_COL
    S._connect, S._SCHEMA_OK, S._HEARD_COL = lambda: conn, False, "?"
    try:
        S.db()
        return S._HEARD_COL
    finally:
        S._connect, S._SCHEMA_OK, S._HEARD_COL = was


ran = []
c = sqlite3.connect(S.DB)
c.set_trace_callback(ran.append)
check("the next start finds it and alters nothing", start_again(c) == "heard" and any("FROM records" in q for q in ran)
      and not any(q.startswith("ALTER TABLE records") for q in ran), repr(ran[:6]))
c.close()

print("\nOn Postgres")


class _Pg(S._PgConn):
    """A _PgConn that answers nothing and fails the statements it is told to, as Postgres would."""

    def __init__(self, *failing):
        self.sent, self.failing = [], list(failing)

    def execute(self, sql, params=()):
        self.sent.append(sql)
        if self.failing and sql.startswith(self.failing[0]):
            self.failing.pop(0)
            raise RuntimeError("as Postgres says")
        return types.SimpleNamespace(fetchone=lambda: None, fetchall=lambda: [])

    def commit(self):
        self.sent.append("COMMIT")


LOOK, ADD = "SELECT heard FROM records", "ALTER TABLE records"
pg = _Pg()
check("with the column there, the table is not altered", S._heard_col(pg) == "heard" and not any(q.startswith(ADD) for q in pg.sent), repr(pg.sent))
pg = _Pg(LOOK)
got = S._heard_col(pg)
at = [n for n, q in enumerate(pg.sent) if q.startswith(ADD)]
check("without it, it is added, and the wait for the table's readers is bounded in the same transaction",
      got == "heard" and len(at) == 1 and pg.sent[at[0] - 1] == "SET LOCAL lock_timeout = 2000" and pg.sent[at[0] + 1] == "COMMIT", repr(pg.sent))
check("what was open before it looked is committed first: a statement that fails takes its transaction with it", pg.sent[0] == "COMMIT", repr(pg.sent))
pg = _Pg(LOOK, ADD)
check("another container added it first: it is there", S._heard_col(pg) == "heard" and pg.sent.count("SELECT heard FROM records LIMIT 0") == 2, repr(pg.sent))
check("it cannot be added: said, and the server goes on without it", S._heard_col(_Pg(LOOK, ADD, LOOK)) == "NULL")

print("\nWhat is kept, and what is said of it")
send(SUP, "pa", 1, {"priority": "high"})
data, at1, rev1, heard = stored()
check("the record has the change and nothing of the list", data["priority"] == "high" and set(data) - set(S._META) == set(CARD), repr(data))
check("beside it: whose page, which number, the stamp it left, and that it is as it was sent", heard == [["u-sup/pa", 1, at1, True]], repr(heard))
check("a pull tells the one who sent it", told(SUP)[0] == {"pa": 1} and told(SUP)[1]["hears"] is True, repr(told(SUP)[0]))
check("and nobody else", told(SUP2)[0] == "(left out)" and told(OWNER)[0] == "(left out)", repr((told(SUP2)[0], told(OWNER)[0])))
send(SUP, "pa", 3, {"remark": "x"})
check("one entry a page: the last number", [h[:2] for h in stored()[3]] == [["u-sup/pa", 3]], repr(stored()[3]))
_, at3, rev3, _ = stored()
r = send(SUP, "pa", 2, {"priority": "low"}, base=at1)
check("one it has a later one from the same page than is taken as said, and changes nothing", r["refused"] == []
      and stored()[0]["priority"] == "high" and [h[:2] for h in stored()[3]] == [["u-sup/pa", 3]], repr((r, stored())))
r = send(SUP2, "pa", 2, {"priority": "low"})
check("another person's page of the same name is another page", r["refused"] == [] and stored()[0]["priority"] == "low"
      and [h[:2] for h in stored()[3]] == [["u-sup/pa", 3], ["u-sup2/pa", 2]], repr(stored()[3]))
_, at4, rev4, _ = stored()
r = send(SUP, "pa", 4, {}, touched=["priority"], back={"priority": ["pa", 4]})
check("a sending that leaves nothing changed is kept without a new stamp or rev: nobody is sent the record for it",
      stored()[1:3] == (at4, rev4) and ["u-sup/pa", 4] in [h[:2] for h in stored()[3]], repr(stored()))

for n in range(1, S._HEARD_KEEP + 1):
    send(OWNER, "p%02d" % n, 1, {"remark": "r%d" % n})
heard = stored()[3]
check("sixteen pages are kept, the latest", len(heard) == S._HEARD_KEEP and heard[-1][0] == "u-own/p%02d" % S._HEARD_KEEP
      and not any(h[0].startswith("u-sup") for h in heard), repr([h[0] for h in heard]))
check("somebody whose own may have been forgotten is told null: it cannot say", told(SUP)[0] is None and told(OWNER)[0]["p16"] == 1, repr(told(SUP)[0]))
r = send(SUP, "pb", 1, {"priority": "normal"}, base=at4, back={"priority": ["pa", 9]})
check("and what they put back stands: whether another value of theirs was taken is not known", r["refused"] == [] and stored()[0]["priority"] == "normal", repr(stored()[0]))

print("\nNot a sending")
_, _, _, before = stored()
for label, v in (("no id", {"was": {}}), ("not an object", [["pa", 1]]), ("a number for a page", {"id": [1, 1]}), ("no number", {"id": ["pa", "1"]}),
                 ("a number of nothing", {"id": ["pa", 0]}), ("true for a number", {"id": ["pa", True]}), ("a page name of another shape", {"id": ["u-own/pa", 1]}),
                 ("`was` a list", {"id": ["pc", 1], "was": [["pa", 1]]}), ("`back` of another shape", {"id": ["pc", 1], "back": {"priority": 1}}),
                 ("`over` of another shape", {"id": ["pc", 1], "over": {"pa": 1}})):
    want = "high" if stored()[0]["priority"] != "high" else "low"
    data, at, _, _ = stored()
    r = S.push([{"store": "jobcards", "id": "j1", "data": dict(data, updatedAt=at + 1, priority=want), "updatedAt": at + 1,
                 "base": at, "touched": ["priority"], "sending": v}], SUP)
    check("%s: judged by its base and touched, and nothing kept of it" % label, r["refused"] == [] and stored()[0]["priority"] == want
          and stored()[3] == before, repr((r, stored()[3] == before)))

print("\nA store judged by its stamp")


def part(actor, at, **change):
    """A part sent whole, stamped `at`; the answer, and the part as it then stands: (data, stamp, rev)."""
    r = S.push([{"store": "parts", "id": "p1", "data": dict(PART, updatedAt=at, **change), "updatedAt": at}], actor)
    c = S.db()
    d, u, v = c.execute("SELECT data, updatedAt, rev FROM records WHERE store='parts' AND id='p1'").fetchone()
    c.close()
    return r, json.loads(d), u, v


PART = {"id": "p1", "name": "Clutch plate", "qty": 5, "minQty": 2, "rack": "A1"}
T = S.now_ms() - 100000
_, _, _, rev0 = part(OWNER, T)
r, d, at, rev = part(OWNER, T + 80)
check("sent as it stands under a later stamp: nothing is stored, and the phone hears the stamp it keeps",
      r["same"] == [{"store": "parts", "id": "p1", "updatedAt": T}] and (at, rev) == (T, rev0), repr((r, at, rev)))
r, d, at, rev = part(OWNER, T + 50, minQty=9)
check("the same person's request from before that is the older one, whatever stamp the record keeps", d["minQty"] == 2
      and [(x["id"], x["reason"], x["server"]["updatedAt"]) for x in r["refused"]] == [("p1", "stale", T)], repr((r, d)))
p = [x for x in S.pull(0, actor=dict(OWNER, name="u-own"))["records"] if x["store"] == "parts"]
check("a pull does not speak of it", len(p) == 1 and "heard" not in p[0], repr(p))
r, d, at, rev = part(SUP, T + 40, rack="B2")
check("somebody else's from before it lands", r["refused"] == [] and (d["rack"], at) == ("B2", T + 40), repr((r, d, at)))
r, d, at, rev = part(OWNER, T + 50, minQty=9)
check("...and the older one is still the older one behind that", d["minQty"] == 2 and [x["reason"] for x in r["refused"]] == ["stale"], repr((r, d)))
r, d, at, rev = part(OWNER, T + 81, minQty=7, rack="B2")
check("what they change next lands", r["refused"] == [] and (d["minQty"], at) == (7, T + 81), repr((r, d, at)))

print("\nA server that cannot add the column")
shut = sqlite3.connect(":memory:")
shut.execute("CREATE TABLE records(store TEXT, id TEXT, data TEXT, updatedAt BIGINT, rev BIGINT, PRIMARY KEY(store, id))")
shut.execute("INSERT INTO records VALUES('jobcards', 'j1', ?, 1000, 7)", (json.dumps(dict(CARD, updatedAt=1000)),))
shut.commit()
shut.set_authorizer(lambda what, *a: sqlite3.SQLITE_DENY if what == sqlite3.SQLITE_ALTER_TABLE else sqlite3.SQLITE_OK)


class _Kept:
    """The one connection, kept open: db() is called for every push and pull, and each closes what it was given."""

    def __getattr__(self, name):
        return (lambda: shut.commit()) if name == "close" else getattr(shut, name)


was = S._connect, S._SCHEMA_OK, S._HEARD_COL, S._HEARD_AT
S._connect, S._SCHEMA_OK = lambda: _Kept(), False
try:
    r = S.push([{"store": "jobcards", "id": "j1", "data": dict(CARD, updatedAt=2000, priority="high"), "updatedAt": 2000,
                 "base": 1000, "touched": ["priority"], "sending": {"id": ["pa", 1]}}], SUP)
    p = S.pull(0, actor=dict(SUP, name="u-sup"))
    card = [x for x in p["records"] if x["store"] == "jobcards"]
    check("takes the push and answers the pull, and does not claim to know", S._HEARD_COL == "NULL" and r["refused"] == [] and len(card) == 1
          and card[0]["data"]["priority"] == "high" and "heard" not in card[0] and p["hears"] is False, repr((S._HEARD_COL, r, p.get("hears"))))

    # It looked once, when it started, and never again: for as long as that container lived it knew no sending, beside
    # containers that did (review of 22 Dec, SRV-4). Here whoever held the table has let it go.
    looked = []
    shut.set_authorizer(lambda what, *a: sqlite3.SQLITE_OK)
    shut.set_trace_callback(lambda q: looked.append(q) if q.startswith(("SELECT heard", "ALTER TABLE records")) else None)

    def one_more(t, **changed):
        return S.push([{"store": "jobcards", "id": "j1", "data": dict(CARD, updatedAt=t, **changed), "updatedAt": t,
                        "base": 2000, "touched": sorted(changed), "sending": {"id": ["pa", t]}}], SUP)
    r = one_more(3000, remark="a")
    check("within the minute it does not look again", r["refused"] == [] and looked == [] and S._HEARD_COL == "NULL", repr((looked, r)))
    S._HEARD_AT -= 61
    r = one_more(4000, remark="b")
    p = S.pull(0, actor=dict(SUP, name="u-sup"))
    check("a push a minute later looks, adds it, and this container knows its sendings from then on",
          r["refused"] == [] and S._HEARD_COL == "heard" and any(q.startswith("ALTER TABLE records") for q in looked) and p["hears"] is True
          and shut.execute("SELECT heard FROM records WHERE id='j1'").fetchone()[0] is not None, repr((looked, r, S._HEARD_COL)))
    del looked[:]
    S._HEARD_AT -= 61
    one_more(5000, remark="c")
    check("and looks no more", looked == [], repr(looked))
finally:
    S._connect, S._SCHEMA_OK, S._HEARD_COL, S._HEARD_AT = was

print("\nRESULT: " + ("ALL PASS" if not FAILS else "%d FAILED -> %s" % (len(FAILS), FAILS)))
sys.exit(1 if FAILS else 0)
