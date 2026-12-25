// E-Learning end to end through the real route handlers, against the local fixture (PGlite + PostgREST subset).
// Covers: who may make courses, publishing, the learner's path through lessons and the quiz, what the server
// refuses (skipping ahead, claiming a watched video, seeing answers), attempt limits, and who sees results.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { NextRequest, NextResponse } = require('next/server');
const { createClient } = require('@supabase/supabase-js');
const { startLearnFixture } = require('./learn-fixture.cjs');

const PORT = 4337;
process.env.TOOLS_SESSION_SECRET = 'learn-test-session-secret';
const root = path.join(__dirname, '..');
const client = createClient(`http://127.0.0.1:${PORT}`, 'local-test-service-secret', { auth: { persistSession: false } });
const cache = new Map();
function load(relative) {
  const file = path.join(root, relative);
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} }; cache.set(file, module.exports);
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const requireLocal = specifier => {
    if (specifier === '@/lib/supabase') return { getSupabaseServer: () => client };
    if (specifier === 'next/server') return { NextRequest, NextResponse };
    if (specifier.startsWith('@/')) return load(`src/${specifier.slice(2)}.ts`);
    if (specifier.startsWith('./')) return load(path.relative(root, path.join(path.dirname(file), specifier + '.ts')));
    return require(specifier);
  };
  new Function('require', 'module', 'exports', output)(requireLocal, module, module.exports);
  cache.set(file, module.exports);
  return module.exports;
}
const session = load('src/lib/toolsSession.ts');
const routes = {
  courses: load('src/app/api/learn/manage/courses/route.ts'),
  course: load('src/app/api/learn/manage/courses/[id]/route.ts'),
  results: load('src/app/api/learn/manage/results/route.ts'),
  result: load('src/app/api/learn/manage/results/[id]/route.ts'),
  mine: load('src/app/api/learn/me/courses/route.ts'),
  my: load('src/app/api/learn/me/courses/[id]/route.ts'),
};

let fixture; const cookies = {};
before(async () => {
  fixture = await startLearnFixture(PORT);
  const tables = { admin: ['admin_accounts', 'audit-admin'], shared: ['company_users', 'amt'], somchai: ['company_users', 'somchai'], ppeOnly: ['company_users', 'ppe-only'], sheAmt: ['tools_users', 'she-amt'], sheAab: ['tools_users', 'she-aab'] };
  for (const [name, [table, username]] of Object.entries(tables)) {
    const row = (await fixture.db.query(`select * from ${table} where username = $1 order by created_at limit 1`, [username])).rows[0];
    assert.ok(row, `fixture account ${username}`);
    cookies[name] = `${session.TOOLS_COOKIE}=${session.issueToolsSession(row, table)}`;
  }
});
after(async () => { fixture?.server.close(); await fixture?.db.close(); });

