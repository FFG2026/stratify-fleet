import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { getContext, homeFor, orgName } from '@/lib/data';
import { hireRecord } from '@/lib/hire-data';
import {
  canReadHire, canWriteHire, hireStatusLabel, depositLabel, rechargeLabel, positionLabel, fuelLabel, checklistItems, londonDateTime, gbp,
  hireCharge, hireDays, isLate, outstandingRecharge, type HireInspection, type HirePhoto
} from '@/lib/hire';
import { PageHeader, Notice, Badge } from '@/components/ui';
import { InspectionForm, HireEditForm, DamageEditor, AddDamageForm, SettleForm, ClaimLinkForm } from '@/components/HireForms';

function Report({ title, report, photos, demo }: { title: string; report?: HireInspection; photos: HirePhoto[]; demo: boolean }) {
  if (!report) return <section className="panel panel-body"><h2>{title}</h2><p>Not done yet.</p></section>;
  const shots = photos.filter(p => p.inspection_id === report.id && p.position !== 'signature'), signature = photos.find(p => p.inspection_id === report.id && p.position === 'signature');
  return <section className="panel panel-body"><h2>{title}</h2>
    <div className="hire-facts">
      <div><span>When</span><strong>{londonDateTime(report.inspected_at)}</strong></div>
      <div><span>Mileage</span><strong>{report.mileage.toLocaleString('en-GB')}</strong></div>
      <div><span>Fuel</span><strong>{fuelLabel(report.fuel_eighths)}</strong></div>
      <div><span>Signed by</span><strong>{report.signed_by}</strong></div>
    </div>
    <p className="form-note">{checklistItems.map(([k, t]) => (report.checklist[k] ? '✓ ' : '✗ ') + t).join(' · ')}</p>
    {report.existing_damage && <p><strong>Existing damage:</strong> {report.existing_damage}</p>}
    {report.notes && <p><strong>Notes:</strong> {report.notes}</p>}
    {demo ? <p className="form-note">Photos are not stored in the demonstration workspace.</p> : <div className="hire-photos">
      {shots.map(p => <figure key={p.id}><a href={'/crm/hire-photo/' + p.id} target="_blank" rel="noreferrer"><img src={'/crm/hire-photo/' + p.id} alt={positionLabel(p.position) + ' photo'} loading="lazy" /></a><figcaption>{positionLabel(p.position)}{p.note ? ' · ' + p.note : ''}</figcaption></figure>)}
      {signature && <figure><img src={'/crm/hire-photo/' + signature.id} alt="Customer signature" style={{ objectFit: 'contain' }} /><figcaption>Signature</figcaption></figure>}
    </div>}
  </section>;
}

