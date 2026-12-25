// Rules of the chemical register (src/lib/chemical/register.ts). All substances here are made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file);
const R = require('../src/lib/chemical/register.ts');
const { STORAGE_CLASS_ORDER, STORAGE_CLASS_SHORT, compat } = require('../src/lib/chemical/storage-classes.ts');
const { H_STATEMENTS, P_STATEMENTS } = require('../src/lib/chemical/ghs.ts');
const { labelProblems, labelDraft } = require('../src/lib/chemical/label.ts');

let n = 0;
const substance = over => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, company_id: 'amt', document_code: null, name: `สาร ${n}`, chemical_name: null, cas_no: null, un_no: null, supplier: 'ACME Chemicals Co., Ltd.',
  usage_purpose: null, physical_state: 'liquid', ghs_pictograms: [], signal_word: 'None', h_codes: [], p_codes: [], flash_point_c: null, storage_class: '12', storage_class_suggested: null,
  storage_area_id: null, storage_location: null, quantity: null, unit: null, sds_url: 'https://example.com/a.pdf', sds_file_path: null, sds_revision_date: '2024-05-20', is_demo: false, components: [],
  created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', chem_storage_areas: null, ...over,
});
const row = over => R.toRegisterRow(substance(over));
const lacking = (gap, rows) => { const codes = R.countCodes(rows); return rows.filter(r => R.lacks(gap, r, codes)).map(r => r.name); };

test('a register row keeps what the list needs and leaves the long text and the SDS address on the server', () => {
  const r = row({ name: 'Thinner X', document_code: '  SDS-1 ', first_aid: { eye: 'ล้างตา' }, sds_file_path: 'amt/private.pdf', components: [{ name: 'Toluene', cas_no: '108-88-3', cas_status: 'specified', concentration_text: '10 - 20', concentration_basis: 'w/w', source_page: '2' }], chem_storage_areas: { id: 'a', name: 'ห้อง A' } });
  assert.equal(r.document_code, 'SDS-1');
  assert.equal(r.has_sds, true);
  assert.equal(r.area_name, 'ห้อง A');
  assert.deepEqual(r.parts, [['Toluene', '108-88-3', '10 - 20 % w/w']]);
  const sent = JSON.stringify(r);
  for (const secret of ['private.pdf', 'example.com', 'ล้างตา', 'p_codes']) assert.equal(sent.includes(secret), false, secret);
});

test('concentration is joined to its basis only where the SDS stated one', () => {
  const c = (concentration_text, concentration_basis) => R.concentrationText({ concentration_text, concentration_basis });
  assert.equal(c('30-60', 'w/w'), '30-60 % w/w');
  assert.equal(c('< 5 %', 'v/v'), '< 5 % v/v');
  assert.equal(c('30-60', 'unspecified'), '30-60');
  assert.equal(c('ไม่เปิดเผย', 'w/w'), 'ไม่เปิดเผย');
  assert.equal(c(null, 'w/w'), '');
});

test('SDS dates: shown in the Buddhist era, impossible years are flagged and can be put right', () => {
  const today = new Date('2026-12-25T00:00:00Z');
  assert.equal(R.sdsDateProblem(null), 'missing');
  assert.equal(R.sdsDateProblem('2024-02-31'), 'missing');
  assert.equal(R.sdsDateProblem('2559-11-21', today), 'year');
  assert.equal(R.sdsDateProblem('1949-12-31', today), 'year');
  assert.equal(R.sdsDateProblem('2027-01-01', today), '');
  assert.equal(R.sdsDateProblem('2028-01-01', today), 'year');
  assert.deepEqual(R.sdsDateLabel('2023-08-20'), { problem: '', text: 'ส.ค. 2566' });
  assert.equal(R.sdsDateLabel('2023-08-20', true).text, '20 ส.ค. 2566');
  assert.equal(R.sdsDateLabel('2559-11-21').text, 'ปี 2559 ผิด');
  assert.equal(R.fromBuddhistYear('2559-11-21'), '2016-11-21');
  assert.equal(R.fromBuddhistYear('2016-11-21'), '');
  assert.equal(R.bangkokDay('2026-12-24T18:30:00Z'), '2026-12-25');
});

