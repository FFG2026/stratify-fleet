// Fictional rows for the control centre in the demonstration workspace, so the screen can be walked through with an insurer.
// Dates are relative to now so the clocks, ages and renewals always look current.
import type { BurnRow } from './burn';
import type { CcClaim, CcCost, CcInput } from './control-centre';

const DAY = 86400000, HOUR = 3600000;

export function demoControlCentre(now: Date): CcInput {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const dateIn = (days: number) => new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const fleets = [
    { id: 'atlas', name: 'Atlas Logistics', on_cover: 600 },
    { id: 'swift', name: 'Swiftline Couriers', on_cover: 180 },
    { id: 'meridian', name: 'Meridian Transport', on_cover: 420 },
    { id: 'oak', name: 'Oak & Co Services', on_cover: 85 }
  ];
  const burnRow = (fleet: string, name: string, policy: string, vehicles: number, earned: number, claims: number, paid: number, reserve: number): BurnRow => ({
    policy_id: 'pol-' + fleet, policy_number: policy, fleet_id: fleet, fleet_name: name, period_from: dateIn(-365), vehicles,
    daily_rate: 4.2, monthly_price: 127.75, earned_net: earned, claims, paid, reserve, incurred: paid + reserve,
    burn_rate_pct: earned ? Math.round((paid + reserve) / earned * 1000) / 10 : null
  });
  const burn = [
    burnRow('atlas', 'Atlas Logistics', 'ALD-FLT-0001', 600, 912000, 31, 298000, 151000),
    burnRow('swift', 'Swiftline Couriers', 'ALD-FLT-0002', 180, 268000, 22, 121000, 109500),
    burnRow('meridian', 'Meridian Transport', 'ALD-FLT-0003', 420, 640000, 14, 162000, 64000),
    burnRow('oak', 'Oak & Co Services', 'ALD-FLT-0004', 85, 129000, 3, 18200, 6400)
  ];
  const c = (n: number, fleet: string, reg: string, driver: string | null, status: string, incidentDaysAgo: number, notifyDays: number, extra: Partial<CcClaim> = {}): CcClaim => ({
    id: id(n), reference: 'CLM-2026-' + String(n).padStart(6, '0'), fleet_id: fleet, registration: reg, driver_name: driver, status,
    anyone_injured: false, incident_at: ago(incidentDaysAgo * DAY), created_at: ago((incidentDaysAgo - Math.min(notifyDays, 1)) * DAY),
    submitted_at: ago((incidentDaysAgo - notifyDays) * DAY), closed_at: status === 'closed' ? ago(Math.max(0, incidentDaysAgo - notifyDays - 20) * DAY) : null,
    on_cover_at_incident: true, handler_email: 'priya.khan@aldermutual.test', first_touched_at: ago((incidentDaysAgo - notifyDays - 0.1) * DAY), ...extra
  });
  const claims: CcClaim[] = [
    { ...c(184, 'atlas', 'BX22 ATL', 'Jo Hale', 'submitted', 0.4, 0.3, { anyone_injured: true, handler_email: null, first_touched_at: null }), submitted_at: ago(30 * 60000) },
    c(171, 'swift', 'LM24 SWF', 'Chris Adeyemi', 'awaiting_information', 9, 3),
    c(166, 'swift', 'LM24 SWF', 'Chris Adeyemi', 'under_review', 40, 12),
    c(159, 'swift', 'KP23 SWX', 'Dee Morgan', 'under_review', 21, 2),
    c(152, 'meridian', 'MT21 MER', 'Sam Okafor', 'under_review', 64, 1, { on_cover_at_incident: false }),
    c(148, 'atlas', 'BX71 ATL', 'Lee Grant', 'under_review', 120, 4),
    c(141, 'swift', 'LM73 SWF', 'Chris Adeyemi', 'submitted', 30, 9),
    c(137, 'atlas', 'BX22 ATL', 'Jo Hale', 'closed', 200, 2),
    c(130, 'oak', 'OK19 OAK', 'Ravi Patel', 'closed', 160, 5),
    c(125, 'meridian', 'MT70 MER', null, 'under_review', 18, 1),
    c(119, 'swift', 'KP23 SWX', 'Dee Morgan', 'closed', 150, 3)
  ];
  const cost = (n: number, paid: number, reserve: number, daysAgo: number): CcCost => ({ claim_id: id(n), paid, reserve, recorded_at: ago(daysAgo * DAY) });
  const costs: CcCost[] = [
    cost(171, 0, 2500, 6), cost(166, 1200, 8000, 35), cost(166, 3400, 14500, 4), cost(159, 0, 4200, 18),
    cost(152, 2000, 9500, 50), cost(152, 6800, 26000, 10), cost(148, 9000, 6000, 90), cost(141, 0, 1800, 25),
    cost(137, 3100, 0, 150), cost(130, 900, 0, 120), cost(125, 0, 3200, 15), cost(119, 1450, 0, 100)
  ];
  return {
    now, fleets,
    policies: [
      { id: 'pol-atlas', policy_number: 'ALD-FLT-0001', fleet_id: 'atlas', valid_from: dateIn(-365), valid_to: dateIn(120), active: true },
      { id: 'pol-swift', policy_number: 'ALD-FLT-0002', fleet_id: 'swift', valid_from: dateIn(-340), valid_to: dateIn(24), active: true },
      { id: 'pol-meridian', policy_number: 'ALD-FLT-0003', fleet_id: 'meridian', valid_from: dateIn(-300), valid_to: dateIn(52), active: true },
      { id: 'pol-oak', policy_number: 'ALD-FLT-0004', fleet_id: 'oak', valid_from: dateIn(-200), valid_to: null, active: true }
    ],
    burn, claims, costs,
    details: [{ claim_id: id(166), cause: 'rear_end' }, { claim_id: id(159), cause: 'reversing' }, { claim_id: id(152), cause: 'collision_vehicle' }, { claim_id: id(148), cause: 'collision_object' }, { claim_id: id(125), cause: 'parked' }],
    tpa: [{ claim_id: id(148), tpa_name: 'Claimline TPA', recommendation: null }, { claim_id: id(125), tpa_name: 'Claimline TPA', recommendation: 'settle' }],
    requests: [{ claim_id: id(171), due_on: dateIn(-1), requested_at: ago(6 * DAY) }],
    referrals: [
      { id: 'ref-1', fleet_id: 'atlas', registration: 'HG24 ATL', make_model: 'DAF XF', vehicle_type: 'hgv', status: 'awaiting_authorisation', created_at: ago(31 * HOUR), updated_at: ago(31 * HOUR), requested_effective_at: ago(-DAY) },
      { id: 'ref-2', fleet_id: 'swift', registration: 'MB73 SWF', make_model: 'Ford Transit Minibus', vehicle_type: 'minibus', status: 'awaiting_authorisation', created_at: ago(3 * HOUR), updated_at: ago(3 * HOUR), requested_effective_at: ago(-2 * DAY) },
      { id: 'ref-3', fleet_id: 'meridian', registration: 'PK22 MER', make_model: 'Toyota Hilux', vehicle_type: 'pickup', status: 'queried', created_at: ago(2 * DAY), updated_at: ago(DAY), requested_effective_at: ago(-DAY) }
    ],
    reconciliations: (() => {
      const [y, m] = now.toISOString().slice(0, 7).split('-').map(Number);
      const month = (back: number) => new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
      const rows = [];
      for (let back = 2; back <= 11; back++) for (const f of ['atlas', 'swift', 'meridian', 'oak'])
        rows.push({ fleet_id: f, policy_id: 'pol-' + f, month_start: month(back), status: 'locked', premium_net: f === 'atlas' ? 76000 : f === 'swift' ? 22500 : f === 'meridian' ? 53500 : 10800 });
      rows.push({ fleet_id: 'atlas', policy_id: 'pol-atlas', month_start: month(1), status: 'locked', premium_net: 76400 });
      rows.push({ fleet_id: 'meridian', policy_id: 'pol-meridian', month_start: month(1), status: 'locked', premium_net: 53800 });
      rows.push({ fleet_id: 'swift', policy_id: 'pol-swift', month_start: month(1), status: 'provisional', premium_net: 22900 });
      return rows;
    })()
  };
}
