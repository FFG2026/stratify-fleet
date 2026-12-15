import { z } from 'zod';
import type { Context } from './types';

// Vehicle hire: fleets that hire their vehicles out to their own customers.
export const hireStatuses = ['booked', 'on_hire', 'returned', 'closed', 'cancelled'] as const;
export type HireStatus = typeof hireStatuses[number];
export const depositStatuses = ['not_taken', 'held', 'returned', 'part_retained', 'retained'] as const;
export const rechargeStatuses = ['not_recharged', 'to_invoice', 'invoiced', 'paid', 'disputed', 'written_off'] as const;
export const severities = ['minor', 'moderate', 'major'] as const;
export const photoPositions = ['front', 'rear', 'driver_side', 'passenger_side', 'interior', 'dashboard', 'damage', 'other'] as const;
export type PhotoPosition = typeof photoPositions[number] | 'signature';
// The guided shots asked for at every check-out and check-in.
export const guidedShots: readonly PhotoPosition[] = ['front', 'rear', 'driver_side', 'passenger_side', 'interior', 'dashboard'];
export const checklistItems = [
  ['keys', 'Keys handed over'], ['documents', 'Hire agreement and documents in vehicle'], ['spare', 'Spare wheel or tyre repair kit'],
  ['clean_inside', 'Clean inside'], ['clean_outside', 'Clean outside'], ['no_warnings', 'No warning lights on the dashboard'], ['tyres', 'Tyres look sound']
] as const;
export const maxHirePhotos = 16;

const label = (s: string) => s.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
export const hireStatusLabel = (s: string) => s === 'on_hire' ? 'On hire' : s === 'returned' ? 'Returned · to settle' : label(s);
export const depositLabel = (s: string) => s === 'not_taken' ? 'No deposit' : label(s);
export const rechargeLabel = (s: string) => s === 'not_recharged' ? 'Not recharged' : label(s);
export const positionLabel = (s: string) => label(s);
export const fuelLabel = (eighths: number) => eighths === 8 ? 'Full' : eighths === 0 ? 'Empty' : eighths === 4 ? 'Half' : `${eighths}/8`;

export const canReadHire = (ctx: Context) => ctx.demo || ctx.memberships.some(m => m.active && ['platform_super_admin', 'fleet_admin', 'fleet_manager', 'fleet_accounts', 'insurer_admin'].includes(m.role));
export const canWriteHire = (ctx: Context) => !ctx.demo && ctx.memberships.some(m => m.active && ['platform_super_admin', 'fleet_admin', 'fleet_manager'].includes(m.role));

const money = (max: number) => z.preprocess(v => v === '' || v == null ? null : Number(v), z.number().min(0).max(max).nullable());
const optionalDate = z.preprocess(v => v === '' || v == null ? null : v, z.iso.date('Enter a valid date.').nullable());

export const customerSchema = z.object({
  fleet_id: z.uuid('Choose a fleet.'), kind: z.enum(['person', 'company']),
  name: z.string().trim().min(1, 'Enter the customer’s name.').max(160), company: z.string().trim().max(160),
  email: z.union([z.email('Enter a valid email.'), z.literal('')]), phone: z.string().trim().max(40), address: z.string().trim().max(500),
  licence_number: z.string().trim().toUpperCase().max(40), licence_expires_on: optionalDate,
  notes: z.string().trim().max(4000), blocked: z.boolean()
});

// London date and time from the form, turned into an instant.
export const bookingSchema = z.object({
  fleet_id: z.uuid('Choose a fleet.'), customer_id: z.uuid('Choose a hire customer.'),
  starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }),
  named_drivers: z.string().trim().max(1000), daily_rate: money(1000000), deposit: money(1000000),
  deposit_status: z.enum(['not_taken', 'held']), notes: z.string().trim().max(4000)
}).refine(v => Date.parse(v.ends_at) > Date.parse(v.starts_at), { message: 'The return must be after the start.', path: ['ends_at'] })
  .refine(v => v.deposit_status === 'not_taken' || (v.deposit ?? 0) > 0, { message: 'Enter the deposit amount, or choose no deposit.', path: ['deposit'] });

export const reportSchema = z.object({
  mileage: z.preprocess(Number, z.number().int('Enter whole miles.').min(0).max(5000000)),
  fuel_eighths: z.preprocess(Number, z.number().int().min(0).max(8)),
  checklist: z.record(z.string(), z.boolean()),
  existing_damage: z.string().trim().max(4000), notes: z.string().trim().max(4000),
  signed_by: z.string().trim().min(1, 'Enter the name of the person signing.').max(160)
});

