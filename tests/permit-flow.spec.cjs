// One risky job from an empty company to a closed permit, on a computer and on a phone.
const { test, expect } = require('@playwright/test');
const { PASSWORD, closeAll, emptyCompany, heading, next, openAs, openStep, sign } = require('./permit-ui.cjs');
test.use({ actionTimeout: 30000 });
test.afterEach(closeAll);

for (const view of ['computer', 'phone']) test(`set up a company, then request, approve, open, stop, resume and close on a ${view}`, async ({ browser }) => {
  const errors = []; let account;
  await emptyCompany();
  await test.step('the administrator prepares the company in four steps', async () => {
    const admin = await openAs(browser, view, errors, ['audit-admin', PASSWORD]);
    await admin.getByRole('button', { name: 'ไปหน้าตั้งค่า' }).click();
    await admin.getByLabel('permit-owner เป็นเจ้าของพื้นที่').check(); await expect(admin.getByText('permit-owner เป็น เจ้าของพื้นที่ แล้ว')).toBeVisible();
    await admin.getByLabel('permit-safety เป็นจป.').check(); await expect(admin.getByText('permit-safety เป็น จป. แล้ว')).toBeVisible();
    await expect(admin.getByLabel('permit-owner เป็นเจ้าของพื้นที่'), 'the list stays open for the next signer').toBeVisible(); await admin.getByRole('button', { name: 'ต่อไป พื้นที่และคนรับผิดชอบ' }).click();
    await admin.getByLabel('เจ้าของพื้นที่ที่ยังว่างทั้งหมด').selectOption({ label: 'permit-owner' }); await expect(admin.getByText('ใส่เจ้าของพื้นที่ให้ 16 แห่งแล้ว')).toBeVisible(); await admin.getByRole('button', { name: 'ต่อไป แบบฟอร์ม' }).click();
    await admin.getByRole('button', { name: 'นำเข้า 9 แบบ' }).click();
    for (const code of ['AHS-003', 'AHS-004', 'AHS-005']) {
      const row = admin.locator('tr', { has: admin.getByRole('rowheader', { name: new RegExp(code) }) }).first();
      await row.getByRole('button', { name: 'ตรวจทานแล้วเปิดใช้' }).click(); await expect(row.getByRole('button', { name: `เปิดใช้ ${code}` })).toBeDisabled();
      await row.getByRole('checkbox').check(); await row.getByRole('button', { name: `เปิดใช้ ${code}` }).click(); await expect(admin.getByText(`เปิดใช้ ${code} แล้ว`)).toBeVisible();
    }
    await admin.getByRole('button', { name: 'ต่อไป บัญชีผู้ขอ' }).click();
    await admin.getByLabel('ชื่อ', { exact: true }).fill('ก้อง'); await admin.getByLabel('แผนก', { exact: true }).fill('Facility Maintenance'); await admin.getByRole('button', { name: 'สร้างบัญชี' }).click();
    const text = await admin.locator('.wp-md pre').innerText();
    account = [text.match(/ชื่อผู้ใช้: (.+)/)[1], text.match(/รหัสผ่าน: (.+)/)[1]];
    await admin.keyboard.press('Escape'); await heading(admin, 'ตั้งค่า'); await expect(admin.getByRole('button', { name: 'ข้อความสำหรับส่งให้' }), 'the password can still be copied').toBeVisible();
  });
  const kong = await openAs(browser, view, errors, account, false);
  await test.step('the account opens nothing else in EA SHE Tools', async () => {
    for (const url of ['/api/auth/session', '/api/ppe/products?company_id=amt', '/api/chemical/substances?company_id=amt']) expect((await kong.request.get(url)).status(), url).toBe(401);
  });
  await test.step('the requester fills in the job, helped by the approved visit', async () => {
    await kong.getByRole('button', { name: 'ขอใบอนุญาต' }).click(); await kong.getByLabel('ชื่องาน').fill('ซ่อมรอยรั่วหลังคา');
    await kong.getByText('งานบนที่สูง').click(); await kong.getByText('งานประกายไฟ').click();
    await kong.locator('.wp-src .wp-sr').first().getByRole('button', { name: 'ใช้' }).click(); await expect(kong.getByLabel('พื้นที่', { exact: true })).toHaveValue(/.+/);
    await kong.getByLabel('จะทำอะไรบ้าง').fill('เปลี่ยนแผ่นหลังคาที่ผุ 2 แผ่น'); await kong.getByText('ไม่กระทบ', { exact: true }).click(); await next(kong);
    await expect(kong.getByLabel('ผู้ปฏิบัติงาน')).toHaveValue('สมาน หัวหน้างาน\nวิชัย ช่างหลังคา\nชาติ ผู้ช่วย'); await expect(kong.getByLabel('บริษัทหรือแผนกที่ทำงาน')).toHaveValue('บริษัท หลังคาดี จำกัด');
    await kong.getByLabel('เบอร์ติดต่อหัวหน้างาน').fill('081-000-0000'); await kong.getByLabel('เครื่องมือและอุปกรณ์ที่ใช้').fill('สว่าน ไขควง');
    await kong.locator('input[type=file]').setInputFiles({ name: 'JSA.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }); await expect(kong.getByRole('button', { name: 'เอา JSA.pdf ออก' })).toBeVisible(); await next(kong);
    for (const h of ['ลื่น สะดุด หกล้ม ช่องเปิดที่พื้น', 'วัตถุร่วงหล่น']) await kong.locator('.wp-hz', { hasText: h }).click();
    await kong.getByRole('button', { name: 'ที่เหลืออีก 12 ข้อ ไม่มี' }).click(); for (const c of ['กั้น หรือปิดช่องเปิดที่พื้น', 'กั้นพื้นที่อันตรายด้านล่าง']) await kong.getByLabel(c).check(); await next(kong);
    const chip = t => kong.locator('.wp-chip', { hasText: t }).first().click(), yesToAll = async () => { const items = kong.locator('.wp-qs > li'); for (let i = 0; i < await items.count(); i++) if (!(await items.nth(i).locator('input:checked').count())) await items.nth(i).getByText('ใช่', { exact: true }).click(); };
    await kong.getByLabel('ความสูงและวิธีขึ้นไปทำงาน').fill('สูง 6 เมตร ขึ้นทางบันได'); for (const c of ['บันได', 'หมวกนิรภัย', 'เข็มขัดนิรภัยเต็มตัว']) await chip(c);
    await expect(kong.getByLabel('เหตุผลที่ข้อ 2 ไม่เกี่ยว')).toHaveValue('ไม่ได้ใช้นั่งร้าน'); await yesToAll(); await next(kong);
    await chip('ตัด เจียร โลหะ'); await kong.getByLabel('ผู้เฝ้าระวังไฟ และการตรวจหลังงาน').fill('ชาติ เฝ้าถึง 30 นาทีหลังเลิก'); await kong.getByRole('button', { name: 'ไม่ได้อยู่ใกล้ที่เก็บสารไวไฟ' }).click(); await yesToAll(); await next(kong);
    await expect(kong.getByText('มาตรการที่ผู้ขอไม่ได้เลือก 4 ข้อ')).toBeVisible();
    await openStep(kong); await expect(kong.getByRole('button', { name: 'ลงนามและส่งขออนุมัติ' })).toBeDisabled(); await sign(kong); await kong.getByRole('button', { name: 'ลงนามและส่งขออนุมัติ' }).click(); await heading(kong, 'รอ permit-owner อนุมัติ');
  });
  const owner = await openAs(browser, view, errors, ['permit-owner', PASSWORD]), she = await openAs(browser, view, errors, ['permit-safety', PASSWORD]);
  await test.step('two people approve in order, each signing for themselves', async () => {
    await owner.getByRole('button', { name: 'ตรวจแล้วอนุมัติ' }).click(); await heading(owner, 'รอคุณอนุมัติ'); await openStep(owner); await sign(owner); await owner.getByRole('button', { name: 'ลงนามอนุมัติ' }).last().click(); await heading(owner, 'รอ permit-safety อนุมัติ');
    await she.reload(); await she.getByRole('button', { name: 'ตรวจแล้วอนุมัติ' }).click(); await heading(she, 'รอคุณอนุมัติ'); await openStep(she); await sign(she); await she.getByRole('button', { name: 'ลงนามอนุมัติ' }).last().click(); await heading(she, 'รอ permit-owner เปิดงาน');
  });
  await test.step('the owner opens the work; the drawing is remembered, the confirmation is not', async () => {
    await owner.reload(); await heading(owner, 'รอคุณเปิดงาน'); await openStep(owner); await expect(owner.getByAltText('ลายเซ็นของคุณ')).toBeVisible();
    for (const t of ['คนครบตามรายชื่อ 3 คน', 'มาตรการที่ระบุไว้พร้อมที่หน้างาน', 'PPE ครบทุกคน']) await owner.getByLabel(t).check();
    const open = owner.getByRole('button', { name: 'เปิดงาน', exact: true }).last(); await expect(open).toBeDisabled(); await sign(owner); await open.click(); await heading(owner, 'กำลังทำงาน');
  });
  await test.step('a failed check stops the work at once', async () => {
    await she.reload(); await she.getByRole('button', { name: 'บันทึกการตรวจ' }).click(); const items = she.locator('.wp-fm .wp-qs > li'); await expect(items).toHaveCount(8); // the scaffold item does not apply
    for (let i = 0; i < 8; i++) await items.nth(i).getByText(i === 1 ? 'ไม่ผ่าน' : 'ผ่าน', { exact: true }).click();
    const save = she.getByRole('button', { name: 'บันทึกและพักงาน' }); await expect(save).toBeDisabled(); await she.getByLabel('สิ่งที่พบ').fill('ช่าง 1 คนไม่ได้คล้องสายกันตก'); await save.click(); await heading(she, 'พักงานอยู่ ห้ามทำต่อ');
    await owner.reload(); await heading(owner, 'พักงานอยู่ ห้ามทำต่อ'); await openStep(owner); for (const t of ['แก้เรื่องที่ทำให้พักงานแล้ว', 'ตรวจหน้างานแล้ว ปลอดภัย']) await owner.getByLabel(t).check(); await sign(owner); await owner.getByRole('button', { name: 'ให้กลับมาทำงาน' }).last().click(); await heading(owner, 'กำลังทำงาน');
  });
  await test.step('the requester hands over and both close', async () => {
    await kong.reload(); await kong.getByRole('button', { name: 'ขอปิดงาน' }).click(); for (const t of ['เก็บของและทำความสะอาดแล้ว', 'คนออกจากพื้นที่ครบ 3 คน', 'เฝ้าระวังไฟหลังเสร็จงานครบ 30 นาที ไม่มีไฟลุกติด']) await kong.getByLabel(t).check(); await sign(kong); await kong.getByRole('button', { name: 'ลงนามขอปิดงาน' }).click(); await heading(kong, 'รอ permit-owner เซ็นปิดงาน');
    for (const [page, after] of [[owner, 'รอ permit-safety เซ็นปิดงาน'], [she, 'ปิดงานแล้ว']]) { await page.reload(); await heading(page, 'รอคุณเซ็นปิดงาน'); await openStep(page); await page.getByLabel('ตรวจพื้นที่แล้ว เรียบร้อย').check(); await sign(page); await page.getByRole('button', { name: 'เซ็นปิดงาน' }).last().click(); await heading(page, after); }
  });
  await test.step('the original form opens with the answers and the PDF is private', async () => {
    await she.getByRole('button', { name: 'แบบฟอร์มจริง / พิมพ์' }).filter({ visible: true }).click(); await expect(she.getByAltText('แบบฟอร์มหน้า 1')).toBeVisible();
    const href = await she.getByRole('link', { name: 'พิมพ์ / PDF' }).getAttribute('href'); const pdf = await she.request.get(href); expect(pdf.headers()['content-type']).toBe('application/pdf');
    const stranger = await browser.newContext({ baseURL: 'http://127.0.0.1:4320' }); expect((await stranger.request.get(href)).status()).toBe(401); await stranger.close();
  });
  expect(errors).toEqual([]);
});
