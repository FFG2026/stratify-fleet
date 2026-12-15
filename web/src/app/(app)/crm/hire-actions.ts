'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { rest, rpc, RestError } from '@/lib/rest';
import { requireContext, messageOf } from '@/lib/session';
import { checkedId } from '@/lib/ids';
import { londonToIso } from '@/lib/claims';
import { maxFileBytes, sniffFile } from '@/lib/drivers';
import { uploadFile, deleteFile } from '@/lib/storage';
import {
  canWriteHire, customerSchema, bookingSchema, reportSchema, damageSchema, damageUpdateSchema, settleSchema,
  photoPathPattern, contentTypeOf, checklistItems, maxHirePhotos, photoPositions, type Hire
} from '@/lib/hire';
import type { ActionResult } from '@/components/useAction';

async function writer() { const ctx = await requireContext(); if (!canWriteHire(ctx)) throw new RestError('Your account cannot change hires.', 403); return ctx; }
const fail = (e: unknown): ActionResult => ({ ok: false, message: e instanceof z.ZodError ? e.issues[0]?.message || 'Check the details.' : messageOf(e) });
const done = (message: string, hire?: string, redirectTo?: string): ActionResult => {
  revalidatePath('/crm'); if (hire) revalidatePath('/crm/hires/' + hire); revalidatePath('/crm/vehicles/[id]', 'page');
  return { ok: true, message, redirectTo };
};
async function hireOf(id: string) {
  const rows = await rest<Hire[]>('/rest/v1/hires?select=*&id=eq.' + checkedId(id));
  if (!rows[0]) throw new RestError('Hire not found in your fleet.', 404);
  return rows[0];
}
const at = (form: FormData, prefix: string) => {
  const date = String(form.get(prefix + '_date') || ''), time = String(form.get(prefix + '_time') || '');
  if (!date || !time) throw new RestError('Enter the date and time.', 400);
  return londonToIso(date, time);
};

export async function saveHireCustomer(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const data = customerSchema.parse({ ...Object.fromEntries(form), blocked: form.get('blocked') === 'on' }), id = String(form.get('id') || '');
    if (id) {
      const rows = await rest<{ id: string }[]>('/rest/v1/hire_customers?select=id&id=eq.' + checkedId(id) + '&fleet_id=eq.' + data.fleet_id);
      if (!rows.length) throw new RestError('Hire customer not found.', 404);
      await rest('/rest/v1/hire_customers?id=eq.' + id, { method: 'PATCH', body: data });
      return done('Hire customer updated.');
    }
    await rest('/rest/v1/hire_customers', { body: data });
    return done('Hire customer added.');
  } catch (e) { return fail(e); }
}

export async function createHire(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const fleet = checkedId(form.get('fleet_id')), vehicle = checkedId(form.get('vehicle_id'));
    const data = bookingSchema.parse({ ...Object.fromEntries(form), fleet_id: fleet, starts_at: at(form, 'start'), ends_at: at(form, 'end') });
    const owned = await rest<{ id: string }[]>('/rest/v1/vehicles?select=id&id=eq.' + vehicle + '&fleet_id=eq.' + fleet);
    if (!owned.length) throw new RestError('Choose a vehicle in this fleet.', 400);
    const id = crypto.randomUUID();
    try { await rest('/rest/v1/hires', { body: { id, ...data, vehicle_id: vehicle } }); }
    catch (e) {
      if (e instanceof RestError && /hire_no_double_booking|conflicting key/.test(e.message)) throw new RestError('That vehicle is already booked for some of those dates.', 409);
      throw e;
    }
    return done('Hire booked.', id, '/crm/hires/' + id);
  } catch (e) { return fail(e); }
}

