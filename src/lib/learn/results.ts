// Results for course owners and Tools admins.
//
// Who sees a result (scores are personal data):
//   - a Tools admin sees every result;
//   - a company's SHE team sees results of the courses its company owns, and results of its company's
//     frontline employees and contractors on any course;
//   - results of account holders on central courses are for Tools admins only, so colleagues in one
//     company do not read each other's scores on the central skill courses.
import { AccessError, type ToolsActor } from '@/lib/toolsSession';
import { canManageCourse } from './access';
import { CENTRAL, LEARN_LIMITS } from './constants';
import { attemptsAllowed, isExpired } from './grading';
import { all, byIds, db, list, maybe, type Db } from './store';
import { LearnInputError, uuid } from './validation';
import type { AttemptRow, CourseRow, EnrollmentRow, LearnerRow, LessonProgressRow, LessonRow, ResultDetail, ResultRow, ResultsPayload } from './types';

const canSee = (actor: ToolsActor, enrollment: EnrollmentRow, course: CourseRow, learner: LearnerRow) =>
  actor.isAdmin || course.company_id === actor.companyId || (enrollment.company_id === actor.companyId && learner.kind !== 'account');

function latestOnly(enrollments: EnrollmentRow[]): EnrollmentRow[] {
  const latest = new Map<string, EnrollmentRow>();
  for (const row of enrollments) {
    const key = `${row.learner_id}:${row.course_id}`;
    const seen = latest.get(key);
    if (!seen || row.cycle > seen.cycle) latest.set(key, row);
  }
  return [...latest.values()].sort((a, b) => b.started_at.localeCompare(a.started_at));
}

function toRow(enrollment: EnrollmentRow, course: CourseRow, learner: LearnerRow, lessons: LessonRow[], done: number, attempts: number): ResultRow {
  const counted = lessons.filter(lesson => lesson.required);
  return {
    enrollment_id: enrollment.id, course_id: course.id, course_title: course.title, course_central: course.company_id === CENTRAL,
    company_id: enrollment.company_id, learner_name: learner.display_name, learner_kind: learner.kind, department: learner.department,
    org_name: learner.org_name, identity_method: enrollment.identity_method, status: enrollment.status,
    expired: enrollment.status === 'passed' && isExpired(enrollment.expires_at), best_percent: enrollment.best_percent, attempts,
    lessons_done: done, lessons_total: (counted.length ? counted : lessons).length, started_at: enrollment.started_at,
    completed_at: enrollment.completed_at, expires_at: enrollment.expires_at, course_version: enrollment.course_version,
  };
}

async function visibleEnrollments(client: Db, actor: ToolsActor, courseId: string | null): Promise<{ enrollments: EnrollmentRow[]; truncated: boolean }> {
  const cap = LEARN_LIMITS.resultRows;
  let rows: EnrollmentRow[];
  if (actor.isAdmin) {
    rows = await all<EnrollmentRow>(() => {
      let query = client.from('lrn_enrollments').select('*');
      if (courseId) query = query.eq('course_id', courseId);
      return query.order('started_at', { ascending: false }).order('id');
    }, cap + 1000);
  } else {
    const owned = list<{ id: string }>(await client.from('lrn_courses').select('id').eq('company_id', actor.companyId).limit(1000)).map(course => course.id);
    const ofCourses = await byIds<EnrollmentRow>(client, 'lrn_enrollments', 'course_id', courseId ? owned.filter(id => id === courseId) : owned, '*', ['id']);
    const ofCompany = await all<EnrollmentRow>(() => {
      let query = client.from('lrn_enrollments').select('*').eq('company_id', actor.companyId);
      if (courseId) query = query.eq('course_id', courseId);
      return query.order('started_at', { ascending: false }).order('id');
    }, cap + 1000);
    rows = [...new Map([...ofCourses, ...ofCompany].map(row => [row.id, row])).values()];
  }
  const latest = latestOnly(rows);
  return { enrollments: latest.slice(0, cap), truncated: latest.length > cap };
}