export default async function HirePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext(); if (!ctx) redirect('/login'); if (!canReadHire(ctx)) redirect(homeFor(ctx));
  const { id } = await params;
  let record; try { record = await hireRecord(ctx, id); } catch { notFound(); }
  if (!record) notFound();
  const { hire, customer, inspections, photos, damage, claims } = record, disabled = !canWriteHire(ctx);
  const out = inspections.find(i => i.kind === 'check_out'), back = inspections.find(i => i.kind === 'check_in');
  const charge = hireCharge(hire), owed = damage.reduce((s, d) => s + outstandingRecharge(d), 0);
  const claimHref = '/claims/new?' + new URLSearchParams({ hire: hire.id, registration: hire.vehicle?.registration || '', driver: customer?.name || '' });
  return <>
    <PageHeader crumb="FLEET CRM · VEHICLE HIRE" title={hire.reference + ' · ' + (hire.vehicle?.registration || '')} subtitle={(customer?.name || 'Hire customer') + ' · ' + orgName(ctx, hire.fleet_id)}
      actions={<Link prefetch={false} className="button-link" href={'/crm?view=hire&fleet=' + hire.fleet_id}>← Hires</Link>} />
    {isLate(hire) && <Notice alert>This vehicle was due back {londonDateTime(hire.ends_at)}. Contact the customer or extend the hire.</Notice>}
    <section className="panel panel-body">
      <div className="panel-header" style={{ padding: 0, border: 0 }}><h2>Hire</h2><Badge warn={hire.status === 'returned' || isLate(hire)}>{hireStatusLabel(hire.status)}</Badge></div>
      <div className="hire-facts">
        <div><span>Vehicle</span><strong><Link prefetch={false} href={'/crm/vehicles/' + hire.vehicle_id}>{hire.vehicle?.registration}</Link></strong> <span className="subtext">{hire.vehicle?.make_model}</span></div>
        <div><span>Customer</span><strong>{customer?.name}</strong><span className="subtext">{[customer?.phone, customer?.email].filter(Boolean).join(' · ')}</span></div>
        <div><span>Goes out</span><strong>{londonDateTime(hire.starts_at)}</strong></div>
        <div><span>Due back</span><strong>{londonDateTime(hire.ends_at)}</strong></div>
        <div><span>Rate</span><strong>{gbp(hire.daily_rate)} / day</strong><span className="subtext">{hireDays(hire.starts_at, hire.ends_at)} days · {gbp(charge)}</span></div>
        <div><span>Deposit</span><strong>{gbp(hire.deposit)}</strong><span className="subtext">{depositLabel(hire.deposit_status)}{hire.deposit_retained != null ? ' · kept ' + gbp(hire.deposit_retained) : ''}</span></div>
        <div><span>Cover</span><strong>{hire.coverage_period_id ? 'On cover at check-out' : hire.status === 'booked' ? 'Checked at check-out' : '—'}</strong></div>
        {customer?.licence_number && <div><span>Licence</span><strong>{customer.licence_number}</strong><span className="subtext">{customer.licence_expires_on ? 'Expires ' + customer.licence_expires_on : ''}</span></div>}
      </div>
      {hire.named_drivers && <p><strong>Named drivers:</strong> {hire.named_drivers}</p>}
      {hire.notes && <p><strong>Notes:</strong> {hire.notes}</p>}
      {['booked', 'on_hire'].includes(hire.status) && !disabled && <details className="crm-disclosure"><summary>{hire.status === 'on_hire' ? 'Extend or edit the hire' : 'Edit or cancel the booking'}</summary><HireEditForm hire={hire} disabled={disabled} /></details>}
    </section>

    {hire.status === 'booked' && <section className="panel panel-body"><h2>Check out</h2><p>Record the vehicle’s condition with the customer before handing over the keys. The vehicle must be on cover.</p>{ctx.demo ? <Notice>Check-out is not available in the demonstration workspace.</Notice> : <InspectionForm hire={hire} mode="check_out" disabled={disabled} />}</section>}
    {hire.status === 'on_hire' && <section className="panel panel-body"><h2>Check in</h2><p>Walk round the vehicle with the customer. Compare with the check-out photos and record any new damage.</p>{ctx.demo ? <Notice>Check-in is not available in the demonstration workspace.</Notice> : <InspectionForm hire={hire} mode="check_in" outMileage={out?.mileage} disabled={disabled} />}</section>}

    <div className="hire-reports"><Report title="Check-out report" report={out} photos={photos} demo={ctx.demo} /><Report title="Check-in report" report={back} photos={photos} demo={ctx.demo} /></div>
    {out && back && <p className="form-note">{(back.mileage - out.mileage).toLocaleString('en-GB')} miles driven · fuel {fuelLabel(out.fuel_eighths)} out, {fuelLabel(back.fuel_eighths)} back.</p>}

    {(damage.length > 0 || hire.status === 'returned') && <section className="panel panel-body"><h2>Damage and recharges</h2>
      {owed > 0 && <p><strong>{gbp(owed)}</strong> still to collect from the customer.</p>}
      {damage.map(d => <div className="crm-task-card" key={d.id} style={{ marginTop: 12 }}>
        <div className="crm-task-heading"><strong>{d.area}</strong> <Badge>{positionLabel(d.severity)}</Badge> <Badge warn={['to_invoice', 'invoiced', 'disputed'].includes(d.recharge_status)}>{rechargeLabel(d.recharge_status)}</Badge></div>
        <p>{d.description}</p>
        <p className="form-note">Repair {gbp(d.repair_cost)} · recharge {gbp(d.recharge_amount)}{d.claim_id ? ' · linked to a claim' : ''}</p>
        {hire.status !== 'closed' && !disabled && <details className="crm-disclosure"><summary>Update recharge</summary><DamageEditor damage={d} disabled={disabled} /></details>}
      </div>)}
      {!damage.length && <p>No new damage was recorded at check-in.</p>}
      {hire.status === 'returned' && !disabled && <details className="crm-disclosure"><summary>＋ Add damage found later</summary><AddDamageForm hire={hire} disabled={disabled} /></details>}
    </section>}

    <section className="panel panel-body"><h2>Accidents and claims</h2>
      <p>If the vehicle had an accident during the hire, report it as a claim. The vehicle, hirer and date fill in for you, and the claim is linked to this hire.</p>
      {claims.map(c => <p key={c.id}><Link prefetch={false} href={'/claims/' + c.claim_id}>{c.claim?.reference || 'Claim'}</Link> · {c.claim ? londonDateTime(c.claim.incident_at) + ' · ' + c.claim.status.replaceAll('_', ' ') : ''}</p>)}
      {!disabled && ['on_hire', 'returned', 'closed'].includes(hire.status) && <div className="actions"><Link prefetch={false} className="button-link primary" href={claimHref}>Report an accident on this hire</Link></div>}
      {!disabled && ['on_hire', 'returned'].includes(hire.status) && <ClaimLinkForm hire={hire} disabled={disabled} />}
      {hire.status === 'booked' && <p className="form-note">Claims can be linked once the vehicle has gone out.</p>}
    </section>

    {hire.status === 'returned' && <section className="panel panel-body"><h2>Settle and close</h2><SettleForm hire={hire} damage={damage} disabled={disabled} /></section>}
  </>;
}
