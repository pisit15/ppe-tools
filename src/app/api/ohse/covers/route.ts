import { NextRequest, NextResponse } from 'next/server';
import { apiError, assertCompany, assertSameOrigin } from '@/lib/toolsSession';
import { requireOhseStaff } from '@/lib/ohse/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Vary': 'Cookie',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
};

/** GET → the category pictures of AMT in one row */
export async function GET(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireOhseStaff(request);
    assertCompany(actor, 'amt');
    const { amtCoverSheet } = await import('@/lib/ohse/amt-cover-data');
    return new NextResponse(new Uint8Array(Buffer.from(amtCoverSheet, 'base64')), { headers: { ...privateHeaders, 'Content-Type': 'image/webp' } });
  } catch (error) {
    const response = apiError(error);
    for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
    return response;
  }
}
