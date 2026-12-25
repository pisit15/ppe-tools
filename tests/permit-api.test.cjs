// Runs the real route handler against a real (in-memory) PostgreSQL through the local fixture.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./permit-helpers.cjs');
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:4329';
const { NextRequest } = require('next/server');
const { startFixture } = require('./chemical-db-fixture.cjs');
const fixtureOptions = require('./permit-fixture.cjs');
const route = load('src/app/api/permit/[...path]/route.ts');
const { issueToolsSession } = load('src/lib/toolsSession.ts');

let fixture;
const cookies = {};
async function row(table, username) { return (await fixture.db.query(`select * from ${table} where username=$1`, [username])).rows[0]; }
before(async () => {
  fixture = await startFixture(4329, fixtureOptions);
  await fixture.db.query("insert into tools_users(id,username,password,company_id,company_name,display_name) values ('cccccccc-1111-4111-8111-111111111111','permit-tools','x','amt','AMT','บัญชีทีมทดสอบ')");
  cookies.admin = issueToolsSession(await row('admin_accounts', 'audit-admin'), 'admin_accounts');
  cookies.owner = issueToolsSession(await row('company_users', 'permit-owner'), 'company_users');
});
after(async () => { fixture.server.close(); await fixture.db.close(); });
async function call(who, method, resource, body, company = 'amt') {
  const [path, query] = resource.split('?');
  const request = new NextRequest(`https://tools.eashe.org/api/permit/${path}?company_id=${company}${query ? '&' + query : ''}`, {
    method,
    headers: { cookie: `ea_tools_session=${cookies[who]}`, host: 'tools.eashe.org', ...(body ? { 'content-type': 'application/json', origin: 'https://tools.eashe.org' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const response = await route[method](request, { params: Promise.resolve({ path: path.split('/') }) });
  return { status: response.status, body: await response.json() };
}

test('signers can be added from every account table with the id type that table really uses', async () => {
  const staff = (await call('admin', 'GET', 'members')).body.data;
  const company = staff.find(s => s.key.startsWith('company_users:') && s.name === 'audit-amt');
  const admin = staff.find(s => s.key.startsWith('admin_accounts:'));
  const tools = staff.find(s => s.key.startsWith('tools_users:'));
  assert.match(company.key, /^company_users:\d+$/);
  assert.match(admin.key, /^admin_accounts:\d+$/);
  assert.match(tools.key, /^tools_users:[0-9a-f-]{36}$/);
  for (const account of [company, admin, tools]) {
    const added = await call('admin', 'POST', 'members', { actor_key: account.key, role: 'project_manager' });
    assert.equal(added.status, 201, JSON.stringify(added.body));
  }
  assert.equal((await call('admin', 'POST', 'members', { actor_key: company.key, role: 'project_manager' })).status, 409);
  const directory = (await call('admin', 'GET', 'directory')).body.data;
  assert.equal(directory.filter(d => d.role === 'project_manager').length, 3);
  assert.equal((await call('admin', 'DELETE', 'members', { actor_key: company.key, role: 'project_manager' })).status, 200);
  assert.equal((await call('admin', 'GET', 'directory')).body.data.filter(d => d.role === 'project_manager').length, 2);
});

test('signer keys that no account table can hold are refused before the database is asked', async () => {
  for (const key of ['company_users:0', 'company_users:1 or 1=1', 'company_users:99999999999', 'company_users:cccccccc-1111-4111-8111-111111111111', 'tools_users:12', 'wp_contractors:12', 'constructor:1', '12', ''])
    assert.equal((await call('admin', 'POST', 'members', { actor_key: key, role: 'safety' })).status, 400, key);
  const other = (await call('admin', 'GET', 'members', undefined, 'aab')).body.data.find(s => s.name === 'audit-aab');
  assert.equal((await call('admin', 'POST', 'members', { actor_key: other.key, role: 'safety' })).status, 400, 'account of another company');
  assert.equal((await call('owner', 'POST', 'members', { actor_key: 'company_users:101', role: 'safety' })).status, 403, 'only managers');
});
