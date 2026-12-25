// The stock page groups sizes into models and sorts products by how urgent they are. Whether a product must
// be ordered still comes only from purchasing's formula, so these tests also hold the two together.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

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
const order = load('src/lib/ppe-order.ts');
const { TO_ORDER, balanceHistory, buildStockItems, dayISO, dayNumber, emptySince, groupModels, runOutWeek, splitSize, stockRows, sumByUnit } = load('src/lib/ppe-stock.ts', { './ppe-order': order });

const months = ['2026-09', '2026-10', '2026-11'];
const monthly = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const product = (id, overrides = {}) => ({ id, company_id: 'aab', name: id, type: 'gloves', unit: 'pair', min_stock: 0, image_url: null, is_active: true, can_reorder: true, ...overrides });
const issue = (product_id, transaction_date, quantity, transaction_type = 'stock_out') => ({ product_id, transaction_date, quantity, transaction_type });

function build(products, { stock = {}, moves = [], remarks = [], leadDays = 30 } = {}) {
  const totals = id => moves.filter(move => move.product_id === id);
  return buildStockItems({
    products, months, monthly, leadDays, remarks, transactions: moves,
    stocks: products.map(item => ({
      product_id: item.id, current_stock: stock[item.id] ?? 0, reserved_quantity: 0,
      total_in: totals(item.id).filter(move => move.transaction_type === 'stock_in').length,
      total_out: totals(item.id).filter(move => move.transaction_type !== 'stock_in').length,
    })),
  });
}
const pileOf = (items, id) => items.find(item => item.id === id).pile;

test('sizes are recognised in the ways they are written in the catalogue', () => {
  assert.deepEqual(splitSize('รองเท้า Safety หุ้มส้น เบอร์ 42'), { model: 'รองเท้า Safety หุ้มส้น', size: '42' });
  assert.deepEqual(splitSize('รองเท้า Safety หุ้มส้น  เบอร์ 41 /JTAGCO/ JJ 30'), { model: 'รองเท้า Safety หุ้มส้น /JTAGCO/ JJ 30', size: '41' });
  assert.deepEqual(splitSize('ชุดหมีพ่นสี size 2XL'), { model: 'ชุดหมีพ่นสี', size: '2XL' });
  assert.deepEqual(splitSize('หมวกคลุมกันสะเก็ดไฟ (Size L)'), { model: 'หมวกคลุมกันสะเก็ดไฟ', size: 'L' });
  assert.deepEqual(splitSize('ถุงมือ Nitrile M'), { model: 'ถุงมือ Nitrile', size: 'M' });
  assert.deepEqual(splitSize('แว่นตานิรภัย สีใส'), { model: 'แว่นตานิรภัย สีใส', size: '' });
  assert.deepEqual(splitSize('L'), { model: 'L', size: '' }, 'A name is never emptied');
});

test('each product lands in one pile, and the piles to order are exactly what the formula says to order', () => {
  // 30 a month: runs out within the 30 days of delivery at 30 or less, and reaches the reorder point at 60.
  const used = id => months.map(month => issue(id, `${month}-10`, 30));
  const products = ['out', 'soon', 'soon-edge', 'rop', 'rop-edge', 'ok', 'kept', 'idle', 'emptied', 'never', 'negative', 'reused']
    .map(id => product(id, { can_reorder: id !== 'reused' }));
  const items = build(products, {
    stock: { out: 0, soon: 12, 'soon-edge': 30, rop: 31, 'rop-edge': 60, ok: 61, kept: 400, idle: 5, emptied: 0, never: 0, negative: -2, reused: 0 },
    moves: [...['out', 'soon', 'soon-edge', 'rop', 'rop-edge', 'ok', 'reused'].flatMap(used), issue('kept', '2026-10-01', 3), issue('emptied', '2026-07-02', 4), issue('negative', '2026-07-02', 2)],
  });
  assert.deepEqual(Object.fromEntries(items.map(item => [item.id, item.pile])), {
    out: 'out', soon: 'soon', 'soon-edge': 'soon', rop: 'rop', 'rop-edge': 'rop', ok: 'ok', kept: 'ok',
    idle: 'idle', emptied: 'idle', never: 'never', negative: 'out', reused: 'no',
  });
  const formula = order.calculateOrderRows({
    products, months, leadMonths: 1, stocks: items.map(item => ({ product_id: item.id, current_stock: item.stock })), transactions: ['out', 'soon', 'soon-edge', 'rop', 'rop-edge', 'ok', 'reused'].flatMap(used),
  });
  const toOrder = items.filter(item => TO_ORDER.includes(item.pile)).map(item => item.id).sort();
  assert.deepEqual(toOrder, formula.filter(row => row.requiresOrder).map(row => row.product.id).sort());
  formula.filter(row => row.requiresOrder).forEach(row => {
    assert.equal(items.find(item => item.id === row.product.id).need, Math.ceil(row.needToOrder));
  });
  assert.equal(items.find(item => item.id === 'reused').need, 0, 'Not ordered again, so nothing to order');
  assert.equal(items.find(item => item.id === 'soon').days, 12);
});

