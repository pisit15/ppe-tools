// The request form's rules without a browser: what is missing, what a tick means, and what a copy may carry over.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./permit-helpers.cjs');
const { PERMIT_SEEDS } = load('src/lib/permit/legacy-catalog.ts');
const { AMT_V2_SEEDS } = load('src/lib/permit/amt-forms.ts');
const { labelPeople, samePerson } = load('src/lib/permit/people.ts');
const { blankDraft, draftApprovers, draftData, draftFrom, draftIssues, draftTemplates, draftTimes, hasContent, OTHER_AREA, paperOnly } = load('src/lib/permit/draft.ts');
const { validateData, assertReady } = load('src/lib/permit/validation.ts');
const { transition } = load('src/lib/permit/workflow.ts');
const { addDays, at, bkkDay, lasting, span } = load('src/lib/permit/time.ts');

const seed = (list, code) => ({ ...structuredClone(list.find(t => t.code === code)), id: crypto.randomUUID(), active: true });
const general = seed(AMT_V2_SEEDS, 'AHS-003'), height = seed(AMT_V2_SEEDS, 'AHS-004'), hot = seed(PERMIT_SEEDS, 'AHS-005');
const oldGeneral = { ...seed(PERMIT_SEEDS, 'AHS-003'), active: false };
const actor = { key: 'contractor:1', id: '1', name: 'ก้อง', companyId: 'amt', admin: false, contractor: true, requesterType: 'employee', department: 'FMT', roles: [] };
const owner = { ...actor, key: 'company_users:1', contractor: false, requesterType: undefined, roles: ['area_owner'] };
const area = { id: crypto.randomUUID(), company_id: 'amt', name: 'อาคาร UT', department: '', area_owner: 'company_users:1', safety: 'company_users:2', active: true };
const directory = [{ actor_key: 'company_users:1', role: 'area_owner' }, { actor_key: 'company_users:2', role: 'safety' }];
const ctx = (over = {}) => ({ company: 'amt', templates: [general, height, hot], locations: [area], directory, actor, ...over });
const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jmV8AAAAASUVORK5CYII=';
const today = bkkDay(Date.now()), tomorrow = addDays(today, 1);
const none = Object.fromEntries(general.config.fields.filter(f => f.id.startsWith('hazard_')).map(f => [f.id, 'no']));
function filled(over = {}) {
  return { ...blankDraft(actor), title: 'ซ่อมหลังคา', detail: 'เปลี่ยนแผ่น', phone: '081', company: 'บริษัท ก', workers: 'สมาน\n\n วิชัย ช่าง ', tools: 'สว่าน', area: area.id, day: tomorrow, endDay: tomorrow, fire: 'no',
    answers: { 'AHS-003': { ...none, hazard_slip: 'yes', control_slip_tidy: 'yes' } }, ...over };
}
const labels = (d, c = ctx()) => draftIssues(d, c).map(i => i.label);
/** What the server would say about the same draft. */
const sent = (d, c = ctx()) => { const data = validateData(draftData(d, c), c.templates, { draft: true }); assertReady(data); return data; };

test('a blank request lists everything it needs, and a finished one satisfies the server as well', () => {
  assert.equal(blankDraft(actor).company, 'FMT', 'a department asks for itself unless it names the contractor');
  assert.equal(blankDraft({ ...owner, department: undefined }).company, '');
  const blank = labels({ ...blankDraft(actor), company: '', day: tomorrow, endDay: tomorrow });
  for (const label of ['ชื่องาน', 'พื้นที่', 'รายละเอียดงาน', 'ผลต่อระบบดับเพลิง', 'บริษัทหรือแผนกที่ทำงาน', 'เบอร์ติดต่อ', 'รายชื่อผู้ปฏิบัติงาน', 'เครื่องมือที่ใช้', 'ยืนยันอันตรายอีก 14 ข้อ']) assert.ok(blank.includes(label), label);
  assert.equal(hasContent(blankDraft(actor)), false);
  assert.deepEqual(labels(filled()), []);
  const data = sent(filled());
  assert.equal(data.workers, 'สมาน\nวิชัย ช่าง'); assert.equal(data.workerCount, 2);
  assert.equal(data.location, 'อาคาร UT'); assert.equal(data.locationId, area.id); assert.equal(data.fireImpact, 'ไม่กระทบ');
  assert.deepEqual(data.forms.map(f => f.template.code), ['AHS-003'], 'general work is always attached');
  assert.equal(data.forms[0].answers.equipment, 'สว่าน');
});

