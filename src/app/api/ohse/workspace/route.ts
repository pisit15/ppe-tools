import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany } from '@/lib/toolsSession';
import { getWorkspace, requireOhseStaff } from '@/lib/ohse/server';

export const dynamic = 'force-dynamic';

/** GET ?company= → sections, register, monitoring plan and recorded skips in one answer */
export async function GET(request: NextRequest) {
  try {
    const actor = await requireOhseStaff(request);
    const company = request.nextUrl.searchParams.get('company') || (actor.isAdmin ? 'amt' : actor.companyId);
    assertCompany(actor, company, true);
    return NextResponse.json({ data: await getWorkspace(company) });
  } catch (error) { return apiError(error); }
}
