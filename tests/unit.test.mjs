// Proves unitàries (sense navegador ni base de dades): npm run test:unit
import test from 'node:test'
import assert from 'node:assert/strict'
import QR from 'qrcode'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import FhirValidator from '@asymmetrik/fhir-json-schema-validator'

import { levelInfo, nextEligibleDate, bloodLabel, initials, age, ageError, phoneOk, emailOk, postalOk, WAIT_DAYS } from '../src/lib/donor.js'
import { qrPayload, qrText, parseQr } from '../src/lib/qr.js'
import { appointmentBundle, appointmentsBundle, donationsBundle, donorHistoryBundle, PENDING_ID, SYSTEM } from '../src/lib/fhir.js'
import { parseSchedule, intervalsOn, isOpenAt } from '../src/lib/schedule.js'
import {
  HOSPITALS, CAMPAIGNS, CENTERS, pointByCode, bookablePoints, openDays, hoursOn, distanceKm, fmtKm, placeCenter, normalizeZone, ZONES,
} from '../src/data.js'
import { nextDays, fmtDate } from '../src/lib/dates.js'

const daysAgo = (n) => new Date(Date.now() - n * 86400e3).toISOString()
const DONOR = Object.freeze({
  id: 'BST-10001', fullName: 'Laia Rovira Puig', bloodGroup: '0-', birthDate: '2000-05-01', email: 'laia@exemple.cat',
  phone: '600 11 22 33', municipality: 'Barcelona', district: 'Les Corts', postalCode: '08028', referenceCenterCode: 'BST-HCB',
  qrToken: '3f6c1e2a-9b7d-4c1e-8f2a-5d6e7f8a9b0c',
})

/* ───── Regles del donant ───── */
test('punts i nivells', () => {
  assert.equal(levelInfo([]).level.n, 1)
  const four = [{ type: 'whole_blood' }, { type: 'whole_blood' }, { type: 'plasma' }, { type: 'platelets' }]
  const r = levelInfo(four)
  assert.equal(r.points, 11)
  assert.equal(r.level.name, 'Donant compromès')
  assert.equal(r.next.n, 3)
})

test('període de descans segons la darrera donació', () => {
  assert.equal(nextEligibleDate([]), null)
  assert.equal(nextEligibleDate([{ type: 'whole_blood', date: daysAgo(61) }]), null)
  const next = nextEligibleDate([{ type: 'whole_blood', date: daysAgo(10) }, { type: 'plasma', date: daysAgo(100) }])
  assert.ok(next > new Date())
  assert.equal(Math.round((next - Date.now()) / 86400e3), WAIT_DAYS.whole_blood - 10)
  assert.equal(nextEligibleDate([{ type: 'tissue_marrow', date: daysAgo(0) }]), null)
})

