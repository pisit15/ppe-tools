// Learner side: the course list, a lesson's content, progress, and the quiz. Every rule that decides a result
// (which lesson is open, how far a video has really played, the grade) is applied here, never in the browser.
import { randomBytes } from 'node:crypto';
import { AccessError, type ToolsActor } from '@/lib/toolsSession';
import { CENTRAL } from './constants';
import {
  acceptedPosition, addMonths, attemptsAllowed, courseComplete, gradeAttempt, isExpired, isPass, isUsableQuestion,
  lessonStates, optionOrder, percentDone, pickQuestions, reviewFor, videoDone,
} from './grading';
import { bodyImagePaths, courseMinutes } from './media';
import { all, byIds, db, isUniqueViolation, list, maybe, questionsWithOptions, signPaths, type Db } from './store';
import { LearnInputError, answersInput, record, uuid } from './validation';
import type {
  AttemptRow, CourseRow, EnrollmentRow, LearnAccountTable, LearnerCourseCard, LearnerCourseState, LearnerCourseView, LearnerEnrollment,
  LearnerLesson, LearnerRow, LessonContentView, LessonProgressRow, LessonRow, QuestionRow, QuizAttemptView, QuizResultView, QuizState,
} from './types';

const PASS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const passCode = () => [...randomBytes(10)].map(byte => PASS_ALPHABET[byte % PASS_ALPHABET.length]).join('');

