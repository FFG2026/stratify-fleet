import Link from 'next/link';
import { orgName } from '@/lib/data';
import { hireList, hireSummary, hireCustomers, hireVehicles } from '@/lib/hire-data';
import { hireStatuses, hireStatusLabel, londonDateTime, gbp, isLate, type Hire } from '@/lib/hire';
import { Stats, Badge, Pagination } from '@/components/ui';
import { ParamSelect } from '@/components/ParamSelect';
import { HireBookingForm, HireCustomerForm } from '@/components/HireForms';
import type { Context } from '@/lib/types';

type Fleet = { id: string; name: string };
type Params = { q?: string; offset?: string; hire_status?: string; hire_view?: string };

function HireCard({ h, ctx }: { h: Hire; ctx: Context }) {
  return <Link prefetch={false} href={'/crm/hires/' + h.id} className="crm-task-card" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
    <div className="crm-task-heading"><strong className="registration">{h.vehicle?.registration}</strong> {isLate(h) && <Badge warn>Overdue back</Badge>}</div>
    <p style={{ margin: '6px 0' }}>{h.customer?.name}</p>
    <span className="subtext">{londonDateTime(h.starts_at)} → {londonDateTime(h.ends_at)}</span>
    <span className="subtext">{h.reference} · {orgName(ctx, h.fleet_id)}</span>
  </Link>;
}

// The "Hire" tab of the fleet CRM. Returned as JSX from an async function so the page's error handling covers it.
export async function hireView(ctx: Context, p: Params, fleet: string, fleets: Fleet[], disabled: boolean, base: URLSearchParams, link: (v: string) => string) {
  const sub = p.hire_view === 'customers' ? 'customers' : 'board';
  const tabs = <div className="actions" style={{ marginBottom: 16 }}>
    <Link prefetch={false} className={'button-link' + (sub === 'board' ? ' primary' : '')} href={link('hire')}>Hires</Link>
    <Link prefetch={false} className={'button-link' + (sub === 'customers' ? ' primary' : '')} href={link('hire') + '&hire_view=customers'}>Hire customers</Link>
  </div>;
  if (sub === 'customers') {
    const customers = await hireCustomers(ctx, fleet, p.q);
    return <>{tabs}<section className="panel"><div className="table-scroll"><table><thead><tr><th>Customer</th><th>Fleet</th><th>Contact</th><th>Licence</th><th>Notes</th></tr></thead><tbody>
      {customers.map(c => <tr key={c.id}><td><strong>{c.name}</strong>{c.blocked && <> <Badge warn>Do not hire</Badge></>}<span className="subtext">{c.company}</span></td><td>{orgName(ctx, c.fleet_id)}</td><td>{c.email || '—'}<span className="subtext">{c.phone}</span></td><td>{c.licence_number || '—'}<span className="subtext">{c.licence_expires_on ? 'Expires ' + c.licence_expires_on : ''}</span></td><td className="crm-note-cell">{c.notes || '—'}</td></tr>)}
    </tbody></table></div>{!customers.length && <div className="empty">No hire customers yet.</div>}</section>
      <section className="panel panel-body"><h2>Add a hire customer</h2><HireCustomerForm fleets={fleets} fleet={fleet} disabled={disabled} /></section>
      {!disabled && customers.slice(0, 50).map(c => <details className="panel panel-body crm-disclosure" key={c.id}><summary>Edit customer: {c.name}</summary><HireCustomerForm fleets={fleets} fleet={fleet} disabled={disabled} customer={c} /></details>)}</>;
  }
  const [s, page, open, customers, vehicles] = await Promise.all([
    hireSummary(ctx, fleet), p.hire_status ? hireList(ctx, { ...p, fleet }) : Promise.resolve(null), hireList(ctx, { fleet, q: p.q, open: true }),
    hireCustomers(ctx, fleet), hireVehicles(ctx, fleet)
  ]);
  const board = ['booked', 'on_hire', 'returned'] as const;
  return <>{tabs}
    <Stats items={[
      ['On hire', s.onHire, 'Vehicles out with customers', link('hire') + '&hire_status=on_hire'], ['Overdue back', s.late, 'Past their return time', link('hire') + '&hire_status=on_hire'],
      ['Going out', s.goingOut, 'Booked to start within 24 hours', link('hire') + '&hire_status=booked'], ['Recharges to collect', gbp(s.recharges), s.toSettle + ' returned hires to settle', link('hire') + '&hire_status=returned']
    ]} />
    <div className="crm-intro"><div><span className="eyebrow">Vehicle hire</span><h2>Who has each vehicle, and the condition it came back in.</h2><p>Book hires, check vehicles out and in with photos and a signature, and recharge damage. A vehicle only goes out when it is on cover.</p></div><a className="button-link primary" href="#new-hire">＋ Book a hire</a></div>
    <div className="filters"><ParamSelect name="hire_status" label="Hire status" value={p.hire_status || ''} resetParams={['offset']} options={[{ value: '', label: 'Open hires board' }, ...hireStatuses.map(x => ({ value: x, label: hireStatusLabel(x) }))]} /></div>
    {page ? <section className="panel"><div className="table-scroll"><table><thead><tr><th>Hire</th><th>Customer</th><th>Out</th><th>Back</th><th>Status</th></tr></thead><tbody>
      {page.rows.map(h => <tr key={h.id}><td><Link prefetch={false} href={'/crm/hires/' + h.id}><strong className="registration">{h.vehicle?.registration}</strong></Link><span className="subtext">{h.reference}</span></td><td>{h.customer?.name}</td><td>{londonDateTime(h.checked_out_at || h.starts_at)}</td><td>{londonDateTime(h.returned_at || h.ends_at)}</td><td><Badge warn={isLate(h)}>{isLate(h) ? 'Overdue back' : hireStatusLabel(h.status)}</Badge></td></tr>)}
    </tbody></table></div>{!page.total && <div className="empty">No hires match.</div>}<Pagination total={page.total} offset={page.offset} base={base} /></section>
      : <><p className="form-note">Showing the first {open.rows.length} of {open.total} open hires.</p><div className="crm-board" style={{ gridTemplateColumns: 'repeat(3,minmax(245px,1fr))' }}>{board.map(st => <section key={st} className="crm-board-column"><h2>{hireStatusLabel(st)}</h2>{open.rows.filter(h => h.status === st).map(h => <HireCard key={h.id} h={h} ctx={ctx} />)}{!open.rows.some(h => h.status === st) && <p className="form-note">None.</p>}</section>)}</div></>}
    <section className="panel panel-body hire-form" id="new-hire"><h2>Book a hire</h2>
      {fleet || ctx.demo ? <HireBookingForm fleets={fleets} fleet={fleet} vehicles={vehicles} customers={customers} disabled={disabled} /> : <p>Choose a fleet above to book a hire.</p>}
      <p className="form-note">New customer? <Link prefetch={false} href={link('hire') + '&hire_view=customers'}>Add them under Hire customers</Link> first.</p>
    </section>
  </>;
}
