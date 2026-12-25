// Course maker side: courses, lessons, the question bank, uploads, publishing.
import { randomBytes } from 'node:crypto';
import { AccessError, type ToolsActor } from '@/lib/toolsSession';
import { canManageCourse } from './access';
import { CENTRAL, LEARN_BUCKET, LEARN_LIMITS, UPLOAD_RULES, type UploadKind } from './constants';
import { isUsableQuestion } from './grading';
import { bodyImagePaths } from './media';
import { all, byIds, db, isUniqueViolation, list, maybe, questionsWithOptions, signPaths, type Db } from './store';
import { LearnInputError, courseInput, idList, lessonInput, questionInput, uuid } from './validation';
import type { CourseRow, EnrollmentRow, LessonRow, ManageCourseDetail, ManageCourseListItem, QuestionRow } from './types';

const actorName = (actor: ToolsActor) => actor.username;

export async function loadCourse(client: Db, id: string): Promise<CourseRow> {
  const course = maybe<CourseRow>(await client.from('lrn_courses').select('*').eq('id', uuid(id, 'รหัสหลักสูตร')).maybeSingle());
  if (!course) throw new AccessError('ไม่พบหลักสูตร', 404);
  return course;
}
async function ownedCourse(client: Db, actor: ToolsActor, id: string): Promise<CourseRow> {
  const course = await loadCourse(client, id);
  if (!canManageCourse(actor, course)) throw new AccessError(course.company_id === CENTRAL ? 'หลักสูตรกลางแก้ไขได้เฉพาะผู้ดูแลระบบ' : 'ไม่มีสิทธิ์จัดการหลักสูตรของบริษัทอื่น');
  return course;
}
/** Lessons and questions change only while the course is a draft: what learners are taking stays as published. */
function assertDraft(course: CourseRow) {
  if (course.status !== 'draft') throw new LearnInputError(course.status === 'published' ? 'หลักสูตรเผยแพร่อยู่ กด "ถอนเผยแพร่เพื่อแก้ไข" ก่อนแก้บทเรียนหรือข้อสอบ' : 'หลักสูตรนี้เก็บเข้าคลังแล้ว', 409);
}
const lessonsOf = async (client: Db, courseId: string) => list<LessonRow>(await client.from('lrn_lessons').select('*').eq('course_id', courseId).order('position').order('id').limit(LEARN_LIMITS.lessons + 10));
const questionsOf = async (client: Db, courseId: string) => all<QuestionRow>(() => client.from('lrn_questions').select('*').eq('course_id', courseId).order('position').order('id'));

/** ?company=all (admin: every course) | all-central | <company id>. A company's SHE team sees its own courses only. */
export async function listCourses(actor: ToolsActor, company: string | null): Promise<ManageCourseListItem[]> {
  const client = db();
  const scope = actor.isAdmin ? (company && /^[a-z0-9_-]{1,40}$/.test(company) ? company : null) : actor.companyId;
  const courses = await all<CourseRow>(() => {
    let query = client.from('lrn_courses').select('*');
    if (scope) query = query.eq('company_id', scope);
    return query.order('updated_at', { ascending: false }).order('id');
  }, 2000);
  const ids = courses.map(course => course.id);
  const [lessons, questions, enrollments] = await Promise.all([
    byIds<{ id: string; course_id: string }>(client, 'lrn_lessons', 'course_id', ids, 'id, course_id', ['id']),
    byIds<{ id: string; course_id: string }>(client, 'lrn_questions', 'course_id', ids, 'id, course_id', ['id']),
    byIds<Pick<EnrollmentRow, 'id' | 'course_id' | 'learner_id' | 'status'>>(client, 'lrn_enrollments', 'course_id', ids, 'id, course_id, learner_id, status', ['id']),
  ]);
  const count = (rows: { course_id: string }[]) => rows.reduce((map, row) => map.set(row.course_id, (map.get(row.course_id) || 0) + 1), new Map<string, number>());
  const lessonCount = count(lessons); const questionCount = count(questions);
  const learners = new Map<string, Set<string>>(); const passed = new Map<string, Set<string>>();
  for (const row of enrollments) {
    learners.set(row.course_id, (learners.get(row.course_id) || new Set()).add(row.learner_id));
    if (row.status === 'passed') passed.set(row.course_id, (passed.get(row.course_id) || new Set()).add(row.learner_id));
  }
  return courses.map(course => ({
    ...course,
    lesson_count: lessonCount.get(course.id) || 0,
    question_count: questionCount.get(course.id) || 0,
    learners: learners.get(course.id)?.size || 0,
    passed: passed.get(course.id)?.size || 0,
    can_edit: canManageCourse(actor, course),
  }));
}

