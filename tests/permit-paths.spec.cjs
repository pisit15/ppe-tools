// The paths beside the main one: drafts, returns, clashes, several signers, bad networks and limited accounts.
const { test, expect } = require('@playwright/test');
const { HOME, PASSWORD, approve, closeAll, fillRequest, heading, next, openAs, openStep, readyCompany, send, sign, sql } = require('./permit-ui.cjs');
test.use({ actionTimeout: 30000 });
const staff = name => [name, PASSWORD];
const start = page => page.getByRole('button', { name: 'ขอใบอนุญาต' }).first().click();
const discard = async page => { await page.getByRole('button', { name: 'ทิ้งร่าง' }).last().click(); await page.getByRole('button', { name: 'แตะอีกครั้งเพื่อทิ้งร่าง' }).last().click(); await expect(page.getByText('ทิ้งร่างแล้ว')).toBeVisible(); };

for (const view of ['computer', 'phone']) test.describe(`on a ${view}`, () => {
  let accounts, errors;
  test.beforeEach(async ({ request }) => { errors = []; accounts = await readyCompany(request); });
  test.afterEach(async () => { await closeAll(); expect(errors).toEqual([]); });

  test('a draft survives a reload, moves to another device, says what is missing and can be thrown away', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false), work = kong.getByLabel('จะทำอะไรบ้าง');
    await start(kong); await kong.getByLabel('ชื่องาน').fill('งานที่กรอกค้าง'); await kong.reload(); await expect(kong.getByLabel('ชื่องาน')).toHaveValue('งานที่กรอกค้าง');
    await work.fill('กรอกจากเครื่องแรก'); await kong.getByRole('button', { name: 'เก็บร่าง แล้วออก' }).click(); await expect(kong.getByText('เก็บเป็นร่างไว้แล้ว')).toBeVisible();
    const other = await openAs(browser, 'phone', errors, accounts.employee, false);
    await other.getByRole('button', { name: 'กรอกต่อ' }).click(); await expect(other.getByLabel('จะทำอะไรบ้าง')).toHaveValue('กรอกจากเครื่องแรก');
    await other.getByLabel('จะทำอะไรบ้าง').fill('แก้จากเครื่องที่สอง'); await other.getByRole('button', { name: 'เก็บร่าง แล้วออก' }).click(); await expect(other.getByText('เก็บเป็นร่างไว้แล้ว')).toBeVisible(); await other.context().close();
    await kong.reload(); await kong.getByRole('button', { name: 'กรอกต่อ' }).click(); await expect(work, 'the newer copy wins').toHaveValue('แก้จากเครื่องที่สอง');
    await next(kong); await expect(kong.getByLabel('เบอร์ติดต่อหัวหน้างาน')).toBeVisible(); await kong.goBack(); await expect(kong.getByLabel('ชื่องาน')).toBeVisible();
    await kong.getByRole('button', { name: 'ตรวจทานและส่ง' }).click(); await expect(kong.getByText(/ยังส่งไม่ได้ ขาดอีก/)).toBeVisible();
    await kong.getByRole('button', { name: 'เครื่องมือที่ใช้' }).click(); await expect(kong.getByLabel('เครื่องมือและอุปกรณ์ที่ใช้')).toBeFocused();
    await discard(kong); await kong.reload(); await expect(kong.getByText('ไม่มีอะไรรอคุณตอนนี้')).toBeVisible();
  });

  test('work the system has no form for is stopped, and a night job is offered the next day', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false);
    await start(kong); await kong.getByLabel('ชื่องาน').fill('งานในบ่อ'); await kong.getByText('ที่อับอากาศ', { exact: true }).click(); await expect(kong.getByText('ที่อับอากาศ ต้องใช้แบบ AHS-006')).toBeVisible();
    await kong.getByRole('button', { name: 'ตรวจทานและส่ง' }).click(); await expect(kong.getByRole('button', { name: 'ที่อับอากาศ ยังส่งในระบบไม่ได้' })).toBeVisible(); await kong.goBack(); await kong.getByText('ที่อับอากาศ', { exact: true }).click();
    await kong.getByLabel('เวลาเริ่ม').fill('2000'); await kong.getByLabel('เวลาเลิก').fill('0400'); await kong.getByRole('button', { name: /ให้เลิก 04:00 ของวันถัดไป/ }).click(); await expect(kong.getByLabel('เลิกวันที่')).toBeVisible();
    await discard(kong);
  });

  test('a company with many areas finds them by typing, and the list of what is missing leads there', async ({ browser }) => {
    await sql("insert into wp_locations(company_id,name,area_owner,safety) select 'amt','โกดังย่อย '||n,'company_users:104','company_users:102' from generate_series(1,9) n");
    const kong = await openAs(browser, view, errors, accounts.employee, false); await start(kong); await kong.getByLabel('ชื่องาน').fill('ย้ายชั้นวาง');
    await kong.getByRole('button', { name: 'ตรวจทานและส่ง' }).click(); await kong.getByRole('button', { name: 'พื้นที่', exact: true }).click(); const area = kong.locator('#f-area'); await expect(area).toBeFocused();
    await area.click(); await kong.getByRole('combobox', { name: 'พิมพ์เพื่อค้นหา' }).fill('โกดัง 7'); await expect(kong.getByRole('option')).toHaveCount(1); await kong.keyboard.press('Enter');
    await expect(area).toContainText('โกดังย่อย 7'); await expect(kong.getByText(/ส่งถึง ธนา/)).toBeVisible();
    await area.click(); await kong.getByRole('option', { name: 'พื้นที่อื่น พิมพ์เอง' }).click(); await kong.getByLabel('ชื่อพื้นที่', { exact: true }).fill('ลานจอดรถ'); await expect(kong.getByLabel('เจ้าของพื้นที่ที่จะอนุมัติ')).toBeVisible();
  });

  test('a returned request says why, keeps its number, and warns about other work in the same area', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false), owner = await openAs(browser, view, errors, staff('permit-owner2'));
    await fillRequest(kong, 'ล้างชิลเลอร์ CH-2', 'อาคาร UT'); const id = await send(kong); await heading(kong, 'รอ ธนา อนุมัติ');
    await owner.reload(); await owner.getByRole('button', { name: 'ตรวจแล้วอนุมัติ' }).click(); await heading(owner, 'รอคุณอนุมัติ'); await owner.getByRole('button', { name: 'ส่งกลับแก้ไข' }).click();
    const back = owner.getByRole('button', { name: 'ส่งกลับ', exact: true }); await expect(back, 'a reason is required').toBeDisabled();
    await owner.getByText('มาตรการไม่พอ').click(); await owner.getByLabel('สิ่งที่ต้องแก้').fill('เพิ่ม LOTO'); await back.click(); await heading(owner, 'รอ ก้อง แก้');
    await kong.goto(HOME); await expect(kong.getByText('มาตรการไม่พอ · เพิ่ม LOTO')).toBeVisible(); await kong.getByRole('button', { name: 'แก้ไข', exact: true }).click(); await heading(kong, 'รอคุณแก้แล้วส่งใหม่'); await kong.getByRole('button', { name: 'แก้แล้วส่งใหม่' }).click();
    await expect(kong.getByText('ส่งกลับมาให้แก้')).toBeVisible(); await kong.getByRole('button', { name: 'อันตราย', exact: true }).click(); await kong.locator('.wp-hz', { hasText: 'กระแสไฟฟ้า' }).click(); await kong.getByLabel('ใช้อุปกรณ์ Lock Out / Tag Out').check(); await kong.getByRole('button', { name: 'ตรวจทานและส่ง' }).click();
    expect(await send(kong), 'the same permit, not a new one').toBe(id); await expect(kong.getByText(/WP-\d{4}-001/).first()).toBeVisible();
    await fillRequest(kong, 'เชื่อมท่อ', 'อาคาร UT'); await expect(kong.getByText('มีงานอื่นในพื้นที่เดียวกันช่วงนี้ 1 งาน')).toBeVisible();
    await kong.getByRole('button', { name: 'งาน', exact: true }).click(); await expect(kong.getByText(/ล้างชิลเลอร์ CH-2 00:01/)).toBeVisible();
  });

  test('project work needs three signatures in order, an owner cannot approve their own request, and two people cannot act twice', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false), malee = await openAs(browser, view, errors, staff('permit-owner')), nida = await openAs(browser, view, errors, staff('permit-safety')), chai = await openAs(browser, view, errors, staff('permit-pm')), thana = await openAs(browser, view, errors, staff('permit-owner2'));
    await fillRequest(kong, 'ติดตั้งชั้นวาง', 'FB01 ชั้น 1', { project: true, tomorrow: true }); await expect(kong.getByText(/แล้วต่อด้วย ชัย/).first()).toBeVisible(); const project = await send(kong);
    await approve(malee, project, 'รอ นิดา อนุมัติ'); await approve(nida, project, 'รอ ชัย อนุมัติ'); await approve(chai, project, 'อนุมัติครบแล้ว');
    await malee.reload(); await heading(malee, 'อนุมัติครบแล้ว'); await expect(malee.getByRole('button', { name: 'เปิดงาน', exact: true }), 'not before the start time').toHaveCount(0);
    await fillRequest(malee, 'เปลี่ยนหลอดไฟ', 'FB01 ชั้น 2', { tomorrow: true }); await malee.getByRole('button', { name: 'งาน', exact: true }).click(); await expect(malee.getByText(/ส่งถึง ธนา/)).toBeVisible(); await malee.getByRole('button', { name: 'ตรวจทานและส่ง' }).click(); const own = await send(malee); await heading(malee, 'รอ ธนา อนุมัติ');
    await thana.goto(`${HOME}&id=${own}`); await heading(thana, 'รอคุณอนุมัติ'); const second = await thana.context().newPage(); await second.goto(`${HOME}&id=${own}`); await heading(second, 'รอคุณอนุมัติ');
    await approve(second, own, 'รอ นิดา อนุมัติ'); await openStep(thana); await sign(thana); await thana.getByRole('button', { name: 'ลงนามอนุมัติ' }).last().click();
    await expect(thana.getByText('มีผู้ดำเนินการกับเอกสารนี้แล้ว')).toBeVisible(); await heading(thana, 'รอ นิดา อนุมัติ');
  });

  test('work in progress can be stopped at once, chased with a ready message, and continued after its time is up', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false), thana = await openAs(browser, view, errors, staff('permit-owner2')), nida = await openAs(browser, view, errors, staff('permit-safety'));
    await fillRequest(kong, 'ล้างชิลเลอร์ CH-2', 'อาคาร UT'); const id = await send(kong); await approve(thana, id, 'รอ นิดา อนุมัติ'); await approve(nida, id, 'รอ ธนา เปิดงาน');
    await nida.getByRole('button', { name: 'ข้อความตามงาน' }).click(); await expect(nida.locator('.wp-md pre')).toHaveText(/WP-\d{4}-001 ล้างชิลเลอร์ CH-2\s+อาคาร UT 00:01–23:59\s+รอคุณธนา เปิดงาน มาแล้ว .+\s+เปิดใบ: http.+id=/); await nida.keyboard.press('Escape');
    await thana.reload(); await heading(thana, 'รอคุณเปิดงาน'); await openStep(thana); for (const t of ['คนครบตามรายชื่อ 2 คน', 'มาตรการที่ระบุไว้พร้อมที่หน้างาน', 'PPE ครบทุกคน']) await thana.getByLabel(t).check(); await sign(thana); await thana.getByRole('button', { name: 'เปิดงาน', exact: true }).last().click(); await heading(thana, 'กำลังทำงาน');
    await nida.reload(); await nida.getByRole('button', { name: 'พักงาน' }).click(); await nida.getByText('ฝนหรือลมแรง').click(); await nida.getByRole('button', { name: 'พักงานทันที' }).click(); await heading(nida, 'พักงานอยู่ ห้ามทำต่อ');
    const at = m => `to_jsonb(to_char((now()-interval '${m} minutes') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.000"Z"'))`;
    await sql(`alter table wp_permits disable trigger wp_permit_guard; update wp_permits set status='active', data=jsonb_set(jsonb_set(data,'{startsAt}',${at(180)}),'{endsAt}',${at(40)}) where id='${id}'; alter table wp_permits enable trigger wp_permit_guard;`);
    await nida.goto(HOME); await expect(nida.getByText(/เลยเวลา 4\d นาที ก้อง ยังไม่ปิดงาน/)).toBeVisible();
    await kong.goto(`${HOME}&id=${id}`); await heading(kong, /^เลยเวลามา 4\d นาที$/); await kong.getByRole('button', { name: 'ขอทำต่อ' }).click(); await expect(kong.getByText(/ต่อจาก WP-\d{4}-001/).first()).toBeVisible(); await expect(kong.getByLabel('ชื่องาน')).toHaveValue('ล้างชิลเลอร์ CH-2');
    await kong.getByRole('button', { name: 'อันตราย', exact: true }).click(); await expect(kong.getByRole('button', { name: /ที่เหลืออีก \d+ ข้อ ไม่มี/ }), 'a new shift confirms its own hazards').toBeVisible(); await discard(kong);
    // A request that exists on this device only is stored before a copy takes its place.
    await start(kong); await kong.getByLabel('ชื่องาน').fill('งานที่ยังไม่ขึ้นระบบ'); await kong.goto(`${HOME}&id=${id}`); await kong.getByRole('button', { name: 'ขอทำต่อ' }).click(); await expect(kong.getByLabel('ชื่องาน')).toHaveValue('ล้างชิลเลอร์ CH-2');
    await kong.getByRole('button', { name: 'เก็บร่าง แล้วออก' }).click(); await expect(kong.getByText('เก็บเป็นร่างไว้แล้ว')).toBeVisible(); await expect(kong.locator('.wp-ti', { hasText: 'งานที่ยังไม่ขึ้นระบบ' })).toBeVisible(); await expect(kong.locator('.wp-ti', { hasText: 'ร่าง' })).toHaveCount(2);
    // Filled in from an earlier permit inside the form: still one request.
    await start(kong); await kong.getByLabel('จะทำอะไรบ้าง').fill('เริ่มกรอก'); await next(kong); await expect(kong.getByLabel('เบอร์ติดต่อหัวหน้างาน')).toBeVisible(); await kong.goBack(); await kong.locator('.wp-src .wp-sr', { hasText: 'ล้างชิลเลอร์ CH-2' }).getByRole('button', { name: 'ใช้' }).click(); await expect(kong.getByLabel('ชื่องาน')).toHaveValue('ล้างชิลเลอร์ CH-2');
    await kong.getByRole('button', { name: 'เก็บร่าง แล้วออก' }).click(); await expect(kong.locator('.wp-ti', { hasText: 'ร่าง' })).toHaveCount(3);
  });

  test('a contractor sees its own company only; staff can search, filter, sort and cancel', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false); await fillRequest(kong, 'ติดตั้งชั้นวาง', 'FB01 ชั้น 1', { tomorrow: true }); const id = await send(kong); await fillRequest(kong, 'ล้างชิลเลอร์ CH-2', 'อาคาร UT'); await send(kong);
    const roof = await openAs(browser, view, errors, accounts.contractor, false); await expect(roof.getByText('ยังไม่มีใบของคุณในวันนี้')).toBeVisible(); await start(roof); await expect(roof.locator('.wp-src')).toBeVisible(); await expect(roof.getByText('บริษัท ชิลเลอร์')).toHaveCount(0);
    await roof.getByLabel('พื้นที่', { exact: true }).selectOption({ label: 'FB01 ชั้น 1' }); await roof.getByRole('button', { name: /^พรุ่งนี้/ }).click(); await roof.getByLabel('เวลาเริ่ม').fill('0800'); await roof.getByLabel('เวลาเลิก').fill('1700'); await expect(roof.getByText('งานของบริษัทอื่น 00:01–23:59')).toBeVisible(); await expect(roof.getByText('ติดตั้งชั้นวาง')).toHaveCount(0);
    await next(roof); await expect(roof.getByLabel('บริษัทหรือแผนกที่ทำงาน')).toBeDisabled(); await roof.goto(`${HOME}&id=${id}`); await expect(roof.getByText('ไม่มีสิทธิ์เข้าถึงใบอนุญาตนี้')).toBeVisible();
    await kong.goto(`${HOME}&id=${id}`); await kong.getByRole('button', { name: 'ยกเลิกใบนี้' }).click(); await kong.getByText('เลื่อนงาน').click(); await kong.getByRole('button', { name: 'ยกเลิกใบนี้' }).first().click(); await heading(kong, 'ยกเลิกแล้ว');
    const nida = await openAs(browser, view, errors, staff('permit-safety')), one = nida.getByText('1 ใบ', { exact: true }); await nida.goto(`${HOME}&view=all`); await expect(nida.getByText('2 ใบ', { exact: true })).toBeVisible();
    await nida.getByLabel('ค้นหาใบอนุญาต').fill('ชิลเลอร์'); await expect(one).toBeVisible(); await expect(nida.getByText('ติดตั้งชั้นวาง')).toHaveCount(0); await nida.getByLabel('ค้นหาใบอนุญาต').fill(''); await nida.getByLabel('สถานะ').selectOption('cancel'); await expect(one).toBeVisible();
    if (view === 'computer') { await nida.getByLabel('สถานะ').selectOption(''); await nida.getByRole('button', { name: 'งาน', exact: true }).click(); await expect(nida.locator('th[aria-sort=ascending]')).toBeVisible(); }
    await nida.getByRole('button', { name: 'ติดตั้งชั้นวาง' }).click(); await heading(nida, 'ติดตั้งชั้นวาง'); await nida.goBack(); await heading(nida, 'ทุกใบ');
  });

  test('another company uses its own form, and its people land there with their own rights', async ({ browser }) => {
    await sql(`insert into company_users(id,username,password,company_id,company_name) select n,name,password,'aab','AAB' from company_users, (values (201,'aab-owner'),(202,'aab-safety')) v(n,name) where username='audit-aab';
      insert into wp_members(company_id,actor_key,display_name,role) select 'aab','company_users:'||id,'ผู้ดูแล AAB','permit_admin' from company_users where username='audit-aab';`);
    // The address says AMT; the account belongs to AAB.
    const boss = await openAs(browser, view, errors, staff('audit-aab')); await boss.getByRole('button', { name: 'ไปหน้าตั้งค่า' }).click(); await heading(boss, 'เตรียมระบบให้ AAB เริ่มใช้');
    await boss.getByLabel('aab-owner เป็นเจ้าของพื้นที่').check(); await expect(boss.getByText('aab-owner เป็น เจ้าของพื้นที่ แล้ว')).toBeVisible(); await boss.getByLabel('aab-safety เป็นจป.').check(); await boss.getByRole('button', { name: 'ต่อไป พื้นที่และคนรับผิดชอบ' }).click();
    await boss.getByLabel('ชื่อพื้นที่ใหม่').fill('โรงแบตเตอรี่'); await boss.getByRole('button', { name: 'เพิ่ม', exact: true }).click(); await boss.getByLabel('เจ้าของพื้นที่ โรงแบตเตอรี่').selectOption({ label: 'aab-owner' }); await boss.getByRole('button', { name: 'ต่อไป แบบฟอร์ม' }).click();
    await boss.getByLabel('เริ่มจากต้นแบบ').selectOption('AHS-005'); await expect(boss.getByLabel('รหัสเอกสาร'), 'the AMT document code is not reused').toHaveValue(''); await boss.getByLabel('รหัสเอกสาร').fill('AAB-HW-01'); await boss.getByRole('button', { name: 'บันทึกเป็นเวอร์ชันใหม่' }).click();
    await boss.getByRole('button', { name: 'ตรวจทานแล้วเปิดใช้' }).click(); await boss.getByRole('button', { name: 'ยืนยันว่าตรวจแล้ว เปิดใช้' }).click(); await boss.getByRole('button', { name: 'ต่อไป บัญชีผู้ขอ' }).click();
    await boss.getByLabel('ชื่อ', { exact: true }).fill('เอก'); await boss.getByLabel('แผนก', { exact: true }).fill('ซ่อมบำรุง'); await boss.getByRole('button', { name: 'สร้างบัญชี' }).click(); const text = await boss.locator('.wp-md pre').innerText(); expect(text).toContain('company_id=aab');

    const worker = await openAs(browser, view, errors, [text.match(/ชื่อผู้ใช้: (.+)/)[1], text.match(/รหัสผ่าน: (.+)/)[1]], false); await start(worker);
    await worker.getByLabel('ชื่องาน').fill('เชื่อมรางสายไฟ'); await worker.getByText('AAB-HW-01').click(); await expect(worker.getByText('AHS-003')).toHaveCount(0); await worker.getByLabel('พื้นที่', { exact: true }).selectOption({ label: 'โรงแบตเตอรี่' });
    await worker.getByRole('button', { name: /^พรุ่งนี้/ }).click(); await worker.getByLabel('จะทำอะไรบ้าง').fill('เชื่อมจุดยึดราง 4 จุด'); await worker.getByText('ไม่กระทบ', { exact: true }).click(); await next(worker);
    await expect(worker.getByLabel('บริษัทหรือแผนกที่ทำงาน')).toHaveValue('ซ่อมบำรุง'); await worker.getByLabel('เบอร์ติดต่อหัวหน้างาน').fill('081'); await worker.getByLabel('ผู้ปฏิบัติงาน').fill('เอก หัวหน้า\nโท ช่างเชื่อม'); await worker.getByLabel('เครื่องมือและอุปกรณ์ที่ใช้').fill('ตู้เชื่อม'); await next(worker);
    const boxes = worker.locator('.wp-card textarea'); await expect(boxes).toHaveCount(5); for (let i = 0; i < 4; i++) await boxes.nth(i).fill('ตามที่ตกลงกัน'); const items = worker.locator('.wp-qs > li'); for (let i = 0; i < 6; i++) await items.nth(i).getByText('ใช่', { exact: true }).click(); await next(worker);
    const id = await send(worker), home = `/permit?company_id=aab&id=${id}`;
    const owner = await openAs(browser, view, errors, staff('aab-owner')); await owner.goto(home); await heading(owner, 'รอคุณอนุมัติ'); await openStep(owner); await sign(owner); await owner.getByRole('button', { name: 'ลงนามอนุมัติ' }).last().click(); await heading(owner, 'รอ aab-safety อนุมัติ');
    // There is no AMT original to print on, so the page itself is printed.
    await owner.evaluate(() => { window.print = () => { document.title = 'printed'; }; }); await owner.getByRole('button', { name: 'พิมพ์', exact: true }).filter({ visible: true }).click(); await expect(owner).toHaveTitle('printed');
    const paper = owner.locator('.wp-print'); await expect(paper, 'only on paper').toBeHidden(); await owner.emulateMedia({ media: 'print' }); await expect(paper).toBeVisible(); await expect(owner.locator('.wp-pv')).toBeHidden();
    await expect(paper).toContainText(/WP-\d{4}-001/); await expect(paper).toContainText('ยังอนุมัติไม่ครบ ห้ามเริ่มงาน'); await expect(paper).toContainText(/เริ่มงาน\d+ .+ 25\d\d \d\d:\d\d/); await expect(paper.locator('.qr img')).toBeVisible(); await expect(paper.locator('.signs li')).toHaveCount(2);
  });

  test('people with two accounts are told apart in the settings and told when they used the wrong one', async ({ browser }) => {
    await sql(`alter table company_users add column display_name text; update company_users set display_name=case username when 'permit-owner2' then 'กัลยา วงษ์ดี' else username end;
      insert into tools_users(id,username,password,company_id,company_name,display_name) select 'dddddddd-1111-4111-8111-111111111111','kalya',password,'amt','AMT','นางสาวกัลยา วงษ์ดี' from company_users where username='permit-owner2'; update wp_members set display_name='กัลยา วงษ์ดี' where actor_key='company_users:104';`);
    const admin = await openAs(browser, view, errors, staff('audit-admin')); await admin.goto(`${HOME}&view=setup`); await admin.getByRole('button', { name: /^ผู้ลงนาม/ }).click();
    await expect(admin.getByText('permit-owner2 · บัญชี eashe.org')).toBeVisible(); await expect(admin.getByText('kalya · บัญชี EA SHE Tools')).toBeVisible(); await expect(admin.getByText('บางคนมี 2 บัญชี')).toBeVisible();
    await expect(admin.getByLabel('กัลยา วงษ์ดี (บัญชี eashe.org) เป็นเจ้าของพื้นที่')).toBeChecked(); const personal = admin.getByLabel('นางสาวกัลยา วงษ์ดี (บัญชี EA SHE Tools) เป็นเจ้าของพื้นที่'); await expect(personal).not.toBeChecked();
    const kalya = await openAs(browser, view, errors, staff('kalya')); await expect(kalya.getByText('สิทธิ์ลงนามของคุณอยู่ที่บัญชี eashe.org')).toBeVisible(); await kalya.getByRole('button', { name: 'บัญชีของคุณ' }).click(); await expect(kalya.locator('.wp-menu')).toContainText('บัญชี EA SHE Tools');
    await personal.check(); await expect(admin.getByText('นางสาวกัลยา วงษ์ดี เป็น เจ้าของพื้นที่ แล้ว')).toBeVisible(); await admin.getByRole('button', { name: /^พื้นที่และคนรับผิดชอบ/ }).click();
    await admin.getByLabel('เจ้าของพื้นที่ อาคาร UT').selectOption({ label: 'นางสาวกัลยา วงษ์ดี (บัญชี EA SHE Tools)' }); await expect(admin.getByText(/บัญชี EA SHE Tools\) ดูแล อาคาร UT แล้ว/)).toBeVisible();
    await kalya.reload(); await expect(kalya.getByText('ไม่มีอะไรรอคุณตอนนี้')).toBeVisible(); await expect(kalya.getByText('สิทธิ์ลงนามของคุณอยู่ที่')).toHaveCount(0);
  });

  test('late answers never replace newer ones, and leaving removes what this device remembered', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false); await fillRequest(kong, 'ล้างชิลเลอร์ CH-2', 'อาคาร UT'); await send(kong); await fillRequest(kong, 'ติดตั้งชั้นวาง', 'FB01 ชั้น 1'); await send(kong);
    const admin = await openAs(browser, view, errors, staff('audit-admin')), late = [];
    const hold = async route => { await new Promise(go => late.push(go)); await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'คำตอบเก่า' }) }); };
    await admin.goto(`${HOME}&view=all`); await expect(admin.getByText('2 ใบ', { exact: true })).toBeVisible();
    await admin.route(url => url.pathname === '/api/permit/permits' && url.searchParams.get('q') === 'ชั้น', hold);
    await admin.getByLabel('ค้นหาใบอนุญาต').fill('ชั้น'); await expect.poll(() => late.length).toBe(1); await admin.getByLabel('ค้นหาใบอนุญาต').fill('ชิลเลอร์'); await expect(admin.getByText('1 ใบ', { exact: true })).toBeVisible();
    late.forEach(go => go()); await admin.waitForTimeout(300); await expect(admin.getByText('คำตอบเก่า')).toHaveCount(0); await expect(admin.getByRole('button', { name: 'ล้างชิลเลอร์ CH-2' })).toBeVisible();
    await admin.route(url => url.pathname === '/api/permit/board' && url.searchParams.get('company_id') === 'amt', hold); await admin.goto(HOME); await expect.poll(() => late.length).toBeGreaterThan(1);
    await admin.getByLabel('บริษัท', { exact: true }).selectOption('aab'); await expect(admin.getByLabel('บริษัท', { exact: true })).toHaveValue('aab'); await expect(admin.getByText('ระบบของบริษัทนี้ยังเตรียมไม่ครบ')).toBeVisible();
    late.forEach(go => go()); await admin.waitForTimeout(300); await expect(admin.getByText('คำตอบเก่า')).toHaveCount(0); await expect(admin.getByLabel('บริษัท', { exact: true })).toHaveValue('aab');
    errors = errors.filter(e => !e.includes('status of 500'));

    await kong.goto(HOME); await start(kong); await kong.getByLabel('ชื่องาน').fill('งานที่กรอกค้าง'); await kong.goBack(); const kept = () => kong.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('wp-')).length); expect(await kept(), 'the draft and the signature').toBe(2);
    await kong.getByRole('button', { name: 'บัญชีของคุณ' }).click(); await kong.getByRole('button', { name: 'ออกจากระบบ' }).click(); await expect(kong.getByLabel('ชื่อผู้ใช้')).toBeVisible(); expect(await kept()).toBe(0);
    await kong.getByLabel('ชื่อผู้ใช้').fill(accounts.employee[0]); await kong.getByLabel('รหัสผ่าน').fill(accounts.employee[1]); await kong.getByRole('button', { name: 'เข้าสู่ระบบ' }).click(); await kong.getByRole('button', { name: 'กรอกต่อ' }).click(); await expect(kong.getByLabel('ชื่องาน')).toHaveValue('งานที่กรอกค้าง');
  });

  if (view === 'phone') test('small phones: nothing sticks out, text does not make the page zoom, and buttons are big enough for a thumb', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false); await fillRequest(kong, 'ล้างชิลเลอร์ CH-2 รอบไตรมาสที่ 4 พร้อมเปลี่ยนไส้กรองและตรวจรอยรั่ว', 'อาคาร UT');
    const measure = () => { const seen = [...document.querySelectorAll('.wp-app input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=date]),.wp-app select,.wp-app textarea')].filter(e => e.offsetParent); return { over: document.documentElement.scrollWidth - innerWidth, small: seen.filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.className), low: [...document.querySelectorAll('.wp-foot .wp-btn,.wp-k-box .wp-btn')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 44).map(e => e.textContent) }; };
    for (const step of ['งาน', 'คนและเครื่องมือ', 'อันตราย', 'ตรวจทานและส่ง']) { await kong.setViewportSize({ width: 390, height: 844 }); await kong.getByRole('button', { name: step, exact: true }).click(); for (const width of [320, 360, 390]) { await kong.setViewportSize({ width, height: 700 }); expect(await kong.evaluate(measure), `${step} at ${width}px`).toEqual({ over: 0, small: [], low: [] }); } }
    await kong.goto(HOME); for (const width of [320, 360, 390]) { await kong.setViewportSize({ width, height: 700 }); expect((await kong.evaluate(measure)).over, `first screen at ${width}px`).toBe(0); }
  });

  test('nothing typed is lost without a connection', async ({ browser }) => {
    const kong = await openAs(browser, view, errors, accounts.employee, false); await start(kong); await kong.getByLabel('ชื่องาน').fill('งานในจุดอับสัญญาณ');
    await kong.context().setOffline(true); await next(kong); await kong.getByLabel('เบอร์ติดต่อหัวหน้างาน').fill('089'); if (view === 'computer') await expect(kong.getByText('ยังขึ้นระบบไม่ได้ เก็บไว้ในเครื่องนี้แล้ว')).toBeVisible();
    await kong.context().setOffline(false); await kong.getByRole('button', { name: 'เก็บร่าง แล้วออก' }).click(); await expect(kong.getByText('เก็บเป็นร่างไว้แล้ว')).toBeVisible();
  });
});
