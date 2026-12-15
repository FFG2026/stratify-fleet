'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAction, type ActionResult } from './useAction';
import { shrink } from '@/lib/shrink';
import {
  saveHireCustomer, createHire, updateHireBooking, uploadHirePhoto, checkOutHire, checkInHire, updateHireDamage, addHireDamage, settleHire, linkHireClaim
} from '@/app/(app)/crm/hire-actions';
import {
  checklistItems, guidedShots, photoPositions, positionLabel, severities, rechargeStatuses, rechargeLabel, depositStatuses, depositLabel, fuelLabel, maxHirePhotos,
  closeBlockers, type Hire, type HireCustomer, type HireDamage, type PhotoPosition
} from '@/lib/hire';

type Fleet = { id: string; name: string };
type Vehicle = { id: string; fleet_id: string; registration: string; make_model: string | null };
const Result = ({ result }: { result: { ok: boolean; message: string } | null }) => <p role="status" aria-live="polite" className={'form-note' + (result && !result.ok ? ' form-error' : '')}>{result?.message}</p>;
const parts = (iso: string | null) => {
  if (!iso) return { date: '', time: '' };
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const g = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
};
function When({ prefix, label, value, disabled }: { prefix: string; label: string; value?: string | null; disabled?: boolean }) {
  const v = parts(value ?? null);
  return <div className="two"><label>{label} date<input name={prefix + '_date'} type="date" required defaultValue={v.date} disabled={disabled} /></label><label>Time<input name={prefix + '_time'} type="time" required defaultValue={v.time || (prefix === 'start' ? '09:00' : '17:00')} disabled={disabled} /></label></div>;
}

