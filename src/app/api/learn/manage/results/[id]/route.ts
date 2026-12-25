import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/toolsSession';
import { requireLearnManager } from '@/lib/learn/access';
import { grantAttempts, resultDetail } from '@/lib/learn/results';
import { LearnInputError, record } from '@/lib/learn/validation';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearnManager(request);
    return NextResponse.json({ data: await resultDetail(actor, (await params).id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const actor = await requireLearnManager(request);
    const body = record(await request.json().catch(() => null));
    if (body.action !== 'grant-attempts') throw new LearnInputError('ไม่รู้จักคำสั่งนี้');
    return NextResponse.json({ data: await grantAttempts(actor, (await params).id, body.count) });
  } catch (error) {
    return apiError(error);
  }
}
