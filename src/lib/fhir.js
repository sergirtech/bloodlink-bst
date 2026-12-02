// Registres per als sistemes del BST en l'estàndard HL7 FHIR R4 (4.0.1).
//
// Cada exportació és un Bundle de tipus «transaction»: es pot enviar tal qual (POST) a l'arrel de
// qualsevol servidor FHIR R4 i crea o actualitza els recursos sense duplicar-los, perquè cada entrada
// fa una actualització condicional per identificador (PUT Patient?identifier=…).
//
//  Donant              → Patient (+ Observation del grup sanguini, LOINC 882-1)
//  Punt de donació     → Location (coordenades, adreça, horari)
//  Cita                → Appointment
//  Donació feta        → Encounter (la visita) + Procedure (l'extracció, amb el volum)
//
// Terminologies: SNOMED CT (tipus de donació i grup sanguini), LOINC, HL7 v2/v3 i UCUM.
// Els codis s'han verificat al servidor de terminologia d'HL7 (tx.fhir.org).
// Documentació: docs/FHIR.md

export const FHIR_VERSION = '4.0.1'
const NS = 'https://bst.cat/fhir'
export const SYSTEM = {
  donor: `${NS}/sid/donor-id`,
  appointment: `${NS}/sid/appointment-id`,
  donation: `${NS}/sid/donation-id`,
  point: `${NS}/sid/donation-point`,
  bundle: `${NS}/sid/bundle-id`,
  donationType: `${NS}/CodeSystem/donation-type`,
  volume: `${NS}/StructureDefinition/collected-volume`,
}
const SCT = 'http://snomed.info/sct'
const LOINC = 'http://loinc.org'
const UCUM = 'http://unitsofmeasure.org'

/** Codi provisional de la cita: la base de dades el substitueix per l'identificador real en reservar. */
export const PENDING_ID = 'PENDING-ID'

// Tipus de donació: codi propi del BST + SNOMED CT quan n'hi ha un d'exacte
export const DONATION_CODES = {
  whole_blood: { display: 'Donació de sang total', snomed: ['25179006', 'Whole blood unit collection'] },
  plasma: { display: 'Donació de plasma (plasmafèresi)', snomed: ['20720000', 'Plasmapheresis'] },
  platelets: { display: 'Donació de plaquetes (plaquetofèresi)', snomed: ['72541002', 'Plateletpheresis'] },
  tissue_marrow: { display: 'Donació de teixits / registre de medul·la òssia', snomed: null },
}
const BLOOD_GROUPS = {
  '0-': ['278148006', 'Blood group O Rh(D) negative'], '0+': ['278147001', 'Blood group O Rh(D) positive'],
  'A-': ['278152006', 'Blood group A Rh(D) negative'], 'A+': ['278149003', 'Blood group A Rh(D) positive'],
  'B-': ['278153001', 'Blood group B Rh(D) negative'], 'B+': ['278150003', 'Blood group B Rh(D) positive'],
  'AB-': ['278154007', 'Blood group AB Rh(D) negative'], 'AB+': ['278151004', 'Blood group AB Rh(D) positive'],
}
const APPT_STATUS = { scheduled: 'booked', checked_in: 'arrived', completed: 'fulfilled', cancelled: 'cancelled', no_show: 'noshow' }
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)))
export const e164 = (phone) => {
  if (!phone) return null
  const d = phone.replace(/[^\d+]/g, '')
  return /^\d{9}$/.test(d) ? `+34${d}` : d.startsWith('00') ? `+${d.slice(2)}` : d
}
const clean = (o) => {
  if (Array.isArray(o)) { const a = o.map(clean).filter((x) => x !== undefined); return a.length ? a : undefined }
  if (o && typeof o === 'object') {
    const r = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v !== undefined))
    return Object.keys(r).length ? r : undefined
  }
  return o === null || o === '' ? undefined : o
}
const isoDate = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z')

export function donationTypeConcept(typeId) {
  const t = DONATION_CODES[typeId] || { display: typeId, snomed: null }
  return {
    coding: [
      ...(t.snomed ? [{ system: SCT, code: t.snomed[0], display: t.snomed[1] }] : []),
      { system: SYSTEM.donationType, code: typeId, display: t.display },
    ],
    text: t.display,
  }
}