export function HireCustomerForm({ fleets, fleet, disabled, customer }: { fleets: Fleet[]; fleet: string; disabled: boolean; customer?: HireCustomer }) {
  const { pending, result, onSubmit } = useAction(saveHireCustomer, !customer);
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}>
    {customer ? <><input type="hidden" name="id" value={customer.id} /><input type="hidden" name="fleet_id" value={customer.fleet_id} /></> : null}
    <div className="form-grid">
      {!customer && <label>Fleet<select name="fleet_id" required defaultValue={fleet}><option value="">Select a fleet</option>{fleets.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      <label>Customer type<select name="kind" defaultValue={customer?.kind || 'person'}><option value="person">Person</option><option value="company">Company</option></select></label>
      <label>Name<input name="name" required maxLength={160} defaultValue={customer?.name || ''} /></label>
      <label>Company (if any)<input name="company" maxLength={160} defaultValue={customer?.company || ''} /></label>
      <label>Email<input name="email" type="email" maxLength={254} defaultValue={customer?.email || ''} /></label>
      <label>Phone<input name="phone" type="tel" maxLength={40} defaultValue={customer?.phone || ''} /></label>
      <label>Driving licence number<input name="licence_number" maxLength={40} defaultValue={customer?.licence_number || ''} autoCapitalize="characters" /></label>
      <label>Licence expiry<input name="licence_expires_on" type="date" defaultValue={customer?.licence_expires_on || ''} /></label>
    </div>
    <label>Address<textarea name="address" maxLength={500} rows={2} defaultValue={customer?.address || ''} /></label>
    <label>Notes<textarea name="notes" maxLength={4000} rows={2} defaultValue={customer?.notes || ''} /></label>
    <label className="checkbox"><input type="checkbox" name="blocked" defaultChecked={customer?.blocked} /> Do not hire to this customer</label>
    <button className="primary">{customer ? 'Save customer' : 'Add hire customer'}</button>
  </fieldset><Result result={result} /></form>;
}

export function HireBookingForm({ fleets, fleet, vehicles, customers, disabled, vehicle }: { fleets: Fleet[]; fleet: string; vehicles: Vehicle[]; customers: HireCustomer[]; disabled: boolean; vehicle?: Vehicle }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(vehicle?.fleet_id || fleet);
  const [deposit, setDeposit] = useState('not_taken');
  const { pending, result, onSubmit } = useAction(createHire, false, r => { if (r.redirectTo) router.push(r.redirectTo); });
  const fleetVehicles = vehicles.filter(v => !chosen || v.fleet_id === chosen), fleetCustomers = customers.filter(c => !chosen || c.fleet_id === chosen);
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}>
    <div className="form-grid">
      {vehicle ? <><input type="hidden" name="fleet_id" value={vehicle.fleet_id} /><input type="hidden" name="vehicle_id" value={vehicle.id} /></> : <>
        <label>Fleet<select name="fleet_id" required value={chosen} onChange={e => setChosen(e.target.value)}><option value="">Select a fleet</option>{fleets.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label>Vehicle<select name="vehicle_id" required defaultValue=""><option value="">{chosen ? 'Choose a vehicle' : 'Choose a fleet first'}</option>{fleetVehicles.map(v => <option key={v.id} value={v.id}>{v.registration}{v.make_model ? ' · ' + v.make_model : ''}</option>)}</select></label>
      </>}
      <label>Hire customer<select name="customer_id" required defaultValue=""><option value="">{fleetCustomers.length ? 'Choose a customer' : 'Add a hire customer first'}</option>{fleetCustomers.filter(c => !c.blocked).map(c => <option key={c.id} value={c.id}>{c.name}{c.company && c.company !== c.name ? ' · ' + c.company : ''}</option>)}</select></label>
      <label>Daily rate (£)<input name="daily_rate" type="number" min="0" max="1000000" step="0.01" /></label>
    </div>
    <When prefix="start" label="Goes out" />
    <When prefix="end" label="Due back" />
    <div className="form-grid">
      <label>Deposit<select name="deposit_status" value={deposit} onChange={e => setDeposit(e.target.value)}><option value="not_taken">No deposit</option><option value="held">Deposit taken</option></select></label>
      {deposit === 'held' && <label>Deposit amount (£)<input name="deposit" type="number" min="0.01" max="1000000" step="0.01" required /></label>}
    </div>
    <label>Named drivers (other than the customer)<textarea name="named_drivers" maxLength={1000} rows={2} placeholder="Name and licence number of anyone else allowed to drive" /></label>
    <label>Notes<textarea name="notes" maxLength={4000} rows={2} /></label>
    <p className="form-note">The vehicle can only go out once it is on cover. A vehicle cannot be booked twice for the same time.</p>
    <button className="primary">Book hire</button>
  </fieldset><Result result={result} /></form>;
}

export function HireEditForm({ hire, disabled }: { hire: Hire; disabled: boolean }) {
  const router = useRouter();
  const { pending, result, onSubmit, run } = useAction(updateHireBooking, false, () => router.refresh());
  const [confirming, setConfirming] = useState(false);
  const cancel = () => { if (!confirming) return setConfirming(true); const d = new FormData(); d.set('id', hire.id); d.set('cancel', 'yes'); run(d); };
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}><input type="hidden" name="id" value={hire.id} />
    {hire.status === 'booked' && <When prefix="start" label="Goes out" value={hire.starts_at} />}
    <When prefix="end" label={hire.status === 'on_hire' ? 'Extend to' : 'Due back'} value={hire.ends_at} />
    <label>Named drivers<textarea name="named_drivers" maxLength={1000} rows={2} defaultValue={hire.named_drivers} /></label>
    <label>Notes<textarea name="notes" maxLength={4000} rows={2} defaultValue={hire.notes} /></label>
    <div className="actions"><button className="primary">{hire.status === 'on_hire' ? 'Save extension' : 'Save booking'}</button>{hire.status === 'booked' && <button type="button" onClick={cancel}>{confirming ? 'Yes, cancel this booking' : 'Cancel booking'}</button>}</div>
  </fieldset><Result result={result} /></form>;
}