/** The learner row of the signed-in account, created on first use. */
export async function ensureLearner(client: Db, actor: ToolsActor): Promise<LearnerRow> {
  const table = actor.accountTable as LearnAccountTable;
  const find = async () => maybe<LearnerRow>(await client.from('lrn_learners').select('*').eq('kind', 'account').eq('account_table', table).eq('account_id', actor.id).maybeSingle());
  const name = (actor.displayName || actor.username).trim().slice(0, 160) || actor.username;
  const department = String(actor.row.position || '').trim().slice(0, 120);
  const found = await find();
  if (found) {
    const stale = Date.now() - new Date(found.last_seen_at).getTime() > 10 * 60 * 1000;
    if (found.display_name !== name || found.company_id !== actor.companyId || found.department !== department || stale) {
      const { error } = await client.from('lrn_learners').update({ display_name: name, company_id: actor.companyId, department, username: actor.username, last_seen_at: new Date().toISOString() }).eq('id', found.id);
      if (error) throw error;
      return { ...found, display_name: name, company_id: actor.companyId, department };
    }
    return found;
  }
  // SHE Workforce has no link to login accounts; an e-mail that names exactly one person there is the only safe match.
  let personnelId: string | null = null;
  const email = String(actor.row.email || '').trim();
  if (email.includes('@')) {
    try {
      const people = list<{ id: string }>(await client.from('she_personnel').select('id').ilike('email', email.replace(/[%_\\]/g, '\\$&')).limit(2));
      if (people.length === 1) personnelId = people[0].id;
    } catch { /* the link is a convenience; learning does not depend on it */ }
  }
  try {
    const created = maybe<LearnerRow>(await client.from('lrn_learners').insert({
      company_id: actor.companyId, kind: 'account', account_table: table, account_id: actor.id, username: actor.username,
      display_name: name, department, personnel_id: personnelId,
    }).select('*').single());
    if (created) return created;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const again = await find();
  if (!again) throw new Error('Learner row was not created');
  return again;
}

/** Courses an account may take: published, meant for account holders, central or of the account's own company. */
const visibleTo = (actor: ToolsActor, course: CourseRow) => course.status === 'published' && course.audience.includes('account') && (course.company_id === CENTRAL || course.company_id === actor.companyId);

const lessonsOf = async (client: Db, courseIds: string[]) => byIds<LessonRow>(client, 'lrn_lessons', 'course_id', courseIds, '*', ['course_id', 'position', 'id']);

function latestByCourse(enrollments: EnrollmentRow[]): Map<string, EnrollmentRow> {
  const latest = new Map<string, EnrollmentRow>();
  for (const row of enrollments) { const seen = latest.get(row.course_id); if (!seen || row.cycle > seen.cycle) latest.set(row.course_id, row); }
  return latest;
}
const enrollmentView = (row: EnrollmentRow): LearnerEnrollment => ({
  id: row.id, status: row.status, expired: row.status === 'passed' && isExpired(row.expires_at), course_version: row.course_version,
  best_percent: row.best_percent, started_at: row.started_at, completed_at: row.completed_at, expires_at: row.expires_at, pass_code: row.pass_code,
});
function courseState(enrollment: EnrollmentRow | undefined): LearnerCourseState {
  if (!enrollment) return 'new';
  if (enrollment.status === 'passed') return isExpired(enrollment.expires_at) ? 'expired' : 'passed';
  return enrollment.status;
}
const completedLessons = async (client: Db, enrollmentIds: string[]) =>
  (await byIds<LessonProgressRow>(client, 'lrn_lesson_progress', 'enrollment_id', enrollmentIds, '*', ['enrollment_id', 'lesson_id']));

export async function listMyCourses(actor: ToolsActor): Promise<{ courses: LearnerCourseCard[]; learner_name: string }> {
  const client = db();
  const learner = await ensureLearner(client, actor);
  const enrollments = list<EnrollmentRow>(await client.from('lrn_enrollments').select('*').eq('learner_id', learner.id).order('cycle').limit(1000));
  const latest = latestByCourse(enrollments);
  const published = await all<CourseRow>(() => client.from('lrn_courses').select('*').eq('status', 'published').in('company_id', [CENTRAL, actor.companyId]).order('published_at', { ascending: false }).order('id'), 2000);
  const open = published.filter(course => visibleTo(actor, course));
  // A course taken earlier stays on the list after it is withdrawn, so a result earned is never lost from view.
  const missing = [...latest.keys()].filter(id => !open.some(course => course.id === id));
  const taken = (await byIds<CourseRow>(client, 'lrn_courses', 'id', missing, '*', ['id']));
  const courses = [...open, ...taken];
  const lessons = await lessonsOf(client, courses.map(course => course.id));
  const progress = await completedLessons(client, [...latest.values()].map(row => row.id));
  const covers = await signPaths(client, courses.map(course => course.cover_path));
  const cards = courses.map((course): LearnerCourseCard => {
    const own = lessons.filter(lesson => lesson.course_id === course.id);
    const enrollment = latest.get(course.id);
    const done = new Set(progress.filter(row => row.enrollment_id === enrollment?.id && row.status === 'completed').map(row => row.lesson_id));
    const state = courseState(enrollment);
    return {
      id: course.id, title: course.title, description: course.description, cover_url: course.cover_path ? covers[course.cover_path] || null : null,
      central: course.company_id === CENTRAL, lesson_count: own.length, minutes: courseMinutes(own), has_quiz: own.some(lesson => lesson.type === 'quiz'),
      state, percent_done: state === 'passed' || state === 'expired' ? 100 : percentDone(own, done), best_percent: enrollment?.best_percent ?? null,
      completed_at: enrollment?.completed_at ?? null, expires_at: enrollment?.expires_at ?? null, available: visibleTo(actor, course),
    };
  });
  return { courses: cards, learner_name: learner.display_name };
}

type Context = {
  client: Db;
  learner: LearnerRow;
  course: CourseRow;
  lessons: LessonRow[];
  enrollment: EnrollmentRow | null;
  progress: LessonProgressRow[];
  completed: Set<string>;
};

async function context(actor: ToolsActor, courseId: string): Promise<Context> {
  const client = db();
  const id = uuid(courseId, 'รหัสหลักสูตร');
  const learner = await ensureLearner(client, actor);
  const course = maybe<CourseRow>(await client.from('lrn_courses').select('*').eq('id', id).maybeSingle());
  const enrollment = latestByCourse(list<EnrollmentRow>(await client.from('lrn_enrollments').select('*').eq('learner_id', learner.id).eq('course_id', id).limit(100))).get(id) || null;
  if (!course || (!visibleTo(actor, course) && !enrollment)) throw new AccessError('ไม่พบหลักสูตร', 404);
  const lessons = (await lessonsOf(client, [course.id])).sort((a, b) => a.position - b.position);
  const progress = enrollment ? await completedLessons(client, [enrollment.id]) : [];
  return { client, learner, course, lessons, enrollment, progress, completed: new Set(progress.filter(row => row.status === 'completed').map(row => row.lesson_id)) };
}

/** After a pass every lesson stays open for review; a withdrawn course can be read but not advanced. */
function lessonViews(ctx: Context): LearnerLesson[] {
  const passed = ctx.enrollment?.status === 'passed';
  const states = lessonStates(ctx.lessons, ctx.completed, ctx.course.sequential && !passed);
  return ctx.lessons.map(lesson => ({
    id: lesson.id, position: lesson.position, type: lesson.type, title: lesson.title, required: lesson.required,
    duration_sec: lesson.duration_sec, min_seconds: lesson.min_seconds, state: states.get(lesson.id) || 'locked',
  }));
}

export async function myCourse(actor: ToolsActor, courseId: string): Promise<LearnerCourseView> {
  const ctx = await context(actor, courseId);
  const covers = await signPaths(ctx.client, [ctx.course.cover_path]);
  return {
    course: {
      id: ctx.course.id, title: ctx.course.title, description: ctx.course.description,
      cover_url: ctx.course.cover_path ? covers[ctx.course.cover_path] || null : null, central: ctx.course.company_id === CENTRAL,
      pass_percent: ctx.course.pass_percent, max_attempts: ctx.course.max_attempts, sequential: ctx.course.sequential,
      valid_months: ctx.course.valid_months, minutes: courseMinutes(ctx.lessons), available: ctx.course.status === 'published',
    },
    lessons: lessonViews(ctx),
    enrollment: ctx.enrollment ? enrollmentView(ctx.enrollment) : null,
    learner_name: ctx.learner.display_name,
  };
}

function assertLive(ctx: Context) {
  if (ctx.course.status !== 'published') throw new LearnInputError('หลักสูตรนี้กำลังปรับปรุง กรุณากลับมาใหม่ภายหลัง', 409);
}

/** Starts the course, or a new round once an earlier pass has expired. Calling it again changes nothing. */
async function enroll(ctx: Context): Promise<EnrollmentRow> {
  const current = ctx.enrollment;
  const retake = !!current && current.status === 'passed' && isExpired(current.expires_at);
  if (current && !retake) return current;
  assertLive(ctx);
  const cycle = current ? current.cycle + 1 : 1;
  try {
    const row = maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').insert({
      learner_id: ctx.learner.id, course_id: ctx.course.id, company_id: ctx.learner.company_id, cycle,
      course_version: ctx.course.version, identity_method: 'account',
    }).select('*').single());
    if (row) return row;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const row = maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').select('*').eq('learner_id', ctx.learner.id).eq('course_id', ctx.course.id).eq('cycle', cycle).maybeSingle());
  if (!row) throw new Error('Enrollment was not created');
  return row;
}

