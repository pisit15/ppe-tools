// The real route, session and stock guard against an isolated local database.
const { test, expect } = require('@playwright/test');
const { product, secondProduct, otherProduct } = require('./ppe-requests-fixture.cjs');

const url = '/api/ppe/transactions';
const slip = (items, extra = {}) => ({ company_id: 'amt', transaction_type: 'stock_out', transaction_date: '2026-12-20', department: 'ฝ่ายผลิต', recorded_by: 'ปลอมชื่อ', items: items.map(([product_id, quantity]) => ({ product_id, quantity })), ...extra });
const rows = async context => (await (await context.request.get(`${url}?company_id=amt`)).json()).data;

test('a slip is stored whole or not at all, under the name of the account', async ({ context, browser }) => {
  const anonymous = await browser.newContext({ baseURL: 'http://127.0.0.1:4327' });
  expect((await anonymous.request.post(url, { data: slip([[product, 1]]) })).status()).toBe(401);
  await anonymous.close();
  expect((await context.request.post('/api/auth/login', { data: { username: 'manager-amt', password: 'local-test-password' } })).status()).toBe(200);
  const start = (await rows(context)).length; // 100 pairs of the first product, 10 pieces of the second

  const short = await context.request.post(url, { data: slip([[product, 5], [secondProduct, 11]]) });
  expect(short.status()).toBe(409);
  expect((await short.json()).error).toContain('แว่นตานิรภัย สีใส” พร้อมเบิก 10');
  expect(await rows(context), 'The first line was not stored either').toHaveLength(start);

  const saved = await context.request.post(url, { data: slip([[product, 5], [secondProduct, 10]], { notes: 'ทดสอบ' }) });
  expect(saved.status(), await saved.text()).toBe(201);
  const { ids } = (await saved.json()).data;
  const stored = (await rows(context)).filter(row => ids.includes(row.id));
  expect(stored.map(row => [row.product_id, row.quantity, row.unit, row.department, row.recorded_by, row.notes, row.transaction_date]).sort()).toEqual([
    [product, 5, 'pair', 'ฝ่ายผลิต', 'ผู้ดูแล AMT', 'ทดสอบ', '2026-12-20'], [secondProduct, 10, 'piece', 'ฝ่ายผลิต', 'ผู้ดูแล AMT', 'ทดสอบ', '2026-12-20'],
  ].sort());

  for (const [data, status] of [
    [slip([[otherProduct, 1]]), 409], [slip([[product, 1], [otherProduct, 1]]), 409], [slip([[product, 1]], { company_id: 'aab' }), 403], [slip([[product, 1]], { company_id: 'all' }), 400],
    [slip([[product, 0]]), 400], [slip([]), 400], [slip([[product, 1]], { transaction_date: '2999-01-01' }), 400], [slip([[product, 1]], { employee_code: 'nobody' }), 409],
  ]) expect((await context.request.post(url, { data })).status(), JSON.stringify(data)).toBe(status);
  expect(await rows(context)).toHaveLength(start + 2);

  const received = await context.request.post(url, { data: slip([[product, 40], [secondProduct, 6]], { transaction_type: 'stock_in', department: null, po_number: ' PO1 ' }) });
  expect(received.status()).toBe(201);
  expect((await rows(context)).filter(row => row.po_number === 'PO1')).toHaveLength(2);
  for (const id of ids) expect((await context.request.delete(`${url}/${id}`)).status()).toBe(200);
  expect(await rows(context)).toHaveLength(start + 2);
  // The single-entry form of the request still works for other callers.
  expect((await context.request.post(url, { data: { company_id: 'amt', product_id: product, transaction_type: 'stock_out', quantity: 1, unit: 'pair', transaction_date: '2026-12-20' } })).status()).toBe(201);
});
