const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const file = path.join(__dirname, '../src/lib/ppe-slip.ts');
const mod = new Module(file, module);
mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const { parseSlip, slipsOf, slipItems, takenOften, busiestPeople, thaiDate } = mod.exports;

const today = '2026-12-25';
const body = (extra = {}) => ({ company_id: 'aab', transaction_type: 'stock_out', transaction_date: '2026-12-24', employee_code: '001', items: [{ product_id: 'a', quantity: 3 }], ...extra });
test('a slip is cleaned up, and anything that cannot be stored is refused with a reason', () => {
  assert.deepEqual(parseSlip(body({ department: ' ฝ่ายผลิต ', notes: '  ', po_number: 5, recorded_by: 'somebody else' }), today), {
    company_id: 'aab', transaction_type: 'stock_out', transaction_date: '2026-12-24', employee_code: '001', department: 'ฝ่ายผลิต', po_number: null, notes: null, items: [{ product_id: 'a', quantity: 3 }],
  });
  for (const wrong of [
    { company_id: '' }, { transaction_type: 'gift' }, { transaction_date: '2026-12-26' }, { transaction_date: '2026-02-30' }, { transaction_date: null }, { items: [] }, { items: 'a' }, { items: [null] },
    { items: [{ product_id: 'a', quantity: 0 }] }, { items: [{ product_id: 'a', quantity: 1.5 }] }, { items: [{ product_id: 'a', quantity: '3' }] },
    { items: [{ product_id: 'a', quantity: 1 }, { product_id: 'a', quantity: 2 }] }, { items: Array.from({ length: 101 }, (_, i) => ({ product_id: `p${i}`, quantity: 1 })) }, { employee_code: null },
  ]) assert.equal(typeof parseSlip(body(wrong), today), 'string', JSON.stringify(wrong).slice(0, 80));
  assert.equal(typeof parseSlip(body({ employee_code: null, department: 'ฝ่ายผลิต' }), today), 'object', 'A department alone is enough: some companies have no list of people');
  assert.equal(typeof parseSlip(body({ employee_code: null, transaction_type: 'stock_in' }), today), 'object');
});
test('the day is the one in Thailand', () => {
  assert.equal(thaiDate(new Date('2026-12-24T17:30:00Z')), '2026-12-25');
  assert.equal(thaiDate(new Date('2026-12-24T16:59:00Z')), '2026-12-24');
});
test('entries go back to their slips, and the usual products and people come first', () => {
  let n = 0;
  const line = (date, code, product_id, quantity, extra = {}) => ({ id: `t${n += 1}`, company_id: 'aab', transaction_type: 'stock_out', transaction_date: date, employee_code: code, employee_name: code, department: 'd', po_number: null, product_id, quantity, created_at: `2026-12-25T00:00:${String(n).padStart(2, '0')}Z`, ...extra });
  const slips = slipsOf([
    line('2026-12-01', 'A', 'glove', 10), line('2026-12-01', 'A', 'mask', 5), line('2026-12-01', 'A', 'glove', 2), line('2026-12-10', 'A', 'glove', 30), line('2026-12-10', 'B', 'mask', 7),
    line('2026-12-10', 'A', 'glove', 1, { transaction_type: 'borrow' }), line('2026-12-11', null, 'glove', 100, { transaction_type: 'stock_in', po_number: ' PO1' }), line('2026-12-11', null, 'mask', 50, { transaction_type: 'stock_in', po_number: 'PO1' }),
  ]);
  assert.equal(slips.length, 5);
  assert.deepEqual([slips[0].type, slips[0].po, slips[0].lines.length], ['stock_in', 'PO1', 2]);
  assert.deepEqual(slipItems(slips.find(slip => slip.date === '2026-12-01')), [{ product_id: 'glove', quantity: 12 }, { product_id: 'mask', quantity: 5 }]);
  assert.equal(takenOften(slips, 'A').get('mask'), 5);
  assert.deepEqual([...takenOften(slips, 'A').keys()], ['glove', 'mask']);
  assert.deepEqual([...takenOften(slips, 'B')], [['mask', 7]]);
  assert.deepEqual(busiestPeople(slips), ['A', 'B']);
});
