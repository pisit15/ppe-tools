// The product and stock lists feed the order page for every company at once, which holds more rows
// than Supabase returns in one response.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');

const root = path.join(__dirname, '..');
const MAX_ROWS = 1000;

function load(file, stubs = {}) {
  const full = path.join(root, file);
  const loaded = new Module(full, module);
  loaded.filename = full;
  loaded.paths = module.paths;
  loaded.require = name => stubs[name] || require(name);
  loaded._compile(ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, full);
  return loaded.exports;
}

// Answers like Supabase: at most 1000 rows per response, and rows that tie on every requested
// sort column come back in a different order each time.
function database(tables, { failOnRequest } = {}) {
  const requests = [];
  return {
    requests,
    from(table) {
      const filters = [];
      const sort = [];
      let from = 0;
      let to = Infinity;
      const query = {
        select() { return query; },
        eq(column, value) { filters.push([column, value]); return query; },
        order(column) { sort.push(column); return query; },
        range(start, end) { from = start; to = end; return query; },
        then(resolve, reject) {
          requests.push({ table, from });
          const result = requests.length === failOnRequest
            ? { data: null, error: { message: 'connection lost' } }
            : { data: tables[table]
              .filter(row => filters.every(([column, value]) => row[column] === value))
              .map(row => ({ row, tie: Math.random() }))
              .sort((a, b) => {
                for (const column of sort) {
                  if (a.row[column] !== b.row[column]) return a.row[column] < b.row[column] ? -1 : 1;
                }
                return a.tie - b.tie;
              })
              .slice(from, Math.min(to + 1, from + MAX_ROWS))
              .map(item => item.row), error: null };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    },
  };
}

function routes(db) {
  const supabase = { getSupabaseServer: () => db, supabase: db };
  return {
    products: load('src/app/api/ppe/products/route.ts', { '@/lib/supabase': supabase }).GET,
    stock: load('src/app/api/ppe/stock/route.ts', {
      '@/lib/supabase': supabase,
      '@/lib/ppe-access': { requirePPEActor: async () => ({ isAdmin: true }) },
      '@/lib/toolsSession': { assertCompany() {}, apiError: () => NextResponse.json({ error: 'failed' }, { status: 500 }) },
    }).GET,
  };
}

const read = async (handler, company, extra = '') => {
  const response = await handler(new NextRequest(`http://localhost/api/ppe/list?company_id=${company}${extra}`));
  return { status: response.status, body: await response.json() };
};

// 17 companies sharing one catalogue of 210 names: 3570 products.
const companies = Array.from({ length: 17 }, (_, index) => `c${String(index + 1).padStart(2, '0')}`);
const products = companies.flatMap(company_id => Array.from({ length: 210 }, (_, index) => ({
  id: `${company_id}-${String(index).padStart(3, '0')}`, company_id, name: `Item ${String(index).padStart(3, '0')}`,
  type: 'gloves', unit: 'piece', min_stock: 5, is_active: true, can_reorder: true,
})));
// One item in ten is down to its last two units.
const stock = products.map((product, index) => ({
  product_id: product.id, company_id: product.company_id, name: product.name, type: product.type, min_stock: 5,
  current_stock: index % 10 === 0 ? 2 : 50,
}));
const tables = { ppe_products: products, ppe_stock_availability: stock };

const FULL = '&limit=20000'; // what the order page asks for

test('every company at once returns every product and every stock row exactly once', async () => {
  const list = routes(database(tables));
  for (const [name, key, total] of [['products', 'id', products.length], ['stock', 'product_id', stock.length]]) {
    for (const scope of ['all', 'admin']) {
      const { status, body } = await read(list[name], scope, FULL);
      assert.equal(status, 200);
      assert.equal(body.data.length, total, `${name} for ${scope}`);
      assert.equal(new Set(body.data.map(row => row[key])).size, total, `${name} for ${scope} has no repeated rows`);
    }
  }
});

test('one company still returns only its own rows, in one request, with or without a limit', async () => {
  const db = database(tables);
  const list = routes(db);
  for (const name of ['products', 'stock']) {
    for (const extra of ['', FULL]) {
      const { body } = await read(list[name], 'c05', extra);
      assert.equal(body.data.length, 210);
      assert.ok(body.data.every(row => row.company_id === 'c05'));
    }
  }
  assert.equal(db.requests.length, 4);
});

test('pages that set no usable limit keep getting one response of 1000 rows', async () => {
  const db = database(tables);
  const list = routes(db);
  for (const name of ['products', 'stock']) {
    for (const extra of ['', '&limit=', '&limit=abc', '&limit=0']) assert.equal((await read(list[name], 'all', extra)).body.data.length, MAX_ROWS);
    assert.equal((await read(list[name], 'all', '&limit=1500')).body.data.length, 1500);
  }
  assert.equal(db.requests.length, 2 * (4 + 2));
});

test('a total that fills its last page exactly is complete', async () => {
  const exact = { ppe_products: products.slice(0, 2 * MAX_ROWS), ppe_stock_availability: stock.slice(0, 2 * MAX_ROWS) };
  const list = routes(database(exact));
  assert.equal((await read(list.products, 'all', FULL)).body.data.length, 2 * MAX_ROWS);
  assert.equal((await read(list.stock, 'all', FULL)).body.data.length, 2 * MAX_ROWS);
});

test('a failure on a later page reports an error instead of a shorter list', async () => {
  for (const name of ['products', 'stock']) {
    const { status, body } = await read(routes(database(tables, { failOnRequest: 3 }))[name], 'all', FULL);
    assert.equal(status, 500);
    assert.equal(body.data, undefined);
  }
});

test('low and out of stock filters look at every row', async () => {
  const { stock: list } = routes(database(tables));
  const low = stock.filter(row => row.current_stock < row.min_stock).length;
  assert.equal((await read(list, 'all', `${FULL}&low_stock=true`)).body.data.length, low);
  assert.equal((await read(list, 'all', `${FULL}&out_of_stock=true`)).body.data.length, 0);
});

test('items to order for every company equal the sum of the companies', async () => {
  const list = routes(database(tables));
  const { calculateOrderRows } = load('src/lib/ppe-order.ts');
  const transactions = products.map((product, index) => ({
    product_id: product.id, transaction_type: 'stock_out', transaction_date: '2026-10-15', quantity: index % 7 === 0 ? 30 : 6,
  }));
  const toOrder = async scope => calculateOrderRows({
    products: (await read(list.products, scope, FULL)).body.data, stocks: (await read(list.stock, scope, FULL)).body.data,
    transactions, months: ['2026-09', '2026-10', '2026-11'], leadMonths: 1,
  }).filter(row => row.requiresOrder).length;
  const perCompany = [];
  for (const company of companies) perCompany.push(await toOrder(company));
  const total = perCompany.reduce((sum, count) => sum + count, 0);
  assert.ok(total > 300, 'The sample spreads items to order over every page');
  assert.equal(await toOrder('all'), total);
});