function SignaturePad({ onChange }: { onChange: (blank: boolean) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), drawing = useRef(false);
  useEffect(() => { const c = ref.current!, ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111'; }, []);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [(e.clientX - r.left) * e.currentTarget.width / r.width, (e.clientY - r.top) * e.currentTarget.height / r.height]; };
  const clear = () => { const c = ref.current!, ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); onChange(true); };
  return <div className="signature"><canvas ref={ref} width={600} height={180} aria-label="Signature box" style={{ width: '100%', maxWidth: 600, border: '1px solid var(--line)', borderRadius: 8, touchAction: 'none', background: '#fff' }}
    onPointerDown={e => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const ctx = e.currentTarget.getContext('2d')!, [x, y] = point(e); ctx.beginPath(); ctx.moveTo(x, y); }}
    onPointerMove={e => { if (!drawing.current) return; const ctx = e.currentTarget.getContext('2d')!, [x, y] = point(e); ctx.lineTo(x, y); ctx.stroke(); onChange(false); }}
    onPointerUp={() => { drawing.current = false; }} onPointerLeave={() => { drawing.current = false; }} />
    <button type="button" className="textbtn" onClick={clear}>Clear signature</button></div>;
}
const signatureBlob = (): Promise<Blob | null> => new Promise(resolve => { const c = document.querySelector<HTMLCanvasElement>('.signature canvas'); if (!c) return resolve(null); c.toBlob(resolve, 'image/png'); });

type Shot = { key: string; position: PhotoPosition; file: File | null; note: string };
type DamageRow = { area: string; description: string; severity: string; repair_cost: string; recharge_amount: string };

