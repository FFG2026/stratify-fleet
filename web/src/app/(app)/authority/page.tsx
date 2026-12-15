import { redirect } from 'next/navigation';
import { getContext, canViewRates, canManageRates, canViewDrivers, orgName } from '@/lib/data';
import { rest, rpc } from '@/lib/rest';
import { checkedId } from '@/lib/ids';
import { londonDate, londonDateTime } from '@/lib/dates';
import { PageHeader, Notice, Badge } from '@/components/ui';
import { ParamSelect } from '@/components/ParamSelect';
import { typeLabel } from '@/lib/referrals';
import { actionLabel, asBreaches, currentRule, describeRules, ruleCols, type AuthorityRules } from '@/lib/authority';
import { GrantForm, RevokeButton, RulebookForm } from '@/components/AuthorityForms';

type Person = { user_id: string; email: string; roles: string[]; grant_id: string | null; action: string | null; max_vehicle_value: number | string | null; granted_at: string | null };
type Decision = { id: string; referral_id: string; fleet_id: string; registration: string; decision: string; breaches: unknown; is_override: boolean; reason: string | null; agreed_daily_rate: number | string | null; decided_by: string; decided_at: string };
type DriverException = { user_id: string; full_name: string; fleet_id: string; age: number | null; points: number; points_source: string; reasons: string[] };
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC' });
const pounds = (v: number | string) => '£' + Number(v).toLocaleString('en-GB', { maximumFractionDigits: 0 });
const decisionLabel: Record<string, string> = { approve: 'Authorised', query: 'Queried', decline: 'Declined' };