export async function startCourse(actor: ToolsActor, courseId: string): Promise<LearnerCourseView> {
  const ctx = await context(actor, courseId);
  await enroll(ctx);
  return myCourse(actor, courseId);
}

/** Marks the course passed once every required lesson is done. Safe to call after any step. */
async function finalize(ctx: Context, enrollment: EnrollmentRow, completed: Set<string>): Promise<EnrollmentRow> {
  if (enrollment.status !== 'in_progress' || !courseComplete(ctx.lessons, completed)) return enrollment;
  const now = new Date().toISOString();
  const patch = { status: 'passed', completed_at: now, expires_at: ctx.course.valid_months ? addMonths(now, ctx.course.valid_months) : null };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const row = maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').update({ ...patch, pass_code: passCode() }).eq('id', enrollment.id).eq('status', 'in_progress').select('*').maybeSingle());
      if (row) return row;
      break;   // another request finished it first
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;   // a pass code collision: draw again
    }
  }
  return maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').select('*').eq('id', enrollment.id).maybeSingle()) || enrollment;
}

async function progressRow(ctx: Context, enrollment: EnrollmentRow, lesson: LessonRow): Promise<LessonProgressRow> {
  const existing = ctx.progress.find(row => row.lesson_id === lesson.id && row.enrollment_id === enrollment.id);
  if (existing) return existing;
  try {
    const row = maybe<LessonProgressRow>(await ctx.client.from('lrn_lesson_progress').insert({ enrollment_id: enrollment.id, lesson_id: lesson.id }).select('*').single());
    if (row) return row;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
  }
  const row = maybe<LessonProgressRow>(await ctx.client.from('lrn_lesson_progress').select('*').eq('enrollment_id', enrollment.id).eq('lesson_id', lesson.id).maybeSingle());
  if (!row) throw new Error('Progress row was not created');
  return row;
}

