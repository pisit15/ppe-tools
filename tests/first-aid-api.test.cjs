const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

process.env.TOOLS_SESSION_SECRET = 'first-aid-test-session-secret';
const root = path.join(__dirname, '..');
let db;
const cache = new Map();
function load(relative) {
  const file = path.join(root, relative);
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} }; cache.set(file, module.exports);
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const requireLocal = specifier => {
    if (specifier === '@/lib/supabase') return { getSupabaseServer: () => db };
    if (specifier === 'next/server') return { NextRequest, NextResponse };
    if (specifier === 'qrcode') return { toString: async () => '<svg></svg>' };
    if (specifier.startsWith('@/')) return load(`src/${specifier.slice(2)}.ts`);
    if (specifier.startsWith('./')) return load(path.relative(root, path.join(path.dirname(file), specifier + '.ts')));
    return require(specifier);
  };
  new Function('require', 'module', 'exports', output)(requireLocal, module, module.exports);
  cache.set(file, module.exports);
  return module.exports;
}
const validation = load('src/lib/first-aid/validation.ts');
const session = load('src/lib/toolsSession.ts');
const server = load('src/lib/first-aid/server.ts');
const ids = {
  user: randomUUID(), location: randomUUID(), otherLocation: randomUUID(), item: randomUUID(), lot: randomUUID(),
  employee: randomUUID(), otherEmployee: randomUUID(), doc: randomUUID(), movement: randomUUID(),
};
const token = 'a'.repeat(64);

function fakeDb(tables) {
  const calls = []; const rpcCalls = [];
  function from(table) {
    const filters = []; let range = null, limit = null, one = false, mutation = null, payload;
    const builder = {
      select(columns) { this.columns = columns; return this; },
      eq(key, value) { filters.push(['eq', key, value]); return this; },
      is(key, value) { filters.push(['is', key, value]); return this; },
      gt(key, value) { filters.push(['gt', key, value]); return this; },
      gte(key, value) { filters.push(['gte', key, value]); return this; },
      lte(key, value) { filters.push(['lte', key, value]); return this; },
      neq(key, value) { filters.push(['neq', key, value]); return this; },
      in(key, value) { filters.push(['in', key, value]); return this; },
      not(key, op, value) { filters.push(['not_is', key, value]); return this; },
      order() { return this; },
      range(start, end) { range = [start, end]; return this; },
      limit(value) { limit = value; return this; },
      maybeSingle() { one = true; return this; }, single() { one = true; return this; },
      insert(value) { mutation = 'insert'; payload = value; return this; },
      update(value) { mutation = 'update'; payload = value; return this; },
      upsert(value) { mutation = 'upsert'; payload = value; return this; },
      then(resolve, reject) {
        calls.push({ table, filters: structuredClone(filters), columns: this.columns, mutation, payload });
        let rows = (tables[table] || []).filter(row => filters.every(([op, key, value]) => op === 'in' ? value.includes(row[key]) : op === 'gt' ? row[key] > value : op === 'gte' ? row[key] >= value : op === 'lte' ? row[key] <= value : op === 'neq' ? row[key] !== value : op === 'is' ? (row[key] ?? null) === value : op === 'not_is' ? (row[key] ?? null) !== value : row[key] === value));
        if (mutation === 'insert') { const row = { id: randomUUID(), ...payload }; (tables[table] ||= []).push(row); rows = [row]; }
        if (mutation === 'update') rows.forEach(row => Object.assign(row, payload));
        if (mutation === 'upsert') rows = [{ id: randomUUID(), ...payload }];
        if (range) rows = rows.slice(range[0], range[1] + 1);
        if (limit != null) rows = rows.slice(0, limit);
        return Promise.resolve({ data: one ? rows[0] || null : rows, error: null }).then(resolve, reject);
      },
    };
    return builder;
  }
  return {
    tables, calls, rpcCalls, from,
    rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'fa_usage_summary') return Promise.resolve({ data: { monthUsesByLocation: [], dailyUsesByLocation: [] }, error: null });
      if (name === 'fa_void_issue') return Promise.resolve({ data: { documentId: args.p_document_id, restored: 2, already: false }, error: null });
      return Promise.resolve({ data: { document: { id: ids.doc, company_id: 'amt', kind: args.p_payload?.kind, location_id: args.p_payload?.locationId, date: args.p_payload?.date, actor_key: args.p_actor_key, actor_name: args.p_actor_name, requester: args.p_payload?.requester, recipient_person: args.p_payload?.recipientPerson, recording_mode: args.p_payload?.mode }, movements: [] }, error: null });
    },
  };
}

function actorRow(modules = ['first-aid']) { return { id: ids.user, company_id: 'amt', username: 'test', display_name: 'Test Staff', is_active: true, password: 'test-hash', allowed_modules: modules }; }
function actor() { return { id: ids.user, accountTable: 'tools_users', username: 'test', companyId: 'amt', isAdmin: false, displayName: 'Test Staff', row: actorRow() }; }
function request(route, body, opts = {}) {
  const url = `https://tools.eashe.org/api/first-aid/${route}${route.includes('?') ? '' : '?company_id=amt'}`;
  const headers = { ...(opts.auth === false ? {} : { cookie: `ea_tools_session=${session.issueToolsSession(actorRow(), opts.admin ? 'admin_accounts' : 'tools_users')}` }), ...(body ? { 'content-type': 'application/json', origin: opts.origin || 'https://tools.eashe.org' } : {}) };
  return new NextRequest(url, { method: body ? 'POST' : 'GET', headers, ...(body ? { body: JSON.stringify(body) } : {}) });
}
function tx(overrides = {}) { return { idempotencyKey: randomUUID(), kind: 'issue', locationId: ids.location, date: validation.bangkokDate(), lines: [{ itemId: ids.item, quantity: 2 }], requesterId: 'manual', requesterPerson: { name: 'Test Collector', department: 'Test Department' }, ...overrides }; }
beforeEach(() => {
  db = fakeDb({
    tools_users: [actorRow()],
    admin_accounts: [actorRow()],
    company_settings: [{ company_id: 'amt', company_name: 'AMT', full_name: 'Amita' }],
    fa_company_settings: [{ company_id: 'amt', infirmary_enabled: true }],
    fa_locations: [{ id: ids.location, company_id: 'amt', name: 'AMT point', type: 'ตู้ปฐมพยาบาล', issue_mode: 'self_service', active: true, public_token_hash: createHash('sha256').update(token).digest('hex') }, { id: ids.otherLocation, company_id: 'aab', name: 'Secret other point', active: true }],
    fa_items: [{ id: ids.item, company_id: 'amt', name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min: 1, track_expiry: true, active: true }],
    fa_location_items: [{ id: randomUUID(), company_id: 'amt', item_id: ids.item, location_id: ids.location, min: 1 }],
    fa_lots: [{ id: ids.lot, company_id: 'amt', item_id: ids.item, location_id: ids.location, code: 'LOT1', expiry: '2027-12-31', quantity: 10 }, { id: randomUUID(), company_id: 'aab', item_id: ids.item, location_id: ids.otherLocation, code: 'SECRET', expiry: '2027-12-31', quantity: 999 }],
    fa_documents: [{ id: ids.doc, company_id: 'amt', date: '2026-11-02', kind: 'issue', actor_key: 'staff:1', actor_name: 'Test Staff', recording_mode: 'staff', requester: { name: 'Test Collector' }, recipient_person: { name: 'Test Recipient' }, request_payload: { internal: 'must not be exposed' } }],
    fa_movements: [{ id: ids.movement, company_id: 'amt', document_id: ids.doc, item_id: ids.item, location_id: ids.location, quantity: 2 }],
    fa_visits: [{ id: randomUUID(), company_id: 'amt', person: 'Health Private', note: 'Private health note' }],
    company_employees: [{ id: ids.employee, company_id: 'amt', emp_code: '001', first_name: 'Test', last_name: 'Employee', department: 'Office', gender: 'private', is_active: true }, { id: ids.otherEmployee, company_id: 'aab', emp_code: 'SECRET', first_name: 'Other', last_name: 'Employee', is_active: true }],
    ppe_employees: [],
  });
});

test('session/module/company checks reject anonymous and cross-company access before stock reads', async () => {
  await assert.rejects(server.firstAidActor(request('state', null, { auth: false })), error => error.status === 401);
  await assert.rejects(server.firstAidActor(request('state?company_id=aab')), error => error.status === 403);
  db.tables.tools_users[0].allowed_modules = ['ppe'];
  await assert.rejects(server.firstAidActor(request('state')), error => error.status === 403);
  assert.equal(db.calls.some(row => row.table.startsWith('fa_')), false);
});

test('writes require same-origin and never accept caller-supplied actor or company snapshots', async () => {
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx(), { origin: 'https://attacker.test' })), error => error.status === 403);
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx({ actor_key: 'admin', company_id: 'aab' }))), /ช่องข้อมูล/);
  assert.equal(db.rpcCalls.length, 0);
});

test('staff state is company-scoped, excludes clinical data for stock users, and omits internal token/request payload', async () => {
  const state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.locations.length, 1);
  assert.equal(state.lots.length, 1);
  assert.equal(state.employees.length, 1);
  assert.deepEqual(state.visits, []);
  assert.equal(state.permissions.canClinical, false);
  assert.equal(db.calls.some(row => row.table === 'fa_visits'), false);
  const json = JSON.stringify(state);
  assert.equal(json.includes('Secret other'), false);
  assert.equal(json.includes('private'), false);
  assert.equal(json.includes('request_payload'), false);
  assert.equal(json.includes('public_token_hash'), false);
  assert.equal(db.calls.some(row => row.mutation), false);
});

test('stock lists paginate beyond the default PostgREST row limit without truncating balances', async () => {
  db.tables.fa_lots = Array.from({ length: 1007 }, (_, index) => ({ id: `${index}`.padStart(4, '0'), company_id: 'amt', item_id: ids.item, location_id: ids.location, quantity: 1 }));
  const state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.lots.length, 1007);
  assert.equal(state.lots.reduce((sum, lot) => sum + lot.quantity, 0), 1007);
});

test('archived item and location names remain available for history without appearing in active inventory or public stock', async () => {
  const archived = { ...db.tables.fa_items[0], id: randomUUID(), name: 'Historic old packaging', active: false };
  const archivedPoint = { ...db.tables.fa_locations[0], id: randomUUID(), name: 'Company-wide historical log; point unknown', active: false, public_token_hash: null };
  db.tables.fa_items.push(archived);
  db.tables.fa_locations.push(archivedPoint);
  db.tables.fa_movements[0].item_id = archived.id;
  db.tables.fa_movements[0].location_id = archivedPoint.id;
  const state = await server.loadFirstAidState('amt', actor());
  assert.deepEqual(state.items.map(row => row.id), [ids.item]);
  assert.deepEqual(state.archivedItems.map(row => row.name), ['Historic old packaging']);
  assert.deepEqual(state.locations.map(row => row.id), [ids.location]);
  assert.deepEqual(state.archivedLocations.map(row => row.name), ['Company-wide historical log; point unknown']);
  assert.equal(state.events[0].itemId, archived.id);
  assert.equal(state.events[0].locationId, archivedPoint.id);
  const publicState = await server.loadPublicFirstAidState(token);
  assert.equal(publicState.items.some(row => row.id === archived.id), false);
  assert.equal(publicState.locations.some(row => row.id === archivedPoint.id), false);
  assert.equal('archivedItems' in publicState, false);
  assert.equal('archivedLocations' in publicState, false);
});

test('Excel history preserves unknown recorder identity and month-only date precision', () => {
  const movement = db.tables.fa_movements[0],document = db.tables.fa_documents[0];
  const monthly = server.mapEvent(movement, { ...document, actor_key: 'excel-import:month:source-hash', requester: null, recipient_person: null });
  assert.equal(monthly.recordingMode, 'legacy');
  assert.equal(monthly.recordedBy.identityMethod, 'legacy_import');
  assert.equal(monthly.datePrecision, 'month');
  assert.equal(monthly.requester, null);
  assert.equal(server.mapEvent(movement, document).datePrecision, 'day');
  assert.equal(server.mapEvent(movement, document).recordedBy.identityMethod, 'authenticated_session');
});

test('view balances exclude unknown tracked expiry while preserving physical stock and usable equipment', async () => {
  const model = load('src/lib/first-aid/model.ts');
  const state = { asOf: '2026-11-02', items: [{ id: 'medicine', trackExpiry: true, min: 0 },{ id: 'equipment', trackExpiry: false, min: 0 }], locations: [{ id: 'point', lastChecked: '2026-11-02' }], thresholds: [{ itemId: 'medicine', locationId: 'point', min: 0 }], lots: [
    { id: 'pending', itemId: 'medicine', locationId: 'point', expiry: null, quantity: 12 },
    { id: 'expired', itemId: 'medicine', locationId: 'point', expiry: '2026-10-01', quantity: 3 },
    { id: 'usable', itemId: 'medicine', locationId: 'point', expiry: '2027-10-01', quantity: 4 },
    { id: 'equipment-lot', itemId: 'equipment', locationId: 'point', expiry: null, quantity: 2 },
  ] };
  assert.equal(model.balance(state, 'medicine'), 4);
  assert.equal(model.balance(state, 'equipment'), 2);
  assert.equal(model.pendingLots(state, 'medicine').reduce((sum,lot) => sum+lot.quantity,0), 12);
  assert.equal(model.itemStatus(state, state.items[0]).pendingQty, 12);
  assert.equal(model.itemStatus(state, state.items[0]).expiredQty, 3);
  assert.equal(state.lots.reduce((sum,lot) => sum+lot.quantity,0), 21);
});

