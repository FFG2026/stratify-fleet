// Content for the MGA partner pack page: what the portal does today, what is still to build,
// and the business work outside the portal. Plain data so it can be checked by tests.

export type Status = 'built' | 'setup' | 'partial' | 'progress' | 'todo';

export const statusLabel: Record<Status, string> = {
  built: 'Built',
  setup: 'Built · needs switching on',
  partial: 'Partly built',
  progress: 'Built · awaiting go-live',
  todo: 'To build'
};

export type Capability = { name: string; detail: string; status: Status; href?: string };
export type Area = { title: string; summary: string; items: Capability[] };

export const areas: Area[] = [
  {
    title: 'Set-up and distribution',
    summary: 'One platform for every insurer and fleet, each kept apart by the database.',
    items: [
      { name: 'Insurer and customer onboarding', detail: 'Create insurers and fleet customers, add policies, renew without a gap in cover, move a customer between insurers.', status: 'built', href: '/organisations' },
      { name: 'Users and roles', detail: 'Platform, insurer admin, claims and accounts, fleet admin, manager and accounts, driver, TPA and repair shop logins. Invitations and temporary passwords.', status: 'built', href: '/users' },
      { name: 'White label', detail: 'Each insurer sets its name, colour and logo, seen by its staff, fleets and drivers.', status: 'built', href: '/branding' },
      { name: 'Own web address per insurer', detail: 'For example fleet.insurer.co.uk, with branded emails.', status: 'todo' },
      { name: 'Broker and introducer logins', detail: 'Brokers place and service fleets, with their commission shown on the bordereau.', status: 'todo' }
    ]
  },
  {
    title: 'Underwriting and pricing',
    summary: 'Daily-rate pricing set per policy, with the insurer in control of what goes on cover.',
    items: [
      { name: 'Rates and policy terms', detail: 'Daily rate per policy, IPT at 12% on top, commission, addition and removal fees, 28-day minimum cover. History is kept.', status: 'built', href: '/rates' },
      { name: 'Delegated authority rulebook', detail: 'Each insurer sets permitted vehicle types, uses and territory, vehicle value and age, fleet size, fleet value and premium, and driver age and points. Anything outside is referred automatically before cover starts. Named people authorise up to their own value limit.', status: 'built', href: '/authority' },
      { name: 'Authorisations and overrides', detail: 'Referred vehicles wait for the insurer to approve, query or decline, with the rules broken shown. Authorising outside the rulebook needs a reason, and who decided, why and when is kept in a record that cannot be edited.', status: 'built', href: '/referrals' },
      { name: 'Quote and bind for a new fleet', detail: 'Proposal form, vehicle schedule, claims experience, underwriting questions, quote, and bind to a live policy.', status: 'todo' },
      { name: 'Rating engine', detail: 'Price by vehicle type, use, area and driver, within the underwriting limits the insurer delegates.', status: 'todo' },
      { name: 'Book and loss MI', detail: 'Vehicles on cover, earned premium, claims per vehicle-year, late cover, licence checks overdue.', status: 'built', href: '/insurer' },
      { name: 'Insurer control centre', detail: 'One home screen of exceptions and performance: written and earned premium, loss ratio with the calculation shown, deteriorating fleets, vehicles awaiting authorisation, renewals and month-end reports not yet locked.', status: 'built', href: '/control-centre' }
    ]
  },
  {
    title: 'Policy administration',
    summary: 'Real-time cover, with every change recorded and nothing ever deleted.',
    items: [
      { name: 'Add and remove vehicles', detail: 'Future-dated additions, no backdating by fleets, exact time each vehicle was added. Every period of cover is kept.', status: 'built', href: '/changes' },
      { name: 'Bulk upload', detail: 'Up to 500 vehicles from a spreadsheet, checked row by row first.', status: 'built', href: '/changes' },
      { name: 'Vehicle register and search', detail: 'Search by registration, filter by status, export to CSV.', status: 'built', href: '/fleet' },
      { name: 'DVLA vehicle lookup', detail: 'Fills in the make from the registration. Waiting on a DVLA key.', status: 'setup', href: '/changes' },
      { name: 'Policy documents', detail: 'Certificate of motor insurance, schedule and endorsements produced on every change. A certificate is required by law.', status: 'todo' },
      { name: 'Motor Insurance Database (MID)', detail: 'Cover records are prepared and counted. Nothing is sent yet.', status: 'partial', href: '/integrations' }
    ]
  },
  {
    title: 'Finance',
    summary: 'Month-end in one press, with the same figures for insurer and fleet.',
    items: [
      { name: 'Monthly reconciliation', detail: 'Every vehicle-day calculated from cover periods, net, IPT and gross, CSV and print.', status: 'built', href: '/reconciliation' },
      { name: 'Premium bordereau', detail: 'Per-vehicle movements, commission, fees and net to insurer, with CSV export.', status: 'built', href: '/bordereau' },
      { name: 'Claims bordereau', detail: 'Standard and Lloyd\u2019s-style CSV, cause of loss and liability coding, recoveries, salvage and excess, plus a burn rate CSV.', status: 'built', href: '/claims-bordereau' },
      { name: 'Burn rate', detail: 'Claims paid and reserved against earned premium, per insurer and policy.', status: 'built', href: '/burn-rate' },
      { name: 'Taking payment', detail: 'Direct debit or card collection, credit control, cancellation for non-payment.', status: 'todo' }
    ]
  },
  {
    title: 'Claims',
    summary: 'Crash to claim from the driver’s phone, already linked to the policy, vehicle and driver.',
    items: [
      { name: 'Accident reporting (FNOL)', detail: 'Driver or fleet reports with photos, third parties, witnesses and police. Warns when cover was added after the incident.', status: 'built', href: '/claims' },
      { name: 'Insurer claims inbox', detail: 'Handler queues, response clocks, assignment, document requests, reminders, saved replies, possible duplicates.', status: 'built', href: '/claims' },
      { name: 'Third-party administrators', detail: 'Route claims to TPAs. The insurer keeps the final decision.', status: 'built', href: '/tpas' },
      { name: 'Repair shops', detail: 'Instruct approved repairers and track repair progress.', status: 'built', href: '/repairers' },
      { name: 'Claim costs', detail: 'Paid and reserve recorded by the insurer.', status: 'built', href: '/burn-rate' },
      { name: 'Claims oversight', detail: 'Incident-to-notification time, open claims by age, status, customer and cause, reserve changes, large-loss alerts, repeat incidents by vehicle and driver, and who owns each next step (customer, TPA or insurer).', status: 'built', href: '/control-centre' },
      { name: 'CUE records', detail: 'CUE-ready records prepared and queued from each claim. Not sent automatically.', status: 'partial', href: '/integrations' }
    ]
  },
  {
    title: 'Drivers and risk data',
    summary: 'The data an insurer wants, collected from day one.',
    items: [
      { name: 'Driver file', detail: 'Licence and documents, consents, three-year job history, claims and convictions.', status: 'built', href: '/drivers' },
      { name: 'Licence checks', detail: 'DVLA check codes captured and results recorded. Automatic DVLA checks still to add.', status: 'partial', href: '/drivers' },
      { name: 'National driver database', detail: 'Opt-in history insurers can search, every search audited. Needs legal review before real use.', status: 'built', href: '/drivers/national' },
      { name: 'Telematics', detail: 'Trips, events, driving score and crash alerts, loaded by file. No live tracker feed yet.', status: 'partial', href: '/telematics' },
      { name: 'Fleet CRM and maintenance', detail: 'MOT, tax, service, mileage, bookings, contacts, documents. Gives fleets a reason to log in daily.', status: 'built', href: '/crm' },
      { name: 'Vehicle hire', detail: 'For fleets that hire vehicles out: hire customers, bookings with no double-booking, check-out and check-in reports with guided photos, fuel, mileage and an on-screen signature, damage recharges and deposits. A vehicle only goes out when it is on cover, and an accident on a hire becomes a linked claim.', status: 'built', href: '/crm' }
    ]
  },
  {
    title: 'Control and security',
    summary: 'What an insurer’s due diligence will look for.',
    items: [
      { name: 'Audit log', detail: 'Who did what and when, across cover, claims, users and data views.', status: 'built', href: '/audit' },
      { name: 'Tenant separation', detail: 'Row-level security in the database: an insurer never sees another insurer’s customers.', status: 'built' },
      { name: 'Two-step sign-in and password reset', detail: 'Authenticator app sign-in, can be made compulsory for administrators.', status: 'built', href: '/security' },
      { name: 'Email notifications', detail: 'Access and claim emails. Waiting on an email provider key.', status: 'setup' },
      { name: 'Phone app', detail: 'Installs on iPhone and Android from the browser.', status: 'built', href: '/install' },
      { name: 'Production environment', detail: 'Separate production database on a paid plan with backups, private code repository, penetration test.', status: 'todo' }
    ]
  }
];

