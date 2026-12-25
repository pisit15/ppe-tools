import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { requireLearnManager } from '@/lib/learn/access';
import { listResults } from '@/lib/learn/results';

export const dynamic = 'force-dynamic';

/** Results this account may see (rule in src/lib/learn/results.ts). ?course=<id> narrows to one course. */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireLearnManager(request);
    return NextResponse.json({ data: await listResults(actor, request.nextUrl.searchParams.get('course')) });
  } catch (error) {
    return apiError(error);
  }
}
