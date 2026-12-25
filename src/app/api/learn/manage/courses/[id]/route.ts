import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { requireLearnManager } from '@/lib/learn/access';
import { courseDetail, deleteCourse, deleteLesson, deleteQuestion, reorder, saveLesson, saveQuestion, setCourseStatus, signRead, signUpload, updateCourse } from '@/lib/learn/manage';
import { LearnInputError, record } from '@/lib/learn/validation';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearnManager(request);
    return NextResponse.json({ data: await courseDetail(actor, (await params).id) });
  } catch (error) {
    return apiError(error);
  }
}

/** One endpoint for every change to a course: { action, … }. Each action answers with the course as it now stands. */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearnManager(request);
    const id = (await params).id;
    const body = record(await request.json().catch(() => null));
    const action = String(body.action || '');
    if (action === 'upload-sign') return NextResponse.json({ data: await signUpload(actor, id, body) });
    if (action === 'file-url') return NextResponse.json({ data: { url: await signRead(actor, id, body.path) } });
    if (action === 'delete') { await deleteCourse(actor, id); return NextResponse.json({ data: { deleted: true } }); }

    if (action === 'update') await updateCourse(actor, id, body.course);
    else if (action === 'publish' || action === 'unpublish' || action === 'archive' || action === 'restore') await setCourseStatus(actor, id, action);
    else if (action === 'lesson-save') await saveLesson(actor, id, body.lesson);
    else if (action === 'lesson-delete') await deleteLesson(actor, id, body.lessonId);
    else if (action === 'lesson-order') await reorder(actor, id, 'lrn_lessons', body.ids);
    else if (action === 'question-save') await saveQuestion(actor, id, body.question);
    else if (action === 'question-delete') await deleteQuestion(actor, id, body.questionId);
    else if (action === 'question-order') await reorder(actor, id, 'lrn_questions', body.ids);
    else throw new LearnInputError('ไม่รู้จักคำสั่งนี้');
    return NextResponse.json({ data: await courseDetail(actor, id) });
  } catch (error) {
    return apiError(error);
  }
}
