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

const { permitRow, codeOf, turnOf, waited } = load('src/lib/permit/board.ts');
const { permitIssues } = load('src/lib/permit/readiness.ts');
const { addDays, at, bkkDay } = load('src/lib/permit/time.ts');

let fixture;
const cookies = {}, permitCookies = {};
const { PDFDocument } = require('pdf-lib');
const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jmV8AAAAASUVORK5CYII=';
const today = bkkDay(Date.now()), tomorrow = addDays(today, 1);
async function row(table, username) { return (await fixture.db.query(`select * from ${table} where username=$1`, [username])).rows[0]; }
before(async () => {
  fixture = await startFixture(4329, fixtureOptions);
  await fixture.db.query("insert into tools_users(id,username,password,company_id,company_name,display_name) values ('cccccccc-1111-4111-8111-111111111111','permit-tools','x','amt','AMT','บัญชีทีมทดสอบ')");
  cookies.admin = issueToolsSession(await row('admin_accounts', 'audit-admin'), 'admin_accounts');
  cookies.owner = issueToolsSession(await row('company_users', 'permit-owner'), 'company_users');
  cookies.safety = issueToolsSession(await row('company_users', 'permit-safety'), 'company_users');
});
after(async () => { fixture.server.close(); await fixture.db.close(); });
async function raw(who, method, resource, { body, company = 'amt', headers = {} } = {}) {
  const [path, query] = resource.split('?');
  const cookie = permitCookies[who] ? `ea_permit_session=${permitCookies[who]}` : cookies[who] ? `ea_tools_session=${cookies[who]}` : '';
  return route[method](new NextRequest(`https://tools.eashe.org/api/permit/${path}?company_id=${company}${query ? '&' + query : ''}`, { method, headers: { ...(cookie ? { cookie } : {}), host: 'tools.eashe.org', ...(body ? { 'content-type': 'application/json', origin: 'https://tools.eashe.org' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ path: path.split('/') }) });
}
async function call(who, method, resource, body, company = 'amt') {
  const response = await raw(who, method, resource, { body, company });
  const permitCookie = response.cookies.get('ea_permit_session')?.value;
  return { status: response.status, body: await response.json(), permitCookie };
}
async function ok(...args) { const r = await call(...args); assert.ok(r.status < 300, `${args.slice(0, 3).join(' ')} ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; }
async function requester(who, type, org) {
  const made = await ok('admin', 'POST', 'contractors', { requester_type: type, display_name: `ผู้ขอ ${who}`, ...(type === 'employee' ? { department: org } : { contractor_name: org }), starts_at: new Date(Date.now() - 60000).toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString() });
  permitCookies[who] = (await call(who, 'POST', 'session', { username: made.data.username, password: made.password })).permitCookie;
  assert.ok(permitCookies[who]);
  return made;
}
/** A complete general request; answers can be changed per test. */
function generalAnswers(t) {
  const a = {};
  for (const f of t.config.fields) a[f.id] = f.id.startsWith('hazard_') ? 'no' : f.kind === 'choice' ? '' : f.id === 'equipment' ? 'สว่าน' : '';
  a.hazard_slip = 'yes';
  for (const f of t.config.fields) if (f.id.startsWith('control_slip_')) a[f.id] = f.id === 'control_slip_tidy' ? 'yes' : 'no';
  return a;
}
function job(general, over = {}) {
  return { title: 'ซ่อมรอยรั่วหลังคา', location: '', spot: 'แนวเสา C4', detail: 'เปลี่ยนแผ่น 2 แผ่น', contractorName: '', phone: '0810000000', workers: 'สมาน หัวหน้างาน\nวิชัย ช่าง', workerCount: 2,
    startsAt: new Date(Date.now() - 60000).toISOString(), endsAt: new Date(Date.now() + 2 * 3600000).toISOString(), fireImpact: 'ไม่กระทบ', project: false,
    forms: [{ template: { id: general.id }, answers: generalAnswers(general) }], approvers: {}, attachments: [], ...over };
}
async function act(who, permit, action, extra = {}) { return (await ok(who, 'POST', `permits/${permit.id}`, { version: permit.version, action, signature, confirm: true, note: 'ตรวจแล้ว', ...extra })).data; }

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

let general, height, areas;
test('a company is set up: forms, areas from the visitor list, and requester accounts made by the system', async () => {
  await ok('admin', 'POST', 'templates', { action: 'import_v2' });
  const templates = (await ok('admin', 'GET', 'templates')).data;
  general = templates.find(t => t.code === 'AHS-003'); height = templates.find(t => t.code === 'AHS-004');
  for (const t of [general, height]) await ok('admin', 'PATCH', 'templates', { id: t.id, active: true, confirm: true });

  const before = await ok('admin', 'GET', 'locations');
  assert.deepEqual(before.suggested, ['FB01 ชั้น 1', 'FB01 ชั้น 2', 'อาคาร UT', 'อาคาร Warehouse ใหม่', 'ESS'], 'the catch-all "other" is not an area');
  const signers = { area_owner: 'company_users:101', safety: 'company_users:102' };
  assert.equal((await call('admin', 'POST', 'locations', { names: before.suggested, area_owner: 'company_users:102', safety: 'company_users:102' })).status, 400, 'owner without the role');
  areas = (await ok('admin', 'POST', 'locations', { names: before.suggested, ...signers })).data;
  assert.equal(areas.length, 5);
  assert.equal((await call('admin', 'POST', 'locations', { name: 'ESS', ...signers })).status, 409);
  assert.deepEqual((await ok('admin', 'GET', 'locations')).suggested, []);
  assert.equal((await ok('safety', 'GET', 'locations')).suggested, undefined, 'only managers see the suggestions');
  // Owners can be changed afterwards, for one area or many.
  await ok('admin', 'POST', 'members', { actor_key: 'tools_users:cccccccc-1111-4111-8111-111111111111', role: 'area_owner' });
  const moved = await ok('admin', 'PATCH', 'locations', { ids: [areas[2].id, areas[4].id], area_owner: 'tools_users:cccccccc-1111-4111-8111-111111111111' });
  assert.equal(moved.data.length, 2);
  await ok('admin', 'POST', 'members', { actor_key: 'company_users:102', role: 'area_owner' });
  assert.equal((await call('admin', 'PATCH', 'locations', { id: areas[0].id, area_owner: 'company_users:102' })).status, 400, 'owner and safety must differ');
  await ok('admin', 'DELETE', 'members', { actor_key: 'company_users:102', role: 'area_owner' });
  assert.equal((await call('safety', 'PATCH', 'locations', { id: areas[0].id, active: false })).status, 403);

  const first = await requester('fmt', 'employee', 'Facility Maintenance'), second = await requester('roof', 'contractor', 'บริษัท หลังคาดี จำกัด');
  assert.equal(first.data.username, 'amt-req01'); assert.equal(second.data.username, 'amt-req02');
  assert.match(first.password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.equal(JSON.stringify((await ok('admin', 'GET', 'contractors')).data).includes(first.password), false, 'the password is shown once');
  // A forgotten password: the new one works and old sessions end.
  const reset = await ok('admin', 'PATCH', 'contractors', { id: first.data.id, reset: true });
  assert.equal((await call('fmt', 'GET', 'session')).status, 401);
  const old = permitCookies.fmt; delete permitCookies.fmt; cookies.fmt = '';
  permitCookies.fmt = (await call('fmt', 'POST', 'session', { username: 'amt-req01', password: reset.password })).permitCookie;
  assert.notEqual(permitCookies.fmt, old);
  const renewed = (await ok('admin', 'PATCH', 'contractors', { id: first.data.id, days: 30 })).data;
  assert.ok(Date.parse(renewed.expires_at) > Date.now() + 29 * 86400000);
  assert.equal((await call('admin', 'PATCH', 'contractors', { id: first.data.id, days: 4000 })).status, 400);
});

test('an unfinished draft is saved, stays private, and cannot be sent until everything is answered', async () => {
  const empty = job(general, { title: 'งานที่ยังกรอกไม่เสร็จ', detail: '', phone: '', workers: '', workerCount: undefined, fireImpact: '', forms: [{ template: { id: general.id }, answers: {} }] });
  const draft = (await ok('fmt', 'POST', 'permits', { data: empty })).data;
  assert.equal(draft.status, 'draft'); assert.equal(draft.permit_no, null);
  assert.equal(draft.data.contractorName, 'Facility Maintenance', 'a department asks for itself unless it names the contractor');
  const refused = await call('fmt', 'POST', `permits/${draft.id}`, { version: 1, action: 'submit', signature, confirm: true });
  assert.equal(refused.status, 400); assert.match(refused.body.error, /ยังส่งไม่ได้ ขาด: พื้นที่, รายละเอียดงาน/);
  // Same list on the form: everything at once, each with the place to fix it.
  const missing = permitIssues(draft.data).map(i => i.label);
  for (const label of ['พื้นที่', 'รายละเอียดงาน', 'ผลต่อระบบดับเพลิง', 'เบอร์ติดต่อ', 'รายชื่อผู้ปฏิบัติงาน', 'เครื่องมือที่ใช้', 'ยืนยันอันตรายอีก 14 ข้อ']) assert.ok(missing.includes(label), label);
  assert.equal((await call('fmt', 'POST', 'permits', { data: { ...empty, endsAt: 'soon' } })).status, 400, 'even a draft needs a real time range');
  assert.equal((await ok('fmt', 'GET', `board?day=${today}`)).data.length, 1);
  assert.equal((await ok('admin', 'GET', `board?day=${today}`)).data.length, 0, 'nobody else sees an unsent draft');
  assert.equal((await ok('admin', 'GET', 'permits')).total, 0);
  // Discarded drafts disappear for good.
  await act('fmt', draft, 'cancel', { note: 'ทิ้งร่าง' });
  assert.equal((await ok('fmt', 'GET', 'permits')).total, 0);
});

let sent;
test('a request gets its number when sent, goes to the owners of the area, and the board says whose turn it is', async () => {
  const file = { id: crypto.randomUUID(), name: 'JSA.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64') };
  let p = (await ok('fmt', 'POST', 'permits', { data: job(general, { locationId: areas[3].id, contractorName: 'บริษัท หลังคาดี จำกัด', attachments: [file] }) })).data;
  assert.equal(p.data.contractorName, 'บริษัท หลังคาดี จำกัด', 'a department can request for the contractor it hired');
  assert.equal(p.data.location, 'อาคาร Warehouse ใหม่'); assert.equal(p.data.spot, 'แนวเสา C4');
  assert.deepEqual(p.data.approvers, { area_owner: 'company_users:101', safety: 'company_users:102' });
  assert.equal(p.data.attachments[0].data, '', 'the form is not sent its own files back'); assert.equal(p.data.attachments[0].id, file.id);
  // Saving again without the file content keeps the stored file.
  p = (await ok('fmt', 'PUT', `permits/${p.id}`, { version: p.version, data: { ...p.data, title: 'ซ่อมรอยรั่วหลังคา แนว C4' } })).data;
  assert.equal((await ok('fmt', 'GET', `permits/${p.id}`)).data.data.attachments[0].data, file.data);
  assert.equal((await call('fmt', 'PUT', `permits/${p.id}`, { version: p.version, data: { ...p.data, attachments: [{ ...file, id: crypto.randomUUID(), data: '' }] } })).status, 400);
  sent = await act('fmt', p, 'submit');
  assert.match(sent.permit_no, new RegExp(`^WP-${today.slice(2, 4)}${today.slice(5, 7)}-001$`));

  const [row] = (await ok('admin', 'GET', `board?day=${today}`)).data;
  assert.deepEqual(row, JSON.parse(JSON.stringify(permitRow(sent))), 'the database row and permitRow() agree');
  const names = Object.fromEntries((await ok('admin', 'GET', 'directory')).data.map(m => [m.actor_key, m.display_name]));
  const nameOf = key => names[key] || '';
  assert.equal(codeOf(row, Date.now()), 'wait');
  assert.deepEqual(turnOf(row, Date.now(), nameOf), { key: 'company_users:101', name: 'เจ้าของพื้นที่ทดสอบ', role: 'area_owner', todo: 'อนุมัติ' });
  assert.ok(waited(row, Date.now() + 600000) >= 600000);
  let q = await act('owner', sent, 'approve');
  assert.equal(turnOf(permitRow(q), Date.now(), nameOf).name, 'จป. ทดสอบ');
  q = await act('safety', q, 'approve');
  assert.equal(turnOf(permitRow(q), Date.now(), nameOf).todo, 'เปิดงาน');
  assert.equal(codeOf(permitRow(q), Date.now() + 86400000), 'lapsed', 'approved but never opened');
  q = await act('owner', q, 'start');
  assert.equal(codeOf(permitRow(q), Date.now()), 'work'); assert.equal(turnOf(permitRow(q), Date.now(), nameOf), null);
  assert.equal(codeOf(permitRow(q), Date.now() + 86400000), 'over'); assert.equal(turnOf(permitRow(q), Date.now() + 86400000, nameOf).todo, 'ปิดงาน');
  assert.equal(q.permit_no, sent.permit_no);
  sent = q;
});

test('returned requests keep their number and are visible to the people who returned them', async () => {
  let p = (await ok('roof', 'POST', 'permits', { data: job(general, { title: 'เชื่อมราวกันตก', locationId: areas[3].id, contractorName: 'บริษัทอื่น', startsAt: at(tomorrow, '08:00'), endsAt: at(tomorrow, '17:00') }) })).data;
  assert.equal(p.data.contractorName, 'บริษัท หลังคาดี จำกัด', 'a contractor account always requests for its own company');
  p = await act('roof', p, 'submit');
  assert.match(p.permit_no, /-002$/);
  p = await act('owner', p, 'return', { note: 'มาตรการไม่พอ' });
  assert.equal(p.permit_no.endsWith('-002'), true);
  const row = (await ok('admin', 'GET', `board?day=${today}`)).data.find(r => r.id === p.id);
  assert.equal(turnOf(row, Date.now(), () => '').todo, 'แก้แล้วส่งใหม่'); assert.equal(row.last.note, 'มาตรการไม่พอ');
  // Editing after a return keeps the archived copy of what was signed before.
  p = (await ok('roof', 'PUT', `permits/${p.id}`, { version: p.version, data: { ...p.data, detail: 'เพิ่มการกั้นพื้นที่ด้านล่าง' } })).data;
  assert.equal(p.data.events.filter(e => e.document).length, 1);
  p = await act('roof', p, 'submit');
  assert.match(p.permit_no, /-002$/);
  assert.equal((await call('fmt', 'GET', `permits/${p.id}`)).status, 403);
  assert.equal((await ok('fmt', 'GET', `board?day=${tomorrow}`)).data.some(r => r.id === p.id), false, 'requesters see only their own');
});

test('the list is searched, filtered, sorted and paged by the database', async () => {
  const all = await ok('admin', 'GET', 'permits');
  assert.equal(all.total, 2); assert.equal(all.pageSize, 30);
  assert.deepEqual(all.data.map(r => r.permit_no.slice(-3)), ['002', '001']);
  assert.deepEqual((await ok('admin', 'GET', 'permits?sort=title&dir=asc')).data.map(r => r.title), ['เชื่อมราวกันตก', 'ซ่อมรอยรั่วหลังคา แนว C4'], 'Thai order: เชื่อม files under ช, before ซ');
  assert.equal((await ok('admin', 'GET', 'permits?q=' + encodeURIComponent('-001'))).total, 1);
  assert.equal((await ok('admin', 'GET', 'permits?q=' + encodeURIComponent('หลังคาดี'))).total, 2);
  assert.equal((await ok('admin', 'GET', 'permits?q=' + encodeURIComponent('100%'))).total, 0);
  assert.equal((await ok('admin', 'GET', 'permits?status=work')).total, 1);
  assert.equal((await ok('roof', 'GET', 'permits')).total, 1);
  assert.equal((await call('admin', 'GET', 'permits?sort=data')).status, 400);
  assert.equal((await ok('admin', 'GET', 'permits', undefined, 'aab')).total, 0);
});

test('people are warned about other work in the area, without showing other companies to contractors', async () => {
  const q = who => ok(who, 'GET', `clashes?location=${encodeURIComponent('อาคาร Warehouse ใหม่')}&from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 3600000).toISOString())}`);
  const [staff] = (await q('admin')).data, [employee] = (await q('fmt')).data, [contractor] = (await q('roof')).data;
  assert.equal(staff.id, sent.id); assert.equal(staff.title, 'ซ่อมรอยรั่วหลังคา แนว C4');
  assert.equal(employee.id, ''); assert.equal(employee.title, 'ซ่อมรอยรั่วหลังคา แนว C4');
  assert.deepEqual(contractor, { id: '', title: '', startsAt: sent.data.startsAt, endsAt: sent.data.endsAt, codes: ['AHS-003'] });
  assert.equal((await ok('admin', 'GET', `clashes?location=${encodeURIComponent('อาคาร Warehouse ใหม่')}&from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 3600000).toISOString())}&exclude=${sent.id}`)).data.length, 0);
});

test('approved contractor visits can fill a request; contractor accounts only get their own company', async () => {
  const purpose = "ผู้รับเหมาปฏิบัติงาน (Contractor's Working)";
  const visit = async (company, day, status = 'approved', why = purpose) => (await fixture.db.query("insert into visitor_requests(company_id,status,purpose,visitor_company,arrival_date,time_from,time_to,work_areas) values ('amt',$1,$2,$3,$4,'08:00','17:00',array['ESS']) returning id", [status, why, company, day])).rows[0].id;
  const mine = await visit('หลังคาดี', today), other = await visit('บริษัท ค จำกัด', tomorrow);
  await visit('บริษัท รอ', today, 'submitted'); await visit('บริษัท ส่งของ', today, 'approved', 'ส่งสินค้า (Deliver Goods)'); await visit('บริษัท เก่า', addDays(today, -1));
  await fixture.db.query("insert into visitor_persons(request_id,seq,name,detail) values ($1,2,'วิชัย',''),($1,1,'สมาน','หัวหน้างาน'),($2,1,'บุญมี','')", [mine, other]);
  const list = (await ok('fmt', 'GET', 'visits')).data;
  assert.deepEqual(list.map(v => [v.company, v.day, v.from, v.people]), [['หลังคาดี', today, '08:00', 2], ['บริษัท ค จำกัด', tomorrow, '08:00', 1]]);
  assert.equal('workers' in list[0], false, 'names come only with the visit that is used');
  assert.deepEqual((await ok('fmt', 'GET', `visits/${mine}`)).data.workers, ['สมาน หัวหน้างาน', 'วิชัย']);
  assert.deepEqual((await ok('roof', 'GET', 'visits')).data.map(v => v.id), [mine]);
  assert.equal((await call('roof', 'GET', `visits/${other}`)).status, 404);
});

test('a permit sent before numbers existed stays on the board and gets its number with the next step', async () => {
  let p = (await ok('fmt', 'POST', 'permits', { data: job(general, { title: 'ส่งก่อนมีเลขที่', locationId: areas[0].id }) })).data;
  p = await act('fmt', p, 'submit');
  await fixture.db.exec(`alter table wp_permits disable trigger user; update wp_permits set permit_no=null where id='${p.id}'; alter table wp_permits enable trigger user;`);
  assert.equal((await ok('owner', 'GET', `board?day=${today}`)).data.find(x => x.id === p.id).permit_no, null);
  assert.equal((await ok('safety', 'GET', `permits?q=${encodeURIComponent('ส่งก่อนมีเลขที่')}`)).total, 1);
  p = await act('owner', p, 'approve'); assert.match(p.permit_no, /^WP-\d{4}-\d{3}$/);
  // Cancelled after it was sent: part of the record. A draft thrown away before it was sent is not.
  await act('owner', p, 'cancel');
  const thrown = (await ok('fmt', 'POST', 'permits', { data: job(general, { title: 'ร่างที่ทิ้ง' }) })).data;
  await ok('fmt', 'POST', `permits/${thrown.id}`, { version: thrown.version, action: 'cancel', note: 'ทิ้งร่าง' });
  const cancelled = (await ok('fmt', 'GET', 'permits?status=cancel')).data.map(x => x.title);
  assert.ok(cancelled.includes('ส่งก่อนมีเลขที่')); assert.ok(!cancelled.includes('ร่างที่ทิ้ง'));
});

test('nobody gets past their own role, company or permits', async () => {
  assert.equal((await call('nobody', 'GET', 'permits')).status, 401);
  assert.equal((await call('nobody', 'GET', `permits/${sent.id}/pdf`)).status, 401);
  for (const [method, resource, body] of [['GET', 'members'], ['POST', 'members', { actor_key: 'company_users:101', role: 'safety' }], ['GET', 'contractors'], ['POST', 'contractors', {}], ['PATCH', 'contractors', { id: sent.id, reset: true }], ['POST', 'locations', { name: 'x' }], ['PATCH', 'locations', { id: areas[0].id, active: false }], ['POST', 'templates', { action: 'import' }], ['PATCH', 'templates', { id: general.id, active: false, confirm: true }], ['GET', 'companies']])
    for (const who of ['fmt', 'roof', 'owner']) assert.equal((await call(who, method, resource, body)).status, 403, `${who} ${method} ${resource}`);
  assert.equal((await call('fmt', 'GET', 'permits', undefined, 'aab')).status, 403);
  assert.equal((await call('owner', 'GET', `board?day=${today}`, undefined, 'aab')).status, 403);
  assert.equal((await call('roof', 'GET', `permits/${sent.id}`)).status, 403);
  assert.equal((await call('roof', 'GET', `permits/${sent.id}/pdf`)).status, 403);
  // A form posted from another website carries the cookie but not the right origin.
  assert.equal((await raw('admin', 'POST', 'members', { body: { actor_key: 'company_users:101', role: 'safety' }, headers: { origin: 'https://attacker.invalid' } })).status, 403);
  assert.equal((await raw('admin', 'POST', 'members', { body: { actor_key: 'company_users:101', role: 'safety' }, headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
});

test('a company manager runs its own company only and cannot appoint other managers', async () => {
  const staff = (await ok('admin', 'GET', 'members')).data.find(s => s.name === 'audit-amt');
  cookies.manager = issueToolsSession(await row('company_users', 'audit-amt'), 'company_users');
  assert.equal((await call('manager', 'GET', 'members')).status, 403);
  await ok('admin', 'POST', 'members', { actor_key: staff.key, role: 'permit_admin' });
  assert.equal((await ok('manager', 'GET', 'session')).actor.manager, true);
  await ok('manager', 'GET', 'members'); await ok('manager', 'POST', 'members', { actor_key: 'company_users:101', role: 'project_manager' });
  assert.equal((await call('manager', 'POST', 'members', { actor_key: 'company_users:101', role: 'permit_admin' })).status, 403);
  assert.equal((await call('manager', 'GET', 'templates', undefined, 'aab')).status, 403);
  await ok('admin', 'DELETE', 'members', { actor_key: 'company_users:101', role: 'project_manager' });
  await ok('admin', 'DELETE', 'members', { actor_key: staff.key, role: 'permit_admin' });
});

test('inspections stop the work on the first failed item, and every signature needs its own confirmation', async () => {
  const now = Date.now(), d = job(general, { title: 'งานบนที่สูง', locationId: areas[0].id, contractorName: 'บริษัท ก', startsAt: new Date(now - 60000).toISOString(), endsAt: new Date(now + 3600000).toISOString() });
  const answers = Object.fromEntries(height.config.fields.map(f => [f.id, f.kind === 'check' ? 'yes' : f.kind === 'choice' ? 'no' : f.required ? 'ตามรายการ' : '']));
  Object.assign(answers, { equipment_ladder: 'yes', ppe_harness: 'yes', check_2: 'na:ไม่ได้ใช้นั่งร้าน' });
  d.forms.push({ template: { id: height.id }, answers });
  let p = (await ok('fmt', 'POST', 'permits', { data: d })).data;
  assert.equal((await call('fmt', 'POST', `permits/${p.id}`, { version: p.version, action: 'submit', signature })).status, 400, 'not confirmed');
  p = await act('fmt', p, 'submit');
  assert.equal((await call('safety', 'POST', `permits/${p.id}`, { version: p.version, action: 'approve', signature, confirm: true })).status, 409, 'not their turn yet');
  assert.equal((await call('fmt', 'POST', `permits/${p.id}`, { version: p.version, action: 'approve', signature, confirm: true })).status, 409, 'own request');
  p = await act('owner', p, 'approve'); const stale = p.version; p = await act('safety', p, 'approve');
  assert.equal((await call('owner', 'POST', `permits/${p.id}`, { version: stale, action: 'start', signature, confirm: true, note: 'x' })).status, 409, 'somebody acted first');
  p = await act('owner', p, 'start');
  const checks = Object.fromEntries(height.config.fields.filter(f => f.kind === 'check').map(f => [f.id, answers[f.id]]));
  assert.equal((await call('safety', 'POST', `permits/${p.id}`, { version: p.version, action: 'inspect', note: 'ผ่าน' })).status, 400, 'the items must be answered');
  p = await act('safety', p, 'inspect', { inspection: { formCode: 'AHS-004', answers: checks }, note: 'ผ่านทุกข้อ' });
  assert.equal(p.status, 'active');
  p = await act('safety', p, 'inspect', { inspection: { formCode: 'AHS-004', answers: { ...checks, check_3: 'no' } }, note: 'ไม่คล้องสาย' });
  assert.equal(p.status, 'suspended'); assert.equal(p.data.inspections.length, 2);
  assert.equal((await call('owner', 'POST', `permits/${p.id}`, { version: p.version, action: 'resume', confirm: false, signature, note: 'แก้แล้ว' })).status, 400);
  for (const [who, action] of [['owner', 'resume'], ['fmt', 'request_close'], ['owner', 'close'], ['safety', 'close']]) p = await act(who, p, action);
  assert.equal(p.status, 'closed'); assert.equal(p.data.signatures.length, 8);
  assert.equal((await call('owner', 'POST', `permits/${p.id}`, { version: p.version, action: 'cancel', note: 'x' })).status, 409, 'a closed permit is final');
  // The printed form carries the running number; a later edition of the form does not touch permits already made.
  const pdf = await raw('fmt', 'GET', `permits/${p.id}/pdf`);
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
  assert.match((await PDFDocument.load(await pdf.arrayBuffer())).getTitle(), new RegExp(p.permit_no));
  const edited = await call('admin', 'POST', 'templates', { ...height, name: 'ฉบับแก้ไข' });
  assert.equal(edited.status, 201);
  assert.deepEqual((await ok('fmt', 'GET', `permits/${p.id}`)).data.data.forms[1].template, p.data.forms[1].template);
});

test('hot work without a tick-box edition can be inspected item by item too', async () => {
  await ok('admin', 'POST', 'templates', { action: 'import' });
  const hot = (await ok('admin', 'GET', 'templates')).data.find(t => t.code === 'AHS-005');
  await ok('admin', 'PATCH', 'templates', { id: hot.id, active: true, confirm: true });
  const answers = Object.fromEntries(hot.config.fields.map(f => [f.id, f.kind === 'check' ? 'yes' : 'ตามรายการ']));
  const d = job(general, { title: 'เชื่อมท่อ', locationId: areas[1].id }); d.forms.push({ template: { id: hot.id }, answers });
  let p = (await ok('fmt', 'POST', 'permits', { data: d })).data;
  for (const [who, action] of [['fmt', 'submit'], ['owner', 'approve'], ['safety', 'approve'], ['owner', 'start']]) p = await act(who, p, action);
  const checks = Object.fromEntries(hot.config.fields.filter(f => f.kind === 'check').map((f, i) => [f.id, i ? 'yes' : 'no']));
  p = await act('safety', p, 'inspect', { inspection: { formCode: 'AHS-005', answers: checks }, note: 'สายไฟชำรุด' });
  assert.equal(p.status, 'suspended'); assert.equal(p.data.inspections[0].answers.check_1, 'no');
});

test('the preview prints the real form from server templates, invents nothing and stores nothing', async () => {
  const before = (await ok('fmt', 'GET', 'permits')).total, d = job(general, { title: '', phone: '' });
  assert.equal((await call('nobody', 'POST', 'preview', { data: d })).status, 401);
  assert.equal((await raw('fmt', 'POST', 'preview', { body: { data: d }, headers: { origin: 'https://attacker.invalid' } })).status, 403);
  const pages = async data => { const r = await ok('fmt', 'POST', 'preview', { data }); return (await PDFDocument.load(Buffer.from(r.pdf, 'base64'))).getPageCount(); };
  const forged = structuredClone(d);
  forged.forms[0].template = { id: general.id, source_code: '../../missing', company_id: 'aab', config: { fields: [], roles: [] } };
  forged.signatures = [{ actor: 'x', name: 'x', role: 'requester', stage: 'request', at: new Date().toISOString(), image: signature, hash: 'x' }];
  assert.equal(await pages(forged), await pages(d));
  assert.equal((await ok('fmt', 'GET', 'permits')).total, before);
});

test('two accounts of one person count as one person', async () => {
  // As in production: a company account from eashe.org and a personal one, with the same name and sometimes a title.
  await fixture.db.exec("alter table company_users add column display_name text; insert into company_users(id,username,password,company_id,company_name,display_name) values (301,'Kalyanat','x','amt','AMT','กัลยา วงษ์ดี'); insert into tools_users(id,username,password,company_id,company_name,display_name) values ('dddddddd-1111-4111-8111-111111111111','kalyanat','y','amt','AMT','นางสาวกัลยา  วงษ์ดี')");
  const company = 'company_users:301', personal = 'tools_users:dddddddd-1111-4111-8111-111111111111', staff = (await ok('admin', 'GET', 'members')).data;
  assert.deepEqual([company, personal].map(k => staff.find(s => s.key === k).username), ['Kalyanat', 'kalyanat'], 'the settings page can tell them apart');
  await ok('admin', 'POST', 'members', { actor_key: company, role: 'area_owner' }); await ok('admin', 'POST', 'members', { actor_key: personal, role: 'safety' });
  const same = await call('admin', 'POST', 'locations', { name: 'โกดัง 9', area_owner: company, safety: personal });
  assert.equal(same.status, 400); assert.match(same.body.error, /คนละคน/);
  const area = (await ok('admin', 'POST', 'locations', { name: 'โกดัง 9', area_owner: company, safety: 'company_users:102' })).data[0];
  assert.equal((await call('admin', 'PATCH', 'locations', { ids: [area.id], safety: personal })).status, 400);
  await ok('admin', 'PATCH', 'locations', { ids: [area.id], active: false }); await ok('admin', 'PATCH', 'locations', { ids: [area.id], active: true });

  const refused = async (who, data, reason) => { const p = (await ok(who, 'POST', 'permits', { data })).data, r = await call(who, 'POST', `permits/${p.id}`, { version: p.version, action: 'submit', signature, confirm: true }); assert.equal(r.status, 400); assert.match(r.body.error, reason); };
  await refused('fmt', job(general, { location: 'ลานจอดรถ', approvers: { area_owner: company, safety: personal } }), /จป\.ต้องเป็นคนละคน/);
  cookies.personal = issueToolsSession(await row('tools_users', 'kalyanat'), 'tools_users');
  await refused('personal', job(general, { locationId: area.id, contractorName: 'บริษัท ก' }), /เจ้าของพื้นที่ต้องไม่ใช่ผู้ขอ/);
});

test('an account stops working the moment it expires', async () => {
  await fixture.db.exec("update wp_contractors set starts_at=now()-interval '2 days',expires_at=now()-interval '1 minute' where username='amt-req02'");
  assert.equal((await call('roof', 'GET', 'permits')).status, 401);
});