/* ───────────── Recursos ───────────── */
export function patientResource(donor, contact = {}) {
  const name = (contact.name || donor.fullName || '').trim()
  const [given, ...family] = name.split(/\s+/)
  return clean({
    resourceType: 'Patient',
    identifier: [{ use: 'official', system: SYSTEM.donor, value: donor.id }],
    active: true,
    name: [{ use: 'official', text: name, family: family.join(' ') || null, given: given ? [given] : null }],
    telecom: [
      e164(contact.phone || donor.phone) && { system: 'phone', value: e164(contact.phone || donor.phone), use: 'mobile', rank: 1 },
      (contact.email || donor.email) && { system: 'email', value: contact.email || donor.email },
    ].filter(Boolean),
    birthDate: donor.birthDate || null,
    address: [{ use: 'home', city: donor.municipality || null, district: donor.district || null, postalCode: donor.postalCode || null, country: 'ES' }],
    communication: [{ language: { coding: [{ system: 'urn:ietf:bcp:47', code: 'ca', display: 'català' }] }, preferred: true }],
  })
}

export function bloodGroupObservation(donor, patientRef) {
  const g = BLOOD_GROUPS[donor.bloodGroup]
  if (!g) return null
  return clean({
    resourceType: 'Observation',
    status: 'preliminary', // declarat pel donant: el BST el confirma al laboratori
    category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'laboratory', display: 'Laboratory' }] }],
    code: { coding: [{ system: LOINC, code: '882-1', display: 'ABO and Rh group [Type] in Blood' }] },
    subject: patientRef,
    valueCodeableConcept: { coding: [{ system: SCT, code: g[0], display: g[1] }], text: donor.bloodGroup.replace('0', 'O') },
    note: [{ text: "Declarat pel donant a l'app; pendent de confirmació analítica." }],
  })
}

export function locationResource(point) {
  if (!point) return null
  const hospital = point.kind === 'hospital'
  const hours = hospital
    ? Object.entries(point.schedule || {}).flatMap(([d, list]) => list.map(([a, b]) => ({ daysOfWeek: [DAYS[d]], openingTime: `${a}:00`, closingTime: `${b}:00` })))
    : (point.slots || []).map((s) => ({ daysOfWeek: [DAYS[new Date(`${point.date}T12:00:00`).getDay()]], openingTime: `${s.from}:00`, closingTime: `${s.to}:00` }))
  return clean({
    resourceType: 'Location',
    identifier: [{ system: SYSTEM.point, value: point.code }],
    status: point.closed ? 'inactive' : 'active',
    name: point.name,
    description: hospital ? 'Hospital amb espai de donació del Banc de Sang i Teixits'
      : `Campanya de donació del Banc de Sang i Teixits${point.date ? ` · ${point.date}` : ''}`,
    mode: 'instance',
    type: [{ coding: [hospital
      ? { system: 'http://terminology.hl7.org/CodeSystem/v3-RoleCode', code: 'HOSP', display: 'Hospital' }
      : { system: 'http://terminology.hl7.org/CodeSystem/v3-RoleCode', code: 'MOBL', display: 'Mobile Unit' }] }],
    telecom: point.phone ? [{ system: 'phone', value: e164(point.phone) }] : null,
    address: {
      use: 'work', text: point.address, line: point.street ? [point.street] : null, city: point.municipality || null,
      district: point.comarca || null, state: 'Catalunya', postalCode: point.postalCode || null, country: 'ES',
    },
    physicalType: { coding: [hospital
      ? { system: 'http://terminology.hl7.org/CodeSystem/location-physical-type', code: 'bu', display: 'Building' }
      : { system: 'http://terminology.hl7.org/CodeSystem/location-physical-type', code: point.kind === 'mobile_unit' ? 've' : 'bu', display: point.kind === 'mobile_unit' ? 'Vehicle' : 'Building' }] },
    position: point.lat != null ? { latitude: point.lat, longitude: point.lng } : null,
    managingOrganization: { display: 'Banc de Sang i Teixits' },
    hoursOfOperation: hours,
  })
}