test('an order quantity moves a product to the ordered pile but never changes the formula or its quantity', () => {
  const moves = [issue('glove', '2026-10-05', 90), issue('shoe', '2026-10-05', 90)];
  const plain = build([product('glove'), product('shoe')], { stock: { glove: 0, shoe: 10 }, moves });
  const ordered = build([product('glove'), product('shoe')], {
    stock: { glove: 0, shoe: 10 }, moves,
    remarks: [{ product_id: 'glove', actual_order_qty: 70 }, { product_id: 'shoe', actual_order_qty: null, remark: 'รอราคา' }],
  });
  assert.equal(pileOf(ordered, 'glove'), 'wait');
  assert.equal(pileOf(ordered, 'shoe'), 'soon', 'A remark without a quantity is not an order');
  assert.deepEqual(ordered.map(item => item.need), plain.map(item => item.need));
  assert.deepEqual(ordered.map(item => item.row), plain.map(item => item.row));
  assert.equal(runOutWeek(ordered.find(item => item.id === 'glove')), -1);
});

test('usage counts the three months only, and the small chart shows six months including the running one', () => {
  const [item] = build([product('glove')], { stock: { glove: 20 }, moves: [
    issue('glove', '2026-07-03', 5), issue('glove', '2026-10-05', 6), issue('glove', '2026-10-05', 4, 'borrow'),
    issue('glove', '2026-12-20', 50), issue('glove', '2026-11-01', 100, 'stock_in'), issue('glove', '2026-06-01', 9),
  ] });
  assert.equal(item.row.usage3, 10);
  assert.deepEqual(item.monthly, [5, 0, 0, 10, 0, 50]);
  assert.deepEqual(item.issuedOn, ['2026-10-05']);
  assert.equal(item.lastOut, '2026-12-20');
});

test('the day a product ran out is worked back from the present stock', () => {
  const moves = [issue('x', '2026-10-01', 10, 'stock_in'), issue('x', '2026-10-01', 4), issue('x', '2026-10-20', 6), issue('x', '2026-11-02', 2, 'return'), issue('x', '2026-11-02', 2)];
  assert.deepEqual(balanceHistory(0, moves), { opening: 0, days: [{ date: '2026-10-01', balance: 6 }, { date: '2026-10-20', balance: 0 }, { date: '2026-11-02', balance: 0 }] });
  assert.equal(emptySince(0, moves), '2026-10-20');
  assert.equal(emptySince(3, moves), '', 'Not empty');
  assert.equal(emptySince(0, []), '', 'Unknown without movements');
  assert.equal(emptySince(-2, [issue('x', '2026-11-05', 2)]), '', 'Already empty before the first movement we have');
  assert.equal(emptySince(0, [issue('x', '2026-11-05', 2)]), '2026-11-05');
  assert.equal(dayISO(dayNumber('2026-12-25') + 30), '2027-01-24');
});