test('search covers codes, CAS, UN and ingredients, and says which ingredient matched', () => {
  const thinner = row({ name: 'Thinner X', un_no: '1263', components: [{ name: 'Toluene', cas_no: '108-88-3', cas_status: 'specified', concentration_text: '10 - 20 %', concentration_basis: 'w/w', source_page: null }] });
  const finds = q => R.searchWords(q).every(w => R.searchText(thinner).includes(w));
  for (const q of ['thinner', 'UN 1263', 'Toluene', '108-88-3', 'acme', 'toluene thinner', '  ']) assert.equal(finds(q), true, q);
  for (const q of ['acetone', 'thinner acetone']) assert.equal(finds(q), false, q);
  assert.equal(R.searchWords('น้ำ')[0], R.searchWords('นํ้า')[0], 'both spellings of sara am');
  assert.equal(R.matchReason(thinner, 'thinner toluene'), 'มี Toluene 10 - 20 % w/w');
  assert.equal(R.matchReason(thinner, 'toluene'), 'มี Toluene 10 - 20 % w/w');
  assert.equal(R.matchReason(thinner, '108-88'), 'มี Toluene 10 - 20 % w/w');
  assert.equal(R.matchReason(thinner, 'Thinner'), '');
  assert.equal(R.matchReason(thinner, ''), '');
});

test('pictograms combine as "has all of these"; "no pictogram" stands alone', () => {
  const r = { ghs_pictograms: ['GHS02', 'GHS07'] };
  assert.equal(R.matchesGhs(r, '2'), true);
  assert.equal(R.matchesGhs(r, '27'), true);
  assert.equal(R.matchesGhs(r, '25'), false);
  assert.equal(R.matchesGhs({ ghs_pictograms: [] }, '0'), true);
  assert.equal(R.toggleGhs('', '7'), '7');
  assert.equal(R.toggleGhs('7', '2'), '27');
  assert.equal(R.toggleGhs('27', '7'), '2');
  assert.equal(R.toggleGhs('27', '0'), '0');
  assert.equal(R.toggleGhs('0', '5'), '5');
});

test('sorting: natural numbers, blanks last in both directions, classes in the order of the manual', () => {
  const rows = [row({ name: 'c', document_code: 'SDS-10', storage_class: '10' }), row({ name: 'a', document_code: null, storage_class: null, sds_revision_date: null }), row({ name: 'b', document_code: 'SDS-9', storage_class: '3A' })];
  assert.deepEqual(R.sortRows(rows, 'code', false).map(r => r.name), ['b', 'c', 'a']);
  assert.deepEqual(R.sortRows(rows, 'code', true).map(r => r.name), ['c', 'b', 'a']);
  assert.deepEqual(R.sortRows(rows, 'class', false).map(r => r.name), ['b', 'c', 'a']);
  assert.equal(R.sortRows(rows, 'date', true).at(-1).name, 'a');
});

test('what is missing: each gap finds exactly the records that need it', () => {
  const rows = [
    row({ name: 'ครบ', document_code: 'A-1', storage_area_id: 'x', quantity: 0 }),
    row({ name: 'ไม่มี SDS', document_code: 'A-2', sds_url: null, sds_revision_date: null }),
    row({ name: 'ไม่มีคำสัญญาณ', document_code: 'A-3', signal_word: null }),
    row({ name: 'คำสัญญาณไม่พอ', document_code: 'A-4', signal_word: 'Warning', h_codes: ['H225'] }),
    row({ name: 'ไม่มีรหัส H', document_code: 'A-5', signal_word: 'Warning', ghs_pictograms: ['GHS07'] }),
    row({ name: 'ปีผิด', document_code: 'A-6', sds_revision_date: '2559-01-01' }),
    row({ name: 'รหัสซ้ำ 1', document_code: 'a-7' }), row({ name: 'รหัสซ้ำ 2', document_code: 'A-7' }), row({ name: 'ไม่มีรหัส' }),
    row({ name: 'บริษัทอื่นใช้รหัสเดียวกัน', document_code: 'A-1', company_id: 'aab' }),
    row({ name: 'ไม่มีผู้ผลิต', document_code: 'A-8', supplier: ' ' }),
    row({ name: 'ไม่มีประเภท', document_code: 'A-9', storage_class: null }),
  ];
  assert.deepEqual(lacking('sds', rows), ['ไม่มี SDS']);
  assert.deepEqual(lacking('sig', rows), ['ไม่มีคำสัญญาณ', 'คำสัญญาณไม่พอ']);
  assert.deepEqual(lacking('h', rows), ['ไม่มีรหัส H']);
  assert.deepEqual(lacking('date', rows), ['ปีผิด']); // no SDS at all is told by the SDS gap, not twice
  assert.deepEqual(lacking('code', rows), ['รหัสซ้ำ 1', 'รหัสซ้ำ 2', 'ไม่มีรหัส']);
  assert.deepEqual(lacking('sup', rows), ['ไม่มีผู้ผลิต']);
  assert.deepEqual(lacking('cls', rows), ['ไม่มีประเภท']);
  assert.equal(lacking('area', rows).includes('ครบ'), false);
  assert.equal(lacking('qty', rows).includes('ครบ'), false, 'zero is a quantity');
});

