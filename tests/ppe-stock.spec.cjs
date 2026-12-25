const { test, expect } = require('@playwright/test');
const { mockPPE } = require('./ppe-mock.cjs');

// Usage of 9 in three months is 3 a month, so with 30 days of lead time the reorder point is 6.
const months = [['2026-10-10', 9]];
const every = [
  { id: 'below', name: 'ถุงมือ ต่ำกว่าจุดสั่งซื้อ', item_code: 'LOW', stock: 4, moves: months },
  { id: 'equal', name: 'รองเท้า เท่าจุดสั่งซื้อ', item_code: 'EQUAL', type: 'shoes', stock: 6, moves: [['2026-10-10', 9, 'borrow']] },
  { id: 'soon', name: 'หน้ากาก หมดก่อนของมา', item_code: 'SOON', type: 'mask', stock: 1, moves: months },
  { id: 'empty', name: 'แว่นตา หมดแต่ยังใช้', item_code: 'EMPTY', type: 'glasses', stock: 0, moves: [['2026-11-20', 3], ['2026-09-01', 3, 'stock_in']] },
  { id: 'above', name: 'หมวก สูงกว่าจุดสั่งซื้อ', item_code: 'ABOVE', type: 'helmet', stock: 7, min_stock: 10, moves: [...months, ['2026-12-20', 500], ['2026-10-02', 100, 'stock_in']] },
  { id: 'reused', name: 'หมวก มือสอง', type: 'helmet', stock: 0, can_reorder: false, moves: [['2026-10-10', 90]] },
  { id: 'unused', name: 'เสื้อ มีของแต่ไม่มีใครเบิก', type: 'vest', stock: 2, moves: [['2026-07-02', 1]] },
  { id: 'never', name: 'สายรัด ยังไม่เคยรับเข้า', stock: 0 },
  { id: 'closed', name: 'สินค้ายกเลิกใช้งาน', stock: 16, is_active: false, moves: [['2026-10-10', 100]] },
  { id: 'other', name: 'สินค้า บริษัทบี', company_id: 'bbb', stock: 42 },
];
const sizes = [
  ...[['41', 5], ['42', 0], ['43', 90]].map(([size, stock]) => ({ id: `shoe-${size}`, name: `รองเท้านิรภัย เบอร์ ${size}`, type: 'shoes', unit: 'pair', stock, moves: [['2026-10-10', 30]] })),
  { id: 'shoe-44', name: 'รองเท้านิรภัย เบอร์ 44', type: 'shoes', unit: 'pair', stock: 0 },
  { id: 'shoe-44b', name: 'รองเท้านิรภัย  เบอร์ 44', type: 'shoes', unit: 'pair', stock: 0 },
  { id: 'plug', name: 'ที่อุดหู', type: 'earplugs', unit: 'box', stock: 12, reserved: 4, moves: [['2026-11-02', 6]] },
];

const rows = page => page.getByTestId('stock-row');
const title = page => page.locator('h2[aria-live]');
const pile = (page, name) => page.getByRole('region', { name: 'สถานะสินค้า' }).getByRole('button', { name: new RegExp(`^${name} \\d`) });
const detail = page => page.getByRole('complementary', { name: 'รายละเอียดสินค้า' });
async function openStock(page, items, options = {}) {
  const state = await mockPPE(page, items, options);
  await page.goto(`/ppe?company_id=${options.company || 'aab'}`);
  await expect(rows(page).first()).toBeVisible();
  return state;
}
const names = async page => (await rows(page).getByRole('button', { expanded: false }).allInnerTexts());

