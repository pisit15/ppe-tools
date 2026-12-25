// Answers the PPE pages from memory: nothing here reaches a database. Used by the stock page and menu tests.
const { expect } = require('@playwright/test');

const ADMIN = { id: 'test-admin', username: 'test-admin', role: 'admin', companyId: 'admin', companyName: 'Admin', displayName: 'Test Admin' };
const COMPANIES = [{ company_id: 'aab', company_name: 'AAB' }, { company_id: 'bbb', company_name: 'บริษัทบี' }];

/** `items` are products with their stock and movements: { id, name, stock, moves: [[date, quantity, type?]], ...product fields }. */
async function mockPPE(page, items, { user = ADMIN, companies = COMPANIES, employees = [], now = '2026-12-25T05:00:00Z', counts = { order: 3, requests: 2 } } = {}) {
  await page.clock.setFixedTime(new Date(now));
  const products = items.map(({ stock, moves, reserved, ...item }) => ({
    company_id: 'aab', type: 'gloves', unit: 'piece', min_stock: 0, is_active: true, can_reorder: true, image_url: null, item_code: null, unit_price: null, ...item,
  }));
  const companyOf = new Map(products.map(product => [product.id, product.company_id]));
  const transactions = items.flatMap(item => (item.moves || []).map(([transaction_date, quantity, transaction_type = 'stock_out'], index) => ({
    id: `${item.id}-${index}`, company_id: companyOf.get(item.id), product_id: item.id, transaction_date, quantity, transaction_type, unit: 'piece', created_at: `${transaction_date}T05:00:00Z`, employee_code: 'E1',
    department: 'ฝ่ายช่าง', employee_name: 'ผู้เบิก ทดสอบ', po_number: 'PO-1', ppe_products: { name: item.name, type: 'gloves' },
  }))).sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
  const sum = (id, incoming) => transactions.filter(row => row.product_id === id && ['stock_in', 'return'].includes(row.transaction_type) === incoming).reduce((total, row) => total + row.quantity, 0);
  const state = { products, writes: [], requests: [], remarks: [], failReads: false, failWrites: new Set(), counts };

  await page.route(url => !url.href.startsWith('http://127.0.0.1'), route => route.abort());
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const company = url.searchParams.get('company_id');
    if (request.method() !== 'GET' && url.pathname.startsWith('/api/ppe/transactions')) {
      const body = request.method() === 'POST' ? request.postDataJSON() : null;
      state.writes.push({ method: request.method(), path: url.pathname, body });
      const move = (id, change) => { const item = items.find(entry => entry.id === id); item.stock = (item.stock ?? 0) + change; };
      const effect = row => ['stock_in', 'return'].includes(row.transaction_type) ? row.quantity : -row.quantity;
      if (request.method() === 'DELETE') {
        const [row] = transactions.splice(transactions.findIndex(entry => entry.id === url.pathname.split('/').pop()), 1);
        move(row.product_id, -effect(row));
        return route.fulfill({ json: { ok: true } });
      }
      if (state.saveAnswer === 'lost') return route.abort();
      if (state.saveAnswer) return route.fulfill({ status: 409, json: { error: state.saveAnswer } });
      const saved = body.items.map((line, index) => ({ ...body, items: undefined, id: `slip-${state.writes.length}-${index}`, product_id: line.product_id, quantity: line.quantity, unit: 'piece', created_at: `2026-12-25T06:00:0${state.writes.length}Z`,
        employee_name: employees.find(entry => entry.employee_code === body.employee_code)?.name || null, ppe_products: { name: products.find(entry => entry.id === line.product_id).name } }));
      saved.forEach(row => { transactions.push(row); move(row.product_id, effect(row)); });
      return route.fulfill({ status: 201, json: { data: { ids: saved.map(row => row.id) } } });
    }
    if (request.method() !== 'GET') {
      const body = request.postDataJSON();
      state.writes.push({ method: request.method(), path: url.pathname, body });
      expect(url.pathname, 'The stock page only writes products').toBe('/api/ppe/products');
      if (state.failWrites.has(body.id) || state.failWrites.has('all')) return route.fulfill({ status: 500, json: { error: 'Test save failure' } });
      if (request.method() === 'POST') {
        const product = { id: `new-${products.length}`, is_active: true, item_code: null, unit_price: null, ...body };
        products.push(product);
        return route.fulfill({ status: 201, json: { data: product } });
      }
      const product = products.find(item => item.id === body.id);
      expect(product, 'Only a known product is changed').toBeDefined();
      Object.assign(product, body);
      return route.fulfill({ json: { data: product } });
    }
    state.requests.push(url);
    const mine = row => company === 'all' || row.company_id === company;
    const limit = Number(url.searchParams.get('limit')) || 1000; // like the real routes
    const from = url.searchParams.get('start_date') || '';
    const to = url.searchParams.get('end_date') || '9999';
    const only = url.searchParams.get('product_id');
    const responses = {
      '/api/auth/session': () => ({ user }),
      '/api/auth/logout': () => ({ success: true }),
      '/api/companies': () => companies,
      '/api/ppe/menu-counts': () => ({ data: state.counts }),
      '/api/ppe/products': () => ({ data: products.filter(mine).slice(0, limit) }),
      '/api/ppe/stock': () => ({ data: products.filter(mine).map(product => {
        const item = items.find(entry => entry.id === product.id);
        const current = item?.stock ?? 0;
        return { product_id: product.id, company_id: product.company_id, name: product.name, min_stock: product.min_stock, current_stock: current, total_in: sum(product.id, true) + (item?.stock ? 1 : 0), total_out: sum(product.id, false), reserved_quantity: item?.reserved ?? 0, available_stock: current - (item?.reserved ?? 0) };
      }).slice(0, limit) }),
      '/api/ppe/transactions': () => ({ data: transactions.filter(row => mine(row) && row.transaction_date >= from && row.transaction_date <= to && (!only || row.product_id === only)).slice(0, limit) }),
      '/api/ppe/order-settings': () => ({ data: { company_id: company, quotation_days: 0.5, pr_days: 0.5, wams_open_days: 1, wams_process_days: 14, delivery_days: 14 } }),
      '/api/ppe/order-remarks': () => ({ data: state.remarks.filter(remark => remark.period === url.searchParams.get('period')) }),
      '/api/ppe/employees': () => ({ data: employees }),
      '/api/ppe/departments': () => ({ data: [] }),
      '/api/ppe/requests': () => ({ data: [], count: 0, page: 1 }),
      '/api/ppe/requesters': () => ({ data: [] }),
      '/api/ppe/catalog': () => ({ data: [] }),
    };
    expect(Object.hasOwn(responses, url.pathname), `Unexpected API request: ${url.pathname}`).toBe(true);
    if (state.failReads && url.pathname === '/api/ppe/products') return route.fulfill({ status: 500, json: { error: 'Test load failure' } });
    return route.fulfill({ json: responses[url.pathname]() });
  });
  return state;
}

module.exports = { mockPPE, ADMIN, COMPANIES };