test('public state exposes only the token point stock and no employee directory, history, clinical data or session', async () => {
  const state = await server.loadPublicFirstAidState(token);
  assert.equal(state.locations.length, 1);
  assert.deepEqual(state.employees, []);
  assert.deepEqual(state.events, []);
  assert.deepEqual(state.inspections, []);
  assert.deepEqual(state.visits, []);
  assert.equal(state.session, undefined);
  assert.equal(db.calls.some(row => ['fa_documents', 'fa_movements', 'fa_visits'].includes(row.table)), false);
  // Employee registers may be read for department names only (chips on the QR page), never names or codes.
  assert.equal(db.calls.filter(row => ['company_employees', 'ppe_employees'].includes(row.table)).every(row => row.columns === 'department'), true);
  assert.deepEqual([state.departments, state.register], [['Office'], true]);
  assert.equal(JSON.stringify(state).includes('Test Employee'), false);
  assert.equal(JSON.stringify(state).includes('public_token_hash'), false);
  assert.equal(state.permissions.canManage, false);
});

test('public token must still be active/self-service and cannot mutate another point or non-issue stock', async () => {
  await assert.rejects(server.loadPublicFirstAidState('invalid'), error => error.status === 404);
  await assert.rejects(server.postPublicFirstAidTransaction(request('public/' + token, tx({ kind: 'receive' }), { auth: false }), token), error => error.status === 403);
  await assert.rejects(server.postPublicFirstAidTransaction(request('public/' + token, tx({ locationId: ids.otherLocation }), { auth: false }), token), error => error.status === 403);
  db.tables.fa_locations[0].issue_mode = 'controlled';
  await assert.rejects(server.loadPublicFirstAidState(token), error => error.status === 403);
  assert.equal(db.rpcCalls.length, 0);
});

test('staff employee identities are resolved in company scope and cannot be spoofed with supplied names', async () => {
  await server.postFirstAidTransaction(request('transactions', tx({ requesterId: `company:${ids.employee}`, requesterPerson: { name: 'Spoofed', department: 'Wrong' } })));
  const call = db.rpcCalls.find(row => row.name === 'fa_post_transaction');
  assert.equal(call.args.p_actor_name, 'Test Staff');
  assert.equal(call.args.p_payload.mode, 'staff');
  assert.equal(call.args.p_payload.requester.name, 'Test Employee');
  assert.equal(call.args.p_payload.requester.identityMethod, 'self_declared');
  assert.equal(call.args.p_actor_key, `tools_users:${ids.user}`);
  assert.equal(call.args.p_payload.requester.department, 'Office');
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx({ requesterId: `company:${ids.otherEmployee}` }))), /ไม่พบพนักงาน/);
  // the register does not have this person's department: the one chosen on screen is kept
  db.tables.company_employees[0].department = null;
  await server.postFirstAidTransaction(request('transactions', tx({ requesterId: `company:${ids.employee}`, requesterPerson: { department: 'ผลิต' } })));
  await server.postFirstAidTransaction(request('transactions', tx({ requesterId: `company:${ids.employee}`, requesterPerson: undefined })));
  assert.deepEqual(db.rpcCalls.filter(row => row.name === 'fa_post_transaction').slice(-2).map(row => [row.args.p_payload.requester.name, row.args.p_payload.requester.department]), [['Test Employee', 'ผลิต'], ['Test Employee', 'ไม่ได้ระบุแผนก']]);
});

test('public submission forces self-declared mode and returns only a bare receipt, never the recorded person', async () => {
  const result = await server.postPublicFirstAidTransaction(request('public/' + token, tx(), { auth: false }), token);
  assert.equal(result.documentId, ids.doc);
  assert.deepEqual(Object.keys(result).sort(), ['documentId', 'lines']);
  const call = db.rpcCalls.find(row => row.name === 'fa_post_transaction');
  assert.equal(call.args.p_payload.mode, 'self_service');
  assert.equal(call.args.p_payload.requester.identityMethod, 'self_declared');
  assert.equal(call.args.p_public_token_hash, createHash('sha256').update(token).digest('hex'));
  await assert.rejects(server.postPublicFirstAidTransaction(request('public/' + token, tx({ requesterId: `company:${ids.employee}` }), { auth: false }), token), /ด้วยตนเอง/);
});

test('person collecting: department kept without a name, a typed employee code is matched on the server and never echoed to the QR page', async () => {
  const model = load('src/lib/first-aid/model.ts');
  const lastPayload = () => db.rpcCalls.filter(row => row.name === 'fa_post_transaction').at(-1).args.p_payload;
  // staff screen: a department chosen with the name left blank is stored, the name stays a placeholder
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: '', department: 'ผลิต' } })));
  assert.deepEqual([lastPayload().requester.name, lastPayload().requester.department], ['ไม่ระบุ', 'ผลิต']);
  assert.equal(model.personLabel(lastPayload().requester), 'ไม่ระบุชื่อ · ผลิต');
  assert.equal(model.personLabel({ name: 'ไม่ระบุ', department: 'ไม่ระบุ' }), '');
  assert.equal(model.personLabel({ name: 'สมชาย', department: 'ไม่ระบุ' }), 'สมชาย');
  // a point that requires a name still refuses a department-only ticket
  db.tables.fa_locations[0].require_requester = true;
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: '', department: 'ผลิต' } }))), /ต้องระบุชื่อ/);
  db.tables.fa_locations[0].require_requester = false;
  // a typed code (or the exact full name) becomes the register's name, code and department
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: ' 001 ', department: 'พิมพ์เอง' } })));
  assert.deepEqual([lastPayload().requester.name, lastPayload().requester.code, lastPayload().requester.department], ['Test Employee', '001', 'Office']);
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: 'test  employee', department: '' } })));
  assert.equal(lastPayload().requester.name, 'Test Employee');
  // so does a name with a title or without the space, whatever tabs and titles the register itself carries
  Object.assign(db.tables.company_employees[0], { emp_code: '\t001\t', first_name: 'Mr. Test', department: 'Office\t\t' });
  for (const name of ['TestEmployee', 'mr.test employee', '001']) {
    await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name, department: '' } })));
    assert.deepEqual([lastPayload().requester.name, lastPayload().requester.code, lastPayload().requester.department], ['Mr. Test Employee', '001', 'Office'], name);
  }
  // one letter off is asked about on screen; the ticket keeps what was typed
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: 'Test Emploxee', department: 'ผลิต' } })));
  assert.deepEqual([lastPayload().requester.name, lastPayload().requester.code || ''], ['Test Emploxee', '']);
  Object.assign(db.tables.company_employees[0], { emp_code: '001', first_name: 'Test', department: 'Office' });
  // no match, or more than one person with that name → kept exactly as typed
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: 'Visitor', department: 'ผู้รับเหมา' } })));
  assert.deepEqual([lastPayload().requester.name, lastPayload().requester.department], ['Visitor', 'ผู้รับเหมา']);
  db.tables.company_employees.push({ id: randomUUID(), company_id: 'amt', emp_code: '002', first_name: 'Test', last_name: 'Employee', department: 'Store', is_active: true });
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: 'Test Employee', department: 'ผลิต' } })));
  assert.deepEqual([lastPayload().requester.name, lastPayload().requester.department, lastPayload().requester.code || ''], ['Test Employee', 'ผลิต', '']);
  // another company's code never matches
  await server.postFirstAidTransaction(request('transactions', tx({ requesterPerson: { name: 'SECRET', department: '' } })));
  assert.equal(lastPayload().requester.name, 'SECRET');
  // QR page: the code is matched for the record, but the response carries no person at all
  const result = await server.postPublicFirstAidTransaction(request('public/' + token, tx({ requesterPerson: { name: '001', department: '' } }), { auth: false }), token);
  assert.equal(lastPayload().requester.name, 'Test Employee');
  assert.equal(lastPayload().mode, 'self_service');
  assert.doesNotMatch(JSON.stringify(result), /Employee|Office|001/);
  const publicState = await server.loadPublicFirstAidState(token);
  assert.deepEqual(publicState.employees, []);
});

test('clinical writes require privileged actor and malformed management fields cannot change protected columns', async () => {
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'visit', date: validation.bangkokDate(), person: 'Test', service: 'Rest' })), error => error.status === 403);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'location', id: ids.location, name: 'Changed', type: 'Bag', issueMode: 'self_service', public_token_hash: 'attacker' })), /ช่องข้อมูล/);
  assert.equal(db.calls.some(row => row.table === 'fa_locations' && row.mutation), false);
});

test('a minimum entered on the item after stock was received reaches the points: points on the old standard follow, a point with its own minimum keeps it', async () => {
  const body = min => ({ action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min, trackExpiry: true });
  const other = randomUUID(); const foreign = randomUUID();
  // received first: the point row was created with the standard of that moment (0); a second point was given its own minimum
  db.tables.fa_items[0].min = 0;
  db.tables.fa_location_items = [
    { id: randomUUID(), company_id: 'amt', item_id: ids.item, location_id: ids.location, min: 0 },
    { id: randomUUID(), company_id: 'amt', item_id: ids.item, location_id: other, min: 7 },
    { id: randomUUID(), company_id: 'amt', item_id: randomUUID(), location_id: ids.location, min: 0 },   // another item
    { id: foreign, company_id: 'other', item_id: ids.item, location_id: ids.location, min: 0 },          // another company
  ];
  const mins = () => db.tables.fa_location_items.map(row => row.min);
  await server.manageFirstAid(request('manage', body(4)));
  assert.equal(db.tables.fa_items[0].min, 4);
  assert.deepEqual(mins(), [4, 7, 0, 0]);
  // raising the standard again moves the same point, still not the one with its own value
  await server.manageFirstAid(request('manage', body(6)));
  assert.deepEqual(mins(), [6, 7, 0, 0]);
  // saving the item without touching the minimum (a rename) writes nothing to the points
  const before = db.calls.filter(row => row.table === 'fa_location_items' && row.mutation).length;
  await server.manageFirstAid(request('manage', { ...body(6), name: 'Gauze pad' }));
  assert.equal(db.calls.filter(row => row.table === 'fa_location_items' && row.mutation).length, before);
  assert.deepEqual(mins(), [6, 7, 0, 0]);
});

test('the item form can set the minimum of single points: an explicit point value wins over the standard, and only points of this company that hold the item change', async () => {
  const body = (min, points) => ({ action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min, trackExpiry: true, ...(points ? { points } : {}) });
  const other = randomUUID(); const empty = randomUUID();
  db.tables.fa_items[0].min = 2;
  db.tables.fa_location_items = [
    { id: randomUUID(), company_id: 'amt', item_id: ids.item, location_id: ids.location, min: 2 },   // on the standard
    { id: randomUUID(), company_id: 'amt', item_id: ids.item, location_id: other, min: 2 },          // on the standard, then set here
    { id: randomUUID(), company_id: 'other', item_id: ids.item, location_id: other, min: 2 },        // another company, same ids
  ];
  const mins = () => db.tables.fa_location_items.map(row => row.min);
  // standard 2 → 5 while one point is given 9: the untouched point follows, the edited one gets its own number
  await server.manageFirstAid(request('manage', body(5, [{ locationId: other, min: 9 }])));
  assert.equal(db.tables.fa_items[0].min, 5);
  assert.deepEqual(mins(), [5, 9, 2]);
  // a point alone, standard unchanged; a point that does not hold the item creates nothing
  await server.manageFirstAid(request('manage', body(5, [{ locationId: ids.location, min: 0 }, { locationId: empty, min: 4 }])));
  assert.deepEqual(mins(), [0, 9, 2]);
  assert.equal(db.tables.fa_location_items.length, 3);
  // malformed or out-of-place input is refused before anything is written
  const writes = () => db.calls.filter(row => row.mutation && ['fa_items', 'fa_location_items'].includes(row.table)).length; const before = writes();
  await assert.rejects(server.manageFirstAid(request('manage', body(5, 'x'))), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', body(5, [{ locationId: other, min: -1 }]))), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', body(5, [{ locationId: 'not-an-id', min: 1 }]))), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', body(5, [{ locationId: other, min: 1, company_id: 'other' }]))), /ช่องข้อมูล/);
  await assert.rejects(server.manageFirstAid(request('manage', body(5, [{ locationId: other, min: 1 }, { locationId: other, min: 2 }]))), /ซ้ำกัน/);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'item', createId: randomUUID(), name: 'New', category: 'ยา', unit: 'เม็ด', min: 1, trackExpiry: true, points: [{ locationId: other, min: 1 }] })), /หลังสร้างรายการ/);
  assert.equal(writes(), before);
  assert.deepEqual(mins(), [0, 9, 2]);
});

test('dispense LINE message: what was taken, who, and the point stock with what needs attention first', () => {
  const { dispenseMessage, parsePersonKey } = load('src/lib/first-aid/notify.ts');
  const m = dispenseMessage({ company: 'WMP', point: 'ตู้ A', date: '2026-12-02', time: '07:50', who: 'สมชาย · ผลิต',
    taken: [{ name: 'Paracetamol', quantity: 2, unit: 'เม็ด', uses: false }, { name: 'Counterpain', quantity: 1, unit: 'หลอด', uses: true }],
    stock: [{ name: 'Zinc', balance: 9, min: 2, unit: 'ขวด', key: 'ok', expiredQty: 0 }, { name: 'Air-X', balance: 1, min: 4, unit: 'เม็ด', key: 'low', expiredQty: 0 }, { name: 'ORS', balance: 0, min: 2, unit: 'ซอง', key: 'out', expiredQty: 0 }] });
  const flat = JSON.stringify(m);
  assert.equal(m.type, 'flex');
  assert.match(m.altText, /^เบิกยา WMP · ตู้ A: Paracetamol 2 เม็ด, Counterpain ใช้ 1 ครั้ง/);
  assert.ok(flat.includes('ผู้เบิก: สมชาย · ผลิต') && flat.includes('2 ธ.ค. 2026 07:50'));
  assert.ok(flat.indexOf('ORS') < flat.indexOf('Air-X') && flat.indexOf('Air-X') < flat.indexOf('Zinc')); // out, then low, then fine
  assert.ok(flat.includes('ต้องดูแล 2 รายการ') && flat.includes('1/4 เม็ด · ต้องเติม') && flat.includes('0/2 ซอง · หมด'));
  // many items: the list is cut and says how many more
  const many = dispenseMessage({ company: 'X', point: 'P', date: '2026-12-02', time: '08:00', who: '', taken: [{ name: 'A', quantity: 1, unit: 'เม็ด', uses: false }], stock: Array.from({ length: 22 }, (_, i) => ({ name: `ยา ${String(i).padStart(2, '0')}`, balance: 5, min: 0, unit: 'เม็ด', key: 'ok', expiredQty: 0 })) });
  assert.ok(JSON.stringify(many).includes('และอีก 7 รายการ') && JSON.stringify(many).includes('ผู้เบิก: ไม่ระบุ'));
  // recipient keys name an account, never a raw LINE id or another table
  assert.deepEqual(parsePersonKey('company_users:8f0c2a1e-1111-4111-8111-111111111111'), { source: 'company_users', id: '8f0c2a1e-1111-4111-8111-111111111111' });
  assert.deepEqual(parsePersonKey('admin_accounts:3'), { source: 'admin_accounts', id: '3' });
  for (const bad of ['Uabc123', 'ppe_users:1', 'company_users:', 'company_users:1;drop', 'tools_users:' + 'x'.repeat(65)]) assert.equal(parsePersonKey(bad), null, bad);
});

