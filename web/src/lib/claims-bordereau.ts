// Claims bordereau rows, labels, totals and CSV layouts. Figures are calculated in the database (insurer_claims_bordereau);
// this file only shapes and formats them.
export type ClaimsBordereauRow = {
  claim_id: string; reference: string; insurer_reference: string | null; policy_number: string | null; policy_from: string | null; policy_to: string | null; fleet_name: string;
  registration: string; driver_name: string | null; incident_date: string; location: string; description: string;
  reported_date: string; notified_date: string; cause: string | null; liability: string | null; anyone_injured: boolean; third_party_involved: boolean | null;
  status_at_month_end: 'open' | 'closed' | 'reopened'; closed_date: string | null; outcome: string | null; new_this_month: boolean; closed_this_month: boolean;
  paid_previous: number; paid_this_month: number; paid_to_date: number; reserve_previous: number; reserve: number;
  incurred_previous: number; incurred: number; incurred_movement: number;
  recoveries_this_month: number; recoveries_to_date: number; salvage_to_date: number; excess: number; net_incurred: number;
};

export const causes = {
  collision_vehicle: 'Collision with another vehicle', collision_object: 'Collision with an object', rear_end: 'Rear-end collision', reversing: 'Reversing',
  parked: 'Damaged while parked', pedestrian_cyclist: 'Pedestrian or cyclist', animal: 'Animal', theft: 'Theft', attempted_theft: 'Attempted theft',
  vandalism: 'Vandalism or malicious damage', fire: 'Fire', windscreen: 'Windscreen or glass', weather: 'Storm, flood or weather', other: 'Other'
} as const;
export const liabilities = { fault: 'Fault', non_fault: 'Non-fault', split: 'Split liability', disputed: 'Disputed', unknown: 'Not yet known' } as const;
export type Cause = keyof typeof causes;
export type Liability = keyof typeof liabilities;
export const isCause = (v: unknown): v is Cause => typeof v === 'string' && Object.hasOwn(causes, v);
export const isLiability = (v: unknown): v is Liability => typeof v === 'string' && Object.hasOwn(liabilities, v);
export const causeLabel = (c: string | null) => (c && isCause(c) ? causes[c] : 'Not coded');
export const liabilityLabel = (l: string | null) => (l && isLiability(l) ? liabilities[l] : 'Not set');
export const monthStatusLabel = { open: 'Open', closed: 'Closed', reopened: 'Reopened' } as const;
const outcomes: Record<string, string> = { settled: 'Settled', declined: 'Declined', withdrawn: 'Withdrawn', no_claim_pursued: 'No claim pursued', other: 'Other' };
export const outcomeLabel = (o: string | null) => (o ? outcomes[o] ?? o : '');
export const yesNo = (b: boolean | null) => (b === null ? '' : b ? 'Yes' : 'No');
export const claimsBordereauRef = (insurerName: string, month: string) => 'CLMBDX-' + insurerName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() + '-' + month.slice(5, 7) + '-' + month.slice(0, 4);
export const monthEnd = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function claimsTotals(rows: ClaimsBordereauRow[]) {
  const sum = (k: keyof ClaimsBordereauRow) => r2(rows.reduce((s, r) => s + Number(r[k]), 0));
  return {
    claims: rows.length,
    open: rows.filter(r => r.status_at_month_end !== 'closed').length,
    newClaims: rows.filter(r => r.new_this_month).length,
    closed: rows.filter(r => r.closed_this_month).length,
    paid_this_month: sum('paid_this_month'), paid_to_date: sum('paid_to_date'), reserve: sum('reserve'),
    incurred: sum('incurred'), incurred_movement: sum('incurred_movement'),
    recoveries_this_month: sum('recoveries_this_month'), recoveries_to_date: sum('recoveries_to_date'), salvage_to_date: sum('salvage_to_date'),
    net_incurred: sum('net_incurred')
  };
}

