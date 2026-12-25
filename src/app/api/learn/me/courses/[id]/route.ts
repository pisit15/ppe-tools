import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { requireLearner } from '@/lib/learn/access';
import { lessonContent, myCourse, recordProgress, startCourse, startQuiz, submitQuiz } from '@/lib/learn/learner';
import { LearnInputError, record } from '@/lib/learn/validation';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

/** The course with this learner's lesson states; ?lesson=<id> returns that lesson's content instead. */
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearner(request);
    const id = (await params).id;
    const lesson = request.nextUrl.searchParams.get('lesson');
    return NextResponse.json({ data: lesson ? await lessonContent(actor, id, lesson) : await myCourse(actor, id) });
  } catch (error) {
    return apiError(error);
  }
}

/** { action: 'start' | 'progress' | 'quiz-start' | 'quiz-submit', … } — the server decides what each one may change. */
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearner(request);
    const id = (await params).id;
    const body = record(await request.json().catch(() => null));
    const lesson = typeof body.lessonId === 'string' ? body.lessonId : '';
    switch (body.action) {
      case 'start': return NextResponse.json({ data: await startCourse(actor, id) });
      case 'progress': return NextResponse.json({ data: await recordProgress(actor, id, lesson, body) });
      case 'quiz-start': return NextResponse.json({ data: await startQuiz(actor, id, lesson) });
      case 'quiz-submit': return NextResponse.json({ data: await submitQuiz(actor, id, lesson, body) });
      default: throw new LearnInputError('ไม่รู้จักคำสั่งนี้');
    }
  } catch (error) {
    return apiError(error);
  }
}