test('the label rule of the list is the rule of the label page', () => {
  const cases = [
    { signal_word: 'Danger', h_codes: ['H225'], ghs_pictograms: ['GHS02'], p_codes: ['P210'] }, { signal_word: 'Warning', h_codes: ['H225'] }, { signal_word: null }, { signal_word: 'Danger' },
    { supplier: null }, { signal_word: 'Danger', h_codes: ['H225'], p_codes: ['P501', 'P378'] }, { signal_word: 'Danger', h_codes: ['H999'] },
  ];
  for (const c of cases) { const s = substance(c); assert.equal(R.toRegisterRow(s).label_ready, labelProblems(labelDraft(s)).length === 0, JSON.stringify(c)); }
  assert.equal(R.labelBlock(row(cases[0])), '');
  assert.equal(R.labelBlock(row({ signal_word: null, supplier: null, ghs_pictograms: ['GHS02'] })), 'ยังพิมพ์ฉลากไม่ได้ ขาดคำสัญญาณ, รหัส H และชื่อผู้ผลิต');
  assert.match(R.labelBlock(row(cases[1])), /H225 ต้องใช้คู่กับคำสัญญาณ อันตราย/);
  assert.match(R.labelBlock(row(cases[5])), /หน้าฉลาก/);
});

test('hazard lines: most severe first, combined codes translated, unknown codes said to be unknown', () => {
  const lines = R.hazardLines({ h_codes: ['H335', 'h225', 'H302+H312', 'H999', 'H335'] });
  assert.deepEqual(lines.map(l => l.code), ['H225', 'H302+H312', 'H335', 'H999']);
  assert.equal(lines[1].text, `${H_STATEMENTS.H302} และ ${H_STATEMENTS.H312}`);
  assert.match(lines[3].text, /ไม่มีรหัสนี้/);
  assert.deepEqual(R.hazardLines({ h_codes: [] }, ['Flammable liquid Cat. 2', ' ']), [{ code: '', text: 'Flammable liquid Cat. 2' }]);
});

test('typed H codes, next document code, default unit, one spelling per name', () => {
  assert.deepEqual(R.parseHazardCodes('h225, H319 H225/euh066 H360fd'), ['H225', 'H319', 'EUH066', 'H360FD']);
  assert.equal(R.parseHazardCodes('ไวไฟ 225'), null);
  const rows = ['SDS-AMT-008', 'SDS-AMT-012', 'OLD-99', 'x'].map(document_code => row({ document_code }));
  assert.equal(R.nextDocumentCode(rows, 'amt'), 'SDS-AMT-013');
  assert.equal(R.nextDocumentCode(rows, 'aab'), '');
  assert.equal(R.defaultUnit({ unit: null, physical_state: 'solid' }), 'กิโลกรัม');
  assert.equal(R.defaultUnit({ unit: 'ถัง', physical_state: 'liquid' }), 'ถัง');
  assert.equal(R.sameName(' ห้อง  A', 'ห้อง a '), true);
  assert.equal(R.sameName('ห้อง A', 'ห้อง B'), false);
  assert.equal(R.quantityText({ quantity: 0, unit: 'ลิตร' }), '0 ลิตร');
  assert.equal(R.quantityText({ quantity: null, unit: 'ลิตร' }), '');
});

