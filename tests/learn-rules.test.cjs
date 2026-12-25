// E-Learning: the pure rules (quiz drawing and grading, lesson gating, video position, input validation).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

process.env.TOOLS_SESSION_SECRET = 'learn-test-session-secret';
const root = path.join(__dirname, '..');
const cache = new Map();
function load(relative) {
  const file = path.join(root, relative);
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} }; cache.set(file, module.exports);
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const requireLocal = specifier => {
    if (specifier === '@/lib/supabase') return { getSupabaseServer: () => { throw new Error('no database in this test'); } };
    if (specifier.startsWith('@/')) return load(`src/${specifier.slice(2)}.ts`);
    if (specifier.startsWith('./')) return load(path.relative(root, path.join(path.dirname(file), specifier + '.ts')));
    return require(specifier);
  };
  new Function('require', 'module', 'exports', output)(requireLocal, module, module.exports);
  cache.set(file, module.exports);
  return module.exports;
}
const grading = load('src/lib/learn/grading.ts');
const media = load('src/lib/learn/media.ts');
const validation = load('src/lib/learn/validation.ts');
const access = load('src/lib/learn/access.ts');

const COURSE = '11111111-1111-4111-8111-111111111111';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function question(n, correct, { type = 'single', points = 1, active = true, total = 4 } = {}) {
  return {
    id: uid(n), course_id: COURSE, position: n, type, prompt: `Q${n}`, image_path: null, explanation: `because ${n}`, points, is_active: active,
    options: Array.from({ length: total }, (_, i) => ({ id: uid(n * 100 + i), question_id: uid(n), position: i, label: `Q${n} option ${i}`, is_correct: correct.includes(i) })),
  };
}
const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

test('a question is asked only when it can be answered', () => {
  assert.equal(grading.isUsableQuestion(question(1, [0])), true);
  assert.equal(grading.isUsableQuestion(question(1, [])), false, 'no correct option');
  assert.equal(grading.isUsableQuestion(question(1, [0, 1])), false, 'single choice with two correct options');
  assert.equal(grading.isUsableQuestion(question(1, [0, 1], { type: 'multi' })), true);
  assert.equal(grading.isUsableQuestion(question(1, [0], { total: 1 })), false, 'one option only');
  assert.equal(grading.isUsableQuestion(question(1, [0], { active: false })), false, 'switched off');
});

test('a sitting draws the asked number of usable questions, in the author order', () => {
  const bank = [question(5, [0]), question(1, [1]), question(3, []), question(2, [2]), question(4, [0], { active: false }), question(6, [3])];
  assert.deepEqual(grading.pickQuestions(bank, null).map(q => q.position), [1, 2, 5, 6]);
  assert.deepEqual(grading.pickQuestions(bank, 10).map(q => q.position), [1, 2, 5, 6], 'asking for more than there are gives them all');
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const drawn = grading.pickQuestions(bank, 2, seeded(seed)).map(q => q.position);
    assert.equal(drawn.length, 2);
    assert.deepEqual(drawn, [...drawn].sort((a, b) => a - b));
    assert.ok(drawn.every(p => [1, 2, 5, 6].includes(p)));
    seen.add(drawn.join(','));
  }
  assert.ok(seen.size > 1, 'different sittings get different questions');
});

test('option order keeps every option exactly once', () => {
  const q = question(1, [0]);
  assert.deepEqual(grading.optionOrder(q, false), q.options.map(o => o.id));
  assert.deepEqual([...grading.optionOrder(q, true, seeded(7))].sort(), q.options.map(o => o.id).sort());
});

test('grading: points only for exactly the correct options', () => {
  const single = question(1, [2]); const multi = question(2, [0, 3], { type: 'multi', points: 2 }); const skipped = question(3, [1]);
  const answers = { [single.id]: [single.options[2].id], [multi.id]: [multi.options[0].id, multi.options[3].id] };
  const result = grading.gradeAttempt([single, multi, skipped], {}, answers);
  assert.deepEqual([result.score, result.max_score, result.percent], [3, 4, 75]);
  assert.deepEqual(result.detail.map(d => d.correct), [true, true, false]);
  assert.equal(result.detail[2].options.some(o => o.selected), false, 'an unanswered question has nothing selected');

  const partial = grading.gradeAttempt([multi], {}, { [multi.id]: [multi.options[0].id] });
  assert.equal(partial.score, 0, 'one of two correct options is not correct');
  const extra = grading.gradeAttempt([multi], {}, { [multi.id]: multi.options.map(o => o.id) });
  assert.equal(extra.score, 0, 'ticking everything is not correct');
  const twoOnSingle = grading.gradeAttempt([single], {}, { [single.id]: [single.options[2].id, single.options[0].id] });
  assert.equal(twoOnSingle.score, 0, 'two answers to a single-choice question earn nothing');
  const foreign = grading.gradeAttempt([single], {}, { [single.id]: [single.options[2].id, uid(999999)] });
  assert.equal(foreign.score, 1, 'an id that is not an option of the question is ignored');
});

