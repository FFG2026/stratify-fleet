import { NextResponse, type NextRequest } from 'next/server';
import { getContext, canViewClaimsBordereau, orgName } from '@/lib/data';
import { rpc } from '@/lib/rest';
import { csv } from '@/lib/dates';
import { checkedId } from '@/lib/ids';
import { isMonth, monthStart } from '@/lib/bordereau';
import { claimsBordereauCsv, lloydsClaimsCsv, type ClaimsBordereauRow } from '@/lib/claims-bordereau';

export async function GET(request: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse('Please sign in.', { status: 401 });
  if (!canViewClaimsBordereau(ctx)) return new NextResponse('Not available for your role.', { status: 403 });
  const month = request.nextUrl.searchParams.get('month') ?? '';
  if (!isMonth(month)) return new NextResponse('Invalid month.', { status: 400 });
  const lloyds = request.nextUrl.searchParams.get('layout') === 'lloyds';
  try {
    const insurer = checkedId(request.nextUrl.searchParams.get('insurer') || ctx.orgs.find(o => o.kind === 'insurer')?.id);
    const rows = await rpc<ClaimsBordereauRow[]>('insurer_claims_bordereau', { p_insurer: insurer, p_month: monthStart(month) });
    const name = orgName(ctx, insurer);
    const body = csv(lloyds ? lloydsClaimsCsv(month, name, rows) : claimsBordereauCsv(month, name, rows));
    const file = `stratify-claims-bordereau-${lloyds ? 'lloyds-' : ''}${month}.csv`;
    return new NextResponse(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' } });
  } catch (error) { return new NextResponse(error instanceof Error ? error.message : 'Unable to export.', { status: 400 }); }
}