test('each pile lists its own products, and what must be ordered equals the order page', async ({ page }) => {
  const state = await openStock(page, every);
  await expect(page.getByRole('heading', { name: 'สต็อก PPE AAB', exact: true })).toBeVisible();
  await expect(page.getByText('บันทึกเบิกถึงวันที่ 20 ธ.ค. (5 วันก่อน)')).toBeVisible();
  await expect(title(page)).toHaveText('ต้องสั่ง 4 รายการ');
  expect(await names(page)).toEqual([every[3], every[2], every[0], every[1]].map(item => item.name));
  await expect(rows(page).first()).toContainText('หมดแล้ว ตั้งแต่ 20 พ.ย.');
  for (const [name, count, listed] of [
    ['หมดแล้ว', 1, ['empty']], ['หมดก่อนของมา', 1, ['soon']], ['ถึงจุดสั่งซื้อ', 2, ['below', 'equal']], ['พอใช้', 1, ['above']],
    ['ไม่สั่งเพิ่ม', 1, ['reused']], ['ไม่มีใครเบิก', 1, ['unused']], ['ยังไม่เคยรับเข้า', 1, ['never']], ['ยังไม่ต้องสั่ง', 4, ['above', 'reused', 'unused', 'never']],
  ]) {
    await pile(page, name).click();
    await expect(title(page)).toHaveText(`${name} ${count} รายการ`);
    expect(await names(page)).toEqual(listed.map(id => every.find(item => item.id === id).name));
  }
  await expect(pile(page, 'สั่งแล้ว รอของ')).toHaveCount(0);
  const read = state.requests.find(url => url.pathname === '/api/ppe/transactions');
  expect(read.searchParams.get('start_date'), 'Six months for the small chart').toBe('2026-07-01');
  await page.screenshot({ path: 'test-results/ppe-stock-desktop.png', fullPage: true });

  await page.getByRole('link', { name: /^สั่งซื้อ/ }).click();
  await expect(page.getByRole('checkbox', { name: 'เฉพาะที่ต้องสั่งซื้อ (4)' })).toBeVisible();
  expect((await page.getByTestId('order-item').evaluateAll(list => list.map(item => item.getAttribute('data-product-code')))).filter(code => ['LOW', 'EQUAL', 'SOON', 'EMPTY'].includes(code)).sort()).toEqual(['EMPTY', 'EQUAL', 'LOW', 'SOON']);
});

test('"show all" lists every product in use at once, whatever was listed before', async ({ page }) => {
  const others = Array.from({ length: 60 }, (_, index) => ({ id: `n${index}`, name: `สินค้า ${String(index).padStart(2, '0')}x`, stock: 1 }));
  await openStock(page, [...every, ...others]);
  const all = page.getByRole('button', { name: 'ดูทั้งหมด 68 รายการ', exact: true });
  await all.click();
  await expect(title(page)).toHaveText('ทั้งหมด 68 รายการ');
  await expect(rows(page)).toHaveCount(68);
  await expect(page.getByRole('button', { name: /^ดูอีก/ })).toHaveCount(0);
  await expect(all).toHaveCount(0);
  const listed = await names(page);
  expect(listed.slice(0, 5), 'Most urgent first, as in the other lists').toEqual([every[3], every[2], every[0], every[1], every[4]].map(item => item.name));
  expect([...listed].sort()).toEqual([...every.slice(0, 8), ...others].map(item => item.name).sort());

  await page.getByRole('button', { name: 'ดูที่ปิดใช้งานแล้ว 1 รายการ' }).click();
  await expect(title(page)).toHaveText('ปิดใช้งานแล้ว 1 รายการ');
  await all.click();
  await expect(rows(page)).toHaveCount(68);
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('หมวก');
  await expect(all, 'A search already covers everything').toHaveCount(0);
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('');
  await expect(title(page)).toHaveText('ทั้งหมด 68 รายการ');
  await pile(page, 'ต้องสั่ง').click();
  await expect(title(page)).toHaveText('ต้องสั่ง 4 รายการ');
  await expect(all).toBeVisible();
});

test('entering an order quantity moves the product to "ordered", without touching the others', async ({ page }) => {
  const state = await mockPPE(page, every);
  state.remarks.push({ product_id: 'soon', period: '2026-11', actual_order_qty: 12 }, { product_id: 'below', period: '2026-10', actual_order_qty: 5 });
  await page.goto('/ppe?company_id=aab');
  await expect(title(page)).toHaveText('ต้องสั่ง 3 รายการ');
  await pile(page, 'สั่งแล้ว รอของ').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('สั่งแล้ว 12 ชิ้น');
});

test('usage counts the last three complete months, and the running month only when it is picked', async ({ page }) => {
  await openStock(page, every);
  const period = page.getByRole('combobox', { name: 'ช่วงการใช้งาน', exact: true });
  await expect(period).toHaveValue('2026-11');
  await expect(period.locator('option:checked')).toHaveText('ก.ย. 69 – พ.ย. 69');
  await expect(period.locator('option').first()).toHaveText('ต.ค. 69 – ธ.ค. 69 (ยังไม่ครบเดือน)');
  await period.selectOption('2026-12');
  await expect(title(page)).toHaveText('ต้องสั่ง 5 รายการ');
  await period.selectOption('2026-03');
  await expect(title(page)).toHaveText('ต้องสั่ง 0 รายการ');
  await expect(page.getByText('ไม่มีรายการที่ต้องสั่ง')).toBeVisible();
});