test('a control that is not ticked is recorded as not used, but only once its hazard has been dealt with', () => {
  const answers = draftData(filled(), ctx()).forms[0].answers;
  assert.equal(answers.control_slip_tidy, 'yes'); assert.equal(answers.control_slip_clean, 'no');
  assert.equal(answers.control_noise_reduce, '', 'nothing is recorded for a hazard this job does not have');
  const d = filled({ answers: { 'AHS-003': { ...none, hazard_slip: 'yes' } } });
  assert.equal(draftData(d, ctx()).forms[0].answers.control_slip_clean, '', 'no answer yet is not "not used"');
  assert.deepEqual(labels(d), ['มาตรการของ ลื่น สะดุด หกล้ม ช่องเปิดที่พื้น']);
  assert.throws(() => sent(d), /มาตรการของ ลื่น/);
  const other = filled({ answers: { 'AHS-003': { ...none, hazard_low_height: 'yes', control_low_height_other_1: 'yes' } } });
  assert.equal(labels(other).length, 1, 'an "other" control needs its text');
  other.answers['AHS-003'].control_low_height_other_1_text = 'ใช้โต๊ะยก';
  assert.deepEqual(labels(other), []);
});

test('work at height: chips, checks that follow the equipment, and answers that contradict each other', () => {
  const checks = Object.fromEntries([3, 4, 5, 6, 7, 8, 9].map(n => [`check_${n}`, 'yes']));
  const a = { access: 'สูง 6 เมตร', equipment_ladder: 'yes', ppe_helmet: 'yes', ppe_harness: 'yes', check_1: 'yes', ...checks };
  const d = x => filled({ codes: ['AHS-004'], answers: { ...filled().answers, 'AHS-004': x } });
  assert.deepEqual(labels(d(a)), []);
  const saved = sent(d(a)).forms[1].answers;
  assert.equal(saved.check_2, 'na:ไม่ได้ใช้นั่งร้าน', 'the scaffold check answers itself'); assert.equal(saved.ppe_gloves, 'no'); assert.equal(saved.equipment_mewp, 'no');
  assert.deepEqual(labels(d({ ...a, equipment_scaffold: 'yes' })), ['รายการตรวจอีก 1 ข้อ'], 'and opens again when a scaffold is used');
  assert.deepEqual(labels(d({ ...a, check_1: 'na:ลืม' })), ['ข้อ 1 ต้องตอบใช่ เพราะเลือกใช้บันได']);
  assert.deepEqual(labels(d({ ...a, ppe_harness: '' })), ['เลือกเข็มขัดนิรภัยใน PPE ให้ตรงกับข้อ 3']);
  assert.deepEqual(labels(d({ ...a, check_9: 'na: ' })), ['เหตุผลที่ข้อ 9 ไม่เกี่ยว']);
  assert.deepEqual(labels(d({ ...a, equipment_other: 'yes' })), ['ระบุอุปกรณ์และระบบความปลอดภัยอื่น ๆ']);
  const empty = labels(d({}));
  for (const label of ['ความสูงและวิธีขึ้นไปทำงาน', 'ใช้อะไรขึ้นไป', 'PPE ที่ต้องใช้', 'รายการตรวจอีก 9 ข้อ']) assert.ok(empty.includes(label), label);
});

test('hot work takes its hazards from the general form; work without an active form cannot be sent', () => {
  const d = filled({ codes: ['AHS-005'], answers: { ...filled().answers, 'AHS-005': { hot_work_type: 'เจาะ', fire_watch: 'ชาติ', gas_readings: 'ไม่เกี่ยวข้อง: ไม่ได้อยู่ใกล้ที่เก็บสารไวไฟ', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`check_${n}`, 'yes'])) } } });
  assert.deepEqual(labels(d), []);
  assert.equal(sent(d).forms[1].answers.hazards, 'ลื่น สะดุด หกล้ม ช่องเปิดที่พื้น: จัดวางของให้เป็นระเบียบ');
  assert.deepEqual(paperOnly(ctx()).map(r => r.code), ['AHS-006', 'AHS-013', 'AHS-014', 'AHS-015', 'AHS-016', 'AHS-029']);
  assert.deepEqual(labels(filled({ paper: ['AHS-006'] })), ['ที่อับอากาศ ยังส่งในระบบไม่ได้']);
});

