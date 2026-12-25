const { test, expect } = require('@playwright/test');
const { mockPPE } = require('./ppe-mock.cjs');

const items = [{ id: 'glove', name: 'ถุงมือ', stock: 0, moves: [['2026-11-02', 6]] }, { id: 'mask', name: 'หน้ากาก', company_id: 'bbb', stock: 4 }];
const entries = [
  ['สต็อก', '/ppe'], ['สั่งซื้อ 3 รายการ', '/ppe/reports/order'], ['เบิกออก', '/ppe/stock-out'], ['รับเข้า', '/ppe/stock-in'],
  ['คำขอเบิก 2 รายการ', '/ppe/requests'], ['ประวัติ', '/ppe/history'], ['รายงาน', '/ppe/reports'], ['พนักงานและบัญชี', '/ppe/employees'],
];
const menu = page => page.getByRole('navigation', { name: 'เมนูหลัก PPE', exact: true });
const aside = page => page.getByRole('complementary', { name: 'เมนู PPE' });

test('the menu has eight entries, keeps the company, marks the open page and shows what is waiting', async ({ page }) => {
  const state = await mockPPE(page, items);
  await page.goto('/ppe?company_id=aab');
  await expect(menu(page).getByRole('link')).toHaveCount(8);
  for (const [name, path] of entries) await expect(menu(page).getByRole('link', { name, exact: true })).toHaveAttribute('href', `${path}?company_id=aab`);
  await expect(menu(page).getByRole('list', { name: 'บันทึก' }).getByRole('link')).toHaveCount(3);
  await expect(menu(page).getByRole('list', { name: 'ข้อมูล' }).getByRole('link')).toHaveCount(3);
  await expect(menu(page).locator('[aria-current=page]')).toHaveText('สต็อก');
  const counted = state.requests.filter(url => url.pathname === '/api/ppe/menu-counts');
  expect([...new Set(counted.map(url => url.search))]).toEqual(['?company_id=aab&period=2026-11']);

  await menu(page).getByRole('link', { name: 'รับเข้า' }).click();
  await expect(page).toHaveURL(/\/ppe\/stock-in\?company_id=aab$/);
  await expect(menu(page).locator('[aria-current=page]')).toHaveText('รับเข้า');
  await page.getByRole('combobox', { name: 'เลือกบริษัท', exact: true }).selectOption('bbb');
  await expect(page).toHaveURL(/\/ppe\/stock-in\?company_id=bbb$/);
  await expect(menu(page).getByRole('link', { name: 'สต็อก' })).toHaveAttribute('href', '/ppe?company_id=bbb');

  // All companies together have no single number, so nothing is asked for.
  const before = state.requests.length;
  await page.getByRole('combobox', { name: 'เลือกบริษัท', exact: true }).selectOption('all');
  await expect(menu(page).getByRole('link', { name: 'สั่งซื้อ', exact: true })).toBeVisible();
  expect(state.requests.slice(before).filter(url => url.pathname === '/api/ppe/menu-counts')).toEqual([]);
});

test('saving on the stock page refreshes the number to order', async ({ page }) => {
  const state = await mockPPE(page, items);
  await page.goto('/ppe?company_id=aab');
  await page.getByTestId('stock-row').getByRole('checkbox').check();
  await expect(menu(page).getByRole('link', { name: 'สั่งซื้อ 3 รายการ' })).toBeVisible();
  state.counts = { order: 0, requests: 2 };
  await page.getByRole('button', { name: 'ตั้งเป็นไม่สั่งเพิ่ม' }).click();
  await expect(menu(page).getByRole('link', { name: 'สั่งซื้อ', exact: true })).toBeVisible();
});

test('the menu folds to icons that keep their names, and the account opens to sign out', async ({ page }) => {
  await mockPPE(page, items);
  await page.goto('/ppe?company_id=aab');
  await expect(aside(page).getByRole('link', { name: 'PPE กลับไปหน้าเลือกเครื่องมือ' })).toHaveAttribute('href', '/');
  await page.getByRole('button', { name: 'ย่อเมนู' }).click();
  await expect.poll(async () => (await aside(page).boundingBox()).width).toBe(64);
  await expect(menu(page).getByRole('link')).toHaveCount(8);
  await expect(menu(page).getByRole('link', { name: 'คำขอเบิก 2 รายการ' })).toBeVisible();
  await expect(aside(page).getByRole('button', { name: 'ออกจากระบบ' })).toHaveCount(0);
  // The development badge of Next.js covers this corner, so the button is pressed with the keyboard.
  await aside(page).getByRole('button', { name: 'บัญชี Test Admin' }).press('Enter');
  await expect.poll(async () => (await aside(page).boundingBox()).width).toBe(224);
  await expect(aside(page).getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible();
});

test('a low window can scroll the menu to its last entry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await mockPPE(page, items);
  await page.goto('/ppe?company_id=aab');
  const last = menu(page).getByRole('link', { name: 'พนักงานและบัญชี' });
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page).toHaveURL(/\/ppe\/employees\?company_id=aab$/);
});