test('a failed load hides the numbers until a retry succeeds, also after changing company', async ({ page }) => {
  const state = await openStock(page, every);
  state.failReads = true;
  await page.getByRole('combobox', { name: 'เลือกบริษัท', exact: true }).selectOption('bbb');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('โหลดข้อมูลไม่สำเร็จ');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'สถานะสินค้า' })).toHaveCount(0);
  state.failReads = false;
  await page.getByRole('button', { name: 'ลองอีกครั้ง', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'สต็อก PPE บริษัทบี', exact: true })).toBeVisible();
  await expect(title(page)).toHaveText('ยังไม่ต้องสั่ง 1 รายการ');
  await expect(rows(page)).toContainText('สินค้า บริษัทบี');
});

test('sizes of a model share one row; each size opens its own detail', async ({ page }) => {
  await openStock(page, sizes);
  await expect(title(page)).toHaveText('ต้องสั่ง 2 รายการ ใน 1 รุ่น');
  const shoe = rows(page).first();
  await expect(shoe).toContainText('รองเท้านิรภัย');
  await expect(shoe).toContainText('95 คู่');
  await expect(shoe).toContainText('มีชื่อซ้ำในระบบ 1 รายการ');
  await expect(shoe.getByRole('group', { name: 'ไซซ์' }).getByRole('button')).toHaveCount(4);
  await shoe.getByRole('button', { name: 'ไซซ์ 41 เหลือ 5 คู่ หมดก่อนของมา' }).click();
  await expect(detail(page).getByRole('heading', { name: 'รองเท้านิรภัย เบอร์ 41' })).toBeVisible();
  // 5 pairs at 10 a month last 15 days; new stock takes 30.
  await expect(detail(page)).toContainText('หมดราว 9 ม.ค.');
  await expect(detail(page)).toContainText('สั่งวันนี้ ของมาถึง 24 ม.ค. จะไม่มีของใช้ 15 วัน ต้องสั่ง 25 คู่ ตามสูตรจัดซื้อ');
  await detail(page).getByRole('button', { name: /^ไซซ์ 42/ }).click();
  await expect(detail(page)).toContainText('หมดมาแล้ว 76 วัน');
  await expect(detail(page).getByRole('link', { name: 'เบิกออก' })).toHaveCount(0);
  await detail(page).getByRole('button', { name: 'ปิดรายละเอียด' }).click();
  await expect(detail(page)).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('อุดหู');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('จองไว้ 4');
  await rows(page).getByRole('button', { name: 'ที่อุดหู' }).click();
  await expect(detail(page)).toContainText('จองไว้ 4 พร้อมเบิก 8');
});

test('the run-out chart shows the weeks and filters the list by one', async ({ page }) => {
  await openStock(page, sizes);
  // 12 boxes at 2 a month last 180 days; 90 pairs last 270; only size 41 runs out within 13 weeks.
  const week = page.getByRole('button', { name: 'สัปดาห์ที่เริ่ม 8 ม.ค. หมด 1 รายการ' });
  await expect(week.getByTitle('รองเท้านิรภัย เบอร์ 41')).toHaveAttribute('title', 'รองเท้านิรภัย เบอร์ 41\nเหลือ 5 คู่ หมดราว 9 ม.ค.');
  await expect(page.getByRole('list', { name: 'ความหมายของสีในกราฟ' }).getByRole('listitem')).toHaveText(['หมดก่อนของมา', 'ถึงจุดสั่งซื้อ', 'พอใช้', 'ไม่สั่งเพิ่ม']);
  await week.click();
  await expect(title(page)).toHaveText('หมดในสัปดาห์ 8 ม.ค. 1 รายการ');
  await expect(rows(page)).toHaveCount(1);
  await week.click();
  await expect(title(page)).toHaveText('ต้องสั่ง 2 รายการ ใน 1 รุ่น');
  await expect(page.getByRole('button', { name: /^สัปดาห์ที่เริ่ม 1 ม\.ค\./ })).toBeDisabled();
  await page.getByRole('button', { name: 'ดูทั้งหมด 6 รายการ' }).click();
  await week.click();
  await expect(title(page)).toHaveText('หมดในสัปดาห์ 8 ม.ค. 1 รายการ');
  await page.getByRole('button', { name: 'ดูทั้งหมด 6 รายการ' }).click();
  await expect(title(page)).toHaveText('ทั้งหมด 6 รายการ ใน 2 รุ่น');
});