export async function courseDetail(actor: ToolsActor, id: string): Promise<ManageCourseDetail> {
  const client = db();
  const course = await ownedCourse(client, actor, id);
  const [lessons, questionRows, enrolled] = await Promise.all([
    lessonsOf(client, course.id),
    questionsOf(client, course.id),
    list<{ id: string }>(await client.from('lrn_enrollments').select('id').eq('course_id', course.id).limit(1000)),
  ]);
  const questions = await questionsWithOptions(client, questionRows);
  const files = await signPaths(client, [
    course.cover_path,
    ...lessons.flatMap(lesson => [lesson.video_provider === 'storage' ? lesson.video_ref : null, lesson.file_path, ...bodyImagePaths(lesson.body)]),
    ...questions.map(question => question.image_path),
  ]);
  return { course, lessons, questions, files, enrollments: enrolled.length, can_edit: true };
}

export async function createCourse(actor: ToolsActor, input: unknown): Promise<CourseRow> {
  const client = db();
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  let companyId = actor.companyId;
  if (actor.isAdmin) {
    companyId = typeof body.company_id === 'string' && body.company_id ? body.company_id : CENTRAL;
    if (companyId !== CENTRAL) {
      const company = maybe<{ company_id: string }>(await client.from('company_settings').select('company_id').eq('company_id', companyId).maybeSingle());
      if (!company) throw new LearnInputError('ไม่พบบริษัทที่เลือก');
    }
  }
  const values = courseInput(body, null);
  const row = maybe<CourseRow>(await client.from('lrn_courses').insert({ ...values, company_id: companyId, created_by: actorName(actor), updated_by: actorName(actor) }).select('*').single());
  if (!row) throw new Error('Course was not created');
  return row;
}

export async function updateCourse(actor: ToolsActor, id: string, input: unknown): Promise<CourseRow> {
  const client = db();
  const course = await ownedCourse(client, actor, id);
  if (course.status === 'archived') throw new LearnInputError('หลักสูตรนี้เก็บเข้าคลังแล้ว นำกลับมาเป็นร่างก่อนแก้ไข', 409);
  const values = courseInput(input, course.id);
  const row = maybe<CourseRow>(await client.from('lrn_courses').update({ ...values, updated_by: actorName(actor) }).eq('id', course.id).select('*').single());
  return row || course;
}

/** Everything a learner would trip over is checked before a course goes live. */
export async function publishProblems(client: Db, course: CourseRow): Promise<string[]> {
  const lessons = await lessonsOf(client, course.id);
  const problems: string[] = [];
  if (!lessons.length) problems.push('ยังไม่มีบทเรียน');
  for (const lesson of lessons) {
    const name = `บท "${lesson.title}"`;
    if (lesson.type === 'video') {
      if (!lesson.video_ref) problems.push(`${name} ยังไม่มีวิดีโอ`);
      else if (!lesson.duration_sec) problems.push(`${name} ยังไม่ได้ระบุความยาววิดีโอ`);
    }
    if (lesson.type === 'reading' && !lesson.body.trim()) problems.push(`${name} ยังไม่มีเนื้อหา`);
    if (lesson.type === 'file' && !lesson.file_path) problems.push(`${name} ยังไม่มีไฟล์`);
  }
  const usable = (await questionsWithOptions(client, await questionsOf(client, course.id))).filter(isUsableQuestion);
  const quiz = lessons.find(lesson => lesson.type === 'quiz');
  if (quiz && !usable.length) problems.push('มีบทแบบทดสอบ แต่คลังข้อสอบยังไม่มีข้อที่ใช้ได้');
  if (!quiz && usable.length) problems.push('มีข้อสอบในคลัง แต่ยังไม่ได้เพิ่มบทแบบทดสอบ');
  if (quiz && course.draw_count && course.draw_count > usable.length) problems.push(`ตั้งให้สุ่ม ${course.draw_count} ข้อ แต่คลังมีข้อที่ใช้ได้ ${usable.length} ข้อ`);
  if (lessons.length && !lessons.some(lesson => lesson.required)) problems.push('ต้องมีบทเรียนบังคับอย่างน้อยหนึ่งบท');
  return problems;
}