async function call(handler, who, url, body, params) {
  const request = new NextRequest(`http://localhost${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { host: 'localhost', ...(who ? { cookie: cookies[who] } : {}), ...(body === undefined ? {} : { origin: 'http://localhost', 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await handler(request, { params: Promise.resolve(params || {}) });
  const json = await response.json().catch(() => null);
  return { status: response.status, data: json?.data, error: json?.error, raw: JSON.stringify(json) };
}
const manage = (who, id, body) => call(body === undefined ? routes.course.GET : routes.course.POST, who, `/api/learn/manage/courses/${id}`, body, { id });
const me = (who, id, body, query = '') => call(body === undefined ? routes.my.GET : routes.my.POST, who, `/api/learn/me/courses/${id}${query}`, body, { id });
const ok = (reply, label) => { assert.ok(reply.status < 300, `${label}: ${reply.status} ${reply.error || ''}`); return reply.data; };

async function buildCourse(who, { title, settings = {}, companyId } = {}) {
  const course = ok(await call(routes.courses.POST, who, '/api/learn/manage/courses', { title, ...(companyId ? { company_id: companyId } : {}) }), 'create');
  const id = course.id;
  if (Object.keys(settings).length) ok(await manage(who, id, { action: 'update', course: { title, ...settings } }), 'settings');
  ok(await manage(who, id, { action: 'lesson-save', lesson: { type: 'reading', title: 'อ่านกฎความปลอดภัย', body: '# กฎ\n\n- สวมหมวก\n- **ห้าม**วิ่ง' } }), 'reading');
  ok(await manage(who, id, { action: 'lesson-save', lesson: { type: 'video', title: 'ดูวิดีโอ', video_provider: 'youtube', video_ref: 'https://youtu.be/dQw4w9WgXcQ', duration_sec: 60 } }), 'video');
  ok(await manage(who, id, { action: 'lesson-save', lesson: { type: 'quiz', title: 'แบบทดสอบ' } }), 'quiz');
  const question = (prompt, type, options) => manage(who, id, { action: 'question-save', question: { prompt, type, options } });
  ok(await question('หมวกนิรภัยใช้เมื่อใด', 'single', [{ label: 'ทุกครั้งที่เข้าพื้นที่', is_correct: true }, { label: 'เมื่อหัวหน้าอยู่' }, { label: 'ไม่ต้องใช้' }]), 'q1');
  ok(await question('ข้อใดเป็น PPE', 'multi', [{ label: 'หมวกนิรภัย', is_correct: true }, { label: 'รองเท้านิรภัย', is_correct: true }, { label: 'โทรศัพท์' }]), 'q2');
  const detail = ok(await question('พบสิ่งผิดปกติควรทำอย่างไร', 'single', [{ label: 'แจ้งหัวหน้างาน', is_correct: true }, { label: 'เดินผ่านไป' }]), 'q3');
  return { id, detail };
}
const correctAnswers = detail => Object.fromEntries(detail.questions.map(q => [q.id, q.options.filter(o => o.is_correct).map(o => o.id)]));
const wrongAnswers = detail => Object.fromEntries(detail.questions.map(q => [q.id, [q.options.find(o => !o.is_correct).id]]));
/** Lets time pass for the server's clock without waiting: every progress row is moved into the past. */
const rewind = seconds => fixture.db.query(`update lrn_lesson_progress set updated_at = updated_at - ($1 || ' seconds')::interval, started_at = started_at - ($1 || ' seconds')::interval`, [String(seconds)]);

async function finishLessons(who, courseId) {
  const view = ok(await me(who, courseId, { action: 'start' }), 'start');
  const [reading, video, quiz] = view.lessons;
  ok(await me(who, courseId, undefined, `?lesson=${reading.id}`), 'open reading');
  ok(await me(who, courseId, { action: 'progress', lessonId: reading.id, complete: true }), 'finish reading');
  ok(await me(who, courseId, undefined, `?lesson=${video.id}`), 'open video');
  await rewind(120);
  const watched = ok(await me(who, courseId, { action: 'progress', lessonId: video.id, position: 60, spent: 60 }), 'watch video');
  assert.equal(watched.completed, true, 'the video counts as watched after its length has really passed');
  return { reading, video, quiz };
}

let central; let amtCourse;

test('only signed-in personal accounts with the module get in', async () => {
  assert.equal((await call(routes.mine.GET, null, '/api/learn/me/courses')).status, 401);
  const shared = await call(routes.mine.GET, 'shared', '/api/learn/me/courses');
  assert.equal(shared.status, 403); assert.match(shared.error, /บัญชีกลาง/);
  assert.equal((await call(routes.courses.GET, 'shared', '/api/learn/manage/courses')).status, 403);
  const restricted = await call(routes.mine.GET, 'ppeOnly', '/api/learn/me/courses');
  assert.equal(restricted.status, 403); assert.match(restricted.error, /E-Learning/);
});

test('an admin makes a central course; a company makes its own and cannot touch the central one', async () => {
  central = await buildCourse('admin', { title: 'การสอบสวนอุบัติเหตุเบื้องต้น', settings: { reveal: 'wrong' } });
  amtCourse = await buildCourse('sheAmt', { title: 'ระเบียบความปลอดภัย AMT', settings: { max_attempts: 1 } });
  assert.equal(central.detail.course.company_id, 'all');
  assert.equal(amtCourse.detail.course.company_id, 'amt');
  const smuggled = ok(await call(routes.courses.POST, 'sheAmt', '/api/learn/manage/courses', { title: 'ลองสร้างหลักสูตรกลาง', company_id: 'all' }), 'create');
  assert.equal(smuggled.company_id, 'amt', 'a company account always creates for its own company');
  assert.equal((await manage('sheAmt', central.id)).status, 403);
  assert.equal((await manage('sheAab', amtCourse.id)).status, 403);
  assert.equal((await manage('sheAab', amtCourse.id, { action: 'publish' })).status, 403);
  const listed = ok(await call(routes.courses.GET, 'sheAmt', '/api/learn/manage/courses'), 'list');
  assert.deepEqual(listed.map(c => c.company_id).filter((v, i, a) => a.indexOf(v) === i), ['amt'], 'a company sees only its own courses to manage');
  assert.equal(ok(await call(routes.courses.GET, 'admin', '/api/learn/manage/courses'), 'admin list').length, 3);
});

test('a course goes live only when a learner could finish it, and its content is locked while live', async () => {
  const empty = ok(await call(routes.courses.POST, 'admin', '/api/learn/manage/courses', { title: 'หลักสูตรเปล่า' }), 'create');
  const refused = await manage('admin', empty.id, { action: 'publish' });
  assert.equal(refused.status, 409); assert.match(refused.error, /ยังไม่มีบทเรียน/);
  ok(await manage('admin', empty.id, { action: 'lesson-save', lesson: { type: 'video', title: 'วิดีโอที่ยังไม่มีลิงก์' } }), 'lesson');
  ok(await manage('admin', empty.id, { action: 'lesson-save', lesson: { type: 'quiz', title: 'สอบ' } }), 'quiz');
  const second = await manage('admin', empty.id, { action: 'lesson-save', lesson: { type: 'quiz', title: 'สอบอีกชุด' } });
  assert.equal(second.status, 409); assert.match(second.error, /หนึ่งบท/);
  const problems = (await manage('admin', empty.id, { action: 'publish' })).error;
  assert.match(problems, /ยังไม่มีวิดีโอ/); assert.match(problems, /คลังข้อสอบยังไม่มีข้อที่ใช้ได้/);
  ok(await manage('admin', empty.id, { action: 'delete' }), 'delete draft');
  assert.equal((await manage('admin', empty.id)).status, 404);

  const live = ok(await manage('admin', central.id, { action: 'publish' }), 'publish');
  assert.deepEqual([live.course.status, live.course.version], ['published', 1]);
  const locked = await manage('admin', central.id, { action: 'lesson-save', lesson: { type: 'reading', title: 'แอบเพิ่ม', body: 'x' } });
  assert.equal(locked.status, 409); assert.match(locked.error, /ถอนเผยแพร่/);
  assert.equal((await manage('admin', central.id, { action: 'question-delete', questionId: central.detail.questions[0].id })).status, 409);
  assert.equal((await manage('admin', central.id, { action: 'delete' })).status, 409);
  ok(await manage('sheAmt', amtCourse.id, { action: 'publish' }), 'publish amt');
});

test('each learner sees the central courses and those of their own company', async () => {
  const titles = async who => ok(await call(routes.mine.GET, who, '/api/learn/me/courses'), 'mine').courses.map(c => c.title).sort();
  assert.deepEqual(await titles('sheAab'), ['การสอบสวนอุบัติเหตุเบื้องต้น']);
  assert.deepEqual(await titles('sheAmt'), ['การสอบสวนอุบัติเหตุเบื้องต้น', 'ระเบียบความปลอดภัย AMT']);
  assert.equal((await me('sheAab', amtCourse.id)).status, 404, 'another company\'s course does not exist for this learner');
  const learner = (await fixture.db.query("select * from lrn_learners where username = 'she-amt'")).rows[0];
  assert.equal(learner.kind, 'account'); assert.equal(learner.department, 'จป.วิชาชีพ');
  assert.ok(learner.personnel_id, 'linked to SHE Workforce by e-mail (case-insensitive, exactly one match)');
  assert.equal((await fixture.db.query("select personnel_id from lrn_learners where username = 'she-aab'")).rows[0].personnel_id, null);
});

test('lessons open in order, and the server decides when one is done', async () => {
  const view = ok(await me('sheAab', central.id, { action: 'start' }), 'start');
  assert.deepEqual(view.lessons.map(l => l.state), ['open', 'locked', 'locked']);
  const [reading, video, quiz] = view.lessons;
  const early = await me('sheAab', central.id, undefined, `?lesson=${video.id}`);
  assert.equal(early.status, 403); assert.match(early.error, /บทก่อนหน้า/);
  assert.equal((await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id })).status, 403, 'no quiz before the lessons');
  assert.equal((await me('sheAab', central.id, { action: 'progress', lessonId: video.id, position: 60 })).status, 403);

  const content = ok(await me('sheAab', central.id, undefined, `?lesson=${reading.id}`), 'open reading');
  assert.match(content.lesson.body, /สวมหมวก/);
  ok(await me('sheAab', central.id, { action: 'progress', lessonId: reading.id, complete: true }), 'finish reading');

  ok(await me('sheAab', central.id, undefined, `?lesson=${video.id}`), 'open video');
  const claimed = ok(await me('sheAab', central.id, { action: 'progress', lessonId: video.id, position: 60, spent: 60 }), 'claim');
  assert.equal(claimed.completed, false, 'saying the whole video was watched a second after opening it is not accepted');
  assert.ok(claimed.max_position_sec <= 20, `accepted ${claimed.max_position_sec}s`);
  assert.equal((await me('sheAab', central.id, undefined, `?lesson=${quiz.id}`)).status, 403, 'the quiz stays closed');
  await rewind(120);
  assert.equal(ok(await me('sheAab', central.id, { action: 'progress', lessonId: video.id, position: 60, spent: 30 }), 'watch').completed, true);
  assert.deepEqual(ok(await me('sheAab', central.id), 'view').lessons.map(l => l.state), ['completed', 'completed', 'open']);
});

test('a reading lesson with a minimum time cannot be confirmed early', async () => {
  const timed = ok(await call(routes.courses.POST, 'admin', '/api/learn/manage/courses', { title: 'อ่านให้ครบเวลา' }), 'create');
  ok(await manage('admin', timed.id, { action: 'lesson-save', lesson: { type: 'reading', title: 'อ่าน 2 นาที', body: 'เนื้อหา', min_seconds: 120 } }), 'lesson');
  ok(await manage('admin', timed.id, { action: 'publish' }), 'publish');
  const view = ok(await me('sheAab', timed.id, { action: 'start' }), 'start');
  ok(await me('sheAab', timed.id, undefined, `?lesson=${view.lessons[0].id}`), 'open');
  const early = await me('sheAab', timed.id, { action: 'progress', lessonId: view.lessons[0].id, complete: true });
  assert.equal(early.status, 409); assert.match(early.error, /อย่างน้อย 2 นาที/);
  await rewind(121);
  const done = ok(await me('sheAab', timed.id, { action: 'progress', lessonId: view.lessons[0].id, complete: true }), 'confirm');
  assert.equal(done.completed, true);
  assert.equal(done.enrollment.status, 'passed', 'a course without a quiz is passed when its required lessons are done');
  assert.match(done.enrollment.pass_code, /^[A-Z0-9]{10}$/);
});

test('the quiz: no answers before submitting, graded on the server, retake until passed', async () => {
  const quiz = ok(await me('sheAab', central.id), 'view').lessons[2];
  const started = await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id });
  const state = ok(started, 'quiz-start');
  assert.equal(started.raw.includes('is_correct'), false, 'the sitting does not carry which options are correct');
  assert.equal(started.raw.includes('explanation'), false);
  assert.equal(state.open_attempt.questions.length, 3);
  assert.equal(ok(await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id }), 'again').open_attempt.id, state.open_attempt.id, 'starting twice continues the same sitting');

  const failed = await me('sheAab', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: state.open_attempt.id, answers: wrongAnswers(central.detail) });
  const failedData = ok(failed, 'submit wrong');
  assert.deepEqual([failedData.quiz.last_result.percent, failedData.quiz.last_result.passed, failedData.enrollment.status], [0, false, 'in_progress']);
  assert.equal(failedData.quiz.last_result.review.length, 3);
  assert.equal(failed.raw.includes('answers"'), false, 'reveal = wrong: which were wrong, never the right answer');
  assert.equal(failed.raw.includes('is_correct'), false);
  const again = ok(await me('sheAab', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: state.open_attempt.id, answers: correctAnswers(central.detail) }), 'resubmit');
  assert.equal(again.quiz.last_result.percent, 0, 'a sitting already sent cannot be sent again with better answers');
  assert.equal(again.quiz.attempts_used, 1);

  const second = ok(await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id }), 'second sitting');
  assert.equal(second.open_attempt.attempt_no, 2);
  const stolen = await me('sheAmt', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: second.open_attempt.id, answers: {} });
  assert.ok([404, 409].includes(stolen.status), 'another learner cannot send this sitting');
  const passed = ok(await me('sheAab', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: second.open_attempt.id, answers: correctAnswers(central.detail) }), 'submit right');
  assert.deepEqual([passed.quiz.last_result.percent, passed.quiz.passed, passed.enrollment.status, passed.enrollment.best_percent], [100, true, 'passed', 100]);
  assert.match(passed.enrollment.pass_code, /^[A-Z0-9]{10}$/);
  assert.equal((await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id })).status, 409, 'no more sittings after a pass');
  const card = ok(await call(routes.mine.GET, 'sheAab', '/api/learn/me/courses'), 'mine').courses.find(c => c.id === central.id);
  assert.deepEqual([card.state, card.percent_done, card.best_percent], ['passed', 100, 100]);
  assert.deepEqual(ok(await me('sheAab', central.id), 'review').lessons.map(l => l.state), ['completed', 'completed', 'completed']);
});

test('a partly right multi-answer question earns nothing, and the pass mark is exact', async () => {
  const { quiz } = await finishLessons('sheAmt', central.id);
  const state = ok(await me('sheAmt', central.id, { action: 'quiz-start', lessonId: quiz.id }), 'start');
  const answers = correctAnswers(central.detail);
  const multi = central.detail.questions.find(q => q.type === 'multi');
  answers[multi.id] = [multi.options.find(o => o.is_correct).id];   // one of the two correct options
  const result = ok(await me('sheAmt', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: state.open_attempt.id, answers }), 'submit');
  assert.deepEqual([result.quiz.last_result.score, result.quiz.last_result.max_score, result.quiz.last_result.percent, result.quiz.last_result.passed], [2, 3, 66, false]);
});

test('attempt limit: out of sittings means failed, until the course owner gives one more', async () => {
  const { quiz } = await finishLessons('somchai', amtCourse.id);
  const state = ok(await me('somchai', amtCourse.id, { action: 'quiz-start', lessonId: quiz.id }), 'start');
  const failed = ok(await me('somchai', amtCourse.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: state.open_attempt.id, answers: wrongAnswers(amtCourse.detail) }), 'fail');
  assert.deepEqual([failed.enrollment.status, failed.quiz.can_start, failed.quiz.attempts_allowed], ['failed', false, 1]);
  const blocked = await me('somchai', amtCourse.id, { action: 'quiz-start', lessonId: quiz.id });
  assert.equal(blocked.status, 409); assert.match(blocked.error, /สิทธิ์สอบครบ/);

  const rows = ok(await call(routes.results.GET, 'sheAmt', '/api/learn/manage/results'), 'results').rows;
  const row = rows.find(r => r.learner_name === 'สมชาย ใจดี');
  assert.deepEqual([row.status, row.attempts, row.lessons_done, row.lessons_total, row.best_percent], ['failed', 1, 2, 3, 0]);
  const outsider = await call(routes.result.POST, 'sheAab', `/api/learn/manage/results/${row.enrollment_id}`, { action: 'grant-attempts', count: 1 }, { id: row.enrollment_id });
  assert.equal(outsider.status, 404, 'another company cannot even find this result');
  const granted = ok(await call(routes.result.POST, 'sheAmt', `/api/learn/manage/results/${row.enrollment_id}`, { action: 'grant-attempts', count: 1 }, { id: row.enrollment_id }), 'grant');
  assert.deepEqual([granted.status, granted.attempts_allowed, granted.extra_attempts], ['in_progress', 2, 1]);
  assert.equal(granted.attempt_list[0].detail.length, 3, 'the owner reads what was answered');

  const retry = ok(await me('somchai', amtCourse.id, { action: 'quiz-start', lessonId: quiz.id }), 'retry');
  const passed = ok(await me('somchai', amtCourse.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: retry.open_attempt.id, answers: correctAnswers(amtCourse.detail) }), 'pass');
  assert.equal(passed.enrollment.status, 'passed');
});

test('results: the admin sees all; a company sees its own courses, not colleagues\' scores on central courses', async () => {
  const admin = ok(await call(routes.results.GET, 'admin', '/api/learn/manage/results'), 'admin results');
  assert.ok(admin.rows.some(r => r.course_central && r.learner_name === 'อนันต์ สิ่งแวดล้อม' && r.status === 'passed'));
  assert.ok(admin.rows.some(r => r.course_central && r.learner_name === 'วิภา ปลอดภัย' && r.status === 'in_progress'));
  const amt = ok(await call(routes.results.GET, 'sheAmt', '/api/learn/manage/results'), 'amt results');
  assert.ok(amt.rows.length >= 1);
  assert.ok(amt.rows.every(r => !r.course_central && r.course_title === 'ระเบียบความปลอดภัย AMT'), 'only the company\'s own course');
  const aab = ok(await call(routes.results.GET, 'sheAab', '/api/learn/manage/results'), 'aab results');
  assert.equal(aab.rows.length, 0, 'AAB owns no course, and its own central-course result is for the admin');
  const centralRow = admin.rows.find(r => r.course_central && r.learner_name === 'วิภา ปลอดภัย');
  assert.equal((await call(routes.result.GET, 'sheAmt', `/api/learn/manage/results/${centralRow.enrollment_id}`, undefined, { id: centralRow.enrollment_id })).status, 404);
  const detail = ok(await call(routes.result.GET, 'admin', `/api/learn/manage/results/${centralRow.enrollment_id}`, undefined, { id: centralRow.enrollment_id }), 'detail');
  assert.equal(detail.lessons.filter(l => l.status === 'completed').length, 2);
  assert.equal(detail.can_grant, false, 'unlimited sittings: nothing to grant');
  const filtered = ok(await call(routes.results.GET, 'admin', `/api/learn/manage/results?course=${amtCourse.id}`), 'filtered');
  assert.ok(filtered.rows.length >= 1 && filtered.rows.every(r => r.course_id === amtCourse.id));
});

test('withdrawing a course pauses learning and keeps results; publishing again is a new version', async () => {
  const draft = ok(await manage('admin', central.id, { action: 'unpublish' }), 'unpublish');
  assert.equal(draft.course.status, 'draft');
  const quiz = draft.lessons.find(l => l.type === 'quiz');
  const paused = await me('sheAmt', central.id, { action: 'quiz-start', lessonId: quiz.id });
  assert.equal(paused.status, 409); assert.match(paused.error, /กำลังปรับปรุง/);
  const cards = ok(await call(routes.mine.GET, 'sheAab', '/api/learn/me/courses'), 'mine').courses;
  const kept = cards.find(c => c.id === central.id);
  assert.deepEqual([kept.state, kept.available], ['passed', false], 'the pass is still shown while the course is withdrawn');
  ok(await manage('admin', central.id, { action: 'lesson-save', lesson: { id: draft.lessons[0].id, type: 'reading', title: 'อ่านกฎความปลอดภัย (ปรับปรุง)', body: 'เนื้อหาใหม่' } }), 'edit while draft');
  const live = ok(await manage('admin', central.id, { action: 'publish' }), 'republish');
  assert.equal(live.course.version, 2);
  const passed = (await fixture.db.query("select e.course_version, e.status from lrn_enrollments e join lrn_learners l on l.id = e.learner_id where l.username = 'she-aab' and e.course_id = $1", [central.id])).rows[0];
  assert.deepEqual([passed.course_version, passed.status], [1, 'passed'], 'a result keeps the version it was earned on');
  const snapshot = (await fixture.db.query("select a.detail from lrn_attempts a join lrn_enrollments e on e.id = a.enrollment_id join lrn_learners l on l.id = e.learner_id where l.username = 'she-aab' and a.passed order by a.attempt_no desc limit 1")).rows[0].detail;
  assert.equal(snapshot.length, 3); assert.ok(snapshot.every(item => item.correct && item.options.some(o => o.selected)), 'what was asked and answered is stored with the sitting');
});

test('a result with a validity period expires and can be retaken as a new round', async () => {
  ok(await manage('admin', central.id, { action: 'update', course: { title: 'การสอบสวนอุบัติเหตุเบื้องต้น', valid_months: 12 } }), 'valid 12 months');
  await fixture.db.query("update lrn_enrollments set expires_at = now() - interval '1 day' where status = 'passed' and course_id = $1", [central.id]);
  const card = ok(await call(routes.mine.GET, 'sheAab', '/api/learn/me/courses'), 'mine').courses.find(c => c.id === central.id);
  assert.equal(card.state, 'expired');
  const restarted = ok(await me('sheAab', central.id, { action: 'start' }), 'retake');
  assert.deepEqual([restarted.enrollment.status, restarted.enrollment.course_version], ['in_progress', 2]);
  assert.deepEqual(restarted.lessons.map(l => l.state), ['open', 'locked', 'locked']);
  const rounds = (await fixture.db.query("select e.cycle, e.status from lrn_enrollments e join lrn_learners l on l.id = e.learner_id where l.username = 'she-aab' and e.course_id = $1 order by e.cycle", [central.id])).rows;
  assert.deepEqual(rounds.map(r => [r.cycle, r.status]), [[1, 'passed'], [2, 'in_progress']]);
  const { quiz } = await finishLessons('sheAab', central.id);
  const sitting = ok(await me('sheAab', central.id, { action: 'quiz-start', lessonId: quiz.id }), 'start');
  const passed = ok(await me('sheAab', central.id, { action: 'quiz-submit', lessonId: quiz.id, attemptId: sitting.open_attempt.id, answers: correctAnswers(central.detail) }), 'pass');
  assert.equal(passed.enrollment.status, 'passed');
  const months = (new Date(passed.enrollment.expires_at) - new Date(passed.enrollment.completed_at)) / (30 * 24 * 3600 * 1000);
  assert.ok(months > 11.5 && months < 12.5, 'valid for 12 months from the pass');
  const admin = ok(await call(routes.results.GET, 'admin', `/api/learn/manage/results?course=${central.id}`), 'results');
  assert.equal(admin.rows.filter(r => r.learner_name === 'อนันต์ สิ่งแวดล้อม').length, 1, 'results list the latest round only');
});

test('uploads: a one-time URL inside the course folder, readable only through a signed URL', async () => {
  const draft = ok(await call(routes.courses.POST, 'sheAmt', '/api/learn/manage/courses', { title: 'หลักสูตรที่มีไฟล์' }), 'create');
  const refused = await manage('sheAmt', draft.id, { action: 'upload-sign', kind: 'file', mime: 'application/zip', size: 1000 });
  assert.equal(refused.status, 400);
  assert.equal((await manage('sheAmt', draft.id, { action: 'upload-sign', kind: 'video', mime: 'video/mp4', size: 300 * 1024 * 1024 })).status, 400, 'over the size limit');
  assert.equal((await manage('sheAab', draft.id, { action: 'upload-sign', kind: 'file', mime: 'application/pdf', size: 1000 })).status, 403);
  const signed = ok(await manage('sheAmt', draft.id, { action: 'upload-sign', kind: 'file', mime: 'application/pdf', size: 1000 }), 'sign');
  assert.match(signed.path, new RegExp(`^courses/${draft.id}/[a-f0-9]{24}\\.pdf$`));
  const put = await fetch(signed.signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4 test') });
  assert.equal(put.status, 200);
  const saved = ok(await manage('sheAmt', draft.id, { action: 'lesson-save', lesson: { type: 'file', title: 'คู่มือ', file_path: signed.path, file_name: 'คู่มือ.pdf' } }), 'file lesson');
  assert.ok(saved.files[signed.path], 'the editor gets a signed URL for the file');
  assert.equal((await fetch(saved.files[signed.path])).status, 200);
  const foreign = await manage('sheAmt', draft.id, { action: 'lesson-save', lesson: { type: 'file', title: 'ไฟล์ของหลักสูตรอื่น', file_path: signed.path.replace(draft.id, central.id) } });
  assert.equal(foreign.status, 400, 'a lesson cannot point at another course\'s file');
  assert.equal((await manage('sheAmt', draft.id, { action: 'file-url', path: `courses/${central.id}/${'a'.repeat(24)}.pdf` })).status, 400);
  ok(await manage('sheAmt', draft.id, { action: 'delete' }), 'delete');
  const left = await (await fetch(`http://127.0.0.1:${PORT}/__test/learn-objects`)).json();
  assert.deepEqual(left, [], 'deleting a draft removes its files');
});