test('times: unfinished, backwards, overnight and past', () => {
  for (const x of [{ start: '08' }, { end: '25:00' }, { day: '' }]) {
    const d = filled(x);
    assert.deepEqual(labels(d), ['เวลาเริ่มและเวลาเลิก']);
    const data = draftData(d, ctx());
    assert.ok(Date.parse(data.endsAt) > Date.parse(data.startsAt), 'what is stored always has a usable range');
  }
  assert.deepEqual(labels(filled({ start: '20:00', end: '04:00' })), ['เวลาเลิกต้องหลังเวลาเริ่ม']);
  const night = filled({ start: '20:00', end: '04:00', endDay: addDays(tomorrow, 1) });
  assert.deepEqual(labels(night), []);
  assert.equal(draftTimes(night).startsAt, at(tomorrow, '20:00'));
  assert.equal(span(draftTimes(night).startsAt, draftTimes(night).endsAt).includes(' – '), true, 'both dates are shown');
  const past = addDays(today, -1);
  assert.deepEqual(labels(filled({ day: past, endDay: past })), ['เลือกวันเวลาใหม่ ช่วงที่ขอผ่านไปแล้ว']);
  assert.equal(at('2026-12-25', '08:00'), '2026-12-25T01:00:00.000Z', 'typed times are Thai time on any device');
  assert.equal(lasting(95 * 60000), '1 ชม. 35 นาที'); assert.equal(lasting(26 * 3600000), '1 วัน 2 ชม.'); assert.equal(lasting(5000), 'ไม่ถึงนาที');
});

test('approvers come from the area; the requester chooses only when they cannot', () => {
  const roles = ['area_owner', 'safety'], two = [...directory, { actor_key: 'company_users:3', role: 'area_owner' }, { actor_key: 'company_users:4', role: 'area_owner' }];
  assert.deepEqual(draftApprovers(filled(), roles, ctx()).approvers, { area_owner: 'company_users:1', safety: 'company_users:2' });
  // The owner of the area asks for work there: nobody approves their own request.
  const own = ctx({ actor: owner, directory: two });
  assert.deepEqual(draftApprovers(filled(), roles, own).choose, ['area_owner']);
  assert.deepEqual(labels(filled(), own), ['เลือกเจ้าของพื้นที่ที่จะอนุมัติ']);
  const chosen = draftData(filled({ approvers: { area_owner: 'company_users:3' } }), own);
  assert.equal(chosen.approvers.area_owner, 'company_users:3'); assert.equal(chosen.locationId, undefined, 'the server would put the area owner back');
  assert.equal(chosen.location, 'อาคาร UT');
  // A signer who lost the role is not used any more; a typed area takes the only person there is.
  assert.equal(draftApprovers(filled(), roles, ctx({ directory: directory.slice(1) })).approvers.area_owner, undefined);
  const typed = draftData(filled({ area: OTHER_AREA, areaText: 'ลานจอดรถ' }), ctx());
  assert.equal(typed.location, 'ลานจอดรถ'); assert.deepEqual(typed.approvers, { area_owner: 'company_users:1', safety: 'company_users:2' });
  assert.deepEqual(labels(filled({ project: true })), ['เลือกผู้จัดการโครงการที่จะอนุมัติ']);
  const pm = ctx({ directory: [...directory, { actor_key: 'company_users:9', role: 'project_manager' }] });
  assert.deepEqual(labels(filled({ project: true }), pm), []);
  assert.equal(draftData(filled({ project: true }), pm).approvers.project_manager, 'company_users:9');
});

function stored(d, c = ctx(), over = {}) {
  const data = { ...validateData(draftData(d, c), c.templates, { draft: true }), events: [{ id: '1', actor: actor.key, name: actor.name, action: 'create', at: new Date().toISOString(), note: '' }] };
  return { id: crypto.randomUUID(), company_id: 'amt', created_by: actor.key, status: 'draft', version: 3, permit_no: null, created_at: '', updated_at: '', data, ...over };
}
test('a second account of the same person is not somebody else', () => {
  const me = { ...owner, key: 'tools_users:a', name: 'มาลี ใจดี', department: undefined };
  const people = [{ actor_key: 'company_users:1', role: 'area_owner', display_name: 'นางมาลี ใจดี' }, { actor_key: 'company_users:3', role: 'area_owner', display_name: 'ธนา' }, { actor_key: 'company_users:2', role: 'safety', display_name: 'นิดา' }];
  assert.deepEqual(draftApprovers(filled(), ['area_owner', 'safety'], ctx({ actor: me, directory: people })).approvers, { area_owner: 'company_users:3', safety: 'company_users:2' });
  const both = people.map(p => (p.role === 'safety' ? { ...p, display_name: 'ธนา' } : p));
  assert.ok(labels(filled(), ctx({ actor: me, directory: both })).includes('จป.ต้องเป็นคนละคนกับผู้อนุมัติคนอื่น'));
  // Requester accounts carry first names only, so they are compared by account.
  assert.equal(samePerson({ key: 'contractor:1', name: 'ธนา' }, { key: 'company_users:3', name: 'ธนา' }), false);
  assert.deepEqual(labelPeople([{ key: 'company_users:1', name: 'มาลี' }, { key: 'tools_users:a', name: 'มาลี' }, { key: 'company_users:2', name: 'นิดา' }]).map(p => p.label), ['มาลี (บัญชี eashe.org)', 'มาลี (บัญชี EA SHE Tools)', 'นิดา']);
});

