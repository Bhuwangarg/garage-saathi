/* Who may write what, as the server says it: sync_server.py may_write(role, store), asked in a Python of its own. Not a
 * check (no `test_` prefix). For the suites that hold what a sheet offers a role against what the server takes from it
 * (test_next_counter.js, test_next_floor.js): a list of roles copied into a suite would go on agreeing with the sheet
 * after the server had changed.
 *
 *   const server = require('./next_server_roles.js')(['parts', 'audits', 'ledger', 'jobcards']);
 *   server.roles                          the eight roles
 *   server.takes('mechanic', ['parts'])   true when the server takes every one of these stores from that role
 *
 * No database is opened: may_write() is the table and nothing else. A store the server does not know is a mistake in the
 * suite that asks, and throws. */
'use strict';
const { execFileSync } = require('child_process');
const os = require('os');
const path = require('path');

const ASK = `
import json, sys
import sync_server as S
roles, stores = sorted(S.v2_perms.ALL_ROLES), json.loads(sys.argv[1])
unknown = [s for s in stores if s not in S.WRITE_ROLES]
if unknown: raise SystemExit("the server has no store " + ", ".join(unknown))
print(json.dumps({"roles": roles, "takes": {s: [r for r in roles if S.may_write(r, s)] for s in stores}}))
`;

module.exports = function serverRoles(stores) {
  const env = Object.assign({}, process.env, { DB_PATH: path.join(os.tmpdir(), 'next-roles-never-opened.db'), PYTHONDONTWRITEBYTECODE: '1' });
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'].forEach((k) => { delete env[k]; });
  const t = JSON.parse(execFileSync('python3', ['-c', ASK, JSON.stringify(stores)], { cwd: __dirname, env, encoding: 'utf8' }));
  return {
    roles: t.roles,
    takes(role, asked) {
      return asked.every((s) => { if (!t.takes[s]) throw new Error('ask for ' + s + ' first'); return t.takes[s].indexOf(role) >= 0; });
    }
  };
};