export default async function Authority({ searchParams }: { searchParams: Promise<{ insurer?: string; scope?: string }> }) {
  const ctx = await getContext();
  if (!ctx) redirect('/login');
  if (!canViewRates(ctx)) redirect('/');
  const sp = await searchParams;
  const manage = canManageRates(ctx);
  const header = <PageHeader title="Authority rulebook" subtitle="The limits of the business that can go on cover without the insurer's say-so, who holds authority, and every override." />;
  const insurers = ctx.orgs.filter(o => o.kind === 'insurer');
  const insurerId = insurers.find(i => i.id === sp.insurer)?.id ?? insurers[0]?.id;
  if (!insurerId) return <>{header}<Notice>No insurer is available to you.</Notice></>;
  const policies = ctx.policies.filter(p => p.insurer_id === insurerId);
  const scopePolicy = policies.find(p => p.id === sp.scope) ?? null;
  const today = londonDate(new Date());

  let rules: AuthorityRules[] = [], people: Person[] = [], decisions: Decision[] = [], drivers: DriverException[] = [], error = '';
  try {
    [rules, people, decisions] = await Promise.all([
      rest<AuthorityRules[]>(`/rest/v1/authority_rules?select=${ruleCols}&insurer_id=eq.${checkedId(insurerId)}&order=effective_from.desc&limit=200`),
      rpc<Person[]>('authority_people', { p_insurer: insurerId }),
      rest<Decision[]>(`/rest/v1/authority_decisions?select=id,referral_id,fleet_id,registration,decision,breaches,is_override,reason,agreed_daily_rate,decided_by,decided_at&insurer_id=eq.${checkedId(insurerId)}&order=decided_at.desc&limit=100`)
    ]);
  } catch (e) { error = e instanceof Error ? e.message : 'Unable to load the rulebook.'; }
  if (canViewDrivers(ctx)) drivers = await rpc<DriverException[]>('authority_driver_exceptions', { p_insurer: insurerId }).catch(() => []);

  const wide = rules.filter(r => !r.policy_id);
  const own = scopePolicy ? rules.filter(r => r.policy_id === scopePolicy.id) : [];
  const versions = scopePolicy ? own : wide;
  const inForce = currentRule(versions, today);
  const inForceWide = currentRule(wide, today);
  // What actually applies today for the chosen scope: a policy's own rulebook, otherwise the insurer-wide one.
  const applies = scopePolicy ? (inForce ?? inForceWide) : inForce;
  const upcoming = versions.filter(r => r.effective_from > today).sort((a, b) => a.effective_from.localeCompare(b.effective_from));
  const scopeLabel = scopePolicy ? `policy ${scopePolicy.reference}` : 'all policies';
  const policiesWithOwn = new Set(rules.filter(r => r.policy_id).map(r => r.policy_id));

  const emailOf = (id: string) => people.find(p => p.user_id === id)?.email ?? 'Someone no longer with the insurer';
  const grants = people.filter(p => p.grant_id);
  const approvers = grants.filter(g => g.action === 'approve_referral');
  const candidates = [...new Map(people.map(p => [p.user_id, { value: p.user_id, label: `${p.email} (${p.roles.map(r => r.replace(/_/g, ' ')).join(', ')})` }])).values()];
  const overrides = decisions.filter(d => d.is_override);

  return (
    <>
      {header}
      {error && <Notice alert>{error}</Notice>}
      <div className="filters">
        {insurers.length > 1 && <ParamSelect name="insurer" label="Insurer" value={insurerId} resetParams={['scope']} options={insurers.map(i => ({ value: i.id, label: i.name }))} />}
        <ParamSelect name="scope" label="Applies to" value={scopePolicy?.id ?? ''} resetParams={[]}
          options={[{ value: '', label: 'All policies (insurer-wide)' }, ...policies.map(p => ({ value: p.id, label: `${p.reference} — ${orgName(ctx, p.customer_id)}${policiesWithOwn.has(p.id) ? ' (own rulebook)' : ''}` }))]} />
      </div>

      <section className="panel">
        <div className="panel-header"><h2>In force today — {scopeLabel}</h2>{applies && <Badge>{applies.policy_id ? 'Policy rulebook' : 'Insurer-wide'} from {day(applies.effective_from)}</Badge>}</div>
        {!applies && <Notice>No rulebook applies{scopePolicy ? ' to this policy' : ''}. Vehicles go on cover as before, subject only to the vehicle types in the policy terms.</Notice>}
        {scopePolicy && !inForce && inForceWide && <div className="panel-body subtext">This policy has no rulebook of its own, so the insurer-wide one below applies. Setting one here replaces it for this policy only.</div>}
        {applies && <div className="table-scroll"><table>
          <tbody>{describeRules(applies, typeLabel).map(l => <tr key={l.label}><th scope="row">{l.label}</th><td>{l.value}</td></tr>)}</tbody>
        </table></div>}
        {applies?.note && <div className="panel-body subtext">Note: {applies.note}</div>}
        {upcoming.length > 0 && <div className="panel-body subtext">Changes scheduled: {upcoming.map(u => day(u.effective_from)).join(', ')}.</div>}
      </section>

      {manage && <section className="panel">
        <div className="panel-header"><h2>Change the rulebook — {scopeLabel}</h2></div>
        <div className="panel-body"><RulebookForm insurer={insurerId} policy={scopePolicy?.id ?? null} scopeLabel={scopeLabel} current={inForce ?? (scopePolicy ? inForceWide : null)} today={today} /></div>
      </section>}

      {versions.length > 0 && <section className="panel">
        <div className="panel-header"><h2>Version history — {scopeLabel}</h2></div>
        <div className="panel-body subtext">Every version is kept, so the limits behind any past decision can be shown.</div>
        <div className="table-scroll"><table>
          <thead><tr><th>From</th><th>Types</th><th>Uses</th><th>Territory</th><th>Vehicle value</th><th>Fleet size</th><th>Saved</th><th>Note</th></tr></thead>
          <tbody>{versions.map(v => {
            const d = Object.fromEntries(describeRules(v, typeLabel).map(l => [l.label, l.value]));
            return <tr key={v.id}><td>{day(v.effective_from)} {v.id === inForce?.id && <Badge>In force</Badge>}</td>
              {v.active ? <><td>{d['Vehicle types']}</td><td>{d['Vehicle uses']}</td><td>{d['Territory']}</td><td>{d['Maximum vehicle value']}</td><td>{d['Maximum vehicles per fleet']}</td></> : <td colSpan={5}>Rulebook switched off</td>}
              <td>{londonDateTime(v.created_at)}</td><td>{v.note ?? ''}</td></tr>;
          })}</tbody>
        </table></div>
      </section>}

      <section className="panel">
        <div className="panel-header"><h2>Who holds authority</h2></div>
        <div className="panel-body subtext">
          {approvers.length
            ? 'Only the people named to authorise referred vehicles can do so, each up to their value limit. A vehicle with no declared value needs someone with no limit.'
            : 'Nobody is named yet, so any insurer administrator can authorise referred vehicles. Once you name anyone, only the people named can.'}
          {' '}Quote, amend and bind authority is recorded now and will be enforced when quote and bind is built.
        </div>
        {grants.length > 0 && <div className="table-scroll"><table>
          <thead><tr><th>Person</th><th>May</th><th>Vehicle value limit</th><th>Since</th>{manage && <th />}</tr></thead>
          <tbody>{grants.map(g => <tr key={g.grant_id}><td>{g.email}</td><td>{actionLabel(g.action)}</td><td>{g.max_vehicle_value == null ? 'No limit' : pounds(g.max_vehicle_value)}</td><td>{g.granted_at ? londonDateTime(g.granted_at) : ''}</td>{manage && <td><RevokeButton grant={g.grant_id!} /></td>}</tr>)}</tbody>
        </table></div>}
        {manage && <div className="panel-body"><h3>Give someone authority</h3><GrantForm insurer={insurerId} people={candidates} /><p className="subtext">Giving the same person the same authority again replaces their limit. Earlier grants are kept in the audit log.</p></div>}
      </section>

      <section className="panel">
        <div className="panel-header"><h2>Overrides and decisions</h2>{overrides.length > 0 && <Badge warn>{overrides.length} override{overrides.length === 1 ? '' : 's'}</Badge>}</div>
        <div className="panel-body subtext">An override is a vehicle authorised even though it broke a rule. Each one records who decided, why, and the rules it broke. This list cannot be edited.</div>
        {!decisions.length ? <div className="empty">No decisions yet.</div> : <div className="table-scroll"><table>
          <thead><tr><th>When</th><th>Vehicle</th><th>Fleet</th><th>Decision</th><th>Rules broken</th><th>Reason</th><th>Decided by</th></tr></thead>
          <tbody>{decisions.map(d => {
            const b = asBreaches(d.breaches);
            return <tr key={d.id}>
              <td>{londonDateTime(d.decided_at)}</td><td><span className="registration">{d.registration}</span></td><td>{orgName(ctx, d.fleet_id)}</td>
              <td>{decisionLabel[d.decision] ?? d.decision} {d.is_override && <Badge warn>Override</Badge>}{d.agreed_daily_rate != null && <div className="subtext">£{Number(d.agreed_daily_rate).toFixed(2)} a day agreed</div>}</td>
              <td>{b.length ? <ul style={{ margin: 0, paddingLeft: '1.1em' }}>{b.map(x => <li key={x.code}>{x.detail}</li>)}</ul> : 'None'}</td>
              <td>{d.reason ?? ''}</td><td>{emailOf(d.decided_by)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </section>

      {canViewDrivers(ctx) && <section className="panel">
        <div className="panel-header"><h2>Drivers outside the driver criteria</h2>{drivers.length > 0 && <Badge warn>{drivers.length}</Badge>}</div>
        <div className="panel-body subtext">Checked against the insurer-wide rulebook. Points come from the latest licence check, or the convictions the driver declared in the last four years.</div>
        {!drivers.length ? <div className="empty">{inForceWide?.active && (inForceWide.min_driver_age != null || inForceWide.max_driver_age != null || inForceWide.max_driver_points != null) ? 'Every driver is inside the criteria.' : 'No driver criteria are set.'}</div> : <div className="table-scroll"><table>
          <thead><tr><th>Driver</th><th>Fleet</th><th>Age</th><th>Points</th><th>Outside because</th></tr></thead>
          <tbody>{drivers.map(d => <tr key={d.user_id}><td><a href={`/drivers/${d.user_id}`}>{d.full_name}</a></td><td>{orgName(ctx, d.fleet_id)}</td><td>{d.age ?? 'Not recorded'}</td><td>{d.points} <span className="subtext">({d.points_source})</span></td><td>{d.reasons.join('; ')}</td></tr>)}</tbody>
        </table></div>}
      </section>}
    </>
  );
}