test('notify settings: the actions accept only account keys, need a person before switching on, and the save keeps only linked accounts of the company', async () => {
  const save = body => server.manageFirstAid(request('manage', { action: 'notify-save', ...body }));
  await assert.rejects(save({ enabled: true, people: [] }), /อย่างน้อย 1 คน/);
  await assert.rejects(save({ enabled: true, people: ['Uabcdef'] }), /ผู้รับไม่ถูกต้อง/);
  await assert.rejects(save({ enabled: true, people: 'company_users:1' }), error => error.status === 400);
  await assert.rejects(save({ enabled: true, people: Array.from({ length: 21 }, (_, i) => `company_users:${i}`) }), /ไม่เกิน 20/);
  await assert.rejects(save({ enabled: true, people: ['company_users:1'], lineGroupId: 'C1' }), /ช่องข้อมูล/);
  const mine = randomUUID(); const other = randomUUID(); const off = randomUUID();
  db.tables.fa_company_settings = [{ company_id: 'amt', notify_enabled: false, notify_line_people: [] }];
  db.tables.line_links = [
    { line_user_id: 'U1', account_source: 'company_users', account_id: mine, company_id: 'amt' },
    { line_user_id: 'U2', account_source: 'company_users', account_id: other, company_id: 'other' },
    { line_user_id: 'U3', account_source: 'company_users', account_id: off, company_id: 'amt' },
  ];
  db.tables.company_users = [
    { id: mine, username: 'nurse', display_name: 'พยาบาล', is_active: true, company_id: 'amt', allowed_modules: ['first-aid'] },
    { id: other, username: 'x', display_name: 'อื่น', is_active: true, company_id: 'other', allowed_modules: null },
    { id: off, username: 'gone', display_name: 'ลาออก', is_active: false, company_id: 'amt', allowed_modules: null },
  ];
  const r = await save({ enabled: true, people: [`company_users:${mine}`, `company_users:${other}`, `company_users:${off}`] });
  assert.deepEqual(r.people, [`company_users:${mine}`]);
  assert.equal(db.tables.fa_company_settings[0].notify_enabled, true);
  assert.deepEqual(db.tables.fa_company_settings[0].notify_line_people, [`company_users:${mine}`]);
  const loaded = await server.manageFirstAid(request('manage', { action: 'notify-load' }));
  assert.deepEqual(loaded.candidates.map(c => c.name), ['พยาบาล']);
  assert.equal(JSON.stringify(loaded).includes('U1'), false); // the LINE user id never reaches the page
  // one person with accounts in several companies who linked LINE through another company's account counts here too
  // (same username and password hash); someone else with the same username but another password does not
  const film = randomUUID(); const filmAmt = randomUUID(); const namesake = randomUUID(); const namesakeOther = randomUUID();
  db.tables.company_users.push(
    { id: film, username: 'Film', display_name: 'วนัชพร', is_active: true, company_id: 'amt', allowed_modules: null, password: 'hash-1' },
    { id: filmAmt, username: 'film', display_name: 'วนัชพร', is_active: true, company_id: 'gtr', allowed_modules: null, password: 'hash-1' },
    { id: namesake, username: 'Ann', display_name: 'แอน', is_active: true, company_id: 'amt', allowed_modules: null, password: 'hash-2' },
    { id: namesakeOther, username: 'Ann', display_name: 'แอนอีกคน', is_active: true, company_id: 'gtr', allowed_modules: null, password: 'hash-3' });
  db.tables.line_links.push(
    { line_user_id: 'U9', account_source: 'company_users', account_id: filmAmt, company_id: 'gtr' },
    { line_user_id: 'U8', account_source: 'company_users', account_id: namesakeOther, company_id: 'gtr' },
    { line_user_id: 'UA', account_source: 'admin_accounts', account_id: 3, company_id: 'admin' });
  db.tables.admin_accounts = [{ id: 3, username: 'jobs', display_name: 'Super Admin', is_active: true }];
  const again = await server.manageFirstAid(request('manage', { action: 'notify-load' }));
  assert.deepEqual(again.candidates.map(c => [c.key, c.name]), [[`company_users:${mine}`, 'พยาบาล'], [`company_users:${film}`, 'วนัชพร'], ['admin_accounts:3', 'Super Admin (jobs)']]);
  assert.equal(JSON.stringify(again).includes('hash-'), false);
});

test('shared bottles: uses since the last opening give an estimate of what is left; ml numbers are checked and only kept for shared items', async () => {
  const model = load('src/lib/first-aid/model.ts');
  const item = { id: 'b', name: 'Betadine scrub 500 ml', unit: 'ขวด', dispenseMode: 'shared', openLifeDays: null, containerMl: 500, useMl: 30, trackExpiry: true, min: 0 };
  const state = (uses, extra = {}) => ({ asOf: '2026-12-10', items: [{ ...item, ...extra }], thresholds: [{ itemId: 'b', locationId: 'L', min: 0, openedAt: '2026-12-01', openedLotCode: 'A', openedExpiry: '2028-01-01', openedUses: uses }] });
  let o = model.openedContainers(state(8), 'b', 'L')[0];
  assert.equal(model.openedUseLabel(o), 'ใช้ไป 8 ครั้ง ≈ 240/500 ml'); assert.equal(o.nearlyEmpty, false);
  o = model.openedContainers(state(14), 'b', 'L')[0];
  assert.equal(o.usedMl, 420); assert.equal(o.nearlyEmpty, true);
  assert.equal(model.openedContainers(state(40), 'b', 'L')[0].usedMl, 500); // never more than the bottle
  assert.equal(model.openedUseLabel(model.openedContainers(state(3, { useMl: null }), 'b', 'L')[0]), 'ใช้ไป 3 ครั้ง'); // no amount set: the count alone
  assert.equal(model.openedUseLabel(model.openedContainers(state(0), 'b', 'L')[0]), '');

  // the item action: ml numbers kept for a shared item, cleared for any other mode, use larger than the bottle refused
  const body = extra => ({ action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min: 0, trackExpiry: true, dispenseMode: 'shared', ...extra });
  await server.manageFirstAid(request('manage', body({ containerMl: 500, useMl: 30 })));
  assert.deepEqual([db.tables.fa_items[0].container_ml, db.tables.fa_items[0].use_ml], [500, 30]);
  await assert.rejects(server.manageFirstAid(request('manage', body({ containerMl: 100, useMl: 300 }))), /มากกว่าขนาดขวด/);
  await assert.rejects(server.manageFirstAid(request('manage', body({ useMl: -5 }))), error => error.status === 400);
  await server.manageFirstAid(request('manage', body({ dispenseMode: 'unit', containerMl: 500, useMl: 30 })));
  assert.deepEqual([db.tables.fa_items[0].container_ml, db.tables.fa_items[0].use_ml], [null, null]);
});

test('item warnings: a dispense of a warned item needs the acknowledgement, and the stored text comes from the register, not from the page', async () => {
  db.tables.fa_items[0].warning_note = 'อาจทำให้ง่วง';
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx())), /กดรับทราบคำเตือนของ Gauze/);
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx({ acknowledged: [randomUUID()] }))), /กดรับทราบคำเตือน/);
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx({ acknowledged: 'yes' }))), error => error.status === 400);
  assert.equal(db.rpcCalls.filter(row => row.name === 'fa_post_transaction').length, 0);
  await server.postFirstAidTransaction(request('transactions', tx({ acknowledged: [ids.item] })));
  const payload = db.rpcCalls.filter(row => row.name === 'fa_post_transaction').pop().args.p_payload;
  assert.deepEqual(payload.acknowledged, [{ itemId: ids.item, warning: 'อาจทำให้ง่วง' }]);
  // no warning: nothing to acknowledge and nothing stored
  db.tables.fa_items[0].warning_note = '';
  await server.postFirstAidTransaction(request('transactions', tx()));
  assert.equal('acknowledged' in db.rpcCalls.filter(row => row.name === 'fa_post_transaction').pop().args.p_payload, false);
  // the form fields: kept up to 300 characters, left alone when an older page does not send them
  const item = extra => ({ action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min: 0, trackExpiry: true, ...extra });
  await server.manageFirstAid(request('manage', item({ usageNote: ' ครั้งละ 1 แผ่น ', warningNote: 'ห้ามใช้กับแผลไฟไหม้' })));
  assert.deepEqual([db.tables.fa_items[0].usage_note, db.tables.fa_items[0].warning_note], ['ครั้งละ 1 แผ่น', 'ห้ามใช้กับแผลไฟไหม้']);
  await server.manageFirstAid(request('manage', item({})));
  assert.equal(db.tables.fa_items[0].warning_note, 'ห้ามใช้กับแผลไฟไหม้');
  await assert.rejects(server.manageFirstAid(request('manage', item({ warningNote: 'x'.repeat(301) }))), error => error.status === 400);
});

test('a unit cannot change after any lot or movement exists, including zero stock', async () => {
  db.tables.fa_lots[0].quantity = 0;
  const body = { action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'กล่อง', min: 1, trackExpiry: true };
  await assert.rejects(server.manageFirstAid(request('manage', body)), error => error.status === 409 && /หน่วยนับ/.test(error.message));
  assert.equal(db.tables.fa_items[0].unit, 'ซอง');
  assert.equal(db.calls.some(row => row.table === 'fa_items' && row.mutation), false);
  db.tables.fa_lots = [];
  await assert.rejects(server.manageFirstAid(request('manage', body)), error => error.status === 409);
});

test('expiry tracking cannot be enabled while existing physical stock has no expiry', async () => {
  db.tables.fa_items[0].track_expiry = false;
  db.tables.fa_lots[0].expiry = null;
  const body = { action: 'item', id: ids.item, name: 'Gauze', category: 'เวชภัณฑ์', unit: 'ซอง', min: 1, trackExpiry: true };
  await assert.rejects(server.manageFirstAid(request('manage', body)), /วันหมดอายุ/);
  assert.equal(db.tables.fa_items[0].track_expiry, false);
  db.tables.fa_lots[0].quantity = 0;
  await server.manageFirstAid(request('manage', body));
  assert.equal(db.tables.fa_items[0].track_expiry, true);
});

test('stable create IDs make uncertain item and location submissions safely retryable', async () => {
  for (const [action, body] of [
    ['item', { name: 'New item', generic: '', category: 'เวชภัณฑ์', unit: 'ซอง', min: 1, trackExpiry: true }],
    ['location', { name: 'New point', type: 'กระเป๋าฉุกเฉิน', area: 'Office', issueMode: 'self_service' }],
  ]) {
    const createId = randomUUID(); const input = { action, createId, ...body };
    const first = await server.manageFirstAid(request('manage', input));
    const second = await server.manageFirstAid(request('manage', input));
    assert.equal(first.id, createId); assert.equal(second.id, createId);
    const table = action === 'item' ? 'fa_items' : 'fa_locations';
    assert.equal(db.tables[table].filter(row => row.id === createId).length, 1);
    await assert.rejects(server.manageFirstAid(request('manage', { ...input, name: 'Changed after retry' })), error => error.status === 409);
    assert.equal(db.tables[table].find(row => row.id === createId).name, body.name);
  }
});

test('clinical visit retries retain the original record and normalize stored PostgreSQL time precision', async () => {
  const createId = randomUUID();
  const body = { action: 'visit', createId, date: validation.bangkokDate(), person: 'Visit Test', service: 'Rest', note: 'Test care note', timeIn: '09:30', timeOut: '10:15' };
  const first = await server.manageFirstAid(request('manage', body, { admin: true }));
  const stored = db.tables.fa_visits.find(row => row.id === createId);
  stored.time_in = '09:30:00'; stored.time_out = '10:15:00';
  const retry = await server.manageFirstAid(request('manage', body, { admin: true }));
  assert.equal(first.id, createId); assert.equal(retry.id, createId);
  assert.equal(db.tables.fa_visits.filter(row => row.id === createId).length, 1);
  await assert.rejects(server.manageFirstAid(request('manage', { ...body, note: 'Changed clinical content' }, { admin: true })), error => error.status === 409);
});

test('inspection writes require a stable UUID and pass the authoritative recorder to the atomic helper', async () => {
  const body = { action: 'inspection', locationId: ids.location, notes: 'Checked', hasIssue: false };
  await assert.rejects(server.manageFirstAid(request('manage', body)), /รหัสบันทึกผลตรวจ/);
  assert.equal(db.rpcCalls.length, 0);
  const createId = randomUUID();
  await server.manageFirstAid(request('manage', { ...body, createId }));
  const call = db.rpcCalls.find(row => row.name === 'fa_record_inspection');
  assert.equal(call.args.p_create_id, createId);
  assert.equal(call.args.p_company_id, 'amt');
  assert.equal(call.args.p_location_id, ids.location);
  assert.equal(call.args.p_actor_key, `tools_users:${ids.user}`);
});