export type Gap = { name: string; why: string; when: 'Before the first policy' | 'Before scaling' };

export const gaps: Gap[] = [
  { name: 'Policy documents', why: 'Certificate of motor insurance, schedule and endorsements, produced automatically on each change.', when: 'Before the first policy' },
  { name: 'Live MID submission', why: 'Or an agreed file the insurer sends, until a direct connection is set up.', when: 'Before the first policy' },
  { name: 'Quote and bind', why: 'Proposal form, vehicle schedule, claims experience, underwriting questions, quote and bind.', when: 'Before the first policy' },
  { name: 'Taking payment', why: 'Direct debit or card collection against the monthly reconciliation, with credit control.', when: 'Before the first policy' },
  { name: 'Production environment', why: 'Separate production database, backups, private repository, penetration test.', when: 'Before the first policy' },
  { name: 'Rating engine', why: 'Price by vehicle, use, area and driver, inside delegated limits.', when: 'Before scaling' },
  { name: 'Bordereau sign-off and audit file', why: 'Monthly sign-off with a locked copy of each submitted bordereau, and one audit file for the insurer. The authority rulebook and override record are built.', when: 'Before scaling' },
  { name: 'Broker and introducer logins', why: 'Brokers place and service fleets, with their commission.', when: 'Before scaling' },
  { name: 'Complaints log', why: 'Record and track complaints and outcomes. Small businesses can take complaints to the Financial Ombudsman.', when: 'Before scaling' },
  { name: 'KYC and sanctions checks', why: 'Check each new customer before cover starts.', when: 'Before scaling' },
  { name: 'Automatic DVLA licence checks', why: 'Replace the manual check code with a direct DVLA check.', when: 'Before scaling' },
  { name: 'Live telematics feed', why: 'Connect the chosen tracker supplier instead of file uploads.', when: 'Before scaling' },
  { name: 'Renewal pack', why: 'One-click evidence pack and renewal quote for each fleet.', when: 'Before scaling' },
  { name: 'Own web address per insurer', why: 'Insurer-branded address and emails.', when: 'Before scaling' }
];

