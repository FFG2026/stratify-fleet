import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getContext, canViewRates, orgName, isInsurerSide } from '@/lib/data';
import { rpc } from '@/lib/rest';
import { PageHeader, Notice, Badge } from '@/components/ui';
import { PrintButton } from '@/components/ReportControls';
import { gbp, shortDate } from '@/lib/bordereau';
import { londonShortDate } from '@/lib/dates';
import { statusLabel, type ClaimStatus } from '@/lib/claims';
import { bandLabel, burnBand, type BurnRow, type BurnMonth, type BurnClaim } from '@/lib/burn';

const monthLabel = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });

export default async function BurnRateDetail({ params, searchParams }: { params: Promise<{ policy: string }>; searchParams: Promise<{ insurer?: string }> }) {
  const ctx = await getContext();
  if (!ctx) redirect('/login');
  if (!isInsurerSide(ctx) || !canViewRates(ctx) || ctx.demo) redirect('/burn-rate');
  const { policy } = await params;
  const sp = await searchParams;
  const insurers = ctx.orgs.filter(o => o.kind === 'insurer');
  const insurerId = insurers.find(i => i.id === sp.insurer)?.id ?? insurers[0]?.id;
  if (!insurerId) notFound();
  let row: BurnRow | undefined, months: BurnMonth[] = [], claims: BurnClaim[] = [], error = '';
  try {
    const [rows, m, c] = await Promise.all([
      rpc<BurnRow[]>('insurer_burn_rate', { p_insurer: insurerId }),
      rpc<BurnMonth[]>('insurer_burn_months', { p_insurer: insurerId, p_policy: policy }),
      rpc<BurnClaim[]>('insurer_burn_claims', { p_insurer: insurerId, p_policy: policy })
    ]);
    row = rows.find(r => r.policy_id === policy); months = m; claims = c;
  } catch (e) { error = e instanceof Error ? e.message : 'Unable to load this policy.'; }
  if (!row && !error) notFound();
  const band = burnBand(row?.burn_rate_pct ?? null);
  const counted = claims.filter(c => c.counted), notCounted = claims.filter(c => !c.counted);
  const earned = months.reduce((s, m) => s + Number(m.earned_net), 0);
  const q = insurers.length > 1 ? '?insurer=' + insurerId : '';
  const claimRow = (c: BurnClaim) => (
    <tr key={c.claim_id} className={c.counted ? '' : 'muted'}>
      <td><Link href={'/claims/' + c.claim_id}>{c.reference}</Link></td><td>{londonShortDate(c.incident_at)}</td>
      <td><span className="registration">{c.registration}</span></td><td>{c.driver_name ?? '—'}</td><td>{statusLabel[c.status as ClaimStatus] ?? c.status}</td>
      <td>{c.counted ? gbp(c.paid) : '—'}</td><td>{c.counted ? gbp(c.reserve) : '—'}</td><td>{c.counted ? <strong>{gbp(Number(c.paid) + Number(c.reserve))}</strong> : '—'}</td>
    </tr>
  );
  return (
    <>
      <PageHeader crumb="FINANCE" title={row ? row.fleet_name : 'Burn rate'} subtitle={row ? `Policy ${row.policy_number}, from ${shortDate(row.period_from)}. What makes up the burn rate.` : ''} actions={<PrintButton />} />
      <p className="subtext"><Link href={'/burn-rate' + q}>← All policies</Link></p>
      {error && <Notice alert>{error}</Notice>}
      {row && (
        <div className="stats">
          <div className="stat"><div className="stat-label">Burn rate</div><div className="stat-number">{row.burn_rate_pct === null ? '—' : Number(row.burn_rate_pct).toFixed(1) + '%'}</div><div className="stat-note"><Badge warn={band === 'watch' || band === 'high'}>{bandLabel[band]}</Badge></div></div>
          <div className="stat"><div className="stat-label">Premium earned (net)</div><div className="stat-number">{gbp(row.earned_net)}</div><div className="stat-note">{months.length} months, before IPT</div></div>
          <div className="stat"><div className="stat-label">Claims incurred</div><div className="stat-number">{gbp(row.incurred)}</div><div className="stat-note">{gbp(row.paid)} paid + {gbp(row.reserve)} reserve</div></div>
        </div>
      )}
      {row && (
        <>
          <h2>Premium earned, by month</h2>
          <div className="panel"><div className="table-scroll"><table>
            <thead><tr><th>Month</th><th>Net premium earned</th></tr></thead>
            <tbody>{months.map(m => <tr key={m.month_start}><td>{monthLabel(m.month_start)}</td><td>{gbp(m.earned_net)}</td></tr>)}</tbody>
            <tfoot><tr><th>Total</th><th>{gbp(earned)}</th></tr></tfoot>
          </table></div></div>
          <h2>Claims counted</h2>
          <div className="panel"><div className="table-scroll"><table>
            <thead><tr><th>Claim</th><th>Incident</th><th>Vehicle</th><th>Driver</th><th>Status</th><th>Paid</th><th>Reserve</th><th>Incurred</th></tr></thead>
            <tbody>{counted.map(claimRow)}{counted.length === 0 && <tr><td colSpan={8}>No claims counted yet.</td></tr>}</tbody>
            <tfoot><tr><th colSpan={5}>Total ({counted.length} claims)</th><th>{gbp(row.paid)}</th><th>{gbp(row.reserve)}</th><th>{gbp(row.incurred)}</th></tr></tfoot>
          </table></div></div>
          {notCounted.length > 0 && (<>
            <h2>Not counted</h2>
            <p className="subtext">Claims still being reported to you, or with an incident before this period.</p>
            <div className="panel"><div className="table-scroll"><table>
              <thead><tr><th>Claim</th><th>Incident</th><th>Vehicle</th><th>Driver</th><th>Status</th><th>Paid</th><th>Reserve</th><th>Incurred</th></tr></thead>
              <tbody>{notCounted.map(claimRow)}</tbody>
            </table></div></div>
          </>)}
        </>
      )}
    </>
  );
}
