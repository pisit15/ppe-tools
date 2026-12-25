// The chemical register page and the API behind it. All substances here are made up.
const { test, expect } = require('@playwright/test');
const { rowOf, openSubstance, gapChip } = require('./chemical-register-page.cjs');
const fixture = 'http://127.0.0.1:4311', api = '/api/chemical/substances';
const ACETONE = '11111111-1111-4111-8111-111111111111', AAB_ONLY = '44444444-4444-4444-8444-444444444444';
const AMT_AREA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', AAB_AREA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const login = async (request, username = 'audit-amt') => expect((await request.post('/api/auth/login', { data: { username, password: 'local-test-only' } })).status()).toBe(200);
const json = async (response, status = 200) => { expect(response.status(), await response.text()).toBe(status); return response.json(); };
const state = async request => (await request.get(`${fixture}/__test/state`)).json();
const register = async (request, query = 'company_id=amt') => (await json(await request.get(`${api}?${query}&view=register`))).data;
const base = { company_id: 'amt', supplier: 'Example Supplier Co., Ltd.', signal_word: 'Danger', p_codes: ['P210', 'P280'], sds_url: 'https://example.com/a.pdf', sds_revision_date: '2024-05-20', physical_state: 'liquid' };
const SAMPLES = [
  { name: 'Thinner T-1', document_code: 'DOC-001', storage_class: '3A', ghs_pictograms: ['GHS02', 'GHS07'], h_codes: ['H225', 'H336'], first_aid: { eye: 'ล้างตาด้วยน้ำ 15 นาที', ingestion: 'ทำให้ผู้ป่วยอาเจียนและส่งแพทย์' }, spill_response: 'ใช้ทรายดูดซับ',
    components: [{ name: 'Toluene', cas_no: '108-88-3', cas_status: 'specified', concentration_text: '10 - 20 %', concentration_basis: 'w/w', source_page: '3' }] },
  { name: 'Acid Cleaner', document_code: 'DOC-002', storage_class: '8B', ghs_pictograms: ['GHS05'], h_codes: ['H314'], first_aid: { ingestion: 'ห้ามทำให้อาเจียน' } },
  { name: 'Solvent Acid Mix', document_code: 'DOC-003', storage_class: '3A', ghs_pictograms: ['GHS02', 'GHS05'], h_codes: ['H226', 'H314'] },
  { name: 'Peroxide P-5', document_code: 'DOC-004', storage_class: '5.2', ghs_pictograms: ['GHS02'], h_codes: ['H242'] },
];
async function seed(request) { const out = {}; for (const s of SAMPLES) out[s.name] = (await json(await request.post(api, { data: { ...base, ...s } }), 201)).data; return out; }
const names = page => page.locator('tbody th button').allTextContents();
const notice = page => page.getByRole('status').filter({ hasText: /./ }).last();

test.beforeEach(async ({ request }) => expect((await request.post(`${fixture}/__test/reset`)).ok()).toBe(true));