export async function updateHireBooking(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('id')));
    if (form.get('cancel') === 'yes') {
      if (h.status !== 'booked') throw new RestError('Only a booking that has not gone out can be cancelled.', 400);
      await rest('/rest/v1/hires?id=eq.' + h.id, { method: 'PATCH', body: { status: 'cancelled' } });
      return done('Booking cancelled. The vehicle is free for those dates again.', h.id);
    }
    const ends_at = at(form, 'end');
    const patch: Record<string, unknown> = { ends_at, named_drivers: z.string().trim().max(1000).parse(form.get('named_drivers') || ''), notes: z.string().trim().max(4000).parse(form.get('notes') || '') };
    if (h.status === 'booked') patch.starts_at = at(form, 'start');
    if (Date.parse(ends_at) <= Date.parse(String(patch.starts_at ?? h.starts_at))) throw new RestError('The return must be after the start.', 400);
    try { await rest('/rest/v1/hires?id=eq.' + h.id, { method: 'PATCH', body: patch }); }
    catch (e) { if (e instanceof RestError && /hire_no_double_booking|conflicting key/.test(e.message)) throw new RestError('Another booking already has this vehicle for some of those dates.', 409); throw e; }
    return done(h.status === 'on_hire' ? 'Hire extended.' : 'Booking updated.', h.id);
  } catch (e) { return fail(e); }
}

// Each photo is uploaded on its own (keeping requests under the size limit) and returned for the report to include.
export async function uploadHirePhoto(form: FormData): Promise<ActionResult & { path?: string; size?: number }> {
  try {
    await writer();
    const h = await hireOf(String(form.get('hire_id')));
    if (!['booked', 'on_hire'].includes(h.status)) throw new RestError('Photos are taken at check-out and check-in.', 400);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) throw new RestError('Choose a photo.', 400);
    if (file.size > maxFileBytes) throw new RestError('Choose a photo under 4 MB.', 400);
    const bytes = new Uint8Array(await file.arrayBuffer()), kind = sniffFile(bytes);
    if (!kind || kind.type === 'application/pdf') throw new RestError('Use a JPG, PNG or WebP photo.', 400);
    const path = `${h.fleet_id}/hire/${h.id}/${crypto.randomUUID()}.${kind.ext}`;
    await uploadFile(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, kind.type, 'fleet-documents');
    return { ok: true, message: 'Photo added.', path, size: file.size };
  } catch (e) { return fail(e); }
}

const photoList = z.array(z.object({ position: z.enum([...photoPositions, 'signature']), storage_path: z.string(), size_bytes: z.number().int().min(1).max(maxFileBytes), note: z.string().trim().max(300).default('') })).max(maxHirePhotos + 1);

function readPhotos(form: FormData, h: Hire) {
  const photos = photoList.parse(JSON.parse(String(form.get('photos') || '[]')));
  const pattern = photoPathPattern(h.fleet_id, h.id);
  for (const p of photos) if (!pattern.test(p.storage_path)) throw new RestError('A photo did not upload properly. Take it again.', 400);
  if (!photos.some(p => p.position !== 'signature')) throw new RestError('Add photos of the vehicle.', 400);
  if (!photos.some(p => p.position === 'signature')) throw new RestError('Ask the customer to sign.', 400);
  return photos.map(p => ({ ...p, content_type: contentTypeOf(p.storage_path) }));
}
function readReport(form: FormData) {
  return reportSchema.parse({
    mileage: form.get('mileage'), fuel_eighths: form.get('fuel_eighths'),
    checklist: Object.fromEntries(checklistItems.map(([key]) => [key, form.get('check_' + key) === 'on'])),
    existing_damage: form.get('existing_damage') || '', notes: form.get('notes') || '', signed_by: form.get('signed_by') || ''
  });
}
async function discard(photos: { storage_path: string }[]) { await Promise.all(photos.map(p => deleteFile(p.storage_path, 'fleet-documents'))); }

export async function checkOutHire(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('id')));
    const version = z.iso.datetime({ offset: true }).parse(form.get('updated_at'));
    const report = readReport(form), photos = readPhotos(form, h);
    try { await rpc('hire_check_out', { p_hire: h.id, p_expected_updated_at: version, p_report: report, p_photos: photos }); }
    catch (e) { await discard(photos); throw e; }
    return done('Checked out. The vehicle is now on hire.', h.id);
  } catch (e) { return fail(e); }
}

