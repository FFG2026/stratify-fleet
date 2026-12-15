import 'server-only';
import { rest, countRows, allRows } from '@/lib/rest';
import { checkedId } from '@/lib/ids';
import { demoCrm } from '@/lib/crm-data';
import { safeSearch, pageOffset } from '@/lib/crm';
import { hireStatuses, type Hire, type HireCustomer, type HireInspection, type HirePhoto, type HireDamage } from '@/lib/hire';
import type { Context, Page } from '@/lib/types';

export type HireParams = { fleet?: string; q?: string; offset?: string; hire_status?: string };
const HOUR = 3600000;
const iso = (ms: number) => new Date(ms).toISOString();

// Fictional demonstration data, built on the demo CRM vehicles.
export function demoHire() {
  const { vehicles } = demoCrm();
  const now = Date.now(), date = iso(now).slice(0, 10);
  const fleets = [...new Set(vehicles.map(v => v.fleet_id))];
  const names = ['Sam Patel', 'Chris Doyle', 'Northside Builders Ltd', 'Priya Shah', 'Morgan Events Ltd', 'Jo Wilson'];
  const customers: HireCustomer[] = fleets.flatMap(f => names.map((name, i) => ({
    id: `hc-${f}-${i}`, fleet_id: f, kind: name.endsWith('Ltd') ? 'company' as const : 'person' as const, name, company: name.endsWith('Ltd') ? name : '',
    email: 'hire' + i + '@example.invalid', phone: '', address: '', licence_number: '', licence_expires_on: null, notes: 'Fictional hire customer.',
    blocked: false, active: true, created_at: date
  })));
  const plan: [Hire['status'], number, number][] = [['on_hire', -50, 22], ['on_hire', -100, -3], ['booked', 20, 96], ['returned', -170, -26], ['closed', -400, -300], ['booked', 3, 75]];
  const hires: Hire[] = fleets.flatMap(f => {
    const own = vehicles.filter(v => v.fleet_id === f).slice(10, 16);
    return plan.map(([status, s, e], i) => ({
      id: `hire-${f}-${i}`, fleet_id: f, vehicle_id: own[i].id, customer_id: `hc-${f}-${i}`, reference: `HIRE-DEMO-${String(i + 1).padStart(2, '0')}`, status,
      starts_at: iso(now + s * HOUR), ends_at: iso(now + e * HOUR), named_drivers: '', daily_rate: [45, 55, 65, 49, 39, 59][i], deposit: 250,
      deposit_status: status === 'closed' ? 'returned' as const : 'held' as const, deposit_retained: null, notes: 'Fictional hire.',
      checked_out_at: ['on_hire', 'returned', 'closed'].includes(status) ? iso(now + s * HOUR) : null,
      returned_at: ['returned', 'closed'].includes(status) ? iso(now + e * HOUR) : null, coverage_period_id: null, policy_id: null,
      created_at: date, updated_at: iso(now), vehicle: { registration: own[i].registration, make_model: own[i].make_model }, customer: { name: names[i], company: '', phone: '' }
    }));
  });
  const inspections: HireInspection[] = hires.flatMap(h => [
    ...(h.checked_out_at ? [{ id: h.id + '-out', hire_id: h.id, kind: 'check_out' as const, mileage: 24000, fuel_eighths: 8, checklist: { keys: true, documents: true, spare: true, clean_inside: true, clean_outside: true, no_warnings: true, tyres: true }, existing_damage: 'Small chip on the windscreen, passenger side.', notes: '', signed_by: h.customer!.name, inspected_at: h.checked_out_at }] : []),
    ...(h.returned_at ? [{ id: h.id + '-in', hire_id: h.id, kind: 'check_in' as const, mileage: 24412, fuel_eighths: 5, checklist: { keys: true, documents: true, spare: true, clean_inside: false, clean_outside: true, no_warnings: true, tyres: true }, existing_damage: '', notes: 'Returned three-quarters full.', signed_by: h.customer!.name, inspected_at: h.returned_at }] : [])
  ]);
  const damage: HireDamage[] = hires.filter(h => h.status === 'returned').map(h => ({
    id: h.id + '-dmg', hire_id: h.id, vehicle_id: h.vehicle_id, area: 'Rear bumper', description: 'New scuff about 10 cm long, nearside corner.', severity: 'minor' as const,
    repair_cost: 180, recharge_amount: 150, recharge_status: 'to_invoice' as const, claim_id: null, notes: '', created_at: h.returned_at!, updated_at: h.returned_at!
  }));
  return { customers, hires, inspections, damage };
}