test('transaction validation enforces exact dates, integer quantities, explicit idempotency and note rules', () => {
  assert.throws(() => validation.parseTransaction(tx({ idempotencyKey: '' })), /รหัสป้องกัน/);
  assert.throws(() => validation.parseTransaction(tx({ date: '2026-02-30' })), /วันที่/);
  assert.throws(() => validation.parseTransaction(tx({ date: '2099-01-01' })), /ล่วงหน้า/);
  assert.throws(() => validation.parseTransaction(tx({ lines: [{ itemId: ids.item, quantity: 0.5 }] })), /จำนวนเต็ม/);
  assert.throws(() => validation.parseTransaction(tx({ kind: 'dispose' })), /เหตุผล/);
  assert.throws(() => validation.manualPerson({ name: 'Guest', department: '' }), /หน่วยงาน/);
  assert.equal(validation.bangkokDate(new Date('2026-11-01T18:00:00Z')), '2026-11-02');
});

test('request size bounds apply without Content-Length and errors do not expose raw database details', async () => {
  await assert.rejects(validation.readJsonBody(new Request('https://example.test', { method: 'POST', body: 'x'.repeat(33000) })), error => error.status === 413);
  const response = server.firstAidFailure({ code: 'XX000', message: 'secret password server-host internal SQL' });
  assert.equal(response.status, 500);
  assert.equal(JSON.stringify(await response.json()).includes('secret'), false);
  assert.match(response.headers.get('cache-control'), /no-store/);
});

test('shared-use items: uses never deduct stock, opened container follows the shorter of label expiry and open life', () => {
  const model = load('src/lib/first-aid/model.ts');
  const eyewash = { id: 'eyewash', name: 'ยาล้างตา', generic: '', description: '', category: 'ยา', unit: 'ขวด', min: 1, trackExpiry: true, icon: 'bottle', imageUrl: null, hasImage: false, imageSource: '', dispenseMode: 'shared', openLifeDays: 28 };
  const state = { asOf: '2026-11-09', items: [eyewash], lots: [{ id: 'l1', itemId: 'eyewash', locationId: 'p1', code: 'A', expiry: '2027-06-30', quantity: 2 }],
    thresholds: [{ itemId: 'eyewash', locationId: 'p1', min: 1, openedAt: '2026-10-01', openedLotCode: 'A', openedExpiry: '2027-06-30' }] };
  const [opened] = model.openedContainers(state, 'eyewash', 'p1');
  assert.equal(opened.until, '2026-10-29'); // 28 days after opening beats the label expiry
  assert.equal(opened.expired, true);
  assert.equal(model.itemStatus(state, eyewash, 'p1').key, 'open_expired');
  assert.equal(model.balance(state, 'eyewash', 'p1'), 2); // spares untouched
  // Fresh bottle with no spares and min 0 is still usable.
  const fresh = { ...state, items: [{ ...eyewash, min: 0 }], lots: [], thresholds: [{ ...state.thresholds[0], min: 0, openedAt: '2026-11-01' }] };
  assert.equal(model.itemStatus(fresh, fresh.items[0], 'p1').key, 'ok');
  // Payload validation: usage is only 'use' | 'open', and 'open' is always a single container.
  const base = { idempotencyKey: randomUUID(), kind: 'issue', locationId: randomUUID(), date: '2026-11-09', requester: { name: 'x', department: 'y' } };
  const parsed = validation.parseTransaction({ ...base, lines: [{ itemId: randomUUID(), quantity: 3, usage: 'use' }] }, '2026-11-09');
  assert.equal(parsed.lines[0].usage, 'use');
  assert.throws(() => validation.parseTransaction({ ...base, lines: [{ itemId: randomUUID(), quantity: 2, usage: 'open' }] }, '2026-11-09'), /ครั้งละ 1/);
  assert.throws(() => validation.parseTransaction({ ...base, lines: [{ itemId: randomUUID(), quantity: 1, usage: 'refill' }] }, '2026-11-09'), /รูปแบบการใช้/);
});

test('fixed equipment: never offered for dispensing, worded as complete/missing, write-offs grouped by reason', () => {
  const model = load('src/lib/first-aid/model.ts');
  const base = { generic: '', description: '', category: 'อุปกรณ์', min: 1, trackExpiry: false, icon: 'device', imageUrl: null, hasImage: false, imageSource: '', openLifeDays: null };
  const scissors = { ...base, id: 'scissors', name: 'กรรไกร', unit: 'อัน', dispenseMode: 'fixed' };
  const aed = { ...base, id: 'aed', name: 'เครื่อง AED', unit: 'เครื่อง', dispenseMode: 'fixed', trackExpiry: true };
  const gloves = { ...base, id: 'gloves', name: 'ถุงมือยาง', unit: 'คู่', dispenseMode: 'unit' };
  assert.equal(model.isDispensable(scissors), false);
  assert.equal(model.isDispensable(gloves), true); // consumables filed under "อุปกรณ์" stay dispensable
  const state = { asOf: '2026-11-13', items: [scissors, aed, gloves], thresholds: [],
    lots: [{ id: 'a', itemId: 'scissors', locationId: 'p1', code: 'X', expiry: null, quantity: 1 }, { id: 'b', itemId: 'aed', locationId: 'p1', code: 'PAD', expiry: '2026-10-31', quantity: 1 }] };
  assert.equal(model.statusLabel(scissors, model.itemStatus(state, scissors).key), 'ครบ');
  assert.equal(model.statusLabel(gloves, model.itemStatus(state, gloves).key), 'หมด');
  // AED pads past their date: still physically there (can be written off or re-dated), shown as past due.
  const aedStatus = model.itemStatus(state, aed);
  assert.equal(aedStatus.key, 'expired');
  assert.equal(model.statusLabel(aed, aedStatus.key), 'เกินกำหนด');
  assert.equal(model.physicalQty(state, 'aed', 'p1'), 1);
  assert.equal(model.balance(state, 'aed', 'p1'), 0);
  assert.equal(model.writeOffReason('ชำรุด — จอแตก'), 'damaged');
  assert.equal(model.writeOffReason('สูญหาย'), 'lost');
  assert.equal(model.writeOffReason('ตรวจนับ 2026-11-13: นับได้ 0 ระบบ 1 (ไม่พบที่จุด — สูญหาย)'), 'lost');
  assert.equal(model.writeOffReason('ตรวจนับ 2026-11-13: นับได้ 3 ระบบ 5 (ใช้ไปโดยไม่ได้บันทึก)'), 'uncounted');
  assert.equal(model.writeOffReason('ตรวจนับ 2026-11-13: หมดอายุ 2026-10-01'), 'expired');
  assert.equal(model.writeOffReason('อื่น ๆ — บริจาค'), 'other');
  assert.equal(model.writeOffReason('อื่น ๆ — เสียหายจากน้ำท่วม'), 'damaged');
  assert.equal(model.writeOffReason('อื่น ๆ — หายตอนย้ายตู้'), 'lost');
});

test('shared default pictures: matched by keyword on the item name, brand-specific, own picture first', async () => {
  const d = load('src/lib/first-aid/default-images.ts');
  assert.equal(d.normalizeName('BETADINE SOLUTION (30 ml)'), 'betadine solution 30 ml');
  // Suggested keyword keeps the brand and drops strength / pack size.
  assert.equal(d.suggestKeyword('Paracetamol 500 mg'), 'paracetamol');
  assert.equal(d.suggestKeyword('ยาหยอดตา Hista-Oph'), 'hista oph');
  assert.equal(d.suggestKeyword('Burnol / ยาทาแผลไฟไหม้ 10 g'), 'burnol');
  assert.equal(d.suggestKeyword('ถุงมือยาง M'), 'ถุงมือยาง');
  assert.equal(d.suggestKeyword('Cotton ball sterile ถุงเล็ก'), 'cotton ball sterile');
  assert.equal(d.suggestKeyword('Gauze pad 3x3'), 'gauze pad');
  assert.equal(d.suggestKeyword('ยาธาตุน้ำขาว 60 ml'), 'ยาธาตุน้ำขาว');
  const defaults = [
    { id: 'para', keywords: ['paracetamol', 'พารา'] }, { id: 'ors', keywords: ['ors'] }, { id: 'cotton-ball', keywords: ['cotton ball'] },
    { id: 'betadine', keywords: ['betadine'] }, { id: 'betadine-scrub', keywords: ['betadine scrub'] }, { id: 'hista', keywords: ['hista oph'] },
  ];
  const pick = name => d.pickDefault(name, defaults)?.id || null;
  assert.equal(pick('Paracetamol'), 'para');
  assert.equal(pick('พาราเซตามอล 500 มก.'), 'para');
  assert.equal(pick('ORS ผงเกลือแร่'), 'ors');
  assert.equal(pick('Norgesic'), null); // "ors" must start a word
  assert.equal(pick('Cotton ball sterile ถุงใหญ่'), 'cotton-ball');
  assert.equal(pick('Cotton bud'), null); // a different product does not borrow the picture
  assert.equal(pick('BETADINE SCRUB 500 ML'), 'betadine-scrub'); // the longer keyword wins
  assert.equal(pick('BETADINE SOLUTION (30 ml)'), 'betadine');
  assert.equal(pick('Poly oph'), null); // another brand of eye drops keeps its pictogram
  assert.deepEqual(d.parseKeywords(' Paracetamol, พารา ;sara,  paracetamol '), ['paracetamol', 'พารา', 'sara']);
});

test('shared default pictures reach every company and the public page, never replace a company picture, and only admins manage them', async () => {
  db.storage = { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: `https://signed.test/${p}` })) }) }) };
  db.tables.fa_default_images = [{ id: randomUUID(), title: 'Gauze pad', keywords: ['gauze'], image_path: 'shared.defaults/abc.webp', image_source: '' }];
  // No picture of its own → the shared default; staff without admin rights do not receive the library itself.
  let state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.items[0].hasImage, false);
  assert.equal(state.items[0].imageDefault, true);
  assert.equal(state.items[0].imageUrl, 'https://signed.test/shared.defaults/abc.webp');
  assert.deepEqual(state.defaultImages, []);
  const pub = await server.loadPublicFirstAidState(token);
  assert.equal(pub.items[0].imageUrl, 'https://signed.test/shared.defaults/abc.webp');
  // Admin sees the library.
  state = await server.loadFirstAidState('amt', { ...actor(), isAdmin: true });
  assert.equal(state.defaultImages.length, 1);
  assert.deepEqual(state.defaultImages[0].keywords, ['gauze']);
  // The company's own picture always wins.
  db.tables.fa_items[0].image_path = `amt/${ids.item}/own.webp`;
  state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.items[0].hasImage, true);
  assert.equal(state.items[0].imageDefault, false);
  assert.equal(state.items[0].imageUrl, `https://signed.test/amt/${ids.item}/own.webp`);
  // Only an admin may create or change defaults.
  await assert.rejects(() => server.manageFirstAid(request('manage', { action: 'default-image-add', itemId: ids.item })), /ผู้ดูแลระบบ/);
  await assert.rejects(() => server.manageFirstAid(request('manage', { action: 'default-image-delete', id: db.tables.fa_default_images[0].id })), /ผู้ดูแลระบบ/);
  assert.equal(db.tables.fa_default_images.length, 1);
});

test('shared notes: the admin text shows for every company until the company writes its own, and it is what gets acknowledged', async () => {
  db.storage = { from: () => ({ createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: `https://signed.test/${p}` })) }) }) };
  // Only an admin writes shared notes; a text-only entry needs at least one note.
  const add = { action: 'default-note-add', title: 'Gauze pad', keywords: ['gauze'], usageNote: 'ปิดแผลหลังทำความสะอาด', warningNote: 'ห้ามใช้ซ้ำ' };
  await assert.rejects(() => server.manageFirstAid(request('manage', add)), /ผู้ดูแลระบบ/);
  await assert.rejects(() => server.manageFirstAid(request('manage', { ...add, usageNote: '', warningNote: ' ' }, { admin: true })), /อย่างน้อย 1 ช่อง/);
  await server.manageFirstAid(request('manage', add, { admin: true }));
  const entry = db.tables.fa_default_images[0];
  assert.deepEqual([entry.image_path, entry.usage_note, entry.warning_note], [null, 'ปิดแผลหลังทำความสะอาด', 'ห้ามใช้ซ้ำ']);
  // The company wrote nothing → the shared text, marked as shared; a text-only entry gives no picture.
  let item = (await server.loadFirstAidState('amt', actor())).items[0];
  assert.deepEqual([item.usageNote, item.usageNoteShared, item.warningNote, item.warningNoteShared, item.imageDefault], ['ปิดแผลหลังทำความสะอาด', true, 'ห้ามใช้ซ้ำ', true, false]);
  assert.equal((await server.loadPublicFirstAidState(token)).items[0].warningNote, 'ห้ามใช้ซ้ำ');
  // The shared warning has to be acknowledged, and the stored text is the shared one.
  await assert.rejects(server.postFirstAidTransaction(request('transactions', tx())), /กดรับทราบคำเตือนของ Gauze/);
  await server.postFirstAidTransaction(request('transactions', tx({ acknowledged: [ids.item] })));
  assert.deepEqual(db.rpcCalls.filter(row => row.name === 'fa_post_transaction').pop().args.p_payload.acknowledged, [{ itemId: ids.item, warning: 'ห้ามใช้ซ้ำ' }]);
  // The company's own warning wins and is what gets stored; its empty usage still falls back.
  db.tables.fa_items[0].warning_note = 'ของบริษัท';
  item = (await server.loadFirstAidState('amt', actor())).items[0];
  assert.deepEqual([item.usageNote, item.usageNoteShared, item.warningNote, item.warningNoteShared], ['ปิดแผลหลังทำความสะอาด', true, 'ของบริษัท', false]);
  await server.postFirstAidTransaction(request('transactions', tx({ acknowledged: [ids.item] })));
  assert.deepEqual(db.rpcCalls.filter(row => row.name === 'fa_post_transaction').pop().args.p_payload.acknowledged, [{ itemId: ids.item, warning: 'ของบริษัท' }]);
  // The admin edits or clears the shared text; an update without note keys leaves them alone.
  await server.manageFirstAid(request('manage', { action: 'default-image-update', id: entry.id, warningNote: '' }, { admin: true }));
  await server.manageFirstAid(request('manage', { action: 'default-image-update', id: entry.id, keywords: ['gauze', 'ก๊อซ'] }, { admin: true }));
  assert.deepEqual([entry.usage_note, entry.warning_note, entry.keywords], ['ปิดแผลหลังทำความสะอาด', '', ['gauze', 'ก๊อซ']]);
  await assert.rejects(() => server.manageFirstAid(request('manage', { action: 'default-image-update', id: entry.id, usageNote: 'x'.repeat(301) }, { admin: true })), error => error.status === 400);
});