export async function checkInHire(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('id')));
    const version = z.iso.datetime({ offset: true }).parse(form.get('updated_at'));
    const report = readReport(form), photos = readPhotos(form, h);
    const damage = z.array(damageSchema).max(20).parse(JSON.parse(String(form.get('damage') || '[]')));
    try { await rpc('hire_check_in', { p_hire: h.id, p_expected_updated_at: version, p_report: report, p_photos: photos, p_damage: damage }); }
    catch (e) { await discard(photos); throw e; }
    return done(damage.length ? `Checked in with ${damage.length} new damage ${damage.length === 1 ? 'item' : 'items'} recorded.` : 'Checked in. No new damage recorded.', h.id);
  } catch (e) { return fail(e); }
}

export async function updateHireDamage(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const id = checkedId(form.get('id')), data = damageUpdateSchema.parse(Object.fromEntries(form));
    const rows = await rest<{ hire_id: string }[]>('/rest/v1/hire_damage?select=hire_id&id=eq.' + id);
    if (!rows[0]) throw new RestError('Damage record not found.', 404);
    await rest('/rest/v1/hire_damage?id=eq.' + id, { method: 'PATCH', body: data });
    return done('Damage recharge updated.', rows[0].hire_id);
  } catch (e) { return fail(e); }
}

export async function addHireDamage(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('hire_id')));
    if (h.status !== 'returned') throw new RestError('Add damage found after check-in while the hire is being settled.', 400);
    const data = damageSchema.parse(Object.fromEntries(form));
    await rest('/rest/v1/hire_damage', { body: { ...data, fleet_id: h.fleet_id, hire_id: h.id, vehicle_id: h.vehicle_id, recharge_status: (data.recharge_amount ?? 0) > 0 ? 'to_invoice' : 'not_recharged' } });
    return done('Damage added.', h.id);
  } catch (e) { return fail(e); }
}

export async function settleHire(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('id')));
    const data = settleSchema.parse({ ...Object.fromEntries(form), close: form.get('close') === 'on' });
    if (data.deposit_retained !== null && h.deposit !== null && data.deposit_retained > h.deposit) throw new RestError('You cannot keep more than the deposit taken.', 400);
    await rest('/rest/v1/hires?id=eq.' + h.id, { method: 'PATCH', body: { deposit_status: data.deposit_status, deposit_retained: ['part_retained', 'retained'].includes(data.deposit_status) ? data.deposit_retained : null } });
    if (data.close) await rest('/rest/v1/hires?id=eq.' + h.id, { method: 'PATCH', body: { status: 'closed' } });
    return done(data.close ? 'Hire closed.' : 'Deposit updated.', h.id);
  } catch (e) { return fail(e); }
}

export async function linkHireClaim(form: FormData): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(String(form.get('hire_id'))), ref = z.string().trim().min(3, 'Enter the claim reference.').max(40).parse(form.get('reference'));
    const claims = await rest<{ id: string }[]>('/rest/v1/claims?select=id&fleet_id=eq.' + h.fleet_id + '&reference=eq.' + encodeURIComponent(ref.toUpperCase()));
    if (!claims[0]) throw new RestError('No claim with that reference in this fleet.', 404);
    await rest('/rest/v1/hire_claims', { body: { fleet_id: h.fleet_id, hire_id: h.id, claim_id: claims[0].id } });
    return done('Claim linked to this hire.', h.id);
  } catch (e) { return fail(e); }
}

// Called after a claim is reported from a hire, so the claim and hire stay linked.
export async function linkClaimToHire(hire: string, claim: string): Promise<ActionResult> {
  try {
    await writer();
    const h = await hireOf(hire);
    await rest('/rest/v1/hire_claims', { body: { fleet_id: h.fleet_id, hire_id: h.id, claim_id: checkedId(claim) } });
    return done('Claim linked to the hire.', h.id);
  } catch (e) { return fail(e); }
}