export async function listResults(actor: ToolsActor, courseParam: string | null): Promise<ResultsPayload> {
  const client = db();
  const courseId = courseParam ? uuid(courseParam, 'รหัสหลักสูตร') : null;
  const { enrollments, truncated } = await visibleEnrollments(client, actor, courseId);
  const [courses, learners] = await Promise.all([
    byIds<CourseRow>(client, 'lrn_courses', 'id', enrollments.map(row => row.course_id), '*', ['id']),
    byIds<LearnerRow>(client, 'lrn_learners', 'id', enrollments.map(row => row.learner_id), '*', ['id']),
  ]);
  const courseById = new Map(courses.map(course => [course.id, course]));
  const learnerById = new Map(learners.map(learner => [learner.id, learner]));
  const shown = enrollments.filter(row => {
    const course = courseById.get(row.course_id); const learner = learnerById.get(row.learner_id);
    return !!course && !!learner && canSee(actor, row, course, learner);
  });
  const ids = shown.map(row => row.id);
  const [lessons, progress, attempts] = await Promise.all([
    byIds<LessonRow>(client, 'lrn_lessons', 'course_id', [...new Set(shown.map(row => row.course_id))], '*', ['course_id', 'position', 'id']),
    byIds<Pick<LessonProgressRow, 'enrollment_id' | 'lesson_id' | 'status'>>(client, 'lrn_lesson_progress', 'enrollment_id', ids, 'enrollment_id, lesson_id, status', ['enrollment_id', 'lesson_id']),
    byIds<Pick<AttemptRow, 'id' | 'enrollment_id' | 'submitted_at'>>(client, 'lrn_attempts', 'enrollment_id', ids, 'id, enrollment_id, submitted_at', ['enrollment_id', 'attempt_no']),
  ]);
  const lessonsByCourse = new Map<string, LessonRow[]>();
  for (const lesson of lessons) lessonsByCourse.set(lesson.course_id, [...(lessonsByCourse.get(lesson.course_id) || []), lesson]);
  const doneBy = new Map<string, Set<string>>();
  for (const row of progress) if (row.status === 'completed') doneBy.set(row.enrollment_id, (doneBy.get(row.enrollment_id) || new Set()).add(row.lesson_id));
  const attemptsBy = new Map<string, number>();
  for (const row of attempts) if (row.submitted_at) attemptsBy.set(row.enrollment_id, (attemptsBy.get(row.enrollment_id) || 0) + 1);
  const rows = shown.map(row => {
    const own = lessonsByCourse.get(row.course_id) || [];
    const counted = own.filter(lesson => lesson.required);
    const done = [...(doneBy.get(row.id) || [])].filter(id => (counted.length ? counted : own).some(lesson => lesson.id === id)).length;
    return toRow(row, courseById.get(row.course_id)!, learnerById.get(row.learner_id)!, own, done, attemptsBy.get(row.id) || 0);
  });
  // The course filter lists what this person could have results for, including courses nobody has started yet.
  const pickable = actor.isAdmin
    ? await all<CourseRow>(() => client.from('lrn_courses').select('*').order('title').order('id'), 2000)
    : list<CourseRow>(await client.from('lrn_courses').select('*').eq('company_id', actor.companyId).order('title').limit(1000));
  const options = new Map([...pickable, ...courses.filter(course => rows.some(row => row.course_id === course.id))].map(course => [course.id, { id: course.id, title: course.title, central: course.company_id === CENTRAL }]));
  return { rows, courses: [...options.values()], companies: [...new Set(rows.map(row => row.company_id))].sort(), truncated };
}

async function loadVisible(client: Db, actor: ToolsActor, enrollmentId: string) {
  const enrollment = maybe<EnrollmentRow>(await client.from('lrn_enrollments').select('*').eq('id', uuid(enrollmentId, 'รหัสผลการเรียน')).maybeSingle());
  if (!enrollment) throw new AccessError('ไม่พบผลการเรียน', 404);
  const [course, learner] = await Promise.all([
    maybe<CourseRow>(await client.from('lrn_courses').select('*').eq('id', enrollment.course_id).maybeSingle()),
    maybe<LearnerRow>(await client.from('lrn_learners').select('*').eq('id', enrollment.learner_id).maybeSingle()),
  ]);
  // Not visible reads the same as not there: an id guessed from another company tells nothing.
  if (!course || !learner || !canSee(actor, enrollment, course, learner)) throw new AccessError('ไม่พบผลการเรียน', 404);
  return { enrollment, course, learner };
}