export const workstreams: { name: string; detail: string }[] = [
  { name: 'FCA permissions', detail: 'Full authorisation for the MGA, or start as an appointed representative of an authorised principal.' },
  { name: 'Capacity', detail: 'A binding authority agreement with an insurer: product, limits, commission, claims authority and reporting.' },
  { name: 'Company structure', detail: 'The MGA company, the platform company, and the software licence between them.' },
  { name: 'MID route', detail: 'Agree who submits to the Motor Insurance Database and how.' },
  { name: 'Data protection', detail: 'ICO registration, privacy notices, impact assessments for drivers, telematics and the national driver database, legal review of consent wording.' },
  { name: 'Insurer supplier checks', detail: 'Penetration test, information security and continuity policies, service levels, cyber and PI insurance.' },
  { name: 'Claims handling', detail: 'In-house or TPA, and the claims authority the insurer gives.' },
  { name: 'Distribution', detail: 'Terms of business with brokers, and the first pilot fleets.' }
];

export const decisions: string[] = [
  'Who provides capacity, and on what limits',
  'Who submits to the MID',
  'Claims handled in-house or by a TPA',
  'Pricing basis: daily rate per policy now, rating engine later',
  'Confirm the 28-day minimum, fees and commission',
  'First telematics supplier',
  'Pilot fleets and a target date for the first policy',
  'Company structure and who owns what'
];

export function counts(list: Area[] = areas) {
  const all = list.flatMap(a => a.items);
  const by = (s: Status[]) => all.filter(i => s.includes(i.status)).length;
  return { total: all.length, built: by(['built', 'setup']), partial: by(['partial', 'progress']), todo: by(['todo']) };
}