test('admin overview: every company with a point, counts only and no names, refused to staff', async () => {
  await assert.rejects(() => server.loadFirstAidOverview(request('overview')), /ผู้ดูแลระบบ/);
  db.tables.fa_documents = [{ id: randomUUID(), company_id: 'amt', kind: 'issue', location_id: ids.location, date: validation.bangkokDate(), recording_mode: 'staff', requester: { name: 'Test Collector', department: 'Test Department' }, voided_at: null }];
  const doc = db.tables.fa_documents[0];
  db.tables.fa_movements = [{ id: randomUUID(), company_id: 'amt', document_id: doc.id, item_id: ids.item, location_id: ids.location, quantity: 2, usage: 'stock', created_at: new Date().toISOString() }];
  const view = await server.loadFirstAidOverview(request('overview', null, { admin: true }));
  assert.equal(view.months.length, 12);
  assert.deepEqual(view.companies.map(c => c.id), ['aab', 'amt']);
  const amt = view.companies.find(c => c.id === 'amt');
  const now = amt.months[11];
  assert.deepEqual([now.tickets, now.people], [1, 1]);
  // the same days of the month, for comparing an unfinished month; each table is read once for every company together
  assert.deepEqual([now.ticketsToDay, now.peopleToDay, now.monthOnly], [1, 1, 0]);
  assert.equal(db.calls.filter(call => call.table === 'fa_items').length, 1);
  assert.equal(amt.short, 'AMT');
  assert.equal(JSON.stringify(view).includes('Test Collector'), false);
});

test('admin overview and the company report count the same records to the same numbers', async () => {
  const visits = load('src/lib/first-aid/visits.ts');
  const today = validation.bangkokDate(); const month = today.slice(0, 7);
  db.tables.fa_items.push({ id: ids.movement, company_id: 'amt', name: 'Paracetamol', category: 'ยา', unit: 'เม็ด', min: 0, track_expiry: true, active: false });
  db.tables.fa_documents = []; db.tables.fa_movements = [];
  const ticket = (name, department, lines, extra = {}) => {
    const id = randomUUID(); const created_at = new Date().toISOString();
    db.tables.fa_documents.push({ id, company_id: 'amt', kind: 'issue', location_id: ids.location, date: today, actor_key: 'staff:1', recording_mode: 'staff', requester: name ? { name, department } : null, note: 'ปวดหัว / ไข้', voided_at: null, created_at, ...extra });
    for (const line of lines) db.tables.fa_movements.push({ id: randomUUID(), company_id: 'amt', document_id: id, item_id: ids.movement, location_id: ids.location, quantity: 1, usage: 'stock', created_at, ...line });
  };
  ticket('สมชาย ใจดี', 'ผลิต', [{}, { item_id: ids.item }]); // one visit, two medicines
  ticket('นายสมชาย  ใจดี', 'จป.', [{}], { recording_mode: 'self_service' }); // the same person, written differently
  ticket('สมหญิง ใจดี', 'ผลิต', [{ usage: 'open' }]); // a new bottle, for a headache → a visit
  ticket('สมหญิง ใจดี', 'ผลิต', [{ usage: 'open' }], { note: '' }); // a new bottle and nothing else → stock work
  ticket('', '', [{}], { note: '' });
  db.tables.company_employees.push({ id: randomUUID(), company_id: 'amt', emp_code: '009', first_name: 'นาย  มานะ', last_name: 'ขยันยิ่ง', department: 'ผลิต', is_active: false });
  ticket('มานะ ขยันยิ่ง', 'ผลิต', [{}]); ticket('มานะ ขยันยื่ง', 'ผลิต', [{}]); // the second is one letter off
  ticket('001', '', [{}]); ticket('Test Employee', 'Office', [{}]); // typed as a code before the code was in the register
  ticket('ยกเลิก แล้ว', 'ผลิต', [{}], { voided_at: new Date().toISOString() });
  const amt = (await server.loadFirstAidOverview(request('overview', null, { admin: true }))).companies.find(c => c.id === 'amt');
  const state = await server.loadFirstAidState('amt', actor());
  const history = await server.loadFirstAidHistory(request(`history?company_id=amt&from=${month}-01&to=${today}&voided=1`));
  assert.equal(history.first, today); // where the company's records start
  const { registerOf } = load('src/lib/first-aid/register.ts');
  const report = visits.countVisits(visits.visitsOf(history.events, [...state.items, ...state.archivedItems], registerOf([...state.employees, ...state.formerEmployees])).visits);
  const now = amt.months[11];
  // two spellings of a former employee's name and the employee code of another are three tickets of two people
  assert.deepEqual([report.visits, report.people, report.unnamed, report.selfService], [8, 4, 1, 1]);
  assert.deepEqual([now.tickets, now.people, now.tickets - now.identified, now.selfService], [8, 4, 1, 1]);
  assert.deepEqual([state.employees.map(e => e.name), state.formerEmployees.map(e => e.name)], [['Test Employee'], ['นาย มานะ ขยันยิ่ง']]);
  assert.deepEqual(amt.health.map(h => [h.group, h.count, h.byMonth[11]]), [['fever', 8, 8]]);
  assert.deepEqual(amt.meds.map(m => [m.name, m.count]), [['Paracetamol', 8], ['Gauze', 1]]);
  assert.equal(amt.lastIssue, today);
});

test('admin overview and the stock tab of the report agree on what the stock needs', async () => {
  const { stockTodo, todoCount } = load('src/lib/first-aid/stock-todo.ts');
  const today = validation.bangkokDate(); const inDays = n => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const item = (name, extra = {}) => { const id = randomUUID(); db.tables.fa_items.push({ id, company_id: 'amt', name, category: 'ยา', unit: 'เม็ด', min: 0, track_expiry: true, active: true, ...extra }); return id; };
  const lot = (item_id, quantity, expiry, location_id = ids.location) => db.tables.fa_lots.push({ id: randomUUID(), company_id: 'amt', item_id, location_id, code: `L${db.tables.fa_lots.length}`, expiry, quantity });
  const second = randomUUID(); db.tables.fa_locations.push({ id: second, company_id: 'amt', name: 'AMT second point', type: 'กระเป๋าพยาบาล', issue_mode: 'staff', active: true, public_token_hash: null });
  const para = item('Paracetamol', { min: 20 }); db.tables.fa_location_items.push({ id: randomUUID(), company_id: 'amt', item_id: para, location_id: ids.location, min: 20 });
  lot(para, 5, inDays(-1)); lot(para, 10, inDays(30)); lot(para, 4, inDays(90), second); // one expired, two inside 90 days, below its minimum
  const syrup = item('Syrup'); lot(syrup, 0, inDays(200)); // used up
  const mask = item('Mask'); lot(mask, 3, null); // no date yet: cannot be dispensed
  const splint = item('Splint', { track_expiry: false }); lot(splint, 2, null); // needs no date
  item('Never stocked'); item('Removed', { active: false });
  db.tables.fa_inspections = [{ id: randomUUID(), company_id: 'amt', location_id: ids.location, date: today, ok: true, issues: '', inspector: 'x' }];
  const amt = (await server.loadFirstAidOverview(request('overview', null, { admin: true }))).companies.find(c => c.id === 'amt');
  const state = await server.loadFirstAidState('amt', actor()); const todo = stockTodo(state);
  assert.deepEqual([todo.expired.length, todo.soon.length, todo.undated.length, todo.withMin, todo.items, todo.points.length, todo.uncounted.map(p => p.id)], [1, 2, 1, 2, 6, 2, [second]]);
  assert.deepEqual([amt.expiredLots, amt.nearLots, amt.pendingLots, amt.withMin, amt.items, amt.points, amt.points - amt.countedThisMonth], [1, 2, 1, 2, 6, 2, 1]);
  assert.deepEqual(todo.refill.map(r => [r.item.name, r.st.key]).sort(), amt.refill.map(r => [r.name, r.out ? 'out' : 'low']).sort());
  assert.equal(todo.refill.length, amt.low + amt.out);
  // One point only counts what stands there, and a past month asks for that month's stock take.
  assert.deepEqual([stockTodo(state, second).soon.length, stockTodo(state, second).uncounted.length, stockTodo(state, ids.location).uncounted.length, stockTodo(state, ids.location, '2020-01').uncounted.length], [1, 1, 0, 1]);
  assert.equal(todoCount(todo), 5); // expired, undated, soon, refill, count
});

test('history comes in pages of 1,000 tickets, so a busy year is not cut short', async () => {
  db.tables.fa_documents = Array.from({ length: 1500 }, (_, i) => ({ id: randomUUID(), company_id: 'amt', kind: 'issue', location_id: ids.location, date: '2026-11-02', actor_key: 'staff:1', recording_mode: 'staff', requester: null, note: '', voided_at: null, created_at: `2026-11-02T0${i % 10}:00:00Z` }));
  db.tables.fa_movements = db.tables.fa_documents.map(d => ({ id: randomUUID(), company_id: 'amt', document_id: d.id, item_id: ids.item, location_id: ids.location, quantity: 1, usage: 'stock' }));
  const history = await server.loadFirstAidHistory(request('history?company_id=amt&from=2026-11-01&to=2026-11-30'));
  assert.deepEqual([history.events.length, new Set(history.events.map(e => e.documentId)).size, history.truncated], [1500, 1500, false]);
});