test('pages without their own entry are one press away on tabs that keep the company', async ({ page }) => {
  await mockPPE(page, items);
  await page.goto('/ppe/employees?company_id=aab');
  const people = page.getByRole('navigation', { name: 'พนักงานและบัญชี' });
  await expect(people.locator('[aria-current=page]')).toHaveText('พนักงาน');
  await people.getByRole('link', { name: 'บัญชีผู้ขอเบิก' }).click();
  await expect(page).toHaveURL(/\/ppe\/requesters\?company_id=aab$/);
  await expect(page.getByRole('heading', { name: 'ผู้ใช้งาน PPE' })).toBeVisible();
  await expect(menu(page).locator('[aria-current=page]')).toHaveText('พนักงานและบัญชี');
  await page.goto('/ppe/reports/product?company_id=aab');
  await expect(page.getByRole('navigation', { name: 'รายงาน' }).locator('[aria-current=page]')).toHaveText('รายสินค้า');
  await expect(page.getByRole('navigation', { name: 'รายงาน' }).getByRole('link', { name: 'ภาพรวม' })).toHaveAttribute('href', '/ppe/reports?company_id=aab');
  await expect(menu(page).locator('[aria-current=page]')).toHaveText('รายงาน');
});

test('phones get four tabs and a sheet with the rest', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPPE(page, items);
  await page.goto('/ppe?company_id=aab');
  await expect(aside(page)).toHaveCount(0);
  await expect(menu(page).getByRole('link')).toHaveText(['สต็อก', 'เบิกออก', 'รับเข้า', 'คำขอ2']);
  await menu(page).getByRole('button', { name: 'เพิ่มเติม' }).click();
  const sheet = page.getByRole('dialog', { name: 'เพิ่มเติม' });
  await expect(sheet.getByRole('link')).toHaveCount(5);
  await page.screenshot({ path: 'test-results/ppe-menu-phone.png' });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await menu(page).getByRole('button', { name: 'เพิ่มเติม' }).click();
  await sheet.getByRole('link', { name: 'ประวัติ' }).click();
  await expect(page).toHaveURL(/\/ppe\/history\?company_id=aab$/);
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText('PPE AAB'), 'Pages that do not name the company get a line that does').toBeVisible();
  await menu(page).getByRole('button', { name: 'เพิ่มเติม' }).click();
  await sheet.getByRole('combobox', { name: 'เลือกบริษัท', exact: true }).selectOption('bbb');
  await expect(page).toHaveURL(/\/ppe\/history\?company_id=bbb$/);
  await expect(sheet).toHaveCount(0);

  // The sheet makes the page behind it inert, so it must close when the window becomes wide.
  await menu(page).getByRole('button', { name: 'เพิ่มเติม' }).click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await menu(page).getByRole('link', { name: 'สต็อก' }).click();
  await expect(page).toHaveURL(/\/ppe\?company_id=bbb$/);
});

test('the two forms on the phone tabs fit the screen with long product names in the latest list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPPE(page, [{ id: 'long', name: 'ถุงมือนีโอพรีนกันสารเคมี หนา 0.75mm (30 mil) สำหรับงานล้างถังและเปลี่ยนถ่ายน้ำยา (Size L)', stock: 5, moves: [['2026-12-01', 3], ['2026-12-02', 8, 'stock_in']] }]);
  for (const path of ['stock-out', 'stock-in']) {
    await page.goto(`/ppe/${path}?company_id=aab`);
    await expect(page.getByText(/^ถุงมือนีโอพรีน/).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
  }
});

test('a manager of one company sees its name instead of a choice', async ({ page }) => {
  await mockPPE(page, items, { user: { id: 'm', username: 'manager-aab', role: 'manager', companyId: 'aab', companyName: 'AAB', displayName: 'ผู้ดูแล คลัง' } });
  await page.goto('/ppe');
  await expect(page.getByRole('heading', { name: 'สต็อก PPE AAB', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'เลือกบริษัท' })).toHaveCount(0);
  await expect(aside(page).getByText('AAB', { exact: true })).toBeVisible();
  await expect(menu(page).getByRole('link')).toHaveCount(8);
});

test('an account that may only request PPE gets that one page', async ({ page }) => {
  const state = await mockPPE(page, items, { user: { id: 'r', username: 'ppe.aab.somchai', role: 'user', ppeRole: 'requester', allowedModules: ['ppe'], companyId: 'aab', companyName: 'AAB', displayName: 'ผู้ขอ เบิก' } });
  await page.goto('/ppe');
  await expect(page).toHaveURL(/\/ppe\/requests$/);
  await expect(menu(page).getByRole('link')).toHaveText(['ขอเบิก / ยืนยันรับ PPE']);
  await expect(aside(page).getByRole('link', { name: /กลับไปหน้าเลือกเครื่องมือ/ })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible();
  expect(state.requests.filter(url => ['/api/ppe/menu-counts', '/api/ppe/products'].includes(url.pathname))).toEqual([]);
});