test('sizes of a model share one row per company, in size order, with never-used repeats marked', () => {
  const items = build([
    product('b', { name: 'รองเท้านิรภัย เบอร์ 43', image_url: ' https://example.test/shoe.jpg' }), product('a', { name: 'รองเท้านิรภัย เบอร์ 41' }),
    product('again', { name: 'รองเท้านิรภัย  เบอร์ 43' }), product('other', { name: 'รองเท้านิรภัย เบอร์ 41', company_id: 'amt' }),
    product('xl', { name: 'ชุดหมี size XL' }), product('m', { name: 'ชุดหมี size M' }), product('2xl', { name: 'ชุดหมี size 2XL' }),
    product('one', { name: 'ถุงมือกันบาด Size L' }),
  ], { stock: { b: 4 }, moves: [issue('b', '2026-10-01', 1)] });
  const models = groupModels(items);
  const shoe = models.find(model => model.key === 'aab|รองเท้านิรภัย');
  assert.deepEqual(shoe.items.map(item => [item.id, item.size, item.duplicate]), [['a', '41', false], ['b', '43', false], ['again', '43', true]]);
  assert.equal(shoe.name, 'รองเท้านิรภัย');
  assert.equal(shoe.image, 'https://example.test/shoe.jpg');
  assert.deepEqual(models.find(model => model.companyId === 'amt').items.map(item => item.id), ['other'], 'Companies never share a row');
  assert.deepEqual(models.find(model => model.name === 'ชุดหมี').items.map(item => item.size), ['M', 'XL', '2XL']);
  assert.equal(models.find(model => model.items[0].id === 'one').name, 'ถุงมือกันบาด Size L', 'A model with one size keeps its full name');
  assert.equal(models.reduce((count, model) => count + model.items.length, 0), items.length, 'No product is lost');
});

test('rows start with what is empty, most used first, then what runs out first', () => {
  const products = ['empty small', 'empty big', 'late', 'early', 'fine', 'unused'].map(id => product(id));
  const items = build(products, {
    stock: { 'empty small': 0, 'empty big': 0, late: 50, early: 5, fine: 900, unused: 0 },
    moves: [issue('empty small', '2026-10-01', 9), issue('empty big', '2026-10-01', 300), issue('late', '2026-10-01', 90), issue('early', '2026-10-01', 90), issue('fine', '2026-10-01', 90)],
  });
  const all = new Set(items.map(item => item.id));
  assert.deepEqual(stockRows(groupModels(items), all).map(row => row.worst.id), ['empty big', 'empty small', 'early', 'late', 'fine', 'unused']);
  assert.deepEqual(stockRows(groupModels(items), new Set(['late', 'fine'])).map(row => row.worst.id), ['late', 'fine']);
  assert.equal(runOutWeek(items.find(item => item.id === 'early')), 0);
  assert.equal(runOutWeek(items.find(item => item.id === 'late')), 7);
  assert.equal(runOutWeek(items.find(item => item.id === 'fine')), -1);
});

test('switched-off products keep their stock but are never counted to order, and mixed units are not added up', () => {
  const items = build([product('old', { is_active: false }), product('ถุงมือ L', { unit: 'pair' }), product('ถุงมือ M', { unit: 'piece' })], {
    stock: { old: 0, 'ถุงมือ L': 4, 'ถุงมือ M': 3 }, moves: [issue('old', '2026-10-01', 40)],
  });
  const old = items.find(item => item.id === 'old');
  assert.equal(old.pile, 'off');
  assert.equal(old.need, 0);
  assert.equal(old.product.is_active, false);
  const gloves = groupModels(items).find(model => model.name === 'ถุงมือ');
  assert.deepEqual(sumByUnit(gloves.items, item => item.stock), [{ unit: 'piece', quantity: 3 }, { unit: 'pair', quantity: 4 }]);
  assert.deepEqual(sumByUnit([old], item => item.stock), [{ unit: 'pair', quantity: 0 }]);
});