test('report counting rules: one ticket is one visit, one name is one person, what a visit counts as', () => {
  const rules = load('src/lib/first-aid/visits.ts');
  const para = { id: ids.item, name: 'Paracetamol', generic: '', description: '', category: 'ยา', unit: 'เม็ด', dispenseMode: 'unit' };
  const make = (name, unit = 'ชิ้น', extra = {}) => ({ id: randomUUID(), name, generic: '', description: '', category: 'ยา', unit, dispenseMode: 'unit', ...extra });
  const mask = make('หน้ากากอนามัย'); const gauze = make('ผ้าก๊อซ'); const silver = make('Silverderm cream', 'หลอด'); const ors = make('ORS', 'ซอง'); const balm = make('ยาหม่อง', 'ขวด', { dispenseMode: 'shared' }); const oldPara = make('paracetamol ', 'เม็ด');
  const items = [para, mask, gauze, silver, ors, balm, oldPara];
  const ev = (doc, date, who, extra = {}) => ({ id: randomUUID(), documentId: doc, date, datePrecision: 'day', kind: 'issue', itemId: para.id, locationId: ids.location, quantity: 1, usage: 'stock', allocations: [],
    requester: who ? { id: null, name: who, department: 'ผลิต' } : null, recipientPerson: null, recipient: '', onBehalf: false, note: '', recordedBy: { id: 'x', name: 'x', identityMethod: 'authenticated_session' }, recordingMode: 'staff', recordedAt: `${date}T02:30:00Z`, voided: null, ...extra });

  // one name is one person: title, spacing, letter case, department and register code do not matter; nobody is nobody
  const key = (name, extra = {}) => rules.personKey({ name, department: '', ...extra });
  for (const same of ['สมชาย ใจดี', 'นายสมชาย ใจดี', 'นาย สมชาย  ใจดี', ' สมชายใจดี', 'คุณสมชาย ใจดี', 'สมชาย\u200b ใจดี']) assert.equal(key(same), 'สมชายใจดี', same);
  assert.equal(key('น.ส.สมหญิง ใจดี'), key('นางสาวสมหญิง ใจดี')); assert.equal(key('Mr. John Doe'), key('JOHN DOE')); assert.equal(key('สมชาย ใจดี', { code: 'E1' }), key('สมชาย ใจดี'));
  for (const name of ['นายิกา ใจดี', 'คุณากร ใจดี', 'Mrinal Sen', 'Missy']) assert.equal(key(name), name.replace(' ', '').toLowerCase(), `${name} only starts like a title`);
  assert.deepEqual([key('ไม่ระบุ'), key(''), rules.personKey(null), key('', { code: 'E1' })], ['', '', '', '#e1']);

  const month = [
    ev('d1', '2026-11-03', 'สมชาย ใจดี'), ev('d1', '2026-11-03', 'สมชาย ใจดี', { itemId: gauze.id }),  // one ticket, two medicines
    ev('d2', '2026-11-05', 'นายสมชาย ใจดี', { requester: { name: 'นายสมชาย ใจดี', department: 'จป.' } }), // the same person, another department
    ev('d3', '2026-11-21', 'สมหญิง ใจดี', { recordingMode: 'self_service', itemId: mask.id }),
    ev('d4', '2026-11-22', null), ev('d5', '2026-11-22', 'ไม่ระบุ'),                                     // two visits that name nobody
    ev('d6', '2026-11-23', 'ใครสักคน', { voided: { at: 'x', by: 'x', reason: 'x' } }), ev('d7', '2026-11-24', 'ใครสักคน', { kind: 'receive' }),
    ev('d8', '2026-11-25', 'ผู้ดูแล', { itemId: balm.id, usage: 'open' }),                               // only opens a bottle: stock work
    ev('d9', '2026-11-26', 'สมศรี ใจดี', { itemId: balm.id, usage: 'open', note: 'ปวดเมื่อย' }),          // opens a bottle for somebody in pain
    ev('d10', '2026-11-27', 'สมศรี ใจดี', { itemId: balm.id, usage: 'open', note: 'ปวดเมื่อย' }), ev('d10', '2026-11-27', 'สมศรี ใจดี', { itemId: balm.id, usage: 'use', quantity: 2, note: 'ปวดเมื่อย' }),
  ];
  const { visits, openings } = rules.visitsOf(month, items);
  assert.deepEqual(rules.countVisits(visits), { visits: 7, people: 3, unnamed: 2, ill: 5, wound: 1, supply: 1, selfService: 1, imported: 0, monthOnly: 0 });
  assert.deepEqual(openings.map(e => e.documentId), ['d8']);
  const at = id => visits.find(v => v.id === id);
  assert.deepEqual(at('d9').lines.map(l => [l.name, l.quantity, l.unit, l.opened]), [['ยาหม่อง', 1, 'ขวด', true]]);
  assert.deepEqual(at('d10').lines.map(l => [l.name, l.quantity, l.unit, l.opened]), [['ยาหม่อง', 2, 'ครั้ง', true]], 'opened and used = taken once');
  assert.deepEqual([at('d2').department, at('d5').department, at('d5').name], ['จป.', 'ผลิต', '']);
  const split = rules.visitsOf([ev('s1', '2026-11-03', 'ก', { quantity: 2 }), ev('s1', '2026-11-03', 'ก', { quantity: 3 })], items).visits[0];
  assert.deepEqual(split.lines.map(l => [l.name, l.quantity]), [['Paracetamol', 5]], 'the same medicine out of two lots');
  // the first 5 days only: two visits, one person
  assert.deepEqual([rules.countVisits(rules.upToDay(visits, 5)).visits, rules.countVisits(rules.upToDay(visits, 5)).people], [2, 1]);
  // Excel rows dated to a whole month count, but never as "the first days"
  const imported = rules.visitsOf([ev('m1', '2026-10-01', null, { recordingMode: 'legacy', datePrecision: 'month' })], items).visits;
  assert.deepEqual([rules.countVisits(imported).imported, rules.countVisits(imported).monthOnly, rules.upToDay(imported, 31).length, imported[0].time], [1, 1, 0, '']);
  // 02:30 UTC is 09:30 in Bangkok; a ticket keyed in on a later day has no hour
  assert.deepEqual([at('d1').time, rules.visitsOf([ev('t2', '2026-11-03', 'ก', { recordedAt: '2026-11-05T02:30:00Z' })], items).visits[0].time], ['09:30', '']);

  // several medicines on a ticket: the stated symptom, then the more specific complaint, whatever the order of the lines
  const counts = (note, ...list) => [list, [...list].reverse()].map(order => rules.visitsOf(order.map(i => ev('x', '2026-11-03', 'ก', { itemId: i.id, note })), items).visits[0]).map(v => `${v.group}/${v.source}/${v.pile}`);
  assert.deepEqual(counts('', para, gauze), Array(2).fill('wound/medicine/wound'));
  assert.deepEqual(counts('', mask, para), Array(2).fill('fever/medicine/ill'));
  assert.deepEqual(counts('บาดแผล', gauze, silver), Array(2).fill('burn/chip/wound'));
  assert.deepEqual(counts('ปวดท้อง / ท้องเสีย', para, ors), Array(2).fill('diarrhea/chip/ill'));
  assert.deepEqual(counts('เติมกล่องประจำทีม', para, gauze), Array(2).fill('none/chip/supply'));
  // the same medicine entered twice in the register is one row
  const keys = rules.visitsOf([ev('k1', '2026-11-03', 'ก'), ev('k2', '2026-11-04', 'ก', { itemId: oldPara.id })], items).visits.map(v => v.lines[0].key);
  assert.equal(keys[0], keys[1]);

  // names one letter apart are pointed out, not merged; short names are left alone
  const { oneLetterApart } = load('src/lib/first-aid/names.ts');
  assert.deepEqual([oneLetterApart('สมชายใจดี', 'สมชาญใจดี'), oneLetterApart('สมชายใจดี', 'สมชายใจด'), oneLetterApart('สมชายใจดี', 'สมหญิงใจดี'), oneLetterApart('เอก', 'เอ')], [true, true, false, false]);
  const pair = rules.visitsOf([ev('p1', '2026-11-03', 'สมชาย ใจดี'), ev('p2', '2026-11-04', 'สมชาญ ใจดี'), ev('p3', '2026-11-05', 'มานะ ขยัน')], items).visits;
  assert.deepEqual([rules.countVisits(pair).people, rules.similarPeople(pair)], [3, [['สมชายใจดี', 'สมชาญใจดี']]]);
  // with the employee register the typing mistake is counted as the person it belongs to, and the ticket still says what was typed
  const { registerOf } = load('src/lib/first-aid/register.ts'); const staff = (...names) => registerOf(names.map((name, i) => ({ id: `company:${i}`, code: `10${i}`, name, department: '' })));
  const known = staff('นาย สมชาย  ใจดี', 'มานะ ขยัน'); const merged = rules.visitsOf([ev('p1', '2026-11-03', 'สมชาย ใจดี'), ev('p2', '2026-11-04', 'สมชาญ ใจดี'), ev('p3', '2026-11-05', '101'), ev('p4', '2026-11-06', 'สมหญิง ใจดี')], items, known).visits;
  assert.deepEqual(merged.map(v => [v.person, v.name, v.typed]), [['สมชายใจดี', 'สมชาย ใจดี', ''], ['สมชายใจดี', 'สมชาย ใจดี', 'สมชาญ ใจดี'], ['มานะขยัน', 'มานะ ขยัน', '101'], ['สมหญิงใจดี', 'สมหญิง ใจดี', '']]);
  assert.deepEqual([rules.countVisits(merged).people, rules.similarPeople(merged, known), rules.countedAs(merged)], [3, [], [{ typed: 'สมชาญ ใจดี', name: 'สมชาย ใจดี' }, { typed: '101', name: 'มานะ ขยัน' }]]);
  // two employees who are one letter apart are two people, and a name between them belongs to neither
  const twins = staff('สมชาย ใจดี', 'สมชาญ ใจดี'); const both = rules.visitsOf([ev('p1', '2026-11-03', 'สมชาย ใจดี'), ev('p2', '2026-11-04', 'สมชาญ ใจดี'), ev('p3', '2026-11-05', 'สมชาน ใจดี')], items, twins).visits;
  assert.deepEqual([rules.countVisits(both).people, rules.countedAs(both), rules.similarPeople(both, twins).length], [3, [], 2]);
});

test('employee register: what counts as the same name, who is offered while typing, and what the open QR page may show', () => {
  const { bareName, foldName } = load('src/lib/first-aid/names.ts'); const reg = load('src/lib/first-aid/register.ts');
  // keystrokes that look the same on screen are the same name
  for (const [typed, right] of [['น้\u0E4D\u0E32ฝน', 'น้ำฝน'], ['น\u0E33\u0E49ฝน', 'น้ำฝน'], ['ป\u0E48\u0E34น', 'ปิ่น'], ['เเก้ว', 'แก้ว'], ['สิทธ\u0E4C\u0E34', 'สิทธิ์']]) assert.equal(foldName(typed), right);
  assert.deepEqual(['นาย  สมชาย\tใจดี', 'นางสาวสมหญิง ใจดี', 'คุณ สมชาย ใจดี', 'คุณวุฒิ ใจดี', 'Mr. Zhang San'].map(bareName), ['สมชาย ใจดี', 'สมหญิง ใจดี', 'สมชาย ใจดี', 'คุณวุฒิ ใจดี', 'Zhang San']);

  const people = [['company:1', '101\t', 'นาย สมชาย  ใจดี', 'ผลิต'], ['company:2', '102', 'นางสาวสมหญิง รักงาน', ''], ['company:3', '103', 'สมชาย กล้าหาญ', 'Store'], ['company:4', '104', 'สม ยอดดี', 'Store'], ['company:5', '', 'Mr. Zhang San', 'R&D'],
    ['company:6', '106', 'วันดี มีสุข', 'ผลิต'], ['company:7', '107', 'วันดี มีสุข', 'บัญชี'], ['company:8', '108', 'กานดา ศรีสุข', 'บัญชี'], ['ppe:8', 'P8', 'กานดา ศรีสุข', 'Accounting']].map(([id, code, name, department]) => ({ id, code, name, department }));
  const register = reg.registerOf(people); const find = typed => reg.findEmployee(register, typed)?.id || '';
  assert.deepEqual(['101', ' 101 ', 'สมชายใจดี', 'นายสมชาย ใจดี', 'zhang san', 'สมชาย', 'สมชาญ ใจดี', '10', ''].map(find), ['company:1', 'company:1', 'company:1', 'company:1', 'company:5', '', '', '', '']);
  // two people with one name are never chosen between; the register proper wins over the PPE list
  assert.deepEqual([find('วันดี มีสุข'), find('107'), find('กานดา ศรีสุข'), find('p8')], ['', 'company:7', 'company:8', 'ppe:8']);

  // staff: first name, surname, any part or the code; one letter off only when nobody fits
  const offer = (typed, limit) => reg.suggestEmployees(register, typed, limit).map(s => `${s.near ? '~' : ''}${s.employee.id.slice(-1)}`).join('');
  assert.deepEqual([offer('ส'), offer('สม'), offer('สมชาย'), offer('ใจดี'), offer('นายสมชาย ใ'), offer('102'), offer('san'), offer('10', 3)], ['', '4312', '31', '1', '1', '2', '5', offer('10').slice(0, 3)]);
  assert.deepEqual([offer('สมชาญ ใจ'), offer('รักงาณ'), offer('สมหยิง'), offer('ไม่มีคนนี้')], ['~1', '~2', '~2', '']);

  // QR: nothing until the first name is complete, then full names only, five at most, never a code or a department
  const qr = typed => reg.namesForQr(register, typed);
  for (const nothing of ['', 'ส', 'สมชา', 'สมหญ', 'ใจดี', 'กล้าหาญ', '10', 'สมชาญ', 'สมชาย มีสุข']) assert.deepEqual(qr(nothing), [], nothing);
  assert.deepEqual(qr('นายสมชาย'), [{ name: 'สมชาย กล้าหาญ', department: true, match: 'part' }, { name: 'สมชาย ใจดี', department: true, match: 'part' }]);
  assert.deepEqual([qr('สมหญิง'), qr('สมหญิง รักงาน'), qr('สมหญิง รักงาณ')], ['part', 'exact', 'near'].map(match => [{ name: 'สมหญิง รักงาน', department: false, match }]));
  assert.deepEqual([qr('101'), qr('102')], [[{ name: '', department: true, match: 'code' }], [{ name: '', department: false, match: 'code' }]]);
  assert.deepEqual([qr('วันดี มีสุข'), qr('กานดา ศรีสุข')], [[{ name: 'วันดี มีสุข', department: false, match: 'exact' }], [{ name: 'กานดา ศรีสุข', department: true, match: 'exact' }]]);
  // "-" and a name in the code column are not codes: whoever types "-" to stay unnamed is not taken for that employee
  const odd = reg.registerOf([{ id: 'company:1', code: '-', name: 'สมชาย ใจดี', department: 'ผลิต' }, { id: 'company:2', code: 'นางสาวสมหญิง', name: 'สมหญิง รักงาน', department: '' }]);
  assert.deepEqual([reg.findEmployee(odd, '-'), reg.findEmployee(odd, 'นางสาวสมหญิง'), reg.registeredPerson(odd, '-'), reg.namesForQr(odd, '-'), reg.suggestEmployees(odd, '--'), reg.suggestEmployees(odd, 'มานะ')], [null, null, null, [], [], []]);
  const many = reg.registerOf(Array.from({ length: 9 }, (_, i) => ({ id: `company:${i}`, code: '', name: `สมชาย นามสกุล${i}`, department: '' })));
  assert.equal(reg.namesForQr(many, 'สมชาย').length, 5);
});