test.describe('API', () => {
  test('register list is light, scoped to the company, complete beyond 1,000 rows, and counts demo records', async ({ request }) => {
    expect((await request.get(`${api}?company_id=amt&view=register`)).status()).toBe(401);
    await login(request);
    await seed(request);
    expect((await request.get(`${api}?company_id=aab&view=register`)).status()).toBe(403);
    expect((await request.get(`${api}?company_id=all&view=register`)).status()).toBe(403);
    const first = await json(await request.get(`${api}?company_id=amt&view=register`));
    expect(first.demo_count).toBe(1);
    expect(first.data.map(r => r.name)).not.toContain('Demo only');
    const thinner = first.data.find(r => r.name === 'Thinner T-1');
    expect(thinner).toMatchObject({ has_sds: true, label_ready: true, parts: [['Toluene', '108-88-3', '10 - 20 % w/w']], area_name: null });
    expect(JSON.stringify(first)).not.toMatch(/example\.com|ล้างตา|created_by|sds_import/);
    expect((await register(request, 'company_id=amt&demo=1')).map(r => r.name)).toEqual(['Demo only']);
    await request.post(`${fixture}/__test/large-register`);
    const all = await register(request);
    expect(all.length).toBe(first.data.length + 1001);
    expect(new Set(all.map(r => r.id)).size).toBe(all.length);
  });

  test('bulk storage area: own company only, stale records untouched, and the same call takes it back', async ({ request }) => {
    await login(request);
    const made = await seed(request);
    const item = (name, storage_area_id = AMT_AREA) => ({ id: made[name].id, expected_updated_at: made[name].updated_at, storage_area_id });
    const put = data => request.put(api, { data });
    expect((await put({ company_id: 'amt', items: [item('Thinner T-1', AAB_AREA)] })).status()).toBe(400);
    expect((await put({ company_id: 'amt', items: [{ ...item('Thinner T-1'), id: AAB_ONLY }] })).status()).toBe(404);
    expect((await put({ company_id: 'aab', items: [item('Thinner T-1')] })).status()).toBe(403);
    expect((await put({ company_id: 'all', items: [item('Thinner T-1')] })).status()).toBe(400);
    for (const items of [undefined, [], 'x', [{ id: 'x' }], [{ ...item('Thinner T-1'), storage_area_id: 7 }], Array.from({ length: 501 }, () => item('Thinner T-1'))]) expect((await put({ company_id: 'amt', items })).status()).toBe(400);
    expect((await request.put(api, { headers: { origin: 'https://unrelated.invalid' }, data: { company_id: 'amt', items: [item('Thinner T-1')] } })).status()).toBe(403);
    expect((await state(request)).some(r => made[r.name] && r.storage_area_id)).toBe(false);

    // Somebody changes one of the two in between.
    const changed = (await json(await request.put(`${api}/${made['Acid Cleaner'].id}`, { data: { quantity: 5, unit: 'ลิตร', expected_updated_at: made['Acid Cleaner'].updated_at } }))).data;
    const done = await json(await put({ company_id: 'amt', items: [item('Thinner T-1'), item('Acid Cleaner')] }));
    expect(done.data.map(r => [r.name, r.storage_area_id, r.area_name])).toEqual([['Thinner T-1', AMT_AREA, 'คลัง AMT']]);
    expect(done.conflicts.map(r => [r.name, r.quantity, r.updated_at])).toEqual([['Acid Cleaner', 5, changed.updated_at]]);
    const undo = await json(await put({ company_id: 'amt', items: [{ id: done.data[0].id, expected_updated_at: done.data[0].updated_at, storage_area_id: null }] }));
    expect(undo.data[0].storage_area_id).toBeNull();
  });

  test('a removed substance can be put back; Buddhist years are refused for new values but never block an old record', async ({ request }) => {
    await login(request);
    const { 'Thinner T-1': thinner } = await seed(request);
    const gone = await json(await request.delete(`${api}/${thinner.id}`));
    expect((await register(request)).some(r => r.id === thinner.id)).toBe(false);
    expect((await request.put(`${api}/${thinner.id}`, { data: { restore: true, expected_updated_at: thinner.updated_at } })).status()).toBe(409);
    const back = (await json(await request.put(`${api}/${thinner.id}`, { data: { restore: true, name: 'must not change', expected_updated_at: gone.updated_at } }))).data;
    expect(back).toMatchObject({ is_active: true, name: 'Thinner T-1' });

    const wrong = await request.post(api, { data: { ...base, name: 'Wrong year', sds_revision_date: '2559-11-21' } });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).error).toContain('ค.ศ. 2016');
    expect((await request.put(`${api}/${back.id}`, { data: { sds_revision_date: '2067-01-01', expected_updated_at: back.updated_at } })).status()).toBe(400);
  });

  test('labels and legal counts for the page come from one light call each', async ({ request }) => {
    await login(request);
    const made = await seed(request);
    const ids = [made['Thinner T-1'].id, made['Acid Cleaner'].id];
    const labels = (await json(await request.get(`${api}?company_id=amt&view=labels&ids=${ids}`))).data;
    expect(labels.map(l => l.substance.name).sort()).toEqual(['Acid Cleaner', 'Thinner T-1']);
    expect(labels.every(l => l.saved === null)).toBe(true);
    expect((await json(await request.get(`${api}?company_id=amt&view=labels&ids=${AAB_ONLY}`))).data).toEqual([]);
    for (const query of ['company_id=amt&ids=', 'company_id=amt&ids=x', `company_id=all&ids=${ids[0]}`, `company_id=aab&ids=${ids[0]}`]) expect([400, 403]).toContain((await request.get(`${api}?view=labels&${query}`)).status());
    const legal = await json(await request.get(`/api/chemical/legal?company_id=amt&substance_id=${ACETONE}&counts=1`));
    expect(Object.keys(legal).sort()).toEqual(['checked_cas_count', 'counts', 'missing_cas_count']);
    expect(legal.counts.hazard.verified + legal.counts.hazard.pending).toBeGreaterThan(0);
  });
});

