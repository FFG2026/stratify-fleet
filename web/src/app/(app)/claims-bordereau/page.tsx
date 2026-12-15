import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getContext, canViewClaimsBordereau, orgName, isInsurerSide } from '@/lib/data';
import { rpc } from '@/lib/rest';
import { today } from '@/lib/dates';
import { PageHeader, Notice, Badge } from '@/components/ui';
import { MonthPicker, ParamSelect } from '@/components/ParamSelect';
import { PrintButton } from '@/components/ReportControls';
import { gbp, isMonth, monthStart, shortDate } from '@/lib/bordereau';
import { causeLabel, claimsBordereauRef, claimsTotals, liabilityLabel, monthEnd, monthStatusLabel, outcomeLabel, type ClaimsBordereauRow } from '@/lib/claims-bordereau';

export default async function ClaimsBordereau({ searchParams }: { searchParams: Promise<{ month?: string; insurer?: string }> }) {
  const ctx = await getContext();
  if (!ctx) redirect('/login');
  const header = <PageHeader crumb="FINANCE" title="Claims bordereau" subtitle="Every claim open in the month, with paid, reserve, incurred and recoveries movements." actions={<PrintButton />} />;
  if (ctx.demo && isInsurerSide(ctx)) return <>{header}<Notice>Not available in the demonstration workspace.</Notice></>;
  if (!canViewClaimsBordereau(ctx)) redirect('/');
  const sp = await searchParams;
  const insurers = ctx.orgs.filter(o => o.kind === 'insurer');
  const insurerId = insurers.find(i => i.id === sp.insurer)?.id ?? insurers[0]?.id;
  const month = isMonth(sp.month) ? sp.month : today().slice(0, 7);
  let rows: ClaimsBordereauRow[] = [], error = '';
  if (insurerId) {
    try { rows = await rpc<ClaimsBordereauRow[]>('insurer_claims_bordereau', { p_insurer: insurerId, p_month: monthStart(month) }); }
    catch (e) { error = e instanceof Error ? e.message : 'Unable to build the claims bordereau.'; }
  }
  const t = claimsTotals(rows);
  const uncoded = rows.filter(r => !r.cause).length;
  const csvHref = (layout?: string) => `/claims-bordereau/csv?month=${month}${insurerId ? '&insurer=' + insurerId : ''}${layout ? '&layout=' + layout : ''}`;
  return (
    <>
      {header}
      {insurers.length > 1 && <div className="filters"><ParamSelect name="insurer" label="Insurer" value={insurerId ?? ''} options={insurers.map(i => ({ value: i.id, label: i.name }))} /></div>}
      <div className="filters"><MonthPicker value={month} />
        {rows.length > 0 && <>
          <Link className="button" prefetch={false} href={csvHref()}>Download CSV</Link>
          <Link className="button" prefetch={false} href={csvHref('lloyds')}>Download Lloyd&rsquo;s-style CSV</Link>
        </>}</div>
      {error && <Notice alert>{error}</Notice>}
      {rows.length > 0 && (
        <div className="stats">
          <div className="stat"><div className="stat-label">Bordereau ref</div><div className="stat-number" style={{ fontSize: '1.1rem' }}>{claimsBordereauRef(orgName(ctx, insurerId), month)}</div><div className="stat-note">Position at {shortDate(monthEnd(month))}</div></div>
          <div className="stat"><div className="stat-label">Claims</div><div className="stat-number">{t.claims}</div><div className="stat-note">{t.newClaims} new · {t.closed} closed · {t.open} open at month end</div></div>
          <div className="stat"><div className="stat-label">Paid this month</div><div className="stat-number">{gbp(t.paid_this_month)}</div><div className="stat-note">{gbp(t.paid_to_date)} paid to date</div></div>
          <div className="stat"><div className="stat-label">Reserve outstanding</div><div className="stat-number">{gbp(t.reserve)}</div><div className="stat-note">At month end</div></div>
          <div className="stat"><div className="stat-label">Incurred</div><div className="stat-number">{gbp(t.incurred)}</div><div className="stat-note">{t.incurred_movement >= 0 ? '+' : '−'}{gbp(Math.abs(t.incurred_movement))} this month</div></div>
          <div className="stat"><div className="stat-label">Recoveries and salvage</div><div className="stat-number">{gbp(t.recoveries_to_date + t.salvage_to_date)}</div><div className="stat-note">{gbp(t.recoveries_this_month)} recovered this month</div></div>
          <div className="stat"><div className="stat-label">Net incurred</div><div className="stat-number">{gbp(t.net_incurred)}</div><div className="stat-note">Incurred less recoveries and salvage</div></div>
        </div>
      )}
      {uncoded > 0 && <Notice alert>{uncoded} {uncoded === 1 ? 'claim has' : 'claims have'} no cause of loss recorded. Set it on the claim page so the bordereau and any loss analysis are complete.</Notice>}
      <Notice>The position of every claim sent to {orgName(ctx, insurerId)} that was open at any point in the month, or whose figures changed in it, taken from the claim cost history at the end of the month and compared with the end of the month before. Incurred is paid plus reserve. The Lloyd&rsquo;s-style download uses column names modelled on the Lloyd&rsquo;s Coverholder Reporting Standards claims fields; check it against the reporting your binding authority or agreement requires. The customer never sees claim costs, cause or liability.</Notice>
      {!rows.length && !error && <div className="empty">No claims were open with this insurer in this month.</div>}
      {rows.length > 0 && (
        <div className="panel"><div className="table-scroll"><table>
          <thead><tr><th>Claim</th><th>Customer / policy</th><th>Vehicle</th><th>Loss</th><th>Notified</th><th>Cause</th><th>Liability</th><th>Status at month end</th><th>Paid this month</th><th>Paid to date</th><th>Reserve</th><th>Incurred</th><th>Movement</th><th>Recoveries</th><th>Net incurred</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.claim_id}>
              <td><Link prefetch={false} href={'/claims/' + r.claim_id}><strong>{r.reference}</strong></Link>{r.insurer_reference && <div className="subtext">{r.insurer_reference}</div>}{r.new_this_month && <> <Badge>New</Badge></>}</td>
              <td>{r.fleet_name}<div className="subtext">{r.policy_number ?? 'No policy at incident'}</div></td>
              <td><span className="registration">{r.registration}</span>{r.driver_name && <div className="subtext">{r.driver_name}</div>}</td>
              <td>{shortDate(r.incident_date)}{r.anyone_injured && <div className="subtext">Injury</div>}</td>
              <td>{shortDate(r.notified_date)}</td>
              <td>{r.cause ? causeLabel(r.cause) : <Badge warn>Not coded</Badge>}</td>
              <td>{liabilityLabel(r.liability)}</td>
              <td><Badge warn={r.status_at_month_end === 'reopened'}>{monthStatusLabel[r.status_at_month_end]}</Badge>{r.closed_date && <div className="subtext">{shortDate(r.closed_date)}{r.outcome ? ' · ' + outcomeLabel(r.outcome) : ''}</div>}</td>
              <td>{gbp(r.paid_this_month)}</td><td>{gbp(r.paid_to_date)}</td><td>{gbp(r.reserve)}</td><td><strong>{gbp(r.incurred)}</strong></td>
              <td>{r.incurred_movement < 0 ? '−' + gbp(-r.incurred_movement) : gbp(r.incurred_movement)}</td>
              <td>{gbp(r.recoveries_to_date)}{r.salvage_to_date > 0 && <div className="subtext">+ {gbp(r.salvage_to_date)} salvage</div>}</td>
              <td>{gbp(r.net_incurred)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr><th colSpan={8}>Total ({t.claims} claims)</th><th>{gbp(t.paid_this_month)}</th><th>{gbp(t.paid_to_date)}</th><th>{gbp(t.reserve)}</th><th>{gbp(t.incurred)}</th>
            <th>{t.incurred_movement < 0 ? '−' + gbp(-t.incurred_movement) : gbp(t.incurred_movement)}</th><th>{gbp(t.recoveries_to_date)}</th><th>{gbp(t.net_incurred)}</th></tr></tfoot>
        </table></div></div>
      )}
    </>
  );
}