export function appointmentResource({ id, typeId, start, minutes, status = 'scheduled', created }, patient, location) {
  const begin = new Date(start)
  const end = new Date(begin.getTime() + (minutes || 30) * 60000)
  return clean({
    resourceType: 'Appointment',
    identifier: [{ system: SYSTEM.appointment, value: id || PENDING_ID }],
    status: APPT_STATUS[status] || 'booked',
    serviceType: [donationTypeConcept(typeId)],
    appointmentType: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0276', code: 'ROUTINE', display: 'Routine appointment - default if not valued' }] },
    description: DONATION_CODES[typeId]?.display,
    start: isoDate(begin),
    end: isoDate(end),
    minutesDuration: minutes || 30,
    created: created ? isoDate(created) : null,
    participant: [
      { actor: patient, required: 'required', status: status === 'cancelled' ? 'declined' : 'accepted' },
      location && { actor: location, required: 'required', status: 'accepted' },
    ].filter(Boolean),
  })
}

/* ───────────── Bundles ───────────── */
const conditional = (resource, system, value) => ({ method: 'PUT', url: `${resource}?identifier=${system}|${value}` })

function bundle(entries) {
  return {
    resourceType: 'Bundle',
    identifier: { system: SYSTEM.bundle, value: uuid() },
    type: 'transaction',
    timestamp: isoDate(new Date()),
    entry: entries.filter(Boolean).map(({ resource, request }) => ({ fullUrl: `urn:uuid:${uuid()}`, resource, request })),
  }
}
const refTo = (entry, display) => ({ reference: entry.fullUrl, ...(display ? { display } : {}) })

/**
 * Cita: Patient + Location + Appointment (+ grup sanguini).
 * `appt`: { id, typeId, start, minutes, status, created }
 */
export function appointmentBundle({ donor, appt, point, contact = {} }) {
  const out = bundle([
    { resource: patientResource(donor, contact), request: conditional('Patient', SYSTEM.donor, donor.id) },
    point && { resource: locationResource(point), request: conditional('Location', SYSTEM.point, point.code) },
  ])
  const [pEntry, lEntry] = out.entry
  const patientRef = refTo(pEntry, pEntry.resource.name?.[0]?.text)
  const obs = bloodGroupObservation(donor, { reference: pEntry.fullUrl })
  const ap = appointmentResource(appt, patientRef, lEntry ? refTo(lEntry, point.name) : null)
  out.entry.push({ fullUrl: `urn:uuid:${uuid()}`, resource: ap, request: conditional('Appointment', SYSTEM.appointment, appt.id || PENDING_ID) })
  if (obs) out.entry.push({ fullUrl: `urn:uuid:${uuid()}`, resource: obs, request: { method: 'POST', url: 'Observation', ifNoneExist: `subject:identifier=${SYSTEM.donor}|${donor.id}&code=${LOINC}|882-1` } })
  return out
}

/**
 * Donacions fetes: per a cada donació, Encounter + Procedure, amb Patient i Location (sense repetir-los).
 * `donations`: [{ id, donorId, type, date, volume, center, appointmentId }]
 * `donors`: { [donorId]: donor } (opcional: si falta, el pacient es referencia per identificador)
 * `pointOf(code)`: retorna el punt de donació
 */
export function donationsBundle(donations, { donors = {}, pointOf = () => null } = {}) {
  const out = bundle([])
  const patients = {}, locations = {}
  const add = (resource, request) => { const e = { fullUrl: `urn:uuid:${uuid()}`, resource, request }; out.entry.push(e); return e }

  const patientRef = (donorId) => {
    if (!patients[donorId]) {
      const d = donors[donorId]
      patients[donorId] = d
        ? refTo(add(patientResource(d), conditional('Patient', SYSTEM.donor, donorId)), d.fullName)
        : { reference: `Patient?identifier=${SYSTEM.donor}|${donorId}`, identifier: { system: SYSTEM.donor, value: donorId } }
    }
    return patients[donorId]
  }
  const locationRef = (code) => {
    if (!code) return null
    if (!locations[code]) {
      const p = pointOf(code)
      locations[code] = p
        ? refTo(add(locationResource(p), conditional('Location', SYSTEM.point, code)), p.name)
        : { reference: `Location?identifier=${SYSTEM.point}|${code}`, identifier: { system: SYSTEM.point, value: code } }
    }
    return locations[code]
  }

  for (const d of donations) {
    const subject = patientRef(d.donorId)
    const location = locationRef(d.center)
    const when = isoDate(d.date)
    const enc = add(clean({
      resourceType: 'Encounter',
      identifier: [{ system: SYSTEM.donation, value: d.id }],
      status: 'finished',
      class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
      serviceType: donationTypeConcept(d.type),
      subject,
      appointment: d.appointmentId ? [{ reference: `Appointment?identifier=${SYSTEM.appointment}|${d.appointmentId}`, identifier: { system: SYSTEM.appointment, value: d.appointmentId } }] : null,
      period: { start: when, end: when },
      location: location ? [{ location, status: 'completed' }] : null,
    }), conditional('Encounter', SYSTEM.donation, d.id))
    add(clean({
      resourceType: 'Procedure',
      identifier: [{ system: SYSTEM.donation, value: d.id }],
      status: 'completed',
      code: donationTypeConcept(d.type),
      subject,
      encounter: refTo(enc),
      performedDateTime: when,
      location,
      extension: d.volume ? [{ url: SYSTEM.volume, valueQuantity: { value: d.volume, unit: 'mL', system: UCUM, code: 'mL' } }] : null,
    }), conditional('Procedure', SYSTEM.donation, d.id))
  }
  return out
}