test('grading keeps the option order of the sitting in the stored snapshot', () => {
  const q = question(1, [0]);
  const order = { [q.id]: [q.options[3].id, q.options[1].id, q.options[0].id, q.options[2].id] };
  const result = grading.gradeAttempt([q], order, { [q.id]: [q.options[0].id] });
  assert.deepEqual(result.detail[0].options.map(o => o.id), order[q.id]);
  assert.deepEqual(result.detail[0].options.map(o => o.selected), [false, false, true, false]);
});

test('pass mark: exact comparison, percent shown rounded down', () => {
  assert.equal(grading.percentOf(2, 3), 66);
  assert.equal(grading.isPass(4, 5, 80), true);
  assert.equal(grading.isPass(79, 100, 80), false);
  assert.equal(grading.isPass(199, 250, 80), false, '79.6% does not pass 80%');
  assert.equal(grading.percentOf(199, 250), 79, 'and is not shown as 80%');
  assert.equal(grading.isPass(0, 0, 1), false, 'a quiz with no points cannot be passed');
});

test('what the learner sees after a sitting follows the reveal setting', () => {
  const q = question(1, [2]);
  const { detail } = grading.gradeAttempt([q], {}, { [q.id]: [q.options[0].id] });
  assert.deepEqual(grading.reviewFor(detail, 'none'), []);
  const wrong = grading.reviewFor(detail, 'wrong');
  assert.deepEqual(wrong, [{ prompt: 'Q1', correct: false, selected: ['Q1 option 0'] }]);
  assert.equal(JSON.stringify(wrong).includes('option 2'), false, 'the correct answer is not sent');
  assert.equal(JSON.stringify(wrong).includes('because'), false, 'nor the explanation');
  const full = grading.reviewFor(detail, 'full');
  assert.deepEqual(full[0].answers, ['Q1 option 2']);
  assert.equal(full[0].explanation, 'because 1');
});

test('attempt limit: unlimited stays unlimited, granted sittings add to the limit', () => {
  assert.equal(grading.attemptsAllowed(null, 3), null);
  assert.equal(grading.attemptsAllowed(2, 0), 2);
  assert.equal(grading.attemptsAllowed(2, 3), 5);
});

test('sequential course: a lesson opens after every required lesson before it', () => {
  const lessons = [{ id: 'a', position: 0, required: true }, { id: 'b', position: 1, required: false }, { id: 'c', position: 2, required: true }, { id: 'd', position: 3, required: true }];
  const states = done => Object.fromEntries(grading.lessonStates(lessons, new Set(done), true));
  assert.deepEqual(states([]), { a: 'open', b: 'locked', c: 'locked', d: 'locked' });
  assert.deepEqual(states(['a']), { a: 'completed', b: 'open', c: 'open', d: 'locked' }, 'an optional lesson does not block the next one');
  assert.deepEqual(states(['a', 'c']), { a: 'completed', b: 'open', c: 'completed', d: 'open' });
  assert.deepEqual(Object.fromEntries(grading.lessonStates(lessons, new Set(), false)), { a: 'open', b: 'open', c: 'open', d: 'open' });
});

test('a course is passed when every required lesson is done', () => {
  const lessons = [{ id: 'a', position: 0, required: true }, { id: 'b', position: 1, required: false }, { id: 'c', position: 2, required: true }];
  assert.equal(grading.courseComplete(lessons, new Set(['a'])), false);
  assert.equal(grading.courseComplete(lessons, new Set(['a', 'c'])), true);
  assert.equal(grading.courseComplete([], new Set()), false);
  assert.equal(grading.percentDone(lessons, new Set(['a'])), 50);
});

test('video: done at 90 % of its length', () => {
  assert.equal(grading.videoDone(539, 600), false);
  assert.equal(grading.videoDone(540, 600), true);
  assert.equal(grading.videoDone(100, 0), false);
});