test('storage clashes: few sentences, the worst class first, and the table of the manual decides', () => {
  const group = [...Array(3)].map(() => row({ storage_class: '3A' })).concat([row({ storage_class: '5.2' }), row({ storage_class: '8B' }), row({ storage_class: null })]);
  const clashes = R.findClashes(group);
  for (const c of clashes) for (const other of c.against) assert.equal(compat(c.code, other.code), '-');
  const told = new Set(clashes.flatMap(c => c.against.map(o => [c.code, o.code].sort().join('|'))));
  for (const [i, a] of ['3A', '5.2', '8B'].entries()) for (const b of ['3A', '5.2', '8B'].slice(i + 1)) assert.equal(told.has([a, b].sort().join('|')), compat(a, b) === '-', `${a} ${b}`);
  assert.equal(clashes[0].code, '5.2');
  assert.deepEqual(R.findClashes([row({ storage_class: '12' }), row({ storage_class: '13' })]), []);
  assert.equal(R.sharedConditions([row({ storage_class: '3A' }), row({ storage_class: '8B' })]).pairs, 1);
  // Two of one class: the manual's diagonal refers some classes to their own rules (3A), others are simply allowed (12).
  assert.deepEqual(R.ownRules([row({ storage_class: '3A' }), row({ storage_class: '3A' }), row({ storage_class: '12' }), row({ storage_class: '12' }), row({ storage_class: '5.2' })]), ['3A']);
});

test('storage partners and conflicts inside one area', () => {
  const me = row({ storage_class: '3A', storage_area_id: 'room' });
  const others = [row({ name: 'เปอร์ออกไซด์', storage_class: '5.2', storage_area_id: 'room' }), row({ storage_class: '5.2', storage_area_id: 'elsewhere' }), row({ storage_class: '10', storage_area_id: 'room' })];
  const { no, conditional } = R.storagePartners('3A', others);
  assert.deepEqual(no.map(c => [c.code, c.rows.length]), [['5.2', 2]]);
  assert.equal(conditional.some(c => c.code === '10'), false);
  assert.deepEqual(R.areaConflicts(me, [me, ...others]).map(r => r.name), ['เปอร์ออกไซด์']);
  assert.deepEqual(R.storagePartners(null, others), { no: [], conditional: [] });
});

test('a missing timestamp leaves the line out instead of breaking the panel', () => {
  assert.equal(R.bangkokDay('2026-10-14T18:30:00Z'), '2026-10-15'); // past midnight in Thailand
  for (const value of ['', null, undefined, 'soon']) assert.equal(R.bangkokDay(value), '');
});

test('first aid: warns only where the SDS really asks for vomiting and the substance can injure again', () => {
  const flammable = { storage_class: '3A', ghs_pictograms: ['GHS02'], h_codes: [] }, mild = { storage_class: '12', ghs_pictograms: ['GHS07'], h_codes: ['H319'] };
  const told = ['ทำให้ผู้ป่วยอาเจียนและนำส่งแพทย์', 'ดื่มน้ำมาก ๆ กระตุ้นให้เกิดการอาเจียน', 'Induce vomiting immediately', 'ทําใหอาเจียน แลวพบแพทย',
    // forbids something else in the same breath: the instruction to vomit still stands
    'ห้ามให้สิ่งใดทางปากแก่ผู้หมดสติ ทำให้อาเจียน', 'กระตุ้นให้อาเจียน ห้ามนำสิ่งใดเข้าปากหากหมดสติ', 'ทำให้อาเจียน แล้วปรึกษาแพทย์', 'Do not give fluids to an unconscious person. Induce vomiting.'];
  for (const text of told) assert.equal(R.vomitWarning(text, flammable), true, text);
  const notTold = ['ห้ามทำให้อาเจียน', 'ห้าม ทำให้อาเจียน', 'อย่าทำให้อาเจียน', 'ห้ามพยายามทำให้อาเจียน', 'ไม่ควรดื่มน้ำหรือทำให้อาเจียน', 'ห้ามให้ดื่มน้ำ ห้ามทำให้อาเจียน', 'หามทําใหอาเจียน', 'ปรึกษาแพทย์ว่าควรทำให้อาเจียนหรือไม่',
    'ปรึกษาแพทย์เรื่องการทำให้อาเจียน', 'อาจทำให้คลื่นไส้อาเจียน ให้ดื่มน้ำ', 'อาจทำให้อาเจียน', 'Do NOT induce vomiting', 'Never attempt to induce vomiting', 'ถ้าอาเจียนให้ก้มศีรษะลง', 'บ้วนปาก', '', null];
  for (const text of notTold) assert.equal(R.vomitWarning(text, flammable), false, String(text));
  // Only where a second passage does harm: flammable, corrosive, or fatal in the airways (P331 belongs to H304 and H314).
  assert.equal(R.vomitWarning(told[0], mild), false);
  assert.equal(R.vomitWarning(told[0], { storage_class: null, ghs_pictograms: ['GHS05'], h_codes: [] }), true);
  assert.equal(R.vomitWarning(told[0], { storage_class: '10', ghs_pictograms: ['GHS08'], h_codes: ['H304'] }), true);
});