function openLesson(ctx: Context, lessonId: string): { lesson: LessonRow; view: LearnerLesson; views: LearnerLesson[] } {
  const id = uuid(lessonId, 'รหัสบทเรียน');
  const lesson = ctx.lessons.find(item => item.id === id);
  if (!lesson) throw new AccessError('ไม่พบบทเรียน', 404);
  const views = lessonViews(ctx);
  const view = views.find(item => item.id === id)!;
  if (view.state === 'locked') throw new AccessError('ต้องเรียนบทก่อนหน้าให้จบก่อน จึงจะเปิดบทนี้ได้');
  return { lesson, view, views };
}

// ---------- Quiz ----------

async function attemptsOf(client: Db, enrollmentId: string): Promise<AttemptRow[]> {
  return list<AttemptRow>(await client.from('lrn_attempts').select('*').eq('enrollment_id', enrollmentId).order('attempt_no').limit(200));
}
const bankOf = async (client: Db, courseId: string) => questionsWithOptions(client, await all<QuestionRow>(() => client.from('lrn_questions').select('*').eq('course_id', courseId).order('position').order('id')));

/** The questions of an open sitting as the learner sees them: no correct flags, options in the order drawn for this sitting. */
async function attemptView(client: Db, attempt: AttemptRow): Promise<QuizAttemptView> {
  const rows = await byIds<QuestionRow>(client, 'lrn_questions', 'id', attempt.question_ids, '*', ['id']);
  const questions = await questionsWithOptions(client, rows);
  const images = await signPaths(client, questions.map(question => question.image_path));
  const byId = new Map(questions.map(question => [question.id, question]));
  return {
    id: attempt.id, attempt_no: attempt.attempt_no, started_at: attempt.started_at,
    questions: attempt.question_ids.flatMap(id => {
      const question = byId.get(id);
      if (!question) return [];
      const labels = new Map(question.options.map(option => [option.id, option.label]));
      const order = (attempt.option_order[id] || []).filter(optionId => labels.has(optionId));
      for (const option of question.options) if (!order.includes(option.id)) order.push(option.id);
      return [{
        id, type: question.type, prompt: question.prompt, points: question.points,
        image_url: question.image_path ? images[question.image_path] || null : null,
        options: order.map(optionId => ({ id: optionId, label: labels.get(optionId) || '' })),
      }];
    }),
  };
}

function resultView(attempt: AttemptRow, course: CourseRow): QuizResultView {
  return {
    attempt_no: attempt.attempt_no, score: attempt.score || 0, max_score: attempt.max_score || 0, percent: attempt.percent || 0,
    passed: attempt.passed === true, submitted_at: attempt.submitted_at || attempt.started_at, review: reviewFor(attempt.detail, course.reveal),
  };
}