export const damageSchema = z.object({
  area: z.string().trim().min(1, 'Say where the damage is.').max(80), description: z.string().trim().min(1, 'Describe the damage.').max(2000),
  severity: z.enum(severities), repair_cost: money(10000000), recharge_amount: money(10000000)
});

export const damageUpdateSchema = z.object({
  repair_cost: money(10000000), recharge_amount: money(10000000), recharge_status: z.enum(rechargeStatuses),
  notes: z.string().trim().max(2000)
}).refine(v => !['to_invoice', 'invoiced', 'paid', 'disputed'].includes(v.recharge_status) || (v.recharge_amount ?? 0) > 0,
  { message: 'Enter the amount recharged to the customer.', path: ['recharge_amount'] });

export const settleSchema = z.object({
  deposit_status: z.enum(depositStatuses), deposit_retained: money(1000000), close: z.boolean()
}).refine(v => !['part_retained', 'retained'].includes(v.deposit_status) || v.deposit_retained !== null, { message: 'Enter how much of the deposit was kept.', path: ['deposit_retained'] });

// A photo is uploaded first and only becomes part of the record when the report is signed.
export const photoPathPattern = (fleet: string, hire: string) => new RegExp(`^${fleet}/hire/${hire}/[0-9a-f-]{36}\\.(jpg|png|webp)$`);
export const contentTypeOf = (path: string) => path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';

export type HireCustomer = z.infer<typeof customerSchema> & { id: string; active: boolean; created_at: string };
export type Hire = {
  id: string; fleet_id: string; vehicle_id: string; customer_id: string; reference: string; status: HireStatus;
  starts_at: string; ends_at: string; named_drivers: string; daily_rate: number | null; deposit: number | null;
  deposit_status: typeof depositStatuses[number]; deposit_retained: number | null; notes: string;
  checked_out_at: string | null; returned_at: string | null; coverage_period_id: string | null; policy_id: string | null;
  created_at: string; updated_at: string;
  vehicle?: { registration: string; make_model: string | null } | null; customer?: { name: string; company: string; phone: string } | null;
};
export type HireInspection = {
  id: string; hire_id: string; kind: 'check_out' | 'check_in'; mileage: number; fuel_eighths: number; checklist: Record<string, boolean>;
  existing_damage: string; notes: string; signed_by: string; inspected_at: string;
};
export type HirePhoto = { id: string; hire_id: string; inspection_id: string; position: PhotoPosition; content_type: string; note: string; created_at: string };
export type HireDamage = {
  id: string; hire_id: string; vehicle_id: string; area: string; description: string; severity: typeof severities[number];
  repair_cost: number | null; recharge_amount: number | null; recharge_status: typeof rechargeStatuses[number]; claim_id: string | null; notes: string; created_at: string; updated_at: string;
};

const DAY = 86400000;
// Whole hire days, rounding a part day up (a 25-hour hire is two days).
export function hireDays(start: string, end: string): number {
  const ms = Date.parse(end) - Date.parse(start);
  return ms <= 0 ? 0 : Math.ceil(ms / DAY - 1e-9);
}
export function hireCharge(h: Pick<Hire, 'daily_rate' | 'starts_at' | 'ends_at' | 'returned_at'>): number | null {
  if (h.daily_rate == null) return null;
  return Math.round(h.daily_rate * hireDays(h.starts_at, h.returned_at && Date.parse(h.returned_at) > Date.parse(h.ends_at) ? h.returned_at : h.ends_at) * 100) / 100;
}
export const isLate = (h: Pick<Hire, 'status' | 'ends_at'>, now = Date.now()) => h.status === 'on_hire' && Date.parse(h.ends_at) < now;
export const dueBackToday = (h: Pick<Hire, 'status' | 'ends_at'>, today: string) => h.status === 'on_hire' && londonDate(h.ends_at) === today;
export const outstandingRecharge = (d: Pick<HireDamage, 'recharge_status' | 'recharge_amount'>) => ['to_invoice', 'invoiced', 'disputed'].includes(d.recharge_status) ? d.recharge_amount ?? 0 : 0;
export function closeBlockers(h: Pick<Hire, 'status' | 'deposit_status'>, damage: Pick<HireDamage, 'recharge_status'>[]): string[] {
  const out: string[] = [];
  if (h.status !== 'returned') out.push('The vehicle must be checked back in first.');
  if (h.deposit_status === 'held') out.push('Return or retain the deposit.');
  if (damage.some(d => ['to_invoice', 'invoiced', 'disputed'].includes(d.recharge_status))) out.push('Settle or write off each damage recharge.');
  return out;
}
export function missingShots(positions: string[]): PhotoPosition[] { return guidedShots.filter(s => !positions.includes(s)); }

export function londonDate(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
export function londonDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export const gbp = (n: number | null | undefined) => n == null ? '—' : '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
