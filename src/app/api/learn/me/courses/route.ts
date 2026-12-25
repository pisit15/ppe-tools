import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { isLearnManager, requireLearner } from '@/lib/learn/access';
import { listMyCourses } from '@/lib/learn/learner';

export const dynamic = 'force-dynamic';

/** The signed-in person's courses with their own progress. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireLearner(request);
    return NextResponse.json({ data: { ...(await listMyCourses(actor)), can_manage: isLearnManager(actor) } });
  } catch (error) {
    return apiError(error);
  }
}
