'use client';
import { useAction } from './useAction';
import { VEHICLE_TYPES } from '@/lib/referrals';
import { AUTHORITY_ACTIONS, TERRITORIES, VEHICLE_USES, type AuthorityRules } from '@/lib/authority';
import { grantAuthority, revokeAuthority, saveAuthorityRules } from '@/app/(app)/authority-actions';

const status = (r: { ok: boolean; message: string } | null) => <div role="status" aria-live="polite" className={r?.ok === false ? 'form-error' : 'form-note'}>{r?.message}</div>;
const str = (v: number | string | null | undefined) => (v == null ? '' : String(Number(v)));

type Option = { value: string; label: string };

// A list rule: either anything is allowed, or only the ticked values (anything else is referred).
function ListChoice({ name, legend, options, current }: { name: string; legend: string; options: readonly Option[]; current: string[] | null | undefined }) {
  return (
    <fieldset className="yesno-group span-all"><legend>{legend}</legend>
      <label className="inline"><input type="radio" name={`${name}_mode`} value="any" defaultChecked={current == null} /> Any</label>
      <label className="inline"><input type="radio" name={`${name}_mode`} value="list" defaultChecked={current != null} /> Only these; refer anything else</label>
      <div>{options.map(o => <label className="inline" key={o.value}><input type="checkbox" name={name} value={o.value} defaultChecked={!!current?.includes(o.value)} /> {o.label}</label>)}</div>
    </fieldset>
  );
}

/** Sets a new version of the rulebook. Starts from the version in force so only the changes need typing. */
export function RulebookForm({ insurer, policy, scopeLabel, current, today }: { insurer: string; policy: string | null; scopeLabel: string; current: AuthorityRules | null; today: string }) {
  const { pending, result, onSubmit } = useAction(saveAuthorityRules, false);
  const c = current?.active ? current : null;
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      <input type="hidden" name="insurer" value={insurer} />
      <input type="hidden" name="policy" value={policy ?? ''} />
      <label>Applies from<input name="from" type="date" min={today} defaultValue={today} required /></label>
      <label>Note (optional)<input name="note" maxLength={1000} autoComplete="off" placeholder="e.g. Agreed with underwriter, 15 Dec" /></label>
      <ListChoice name="types" legend="Permitted vehicle types" options={VEHICLE_TYPES} current={c?.vehicle_types} />
      <ListChoice name="uses" legend="Permitted vehicle uses" options={VEHICLE_USES} current={c?.vehicle_uses} />
      <ListChoice name="territories" legend="Permitted territory of use" options={TERRITORIES} current={c?.territories} />
      <label>Maximum value of one vehicle (£)<input name="max_vehicle_value" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_vehicle_value)} /></label>
      <label>Maximum vehicle age (years)<input name="max_vehicle_age_years" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_vehicle_age_years)} /></label>
      <label>Maximum vehicles on cover per fleet<input name="max_fleet_vehicles" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_fleet_vehicles)} /></label>
      <label>Maximum total declared value per fleet (£)<input name="max_fleet_value" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_fleet_value)} /></label>
      <label>Maximum annual premium per fleet (£, net of IPT)<input name="max_fleet_annual_premium" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_fleet_annual_premium)} /></label>
      <label>Youngest driver (age)<input name="min_driver_age" inputMode="numeric" autoComplete="off" placeholder="Any" defaultValue={str(c?.min_driver_age)} /></label>
      <label>Oldest driver (age)<input name="max_driver_age" inputMode="numeric" autoComplete="off" placeholder="Any" defaultValue={str(c?.max_driver_age)} /></label>
      <label>Most licence points<input name="max_driver_points" inputMode="numeric" autoComplete="off" placeholder="No limit" defaultValue={str(c?.max_driver_points)} /></label>
      <fieldset className="yesno-group span-all"><legend>Rulebook</legend>
        <label className="inline"><input type="radio" name="active" value="on" defaultChecked /> Apply these limits</label>
        <label className="inline"><input type="radio" name="active" value="off" /> Switch the rulebook off from this date</label>
      </fieldset>
      <p className="subtext span-all">Leave a box empty for no limit. A vehicle inside every limit goes straight on cover. Anything outside a limit, or missing a detail a limit needs (for example its value), is sent to you under Authorisations before cover starts. Driver limits flag drivers below; they do not stop a vehicle going on cover.</p>
      <div className="actions"><button className="primary" disabled={pending}>{pending ? 'Saving…' : `Save rulebook for ${scopeLabel}`}</button></div>
      {status(result)}
    </form>
  );
}

export function GrantForm({ insurer, people }: { insurer: string; people: Option[] }) {
  const { pending, result, onSubmit } = useAction(grantAuthority);
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      <input type="hidden" name="insurer" value={insurer} />
      <label>Person
        <select name="user" required defaultValue="">
          <option value="">Choose a person</option>
          {people.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <label>May
        <select name="action" required defaultValue="approve_referral">
          {AUTHORITY_ACTIONS.map(a => <option key={a.value} value={a.value}>{a.label}{a.live ? '' : ' (when quote and bind is built)'}</option>)}
        </select>
      </label>
      <label>Up to a vehicle value of (£)<input name="limit" inputMode="numeric" autoComplete="off" placeholder="No limit" /></label>
      <label>Note (optional)<input name="note" maxLength={500} autoComplete="off" /></label>
      <div className="actions"><button className="primary" disabled={pending}>{pending ? 'Saving…' : 'Give authority'}</button></div>
      {status(result)}
    </form>
  );
}

export function RevokeButton({ grant }: { grant: string }) {
  const { pending, result, onSubmit } = useAction(revokeAuthority);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="grant" value={grant} />
      <button disabled={pending}>{pending ? 'Removing…' : 'Remove'}</button>
      {result?.ok === false && status(result)}
    </form>
  );
}