// Stratify's own layout: every figure the database gives, in plain English.
export function claimsBordereauCsv(month: string, insurerName: string, rows: ClaimsBordereauRow[]): unknown[][] {
  const t = claimsTotals(rows);
  const head = ['Reporting month', 'Claim reference', 'Insurer reference', 'Policy', 'Policy start', 'Policy end', 'Customer', 'Registration', 'Driver',
    'Date of loss', 'Date reported', 'Date notified to insurer', 'Loss location', 'Loss description', 'Cause of loss', 'Liability', 'Injury', 'Third party involved',
    'Status at month end', 'New this month', 'Closed this month', 'Date closed', 'Outcome',
    'Paid to previous month end', 'Paid this month', 'Paid to date', 'Reserve at previous month end', 'Reserve outstanding',
    'Incurred at previous month end', 'Incurred (paid + reserve)', 'Movement in incurred this month',
    'Recoveries this month', 'Recoveries to date', 'Salvage to date', 'Policyholder excess', 'Net incurred (incurred less recoveries and salvage)'];
  return [
    ['Claims bordereau', insurerName, claimsBordereauRef(insurerName, month), 'Month ' + month, 'Period end ' + monthEnd(month)],
    [],
    head,
    ...rows.map(r => [month, r.reference, r.insurer_reference ?? '', r.policy_number ?? '', r.policy_from ?? '', r.policy_to ?? '', r.fleet_name, r.registration, r.driver_name ?? '',
      r.incident_date, r.reported_date, r.notified_date, r.location, r.description, causeLabel(r.cause), liabilityLabel(r.liability), yesNo(r.anyone_injured), yesNo(r.third_party_involved),
      monthStatusLabel[r.status_at_month_end], yesNo(r.new_this_month), yesNo(r.closed_this_month), r.closed_date ?? '', outcomeLabel(r.outcome),
      r.paid_previous, r.paid_this_month, r.paid_to_date, r.reserve_previous, r.reserve, r.incurred_previous, r.incurred, r.incurred_movement,
      r.recoveries_this_month, r.recoveries_to_date, r.salvage_to_date, r.excess, r.net_incurred]),
    ['TOTAL', `${t.claims} claims`, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', `${t.open} open`, `${t.newClaims} new`, `${t.closed} closed`, '', '',
      '', t.paid_this_month, t.paid_to_date, '', t.reserve, '', t.incurred, t.incurred_movement, t.recoveries_this_month, t.recoveries_to_date, t.salvage_to_date, '', t.net_incurred]
  ];
}

// Lloyd's-style layout: column names modelled on the claims fields of the Lloyd's Coverholder Reporting Standards (v5.2).
// It is a starting point, not a certified submission: the binder or agreement decides the exact fields, and UMR and agreement
// number are left blank because the portal does not hold them yet.
export const lloydsHead = ['Unique Market Reference (UMR)', 'Agreement No.', 'Coverholder Name', 'Reporting Period Start Date', 'Reporting Period End Date',
  'Certificate Reference', 'Insured Full Name or Company Name', 'Risk Inception Date', 'Risk Expiry Date', 'Claim Reference', 'Insurer Claim Reference',
  'Vehicle Registration', 'Loss Location', 'Date of Loss (From)', 'Date Claim Made', 'Date Claim First Advised to Insurer', 'Cause of Loss Code', 'Loss Description',
  'Liability', 'Bodily Injury', 'Claim Status', 'Date Claim Closed', 'Settlement Outcome', 'Currency',
  'Previously Paid - Indemnity', 'Paid this Month - Indemnity', 'Total Paid - Indemnity', 'Reserve - Indemnity', 'Total Incurred - Indemnity',
  'Change in Incurred this Month', 'Recoveries this Month', 'Total Recoveries', 'Salvage', 'Excess', 'Total Incurred Net of Recoveries'];

export function lloydsClaimsCsv(month: string, insurerName: string, rows: ClaimsBordereauRow[]): unknown[][] {
  return [lloydsHead, ...rows.map(r => ['', '', insurerName, month + '-01', monthEnd(month),
    r.policy_number ?? '', r.fleet_name, r.policy_from ?? '', r.policy_to ?? '', r.reference, r.insurer_reference ?? '',
    r.registration, r.location, r.incident_date, r.reported_date, r.notified_date, r.cause ?? '', r.description,
    liabilityLabel(r.liability), yesNo(r.anyone_injured), monthStatusLabel[r.status_at_month_end], r.closed_date ?? '', outcomeLabel(r.outcome), 'GBP',
    r.paid_previous, r.paid_this_month, r.paid_to_date, r.reserve, r.incurred, r.incurred_movement, r.recoveries_this_month, r.recoveries_to_date, r.salvage_to_date, r.excess, r.net_incurred])];
}