function demoPage<T>(rows: T[], offset: number): Page<T> { return { rows: rows.slice(offset, offset + 25), total: rows.length, offset, limit: 25 }; }
const scope = (fleet?: string) => fleet ? '&fleet_id=eq.' + checkedId(fleet) : '';
const hireSelect = '*,vehicle:vehicles(registration,make_model),customer:hire_customers(name,company,phone)';

export async function hireList(ctx: Context, p: HireParams & { vehicle?: string; customer?: string; open?: boolean }): Promise<Page<Hire>> {
  const fleet = p.fleet || '', offset = pageOffset(p.offset), q = safeSearch(p.q);
  if (p.hire_status && !(hireStatuses as readonly string[]).includes(p.hire_status)) throw new Error('Unknown hire status.');
  if (ctx.demo) {
    const rows = demoHire().hires.filter(h => (!fleet || h.fleet_id === fleet) && (!p.vehicle || h.vehicle_id === p.vehicle) && (!p.customer || h.customer_id === p.customer)
      && (!p.hire_status || h.status === p.hire_status) && (!p.open || ['booked', 'on_hire', 'returned'].includes(h.status))
      && (!q || (h.reference + ' ' + h.vehicle?.registration + ' ' + h.customer?.name).toLowerCase().includes(q.toLowerCase())));
    return demoPage(rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at)), offset);
  }
  const query = new URLSearchParams({ select: hireSelect, order: 'starts_at.asc,id.asc', offset: String(offset), limit: '25' });
  if (fleet) query.set('fleet_id', 'eq.' + checkedId(fleet));
  if (p.vehicle) { query.set('vehicle_id', 'eq.' + checkedId(p.vehicle)); query.set('order', 'starts_at.desc,id.desc'); }
  if (p.customer) query.set('customer_id', 'eq.' + checkedId(p.customer));
  if (p.hire_status) query.set('status', 'eq.' + p.hire_status); else if (p.open) query.set('status', 'in.(booked,on_hire,returned)');
  if (q) query.set('reference', 'ilike.*' + q + '*');
  const page = await rest<{ rows: Hire[]; total: number }>('/rest/v1/hires?' + query, { count: true });
  return { ...page, offset, limit: 25 };
}

export async function hireSummary(ctx: Context, fleet?: string) {
  const now = new Date().toISOString(), soon = new Date(Date.now() + 86400000).toISOString();
  if (ctx.demo) {
    const d = demoHire(), hs = d.hires.filter(h => !fleet || h.fleet_id === fleet), dm = d.damage.filter(x => hs.some(h => h.id === x.hire_id));
    return { onHire: hs.filter(h => h.status === 'on_hire').length, late: hs.filter(h => h.status === 'on_hire' && h.ends_at < now).length,
      goingOut: hs.filter(h => h.status === 'booked' && h.starts_at <= soon).length, toSettle: hs.filter(h => h.status === 'returned').length,
      recharges: dm.filter(x => ['to_invoice', 'invoiced', 'disputed'].includes(x.recharge_status)).reduce((s, x) => s + (x.recharge_amount ?? 0), 0) };
  }
  const s = scope(fleet);
  const [onHire, late, goingOut, toSettle, open] = await Promise.all([
    countRows('hires', 'status=eq.on_hire' + s), countRows('hires', 'status=eq.on_hire&ends_at=lt.' + encodeURIComponent(now) + s),
    countRows('hires', 'status=eq.booked&starts_at=lte.' + encodeURIComponent(soon) + s), countRows('hires', 'status=eq.returned' + s),
    rest<{ recharge_amount: number | null }[]>('/rest/v1/hire_damage?select=recharge_amount&recharge_status=in.(to_invoice,invoiced,disputed)&limit=1000' + s)
  ]);
  return { onHire, late, goingOut, toSettle, recharges: open.reduce((t, x) => t + Number(x.recharge_amount ?? 0), 0) };
}

