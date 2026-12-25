// The numbers in the PPE menu come from their own small route. They must equal what the stock and order
// pages show, and never leave the company of the account.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

function load(file, stubs = {}) {
  const full = path.join(__dirname, '..', file);
  const loaded = new Module(full, module);
  loaded.filename = full;
  loaded.paths = module.paths;
  loaded.require = name => stubs[name] || require(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, full);
  return loaded.exports;
}
class AccessError extends Error { constructor(message, status = 403) { super(message); this.status = status; } }

// Filters rows like PostgREST does for the calls this route makes.
function database(tables) {
  return { from(table) {
    const filters = [];
    let window = [0, 999];
    let options = {};
    let single = false;
    const add = keep => { filters.push(keep); return query; };
    const query = {
      select(columns, settings) { options = settings || {}; return query; },
      eq: (column, value) => add(row => row[column] === value),
      in: (column, values) => add(row => values.includes(row[column])),
      gte: (column, value) => add(row => row[column] >= value),
      lte: (column, value) => add(row => row[column] <= value),
      order: () => query,
      range(from, to) { window = [from, to]; return query; },
      maybeSingle() { single = true; return query; },
      then(resolve, reject) {
        const rows = (tables[table] || []).filter(row => filters.every(keep => keep(row)));
        const data = options.head ? null : single ? rows[0] || null : rows.slice(window[0], window[1] + 1);
        return Promise.resolve({ data, count: options.count ? rows.length : null, error: tables[table] ? null : { message: `no table ${table}` } }).then(resolve, reject);
      },
    };
    return query;
  } };
}

const order = load('src/lib/ppe-order.ts');
const stock = load('src/lib/ppe-stock.ts', { './ppe-order': order });
function handler(tables, actor) {
  return load('src/app/api/ppe/menu-counts/route.ts', {
    '@/lib/supabase': { getSupabaseServer: () => database(tables) },
    '@/lib/ppe-order': order, '@/lib/ppe-stock': stock, '@/lib/ppe-rows': load('src/lib/ppe-rows.ts'),
    '@/lib/toolsSession': { AccessError, apiError: error => NextResponse.json({ error: error.message }, { status: error.status || 500 }) },
    '@/lib/ppe-access': {
      requirePPEActor: async (request, manager) => { assert.equal(manager, true, 'Accounts that only request PPE have no menu numbers'); return actor; },
      ppeCompany: (request, account) => {
        const company = request.nextUrl.searchParams.get('company_id') || account.companyId;
        if (company === 'all') throw new AccessError('เลือกบริษัท', 400);
        if (!account.isAdmin && company !== account.companyId) throw new AccessError('ไม่มีสิทธิ์');
        return company;
      },
    },
  }).GET;
}
const read = async (tables, query, actor = { isAdmin: true, companyId: 'admin' }) => {
  const response = await handler(tables, actor)(new NextRequest(`http://localhost/api/ppe/menu-counts?${query}`));
  return { status: response.status, body: await response.json() };
};

const product = (id, extra = {}) => ({ id, company_id: 'aab', name: id, is_active: true, can_reorder: true, ...extra });
const left = (product_id, current_stock, company_id = 'aab') => ({ product_id, current_stock, company_id });
const out = (product_id, transaction_date, quantity, extra = {}) => ({ id: `${product_id}${transaction_date}`, company_id: 'aab', product_id, transaction_type: 'stock_out', transaction_date, quantity, ...extra });
const tables = {
  ppe_products: [product('empty'), product('low'), product('ordered'), product('fine'), product('reused', { can_reorder: false }), product('off', { is_active: false }), product('foreign', { company_id: 'bbb' })],
  ppe_stock_availability: [left('empty', 0), left('low', 5), left('ordered', 0), left('fine', 500), left('reused', 0), left('off', 0), left('foreign', 0, 'bbb')],
  ppe_transactions: [
    ...['empty', 'low', 'ordered', 'fine', 'reused', 'off'].map(id => out(id, '2026-10-10', 30)),
    out('foreign', '2026-10-10', 30, { company_id: 'bbb' }), out('fine', '2026-12-10', 9000), out('fine', '2026-10-11', 9000, { transaction_type: 'stock_in' }),
  ],
  ppe_order_settings: [],
  ppe_order_remarks: [{ company_id: 'aab', product_id: 'ordered', period: '2026-11', actual_order_qty: 40 }, { company_id: 'aab', product_id: 'empty', period: '2026-10', actual_order_qty: 40 }],
  ppe_requests: [{ id: 1, company_id: 'aab', status: 'pending' }, { id: 2, company_id: 'aab', status: 'received' }, { id: 3, company_id: 'bbb', status: 'pending' }],
};

test('counts what is left to order and the requests waiting, for that company only', async () => {
  assert.deepEqual(await read(tables, 'company_id=aab&period=2026-11'), { status: 200, body: { data: { order: 2, requests: 1 } } });
  assert.deepEqual((await read(tables, 'company_id=bbb&period=2026-11')).body.data, { order: 1, requests: 1 });
});

test('the lead time saved for the company changes the number, as on the order page', async () => {
  const slow = { ...tables, ppe_order_settings: [{ company_id: 'aab', quotation_days: 0, pr_days: 0, wams_open_days: 0, wams_process_days: 0, delivery_days: 800 }] };
  assert.equal((await read(slow, 'company_id=aab&period=2026-11')).body.data.order, 3);
});

test('more products than one response holds are still all counted', async () => {
  const many = Array.from({ length: 1500 }, (_, index) => `p${index}`);
  const large = { ...tables, ppe_products: many.map(id => product(id)), ppe_stock_availability: many.map(id => left(id, 0)), ppe_transactions: many.map(id => out(id, '2026-11-01', 3)) };
  assert.equal((await read(large, 'company_id=aab&period=2026-11')).body.data.order, 1500);
});

test('refuses other companies, all companies at once and a missing month, and reports database errors', async () => {
  const manager = { isAdmin: false, companyId: 'aab' };
  assert.equal((await read(tables, 'period=2026-11', manager)).status, 200);
  assert.equal((await read(tables, 'company_id=bbb&period=2026-11', manager)).status, 403);
  assert.equal((await read(tables, 'company_id=all&period=2026-11')).status, 400);
  assert.equal((await read(tables, 'company_id=aab')).status, 400);
  assert.equal((await read(tables, 'company_id=aab&period=2026-13')).status, 400);
  assert.equal((await read({ ...tables, ppe_requests: undefined }, 'company_id=aab&period=2026-11')).status, 500);
});
