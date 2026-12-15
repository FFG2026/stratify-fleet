import { NextResponse, type NextRequest } from 'next/server';
import { getContext, canViewRates, isInsurerSide, orgName } from '@/lib/data';
import { rpc } from '@/lib/rest';
import { csv, today } from '@/lib/dates';
import { checkedId } from '@/lib/ids';
import { burnCsv, type BurnClaim, type BurnRow } from '@/lib/burn';

export async function GET(request: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse('Please sign in.', { status: 401 });
  if (ctx.demo || !isInsurerSide(ctx) || !canViewRates(ctx)) return new NextResponse('Not available for your role.', { status: 403 });
  try {
    const insurer = checkedId(request.nextUrl.searchParams.get('insurer') || ctx.orgs.find(o => o.kind === 'insurer')?.id);
    const rows = await rpc<BurnRow[]>('insurer_burn_rate', { p_insurer: insurer });
    const claims = (await Promise.all(rows.map(r => rpc<BurnClaim[]>('insurer_burn_claims', { p_insurer: insurer, p_policy: r.policy_id })
      .then(list => list.map(c => ({ ...c, policy_number: r.policy_number, fleet_name: r.fleet_name })))))).flat();
    const asAt = today();
    return new NextResponse(csv(burnCsv(orgName(ctx, insurer), asAt, rows, claims)), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="stratify-burn-rate-${asAt}.csv"`, 'Cache-Control': 'no-store' } });
  } catch (error) { return new NextResponse(error instanceof Error ? error.message : 'Unable to export.', { status: 400 }); }
}