test('editing saves only what changed, and a failed save keeps the stored values', async ({ page }) => {
  const state = await openStock(page, every);
  await rows(page).first().getByRole('button').first().click();
  await detail(page).getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  const form = page.getByRole('form', { name: 'แก้ไขข้อมูล' });
  await form.getByLabel('Item Code').fill(' 00123 ');
  await form.getByLabel('ราคาต่อหน่วย (฿)').fill('45.5');
  await form.getByLabel('ขั้นต่ำ').fill('20');
  await form.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'บันทึก “แว่นตา หมดแต่ยังใช้” แล้ว' })).toBeVisible();
  expect(state.writes).toEqual([{ method: 'PATCH', path: '/api/ppe/products', body: { id: 'empty', item_code: '00123', unit_price: 45.5, min_stock: 20 } }]);

  state.failWrites.add('empty');
  await detail(page).getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  await expect(form.getByLabel('Item Code')).toHaveValue('00123');
  await form.getByLabel('สั่งซื้อเพิ่มเมื่อใกล้หมด').uncheck();
  await form.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'บันทึกไม่สำเร็จ กรุณาลองใหม่' })).toBeVisible();
  await expect(title(page)).toHaveText('ต้องสั่ง 4 รายการ');
  state.failWrites.clear();
  await form.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(title(page)).toHaveText('ต้องสั่ง 3 รายการ');
  expect(state.writes.at(-1).body).toEqual({ id: 'empty', can_reorder: false });
  await page.reload();
  await expect(title(page)).toHaveText('ต้องสั่ง 3 รายการ');
});

test('selected products are set or switched off together, and "undo" puts them back', async ({ page }) => {
  const state = await openStock(page, every);
  await rows(page).nth(1).getByRole('checkbox').check();
  await rows(page).nth(2).getByRole('checkbox').check();
  const bar = page.getByRole('group', { name: 'ทำกับรายการที่เลือก' });
  await expect(bar).toContainText('เลือกไว้ 2 รุ่น 2 รายการ ยังมีของเหลืออยู่ 2 รายการ');
  await bar.getByRole('button', { name: 'ตั้งเป็นไม่สั่งเพิ่ม' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'ตั้งเป็นไม่สั่งเพิ่มแล้ว 2 รายการ' })).toBeVisible();
  await expect(title(page)).toHaveText('ต้องสั่ง 2 รายการ');
  await expect(bar).toHaveCount(0);
  await page.getByRole('button', { name: 'เลิกทำ' }).click();
  await expect(title(page)).toHaveText('ต้องสั่ง 4 รายการ');
  expect(state.writes.map(write => write.body)).toEqual([
    { id: 'soon', can_reorder: false }, { id: 'below', can_reorder: false }, { id: 'soon', can_reorder: true }, { id: 'below', can_reorder: true },
  ]);

  // One of the two cannot be saved: it stays, and the message says so.
  state.failWrites.add('equal');
  await page.getByRole('checkbox', { name: 'เลือกทั้งหมดในรายการ' }).check();
  await expect(bar).toContainText('เลือกไว้ 4 รุ่น 4 รายการ');
  await bar.getByRole('button', { name: 'ปิดใช้งาน' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'ปิดใช้งานแล้ว 3 รายการ ประวัติเดิมยังอยู่ อีก 1 รายการบันทึกไม่สำเร็จ' })).toBeVisible();
  expect(await names(page)).toEqual([every[1].name]);
});