test('video position cannot run ahead of the clock', () => {
  assert.equal(grading.acceptedPosition(100, 130, 30, 600), 130, 'normal playback');
  assert.equal(grading.acceptedPosition(100, 160, 30, 600), 160, 'double speed');
  assert.equal(grading.acceptedPosition(100, 590, 30, 600), 175, 'a jump is cut to what the time allows');
  assert.equal(grading.acceptedPosition(0, 600, 0, 600), 15, 'a first call claiming the whole video');
  assert.equal(grading.acceptedPosition(300, 120, 30, 600), 300, 'rewinding does not lose progress');
  assert.equal(grading.acceptedPosition(590, 9999, 3600, 600), 600, 'never past the end');
  assert.equal(grading.acceptedPosition(100, Number.NaN, 30, 600), 100);
});

test('result validity', () => {
  assert.equal(grading.addMonths('2026-12-11T03:00:00.000Z', 12), '2027-12-11T03:00:00.000Z');
  assert.equal(grading.addMonths('2026-01-31T00:00:00.000Z', 1), '2026-02-28T00:00:00.000Z');
  assert.equal(grading.isExpired(null), false);
  assert.equal(grading.isExpired('2026-01-01T00:00:00Z', Date.parse('2026-06-01T00:00:00Z')), true);
  assert.equal(grading.isExpired('2027-01-01T00:00:00Z', Date.parse('2026-06-01T00:00:00Z')), false);
});