test('QR page: a name is offered only by the rule, without code or department, for this cabinet only and not without end', async () => {
  const ask = (name, opts = {}) => server.postPublicFirstAidTransaction(new NextRequest(`https://tools.eashe.org/api/first-aid/public/${token}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: opts.origin || 'https://tools.eashe.org', 'x-forwarded-for': opts.ip || '203.0.113.1' }, body: JSON.stringify({ type: 'who', name, ...opts.body }) }), opts.token || token);
  db.tables.company_employees.push({ id: randomUUID(), company_id: 'amt', emp_code: '777', first_name: 'Test', last_name: 'Leaver', department: 'Store', is_active: false });
  assert.deepEqual(await ask('Test'), { names: [{ name: 'Test Employee', department: true, match: 'part' }] }); // not the one who has left
  assert.deepEqual([await ask('Tes'), await ask('Employee'), await ask('')], Array(3).fill({ names: [] }));
  assert.doesNotMatch(JSON.stringify([await ask('Test Employee'), await ask('001'), await ask('Test Emploxee')]), /001|Office/);
  // another company's people are out of reach, by name and by code
  const other = Object.assign(db.tables.company_employees.find(row => row.company_id === 'aab'), { emp_code: '900100' });
  assert.deepEqual([await ask(other.emp_code), await ask(`${other.first_name} ${other.last_name}`)], Array(2).fill({ names: [] }));
  // only a live self-service link, from this site, with nothing else in the question
  await assert.rejects(ask('Test', { token: 'b'.repeat(64) }), error => error.status === 404);
  await assert.rejects(ask('Test', { origin: 'https://evil.example' }), error => error.status === 403);
  await assert.rejects(ask('Test', { body: { company_id: 'aab' } }), error => error.status === 400);
  db.tables.fa_locations[0].issue_mode = 'controlled'; await assert.rejects(ask('Test'), error => error.status === 403); db.tables.fa_locations[0].issue_mode = 'self_service';
  // sixty questions in ten minutes from one phone, then it stops answering; the next phone is not affected
  for (let i = 0; i < 60; i += 1) await ask('Test', { ip: '203.0.113.9' });
  await assert.rejects(ask('Test', { ip: '203.0.113.9' }), error => error.status === 429);
  assert.equal((await ask('Test', { ip: '203.0.113.10' })).names.length, 1);
  assert.equal(db.rpcCalls.length, 0); // nothing is recorded by asking
});

test('illness Excel: the pivots count visits, the same number as the page, and carry no names', async () => {
  const rules = load('src/lib/first-aid/visits.ts'); const { HEALTH_GROUPS } = load('src/lib/first-aid/health.ts'); const { healthWorkbook } = load('src/lib/first-aid/report-export.ts');
  const item = (name) => ({ id: randomUUID(), name, generic: '', description: '', category: 'ยา', unit: 'เม็ด', dispenseMode: 'unit' });
  const para = item('Paracetamol'); const cpm = item('CPM'); const gauze = item('Gauze');
  const ev = (doc, i, department) => ({ id: randomUUID(), documentId: doc, date: '2026-11-03', datePrecision: 'day', kind: 'issue', itemId: i.id, locationId: 'L1', quantity: 2, usage: 'stock', allocations: [], requester: { name: 'Somchai Collector', department }, recipientPerson: null, recipient: '', onBehalf: false, note: '', recordedBy: { id: 'u', name: 'Nurse Name' }, recordingMode: 'staff', recordedAt: '2026-11-03T02:00:00Z', voided: null });
  const visits = rules.visitsOf([ev('a', para, 'ผลิต'), ev('a', cpm, 'ผลิต'), ev('b', para, 'ผลิต'), ev('c', gauze, 'Store')], [para, cpm, gauze]).visits;
  const label = new Map(HEALTH_GROUPS.map(g => [g.id, g]));
  const rows = rules.visitRows(visits, [{ id: 'L1', name: 'Cabinet 1' }]).map(r => ({ ...r, group: label.get(r.group).label, illness: label.get(r.group).illness, pile: rules.PILE_LABEL[r.pile] }));
  assert.deepEqual([rows.length, rows.filter(r => r.counts).length], [4, 3]);
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await healthWorkbook('amt', ['2026-10', '2026-11'], rows, HEALTH_GROUPS, Object.values(rules.PILE_LABEL), [], '', '2026-12-25'));
  const table = name => { const out = []; wb.getWorksheet(name).eachRow((row, n) => { if (n > 3) out.push(row.values.slice(1, 5)); }); return out; };
  assert.deepEqual(table('สรุปรายเดือน').map(r => [r[0], r[3]]), [['ปวดหัว / ไข้ / ปวดทั่วไป', 1], ['แพ้ / คัน / ผื่น', 1], ['แผล / ทำแผล', 1], ['รวม เจ็บป่วย', 2], ['รวม บาดแผล', 1], ['รวม ของใช้ / เติมกล่อง', 0], ['มาเบิกทั้งหมด', 3]]);
  assert.equal(table('สรุปตามแผนก').length, 2);
  assert.equal(/Somchai|Nurse/.test(JSON.stringify(rows)), false);
});

test('health watch: 4 visits in 30 days or 8 in 90, a day counts once, supplies and unnamed tickets are left out', () => {
  const watch = load('src/lib/first-aid/health-watch.ts'); const { visitsOf } = load('src/lib/first-aid/visits.ts');
  const item = { id: ids.item, name: 'Paracetamol 500 mg', generic: '', description: '', category: 'ยา', unit: 'เม็ด', dispenseMode: 'unit' };
  const mask = { id: randomUUID(), name: 'หน้ากากอนามัย', generic: '', description: '', category: 'เวชภัณฑ์', unit: 'ชิ้น', dispenseMode: 'unit' };
  const ev = (date, who, extra = {}) => ({ id: randomUUID(), documentId: randomUUID(), date, datePrecision: 'day', kind: 'issue', itemId: item.id, locationId: ids.location, quantity: 1, usage: 'stock', allocations: [],
    requester: who ? { id: who, code: who.toUpperCase(), name: `คุณ ${who}`, department: 'ผลิต' } : null, recipientPerson: null, recipient: '', onBehalf: false, note: 'ปวดหัว / ไข้', recordedBy: { id: 'x', name: 'x', identityMethod: 'authenticated_session' }, recordingMode: 'staff', recordedAt: `${date}T02:00:00Z`, voided: null, ...extra });
  const today = '2026-12-11';
  const events = [
    // a: four different days inside 30 days → listed
    ev('2026-12-10', 'a'), ev('2026-12-05', 'a'), ev('2026-11-28', 'a'), ev('2026-11-20', 'a'),
    // b: four tickets but two on the same day → three visits → one short → "near"
    ev('2026-12-09', 'b'), ev('2026-12-09', 'b'), ev('2026-12-01', 'b'), ev('2026-11-25', 'b'),
    // c: three illness days and a box of masks → the masks do not count → near, not listed
    ev('2026-12-08', 'c'), ev('2026-12-02', 'c'), ev('2026-11-27', 'c'), ev('2026-12-10', 'c', { itemId: mask.id, note: 'เติมกล่องประจำทีม' }),
    // d: eight days spread over 90 days, only two of them in the last 30 → listed by the long rule
    ...['2026-12-03', '2026-11-15', '2026-11-05', '2026-10-28', '2026-10-20', '2026-10-10', '2026-10-01', '2026-09-20'].map(d => ev(d, 'd')),
    // e: two days only → not on any list
    ev('2026-12-04', 'e'), ev('2026-11-30', 'e'),
    // nobody named, a cancelled ticket, and one older than the window
    ev('2026-12-06', null), ev('2026-12-07', 'a', { voided: { at: 'x', by: 'x', reason: 'x' } }), ev('2026-09-01', 'a'),
  ];
  const result = watch.healthWatch(visitsOf(events, [item, mask]).visits, today);
  assert.deepEqual(result.people.map(p => [p.key, p.level, p.counts]), [['a', 'watch', [4, 4]], ['d', 'watch', [2, 8]], ['b', 'near', [3, 3]], ['c', 'near', [3, 3]]]);
  assert.equal(result.from, '2026-09-13');
  assert.equal(result.unnamed, 1);
  assert.deepEqual([result.people[0].name, result.people[0].department, result.people[0].visits.length, result.people[0].visits.at(-1).date], ['คุณ a', 'ผลิต', 4, '2026-12-10']);
  // five people of one department with the same complaint inside 30 days → a cluster
  assert.deepEqual(result.clusters.map(c => [c.department, c.group, c.people]), [['ผลิต', 'fever', 5]]);
  // visits without a department never form a cluster, and one name in two departments is still one person
  const loose = ['สมชาย ใจดี', 'สมหญิง รักงาน', 'มานะ ขยัน'].map(name => ev('2026-12-08', 'x', { requester: { name, department: 'ไม่ระบุ' } }));
  assert.equal(watch.healthWatch(visitsOf(loose, [item]).visits, today).clusters.length, 0);
  const moved = ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08'].map((d, i) => ev(d, 'x', { requester: { name: i % 2 ? 'สมชาย ใจดี' : 'นายสมชาย  ใจดี', department: i % 2 ? 'ผลิต' : 'จป.', code: i === 1 ? 'E1' : '' } }));
  assert.deepEqual(watch.healthWatch(visitsOf(moved, [item]).visits, today).people.map(p => [p.level, p.counts, p.name, p.department]), [['watch', [4, 4], 'สมชาย ใจดี', 'ผลิต']]);
  // two spellings one letter apart are shown side by side, still counted as two
  const typo = [ev('2026-12-08', 'x', { requester: { name: 'สมชาย ใจดี', department: 'ผลิต' } }), ev('2026-12-09', 'x', { requester: { name: 'สมชาญ ใจดี', department: 'ผลิต' } })];
  assert.deepEqual(watch.healthWatch(visitsOf(typo, [item]).visits, today).similar.map(pair => pair.map(p => [p.name, p.visits.length])), [[['สมชาย ใจดี', 1], ['สมชาญ ใจดี', 1]]]);
  // unless the register knows which spelling is right: then it is one person, and the page says which name was counted as whom
  const register = load('src/lib/first-aid/register.ts').registerOf([{ id: 'company:1', code: '', name: 'นายสมชาย ใจดี', department: 'ผลิต' }]);
  const told = watch.healthWatch(visitsOf(typo, [item], register).visits, today, register);
  assert.deepEqual([told.similar, told.merged], [[], [{ typed: 'สมชาญ ใจดี', name: 'สมชาย ใจดี' }]]);
});

test('current QR: shown again without changing it, older links adopted only when they match, token never in any state', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const point = () => db.tables.fa_locations[0];
  const link = `https://tools.eashe.org/first-aid/take/${token}`;
  // A QR made before links were kept: the server only knows the fingerprint.
  let state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.locations[0].hasPublicLink, true);
  assert.equal(state.locations[0].qrViewable, false);
  assert.deepEqual(await server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location })), { ok: true, known: false });
  assert.equal(point().public_token, undefined);
  // Someone else's or an old link is refused and nothing is stored.
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'qr-adopt', locationId: ids.location, link: `https://tools.eashe.org/first-aid/take/${'b'.repeat(64)}` })), /ไม่ใช่ QR ที่ใช้งานอยู่/);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'qr-adopt', locationId: ids.location, link: 'https://tools.eashe.org/first-aid' })), /ไม่ใช่ QR ที่ใช้งานอยู่/);
  assert.equal(point().public_token, undefined);
  // The live link (pasted with stray spaces / capitals) is accepted; the poster on the wall keeps working.
  const adopted = await server.manageFirstAid(request('manage', { action: 'qr-adopt', locationId: ids.location, link: `  ${link.toUpperCase().replace('HTTPS://TOOLS.EASHE.ORG/FIRST-AID/TAKE/', 'https://tools.eashe.org/first-aid/take/')}  ` }));
  assert.equal(adopted.url, link);
  assert.equal(point().public_token, token);
  assert.equal(point().public_token_hash, hash(token));
  const shown = await server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location }));
  assert.equal(shown.known, true); assert.equal(shown.url, link); assert.equal(typeof shown.qrSvg, 'string');
  assert.equal(point().public_token_hash, hash(token), 'looking at the QR must not change it');
  // The token itself never travels in staff or public state.
  state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.locations[0].qrViewable, true);
  assert.equal(JSON.stringify(state).includes(token), false);
  assert.equal(JSON.stringify(state).includes('public_token'), false);
  const pub = await server.loadPublicFirstAidState(token);
  assert.equal(JSON.stringify(pub).includes(token), false);
  assert.equal(pub.locations[0].qrViewable, false);
  // Changing the QR keeps the new link, so it can be shown again later.
  const rotated = await server.manageFirstAid(request('manage', { action: 'rotate-token', locationId: ids.location }));
  assert.notEqual(rotated.url, link);
  assert.equal(point().public_token_hash, hash(point().public_token));
  assert.equal((await server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location }))).url, rotated.url);
  // A stored link that no longer matches the fingerprint is never shown.
  point().public_token = token;
  assert.deepEqual(await server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location })), { ok: true, known: false });
  // A poster made before links were kept: the first scan teaches the server its link — nothing else changes.
  delete point().public_token; point().public_token_hash = hash(token);
  await server.loadPublicFirstAidState(token);
  assert.equal(point().public_token, token);
  assert.equal(point().public_token_hash, hash(token));
  assert.equal((await server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location }))).url, link);
  // A dead link never gets stored, and a nurse-desk point is not opened up by a scan.
  delete point().public_token;
  await assert.rejects(server.loadPublicFirstAidState('b'.repeat(64)), error => error.status === 404);
  point().issue_mode = 'controlled';
  await assert.rejects(server.loadPublicFirstAidState(token), error => error.status === 403);
  assert.equal(point().public_token, undefined);
  point().issue_mode = 'self_service';
  // Other companies' points and points without a QR are out of reach.
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.otherLocation })));
  point().public_token_hash = null;
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location })), /ยังไม่มี QR/);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'qr-show', locationId: ids.location, link })), /ช่องข้อมูล/);
});

test('symptom chips: short keys do not catch unrelated names, dizziness remedies are findable', () => {
  const browse = load('src/lib/first-aid/browse.ts');
  const tags = (name, description = '', generic = '') => browse.SYMPTOMS.filter(t => browse.matchesSymptom(t, { name, generic, description })).map(t => t.id);
  assert.deepEqual(tags('Tylenol 500 mg', 'แก้ปวด ลดไข้', 'ยารับประทาน / ยาเม็ด (Paracetamol)'), ['pain']);
  assert.deepEqual(tags('ENO'), ['stomach']);
  assert.deepEqual(tags('ORS'), ['diarrhea']);
  assert.deepEqual(tags('Zambuk 18 g', 'ขี้ผึ้งทาแก้ปวดบวม ฟกช้ำ แมลงกัดต่อย'), ['pain']);
  assert.deepEqual(tags('ชุดAmbubag'), ['equipment']);
  assert.equal(tags('Lister bandage scissors').includes('diarrhea'), false);
  assert.equal(tags('Ammonia 450ml').includes('nausea'), true);
  assert.equal(tags('ยาดมตราโป๊ยเซียน', 'สูดดมแก้วิงเวียน คัดจมูก').includes('nausea'), true);
  assert.equal(tags('Trinolone oral paste 1 g', 'ทาแผลในปาก ร้อนใน', 'ยาใช้ภายนอก / ยาป้ายปาก').includes('allergy'), false);
});

