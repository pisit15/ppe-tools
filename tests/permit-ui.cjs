// Shared steps for the Work Permit browser tests. Everything runs against the emulator on 127.0.0.1.
const bcrypt = require('bcryptjs');
const { expect } = require('@playwright/test');
const DB = 'http://127.0.0.1:4321', PASSWORD = 'local-test-only', HOME = '/permit?company_id=amt';
const AREAS = ['FB01 ชั้น 1', 'FB01 ชั้น 1.5', 'FB01 ชั้น 1.5.5', 'FB01 ชั้น 2', 'FB01 ชั้น 2.5', 'อาคาร Electrolyte', 'อาคาร Workshop', 'อาคาร UT', 'อาคาร CCR', 'อาคาร Warehouse ใหม่', 'ห้องขยะ (Solid Waste)', 'Waste Water Treatment', 'Sub Station', 'ESS', 'Raw Material Loading', 'พื้นที่รอบนอกอาคาร', 'อื่น ๆ'];
const day = n => new Date(Date.now() + 7 * 3600000 + n * 86400000).toISOString().slice(0, 10);
async function sql(text) { const r = await fetch(`${DB}/__test/sql`, { method: 'POST', body: text }); if (!r.ok) throw new Error(await r.text()); }
/** An empty company as it is on the first day: accounts, areas and visits exist, nobody has a permit role yet. */
async function emptyCompany() {
  await fetch(`${DB}/__test/reset`, { method: 'POST' });
  const purpose = "ผู้รับเหมาปฏิบัติงาน (Contractor''s Working)", visit = n => `aaaaaaaa-1111-4111-8111-00000000000${n}`;
  await sql(`delete from wp_members; update visitor_company_options set areas=array[${AREAS.map(a => `'${a}'`)}] where company_id='amt';
    insert into visitor_requests(id,company_id,status,purpose,visitor_company,arrival_date,time_from,time_to,work_areas) values
    ('${visit(1)}','amt','approved','${purpose}','บริษัท หลังคาดี จำกัด','${day(0)}','00:01','23:59',array['อาคาร Warehouse ใหม่']),('${visit(2)}','amt','approved','${purpose}','บริษัท ชิลเลอร์ จำกัด','${day(1)}','08:00','17:00',array['อาคาร UT']);
    insert into visitor_persons(request_id,seq,name,detail) values ('${visit(1)}',1,'สมาน','หัวหน้างาน'),('${visit(1)}',2,'วิชัย','ช่างหลังคา'),('${visit(1)}',3,'ชาติ','ผู้ช่วย'),('${visit(2)}',1,'บุญมี','');`);
}
/** A company in use: four signers, 16 areas, three forms and two requester accounts. */
async function readyCompany(request) {
  await emptyCompany();
  const hash = bcrypt.hashSync(PASSWORD, 4);
  await sql(`insert into company_users(id,username,password,company_id,company_name) values (103,'permit-pm','${hash}','amt','AMT'),(104,'permit-owner2','${hash}','amt','AMT');
    insert into wp_members(company_id,actor_key,display_name,role) values ('amt','company_users:101','มาลี','area_owner'),('amt','company_users:102','นิดา','safety'),('amt','company_users:103','ชัย','project_manager'),('amt','company_users:104','ธนา','area_owner');
    insert into wp_locations(company_id,name,area_owner,safety) select 'amt',a,case when a in ('อาคาร UT','ESS') then 'company_users:104' else 'company_users:101' end,'company_users:102' from visitor_company_options, unnest(areas) a where company_id='amt' and a<>'อื่น ๆ';`);
  const api = async (method, resource, data) => { const r = await request[method](`/api/permit/${resource}?company_id=amt`, data ? { data } : undefined); expect(r.ok(), await r.text()).toBe(true); return r.json(); };
  expect((await request.post('/api/auth/login', { data: { username: 'audit-admin', password: PASSWORD } })).status()).toBe(200);
  await api('post', 'templates', { action: 'import' }); await api('post', 'templates', { action: 'import_v2' });
  for (const t of (await api('get', 'templates')).data) if ((['AHS-003', 'AHS-004'].includes(t.code) && t.version === 2) || t.code === 'AHS-005') await api('patch', 'templates', { id: t.id, active: true, confirm: true });
  const span = { starts_at: new Date(Date.now() - 60000).toISOString(), expires_at: new Date(Date.now() + 30 * 86400000).toISOString() };
  const employee = await api('post', 'contractors', { requester_type: 'employee', display_name: 'ก้อง', department: 'Facility Maintenance', ...span });
  const contractor = await api('post', 'contractors', { requester_type: 'contractor', display_name: 'สมาน', contractor_name: 'บริษัท หลังคาดี จำกัด', ...span });
  return { employee: [employee.data.username, employee.password], contractor: [contractor.data.username, contractor.password] };
}
const opened = [];
async function openAs(browser, view, errors, [username, password], staff = true) {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4320', ...(view === 'phone' ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } }), locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  opened.push(context);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${username}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/status of 4\d\d|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(`${username}: ${m.text()}`); });
  await page.goto(HOME);
  if (staff) await page.getByText('ผู้อนุมัติและ SHE').click();
  await page.getByLabel('ชื่อผู้ใช้').fill(username); await page.getByLabel('รหัสผ่าน').fill(password);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ' }).click();
  await page.locator('.wp-nav').waitFor();
  return page;
}
/** Every signed-in window of a test; left open they pile up until the machine runs out of memory. */
const closeAll = () => Promise.all(opened.splice(0).map(context => context.close()));
/** On a phone the next step is a bar at the bottom; open it. */
async function openStep(page) { const bar = page.locator('.wp-bar1 button'); if (await bar.isVisible()) await bar.click(); }
/** Draws a signature unless this device already remembers one, then ticks the personal confirmation. */
async function sign(page) {
  const pad = page.locator('canvas.wp-pad');
  if (await pad.isVisible()) {
    await pad.scrollIntoViewIfNeeded();
    const b = await pad.boundingBox();
    await page.mouse.move(b.x + 30, b.y + 60); await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(b.x + 30 + i * 8, b.y + 60 + Math.sin(i / 2) * 25);
    await page.mouse.up();
  }
  await page.getByText('ตรวจทานใบนี้แล้ว และลงนามด้วยตัวเอง').click();
}
const heading = (page, name) => expect(page.getByRole('heading', { name }).first()).toBeVisible();
const next = page => page.getByRole('button', { name: /^(ถัดไป|ไปตรวจทาน)$/ }).click();
/** The shortest complete general request, stopped at the review step. */
async function fillRequest(page, title, area, { tomorrow = false, project = false } = {}) {
  await page.goto(HOME); await page.getByRole('button', { name: 'ขอใบอนุญาต' }).first().click();
  await page.getByLabel('ชื่องาน').fill(title); await page.getByLabel('พื้นที่', { exact: true }).selectOption({ label: area });
  await page.getByRole('button', { name: tomorrow ? /^พรุ่งนี้/ : /^วันนี้/ }).last().click();
  await page.getByLabel('เวลาเริ่ม').fill('0001'); await page.getByLabel('เวลาเลิก').fill('2359');
  await page.getByLabel('จะทำอะไรบ้าง').fill('งานทดสอบ'); await page.getByText('ไม่กระทบ', { exact: true }).click(); await next(page);
  const company = page.getByLabel('บริษัทหรือแผนกที่ทำงาน'); if (await company.isEnabled()) await company.fill('บริษัท ก');
  await page.getByLabel('เบอร์ติดต่อหัวหน้างาน').fill('081'); await page.getByLabel('ผู้ปฏิบัติงาน').fill('สมาน หัวหน้า\nวิชัย ช่าง'); await page.getByLabel('เครื่องมือและอุปกรณ์ที่ใช้').fill('สว่าน');
  if (project) await page.getByText('เป็นงานโครงการ').click();
  await next(page);
  await page.locator('.wp-hz', { hasText: 'เสียงดัง' }).click(); await page.getByRole('button', { name: /ไม่มี$/ }).click(); await page.getByLabel('จำกัดเวลาในการทำงาน').check(); await next(page);
}
async function send(page) {
  await expect(page.getByText('ครบแล้ว พร้อมส่ง')).toBeVisible(); await openStep(page); await sign(page);
  await page.getByRole('button', { name: 'ลงนามและส่งขออนุมัติ' }).click(); await heading(page, /^รอ .+ อนุมัติ$/);
  return new URL(page.url()).searchParams.get('id');
}
async function approve(page, id, after) {
  await page.goto(`${HOME}&id=${id}`); await heading(page, 'รอคุณอนุมัติ'); await openStep(page); await sign(page);
  await page.getByRole('button', { name: 'ลงนามอนุมัติ' }).last().click(); await heading(page, after);
}
module.exports = { HOME, PASSWORD, approve, closeAll, day, emptyCompany, fillRequest, heading, next, openAs, openStep, readyCompany, send, sign, sql };