export async function hireCustomers(ctx: Context, fleet?: string, q?: string): Promise<HireCustomer[]> {
  const search = safeSearch(q);
  if (ctx.demo) return demoHire().customers.filter(c => (!fleet || c.fleet_id === fleet) && (!search || c.name.toLowerCase().includes(search.toLowerCase())));
  return allRows<HireCustomer>('hire_customers', 'active=eq.true&order=name.asc,id.asc' + scope(fleet) + (search ? '&or=(name.ilike.*' + search + '*,company.ilike.*' + search + '*,phone.ilike.*' + search + '*)' : ''));
}

export async function hireCustomer(ctx: Context, id: string): Promise<HireCustomer | null> {
  if (ctx.demo) return demoHire().customers.find(c => c.id === id) || null;
  return (await rest<HireCustomer[]>('/rest/v1/hire_customers?select=*&id=eq.' + checkedId(id)))[0] || null;
}

export async function hireRecord(ctx: Context, id: string) {
  if (ctx.demo) {
    const d = demoHire(), hire = d.hires.find(h => h.id === id);
    if (!hire) return null;
    return { hire, customer: d.customers.find(c => c.id === hire.customer_id) || null, inspections: d.inspections.filter(i => i.hire_id === id), photos: [] as HirePhoto[],
      damage: d.damage.filter(x => x.hire_id === id), claims: [] as HireClaimLink[] };
  }
  const hid = checkedId(id);
  const hire = (await rest<Hire[]>('/rest/v1/hires?select=' + hireSelect + '&id=eq.' + hid))[0];
  if (!hire) return null;
  const [customer, inspections, photos, damage, claims] = await Promise.all([
    hireCustomer(ctx, hire.customer_id),
    rest<HireInspection[]>('/rest/v1/hire_inspections?select=*&hire_id=eq.' + hid + '&order=inspected_at.asc'),
    rest<HirePhoto[]>('/rest/v1/hire_photos?select=id,hire_id,inspection_id,position,content_type,note,created_at&hire_id=eq.' + hid + '&order=created_at.asc,id.asc'),
    rest<HireDamage[]>('/rest/v1/hire_damage?select=*&hire_id=eq.' + hid + '&order=created_at.asc,id.asc'),
    rest<HireClaimLink[]>('/rest/v1/hire_claims?select=id,claim_id,claim:claims(reference,status,incident_at)&hire_id=eq.' + hid)
  ]);
  return { hire, customer, inspections, photos, damage, claims };
}
export type HireClaimLink = { id: string; claim_id: string; claim: { reference: string; status: string; incident_at: string } | null };

// The vehicles of a fleet, for the booking form.
export async function hireVehicles(ctx: Context, fleet?: string): Promise<{ id: string; fleet_id: string; registration: string; make_model: string | null }[]> {
  if (ctx.demo) return demoCrm().vehicles.filter(v => !fleet || v.fleet_id === fleet).map(v => ({ id: v.id, fleet_id: v.fleet_id, registration: v.registration, make_model: v.make_model }));
  if (!fleet) return [];
  return allRows('vehicles', 'fleet_id=eq.' + checkedId(fleet) + '&order=registration.asc,id.asc');
}

// Hires on one vehicle during a moment, used to link a claim to the hire it happened on.
export async function hireAt(ctx: Context, vehicle: string, at: string): Promise<Hire | null> {
  if (ctx.demo) return null;
  const rows = await rest<Hire[]>('/rest/v1/hires?select=' + hireSelect + '&vehicle_id=eq.' + checkedId(vehicle) + '&status=in.(on_hire,returned,closed)&checked_out_at=lte.' + encodeURIComponent(at) + '&order=checked_out_at.desc&limit=1');
  const h = rows[0];
  return h && (!h.returned_at || h.returned_at >= at) ? h : null;
}