test('grup sanguini, inicials i edat', () => {
  assert.deepEqual(bloodLabel('0-'), { short: '0−', long: 'Negatiu', universal: true })
  assert.equal(bloodLabel('AB+').long, 'Positiu')
  assert.equal(bloodLabel(null).long, 'Pendent')
  assert.equal(initials('Marc Vila Soler'), 'MV')
  assert.equal(initials(''), '?')
  assert.ok(age('2000-01-01') >= 26)
  assert.match(ageError('2015-01-01'), /major d'edat/)
  assert.equal(ageError('1990-01-01'), null)
})

test('validacions de formulari', () => {
  assert.ok(phoneOk('+34 600 11 22 33'))
  assert.ok(!phoneOk('123'))
  assert.ok(emailOk('a@b.cat'))
  assert.ok(!emailOk('a@b'))
  assert.ok(postalOk('08028'))
  assert.ok(postalOk(''))
  assert.ok(!postalOk('828'))
})

/* ───── Horaris reals del BST ───── */
test('interpreta els horaris publicats pel BST', () => {
  const cl = parseSchedule('Dilluns a divendres de 8.30 a 21 h. Dissabtes de 10 a 20 h. Diumenge i festius, tancat.')
  assert.deepEqual(cl[1], [['08:30', '21:00']])
  assert.deepEqual(cl[6], [['10:00', '20:00']])
  assert.equal(cl[0], undefined)
  const sp = parseSchedule('De dilluns a divendres de 9 a 20 h. Dissabtes de 9 a 14 i de 16 a 20 h. Diumenge i festius, tancat.')
  assert.deepEqual(sp[6], [['09:00', '14:00'], ['16:00', '20:00']])
  const tr = parseSchedule('Nou horari: obert dilluns de 16h a 20h i dimarts, dimecres, dijous i divendres de 9 a 14h i de 16 a 20h.')
  assert.deepEqual(tr[1], [['16:00', '20:00']])
  assert.deepEqual(tr[3], [['09:00', '14:00'], ['16:00', '20:00']])
  const j23 = parseSchedule('De dimarts a dissabte de 9 a 14 hores. Les tardes de dilluns, dimecres i divendres de 16 a 20 hores.')
  assert.deepEqual(j23[1], [['16:00', '20:00']])
  assert.deepEqual(j23[3], [['09:00', '14:00'], ['16:00', '20:00']])
  assert.deepEqual(j23[6], [['09:00', '14:00']])
  assert.deepEqual(parseSchedule('Dijous laborables de 9 a 14 i de 15 a 19h.'), { 4: [['09:00', '14:00'], ['15:00', '19:00']] })
})

test("obert/tancat segons l'horari i el calendari del BST", () => {
  const h = { kind: 'hospital', schedule: { 2: [['09:00', '20:30']] }, openDays: ['2026-12-01', '2026-12-15'] }
  assert.ok(isOpenAt(h, new Date(2026, 11, 1, 10, 0))) // dimarts obert
  assert.ok(!isOpenAt(h, new Date(2026, 11, 1, 20, 30)))
  assert.deepEqual(intervalsOn(h, new Date(2026, 11, 8)), []) // dimarts que el BST no obre (festiu)
  assert.deepEqual(intervalsOn(h, new Date(2027, 0, 5)), [['09:00', '20:30']]) // més enllà del calendari publicat
  const c = { kind: 'campaign', date: '2026-12-05', slots: [{ from: '10:00', to: '14:00' }] }
  assert.ok(isOpenAt(c, new Date(2026, 11, 5, 12, 0)))
  assert.ok(!isOpenAt(c, new Date(2026, 11, 6, 12, 0)))
  assert.equal(openDays(c, new Date(2026, 11, 1)).length, 1)
  assert.equal(openDays(c, new Date(2026, 11, 7)).length, 0)
})

/* ───── Punts de donació reals ───── */
test('hospitals del BST amb coordenades i horari', () => {
  assert.ok(HOSPITALS.length >= 12, `${HOSPITALS.length} hospitals`)
  for (const h of HOSPITALS) {
    assert.ok(h.lat > 40.5 && h.lat < 42.9 && h.lng > 0.1 && h.lng < 3.4, `${h.name} fora de Catalunya`)
    if (!h.closed) assert.ok(Object.keys(h.schedule).length > 0, `${h.name} sense horari`)
  }
  const clinic = pointByCode('BST-HCB')
  assert.match(clinic.name, /Clínic/)
  assert.match(hoursOn(clinic, new Date(2026, 11, 2)), /\d{2}:\d{2} - \d{2}:\d{2}|Tancat/)
  assert.ok(!bookablePoints().some((p) => p.closed), 'no es pot reservar en un punt tancat')
})

test('campanyes del calendari del BST', () => {
  assert.ok(CAMPAIGNS.length > 50, `${CAMPAIGNS.length} campanyes`)
  const located = CAMPAIGNS.filter((c) => c.lat != null)
  assert.ok(located.length / CAMPAIGNS.length > 0.95, 'gairebé totes geolocalitzades')
  for (const c of CAMPAIGNS) {
    assert.match(c.code, /^BST-C\d+-\d{8}/)
    assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(c.types.includes('whole_blood'))
  }
  assert.equal(new Set(CENTERS.map((c) => c.code)).size, CENTERS.length, 'codis únics')
})

test('distàncies, zones i cerca per municipi', () => {
  const km = distanceKm(pointByCode('BST-HCB'), pointByCode('BST-HSP'))
  assert.ok(km > 1.5 && km < 5, `Clínic–Sant Pau ${km}`)
  assert.equal(fmtKm(0.3), '300 m')
  assert.equal(fmtKm(1.84), '1.8 km')
  const girona = placeCenter('Girona')
  assert.ok(girona && distanceKm(girona, pointByCode('BST-TRU')) < 15, 'Girona → Trueta')
  assert.equal(normalizeZone('Barcelona - Barcelonès'), 'Barcelonès')
  assert.equal(normalizeZone('Vallès Occ.'), 'Vallès Occidental')
  assert.equal(ZONES.length, 43)
})

test('dies laborables i format de data', () => {
  const days = nextDays(6)
  assert.equal(days.length, 6)
  assert.ok(days.every((d) => d.getDay() !== 0))
  assert.equal(fmtDate(new Date(2026, 3, 1)), "1 d'abril de 2026")
  assert.equal(fmtDate(new Date(2026, 11, 25)), '25 de desembre de 2026')
})

/* ───── QR ───── */
test('contingut del QR: amb i sense cita', () => {
  const p = qrPayload(DONOR, null)
  assert.equal(p.type, 'bst.checkin')
  assert.equal(p.appointment_id, null)
  const a = { id: 'CITA-2026-123456', status: 'scheduled', checkinToken: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' }
  assert.equal(qrPayload(DONOR, a).appointment_id, a.id)
  assert.equal(qrPayload(DONOR, { ...a, status: 'cancelled' }).appointment_id, null)
})

test('lectura del QR: valida el format', () => {
  assert.throws(() => parseQr('hola'), /no és un codi de donant/)
  assert.throws(() => parseQr('{"type":"altre"}'), /no és un codi de donant/)
  assert.throws(() => parseQr('{no json'), /JSON vàlid/)
  assert.throws(() => parseQr('https://exemple.cat/#/backoffice/scan?d=%%%'), /no és un codi de donant/)
  assert.equal(parseQr(JSON.stringify(qrPayload(DONOR, null))).donor_id, DONOR.id) // QR antics (JSON pla)
})

test('el QR és un enllaç al backoffice que porta el JSON', () => {
  const payload = qrPayload(DONOR, { id: 'CITA-2026-483920', status: 'scheduled', checkinToken: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' })
  const url = qrText(payload, 'https://sergirtech.github.io/bloodlink-bst/')
  assert.match(url, /^https:\/\/sergirtech\.github\.io\/bloodlink-bst\/#\/backoffice\/scan\?d=[A-Za-z0-9_-]+$/)
  assert.ok(!url.split('#')[0].includes('d='), 'el codi va després del #: no arriba al servidor')
  assert.deepEqual(parseQr(url), payload)
  assert.deepEqual(parseQr(` ${url}\n`), payload)
})

test('el QR generat es llegeix amb el lector del backoffice (amb el logo al mig)', async () => {
  const payload = qrText(qrPayload(DONOR, { id: 'CITA-2026-483920', status: 'scheduled', checkinToken: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' }), 'https://sergirtech.github.io/bloodlink-bst/')
  const png = PNG.sync.read(await QR.toBuffer(payload, { errorCorrectionLevel: 'Q', margin: 1, scale: 4 }))
  const { width: w, height: h, data } = png
  const half = Math.round((w * 0.17) / 2) + 4
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.abs(x - w / 2) < half && Math.abs(y - h / 2) < half) {
      const i = (y * w + x) * 4
      data[i] = 183; data[i + 1] = 0; data[i + 2] = 17 // logo vermell
    }
  }
  assert.equal(jsQR(new Uint8ClampedArray(data), w, h)?.data, payload)
})

/* ───── Registres FHIR R4 per al BST ───── */
const fhir = new FhirValidator()
const valid = (resource) => {
  const errors = fhir.validate(resource)
  assert.deepEqual(errors, [], JSON.stringify(errors?.slice(0, 3), null, 1))
}
// Totes les referències internes (urn:uuid) apunten a una entrada del Bundle
const refsResolve = (b) => {
  const urls = new Set(b.entry.map((e) => e.fullUrl))
  const refs = JSON.stringify(b).match(/"reference":"(urn:uuid:[^"]+)"/g) || []
  for (const r of refs) assert.ok(urls.has(r.slice(13, -1)), `referència trencada ${r}`)
}
const types = (b) => b.entry.map((e) => e.resource.resourceType)

test('el validador FHIR detecta errors', () => {
  assert.ok(fhir.validate({ resourceType: 'Patient', inventat: 1 }).length > 0)
  assert.ok(fhir.validate({ resourceType: 'Appointment', status: 'reservada', participant: [] }).length > 0)
})

test('cita en FHIR R4 (Bundle transaction vàlid)', () => {
  const point = pointByCode('BST-HCB')
  const b = appointmentBundle({ donor: DONOR, point, contact: { name: DONOR.fullName, phone: DONOR.phone, email: DONOR.email },
    appt: { typeId: 'plasma', start: new Date(Date.now() + 86400e3), minutes: 45, status: 'scheduled' } })
  valid(b)
  refsResolve(b)
  assert.equal(b.type, 'transaction')
  assert.deepEqual(types(b), ['Patient', 'Location', 'Appointment', 'Observation'])
  const [pat, loc, ap, obs] = b.entry.map((e) => e.resource)
  assert.equal(pat.identifier[0].value, 'BST-10001')
  assert.equal(pat.telecom[0].value, '+34600112233')
  assert.equal(loc.position.latitude, point.lat)
  assert.equal(ap.status, 'booked')
  assert.equal(ap.identifier[0].value, PENDING_ID) // el posa la base de dades
  assert.equal(ap.serviceType[0].coding[0].code, '20720000') // SNOMED CT: plasmafèresi
  assert.equal(obs.code.coding[0].code, '882-1') // LOINC: grup ABO i Rh
  assert.equal(obs.valueCodeableConcept.coding[0].code, '278148006') // SNOMED CT: O Rh(D) negatiu
  assert.equal(b.entry[2].request.url, `Appointment?identifier=${SYSTEM.appointment}|${PENDING_ID}`)
})

test('cita en una campanya (unitat mòbil) i estats', () => {
  const camp = CAMPAIGNS.find((c) => c.kind === 'mobile_unit') || CAMPAIGNS[0]
  for (const [status, fhirStatus] of [['checked_in', 'arrived'], ['completed', 'fulfilled'], ['cancelled', 'cancelled'], ['no_show', 'noshow']]) {
    const b = appointmentBundle({ donor: { ...DONOR, bloodGroup: null }, point: camp,
      appt: { id: 'CITA-2026-123456', typeId: 'whole_blood', start: `${camp.date}T09:00:00Z`, minutes: 30, status, created: new Date() } })
    valid(b)
    assert.equal(b.entry.find((e) => e.resource.resourceType === 'Appointment').resource.status, fhirStatus)
  }
})

test('historial i exportació de donacions en FHIR R4', () => {
  const donations = [
    { id: 'DON-2026-1201001', donorId: DONOR.id, type: 'whole_blood', date: new Date().toISOString(), volume: 450, center: 'BST-HCB', appointmentId: 'CITA-2026-123456' },
    { id: 'DON-2026-1201002', donorId: DONOR.id, type: 'tissue_marrow', date: new Date().toISOString(), volume: null, center: 'BST-TRU', appointmentId: null },
    { id: 'DON-2023-020903', donorId: 'BST-84920', type: 'platelets', date: '2023-02-09T08:30:00Z', volume: 250, center: 'BST-MOB-UPC', appointmentId: null },
  ]
  const mine = donorHistoryBundle(DONOR, donations.slice(0, 2), pointByCode)
  valid(mine)
  refsResolve(mine)
  assert.equal(types(mine).filter((t) => t === 'Patient').length, 1)
  const proc = mine.entry.find((e) => e.resource.resourceType === 'Procedure').resource
  assert.equal(proc.code.coding[0].code, '25179006') // SNOMED CT: extracció de sang total
  assert.deepEqual(proc.extension[0].valueQuantity, { value: 450, unit: 'mL', system: 'http://unitsofmeasure.org', code: 'mL' })
  const all = donationsBundle(donations, { pointOf: pointByCode })
  valid(all)
  refsResolve(all)
  assert.equal(types(all).filter((t) => t === 'Procedure').length, 3)
  assert.equal(types(all).filter((t) => t === 'Encounter').length, 3)
  valid(donorHistoryBundle(DONOR, [], pointByCode))
})

test('exportació de cites del backoffice en FHIR R4', () => {
  const appts = [
    { id: 'CITA-2026-1', donorId: 'BST-1', donorName: 'Laia Rovira', phone: '600111222', email: 'l@x.cat', typeId: 'plasma', pointCode: 'BST-HCB', start: new Date().toISOString(), status: 'scheduled' },
    { id: 'CITA-2026-2', donorId: 'BST-1', donorName: 'Laia Rovira', phone: '600111222', email: 'l@x.cat', typeId: 'whole_blood', pointCode: CAMPAIGNS[0].code, start: new Date().toISOString(), status: 'completed' },
    { id: 'CITA-2026-3', donorId: 'BST-2', donorName: 'Pol', phone: '', email: '', typeId: 'platelets', pointCode: 'CODI-DESCONEGUT', start: new Date().toISOString(), status: 'no_show' },
  ]
  const b = appointmentsBundle(appts, { pointOf: pointByCode })
  valid(b)
  refsResolve(b)
  assert.equal(types(b).filter((t) => t === 'Patient').length, 2)
  assert.equal(types(b).filter((t) => t === 'Appointment').length, 3)
})