export async function setCourseStatus(actor: ToolsActor, id: string, action: 'publish' | 'unpublish' | 'archive' | 'restore'): Promise<CourseRow> {
  const client = db();
  const course = await ownedCourse(client, actor, id);
  let patch: Partial<CourseRow>;
  if (action === 'publish') {
    if (course.status !== 'draft') throw new LearnInputError('เผยแพร่ได้เฉพาะหลักสูตรที่เป็นร่าง', 409);
    const problems = await publishProblems(client, course);
    if (problems.length) throw new LearnInputError(`ยังเผยแพร่ไม่ได้: ${problems.join(' · ')}`, 409);
    patch = { status: 'published', version: course.version + 1, published_at: new Date().toISOString() };
  } else if (action === 'unpublish') {
    if (course.status !== 'published') throw new LearnInputError('หลักสูตรนี้ไม่ได้เผยแพร่อยู่', 409);
    patch = { status: 'draft' };
  } else if (action === 'archive') patch = { status: 'archived' };
  else {
    if (course.status !== 'archived') throw new LearnInputError('หลักสูตรนี้ไม่ได้อยู่ในคลัง', 409);
    patch = { status: 'draft' };
  }
  // The status seen above must still be the status now: two people pressing publish add one version, not two.
  const row = maybe<CourseRow>(await client.from('lrn_courses').update({ ...patch, updated_by: actorName(actor) }).eq('id', course.id).eq('status', course.status).select('*').maybeSingle());
  if (!row) throw new LearnInputError('สถานะหลักสูตรเพิ่งถูกเปลี่ยนโดยคนอื่น กรุณาโหลดใหม่', 409);
  return row;
}

/** Only a draft that nobody has taken can be removed; anything else is archived so results stay readable. */
export async function deleteCourse(actor: ToolsActor, id: string): Promise<void> {
  const client = db();
  const course = await ownedCourse(client, actor, id);
  if (course.status !== 'draft') throw new LearnInputError('ลบได้เฉพาะหลักสูตรที่เป็นร่าง หลักสูตรอื่นให้เก็บเข้าคลัง', 409);
  const taken = list<{ id: string }>(await client.from('lrn_enrollments').select('id').eq('course_id', course.id).limit(1));
  if (taken.length) throw new LearnInputError('หลักสูตรนี้มีผู้เรียนแล้ว จึงลบไม่ได้ ให้เก็บเข้าคลังแทน', 409);
  const { error } = await client.from('lrn_courses').delete().eq('id', course.id).eq('status', 'draft');
  if (error) throw error;
  const folder = `courses/${course.id}`;
  const { data } = await client.storage.from(LEARN_BUCKET).list(folder, { limit: 1000 });
  if (data?.length) await client.storage.from(LEARN_BUCKET).remove(data.map(object => `${folder}/${object.name}`)).catch(() => undefined);
}

export async function saveLesson(actor: ToolsActor, courseId: string, input: unknown): Promise<LessonRow> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  assertDraft(course);
  const { id, ...values } = lessonInput(input, course.id);
  try {
    if (id) {
      const existing = maybe<LessonRow>(await client.from('lrn_lessons').select('*').eq('id', id).eq('course_id', course.id).maybeSingle());
      if (!existing) throw new AccessError('ไม่พบบทเรียน', 404);
      if (existing.type !== values.type) throw new LearnInputError('เปลี่ยนชนิดบทเรียนไม่ได้ ให้ลบแล้วเพิ่มบทใหม่');
      const row = maybe<LessonRow>(await client.from('lrn_lessons').update(values).eq('id', id).eq('course_id', course.id).select('*').single());
      return row || existing;
    }
    const lessons = await lessonsOf(client, course.id);
    if (lessons.length >= LEARN_LIMITS.lessons) throw new LearnInputError(`หลักสูตรหนึ่งมีได้ไม่เกิน ${LEARN_LIMITS.lessons} บท`);
    const position = lessons.reduce((max, lesson) => Math.max(max, lesson.position), -1) + 1;
    const row = maybe<LessonRow>(await client.from('lrn_lessons').insert({ ...values, course_id: course.id, position }).select('*').single());
    if (!row) throw new Error('Lesson was not created');
    return row;
  } catch (error) {
    if (isUniqueViolation(error)) throw new LearnInputError('หลักสูตรหนึ่งมีแบบทดสอบได้หนึ่งบท', 409);
    throw error;
  }
}

export async function deleteLesson(actor: ToolsActor, courseId: string, lessonId: unknown): Promise<void> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  assertDraft(course);
  const { error } = await client.from('lrn_lessons').delete().eq('id', uuid(lessonId, 'รหัสบทเรียน')).eq('course_id', course.id);
  if (error) throw error;
}