test('YouTube links', () => {
  for (const link of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ?t=10', 'youtube.com/embed/dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ', 'dQw4w9WgXcQ'])
    assert.equal(media.youtubeId(link), 'dQw4w9WgXcQ', link);
  for (const link of ['', 'https://vimeo.com/123456', 'https://www.youtube.com/watch?v=short', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)'])
    assert.equal(media.youtubeId(link), null, link);
});

test('video length text', () => {
  assert.equal(media.parseDuration('2:05'), 125);
  assert.equal(media.parseDuration('1:02:05'), 3725);
  assert.equal(media.parseDuration('90'), 90);
  for (const bad of ['', 'abc', '1:75', '0', '-5', '25:00:00']) assert.equal(media.parseDuration(bad), null, bad);
  assert.equal(media.formatDuration(125), '2:05');
  assert.equal(media.formatDuration(0), '0:00', 'nothing watched yet is a length, not unknown');
  assert.equal(media.formatDuration(null), '–');
  assert.equal(media.formatDuration(3725), '1:02:05');
  assert.deepEqual(media.bodyImagePaths('a ![x](img:courses/1/abc.png) b ![y](img:courses/1/abc.png) ![z](https://x/y.png)'), ['courses/1/abc.png']);
  assert.equal(media.courseMinutes([{ type: 'video', duration_sec: 600, min_seconds: 0 }, { type: 'reading', duration_sec: null, min_seconds: 90 }, { type: 'quiz', duration_sec: null, min_seconds: 0 }]), 12);
});

test('course settings: defaults, limits and the cover path', () => {
  const made = validation.courseInput({ title: '  การทำงานในที่อับอากาศ ' }, null);
  assert.deepEqual([made.title, made.pass_percent, made.audience, made.reveal, made.max_attempts, made.cover_path], ['การทำงานในที่อับอากาศ', 80, ['account'], 'wrong', null, null]);
  assert.throws(() => validation.courseInput({ title: '' }, null), /ชื่อหลักสูตร/);
  assert.throws(() => validation.courseInput({ title: 'x', pass_percent: 0 }, null), /เกณฑ์ผ่าน/);
  assert.throws(() => validation.courseInput({ title: 'x', audience: ['nobody'] }, null), /กลุ่มผู้เรียน/);
  const cover = `courses/${COURSE}/${'a'.repeat(24)}.webp`;
  assert.equal(validation.courseInput({ title: 'x', cover_path: cover }, COURSE).cover_path, cover);
  assert.throws(() => validation.courseInput({ title: 'x', cover_path: cover.replace(COURSE, uid(5)) }, COURSE), /รูปปก/, 'a file of another course');
  assert.throws(() => validation.courseInput({ title: 'x', cover_path: `courses/${COURSE}/../secret.webp` }, COURSE), /รูปปก/);
});

test('lessons: each type keeps only its own fields', () => {
  const video = validation.lessonInput({ type: 'video', title: 'ดูวิดีโอ', video_provider: 'youtube', video_ref: 'https://youtu.be/dQw4w9WgXcQ', duration_sec: 300, body: 'ignored' }, COURSE);
  assert.deepEqual([video.video_ref, video.duration_sec, video.body], ['dQw4w9WgXcQ', 300, '']);
  assert.throws(() => validation.lessonInput({ type: 'video', title: 'x', video_provider: 'youtube', video_ref: 'https://example.com/v' }, COURSE), /YouTube/);
  assert.throws(() => validation.lessonInput({ type: 'video', title: 'x', video_provider: 'storage', video_ref: `courses/${uid(9)}/${'b'.repeat(24)}.mp4` }, COURSE), /ไฟล์วิดีโอ/);
  const reading = validation.lessonInput({ type: 'reading', title: 'อ่าน', body: 'เนื้อหา', min_seconds: 60 }, COURSE);
  assert.deepEqual([reading.body, reading.min_seconds, reading.video_ref], ['เนื้อหา', 60, null]);
  assert.throws(() => validation.lessonInput({ type: 'reading', title: 'x', body: `![a](img:courses/${uid(9)}/${'c'.repeat(24)}.png)` }, COURSE), /รูปในเนื้อหา/);
  assert.throws(() => validation.lessonInput({ type: 'slides', title: 'x' }, COURSE), /ชนิดบทเรียน/);
});

test('questions: the correct answer must be set and fit the type', () => {
  const ok = validation.questionInput({ prompt: 'ข้อใดถูก', options: [{ label: 'ก', is_correct: true }, { label: 'ข' }] }, COURSE);
  assert.deepEqual([ok.type, ok.points, ok.options.map(o => o.is_correct)], ['single', 1, [true, false]]);
  assert.throws(() => validation.questionInput({ prompt: 'x', options: [{ label: 'ก' }, { label: 'ข' }] }, COURSE), /คำตอบที่ถูก/);
  assert.throws(() => validation.questionInput({ prompt: 'x', options: [{ label: 'ก', is_correct: true }, { label: 'ข', is_correct: true }] }, COURSE), /คำตอบเดียว/);
  assert.throws(() => validation.questionInput({ prompt: 'x', options: [{ label: 'ก', is_correct: true }] }, COURSE), /ตัวเลือก 2/);
  assert.throws(() => validation.questionInput({ prompt: 'x', options: [{ label: 'ก', is_correct: true }, { label: 'ก' }] }, COURSE), /ซ้ำ/);
  assert.equal(validation.questionInput({ prompt: 'x', type: 'multi', options: [{ label: 'ก', is_correct: true }, { label: 'ข', is_correct: true }] }, COURSE).type, 'multi');
});

test('answers from the browser: malformed parts are dropped', () => {
  const out = validation.answersInput({ [uid(1)]: [uid(101), uid(101), 'x', 5], 'not-an-id': [uid(1)], [uid(2)]: 'oops' });
  assert.deepEqual(out, { [uid(1)]: [uid(101)] });
  assert.throws(() => validation.answersInput(null), /ไม่ถูกต้อง/);
});

test('who may do what', () => {
  const actor = (accountTable, username, companyId, extra = {}) => ({ accountTable, username, companyId, isAdmin: accountTable === 'admin_accounts', row: {}, ...extra });
  assert.equal(access.isSharedLogin(actor('company_users', 'AMT', 'amt')), true);
  assert.equal(access.isSharedLogin(actor('company_users', 'somchai', 'amt')), false);
  assert.equal(access.isSharedLogin(actor('tools_users', 'amt', 'amt')), false);
  assert.equal(access.isLearnManager(actor('company_users', 'amt', 'amt')), false, 'a shared login makes no courses');
  assert.equal(access.isLearnManager(actor('company_users', 'somchai', 'amt')), true);
  assert.equal(access.isLearnManager(actor('tools_users', 'she1', 'amt')), true);
  assert.equal(access.isLearnManager(actor('admin_accounts', 'root', 'admin')), true);
  const she = actor('tools_users', 'she1', 'amt');
  assert.equal(access.canManageCourse(she, { company_id: 'amt' }), true);
  assert.equal(access.canManageCourse(she, { company_id: 'aab' }), false, 'another company');
  assert.equal(access.canManageCourse(she, { company_id: 'all' }), false, 'central courses are for Tools admins');
  assert.equal(access.canManageCourse(actor('admin_accounts', 'root', 'admin'), { company_id: 'all' }), true);
  assert.equal(access.canManageCourse({ isAdmin: false, companyId: 'all' }, { company_id: 'all' }), false, 'a company literally named all gains nothing');
});
