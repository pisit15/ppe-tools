const { test, expect } = require('@playwright/test');
const { mockPPE } = require('./ppe-mock.cjs');

const employees = [
  { id: '1', company_id: 'aab', employee_code: 'E1', name: 'นางสาวผู้เบิก ทดสอบ', department: 'ฝ่าย ช่าง', is_active: true },
  { id: '2', company_id: 'aab', employee_code: 'E2', name: 'นายคนใหม่ ใจดี', department: 'ฝ่าย ประกอบ', is_active: true },
];
const make = () => [
  { id: 'glove', name: 'ถุงมือกันบาด', stock: 50, reserved: 10, moves: [['2026-12-01', 20], ['2026-11-01', 5]] },
  { id: 'mask', name: 'หน้ากากคาร์บอน', type: 'mask', stock: 9, moves: [['2026-12-01', 12]] },
  { id: 'vest-m', name: 'ชุดป้องกัน size M', type: 'vest', stock: 4 }, { id: 'vest-l', name: 'ชุดป้องกัน size L', type: 'vest', stock: 0, moves: [['2026-10-10', 6]] },
  { id: 'closed', name: 'หมวกรุ่นเก่า', type: 'helmet', stock: 30, is_active: false, moves: [['2026-12-01', 1]] },
];
const lines = page => page.getByTestId('slip-line');
const quantity = (page, name) => page.getByRole('textbox', { name: `จำนวน ${name}` });
const save = page => page.getByTestId('slip-save');
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('one slip: person, day and several products are saved in one request, and can be undone', async ({ page }) => {
  const state = await mockPPE(page, make(), { employees });
  await page.goto('/ppe/stock-out?company_id=aab');
  await expect(save(page)).toHaveText('ยังไม่มีรายการในใบ');
  await page.getByRole('button', { name: 'ใส่ในใบ ถุงมือกันบาด' }).click();
  await quantity(page, 'ถุงมือกันบาด').fill('3');
  await expect(save(page), 'Nobody is chosen for the user').toHaveText('เลือกผู้เบิกหรือฝ่ายก่อน');
  await page.getByRole('button', { name: /^ผู้เบิก ทดสอบ/ }).click();
  await page.getByRole('button', { name: 'อ. 1 ธ.ค. 3 รายการ' }).click();
  await expect(lines(page), 'The switched-off helmet of that day is left out').toHaveCount(2);
  await expect(page.getByRole('status')).toContainText('อีก 1 รายการปิดใช้งานแล้ว');
  await expect(quantity(page, 'ถุงมือกันบาด')).toHaveValue('20');
  await expect(lines(page).first()).toContainText('มี 40 จะเหลือ 20 (จองไว้ 10)');
  await expect(lines(page).last()).toContainText('มีแค่ 9 ชิ้น');
  await expect(save(page)).toBeDisabled();
  await page.getByRole('button', { name: 'ใส่ 9', exact: true }).click();
  await page.getByRole('button', { name: 'ทุกรายการที่มีของ' }).click();
  await expect(page.getByTestId('slip-product').filter({ hasText: 'หมวกรุ่นเก่า' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ไซซ์ L หมด' })).toBeDisabled();
  await page.getByRole('button', { name: 'ไซซ์ M เหลือ 4' }).click();
  await expect(quantity(page, 'ชุดป้องกัน size M')).toBeFocused();
  await expect(save(page)).toHaveText('ยังไม่ได้ใส่จำนวน 1 รายการ');
  await page.keyboard.type('2x');
  await page.getByRole('button', { name: 'วันก่อนหน้า' }).click();
  await expect(page.getByRole('button', { name: 'วันที่เบิก พฤ. 24 ธ.ค.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/ppe-slip-out.png', fullPage: true });
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('บันทึกใบเบิก พฤ. 24 ธ.ค. ช่าง ผู้เบิก ทดสอบ แล้ว 3 รายการ');
  expect(state.writes).toEqual([{ method: 'POST', path: '/api/ppe/transactions', body: {
    company_id: 'aab', transaction_type: 'stock_out', transaction_date: '2026-12-24', employee_code: 'E1', department: 'ฝ่าย ช่าง', po_number: null, notes: null,
    items: [{ product_id: 'glove', quantity: 20 }, { product_id: 'mask', quantity: 9 }, { product_id: 'vest-m', quantity: 2 }] } }]);
  await expect(lines(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'วันที่เบิก พฤ. 24 ธ.ค.' }), 'The day stays for the next slip').toBeVisible();
  await expect(page.getByRole('button', { name: /^ผู้เบิก ทดสอบ/ })).toHaveAttribute('aria-pressed', 'true');
  const latest = page.getByTestId('recent-slip').first();
  await latest.getByRole('button').first().click();
  await expect(latest).toContainText('3 รายการ');
  await expect(latest.getByRole('button', { name: 'แก้ไข ถุงมือกันบาด' })).toBeVisible();
  await page.getByRole('button', { name: 'เลิกทำ' }).click();
  await expect(page.getByRole('status')).toHaveText(/เลิกทำแล้ว/);
  await expect(lines(page)).toHaveCount(3);
  expect(state.writes.filter(write => write.method === 'DELETE')).toHaveLength(3);
});

test('a refused or lost answer keeps the slip, and says what to do', async ({ page }) => {
  const state = await mockPPE(page, make(), { employees });
  await page.goto('/ppe/stock-out?company_id=aab');
  await page.getByRole('button', { name: /^เลือกผู้เบิก/ }).click();
  await page.getByRole('combobox', { name: 'พิมพ์ชื่อ รหัส หรือฝ่าย' }).fill('ใจดี');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'ยืม', exact: true }).click();
  await page.getByRole('searchbox', { name: 'ค้นหาสินค้า' }).fill('หน้ากาก');
  await page.getByRole('button', { name: 'ใส่ในใบ หน้ากากคาร์บอน' }).click();
  await quantity(page, 'หน้ากากคาร์บอน').fill('2');
  state.saveAnswer = 'ของไม่พอ “หน้ากากคาร์บอน” พร้อมเบิก 1';
  await save(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('พร้อมเบิก 1');
  state.saveAnswer = 'lost';
  await save(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('บันทึกล่าสุด');
  await expect(quantity(page, 'หน้ากากคาร์บอน')).toHaveValue('2');
  state.saveAnswer = '';
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('บันทึกใบยืม ศ. 25 ธ.ค. ประกอบ คนใหม่ ใจดี แล้ว 1 รายการ');
  expect(state.writes.at(-1).body).toMatchObject({ transaction_type: 'borrow', employee_code: 'E2', department: 'ฝ่าย ประกอบ' });
});

test('stock-in starts with what must be ordered, and one PO takes several products', async ({ page }) => {
  const state = await mockPPE(page, make(), { employees });
  await page.goto('/ppe/stock-in?company_id=aab');
  await expect(page.getByRole('button', { name: 'ที่ต้องสั่ง' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel(/^เลข PO/).fill(' PO26000500 ');
  await page.getByRole('button', { name: 'ไซซ์ L เหลือ 0' }).click();
  await page.keyboard.type('30');
  await expect(lines(page)).toContainText('จาก 0 เป็น 30');
  await page.getByRole('button', { name: 'ทุกรายการ' }).click();
  await page.getByRole('button', { name: 'ใส่ในใบ ถุงมือกันบาด' }).click();
  await page.keyboard.type('100');
  await expect(page.getByRole('button', { name: 'วันถัดไป' })).toBeDisabled();
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('บันทึกใบรับเข้า ศ. 25 ธ.ค. PO26000500 แล้ว 2 รายการ');
  expect(state.writes[0].body).toMatchObject({ transaction_type: 'stock_in', po_number: 'PO26000500', employee_code: null, items: [{ product_id: 'vest-l', quantity: 30 }, { product_id: 'glove', quantity: 100 }] });
  await page.getByRole('button', { name: 'รับคืน' }).click();
  await expect(page.getByLabel(/^เลขอ้างอิง/)).toBeVisible();
});

test('every company together cannot be written to, and a company without people uses its departments', async ({ page }) => {
  await mockPPE(page, make());
  await page.goto('/ppe/stock-out?company_id=all');
  await expect(page.getByText('เลือกบริษัทจากเมนูก่อน แล้วจึงบันทึกเบิกออก')).toBeVisible();
  await page.goto('/ppe/stock-out?company_id=aab');
  await expect(page.getByRole('button', { name: /^เลือกผู้เบิก/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^เลือกฝ่าย/ }).click();
  await page.getByRole('option', { name: 'ฝ่ายผลิต' }).click();
  await page.getByRole('button', { name: 'ใส่ในใบ ถุงมือกันบาด' }).click();
  await quantity(page, 'ถุงมือกันบาด').fill('1');
  await expect(save(page)).toBeEnabled();
});

test('phones: the slip, the save button and the lists fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await mockPPE(page, make(), { employees });
  await page.goto('/ppe/stock-out?company_id=aab');
  await page.getByRole('button', { name: /^ผู้เบิก ทดสอบ/ }).click();
  await page.getByRole('button', { name: 'อ. 1 ธ.ค. 3 รายการ' }).click();
  await page.getByRole('button', { name: 'ใส่ 9', exact: true }).click();
  expect(await fits(page)).toBe(true);
  const button = await save(page).boundingBox(), menu = await page.getByRole('navigation', { name: 'เมนูหลัก PPE' }).boundingBox();
  expect(button.y + button.height).toBeLessThanOrEqual(menu.y);
  await page.screenshot({ path: 'test-results/ppe-slip-phone.png', fullPage: true });
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('แล้ว 2 รายการ');
  expect(state.writes).toHaveLength(1);
  await page.goto('/ppe/stock-in?company_id=aab');
  await expect(page.getByTestId('slip-product').first()).toBeVisible();
  expect(await fits(page)).toBe(true);
});