/** ids = every lesson (or question) of the course in its new order. */
export async function reorder(actor: ToolsActor, courseId: string, table: 'lrn_lessons' | 'lrn_questions', input: unknown): Promise<void> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  assertDraft(course);
  const ids = idList(input, 'ลำดับ', table === 'lrn_lessons' ? LEARN_LIMITS.lessons : LEARN_LIMITS.questions);
  const current = table === 'lrn_lessons' ? (await lessonsOf(client, course.id)).map(row => row.id) : (await questionsOf(client, course.id)).map(row => row.id);
  if (current.length !== ids.length || current.some(id => !ids.includes(id))) throw new LearnInputError('รายการเพิ่งถูกแก้ไขโดยคนอื่น กรุณาโหลดใหม่', 409);
  for (const [position, id] of ids.entries()) {
    const { error } = await client.from(table).update({ position }).eq('id', id).eq('course_id', course.id);
    if (error) throw error;
  }
}

export async function saveQuestion(actor: ToolsActor, courseId: string, input: unknown): Promise<string> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  assertDraft(course);
  const { id, options, ...values } = questionInput(input, course.id);
  let questionId = id;
  if (questionId) {
    const existing = maybe<QuestionRow>(await client.from('lrn_questions').update(values).eq('id', questionId).eq('course_id', course.id).select('*').maybeSingle());
    if (!existing) throw new AccessError('ไม่พบข้อสอบ', 404);
  } else {
    const questions = await questionsOf(client, course.id);
    if (questions.length >= LEARN_LIMITS.questions) throw new LearnInputError(`คลังข้อสอบมีได้ไม่เกิน ${LEARN_LIMITS.questions} ข้อ`);
    const position = questions.reduce((max, question) => Math.max(max, question.position), -1) + 1;
    const row = maybe<QuestionRow>(await client.from('lrn_questions').insert({ ...values, course_id: course.id, position }).select('*').single());
    if (!row) throw new Error('Question was not created');
    questionId = row.id;
  }
  // Options are replaced as a set. The course is a draft here, so no sitting is reading them.
  const removed = await client.from('lrn_options').delete().eq('question_id', questionId);
  if (removed.error) throw removed.error;
  const inserted = await client.from('lrn_options').insert(options.map((option, position) => ({ ...option, question_id: questionId, position })));
  if (inserted.error) throw inserted.error;
  return questionId;
}

export async function deleteQuestion(actor: ToolsActor, courseId: string, questionId: unknown): Promise<void> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  assertDraft(course);
  const { error } = await client.from('lrn_questions').delete().eq('id', uuid(questionId, 'รหัสข้อสอบ')).eq('course_id', course.id);
  if (error) throw error;
}

/** A one-time URL the browser uploads straight to, so a large video never passes through the app server. */
export async function signUpload(actor: ToolsActor, courseId: string, input: Record<string, unknown>): Promise<{ path: string; signedUrl: string }> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  if (course.status === 'archived') throw new LearnInputError('หลักสูตรนี้เก็บเข้าคลังแล้ว', 409);
  const kind = (['video', 'file', 'image'] as UploadKind[]).find(item => item === input.kind);
  if (!kind) throw new LearnInputError('ชนิดไฟล์ไม่ถูกต้อง');
  const rule = UPLOAD_RULES[kind];
  const extension = rule.types[String(input.mime)];
  const size = Number(input.size);
  if (!extension) throw new LearnInputError(`รองรับ${rule.label}`);
  if (!Number.isFinite(size) || size <= 0 || size > rule.maxBytes) throw new LearnInputError(`รองรับ${rule.label}`);
  const path = `courses/${course.id}/${randomBytes(12).toString('hex')}.${extension}`;
  const { data, error } = await client.storage.from(LEARN_BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw error || new Error('Upload URL was not issued');
  return { path, signedUrl: data.signedUrl };
}

export async function signRead(actor: ToolsActor, courseId: string, path: unknown): Promise<string> {
  const client = db();
  const course = await ownedCourse(client, actor, courseId);
  if (typeof path !== 'string' || !new RegExp(`^courses/${course.id}/[a-f0-9]{24}\\.[a-z0-9]{2,5}$`).test(path)) throw new LearnInputError('ไม่พบไฟล์');
  const urls = await signPaths(client, [path]);
  if (!urls[path]) throw new AccessError('ไม่พบไฟล์', 404);
  return urls[path];
}