async function quizState(ctx: Context, enrollment: EnrollmentRow): Promise<QuizState> {
  const attempts = await attemptsOf(ctx.client, enrollment.id);
  const open = attempts.find(attempt => !attempt.submitted_at) || null;
  const submitted = attempts.filter(attempt => attempt.submitted_at);
  const passed = submitted.some(attempt => attempt.passed);
  const allowed = attemptsAllowed(ctx.course.max_attempts, enrollment.extra_attempts);
  const usable = (await bankOf(ctx.client, ctx.course.id)).filter(isUsableQuestion).length;
  return {
    pass_percent: ctx.course.pass_percent,
    question_total: ctx.course.draw_count ? Math.min(ctx.course.draw_count, usable) : usable,
    attempts_used: attempts.length,
    attempts_allowed: allowed,
    can_start: ctx.course.status === 'published' && enrollment.status === 'in_progress' && !passed && (!!open || allowed == null || attempts.length < allowed),
    passed,
    open_attempt: open ? await attemptView(ctx.client, open) : null,
    last_result: submitted.length ? resultView(submitted[submitted.length - 1], ctx.course) : null,
  };
}

export async function startQuiz(actor: ToolsActor, courseId: string, lessonId: string): Promise<QuizState> {
  const ctx = await context(actor, courseId);
  assertLive(ctx);
  const enrollment = await enroll(ctx);
  const { lesson } = openLesson(ctx, lessonId);
  if (lesson.type !== 'quiz') throw new LearnInputError('บทนี้ไม่ใช่แบบทดสอบ');
  if (enrollment.status !== 'in_progress') throw new LearnInputError(enrollment.status === 'passed' ? 'คุณผ่านหลักสูตรนี้แล้ว' : 'ใช้สิทธิ์สอบครบแล้ว กรุณาติดต่อผู้ดูแลหลักสูตร', 409);
  const attempts = await attemptsOf(ctx.client, enrollment.id);
  if (!attempts.some(attempt => !attempt.submitted_at)) {
    if (attempts.some(attempt => attempt.passed)) throw new LearnInputError('คุณสอบผ่านแล้ว', 409);
    const allowed = attemptsAllowed(ctx.course.max_attempts, enrollment.extra_attempts);
    if (allowed != null && attempts.length >= allowed) throw new LearnInputError('ใช้สิทธิ์สอบครบแล้ว กรุณาติดต่อผู้ดูแลหลักสูตร', 409);
    const questions = pickQuestions(await bankOf(ctx.client, ctx.course.id), ctx.course.draw_count);
    if (!questions.length) throw new LearnInputError('แบบทดสอบนี้ยังไม่มีข้อสอบ กรุณาแจ้งผู้ดูแลหลักสูตร', 409);
    const order: Record<string, string[]> = {};
    for (const question of questions) order[question.id] = optionOrder(question, ctx.course.shuffle_options);
    const { error } = await ctx.client.from('lrn_attempts').insert({
      enrollment_id: enrollment.id, lesson_id: lesson.id, attempt_no: attempts.length + 1,
      question_ids: questions.map(question => question.id), option_order: order,
    });
    // Two taps on "เริ่มทำ" ask for the same sitting number; the second one simply joins the first.
    if (error && !isUniqueViolation(error)) throw error;
  }
  return quizState(ctx, enrollment);
}