test('illness report: stated reason first, medicine second, restocking and supplies kept apart, no names in rows', () => {
  const health = load('src/lib/first-aid/health.ts');
  const item = (name, description = '', generic = '') => ({ id: randomUUID(), name, generic, description, category: 'ยา', unit: 'เม็ด', dispenseMode: 'unit' });
  const group = (name, description, generic) => health.itemHealthGroup(item(name, description, generic));
  // medicine → group: body site before broad words, brand before description
  assert.equal(group('Tylenol 500 mg', 'แก้ปวด ลดไข้', 'ยารับประทาน / ยาเม็ด (Paracetamol)'), 'fever');
  assert.equal(group('Norgesic', 'คลายกล้ามเนื้อ ปวดเมื่อย', 'ยารับประทาน / ยาเม็ด (Orphenadrine + Paracetamol)'), 'muscle');
  assert.equal(group('Hista-Oph ยาหยอดตา 5 ml', 'ตาแดง คันตา ระคายเคืองจากภูมิแพ้'), 'eye');
  assert.equal(group('ยาธาตุน้ำขาวกระต่ายบิน 50 ml', 'ปวดท้อง ท้องเสีย ท้องอืด'), 'stomach');
  assert.equal(group('ORS'), 'diarrhea');
  assert.equal(group('Trinolone oral paste 1 g', 'ทาแผลในปาก ร้อนใน'), 'mouth');
  assert.equal(group('Siverderm cream 25 g (หลอด)'), 'burn');
  assert.equal(group('EB 3"'), 'muscle');
  assert.equal(group('Conform 2"', '', 'เวชภัณฑ์ / ผ้าพันแผล'), 'wound');
  assert.equal(group('ยาเเก้เเพ้', 'บรรเทาอาการแพ้'), 'allergy', 'double sara-e spelling is folded');
  assert.equal(group('ครีมบรรเทาการปวด', 'อาการปวดกล้ามเนื้อ แบบอุ่น', 'ยาหลอดใหญ่ ขนาด 120 กรัม'), 'muscle', 'falls back to the description');
  assert.equal(group('Face mask'), 'none');
  assert.equal(group('Plastic Bott 60 CC'), 'none');
  assert.equal(group('Vit.C'), 'other');
  // what the person said wins over the medicine
  const para = item('Paracetamol'); const ors = item('ORS'); const silver = item('Silverderm cream 25 g');
  assert.deepEqual(health.classifyDispense('ปวดเมื่อย', para), { group: 'muscle', source: 'chip', reason: 'ปวดเมื่อย' });
  assert.equal(health.classifyDispense('ปวดท้อง / ท้องเสีย · หลังอาหารกลางวัน', ors).group, 'diarrhea');
  assert.equal(health.classifyDispense('ปวดท้อง / ท้องเสีย', para).group, 'stomach');
  assert.equal(health.classifyDispense('บาดแผล', silver).group, 'burn');
  assert.deepEqual(health.classifyDispense('เติมกล่องประจำทีม', para), { group: 'none', source: 'chip', reason: 'เติมกล่องประจำทีม' });
  assert.deepEqual(health.classifyDispense('หยิบให้เพื่อน', para), { group: 'fever', source: 'medicine', reason: 'หยิบให้เพื่อน' });
  assert.equal(health.classifyDispense('หยิบให้เพื่อน · เจ็บคอ', para).group, 'cold');
  assert.deepEqual(health.classifyDispense('โดนมีดบาดนิ้ว', para), { group: 'wound', source: 'note', reason: 'โดนมีดบาดนิ้ว' });
  assert.equal(health.classifyDispense('แจ้ง จป.: ของในตู้มีปัญหา — ยาแก้ไอหมด', para).source, 'medicine', 'a cabinet problem report is not a symptom');
  assert.equal(health.classifyDispense('ฝ่ายไอที', para).source, 'medicine');
  assert.equal(health.classifyDispense('Excel Sep 2026 แถว 12 ไข้', para, true).source, 'medicine', 'imported notes are bookkeeping');
  // rows: dispenses only, department of the person treated, never a name
  const ev = (over) => ({ id: randomUUID(), documentId: randomUUID(), date: '2026-11-03', datePrecision: 'day', kind: 'issue', itemId: para.id, locationId: 'L1', quantity: 2, usage: 'stock', allocations: [], requester: { name: 'Somchai Collector', department: 'Store' }, recipientPerson: null, recipient: '', onBehalf: false, note: '', recordedBy: { id: 'u', name: 'Nurse Name', identityMethod: 'authenticated_session' }, recordingMode: 'staff', recordedAt: '', ...over });
  const { visitsOf, visitRows } = load('src/lib/first-aid/visits.ts');
  const rows = visitRows(visitsOf([
    ev({ note: 'ปวดหัว / ไข้' }),
    ev({ recipientPerson: { name: 'Patient Person', department: 'Production' }, onBehalf: true, recordingMode: 'self_service' }),
    ev({ kind: 'receive' }), ev({ usage: 'open' }),
    ev({ itemId: 'gone', recordingMode: 'legacy', datePrecision: 'month', requester: null }),
  ], [para]).visits, [{ id: 'L1', name: 'Cabinet 1' }]);
  assert.equal(rows.length, 3);
  const bySource = Object.fromEntries(rows.map(r => [r.channel, [r.group, r.source, r.department, r.location, r.unit, r.month, r.counts]]));
  assert.deepEqual(bySource, { staff: ['fever', 'chip', 'Store', 'Cabinet 1', 'เม็ด', '2026-11', true], self_service: ['fever', 'medicine', 'Production', 'Cabinet 1', 'เม็ด', '2026-11', true], legacy: ['other', 'medicine', '', 'Cabinet 1', '', '2026-11', true] });
  assert.equal(/Somchai|Patient|Nurse/.test(JSON.stringify(rows)), false);
});

test('First Aid dates: shown and typed in the Christian era, Buddhist-era input still understood, month-only means end of month', () => {
  const { parseThaiDate, formatThaiInput, faDate, faPeriod, faDateTime } = load('src/lib/first-aid/thai-date.ts');
  const iso = (text, opts = {}) => parseThaiDate(text, { today: '2026-11-20', ...opts })?.iso ?? null;
  // what the screen shows: Thai month names, four-digit Christian-era year everywhere (also in the compact form)
  assert.equal(faDate('2026-11-24'), '24 พ.ย. 2026');
  assert.equal(faDate('2028-07-22', { short: true }), '22 ก.ค. 2028');
  assert.equal(faDate('2026-11-24', { withDay: true }), 'อ. 24 พ.ย. 2026');
  assert.equal(faDate(''), '–');
  assert.equal(faPeriod('2026-11'), 'พ.ย. 2026');
  assert.equal(faPeriod('2026-11', true), 'พฤศจิกายน 2026');
  assert.equal(faDateTime('2026-11-24T11:32:00Z'), '24 พ.ย. 2026 18:32');
  assert.equal(faDateTime('2026-12-31T18:00:00Z'), '1 ม.ค. 2027 01:00'); // Bangkok time, not UTC
  // what a date field shows after a date is typed or picked
  assert.equal(formatThaiInput('2027-12-31'), '31/12/2027');
  assert.equal(formatThaiInput(''), '');
  // full dates: Christian or Buddhist era, any separator, or digits only
  for (const text of ['31/12/2027', '31-12-2027', '31.12.2027', '31 12 2027', '31/12/2570', '31122027', '31122570', '31/12/27', '311227', '31/12/70', '311270']) assert.equal(iso(text), '2027-12-31', text);
  assert.equal(iso('1/2/2026'), '2026-02-01');
  assert.equal(iso('1/2/2569'), '2026-02-01');
  assert.equal(iso('20/11/69'), '2026-11-20');
  // a converted Buddhist-era year is flagged so the field can say so; a Christian-era one is not
  for (const [text, buddhist] of [['22/07/2028', false], ['22/07/28', false], ['22/07/2571', true], ['22/07/71', true]]) assert.deepEqual(parseThaiDate(text, { today: '2026-11-20' }), { iso: '2028-07-22', monthOnly: false, buddhist }, text);
  // month and year only is accepted for expiry dates alone, and means the last day of that month
  assert.equal(iso('12/2027'), null);
  for (const [text, buddhist] of [['12/2027', false], ['12/27', false], ['122027', false], ['1227', false], ['12/2570', true], ['12/70', true], ['122570', true]]) assert.deepEqual(parseThaiDate(text, { today: '2026-11-20', monthOnly: true }), { iso: '2027-12-31', monthOnly: true, buddhist }, text);
  assert.equal(iso('02/2028', { monthOnly: true }), '2028-02-29');
  assert.equal(iso('02/2571', { monthOnly: true }), '2028-02-29');
  assert.equal(iso('311227', { monthOnly: true }), '2027-12-31'); // six digits that are not month+year stay day/month/year
  // never month/day/year, never an impossible date
  for (const text of ['12/31/2027', '31/02/2027', '0/1/2027', '32/1/2027', '1/13/2027', '12/31/2570', 'abc', '2027', '2570', '31/12', '31/12/20270', '']) assert.equal(iso(text), null, text);
});

test('cancelled dispense tickets: cancelling needs a reason and the session actor, and they drop out of state and history unless asked for', async () => {
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-issue', documentId: ids.doc })), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-issue', documentId: randomUUID(), reason: 'ผิดคน' })), error => error.status === 404);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-issue', documentId: ids.doc, reason: 'ผิดคน', actorName: 'Someone Else' })), error => error.status === 400);
  await server.manageFirstAid(request('manage', { action: 'void-issue', documentId: ids.doc, reason: ' บันทึกผิดรายการ ' }));
  const call = db.rpcCalls.find(row => row.name === 'fa_void_issue');
  assert.deepEqual(call.args, { p_company_id: 'amt', p_document_id: ids.doc, p_actor_key: `tools_users:${ids.user}`, p_actor_name: 'Test Staff', p_reason: 'บันทึกผิดรายการ' });
  // once the database has marked the ticket, it is gone from the working lists …
  Object.assign(db.tables.fa_documents[0], { voided_at: '2026-11-20T03:00:00Z', voided_by_name: 'Test Staff', void_reason: 'บันทึกผิดรายการ' });
  const state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.events.length, 0);
  const history = await server.loadFirstAidHistory(request('history?company_id=amt&from=2026-11-01&to=2026-11-30'));
  assert.equal(history.events.length, 0);
  // … and still there, marked, for the day list that shows what was cancelled
  const withVoided = await server.loadFirstAidHistory(request('history?company_id=amt&from=2026-11-01&to=2026-11-30&voided=1'));
  assert.deepEqual(withVoided.events.map(e => e.voided), [{ at: '2026-11-20T03:00:00Z', by: 'Test Staff', reason: 'บันทึกผิดรายการ' }]);
});

test('cancelled receipts: the same gate as a ticket — a reason, the session actor, a record of this company — and their own database function', async () => {
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-receive', documentId: ids.doc })), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-receive', documentId: randomUUID(), reason: 'ผิดจำนวน' })), error => error.status === 404);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-receive', documentId: ids.doc, reason: 'ผิดจำนวน', actorName: 'Someone Else' })), error => error.status === 400);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'void-receive', documentId: ids.doc, reason: 'x'.repeat(301) })), error => error.status === 400);
  assert.equal(db.rpcCalls.some(row => row.name === 'fa_void_receive'), false); // nothing reached the database so far
  await server.manageFirstAid(request('manage', { action: 'void-receive', documentId: ids.doc, reason: ' ผิดจำนวน · รับจริง 3 ' }));
  const calls = db.rpcCalls.filter(row => row.name === 'fa_void_receive');
  assert.equal(calls.length, 1);
  // which records may be cancelled (kind, age, stock still there) is decided inside the database function: tests/first-aid-void-db.test.cjs
  assert.deepEqual(calls[0].args, { p_company_id: 'amt', p_document_id: ids.doc, p_actor_key: `tools_users:${ids.user}`, p_actor_name: 'Test Staff', p_reason: 'ผิดจำนวน · รับจริง 3' });
});

test('problem reports: the QR page can report without picking, scoped to its own point, capped per day, closed by staff', async () => {
  const report = (overrides = {}) => server.postPublicFirstAidTransaction(request('public/' + token, { type: 'issue-report', createId: randomUUID(), kind: 'out', detail: 'ผ้าก๊อซหมด', reporterName: 'สมชาย', reporterDepartment: 'ผลิต', ...overrides }, { auth: false }), token);
  db.tables.fa_issue_reports = [];
  assert.deepEqual(await report(), { ok: true });
  const row = db.tables.fa_issue_reports[0];
  assert.deepEqual([row.company_id, row.location_id, row.kind, row.detail, row.source, row.reporter_name], ['amt', ids.location, 'out', 'ผ้าก๊อซหมด', 'qr', 'สมชาย']);
  assert.equal(db.rpcCalls.some(call => call.name === 'fa_post_transaction'), false); // nothing is dispensed by a report
  // a retried request does not add a second row; the caller cannot choose the company, point or status
  const createId = randomUUID(); await report({ createId }); await report({ createId });
  assert.equal(db.tables.fa_issue_reports.length, 2);
  await assert.rejects(report({ locationId: ids.otherLocation }), error => error.status === 400);
  await assert.rejects(report({ status: 'closed' }), error => error.status === 400);
  await assert.rejects(report({ kind: 'anything' }), /ประเภทปัญหา/);
  await assert.rejects(report({ kind: 'other', detail: '' }), /รายละเอียด/);
  // the open page cannot flood the list
  for (const r of db.tables.fa_issue_reports) { r.created_at = new Date().toISOString(); r.status ??= 'open'; } // what the database defaults would have set
  for (let i = db.tables.fa_issue_reports.length; i < 20; i++) db.tables.fa_issue_reports.push({ id: randomUUID(), company_id: 'amt', location_id: ids.location, source: 'qr', status: 'open', created_at: new Date().toISOString(), create_id: randomUUID(), kind: 'out' });
  await assert.rejects(report(), error => error.status === 429);
  // staff see open reports in the state and close them; another company's report is out of reach
  const state = await server.loadFirstAidState('amt', actor());
  assert.equal(state.issueReports.filter(r => r.status === 'open').length, 20);
  assert.equal(state.issueReports.some(r => 'company_id' in r || 'create_id' in r), false);
  await server.manageFirstAid(request('manage', { action: 'issue-close', id: row.id, note: 'เติมแล้ว' }));
  assert.deepEqual([row.status, row.closed_by_name, row.closed_note, typeof row.closed_at], ['closed', 'Test Staff', 'เติมแล้ว', 'string']);
  const foreign = { id: randomUUID(), company_id: 'aab', location_id: ids.otherLocation, status: 'open', kind: 'out', source: 'qr', created_at: new Date().toISOString() };
  db.tables.fa_issue_reports.push(foreign);
  await assert.rejects(server.manageFirstAid(request('manage', { action: 'issue-close', id: foreign.id })), error => error.status === 404);
  assert.equal(foreign.status, 'open');
});