export function InspectionForm({ hire, mode, outMileage, disabled }: { hire: Hire; mode: 'check_out' | 'check_in'; outMileage?: number | null; disabled: boolean }) {
  const router = useRouter();
  const [shots, setShots] = useState<Shot[]>(guidedShots.map(p => ({ key: p, position: p, file: null, note: '' })));
  const [damage, setDamage] = useState<DamageRow[]>([]);
  const [blank, setBlank] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [fuel, setFuel] = useState(8);
  const setShot = (key: string, patch: Partial<Shot>) => setShots(s => s.map(x => x.key === key ? { ...x, ...patch } : x));
  const addShot = (position: PhotoPosition) => setShots(s => s.length >= maxHirePhotos ? s : [...s, { key: crypto.randomUUID(), position, file: null, note: '' }]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), chosen = shots.filter(s => s.file);
    if (!chosen.length) return setResult({ ok: false, message: 'Add photos of the vehicle.' });
    if (blank) return setResult({ ok: false, message: 'Ask the customer to sign in the box.' });
    setBusy(true); setResult(null);
    try {
      const uploaded: { position: PhotoPosition; storage_path: string; size_bytes: number; note: string }[] = [];
      for (let i = 0; i < chosen.length; i++) {
        setResult({ ok: true, message: `Uploading photo ${i + 1} of ${chosen.length}…` });
        const d = new FormData(); d.set('hire_id', hire.id); d.set('file', await shrink(chosen[i].file!));
        const r = await uploadHirePhoto(d);
        if (!r.ok || !r.path) throw new Error(`${positionLabel(chosen[i].position)} photo: ${r.message}`);
        uploaded.push({ position: chosen[i].position, storage_path: r.path, size_bytes: r.size!, note: chosen[i].note.slice(0, 300) });
      }
      const sig = await signatureBlob();
      if (!sig) throw new Error('Ask the customer to sign in the box.');
      const d = new FormData(); d.set('hire_id', hire.id); d.set('file', new File([sig], 'signature.png', { type: 'image/png' }));
      const r = await uploadHirePhoto(d);
      if (!r.ok || !r.path) throw new Error('Signature: ' + r.message);
      uploaded.push({ position: 'signature', storage_path: r.path, size_bytes: r.size!, note: '' });
      form.set('photos', JSON.stringify(uploaded));
      if (mode === 'check_in') form.set('damage', JSON.stringify(damage.filter(x => x.area.trim() || x.description.trim())));
      const outcome = await (mode === 'check_out' ? checkOutHire : checkInHire)(form);
      setResult(outcome);
      if (outcome.ok) router.refresh();
    } catch (e) { setResult({ ok: false, message: e instanceof Error ? e.message : 'Something went wrong. Try again.' }); }
    finally { setBusy(false); }
  };
  return <form onSubmit={submit} className="hire-inspection"><fieldset disabled={disabled || busy}>
    <input type="hidden" name="id" value={hire.id} /><input type="hidden" name="updated_at" value={hire.updated_at} />
    <div className="form-grid">
      <label>Mileage{mode === 'check_in' && outMileage != null ? ` (out at ${outMileage.toLocaleString('en-GB')})` : ''}<input name="mileage" type="number" required min={mode === 'check_in' && outMileage != null ? outMileage : 0} max="5000000" step="1" inputMode="numeric" /></label>
      <label>Fuel level: {fuelLabel(fuel)}<input name="fuel_eighths" type="range" min="0" max="8" step="1" value={fuel} onChange={e => setFuel(Number(e.target.value))} /></label>
    </div>
    <fieldset className="group"><legend>Checklist</legend>{checklistItems.map(([key, text]) => <label className="checkbox" key={key}><input type="checkbox" name={'check_' + key} /> {text}</label>)}</fieldset>
    <fieldset className="group"><legend>Photos</legend>
      <p className="form-note">Take each guided shot. Add close-ups of any damage. Phone photos are shrunk before upload.</p>
      <div className="hire-shots">{shots.map(s => <div className="hire-shot" key={s.key}>
        <label>{positionLabel(s.position)}<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" capture="environment" onChange={e => setShot(s.key, { file: e.target.files?.[0] ?? null })} /></label>
        {s.file && <span className="subtext">✓ {s.file.name}</span>}
        {!guidedShots.includes(s.position) && <input aria-label="Photo note" placeholder="What does this show?" maxLength={300} value={s.note} onChange={e => setShot(s.key, { note: e.target.value })} />}
      </div>)}</div>
      <div className="actions"><button type="button" onClick={() => addShot('damage')}>＋ Damage close-up</button><select aria-label="Add another photo" value="" onChange={e => e.target.value && addShot(e.target.value as PhotoPosition)}><option value="">＋ Another photo…</option>{photoPositions.map(p => <option key={p} value={p}>{positionLabel(p)}</option>)}</select></div>
    </fieldset>
    {mode === 'check_out' && <label>Existing damage on the vehicle<textarea name="existing_damage" maxLength={4000} rows={3} placeholder="For example: small chip on windscreen, scuff on rear nearside bumper" /></label>}
    {mode === 'check_in' && <fieldset className="group"><legend>New damage found on return</legend>
      {damage.map((d, i) => <div className="form-grid hire-damage-row" key={i}>
        <label>Where<input maxLength={80} value={d.area} onChange={e => setDamage(x => x.map((r, j) => j === i ? { ...r, area: e.target.value } : r))} placeholder="Rear bumper" /></label>
        <label>Severity<select value={d.severity} onChange={e => setDamage(x => x.map((r, j) => j === i ? { ...r, severity: e.target.value } : r))}>{severities.map(s => <option key={s} value={s}>{positionLabel(s)}</option>)}</select></label>
        <label>Repair cost (£)<input type="number" min="0" step="0.01" value={d.repair_cost} onChange={e => setDamage(x => x.map((r, j) => j === i ? { ...r, repair_cost: e.target.value } : r))} /></label>
        <label>Recharge to customer (£)<input type="number" min="0" step="0.01" value={d.recharge_amount} onChange={e => setDamage(x => x.map((r, j) => j === i ? { ...r, recharge_amount: e.target.value } : r))} /></label>
        <label className="wide">What is the damage?<input maxLength={2000} value={d.description} onChange={e => setDamage(x => x.map((r, j) => j === i ? { ...r, description: e.target.value } : r))} /></label>
        <button type="button" className="textbtn" onClick={() => setDamage(x => x.filter((_, j) => j !== i))}>Remove</button>
      </div>)}
      <button type="button" onClick={() => setDamage(x => [...x, { area: '', description: '', severity: 'minor', repair_cost: '', recharge_amount: '' }])}>＋ Record new damage</button>
      {!damage.length && <p className="form-note">No new damage recorded. Compare with the check-out photos before signing.</p>}
    </fieldset>}
    <label>Notes<textarea name="notes" maxLength={4000} rows={2} /></label>
    <fieldset className="group"><legend>Customer signature</legend>
      <label>Name of the person signing<input name="signed_by" required maxLength={160} defaultValue={hire.customer?.name || ''} /></label>
      <SignaturePad onChange={setBlank} />
      <p className="form-note">{mode === 'check_out' ? 'The customer confirms the vehicle’s condition, mileage and fuel as recorded above.' : 'The customer confirms the condition on return, including any new damage listed.'} The report cannot be changed once signed.</p>
    </fieldset>
    <button className="primary">{busy ? 'Saving…' : mode === 'check_out' ? 'Sign and check out' : 'Sign and check in'}</button>
  </fieldset><Result result={result} /></form>;
}

