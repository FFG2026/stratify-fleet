import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, isInsurerSide, canViewRates, orgName } from '@/lib/data';
import { PageHeader, Notice, Badge, fmt } from '@/components/ui';
import { ParamSelect } from '@/components/ParamSelect';
import { PrintButton } from '@/components/PrintButton';
import { gbp, shortDate } from '@/lib/bordereau';
import { bandLabel } from '@/lib/burn';
import { causeLabel } from '@/lib/claims-bordereau';
import { statusLabel as claimStatusLabel, type ClaimStatus } from '@/lib/claims';
import { typeLabel } from '@/lib/referrals';
import { formatDuration } from '@/lib/inbox';
import { londonShortDate } from '@/lib/dates';
import { controlCentre, thresholds, type ControlCentre } from '@/lib/control-centre';
import { loadControlCentre } from '@/lib/control-centre-data';
import { demoControlCentre } from '@/lib/control-centre-demo';

export const metadata = { title: 'Control centre' };

const money = (n: number | null) => (n === null ? '—' : '£' + Math.round(n).toLocaleString('en-GB'));
const pct = (n: number | null) => (n === null ? '—' : n.toFixed(1) + '%');
const days = (n: number | null) => (n === null ? '—' : n < 1 ? 'Same day' : `${n.toFixed(1)} days`);
const ownerLabel = { customer: 'Customer', tpa: 'TPA', insurer: 'Insurer' } as const;
const claimStatus = (s: string) => claimStatusLabel[s as ClaimStatus] ?? s;
const reportLabel = { locked: 'Locked', provisional: 'Run, not locked', missing: 'Not run' } as const;