test.describe('desktop', () => {
  test.beforeEach(async ({ page }) => { await login(page.request); });

  test('find by ingredient, combine pictograms, and the address restores the view', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical');
    await expect(page.getByText('7 รายการ', { exact: true })).toBeVisible();
    await page.getByLabel('ค้นหาสารเคมี').fill('toluene');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(rowOf(page, 'Thinner T-1')).toContainText('มี Toluene 10 - 20 % w/w');
    await page.getByLabel('ค้นหาสารเคมี').fill('');
    await page.getByRole('button', { name: 'ไวไฟ 3 รายการ' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await page.getByRole('button', { name: 'กัดกร่อน 1 รายการ' }).click();
    await expect.poll(() => names(page)).toEqual(['Solvent Acid Mix']);
    await expect(page).toHaveURL(/ghs=25/);
    // Nothing is behind these any more, so they cannot lead to an empty list.
    await expect(page.getByRole('button', { name: 'ออกซิไดส์ 0 รายการ' })).toBeDisabled();
    await page.reload();
    await expect.poll(() => names(page)).toEqual(['Solvent Acid Mix']);
    await page.getByRole('button', { name: 'ล้างตัวกรอง' }).first().click();
    await expect(page.locator('tbody tr')).toHaveCount(7);
    await page.getByLabel('ประเภทการจัดเก็บ').selectOption('3A');
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await page.getByLabel('ค้นหาสารเคมี').fill('ไม่มีสารนี้');
    await expect(page.getByText('ไม่มีสารที่ตรงกับตัวกรองนี้')).toBeVisible();
  });

  test('the search box keeps every letter typed slowly, follows Back, and Escape empties it before closing anything', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical');
    await expect(rowOf(page, 'Thinner T-1')).toBeVisible();
    const box = page.getByLabel('ค้นหาสารเคมี');
    await box.click();
    // Pauses around the moment the address bar is written used to be where letters could get lost.
    for (const [i, letter] of [...'thinner'].entries()) { await page.keyboard.type(letter); await page.waitForTimeout(300 + i * 12); await expect(box).toHaveValue('thinner'.slice(0, i + 1)); }
    await expect(page).toHaveURL(/q=thinner/);
    await openSubstance(page, 'Thinner T-1');
    await box.fill('acid');
    await expect(page).toHaveURL(/q=acid/);
    await page.goBack();
    await expect(box).toHaveValue('thinner');
    await expect(page.locator('#chemical-detail')).toHaveCount(0);
    await openSubstance(page, 'Thinner T-1');
    await box.focus();
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('');
    await expect(page.locator('#chemical-detail')).toBeVisible();
    await box.fill('mix SOLVENT');
    await expect.poll(() => names(page)).toEqual(['Solvent Acid Mix']);
  });

  test('detail panel: what to do comes from the SDS, a dangerous instruction is warned about, keys and Back close it', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical');
    const panel = await openSubstance(page, 'Thinner T-1');
    await expect(panel).toContainText('ของเหลวและไอไวไฟสูง');
    await expect(panel).toContainText('ล้างตาด้วยน้ำ 15 นาที');
    await panel.getByRole('button', { name: 'กลืนกิน' }).click();
    await expect(panel).toContainText('อย่าเพิ่งทำให้อาเจียน โทร 1367 ก่อน');
    await panel.getByRole('button', { name: 'โดนผิวหนัง' }).click();
    await expect(panel).toContainText('ทะเบียนยังไม่มีข้อมูลนี้ เปิดดูใน SDS');
    await expect(panel.getByText('ห้ามเก็บรวมกับ')).toBeVisible();
    await panel.getByRole('button', { name: 'รายการถัดไป' }).click();
    await expect(panel.getByRole('heading', { name: 'Acid Cleaner' })).toBeVisible();
    await panel.getByRole('button', { name: 'กลืนกิน' }).click();
    await expect(panel).toContainText('ห้ามทำให้อาเจียน');
    await expect(panel).not.toContainText('อย่าเพิ่งทำให้อาเจียน');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(rowOf(page, 'Acid Cleaner').getByRole('button')).toBeFocused();
    await openSubstance(page, 'Peroxide P-5');
    await page.goBack();
    await expect(panel).toHaveCount(0);
    await expect(rowOf(page, 'Peroxide P-5')).toBeVisible();
    // No hazard data is not the same as "not hazardous".
    await openSubstance(page, 'Test Missing Date');
    await expect(panel).toContainText('ทะเบียนยังไม่มีข้อมูลอันตรายตาม GHS');
    await expect(panel).not.toContainText('ไม่จัดเป็นสารอันตราย');
  });

  test('editing returns to the same filtered list with the changed substance open', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical?ghs=2&sort=name');
    const panel = await openSubstance(page, 'Solvent Acid Mix');
    await panel.getByRole('link', { name: 'แก้ไข Solvent Acid Mix' }).click();
    await page.getByLabel('ชื่อทางเคมี', { exact: true }).fill('Changed in the form');
    await page.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
    await expect(panel).toContainText('Changed in the form');
    await expect(page).toHaveURL(/ghs=2/);
    await expect(page.locator('tbody tr')).toHaveCount(3);
    await panel.getByRole('link', { name: /^ฉลากของ/ }).click();
    await page.getByRole('link', { name: 'กลับทะเบียนสารเคมี' }).click();
    await expect(panel.getByRole('heading', { name: 'Solvent Acid Mix' })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(3);
  });

  test('the address is the one asked for after a company switch, a form left without saving and a menu link', async ({ page }) => {
    // Next 16.2 returns to the query of the first page load, in a production build only: run with CHEMICAL_PREVIEW=start as well.
    await login(page.request, 'audit-admin');
    await seed(page.request);
    const at = query => expect(page).toHaveURL(url => url.pathname === '/chemical' && url.search === query);
    const company = page.getByLabel('เลือกบริษัท');
    await page.goto('/chemical?company_id=amt&ghs=2');
    await openSubstance(page, 'Thinner T-1').then(panel => panel.getByRole('link', { name: 'แก้ไข Thinner T-1', exact: true }).click());
    await page.getByRole('button', { name: 'กลับทะเบียน', exact: true }).click();
    await expect(page.locator('#chemical-detail').getByRole('heading', { name: 'Thinner T-1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'ปิดรายละเอียด' }).click();
    await at('?company_id=amt&ghs=2');
    await company.selectOption('aab');
    await at('?company_id=aab&ghs=2');
    await expect(page.getByRole('heading', { name: 'ทะเบียนสารเคมี AAB' })).toBeVisible();
    await page.getByRole('link', { name: 'พื้นที่จัดเก็บ', exact: true }).click();
    await expect(page).toHaveURL(/\/chemical\/storage-areas\?company_id=aab$/);
    await company.selectOption('amt');
    await expect(page).toHaveURL(/\/chemical\/storage-areas\?company_id=amt$/);
    await page.getByRole('link', { name: 'ทะเบียนสารเคมี', exact: true }).click();
    await at('?company_id=amt');
    await expect(page.getByRole('heading', { name: 'ทะเบียนสารเคมี AMT' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/chemical\/storage-areas\?company_id=amt$/);
  });

  test('filling in: Enter saves and moves on, rows stay put, wrong input is explained and not saved', async ({ page }) => {
    const made = await seed(page.request);
    await page.goto('/chemical');
    await gapChip(page, 'พื้นที่เก็บ').click();
    await expect(page.getByText('เหลือ 7', { exact: true })).toBeVisible();
    const field = name => rowOf(page, name).locator('[data-fill]');
    await field('Thinner T-1').fill('ห้องใหม่');
    await field('Thinner T-1').blur();
    await expect(rowOf(page, 'Thinner T-1').getByRole('button', { name: 'สร้างพื้นที่' })).toBeVisible(); // leaving the field never creates an area by itself
    await field('Thinner T-1').press('Enter');
    await expect(rowOf(page, 'Thinner T-1').getByRole('img', { name: 'บันทึกแล้ว' })).toBeVisible();
    await expect(field('Acid Cleaner')).toBeFocused();
    await page.keyboard.type(' คลัง amt ');
    await page.keyboard.press('Tab');
    await expect(rowOf(page, 'Acid Cleaner').getByRole('img', { name: 'บันทึกแล้ว' })).toBeVisible();
    await expect(field('Acid Cleaner')).toHaveValue('คลัง AMT');
    await expect(page.getByText('เหลือ 5', { exact: true })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(7);

    await gapChip(page, 'ปริมาณ').click();
    await field('Peroxide P-5').fill('ห้า');
    await field('Peroxide P-5').press('Enter');
    await expect(rowOf(page, 'Peroxide P-5').getByRole('alert')).toContainText('พิมพ์เป็นตัวเลข');
    await field('Peroxide P-5').fill('1,250.5');
    await field('Peroxide P-5').press('Enter');
    await expect(rowOf(page, 'Peroxide P-5').getByRole('img', { name: 'บันทึกแล้ว' })).toBeVisible();
    await rowOf(page, 'Peroxide P-5').getByRole('combobox').selectOption('ถัง');
    await expect.poll(async () => { const r = (await state(page.request)).find(x => x.id === made['Peroxide P-5'].id); return [Number(r.quantity), r.unit]; }).toEqual([1250.5, 'ถัง']);

    await gapChip(page, 'รหัสเอกสาร').click();
    await field('Test Acetone').fill('doc-001');
    await field('Test Acetone').press('Enter');
    await expect(rowOf(page, 'Test Acetone').getByRole('alert')).toContainText('ใช้กับ Thinner T-1 อยู่แล้ว');
    await expect(field('Test Acetone')).toHaveAttribute('placeholder', 'ว่างถัดไป DOC-005');

    await gapChip(page, 'วันที่ SDS').click();
    await field('Test Missing Date').fill('21/11/2559');
    await field('Test Missing Date').press('Enter');
    await expect.poll(async () => String((await state(page.request)).find(x => x.name === 'Test Missing Date').sds_revision_date).slice(0, 10)).toMatch(/2016-11-2[01]/);
    const saved = (await register(page.request)).find(r => r.name === 'Test Missing Date');
    expect(saved.sds_revision_date).toBe('2016-11-21');
  });

  test('a change by somebody else is not overwritten: the row reloads and asks again', async ({ page }) => {
    const made = await seed(page.request);
    await page.goto('/chemical?gap=qty');
    const field = rowOf(page, 'Thinner T-1').locator('[data-fill]');
    await expect(field).toBeVisible();
    await json(await page.request.put(`${api}/${made['Thinner T-1'].id}`, { data: { supplier: 'Changed elsewhere', expected_updated_at: made['Thinner T-1'].updated_at } }));
    await field.fill('10'); await field.press('Enter');
    await expect(rowOf(page, 'Thinner T-1').getByRole('alert')).toContainText('มีคนแก้รายการนี้ไปก่อน');
    await field.press('Enter');
    await expect(rowOf(page, 'Thinner T-1').getByRole('img', { name: 'บันทึกแล้ว' })).toBeVisible();
    const row = (await state(page.request)).find(x => x.id === made['Thinner T-1'].id);
    expect([Number(row.quantity), row.supplier]).toEqual([10, 'Changed elsewhere']);
  });

  test('several at once: warns about classes that must be apart, takes them out, assigns, and undoes', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical?ghs=2');
    await page.getByLabel('เลือกทุกรายการในตาราง').check();
    const bar = page.getByRole('region', { name: 'รายการที่เลือก' });
    await expect(bar).toContainText('ห้ามเก็บรวมกับ');
    await bar.getByRole('button', { name: 'เอา 5.2 ออก 1 รายการ' }).click();
    await expect(bar).toContainText('เลือก 2 รายการ');
    await expect(bar).not.toContainText('ห้ามเก็บรวมกับ');
    await bar.getByLabel('พื้นที่เก็บของรายการที่เลือก').fill('ตู้ไวไฟ');
    await bar.getByRole('button', { name: 'สร้างพื้นที่นี้แล้วใส่' }).click();
    await expect(notice(page)).toContainText('ใส่พื้นที่เก็บ ตู้ไวไฟ ให้ 2 รายการแล้ว');
    await expect(rowOf(page, 'Thinner T-1')).toContainText('ตู้ไวไฟ');
    // Whatever is already in the chosen area counts as well.
    await rowOf(page, 'Peroxide P-5').getByRole('checkbox').check();
    await bar.getByLabel('พื้นที่เก็บของรายการที่เลือก').fill('ตู้ไวไฟ');
    await expect(bar).toContainText('ห้ามเก็บรวมกับ');
    await bar.getByRole('button', { name: 'เลิกเลือก' }).click();
    await page.getByRole('button', { name: 'เลิกทำ' }).click();
    await expect(rowOf(page, 'Thinner T-1')).not.toContainText('ตู้ไวไฟ');
    expect((await state(page.request)).filter(r => r.storage_area_id)).toEqual([]);
    const areas = (await json(await page.request.get('/api/chemical/storage-areas?company_id=amt'))).data;
    expect(areas.map(a => a.name)).toEqual(['คลัง AMT']); // the area made only for this went with it
  });

  test('removing asks nothing and can be undone; demo records stay apart', async ({ page }) => {
    await login(page.request, 'audit-admin');
    await seed(page.request);
    page.on('dialog', () => { throw new Error('The page must not open browser dialogs'); });
    await page.goto('/chemical?company_id=amt');
    const panel = await openSubstance(page, 'Acid Cleaner');
    await panel.getByRole('button', { name: 'คำสั่งอื่น' }).click();
    await panel.getByRole('button', { name: 'นำออกจากทะเบียน' }).click();
    await expect(rowOf(page, 'Acid Cleaner')).toHaveCount(0);
    await page.getByRole('button', { name: 'เลิกทำ' }).click();
    await expect(rowOf(page, 'Acid Cleaner')).toBeVisible();
    await openSubstance(page, 'Acid Cleaner');
    await panel.getByRole('button', { name: 'คำสั่งอื่น' }).click();
    await panel.getByRole('button', { name: 'ย้ายไปข้อมูลสาธิต' }).click();
    await expect(rowOf(page, 'Acid Cleaner')).toHaveCount(0);
    await page.getByRole('button', { name: 'ดูข้อมูลสาธิต 2' }).click();
    await expect(rowOf(page, 'Acid Cleaner')).toBeVisible();
    await expect(page.getByText('ข้อมูลสาธิต ไม่รวมในทะเบียนใช้งานจริง')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
  });

  test('all companies: overview for finding, with no way to change anything by accident', async ({ page }) => {
    await login(page.request, 'audit-admin');
    await seed(page.request);
    await page.goto('/chemical?company_id=all');
    await expect(rowOf(page, 'Test AAB Only')).toContainText('AAB');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'เพิ่มสารเคมี' })).toHaveCount(0);
    await gapChip(page, 'พื้นที่เก็บ').click();
    await expect(page.locator('[data-fill]')).toHaveCount(0);
    const panel = await openSubstance(page, 'Test AAB Only');
    await panel.getByRole('button', { name: 'คำสั่งอื่น' }).click();
    await expect(panel.getByRole('button', { name: 'นำออกจากทะเบียน' })).toHaveCount(0);
    // Choosing a company keeps the work in hand but not the substance of another company.
    await page.getByLabel('เลือกบริษัท').selectOption('amt');
    await expect(page.getByRole('heading', { name: 'ทะเบียนสารเคมี AMT' })).toBeVisible();
    await expect(page).toHaveURL(/gap=area/);
    await expect(page).not.toHaveURL(/open=/);
    await expect(page.locator('[data-fill]').first()).toBeVisible();
  });

  test('labels of several substances: picks a size that holds the text and leaves out what is incomplete', async ({ page }) => {
    await seed(page.request);
    await page.goto('/chemical');
    await page.getByLabel('เลือกทุกรายการในตาราง').check();
    await page.getByRole('button', { name: 'พิมพ์ฉลาก 4 จาก 7' }).click();
    const dialog = page.getByRole('dialog', { name: 'พิมพ์ฉลาก' });
    await expect(dialog.getByText('ข้อมูลยังไม่ครบ 3 รายการ จะไม่พิมพ์')).toBeVisible();
    await expect(dialog.getByText(/^4 รายการ 4 ดวง/)).toBeVisible({ timeout: 60000 });
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'ดาวน์โหลด PDF' }).click();
    const { PDFDocument } = require('pdf-lib');
    const pdf = await PDFDocument.load(require('node:fs').readFileSync(await (await download).path()));
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    await expect(dialog.getByRole('status')).toContainText('ดาวน์โหลดฉลาก 4 รายการแล้ว');
    await dialog.getByRole('button', { name: 'ปิด', exact: true }).click();
    const excel = page.waitForEvent('download');
    await page.getByRole('button', { name: 'ส่งออก Excel' }).click();
    const Excel = require('exceljs'); const book = new Excel.Workbook();
    await book.xlsx.readFile(await (await excel).path());
    const sheet = book.worksheets[0];
    expect(sheet.rowCount).toBe(2 + 7);
    expect(sheet.getRow(2).values).toContain('ส่วนประกอบ');
  });

  test('laptop widths never scroll sideways, with and without the panel', async ({ page }) => {
    await seed(page.request);
    for (const width of [1536, 1366, 1280, 1024, 900]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto('/chemical');
      await openSubstance(page, 'Thinner T-1');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width)).toBe(true);
      const box = await page.locator('#chemical-detail').boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    }
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('find, read what to do, go back to the same place', async ({ page }) => {
    await login(page.request);
    await seed(page.request);
    await page.request.post(`${fixture}/__test/large-register`);
    await page.goto('/chemical');
    const list = page.getByRole('list', { name: 'สารเคมี' });
    await expect(list.getByRole('button')).toHaveCount(40);
    const small = await page.evaluate(() => [...document.querySelectorAll('main button, main a, main input')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 44).map(e => e.textContent));
    expect(small).toEqual([]);
    await page.evaluate(() => window.scrollTo(0, 1200));
    await list.getByRole('button').nth(16).tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'รายการถัดไป' }).tap();
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(1200);
    // Opened in the same instant as the last letter, before the address bar has the search: Back must still bring it back.
    await page.getByLabel('ค้นหาสารเคมี').evaluate(box => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'thinner');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('ul[aria-label="สารเคมี"] button').click();
    });
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/q=thinner/);
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByLabel('ค้นหาสารเคมี')).toHaveValue('thinner');
    await expect(page).toHaveURL(/q=thinner/);
    await expect(list.getByRole('button')).toHaveCount(1);
    await list.getByRole('button').tap();
    await expect(sheet.getByRole('link', { name: 'โทรศูนย์พิษวิทยา 1367' })).toHaveAttribute('href', 'tel:1367');
    await expect(sheet.getByRole('link', { name: 'เปิด SDS ฉบับจริงของ Thinner T-1 (แท็บใหม่)' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await sheet.getByRole('button', { name: 'ทะเบียน', exact: true }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/q=thinner/);
  });
});