export function DamageEditor({ damage, disabled }: { damage: HireDamage; disabled: boolean }) {
  const router = useRouter();
  const { pending, result, onSubmit } = useAction(updateHireDamage, false, () => router.refresh());
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}><input type="hidden" name="id" value={damage.id} />
    <div className="form-grid">
      <label>Repair cost (£)<input name="repair_cost" type="number" min="0" step="0.01" defaultValue={damage.repair_cost ?? ''} /></label>
      <label>Recharge (£)<input name="recharge_amount" type="number" min="0" step="0.01" defaultValue={damage.recharge_amount ?? ''} /></label>
      <label>Recharge status<select name="recharge_status" defaultValue={damage.recharge_status}>{rechargeStatuses.map(s => <option key={s} value={s}>{rechargeLabel(s)}</option>)}</select></label>
    </div>
    <label>Notes<input name="notes" maxLength={2000} defaultValue={damage.notes} /></label>
    <button>Save</button>
  </fieldset><Result result={result} /></form>;
}

export function AddDamageForm({ hire, disabled }: { hire: Hire; disabled: boolean }) {
  const router = useRouter();
  const { pending, result, onSubmit } = useAction(addHireDamage, true, () => router.refresh());
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}><input type="hidden" name="hire_id" value={hire.id} />
    <div className="form-grid">
      <label>Where<input name="area" required maxLength={80} /></label>
      <label>Severity<select name="severity" defaultValue="minor">{severities.map(s => <option key={s} value={s}>{positionLabel(s)}</option>)}</select></label>
      <label>Repair cost (£)<input name="repair_cost" type="number" min="0" step="0.01" /></label>
      <label>Recharge (£)<input name="recharge_amount" type="number" min="0" step="0.01" /></label>
    </div>
    <label>What is the damage?<input name="description" required maxLength={2000} /></label>
    <button>Add damage</button>
  </fieldset><Result result={result} /></form>;
}

export function SettleForm({ hire, damage, disabled }: { hire: Hire; damage: HireDamage[]; disabled: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<string>(hire.deposit_status);
  const { pending, result, onSubmit } = useAction(settleHire, false, () => router.refresh());
  const blockers = closeBlockers({ status: hire.status, deposit_status: status as Hire['deposit_status'] }, damage);
  return <form onSubmit={onSubmit}><fieldset disabled={disabled || pending}><input type="hidden" name="id" value={hire.id} />
    <div className="form-grid">
      <label>Deposit{hire.deposit ? ` (£${hire.deposit})` : ''}<select name="deposit_status" value={status} onChange={e => setStatus(e.target.value)}>{depositStatuses.map(s => <option key={s} value={s}>{depositLabel(s)}</option>)}</select></label>
      {['part_retained', 'retained'].includes(status) && <label>Amount kept (£)<input name="deposit_retained" type="number" min="0" max={hire.deposit ?? undefined} step="0.01" required defaultValue={hire.deposit_retained ?? (status === 'retained' ? hire.deposit ?? '' : '')} /></label>}
    </div>
    <label className="checkbox"><input type="checkbox" name="close" disabled={blockers.length > 0} /> Close the hire</label>
    {blockers.length > 0 && <p className="form-note">To close: {blockers.join(' ')}</p>}
    <button className="primary">Save</button>
  </fieldset><Result result={result} /></form>;
}

export function ClaimLinkForm({ hire, disabled }: { hire: Hire; disabled: boolean }) {
  const router = useRouter();
  const { pending, result, onSubmit } = useAction(linkHireClaim, true, () => router.refresh());
  return <form onSubmit={onSubmit} className="inline-form"><fieldset disabled={disabled || pending}><input type="hidden" name="hire_id" value={hire.id} />
    <label>Link an existing claim<input name="reference" required maxLength={40} placeholder="Claim reference" autoCapitalize="characters" /></label><button>Link claim</button>
  </fieldset><Result result={result} /></form>;
}
