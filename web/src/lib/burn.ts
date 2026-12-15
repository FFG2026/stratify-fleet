// Burn rate = incurred claims (paid + reserve) / earned net premium x 100. Monthly price = daily rate x 365 / 12. Figures come from the database.
import { londonDate } from './dates';
export type BurnRow = {
  policy_id: string; policy_number: string; fleet_id: string; fleet_name: string; period_from: string; vehicles: number;
  daily_rate: number | null; monthly_price: number | null; earned_net: number; claims: number; paid: number; reserve: number; incurred: number; burn_rate_pct: number | null;
};
export type BurnMonth = { month_start: string; earned_net: number };
export type BurnClaim = { claim_id: string; reference: string; incident_at: string; registration: string; driver_name: string | null; status: string; counted: boolean; paid: number; reserve: number };
export type PriceRow = { policy_id: string; policy_number: string; daily_rate: number; monthly_price: number; effective_from: string };
export const monthlyFromDaily = (daily: number) => Math.round((daily * 365 / 12) * 100) / 100;
// Guide bands only, to make the table easy to scan: not an underwriting rule.
export const burnBand = (pct: number | null): 'good' | 'watch' | 'high' | 'none' => (pct === null ? 'none' : pct < 60 ? 'good' : pct < 80 ? 'watch' : 'high');
export const bandLabel = { good: 'Healthy', watch: 'Watch', high: 'High', none: 'No premium yet' } as const;
export function burnTotals(rows: BurnRow[]) {
  const earned = rows.reduce((s, r) => s + Number(r.earned_net), 0), incurred = rows.reduce((s, r) => s + Number(r.incurred), 0);
  return { earned: Math.round(earned * 100) / 100, incurred: Math.round(incurred * 100) / 100, claims: rows.reduce((s, r) => s + r.claims, 0), pct: earned > 0 ? Math.round(incurred / earned * 1000) / 10 : null };
}

// Burn rate download: the policy table as shown, then every claim behind it.
export function burnCsv(insurerName: string, asAt: string, rows: BurnRow[], claims: (BurnClaim & { policy_number: string; fleet_name: string })[] = []): unknown[][] {
  const t = burnTotals(rows);
  const out: unknown[][] = [
    ['Burn rate', insurerName, 'As at ' + asAt, 'Burn rate = claims incurred (paid + reserve) / net premium earned (before IPT) x 100'],
    [],
    ['Customer', 'Policy', 'Period from', 'Vehicles on cover', 'Daily rate', 'Monthly price per vehicle', 'Net premium earned', 'Claims', 'Paid', 'Reserve', 'Incurred', 'Burn rate %', 'Band'],
    ...rows.map(r => [r.fleet_name, r.policy_number, r.period_from, r.vehicles, r.daily_rate ?? '', r.monthly_price ?? '', r.earned_net, r.claims, r.paid, r.reserve, r.incurred,
      r.burn_rate_pct ?? '', bandLabel[burnBand(r.burn_rate_pct === null ? null : Number(r.burn_rate_pct))]]),
    ['TOTAL', '', '', '', '', '', t.earned, t.claims, '', '', t.incurred, t.pct ?? '', bandLabel[burnBand(t.pct)]]
  ];
  if (claims.length) out.push([], ['CLAIMS'], ['Customer', 'Policy', 'Claim reference', 'Incident date', 'Registration', 'Driver', 'Status', 'Counted in burn rate', 'Paid', 'Reserve', 'Incurred'],
    ...claims.map(c => [c.fleet_name, c.policy_number, c.reference, londonDate(c.incident_at), c.registration, c.driver_name ?? '', c.status, c.counted ? 'Yes' : 'No',
      c.paid, c.reserve, Math.round((Number(c.paid) + Number(c.reserve)) * 100) / 100]));
  return out;
}
