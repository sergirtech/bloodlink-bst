// Proves unitàries (sense navegador ni base de dades): npm run test:unit
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import QR from 'qrcode'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import Ajv from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

import { levelInfo, nextEligibleDate, bloodLabel, initials, age, ageError, phoneOk, emailOk, postalOk, WAIT_DAYS } from '../src/lib/donor.js'
import { qrPayload, parseQr } from '../src/lib/qr.js'
import { appointmentRecord, donationHistoryRecord } from '../src/lib/bstRecord.js'
import { isOpenNow, distanceKm, fmtKm, POINTS } from '../src/data.js'
import { nextDays, fmtDate } from '../src/lib/dates.js'

const daysAgo = (n) => new Date(Date.now() - n * 86400e3).toISOString()
const DONOR = {
  id: 'BST-10001', fullName: 'Laia Rovira Puig', bloodGroup: '0-', birthDate: '2000-05-01', email: 'laia@exemple.cat',
  phone: '600 11 22 33', municipality: 'Barcelona', district: 'Les Corts', postalCode: '08028', referenceCenterCode: 'BST-HCB',
  qrToken: '3f6c1e2a-9b7d-4c1e-8f2a-5d6e7f8a9b0c',
}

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

/* ───── Punts de donació i dates ───── */
test('horari obert/tancat', () => {
  const at = (d, h, m) => { const x = new Date(2026, 11, d, h, m); return x }
  assert.ok(isOpenNow('09:00 - 20:30h', at(1, 10, 0))) // dimarts
  assert.ok(!isOpenNow('09:00 - 20:30h', at(1, 20, 30)))
  assert.ok(!isOpenNow('09:00 - 20:30h', at(6, 12, 0))) // diumenge
})

test('distàncies', () => {
  const [upc, clinic] = POINTS
  const km = distanceKm(upc, clinic)
  assert.ok(km > 2.5 && km < 4, `UPC–Clínic ${km}`)
  assert.equal(fmtKm(0.3), '300 m')
  assert.equal(fmtKm(1.84), '1.8 km')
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
  assert.throws(() => parseQr('hola'), /JSON vàlid/)
  assert.throws(() => parseQr('{"type":"altre"}'), /no és un codi de donant/)
  assert.equal(parseQr(JSON.stringify(qrPayload(DONOR, null))).donor_id, DONOR.id)
})

test('el QR generat es llegeix amb el lector del backoffice (amb el logo al mig)', async () => {
  const payload = JSON.stringify(qrPayload(DONOR, { id: 'CITA-2026-483920', status: 'scheduled', checkinToken: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' }))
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

/* ───── Registres JSON per al BST ───── */
const schema = JSON.parse(fs.readFileSync(new URL('../docs/bst-donation-record.schema.json', import.meta.url), 'utf8'))
const ajv = new Ajv({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(schema)
const valid = (rec) => validate(rec) || assert.fail(ajv.errorsText(validate.errors))

test('registre de cita compleix l\'esquema', () => {
  const rec = appointmentRecord({
    donor: DONOR, typeId: 'plasma', pointCode: 'BST-HCB', start: new Date(Date.now() + 86400e3),
    contact: { name: DONOR.fullName, phone: DONOR.phone, email: DONOR.email },
  })
  rec.appointment.appointment_id = 'CITA-2026-123456' // el posa la base de dades
  valid(rec)
  assert.equal(rec.donor.contact.phone_e164, '+34600112233')
  assert.deepEqual(rec.donor.blood_group, { abo: 'O', rh: 'negative' })
})

test('historial (d\'un donant i export del BST) compleix l\'esquema', () => {
  const donations = [
    { id: 'DON-2026-1201001', donorId: DONOR.id, type: 'whole_blood', date: new Date().toISOString(), volume: 450, center: 'BST-HCB', appointmentId: null },
    { id: 'DON-2026-1201002', donorId: 'BST-10002', type: 'tissue_marrow', date: new Date().toISOString(), volume: null, center: 'BST-TRU', appointmentId: 'CITA-2026-1' },
  ]
  const mine = donationHistoryRecord(donations.slice(0, 1), DONOR)
  valid(mine)
  assert.equal(mine.summary.total_volume_ml, 450)
  valid(donationHistoryRecord(donations, null))
  valid(donationHistoryRecord([], { ...DONOR, bloodGroup: null, birthDate: null }))
})