test('switched-off products are kept apart, with their stock, and can be switched on again', async ({ page }) => {
  const state = await openStock(page, every);
  await page.getByRole('button', { name: 'ดูที่ปิดใช้งานแล้ว 1 รายการ' }).click();
  await expect(title(page)).toHaveText('ปิดใช้งานแล้ว 1 รายการ');
  await rows(page).getByRole('button', { name: 'สินค้ายกเลิกใช้งาน' }).click();
  await expect(detail(page)).toContainText('ยังมีของเหลือ 16 ชิ้น');
  await expect(detail(page).getByRole('link')).toHaveCount(0);
  await detail(page).getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  await detail(page).getByRole('button', { name: 'เปิดใช้งานอีกครั้ง' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'เปิดใช้งานแล้ว 1 รายการ' })).toBeVisible();
  expect(state.writes).toEqual([{ method: 'PATCH', path: '/api/ppe/products', body: { id: 'closed', is_active: true } }]);
  await pile(page, 'ต้องสั่ง').click();
  await expect(title(page)).toHaveText('ต้องสั่ง 5 รายการ');

  // A search over active products still says when a switched-off one matches.
  await rows(page).getByRole('button', { name: every[8].name }).click();
  await detail(page).getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  await detail(page).getByRole('button', { name: 'ปิดใช้งาน', exact: true }).click();
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('ยกเลิก');
  await expect(page.getByText('ไม่พบสินค้าที่ค้นหา')).toBeVisible();
  await page.getByRole('button', { name: 'ดูที่ปิดใช้งานแล้ว 1 รายการ' }).click();
  await expect(rows(page)).toHaveCount(1);
});

test('new products are ordered again by default, or not when that is unticked', async ({ page }) => {
  const state = await openStock(page, every);
  const add = page.getByRole('button', { name: 'เพิ่มสินค้า', exact: true });
  await add.click();
  const form = page.getByRole('form', { name: 'เพิ่มสินค้า' });
  await expect(form.getByLabel('สั่งซื้อเพิ่มเมื่อใกล้หมด')).toBeChecked();
  await form.getByLabel('ชื่อสินค้า').fill('ถุงมือรุ่นใหม่');
  await form.getByLabel('หน่วย').selectOption('pair');
  await form.getByRole('button', { name: 'บันทึก' }).click();
  await expect(detail(page).getByRole('heading', { name: 'ถุงมือรุ่นใหม่' })).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  expect(state.writes[0]).toEqual({ method: 'POST', path: '/api/ppe/products', body: { company_id: 'aab', name: 'ถุงมือรุ่นใหม่', type: 'gloves', unit: 'pair', min_stock: 10, image_url: null, can_reorder: true } });
  await add.click();
  await form.getByLabel('ชื่อสินค้า').fill('หมวกยืมใช้');
  await form.getByLabel('สั่งซื้อเพิ่มเมื่อใกล้หมด').uncheck();
  await form.getByRole('button', { name: 'บันทึก' }).click();
  await expect(detail(page)).toContainText('ตั้งไว้เป็นไม่สั่งเพิ่ม');
  expect(state.writes[1].body).toMatchObject({ name: 'หมวกยืมใช้', can_reorder: false });
});

test('the two forms open with the product chosen on the stock page', async ({ page }) => {
  await openStock(page, every);
  await rows(page).filter({ hasText: every[2].name }).getByRole('button').first().click();
  await detail(page).getByRole('link', { name: 'เบิกออก' }).click();
  await expect(page).toHaveURL(/\/ppe\/stock-out\?company_id=aab&product_id=soon$/);
  await expect(page.getByTestId('slip-line')).toHaveText(new RegExp(`${every[2].name}มี 1 ชิ้น`));
  await page.goBack();
  await rows(page).filter({ hasText: every[3].name }).getByRole('button').first().click();
  await detail(page).getByRole('link', { name: 'รับเข้า' }).click();
  await expect(page).toHaveURL(/\/ppe\/stock-in\?company_id=aab&product_id=empty$/);
  await expect(page.getByTestId('slip-line')).toContainText(every[3].name);
  // Another company does not have that product, so the choice goes with the company.
  await page.getByRole('combobox', { name: 'เลือกบริษัท', exact: true }).selectOption('bbb');
  await expect(page).toHaveURL(/\/ppe\/stock-in\?company_id=bbb$/);
  await expect(page.getByRole('button', { name: 'ยังไม่มีรายการในใบ' })).toBeDisabled();
  await expect(page.getByTestId('slip-line')).toHaveCount(0);
});

test('the old stock address opens the merged page and keeps the company', async ({ page }) => {
  await mockPPE(page, every);
  await page.goto('/ppe/inventory?company_id=bbb');
  await expect(page).toHaveURL(/\/ppe\?company_id=bbb$/);
  await expect(page.getByRole('heading', { name: 'สต็อก PPE บริษัทบี', exact: true })).toBeVisible();
});