export async function submitQuiz(actor: ToolsActor, courseId: string, lessonId: string, input: unknown): Promise<{ quiz: QuizState; enrollment: LearnerEnrollment }> {
  const ctx = await context(actor, courseId);
  const body = record(input);
  const attemptId = uuid(body.attemptId, 'รหัสการสอบ');
  if (!ctx.enrollment) throw new AccessError('ยังไม่ได้เริ่มหลักสูตรนี้', 409);
  let enrollment = ctx.enrollment;
  const { lesson } = openLesson(ctx, lessonId);
  const attempt = maybe<AttemptRow>(await ctx.client.from('lrn_attempts').select('*').eq('id', attemptId).eq('enrollment_id', enrollment.id).maybeSingle());
  if (!attempt) throw new AccessError('ไม่พบการสอบครั้งนี้', 404);
  if (!attempt.submitted_at) {
    const rows = await byIds<QuestionRow>(ctx.client, 'lrn_questions', 'id', attempt.question_ids, '*', ['id']);
    const byId = new Map((await questionsWithOptions(ctx.client, rows)).map(question => [question.id, question]));
    const questions = attempt.question_ids.flatMap(id => (byId.has(id) ? [byId.get(id)!] : []));
    const graded = gradeAttempt(questions, attempt.option_order, answersInput(body.answers));
    const passed = isPass(graded.score, graded.max_score, ctx.course.pass_percent);
    // Only an open sitting is written: a second submit of the same sitting finds nothing to update and reads the first result.
    const saved = maybe<AttemptRow>(await ctx.client.from('lrn_attempts').update({
      detail: graded.detail, score: graded.score, max_score: graded.max_score, percent: graded.percent, passed, submitted_at: new Date().toISOString(),
    }).eq('id', attempt.id).is('submitted_at', null).select('*').maybeSingle());
    if (saved) {
      const best = Math.max(enrollment.best_percent ?? 0, graded.percent);
      const completed = new Set(ctx.completed);
      if (passed) {
        const now = new Date().toISOString();
        const { error } = await ctx.client.from('lrn_lesson_progress').upsert({ enrollment_id: enrollment.id, lesson_id: lesson.id, status: 'completed', completed_at: now, updated_at: now }, { onConflict: 'enrollment_id,lesson_id' });
        if (error) throw error;
        completed.add(lesson.id);
      }
      const attempts = await attemptsOf(ctx.client, enrollment.id);
      const allowed = attemptsAllowed(ctx.course.max_attempts, enrollment.extra_attempts);
      // Running out of sittings fails the course only when the quiz is a required lesson.
      const exhausted = !passed && lesson.required && allowed != null && attempts.length >= allowed;
      const patch = exhausted ? { best_percent: best, status: 'failed', completed_at: new Date().toISOString() } : { best_percent: best };
      enrollment = maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').update(patch).eq('id', enrollment.id).eq('status', 'in_progress').select('*').maybeSingle()) || enrollment;
      enrollment = await finalize(ctx, enrollment, completed);
    }
  }
  const fresh = maybe<EnrollmentRow>(await ctx.client.from('lrn_enrollments').select('*').eq('id', enrollment.id).maybeSingle()) || enrollment;
  return { quiz: await quizState(ctx, fresh), enrollment: enrollmentView(fresh) };
}

// ---------- Lesson content and progress ----------

export async function lessonContent(actor: ToolsActor, courseId: string, lessonId: string): Promise<LessonContentView> {
  const ctx = await context(actor, courseId);
  const enrollment = await enroll(ctx);
  const { lesson, view, views } = openLesson(ctx, lessonId);
  const tracked = lesson.type !== 'quiz' && enrollment.status === 'in_progress' && ctx.course.status === 'published';
  const row = tracked ? await progressRow(ctx, enrollment, lesson) : ctx.progress.find(item => item.lesson_id === lesson.id) || null;
  const images = lesson.type === 'reading' ? bodyImagePaths(lesson.body) : [];
  const urls = await signPaths(ctx.client, [lesson.video_provider === 'storage' ? lesson.video_ref : null, lesson.file_path, ...images]);
  const index = views.findIndex(item => item.id === lesson.id);
  return {
    lesson: {
      ...view, body: lesson.body, video_provider: lesson.video_provider,
      video_src: lesson.type !== 'video' || !lesson.video_ref ? null : lesson.video_provider === 'storage' ? urls[lesson.video_ref] || null : lesson.video_ref,
      file_url: lesson.file_path ? urls[lesson.file_path] || null : null, file_name: lesson.file_name,
      images: Object.fromEntries(images.filter(path => urls[path]).map(path => [path, urls[path]])),
      max_position_sec: row?.max_position_sec || 0, seconds_spent: row?.seconds_spent || 0,
      opened_seconds: row ? Math.max(0, Math.floor((Date.now() - new Date(row.started_at).getTime()) / 1000)) : 0,
    },
    quiz: lesson.type === 'quiz' ? await quizState(ctx, enrollment) : null,
    next_lesson_id: views[index + 1]?.id || null,
    next_lesson_open: !!views[index + 1] && views[index + 1].state !== 'locked',
    prev_lesson_id: views[index - 1]?.id || null,
    course: { id: ctx.course.id, title: ctx.course.title },
    enrollment: enrollmentView(enrollment),
  };
}

