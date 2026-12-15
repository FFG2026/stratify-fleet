import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, isPlatform } from '@/lib/data';
import { PageHeader, Stats } from '@/components/ui';
import { PrintButton } from '@/components/PrintButton';
import { areas, gaps, workstreams, decisions, counts, statusLabel, type Status } from '@/lib/partner-pack';

const Pill = ({ status }: { status: Status }) => <span className={'pack-pill pack-' + status}>{statusLabel[status]}</span>;

const journey: [string, string, string][] = [
  ['Onboard', 'Insurer, customer, policy and first administrator', '/organisations'],
  ['Price', 'Daily rate, IPT, commission, fees, minimum days', '/rates'],
  ['Cover', 'Add and remove vehicles, authorisations', '/changes'],
  ['Drivers', 'Driver file, consents, licence checks', '/drivers'],
  ['Claims', 'FNOL from the phone, inbox, TPAs, repairs', '/claims'],
  ['Month-end', 'Reconciliation, bordereau, burn rate', '/reconciliation']
];

export default async function PartnerPack() {
  const ctx = await getContext();
  if (!ctx) redirect('/login');
  if (!isPlatform(ctx)) redirect('/');
  const c = counts();
  return (
    <>
      <PageHeader crumb="ADMIN" title="MGA partner pack" subtitle="What Stratify does today, how an MGA runs on it, and what is still to build before launch." actions={<PrintButton />} />
      <Stats items={[
        ['Capabilities listed', c.total, 'across seven areas'],
        ['Built', c.built, 'working in the portal'],
        ['Partly built', c.partial, 'started or in progress'],
        ['To build', c.todo, 'on the roadmap below']
      ]} />

      <section className="panel">
        <div className="panel-header"><h2>How an MGA runs on Stratify</h2></div>
        <div className="panel-body">
          <ol className="pack-journey">
            {journey.map(([step, text, href], i) => (
              <li key={step}><Link prefetch={false} href={href}><span className="pack-num">{i + 1}</span><strong>{step}</strong><span className="subtext">{text}</span></Link></li>
            ))}
          </ol>
          <p className="subtext">One platform serves every insurer, MGA and fleet. Each record belongs to an organisation and the database keeps them apart, so an insurer only ever sees its own book. Cover is never deleted: removing a vehicle closes its period of cover, which is what billing, audit and claims rely on.</p>
        </div>
      </section>

      {areas.map(area => (
        <section className="panel" key={area.title}>
          <div className="panel-header"><h2>{area.title}</h2><span className="muted">{area.summary}</span></div>
          <div className="table-scroll"><table className="pack-table">
            <thead><tr><th>Capability</th><th>What it does</th><th>Status</th><th aria-label="Open"></th></tr></thead>
            <tbody>{area.items.map(i => (
              <tr key={i.name}>
                <td><strong>{i.name}</strong></td>
                <td className="pack-detail">{i.detail}</td>
                <td><Pill status={i.status} /></td>
                <td>{i.href ? <Link prefetch={false} href={i.href}>Open →</Link> : null}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      ))}

      <section className="panel">
        <div className="panel-header"><h2>Roadmap to launch</h2><span className="muted">Portal work still to do</span></div>
        <div className="table-scroll"><table className="pack-table">
          <thead><tr><th>Item</th><th>What it covers</th><th>Needed</th></tr></thead>
          <tbody>{gaps.map(g => (
            <tr key={g.name}><td><strong>{g.name}</strong></td><td className="pack-detail">{g.why}</td><td>{g.when}</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <div className="grid-two pack-grid">
        <section className="panel">
          <div className="panel-header"><h2>Business work outside the portal</h2></div>
          <div className="panel-body"><dl className="pack-list">
            {workstreams.map(w => <div key={w.name}><dt>{w.name}</dt><dd>{w.detail}</dd></div>)}
          </dl></div>
        </section>
        <section className="panel">
          <div className="panel-header"><h2>Decisions to agree</h2></div>
          <div className="panel-body"><ol className="steps">{decisions.map(d => <li key={d}>{d}</li>)}</ol></div>
        </section>
      </div>
    </>
  );
}