test('every company together lists all products, names the company, finds any item and saves to it', async ({ page }) => {
  const catalogue = Array.from({ length: 17 * 217 }, (_, index) => ({ id: `p${index}`, company_id: `c${index % 17}`, name: `Item ${String(Math.floor(index / 17)).padStart(3, '0')}x`, stock: 2 }));
  const state = await openStock(page, catalogue, { company: 'all', companies: [{ company_id: 'c0', company_name: 'EA Kabin' }] });
  await expect(page.getByRole('heading', { name: 'สต็อก PPE ทุกบริษัท', exact: true })).toBeVisible();
  await expect(title(page)).toHaveText('ยังไม่ต้องสั่ง 3,689 รายการ');
  await expect(rows(page)).toHaveCount(24);
  await expect(rows(page).first()).toContainText('EA KabinItem 000x');
  await expect(page.getByTestId('company-tag')).toHaveCount(24);
  await page.getByRole('button', { name: 'ดูอีก 200 จาก 3,665 รุ่น' }).click();
  await expect(rows(page)).toHaveCount(224);
  await expect(page.getByRole('button', { name: 'เพิ่มสินค้า' }), 'A product belongs to one company').toHaveCount(0);
  await page.getByRole('button', { name: 'ดูทั้งหมด 3,689 รายการ' }).click();
  await expect(title(page)).toHaveText('ทั้งหมด 3,689 รายการ');
  await expect(rows(page), 'Too many to draw at once').toHaveCount(224);

  // The last names were missing while the list stopped at 1000 rows.
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('Item 216');
  await expect(title(page)).toHaveText('ค้นหา “Item 216” 17 รายการ');
  await expect(rows(page)).toHaveCount(17);
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('EA Kabin');
  await expect(title(page)).toHaveText('ค้นหา “EA Kabin” 217 รายการ');
  await rows(page).first().getByRole('button', { name: 'Item 000x' }).click();
  await expect(detail(page).getByRole('heading', { name: 'EA Kabin Item 000x' })).toBeVisible();
  await expect(detail(page).getByRole('link', { name: 'รับเข้า' })).toHaveAttribute('href', '/ppe/stock-in?company_id=c0&product_id=p0');
  await detail(page).getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  await detail(page).getByRole('button', { name: 'ปิดใช้งาน', exact: true }).click();
  await expect(title(page)).toHaveText('ค้นหา “EA Kabin” 216 รายการ');
  expect(state.writes.map(write => write.body)).toEqual([{ id: 'p0', is_active: false }]);
});

test('columns sort both ways, and the third press goes back to the most urgent first', async ({ page }) => {
  await openStock(page, every);
  const urgent = await names(page);
  const stock = page.getByRole('columnheader', { name: /^เหลือ/ });
  await stock.getByRole('button').click();
  await expect(stock).toHaveAttribute('aria-sort', 'descending');
  expect(await names(page)).toEqual(['equal', 'below', 'soon', 'empty'].map(id => every.find(item => item.id === id).name));
  await stock.getByRole('button').click();
  await expect(stock).toHaveAttribute('aria-sort', 'ascending');
  expect((await names(page))[0]).toBe(every[3].name);
  await stock.getByRole('button').click();
  expect(await names(page)).toEqual(urgent);
});

test('phones show a list that opens in place and fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStock(page, sizes);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'สต็อก PPE' })).toBeVisible();
  await expect(page.getByText('AAB', { exact: true }).filter({ visible: true })).toBeVisible();
  expect(await fits()).toBe(true);
  const shoe = rows(page).first();
  await shoe.getByRole('button', { name: /^รองเท้านิรภัย/ }).click();
  await expect(shoe.getByRole('group', { name: 'ไซซ์' }).getByRole('button')).toHaveCount(4);
  await shoe.getByRole('button', { name: /^ไซซ์ 41/ }).click();
  await expect(shoe).toContainText('หมดราว 9 ม.ค.');
  await shoe.getByRole('button', { name: 'แก้ไขข้อมูล' }).click();
  await expect(shoe.getByLabel('Item Code')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.screenshot({ path: 'test-results/ppe-stock-phone.png', fullPage: true });
  await page.getByRole('button', { name: 'ดูทั้งหมด 6 รายการ' }).click();
  await expect(title(page)).toHaveText('ทั้งหมด 6 รายการ ใน 2 รุ่น');
  await expect(rows(page)).toHaveCount(2);
  expect(await fits()).toBe(true);
  await pile(page, 'พอใช้').click();
  await expect(title(page)).toHaveText('พอใช้ 2 รายการ');
});
