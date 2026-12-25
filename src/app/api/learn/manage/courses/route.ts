import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { requireLearnManager } from '@/lib/learn/access';
import { createCourse, listCourses } from '@/lib/learn/manage';

export const dynamic = 'force-dynamic';

/** Course makers: the courses this account may manage. ?company=<id> narrows the list for a Tools admin. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireLearnManager(request);
    return NextResponse.json({ data: await listCourses(actor, request.nextUrl.searchParams.get('company')) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireLearnManager(request);
    const course = await createCourse(actor, await request.json().catch(() => null));
    return NextResponse.json({ data: course }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