/**
 * Heartbeat from the lesson page. position = how far the video has played, spent = seconds on the page since the
 * last call, complete = the learner pressed "อ่านจบแล้ว". The server decides what it accepts from each.
 */
export async function recordProgress(actor: ToolsActor, courseId: string, lessonId: string, input: unknown): Promise<{ max_position_sec: number; seconds_spent: number; completed: boolean; enrollment: LearnerEnrollment }> {
  const ctx = await context(actor, courseId);
  const body = record(input);
  if (!ctx.enrollment) throw new AccessError('ยังไม่ได้เริ่มหลักสูตรนี้', 409);
  const enrollment = ctx.enrollment;
  const { lesson } = openLesson(ctx, lessonId);
  if (lesson.type === 'quiz') throw new LearnInputError('แบบทดสอบบันทึกผลจากการส่งคำตอบเท่านั้น');
  const existing = ctx.progress.find(row => row.lesson_id === lesson.id);
  // A result already decided is not rewritten, and a withdrawn course is not advanced.
  if (enrollment.status !== 'in_progress' || ctx.course.status !== 'published') {
    return { max_position_sec: existing?.max_position_sec || 0, seconds_spent: existing?.seconds_spent || 0, completed: existing?.status === 'completed', enrollment: enrollmentView(enrollment) };
  }
  const row = await progressRow(ctx, enrollment, lesson);
  const now = Date.now();
  const elapsed = Math.max(0, (now - new Date(row.updated_at).getTime()) / 1000);
  const spentReported = typeof body.spent === 'number' && Number.isFinite(body.spent) ? Math.max(0, body.spent) : 0;
  const spent = row.seconds_spent + Math.floor(Math.min(spentReported, elapsed + 5, 300));
  let maxPosition = row.max_position_sec;
  let done = row.status === 'completed';
  if (lesson.type === 'video') {
    const reported = typeof body.position === 'number' ? body.position : 0;
    maxPosition = acceptedPosition(row.max_position_sec, reported, elapsed, lesson.duration_sec);
    if (!done && lesson.duration_sec) done = videoDone(maxPosition, lesson.duration_sec);
  } else if (!done && body.complete === true) {
    const open = (now - new Date(row.started_at).getTime()) / 1000;
    if (open + 2 < lesson.min_seconds) throw new LearnInputError(`บทนี้ต้องเปิดอ่านอย่างน้อย ${Math.ceil(lesson.min_seconds / 60)} นาที เหลืออีก ${Math.ceil(lesson.min_seconds - open)} วินาที`, 409);
    done = true;
  }
  const stamp = new Date(now).toISOString();
  const patch = { max_position_sec: maxPosition, seconds_spent: spent, updated_at: stamp, ...(done && row.status !== 'completed' ? { status: 'completed', completed_at: stamp } : {}) };
  const { error } = await ctx.client.from('lrn_lesson_progress').update(patch).eq('enrollment_id', enrollment.id).eq('lesson_id', lesson.id);
  if (error) throw error;
  let current = enrollment;
  if (done && row.status !== 'completed') current = await finalize(ctx, enrollment, new Set([...ctx.completed, lesson.id]));
  return { max_position_sec: maxPosition, seconds_spent: spent, completed: done, enrollment: enrollmentView(current) };
}