export default async function ControlCentrePage({ searchParams }: { searchParams: Promise<{ insurer?: string }> }) {
  const ctx = await getContext();
  if (!ctx) redirect('/login');
  if (!isInsurerSide(ctx)) redirect('/');
  const sp = await searchParams;
  const insurers = ctx.orgs.filter(o => o.kind === 'insurer');
  const insurerId = insurers.find(i => i.id === sp.insurer)?.id ?? insurers[0]?.id;
  const premium = ctx.demo || canViewRates(ctx);
  const header = <PageHeader crumb="INSURER" title="Control centre" subtitle="What needs your attention, and how the book is performing." actions={<PrintButton />} />;
  if (!ctx.demo && !insurerId) return <>{header}<div className="empty">No insurer is linked to your account yet.</div></>;
  let cc: ControlCentre;
  try { cc = controlCentre(ctx.demo ? demoControlCentre(new Date()) : await loadControlCentre(insurerId!, premium)); }
  catch (e) { return <>{header}<Notice alert>{e instanceof Error ? e.message : 'Unable to load the control centre.'}</Notice></>; }
  const p = cc.performance, cl = cc.claims;
  const high = cc.exceptions.filter(e => e.severity === 'high').length;
  const insurerName = ctx.demo ? 'Alder Mutual' : orgName(ctx, insurerId);

  return (
    <>
      {header}
      {insurers.length > 1 && !ctx.demo && <div className="filters"><ParamSelect name="insurer" label="Insurer" value={insurerId ?? ''} options={insurers.map(i => ({ value: i.id, label: i.name }))} /></div>}
      {ctx.demo && <Notice>Demonstration figures for a fictional insurer, Alder Mutual. The claims listed are a sample, so they do not add up to the book totals. In a live login every number comes from the register, claims and month-end records.</Notice>}

      {/* ---- performance */}
      <section className="panel" aria-label="Book performance">
        <div className="panel-header"><div><h2>How the book is performing</h2><p className="subtext">{insurerName} · {fmt(p.onCover)} vehicles on cover today</p></div>{premium && <Link prefetch={false} className="textbtn" href="/burn-rate">Burn rate by policy →</Link>}</div>
        <div className="stats cc-stats">
          <div className="stat"><div className="stat-label">Premium written (net)</div><div className="stat-number">{premium ? money(p.written) : '—'}</div><div className="stat-note">{premium ? (p.written === null ? 'No locked months this year' : `${p.writtenMonths} locked month${p.writtenMonths === 1 ? '' : 's'} this year`) : 'Needs rates access'}</div></div>
          <div className="stat"><div className="stat-label">Premium earned (net)</div><div className="stat-number">{premium ? money(p.earned) : '—'}</div><div className="stat-note">{premium ? 'Rolling 12 months, before IPT' : 'Needs rates access'}</div></div>
          <div className="stat"><div className="stat-label">Claims incurred</div><div className="stat-number">{premium ? money(p.incurred) : '—'}</div><div className="stat-note">Paid plus reserve, same 12 months</div></div>
          <div className="stat"><div className="stat-label">Loss ratio (burn rate)</div><div className="stat-number">{premium ? pct(p.ratio) : '—'}</div><div className="stat-note">{premium && p.ratio !== null ? bandLabel[p.ratio < 60 ? 'good' : p.ratio < 80 ? 'watch' : 'high'] : 'Incurred ÷ earned'}</div></div>
        </div>
        <div className="panel-body cc-calc">
          <p className="subtext"><strong>How these are calculated.</strong> Written is the net premium on month-end reconciliations locked so far this calendar year. Earned is net premium (before IPT) for each vehicle-day on cover from the later of the policy start{p.periodFrom ? ` (earliest ${shortDate(p.periodFrom)})` : ''} and 12 months ago, up to today. Incurred is paid plus reserve on claims sent to the insurer with an incident in that period. Loss ratio = incurred ÷ earned × 100. Guide bands: under 60% healthy, 60–80% watch, over 80% high.</p>
          {p.paid !== null && <p className="subtext">Across all claims shown here: {money(p.paid)} paid to date and {money(p.reserve)} reserve outstanding on open claims.</p>}
        </div>
      </section>

      {/* ---- attention */}
      <section className="panel" aria-label="Needs attention">
        <div className="panel-header"><div><h2>Needs your attention</h2><p className="subtext">{cc.exceptions.length ? `${cc.exceptions.length} item${cc.exceptions.length === 1 ? '' : 's'}, ${high} urgent. Most urgent first.` : 'Nothing outstanding.'}</p></div></div>
        {cc.exceptions.length > 0 && <div className="table-scroll"><table>
          <thead><tr><th>Priority</th><th>Area</th><th>Item</th><th>Waiting</th><th>Who owns it</th><th></th></tr></thead>
          <tbody>{cc.exceptions.slice(0, 40).map(e => (
            <tr key={e.key}>
              <td><span className={'cc-sev cc-' + e.severity}>{e.severity === 'high' ? 'Urgent' : 'Review'}</span></td>
              <td>{e.area}</td>
              <td><strong>{e.title}</strong><span className="subtext">{e.detail}</span></td>
              <td>{e.since ? formatDuration(Date.now() - Date.parse(e.since)) : '—'}</td>
              <td className="cc-wrap">{e.owner}</td>
              <td><Link prefetch={false} href={e.href}>Open →</Link></td>
            </tr>
          ))}</tbody>
        </table></div>}
        {cc.exceptions.length > 40 && <p className="subtext cc-pad">Showing the first 40.</p>}
      </section>

      {/* ---- deteriorating fleets */}
      <section className="panel" id="fleets" aria-label="Fleet experience">
        <div className="panel-header"><div><h2>Fleet experience</h2><p className="subtext">Fleets whose claims experience is getting worse are listed first. Incidents compare the last {thresholds.trendWindowDays} days with the {thresholds.trendWindowDays} days before.</p></div></div>
        <div className="table-scroll"><table>
          <thead><tr><th>Customer</th><th>On cover</th><th>Burn rate</th><th>Incidents</th><th>Open</th><th>Why it is flagged</th></tr></thead>
          <tbody>{cc.fleets.map(f => (
            <tr key={f.fleet_id}>
              <td><strong>{f.fleet_name}</strong></td><td>{fmt(f.on_cover)}</td>
              <td>{premium ? <>{pct(f.burn_pct)} <Badge warn={f.band === 'watch' || f.band === 'high'}>{bandLabel[f.band]}</Badge></> : '—'}</td>
              <td>{f.recent} <span className="subtext">was {f.prior}</span></td><td>{f.open}</td>
              <td className="cc-wrap">{f.reasons.length ? <span className="clock-overdue">{f.reasons.join(' · ')}</span> : <span className="muted">No concerns</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {!cc.fleets.length && <div className="empty">No fleets yet.</div>}
      </section>

      {/* ---- renewals */}
      <section className="panel" aria-label="Upcoming renewals">
        <div className="panel-header"><div><h2>Upcoming renewals</h2><p className="subtext">Policies ending in the next {thresholds.renewalWindowDays} days, with the fleet&rsquo;s experience to take into the renewal.</p></div></div>
        {cc.renewals.length ? <div className="table-scroll"><table>
          <thead><tr><th>Customer</th><th>Ends</th><th>Burn rate</th><th>Open claims</th><th>Incidents, last {thresholds.trendWindowDays} days</th></tr></thead>
          <tbody>{cc.renewals.map(r => (
            <tr key={r.id}><td><strong>{r.fleet_name}</strong><span className="subtext">{r.policy_number}</span></td><td>{shortDate(r.valid_to)}<span className="subtext">{r.daysLeft} days</span></td>
              <td>{premium && r.trend ? <>{pct(r.trend.burn_pct)} <Badge warn={r.trend.band === 'watch' || r.trend.band === 'high'}>{bandLabel[r.trend.band]}</Badge></> : '—'}</td><td>{r.trend?.open ?? 0}</td><td>{r.trend?.recent ?? 0}</td></tr>
          ))}</tbody>
        </table></div> : <div className="empty">No renewals in the next {thresholds.renewalWindowDays} days.</div>}
        <p className="subtext cc-pad">Fleet limits (maximum vehicles, value or exposure) will show here once the insurer&rsquo;s authority rules are set.</p>
      </section>

      <div className="grid-two">
        {/* ---- authorisations */}
        <section className="panel" aria-label="Vehicles awaiting authorisation">
          <div className="panel-header"><div><h2>Vehicles awaiting authorisation</h2><p className="subtext">Longest wait first. Over {thresholds.referralWaitHours} hours is marked overdue.</p></div><Link prefetch={false} className="textbtn" href="/referrals">All →</Link></div>
          {cc.authorisations.length ? <div className="table-scroll"><table>
            <thead><tr><th>Vehicle</th><th>Waiting</th><th>Decision with</th></tr></thead>
            <tbody>{cc.authorisations.map(a => (
              <tr key={a.id}>
                <td><span className="registration">{a.registration}</span><span className="subtext">{a.fleet_name} · {typeLabel(a.vehicle_type)}</span></td>
                <td className={a.overdue ? 'clock-overdue' : ''}>{formatDuration(a.waitingMs)}</td>
                <td className="cc-wrap">{a.owner}</td>
              </tr>
            ))}</tbody>
          </table></div> : <div className="empty">No vehicles waiting.</div>}
        </section>

        {/* ---- reports */}
        <section className="panel" aria-label="Month-end reports">
          <div className="panel-header"><div><h2>Month-end reports · {cc.reportMonth}</h2><p className="subtext">Each policy in force last month needs a locked reconciliation before the bordereaux are final.</p></div><Link prefetch={false} className="textbtn" href="/reconciliation">Reconciliation →</Link></div>
          {cc.reports.length ? <div className="table-scroll"><table>
            <thead><tr><th>Customer</th><th>Policy</th><th>Reconciliation</th></tr></thead>
            <tbody>{cc.reports.map(r => (
              <tr key={r.policy_id}><td>{r.fleet_name}</td><td>{r.policy_number}</td><td>{r.state === 'locked' ? <Badge>{reportLabel.locked}</Badge> : <Badge warn>{reportLabel[r.state]}</Badge>}</td></tr>
            ))}</tbody>
          </table></div> : <div className="empty">No policies were in force last month.</div>}
          <p className="subtext cc-pad">Bordereaux for {cc.reportMonth}: {premium ? <Link prefetch={false} href={`/bordereau?month=${cc.reportMonth}`}>premium</Link> : 'premium'} · <Link prefetch={false} href={`/claims-bordereau?month=${cc.reportMonth}`}>claims</Link>.</p>
        </section>
      </div>

      {/* ---- claims oversight */}
      <section className="panel" id="claims" aria-label="Claims oversight">
        <div className="panel-header"><div><h2>Claims oversight</h2><p className="subtext">Open claims, how quickly they reach you, where the money is moving, and who owns the next step.</p></div><Link prefetch={false} className="textbtn" href="/claims">Claims inbox →</Link></div>
        <div className="stats cc-stats">
          <div className="stat"><div className="stat-label">Open claims</div><div className="stat-number">{fmt(cl.open)}</div><div className="stat-note">{cl.byOwner.map(o => `${o.count} with ${o.key === 'tpa' ? 'a TPA' : ownerLabel[o.key as keyof typeof ownerLabel].toLowerCase()}`).join(' · ') || 'None open'}</div></div>
          <div className="stat"><div className="stat-label">Incident to notification</div><div className="stat-number">{days(cl.medianNotifiedDays)}</div><div className="stat-note">Median, last 12 months · {cl.lateNotified} of {cl.sent12m} over {thresholds.lateNotificationDays} days</div></div>
          <div className="stat"><div className="stat-label">Reserve outstanding</div><div className="stat-number">{money(p.reserve)}</div><div className="stat-note">{cl.reserveMovement === 0 ? `No change in ${thresholds.reserveWindowDays} days` : `${cl.reserveMovement > 0 ? 'Up' : 'Down'} ${money(Math.abs(cl.reserveMovement))} in ${thresholds.reserveWindowDays} days`}</div></div>
          <div className="stat"><div className="stat-label">Large losses</div><div className="stat-number">{fmt(cl.large.length)}</div><div className="stat-note">Incurred {money(thresholds.largeLoss)} or more</div></div>
        </div>
        <div className="cc-breakdowns">
          <Breakdown title="By age (since sent)" rows={cl.byAge.map(b => ({ label: b.label, count: b.count }))} />
          <Breakdown title="By status" rows={cl.byStatus.map(s => ({ label: claimStatus(s.key), count: s.count, reserve: s.reserve }))} />
          <Breakdown title="By customer" rows={cl.byFleet.map(s => ({ label: s.key, count: s.count, reserve: s.reserve }))} />
          <Breakdown title="By cause" rows={cl.byCause.map(s => ({ label: causeLabel(s.key === 'not_coded' ? null : s.key), count: s.count, reserve: s.reserve }))} />
        </div>
      </section>

      <div className="grid-two">
        <section className="panel" aria-label="Reserve changes and large losses">
          <div className="panel-header"><div><h2>Reserve changes · last {thresholds.reserveWindowDays} days</h2><p className="subtext">Largest movement first. Large losses are marked.</p></div></div>
          {cl.reserveMoves.length ? <div className="table-scroll"><table>
            <thead><tr><th>Claim</th><th>Paid</th><th>Reserve</th><th>Change</th><th>Incurred</th></tr></thead>
            <tbody>{cl.reserveMoves.slice(0, 15).map(v => (
              <tr key={v.id}><td><Link prefetch={false} href={'/claims/' + v.id}>{v.reference}</Link>{v.large && <> <Badge warn>Large loss</Badge></>}<span className="subtext">{v.fleet_name} · {v.registration}</span></td>
                <td>{gbp(v.position!.paid)}</td><td>{gbp(v.position!.reserve)}</td>
                <td className={v.position!.reserveChange > 0 ? 'clock-overdue' : ''}>{v.position!.reserveChange > 0 ? '+' : '−'}{gbp(Math.abs(v.position!.reserveChange))}</td><td>{gbp(v.position!.incurred)}</td></tr>
            ))}</tbody>
          </table></div> : <div className="empty">No reserve changes in the last {thresholds.reserveWindowDays} days.</div>}
        </section>

        <section className="panel" aria-label="Repeat incidents">
          <div className="panel-header"><div><h2>Repeat incidents</h2><p className="subtext">The same vehicle or driver with two or more incidents in 12 months.</p></div></div>
          {cl.repeats.length ? <div className="table-scroll"><table>
            <thead><tr><th>Vehicle or driver</th><th>Incidents</th><th>Claims</th></tr></thead>
            <tbody>{cl.repeats.slice(0, 15).map(r => (
              <tr key={r.kind + r.label + r.fleet_name}><td>{r.kind === 'vehicle' ? <span className="registration">{r.label}</span> : <strong>{r.label}</strong>}<span className="subtext">{r.kind === 'vehicle' ? 'Vehicle' : 'Driver'} · {r.fleet_name}</span></td><td>{r.count}</td><td className="cc-wrap">{r.references.join(', ')}</td></tr>
            ))}</tbody>
          </table></div> : <div className="empty">No repeat incidents.</div>}
        </section>
      </div>

      <section className="panel" aria-label="Open claims and owners">
        <div className="panel-header"><div><h2>Open claims and who owns the next step</h2><p className="subtext">Oldest first. The customer owns it while answering a request, a TPA while it is routed to them without a recommendation, otherwise the insurer.</p></div></div>
        {cl.list.length ? <div className="table-scroll"><table>
          <thead><tr><th>Claim</th><th>Incident</th><th>Notified after</th><th>Age</th><th>Status</th><th>Cause</th><th>Incurred</th><th>Next step with</th></tr></thead>
          <tbody>{cl.list.slice(0, 50).map(v => (
            <tr key={v.id}>
              <td><Link prefetch={false} href={'/claims/' + v.id}>{v.reference}</Link>{v.anyone_injured && <> <Badge warn>Injury</Badge></>}{v.on_cover_at_incident === false && <> <Badge warn>Cover after incident</Badge></>}<span className="subtext">{v.fleet_name} · {v.registration}{v.driver_name ? ' · ' + v.driver_name : ''}</span></td>
              <td>{londonShortDate(v.incident_at)}</td>
              <td className={(v.notifiedDays ?? 0) > thresholds.lateNotificationDays ? 'clock-overdue' : ''}>{days(v.notifiedDays)}</td>
              <td>{v.ageDays} days</td>
              <td>{claimStatus(v.status)}{v.overdueRequest && <span className="subtext clock-overdue">Reply overdue</span>}</td>
              <td>{causeLabel(v.cause)}</td>
              <td>{v.position ? gbp(v.position.incurred) : '—'}</td>
              <td className="cc-wrap">{v.owner.label}</td>
            </tr>
          ))}</tbody>
        </table></div> : <div className="empty">No open claims.</div>}
        {cl.list.length > 50 && <p className="subtext cc-pad">Showing the 50 oldest. <Link prefetch={false} href="/claims">See every claim →</Link></p>}
      </section>
    </>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { label: string; count: number; reserve?: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.count));
  return (
    <div className="cc-breakdown">
      <h3>{title}</h3>
      {rows.length ? rows.map(r => (
        <div className="cc-bar-row" key={r.label}>
          <span className="cc-bar-label" title={r.label}>{r.label}</span>
          <span className="cc-bar"><span style={{ width: `${(r.count / max) * 100}%` }} /></span>
          <span className="cc-bar-value">{r.count}{r.reserve ? <span className="subtext">{money(r.reserve)} reserve</span> : null}</span>
        </div>
      )) : <p className="muted">None open.</p>}
    </div>
  );
}