export async function resultDetail(actor: ToolsActor, enrollmentId: string): Promise<ResultDetail> {
  const client = db();
  const { enrollment, course, learner } = await loadVisible(client, actor, enrollmentId);
  const [lessons, progress, attempts] = await Promise.all([
    list<LessonRow>(await client.from('lrn_lessons').select('*').eq('course_id', course.id).order('position').limit(200)),
    list<LessonProgressRow>(await client.from('lrn_lesson_progress').select('*').eq('enrollment_id', enrollment.id).limit(200)),
    list<AttemptRow>(await client.from('lrn_attempts').select('*').eq('enrollment_id', enrollment.id).order('attempt_no').limit(200)),
  ]);
  const progressBy = new Map(progress.map(row => [row.lesson_id, row]));
  const counted = lessons.filter(lesson => lesson.required);
  const done = (counted.length ? counted : lessons).filter(lesson => progressBy.get(lesson.id)?.status === 'completed').length;
  return {
    ...toRow(enrollment, course, learner, lessons, done, attempts.filter(attempt => attempt.submitted_at).length),
    username: learner.username,
    extra_attempts: enrollment.extra_attempts,
    attempts_allowed: attemptsAllowed(course.max_attempts, enrollment.extra_attempts),
    can_grant: canManageCourse(actor, course) && course.max_attempts != null && enrollment.status !== 'passed',
    lessons: lessons.map(lesson => {
      const row = progressBy.get(lesson.id);
      return { id: lesson.id, title: lesson.title, type: lesson.type, required: lesson.required, status: row ? row.status : 'not_started', seconds_spent: row?.seconds_spent || 0, completed_at: row?.completed_at || null };
    }),
    attempt_list: attempts.map(attempt => ({
      attempt_no: attempt.attempt_no, percent: attempt.percent, passed: attempt.passed, score: attempt.score, max_score: attempt.max_score,
      started_at: attempt.started_at, submitted_at: attempt.submitted_at, detail: attempt.detail,
    })),
  };
}

/** The course owner gives more sittings to someone who has used them all; a failed result goes back to "กำลังเรียน". */
export async function grantAttempts(actor: ToolsActor, enrollmentId: string, count: unknown): Promise<ResultDetail> {
  const client = db();
  const { enrollment, course } = await loadVisible(client, actor, enrollmentId);
  if (!canManageCourse(actor, course)) throw new AccessError('เพิ่มสิทธิ์สอบได้เฉพาะผู้ดูแลหลักสูตรนี้');
  if (course.max_attempts == null) throw new LearnInputError('หลักสูตรนี้ไม่จำกัดจำนวนครั้งที่สอบ');
  if (enrollment.status === 'passed') throw new LearnInputError('ผู้เรียนผ่านหลักสูตรนี้แล้ว', 409);
  const n = typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= 5 ? count : null;
  if (!n) throw new LearnInputError('เพิ่มสิทธิ์สอบได้ครั้งละ 1–5 ครั้ง');
  if (enrollment.extra_attempts + n > 50) throw new LearnInputError('เพิ่มสิทธิ์สอบให้ผู้เรียนคนนี้ครบจำนวนสูงสุดแล้ว', 409);
  const patch = { extra_attempts: enrollment.extra_attempts + n, ...(enrollment.status === 'failed' ? { status: 'in_progress', completed_at: null } : {}) };
  const saved = maybe<EnrollmentRow>(await client.from('lrn_enrollments').update(patch).eq('id', enrollment.id).eq('extra_attempts', enrollment.extra_attempts).select('*').maybeSingle());
  if (!saved) throw new LearnInputError('ข้อมูลเพิ่งถูกแก้ไขโดยคนอื่น กรุณาโหลดใหม่', 409);
  return resultDetail(actor, enrollment.id);
}
