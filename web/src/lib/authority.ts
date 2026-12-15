// Delegated authority rulebook: labels, shapes and form parsing. The rules themselves are checked in the database
// (private.authority_breaches); nothing here decides whether a vehicle goes on cover.
import { parseTypes, type VehicleType } from './referrals';

export const VEHICLE_USES = [
  { value: 'own_goods', label: 'Business use, carrying own goods and tools' },
  { value: 'courier', label: 'Courier and parcel delivery' },
  { value: 'haulage', label: 'Haulage for hire and reward' },
  { value: 'passenger_hire', label: 'Carrying passengers for hire' },
  { value: 'other', label: 'Other' }
] as const;
export type VehicleUse = (typeof VEHICLE_USES)[number]['value'];

export const TERRITORIES = [
  { value: 'gb', label: 'Great Britain only' },
  { value: 'uk', label: 'UK, including Northern Ireland' },
  { value: 'uk_eu', label: 'UK and EU trips' }
] as const;
export type Territory = (typeof TERRITORIES)[number]['value'];

export const AUTHORITY_ACTIONS = [
  { value: 'approve_referral', label: 'Authorise referred vehicles', live: true },
  { value: 'quote', label: 'Quote new fleets', live: false },
  { value: 'amend', label: 'Amend cover mid-term', live: false },
  { value: 'bind', label: 'Bind cover', live: false }
] as const;
export type AuthorityAction = (typeof AUTHORITY_ACTIONS)[number]['value'];

export const isUse = (v: unknown): v is VehicleUse => VEHICLE_USES.some(u => u.value === v);
export const isTerritory = (v: unknown): v is Territory => TERRITORIES.some(t => t.value === v);
export const isAuthorityAction = (v: unknown): v is AuthorityAction => AUTHORITY_ACTIONS.some(a => a.value === v);
export const useLabel = (v: string | null | undefined) => VEHICLE_USES.find(u => u.value === v)?.label ?? v ?? '—';
export const territoryLabel = (v: string | null | undefined) => TERRITORIES.find(t => t.value === v)?.label ?? v ?? '—';
export const actionLabel = (v: string | null | undefined) => AUTHORITY_ACTIONS.find(a => a.value === v)?.label ?? v ?? '—';
export const parseUses = (values: unknown[]): VehicleUse[] => values.filter(isUse);
export const parseTerritories = (values: unknown[]): Territory[] => values.filter(isTerritory);

export type Breach = { code: string; detail: string };

// What the customer is told about a referral. The insurer sees the full detail, which can include its limits;
// the customer sees only which area was outside what was agreed.
const breachTopics: Record<string, string> = {
  policy_vehicle_type: 'Vehicle type', vehicle_type: 'Vehicle type', vehicle_use: 'Vehicle use', use_missing: 'Vehicle use not given',
  territory: 'Territory of use', territory_missing: 'Territory not given', vehicle_value: 'Vehicle value', value_missing: 'Vehicle value not given',
  vehicle_age: 'Vehicle age', year_missing: 'Year of manufacture not given', fleet_size: 'Fleet size', fleet_value: 'Total fleet value',
  fleet_premium: 'Fleet premium', premium_unknown: 'Fleet premium'
};
export const breachTopic = (code: string) => breachTopics[code] ?? 'Outside agreed criteria';
export function asBreaches(v: unknown): Breach[] {
  if (!Array.isArray(v)) return [];
  return v.filter((b): b is Breach => !!b && typeof b === 'object' && typeof (b as Breach).code === 'string')
    .map(b => ({ code: b.code, detail: typeof b.detail === 'string' ? b.detail : breachTopic(b.code) }));
}
export const customerReasons = (breaches: Breach[]) => [...new Set(breaches.map(b => breachTopic(b.code)))];