test('short supplier names drop the address and the legal form', () => {
  assert.equal(R.shortSupplier('บริษัท ตัวอย่างเคมี (ประเทศไทย) จำกัด 99 หมู่ 5 ถนนทดสอบ'), 'ตัวอย่างเคมี (ประเทศไทย)');
  assert.equal(R.shortSupplier('Example Coatings (Thailand) Co., Ltd., 12 Test Rd.'), 'Example Coatings (Thailand)');
  assert.equal(R.shortSupplier('The Example Company of Thailand Ltd, Bangkok'), 'The Example Company of Thailand');
  assert.equal(R.shortSupplier('EXAMPLE CO., LTD.'), 'EXAMPLE');
  assert.equal(R.shortSupplier(null), '');
});

test('the address bar restores the view, ignores nonsense and keeps other parameters', () => {
  const view = R.readView(new URLSearchParams('company_id=amt&q=thinner&ghs=52&class=3A&gap=area&sort=date&desc=1&open=abc'));
  assert.deepEqual(view, { q: 'thinner', ghs: '25', cls: '3A', area: '', gap: 'area', sort: 'date', desc: true, open: 'abc', demo: false });
  const odd = R.readView(new URLSearchParams('ghs=x&class=99&gap=__proto__&sort=drop&desc=yes'));
  assert.deepEqual([odd.ghs, odd.cls, odd.gap, odd.sort, odd.desc], ['', '', '', 'code', false]);
  assert.equal(R.readView(new URLSearchParams('ghs=02')).ghs, '0');
  assert.equal(R.writeView('?company_id=amt&q=a&sort=date', { q: '', ghs: '2', sort: 'code' }), 'company_id=amt&ghs=2');
  assert.equal(R.writeView('company_id=amt', { desc: true, open: 'x' }), 'company_id=amt&desc=1&open=x');
});

test('dictionary: every storage class has a short name; added GHS wording is complete', () => {
  for (const code of STORAGE_CLASS_ORDER) assert.ok(STORAGE_CLASS_SHORT[code], code);
  for (const code of ['H303', 'H305', 'H313', 'H316', 'H320', 'H333', 'H401', 'H402', 'H350I', 'H360D', 'H360F', 'H360FD', 'H361D', 'H361F', 'H361FD']) assert.ok(H_STATEMENTS[code], code);
  for (const code of ['P203', 'P282', 'P283', 'P285', 'P306', 'P307', 'P308', 'P309', 'P315', 'P316', 'P317', 'P318', 'P319', 'P336', 'P341', 'P350', 'P354', 'P360', 'P364']) assert.ok(P_STATEMENTS[code] && !/…/.test(P_STATEMENTS[code]), code);
  // These depend on the product: the label page must ask for the supplier's words instead of printing a blank.
  for (const code of ['P320', 'P322']) assert.match(P_STATEMENTS[code], /…/);
});