test('a stored draft opens exactly as it was left', () => {
  const d = filled({ spot: 'แนวเสา C4', codes: ['AHS-004'], answers: { ...filled().answers, 'AHS-004': { access: 'สูง 3 เมตร', equipment_mewp: 'yes', ppe_harness: 'yes', check_3: 'yes' } }, project: true });
  const p = stored(d), again = draftFrom(p, ctx());
  assert.equal(again.id, p.id); assert.equal(again.version, 3); assert.equal(again.dirty, false); assert.equal(again.returned, undefined);
  assert.deepEqual(draftData(again, ctx()), draftData(d, ctx()));
  assert.deepEqual(labels(again), labels(d));
});

test('a returned request keeps its number and says why it came back', () => {
  let p = stored(filled(), ctx(), { permit_no: 'WP-2612-007' });
  p = transition(p, actor, 'submit', { signature, confirm: true });
  p = transition(p, { ...owner, name: 'มาลี' }, 'return', { note: 'มาตรการไม่พอ' });
  const d = draftFrom(p, ctx());
  assert.equal(d.no, 'WP-2612-007'); assert.equal(d.returned, 'มาตรการไม่พอ');
});

test('a copy asks for the hazards again and never turns answers from another edition into safety decisions', () => {
  const p = stored(filled({ codes: ['AHS-004'], answers: { ...filled().answers, 'AHS-004': { access: 'สูง 3 เมตร', equipment_ladder: 'yes', ppe_harness: 'yes', check_1: 'yes', check_3: 'yes' } } }), ctx(), { permit_no: 'WP-2612-001', status: 'closed' });
  const c = draftFrom(p, ctx(), { label: 'ต่อจาก WP-2612-001', day: tomorrow });
  assert.equal(c.id, undefined); assert.equal(c.from.id, p.id); assert.equal(c.day, tomorrow);
  assert.equal(c.answers['AHS-003'].hazard_slip, 'yes'); assert.equal(c.answers['AHS-003'].hazard_noise, undefined);
  assert.ok(labels(c).includes('ยืนยันอันตรายอีก 13 ข้อ')); assert.equal(c.answers['AHS-004'].check_1, 'yes');
  assert.equal(draftData(c, ctx()).sourcePermitId, p.id);
  // The same job written on the older edition of the form: only free text is worth keeping.
  const before = { ...p, data: { ...p.data, forms: [{ template: oldGeneral, answers: { equipment: 'สว่าน', hazards: 'ไฟฟ้า', additional: 'กั้นพื้นที่', hazard_controls: 'มี', check_1: 'yes', check_2: 'yes' } }] } };
  const next = draftFrom(before, ctx(), { label: '', day: tomorrow });
  assert.deepEqual(next.answers['AHS-003'], { hazards: 'ไฟฟ้า', additional: 'กั้นพื้นที่' }); assert.equal(next.tools, 'สว่าน');
  assert.ok(labels(next).includes('ยืนยันอันตรายอีก 14 ข้อ'));
});

test('companies with their own forms choose what applies and are not given the AMT general form', () => {
  const own = { ...seed(PERMIT_SEEDS, 'AHS-005'), code: 'AAB-01', company_id: 'aab', source_code: null, name: 'งานเชื่อม' };
  const c = ctx({ company: 'aab', templates: [own] });
  assert.deepEqual(draftTemplates(filled(), c), []); assert.ok(labels(filled(), c).includes('ลักษณะงาน')); assert.deepEqual(paperOnly(c), []);
  assert.deepEqual(draftTemplates(filled({ codes: ['AAB-01'] }), c).map(t => t.code), ['AAB-01']);
  assert.ok(labels(filled({ codes: ['AAB-01'] }), c).includes('อันตรายและมาตรการควบคุม'), 'asked as text when there is no tick form to take it from');
});