export type AuthorityRules = {
  id: string; insurer_id: string; policy_id: string | null; effective_from: string; active: boolean;
  vehicle_types: string[] | null; vehicle_uses: string[] | null; territories: string[] | null;
  max_vehicle_value: number | string | null; max_vehicle_age_years: number | null;
  max_fleet_vehicles: number | null; max_fleet_value: number | string | null; max_fleet_annual_premium: number | string | null;
  min_driver_age: number | null; max_driver_age: number | null; max_driver_points: number | null;
  note: string | null; created_at: string;
};
export const ruleCols = 'id,insurer_id,policy_id,effective_from,active,vehicle_types,vehicle_uses,territories,max_vehicle_value,max_vehicle_age_years,max_fleet_vehicles,max_fleet_value,max_fleet_annual_premium,min_driver_age,max_driver_age,max_driver_points,note,created_at';

/** The version in force on a date: the newest one starting on or before it. Rows may come in any order. */
export function currentRule<T extends { effective_from: string }>(rows: T[], onDate: string): T | null {
  return rows.filter(r => r.effective_from <= onDate).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null;
}

const pounds = (v: number | string) => '£' + Number(v).toLocaleString('en-GB', { maximumFractionDigits: 0 });

/** One line per limit, in plain words, for the rulebook summary. Empty limits read "No limit". */
export function describeRules(r: AuthorityRules, typeLabel: (v: string) => string): { label: string; value: string }[] {
  if (!r.active) return [{ label: 'Rulebook', value: 'Switched off from this date. Only the policy terms apply.' }];
  const list = (v: string[] | null, label: (x: string) => string) => (v == null ? 'Any' : v.length ? v.map(label).join(', ') : 'None: everything is referred');
  const num = (v: number | string | null, fmt: (x: number | string) => string) => (v == null ? 'No limit' : fmt(v));
  return [
    { label: 'Vehicle types', value: list(r.vehicle_types, typeLabel) },
    { label: 'Vehicle uses', value: list(r.vehicle_uses, useLabel) },
    { label: 'Territory', value: list(r.territories, territoryLabel) },
    { label: 'Maximum vehicle value', value: num(r.max_vehicle_value, pounds) },
    { label: 'Maximum vehicle age', value: num(r.max_vehicle_age_years, v => `${v} years`) },
    { label: 'Maximum vehicles per fleet', value: num(r.max_fleet_vehicles, v => String(v)) },
    { label: 'Maximum fleet value', value: num(r.max_fleet_value, pounds) },
    { label: 'Maximum annual fleet premium', value: num(r.max_fleet_annual_premium, pounds) },
    { label: 'Driver age', value: r.min_driver_age == null && r.max_driver_age == null ? 'Any' : `${r.min_driver_age ?? 16} to ${r.max_driver_age ?? 'any age'}` },
    { label: 'Maximum licence points', value: num(r.max_driver_points, v => String(v)) }
  ];
}

/** A whole-pound amount from a form ("£40,000", "40000"). Blank means no limit. */
export function parseAmount(v: unknown, max = 100_000_000): { ok: true; value: number | null } | { ok: false } {
  const t = String(v ?? '').replace(/[£,\s]/g, '');
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return { ok: false };
  const n = Number(t);
  return n > 0 && n <= max ? { ok: true, value: n } : { ok: false };
}

/** A whole number from a form within a range. Blank means no limit. */
export function parseWhole(v: unknown, min: number, max: number): { ok: true; value: number | null } | { ok: false } {
  const t = String(v ?? '').trim();
  if (t === '') return { ok: true, value: null };
  if (!/^\d{1,6}$/.test(t)) return { ok: false };
  const n = Number(t);
  return n >= min && n <= max ? { ok: true, value: n } : { ok: false };
}

/** A list choice: "any" means no restriction (null); "list" means only the ticked values (possibly none). */
export function parseChoice<T>(mode: unknown, values: unknown[], parse: (v: unknown[]) => T[]): T[] | null {
  return mode === 'list' ? parse(values) : null;
}
export const parseRuleTypes = (values: unknown[]): VehicleType[] => parseTypes(values);

/** Vehicle value and year from the add vehicle form. Both optional; the rulebook refers the vehicle if a limit needs one. */
export function parseVehicleValue(v: unknown) { return parseAmount(v, 10_000_000); }
export function parseYear(v: unknown, now = new Date()) { return parseWhole(v, 1950, now.getFullYear() + 1); }
