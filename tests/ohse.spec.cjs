// The /ohse page in a real browser on local data (ohse-fixture.cjs). The browser clock stands at 25 Dec 2026.
const {test,expect}=require('@playwright/test');
const FIXTURE='http://127.0.0.1:4336',ORIGIN='http://127.0.0.1:4335';
const sql=async q=>(await fetch(FIXTURE+'/sql',{method:'POST',body:q})).json();
const pdf=name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 '+name)});
let problems;
test.beforeEach(async({page})=>{
  problems=[];page.on('pageerror',e=>problems.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/ERR_|Failed to load resource/.test(m.text()))problems.push(m.text());});
  await page.clock.setFixedTime(new Date('2026-12-25T03:00:00Z'));
});
test.afterEach(()=>expect(problems).toEqual([]));
async function login(context,username='amt.she'){const r=await context.request.post('/api/auth/login',{data:{username,password:'local-test-password'},headers:{origin:ORIGIN}});expect(r.ok()).toBeTruthy();}
const toast=page=>page.locator('[role=status],[role=alert]').filter({hasNot:page.locator('form')}).last();
const at=(page,query)=>expect.poll(()=>{const u=new URL(page.url());return Object.fromEntries(u.searchParams);}).toEqual(query);

test('overview: what needs doing, every category, links to other systems',async({page,context})=>{
  await login(context);await page.goto('/ohse');
  await expect(page.getByText('18 หมวด · 14 รายการ')).toBeVisible();
  const todo=page.getByRole('region',{name:'เรื่องที่ต้องจัดการ'}).getByRole('button');
  await expect(todo).toHaveCount(4);await expect(todo.nth(0)).toContainText('ยังไม่มีผลตรวจตามแผน');await expect(todo.nth(2)).toContainText('ใบอนุญาตยังไม่มีวันหมดอายุ');
  await expect(page.getByRole('link',{name:/SDS/})).toHaveAttribute('href','/chemical');await expect(page.getByRole('link',{name:/ตรวจถังดับเพลิง/})).toHaveAttribute('target','_blank');
  await todo.nth(1).click();await expect(page.getByRole('heading',{name:'ผลครั้งล่าสุดไม่ผ่าน'})).toBeVisible();await expect(page.getByRole('row',{name:/ไม่ผ่าน/})).toHaveCount(1);
  await page.goBack();await expect(page.getByRole('heading',{name:'หมวดเอกสาร'})).toBeVisible();
  await page.getByRole('button',{name:/คู่มืออาชีวอนามัย/}).click();await page.getByRole('button',{name:'เปิด ASP-HSE-002'}).click();await expect(page.getByLabel('เอกสารที่เปิดอยู่')).toContainText('ASP-HSE-002');
});
test('search: opens beside the list, link opens the same document, Back returns',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);await login(context);await page.goto('/ohse');
  const box=page.getByRole('searchbox');await box.click();await expect(page.getByText('ลองค้น')).toBeVisible();await box.pressSequentially('งานร้อน');
  await expect(page.getByRole('heading',{name:'“งานร้อน” 1 รายการ'})).toBeVisible();await expect(page.getByText('รวมคำว่า ความร้อนหรือประกายไฟ, hot work, งานเชื่อม ให้ด้วย')).toBeVisible();
  await page.getByRole('row',{name:/AHS-005/}).click();const panel=page.getByLabel('เอกสารที่เปิดอยู่');await expect(panel).toContainText('Rev.D'.slice(0,4));await expect(panel).toContainText('(จากชื่อไฟล์)');
  await expect(panel.locator('iframe')).toHaveAttribute('src',/\/api\/ohse\/files\/open\?company=amt&id=/);
  await panel.getByRole('button',{name:'คัดลอกลิงก์'}).click();await expect(toast(page)).toContainText('คัดลอกลิงก์ของ AHS-005');const link=await page.evaluate(()=>navigator.clipboard.readText());
  await page.keyboard.press('Escape');await expect(panel).toBeHidden();await at(page,{q:'งานร้อน'});
  await page.goBack();await expect(page.getByRole('heading',{name:'หมวดเอกสาร'})).toBeVisible();await expect(box).toHaveValue('');
  const other=await context.newPage();await other.goto(link);await expect(other.getByLabel('เอกสารที่เปิดอยู่')).toContainText('AHS-005');await expect(other.getByRole('button',{name:/^แบบฟอร์ม/})).toHaveAttribute('aria-pressed','true');
  await box.fill('ไม่มีคำนี้แน่');await expect(page.getByText('ไม่พบ “ไม่มีคำนี้แน่”')).toBeVisible();
  await page.goto('/ohse?d=00000000-0000-4000-8000-000000000000');await expect(page.getByText('ไม่พบเอกสารตามลิงก์')).toBeVisible();
});
test('results: month opens its newest file, a missing round is recorded and taken back, filters',async({page,context})=>{
  await login(context);await page.goto('/ohse?s=5');const panel=page.getByLabel('เอกสารที่เปิดอยู่'),round=page.getByLabel('รอบตรวจที่เลือก'),row=name=>page.getByRole('row',{name:new RegExp('^'+name)}).first();
  await page.getByRole('button',{name:/น้ำเสียและน้ำทิ้ง สิงหาคม 2569 2 ไฟล์/}).click();await expect(panel).toContainText('27 ส.ค. 2569');await expect(panel).toContainText('1 จาก 2');
  await panel.getByRole('button',{name:'รายการถัดไป'}).click();await expect(panel).toContainText('20 ส.ค. 2569');await expect(panel.getByRole('button',{name:'รายการถัดไป'})).toBeDisabled();
  await panel.getByRole('button',{name:'จัดการ'}).click();await expect(round).toContainText('ยังไม่มีผลในระบบ 2 สัปดาห์');await round.getByRole('button',{name:'ปิด',exact:true}).click();await at(page,{s:'5'});
  await page.getByRole('button',{name:/ปล่องระบาย กุมภาพันธ์ 2569 ยังไม่มีผล/}).click();await expect(round).toContainText('ปีละ 2 ครั้ง ก.พ., ต.ค.');await expect(row('ปล่องระบาย')).toContainText('ขาด 2 รอบ');
  await round.getByRole('button',{name:'ไม่มีการผลิต'}).click();await expect(row('ปล่องระบาย')).toContainText('ขาด 1 รอบ');await expect(toast(page)).toContainText('บันทึกว่าไม่ตรวจแล้ว');
  expect(await sql('select period,reason from ohse_monitor_skips')).toEqual([{period:'2026-02',reason:'no_production'}]);
  await page.getByRole('button',{name:'เลิกทำ'}).click();await expect(row('ปล่องระบาย')).toContainText('ขาด 2 รอบ');await expect.poll(()=>sql('select id from ohse_monitor_skips')).toEqual([]);
  await round.getByRole('button',{name:'เหตุผลอื่น'}).click();await round.getByLabel('เหตุผลที่ไม่ได้ตรวจ').fill('เครื่องวัดเสีย');await round.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(round).toContainText('บันทึกว่ารอบนี้ไม่ตรวจ: เครื่องวัดเสีย');
  await round.getByRole('button',{name:'กลับเป็นรอบที่ต้องตรวจ'}).click();await expect(row('ปล่องระบาย')).toContainText('ขาด 2 รอบ');
  await round.getByRole('button',{name:'เปิดแผนปี 2569'}).click();await expect(panel).toContainText('AMT_SE-DOC-202603-0002');await page.goto('/ohse?s=5');
  await row('น้ำผิวดิน').getByRole('button').first().click();await expect(page.getByRole('row',{name:/Surface Water/})).toHaveCount(1);await page.getByRole('button',{name:/^น้ำผิวดิน เลิกกรอง/}).click();
  await page.getByRole('button',{name:/^ไม่ผ่าน/}).click();await expect(page.getByRole('row',{name:/Analysis Result/})).toHaveCount(2);
  await page.getByRole('button',{name:'ปี 2566'}).click();await expect(page.getByRole('heading',{name:'ผลตรวจปี 2566'})).toBeVisible();await expect(page.getByRole('row',{name:/18 พ.ค. 2566/})).toBeVisible();
});
test('adding files: read from the name, old version kept, undone',async({page,context})=>{
  await login(context);await page.goto('/ohse?s=5');const count=()=>sql("select count(*)::int n,count(*) filter(where status='superseded')::int old from ohse_documents"),before=await count();
  await page.getByRole('button',{name:'เพิ่มเอกสาร'}).click();const dialog=page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles([pdf('260903 Waste Water Analysis Result.pdf'),pdf('ALP-HSE-004 Permit to work Rev.C 21 Dec 2026.pdf'),pdf('scan0001.pdf'),{name:'x.txt',mimeType:'text/plain',buffer:Buffer.from('x')}]);
  await expect(dialog).toContainText('มี 1 ไฟล์ที่ใช้ไม่ได้');await dialog.getByRole('button',{name:'เอา x.txt ออก'}).click();
  await expect(dialog).toContainText('ยังขาด หมวด 1 ไฟล์, ผลตรวจ 1 ไฟล์');await expect(dialog.getByRole('combobox',{name:/ALP-HSE-004/})).toContainText('แทน ALP-HSE-004 Rev. B');
  await dialog.getByRole('button',{name:'หมวด: ยังไม่ได้เลือก'}).click();await page.keyboard.press('Escape');await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'หมวด: ยังไม่ได้เลือก'}).click();await page.getByRole('combobox',{name:'พิมพ์เพื่อค้นหา'}).fill('9.4');await page.keyboard.press('Enter');
  await dialog.getByRole('button',{name:'ผ่าน',exact:true}).click();await expect(dialog).toContainText('ครบแล้ว พร้อมบันทึก · ไม่ได้ใส่วันที่ 1 ไฟล์');
  await dialog.getByRole('button',{name:'บันทึก 3 ไฟล์'}).click();await expect(toast(page)).toContainText('บันทึก 3 ไฟล์แล้ว');await expect(dialog).toBeHidden();
  expect(await count()).toEqual([{n:before[0].n+3,old:1}]);await expect(page.getByRole('row',{name:/^น้ำเสียและน้ำทิ้ง/}).first()).toContainText('3 ก.ย. 69 ผ่าน');
  await page.goto('/ohse?s=7.2');await page.getByRole('row',{name:/ALP-HSE-004/}).click();const panel=page.getByLabel('เอกสารที่เปิดอยู่');await expect(panel).toContainText('Rev. B 26 ก.ค. 2567');
  await panel.getByRole('button',{name:'แก้ไข'}).click();await panel.getByRole('button',{name:'ลบ'}).click();await panel.getByRole('button',{name:'ยืนยันลบไฟล์ถาวร'}).click();await expect(toast(page)).toContainText('ฉบับก่อนหน้ากลับมาเป็นฉบับปัจจุบัน');await expect(page.getByRole('row',{name:/ALP-HSE-004/})).toContainText('B');
  // the button on a document replaces that document, and undo takes it back
  await page.getByRole('row',{name:/ALP-HSE-003/}).click();await panel.getByRole('button',{name:'ออก Rev. ใหม่'}).click();await expect(dialog.getByRole('heading')).toHaveText('ออก Rev. ใหม่ ALP-HSE-003');await dialog.locator('input[type=file]').setInputFiles(pdf('plan final.pdf'));
  await dialog.getByLabel('Rev.').fill('E');await dialog.getByRole('button',{name:'บันทึก 1 ไฟล์'}).click();await expect(page.getByRole('row',{name:/ALP-HSE-003/})).toContainText('E');
  await page.getByRole('button',{name:'เลิกทำ'}).click();await expect(toast(page)).toContainText('เลิกทำแล้ว');await expect(page.getByRole('row',{name:/ALP-HSE-003/})).toContainText('D');
});
test('a failed upload keeps the dialog and can be tried again',async({page,context})=>{
  await login(context);await page.goto('/ohse');await page.getByRole('button',{name:'เพิ่มเอกสาร'}).click();const dialog=page.getByRole('dialog');await dialog.locator('input[type=file]').setInputFiles([pdf('ALP-HSE-020 Test Rev.A.pdf')]);
  let broken=true;await page.route('**/object/upload/sign/**',r=>broken?r.fulfill({status:500,headers:{'access-control-allow-origin':'*'},body:'{}'}):r.continue());
  await dialog.getByRole('button',{name:'บันทึก 1 ไฟล์'}).click();await expect(toast(page)).toContainText('ไม่สำเร็จ');await expect(dialog).toContainText('อัปโหลดไม่สำเร็จ');broken=false;
  await dialog.getByRole('button',{name:'บันทึก 1 ไฟล์'}).click();await expect(toast(page)).toContainText('บันทึก 1 ไฟล์แล้ว');await page.getByRole('button',{name:'เลิกทำ'}).click();await expect(toast(page)).toContainText('เลิกทำแล้ว');
});
test('licences: expiry typed beside the file, reminder follows; edit form moves and keeps fields',async({page,context})=>{
  await login(context);await page.goto('/ohse?s=8');const panel=page.getByLabel('เอกสารที่เปิดอยู่');await page.getByRole('row',{name:/ระบายน้ำทิ้ง/}).click();await expect(panel).toContainText('ยังไม่ได้ใส่วันหมดอายุ');
  await panel.locator('input[type=date]').evaluate(el=>{const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,'2027-01-20');el.dispatchEvent(new Event('input',{bubbles:true}));});
  await panel.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(toast(page)).toContainText('บันทึกวันหมดอายุแล้ว');await expect(panel).toContainText('20 ม.ค. 2570 เหลือ 26 วัน');
  await page.getByRole('button',{name:/กลับหน้ารวมหมวด/}).click();await expect(page.getByRole('button',{name:/ใบอนุญาตใกล้หมดอายุ/})).toContainText('AMT-FB01 20 ม.ค. 70');
  await page.goto('/ohse?s=7.4.2');await page.getByRole('row',{name:/AHS-005/}).click();await panel.getByRole('button',{name:'แก้ไข'}).click();await expect(panel).toContainText('Rev. อ่านจากชื่อไฟล์ ยังไม่ได้อยู่ในทะเบียน');
  await panel.getByLabel('ผู้ลงนาม').fill('ผู้จัดการ');await panel.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(toast(page)).toContainText('บันทึกแล้ว');
  expect(await sql("select revision,signed_by,title from ohse_documents where doc_no='AHS-005'")).toEqual([{revision:'D',signed_by:'ผู้จัดการ',title:'ใบอนุญาตขอทำงานที่ก่อให้เกิดความร้อนหรือประกายไฟ (Hot Work Permit)'}]);
});
test('an imported date in the note gives way to the date a person saves',async({page,context})=>{
  await login(context);const [{id}]=await sql("select id from ohse_documents where title='Surface Water 180523'");await page.goto('/ohse?d='+id);const panel=page.getByLabel('เอกสารที่เปิดอยู่');await expect(panel).toContainText('18 พ.ค. 2566 (จากหมายเหตุ)');
  await panel.getByRole('button',{name:'แก้ไข'}).click();await panel.locator('input[type=date]').evaluate(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'2023-05-19');el.dispatchEvent(new Event('input',{bubbles:true}));});
  await panel.getByRole('button',{name:'บันทึก',exact:true}).click();await expect(panel).toContainText('19 พ.ค. 2566');await expect(panel).not.toContainText('จากหมายเหตุ');expect((await sql(`select note from ohse_documents where id='${id}'`))[0].note).toBe('Year: 2023');
});
test('categories: who sees them, names, order, new ones, employee code, plan of next year',async({page,context})=>{
  await login(context);await page.goto('/ohse?s=9');const visible=async()=>(await sql("select employee_visible v from ohse_sections where code='9' and company_id='amt'"))[0].v;
  await page.getByRole('button',{name:'ใครเห็นหมวด 9'}).click();await page.getByRole('button',{name:/^เฉพาะทีม SHE พนักงานไม่เห็น/}).click();await expect(toast(page)).toContainText('เห็นเฉพาะทีม SHE แล้ว');expect(await visible()).toBe(false);
  await page.getByRole('button',{name:'เลิกทำ'}).click();await expect.poll(visible).toBe(true);
  const menu=async text=>{await page.getByRole('button',{name:'จัดการหมวด'}).click();await page.getByRole('button',{name:text}).click();},dialog=page.getByRole('dialog');
  await menu('แก้ชื่อและคำอธิบาย');await dialog.getByLabel(/คำอธิบาย/).fill('กิจกรรมของปีนี้');await dialog.getByRole('button',{name:'บันทึก'}).click();await expect(page.getByText('กิจกรรมของปีนี้')).toBeVisible();
  await menu('เพิ่มหมวดย่อย');await dialog.getByLabel('รหัส').fill('9.1');await dialog.getByLabel('ชื่อหมวด').fill('ซ้ำ');await dialog.getByRole('button',{name:'เพิ่มหมวด'}).click();await expect(dialog.getByRole('alert')).toContainText('มีอยู่แล้ว');
  await dialog.getByLabel('รหัส').fill('9.9');await dialog.getByLabel('ชื่อหมวด').fill('หมวดทดลอง');await dialog.getByRole('button',{name:'เพิ่มหมวด'}).click();await expect(page.getByRole('button',{name:/^หมวดทดลอง/})).toBeVisible();
  await menu('เรียงลำดับหมวดย่อย');await dialog.getByRole('button',{name:'เลื่อน หมวดทดลอง ขึ้น'}).click();await dialog.getByRole('button',{name:'บันทึกลำดับ'}).click();await expect(toast(page)).toContainText('เรียงลำดับแล้ว');
  const [a,b]=await sql("select code from ohse_sections where code in ('9.4','9.9') order by sort_order");expect([a.code,b.code]).toEqual(['9.9','9.4']);
  await page.getByRole('button',{name:'ใครเห็นหมวด 9'}).click();await page.getByRole('button',{name:'ตั้งรหัสเข้าดูใน LINE'}).click();await dialog.getByRole('textbox').fill('amt-20');await expect(dialog.getByRole('button',{name:'ตั้งรหัส'})).toBeDisabled();await dialog.getByRole('textbox').fill('amt2026');await dialog.getByRole('button',{name:'ตั้งรหัส'}).click();await expect(toast(page)).toContainText('พนักงานเปิดดูใน LINE ได้');
  expect((await sql('select access_code_hash h from ohse_company_settings'))[0].h).toMatch(/^[0-9a-f]{64}$/);
  await page.goto('/ohse?s=5');await menu('แผนรอบตรวจ');await dialog.getByRole('button',{name:'2570'}).click();await expect(dialog).toContainText('ยังไม่มีแผนปี 2570 ในระบบ');await dialog.getByLabel('รอบของ แสง').selectOption('months');await expect(dialog.getByRole('button',{name:'บันทึกแผนปี 2570'})).toBeDisabled();
  await dialog.getByRole('group',{name:'เดือนที่ตรวจ แสง'}).getByRole('button',{name:'มิถุนายน'}).click();await dialog.getByRole('button',{name:'บันทึกแผนปี 2570'}).click();await expect(toast(page)).toContainText('บันทึกแผนปี 2570 แล้ว');expect((await sql('select count(*)::int n from ohse_monitor_plan where plan_year=2027'))[0].n).toBe(11);
});
test.describe('phone',()=>{
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  test('category, item, document and back; a missing round; nothing wider than the screen',async({page,context})=>{
    await login(context);await page.goto('/ohse');const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.getByRole('button',{name:/^5 ผลการตรวจวัด/}).tap();await fits();await page.getByRole('button',{name:/^น้ำเสียและน้ำทิ้ง/}).tap();await page.getByRole('button',{name:/^27 ส.ค. 2569/}).tap();
    const doc=page.getByRole('region',{name:'เอกสารที่เปิดอยู่'});await expect(doc.locator('canvas')).toBeVisible();await expect(doc).toContainText('หน้า 1 จาก 3');await expect(doc.getByRole('link',{name:'เปิดเต็มจอ'})).toHaveAttribute('target','_blank');await fits();
    await doc.getByRole('button',{name:'กลับไปรายการ'}).tap();await expect(doc).toBeHidden();await page.getByRole('button',{name:'เพิ่มผล หรือบันทึกว่าไม่ตรวจ'}).tap();await page.getByRole('button',{name:'ตุลาคม 2569'}).tap();
    await expect(page.getByRole('region',{name:'รอบตรวจที่เลือก'})).toContainText('5 สัปดาห์');await page.getByRole('button',{name:'กลับไปรายการ'}).tap();
    await page.getByRole('button',{name:'กลับ',exact:true}).tap();await expect(page.getByRole('region',{name:'รายการตรวจ'})).toBeVisible();await page.getByRole('button',{name:'กลับ',exact:true}).tap();await expect(page.getByRole('region',{name:'หมวดเอกสาร'})).toBeVisible();
    await page.getByRole('button',{name:'เพิ่มเอกสาร'}).tap();await page.getByRole('dialog').locator('input[type=file]').setInputFiles([pdf('260910 Waste Water Analysis Result.pdf')]);await expect(page.getByRole('dialog')).toContainText('ยังขาด ผลตรวจ 1 ไฟล์');await fits();
  });
});
test('who can open it: another company sees its own empty page, no module and signed out are refused',async({page,context,browser})=>{
  await login(context,'aab.she');await page.goto('/ohse?c=amt&s=5');await expect(page.getByText('AAB ยังไม่มีหมวดเอกสาร')).toBeVisible();
  const ppe=await browser.newContext({baseURL:ORIGIN});await login(ppe,'amt.ppe');const p=await ppe.newPage();await p.goto('/ohse');await expect(p.getByText('เปิดให้เฉพาะบัญชีส่วนตัวของทีม SHE')).toBeVisible();await expect(p.getByRole('link',{name:'กลับหน้าหลัก'})).toBeVisible();await ppe.close();
  const out=await browser.newContext({baseURL:ORIGIN}),o=await out.newPage();await o.goto('/ohse');await expect(o.getByText('เข้าสู่ระบบเพื่อจัดการเอกสาร SHE')).toBeVisible();await out.close();
});
test('an admin picks the company; a link picks it too',async({page,context})=>{
  await login(context,'admin-local');await page.goto('/ohse');await page.getByRole('button',{name:'บริษัท AMT'}).click();await page.getByRole('button',{name:/^AAB/}).click();await expect(page.getByText('AAB ยังไม่มีหมวดเอกสาร')).toBeVisible();
  await page.goto('/ohse?c=amt&s=7');await expect(page.getByRole('heading',{name:/7 ?เอกสาร/}).first()).toBeVisible();
});