/** Donacions d'un donant (amb el seu Patient i el grup sanguini). */
export function donorHistoryBundle(donor, donations, pointOf) {
  const out = donationsBundle(donations.map((d) => ({ ...d, donorId: d.donorId || donor.id })), { donors: { [donor.id]: donor }, pointOf })
  if (!out.entry.some((e) => e.resource.resourceType === 'Patient')) {
    out.entry.unshift({ fullUrl: `urn:uuid:${uuid()}`, resource: patientResource(donor), request: conditional('Patient', SYSTEM.donor, donor.id) })
  }
  const p = out.entry.find((e) => e.resource.resourceType === 'Patient')
  const obs = bloodGroupObservation(donor, { reference: p.fullUrl })
  if (obs) out.entry.splice(1, 0, { fullUrl: `urn:uuid:${uuid()}`, resource: obs, request: { method: 'POST', url: 'Observation', ifNoneExist: `subject:identifier=${SYSTEM.donor}|${donor.id}&code=${LOINC}|882-1` } })
  return out
}

/**
 * Llista de cites (exportació del backoffice): Patient i Location sense repetir + un Appointment per cita.
 * `appts`: [{ id, donorId, donorName, phone, email, typeId, pointCode, start, status, createdAt }]
 */
export function appointmentsBundle(appts, { pointOf = () => null, minutesOf = () => 30 } = {}) {
  const out = bundle([])
  const seen = {}
  const add = (resource, request) => { const e = { fullUrl: `urn:uuid:${uuid()}`, resource, request }; out.entry.push(e); return e }
  const once = (key, make) => (seen[key] = seen[key] || make())
  for (const a of appts) {
    const patient = once(`P|${a.donorId}`, () => refTo(add(
      patientResource({ id: a.donorId, fullName: a.donorName, phone: a.phone, email: a.email }),
      conditional('Patient', SYSTEM.donor, a.donorId)), a.donorName))
    const p = pointOf(a.pointCode)
    const location = a.pointCode && once(`L|${a.pointCode}`, () => (p
      ? refTo(add(locationResource(p), conditional('Location', SYSTEM.point, a.pointCode)), p.name)
      : { reference: `Location?identifier=${SYSTEM.point}|${a.pointCode}`, identifier: { system: SYSTEM.point, value: a.pointCode } }))
    add(appointmentResource({ id: a.id, typeId: a.typeId, start: a.start, minutes: minutesOf(a.typeId), status: a.status, created: a.createdAt }, patient, location || null),
      conditional('Appointment', SYSTEM.appointment, a.id))
  }
  return out
}

/** Resum llegible d'un Bundle (per a la interfície). */
export function bundleSummary(b) {
  const n = {}
  for (const e of b.entry || []) n[e.resource.resourceType] = (n[e.resource.resourceType] || 0) + 1
  return Object.entries(n).map(([k, v]) => `${v} ${k}`).join(' · ')
}

/* ───────────── Descàrrega ───────────── */
export const toPrettyJson = (obj) => JSON.stringify(obj, null, 2)

export function downloadJson(obj, filename) {
  const isFhir = obj?.resourceType === 'Bundle'
  const blob = new Blob([toPrettyJson(obj)], { type: isFhir ? 'application/fhir+json' : 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function copyJson(obj) {
  try {
    await navigator.clipboard.writeText(toPrettyJson(obj))
    return true
  } catch {
    return false
  }
}
