// Prova de la interfície amb Chrome, sense backend: punts reals, mapa, geolocalització, reserva
// en un hospital i en una campanya, i registre FHIR R4 validat amb l'esquema oficial.
//   npm run test:ui          (Chrome: CHROME_PATH o la ruta per defecte de Windows)
import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import FhirValidator from '@asymmetrik/fhir-json-schema-validator'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { parseQr } from '../src/lib/qr.js'

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'bst-ui-')) + path.sep
const fhir = new FhirValidator()
const results = []
const errors = []
const check = (name, ok, extra = '') => { results.push([ok, name]); console.log(ok ? '✔' : '✘', name, extra) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({ root: new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), server: { port: 5179, strictPort: true }, logLevel: 'error' })
await server.listen()
const URL_ = 'http://localhost:5179/tests/ui/harness.html'
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--window-size=1280,1100'],
})

async function open(query = '') {
  const page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap/.test(m.text())) errors.push(`console: ${m.text()}`) })
  await browser.defaultBrowserContext().overridePermissions('http://localhost:5179', ['geolocation'])
  await page.setGeolocation({ latitude: 41.9831, longitude: 2.8249 }) // Girona
  await page.setViewport({ width: 1280, height: 1100 })
  await page.goto(URL_ + query, { waitUntil: 'networkidle2' })
  await sleep(1200)
  return page
}
const text = (p) => p.evaluate(() => document.body.innerText)
async function click(page, label, sel = 'button, a, .card.clickable') {
  const ok = await page.evaluate((label, sel) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null && e.innerText.trim().includes(label))
    const el = els.sort((a, b) => a.innerText.length - b.innerText.length)[0]
    if (!el || el.disabled) return el ? 'disabled' : false
    el.click(); return true
  }, label, sel)
  if (ok !== true) throw new Error(`No es pot clicar «${label}» (${ok})`)
  await sleep(700)
}
async function setQuery(page, value) {
  await page.evaluate((v) => {
    const i = document.querySelector('.panel-soft input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v)
    i.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await sleep(900)
}
const featured = (p) => p.$eval('.featured h2', (e) => e.innerText).catch(() => null)
const validBundle = (b) => { const e = fhir.validate(b); return e.length ? JSON.stringify(e.slice(0, 2)) : true }

try {
  /* ── 1. Cerca, mapa i geolocalització ── */
  let page = await open()
  check('mapa real amb punts', await page.$$eval('.lf-map .leaflet-marker-icon', (m) => m.length) > 3)
  await page.waitForSelector('.leaflet-tile-loaded', { timeout: 15000 }).catch(() => null)
  check('mapa: rajoles d\'OpenStreetMap carregades', await page.$$eval('.leaflet-tile-loaded', (t) => t.length) > 0)
  check('sense ubicació: punt proper a Les Corts', /Clínic|Barcelona|Hospitalet/.test(await featured(page)), await featured(page))
  await page.screenshot({ path: `${OUT}01-donar.png` })

  await page.click('[aria-label="Fer servir la meva ubicació"]')
  await sleep(1500)
  const toast = await page.evaluate(() => (window.__toasts || []).at(-1))
  check('geolocalització: punt més proper a Girona', /Girona|Salt|Trueta/.test(toast || ''), toast)
  const firstKm = await page.$eval('.point-row .chip', (e) => e.innerText).catch(() => '')
  check('distància real al primer resultat', /^\d+(\.\d)? ?(km|m)$/.test(firstKm), firstKm)
  await page.screenshot({ path: `${OUT}02-geolocalitzat.png` })

  await setQuery(page, 'Tortosa')
  const firstRow = await page.$eval('.point-row b', (e) => e.innerText).catch(() => '')
  check('cerca per municipi (Tortosa)', /Tortosa|Ebre|Roquetes|Amposta|Tortosa/.test(firstRow + (await featured(page))), firstRow)

  await click(page, 'Plaquetes', '.types button')
  const kinds = await page.$$eval('.point-row b', (b) => b.map((x) => x.innerText))
  check('plaquetes: només hospitals', kinds.length > 0 && kinds.every((k) => !/·/.test(k)), kinds.slice(0, 3).join(' | '))
  await click(page, 'Sang', '.types button')

  /* ── 2. Reserva en un hospital (Clínic) ── */
  await setQuery(page, 'Clínic')
  await click(page, 'Hospital Clínic', '.point-row')
  check('punt triat: Hospital Clínic', /Clínic/.test(await featured(page)))
  const t1 = await text(page)
  check('horari real del Clínic', /08:30 - 21:00|10:00 - 20:00|Tancat/.test(t1))
  await click(page, 'Reservar hora aquí')
  let t = await text(page)
  const days = await page.$$eval('.days button', (b) => b.map((x) => x.innerText.replace(/\n/g, ' ')))
  check('reserva: dies amb horari', days.length > 0, days.join(' / '))
  const slots = await page.$$eval('.slots button', (b) => b.map((x) => x.innerText.split('\n')[0]))
  check('franges dins l\'horari del Clínic', slots.length > 0 && slots.every((s) => s >= '08:30' && s <= '20:30'), `${slots[0]}…${slots.at(-1)} (${slots.length})`)
  await page.screenshot({ path: `${OUT}03-reserva-hospital.png`, fullPage: true })
  if (days.length > 1) { await page.evaluate(() => document.querySelectorAll('.days button')[1].click()); await sleep(600) }
  await click(page, "Confirmar Reserva d'Hora")
  await sleep(1200)
  t = await text(page)
  check('cita confirmada', t.includes('Cita confirmada'))
  check('registre en FHIR R4 a la pantalla', t.includes('FHIR R4'))
  const shown = await page.$eval('.json pre', (e) => JSON.parse(e.innerText))
  check('FHIR de la confirmació vàlid (esquema oficial HL7)', validBundle(shown) === true, validBundle(shown))
  const ap = shown.entry.find((e) => e.resource.resourceType === 'Appointment').resource
  const loc = shown.entry.find((e) => e.resource.resourceType === 'Location').resource
  check('Appointment amb identificador i estat', /^CITA-\d{4}-\d+$/.test(ap.identifier[0].value) && ap.status === 'booked', ap.identifier[0].value)
  check('Location amb coordenades reals', Math.abs(loc.position.latitude - 41.389) < 0.01, JSON.stringify(loc.position))
  const stored = await page.evaluate(() => window.__record)
  check('registre desat a la BD: vàlid i amb l\'identificador', validBundle(stored) === true && !JSON.stringify(stored).includes('PENDING-ID'))
  await page.screenshot({ path: `${OUT}04-confirmacio.png`, fullPage: true })
  await page.close()

  /* ── 3. Reserva en una campanya (unitat mòbil / municipi) ── */
  page = await open()
  await click(page, 'Propers 7 dies', '.chip')
  await setQuery(page, '')
  const campaign = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.point-row')].find((r) => r.querySelector('b').innerText.includes('·'))
    if (!row) return null
    row.click(); return row.querySelector('b').innerText
  })
  await sleep(800)
  check('hi ha campanyes properes', !!campaign, campaign)
  if (campaign) {
    const ft = await text(page)
    check('campanya: data i horari', /\d{2}:\d{2} - \d{2}:\d{2}/.test(ft))
    const can = await page.evaluate(() => ![...document.querySelectorAll('button')].find((b) => b.innerText.includes('Reservar hora aquí')).disabled)
    if (can) {
      await click(page, 'Reservar hora aquí')
      const cdays = await page.$$eval('.days button', (b) => b.length)
      check('campanya: un sol dia', cdays === 1, String(cdays))
      const s = await page.$$eval('.slots button:not([disabled])', (b) => b.length)
      if (s) {
        await click(page, "Confirmar Reserva d'Hora"); await sleep(1200)
        const rec = await page.evaluate(() => window.__record)
        const l = rec.entry.find((e) => e.resource.resourceType === 'Location').resource
        check('FHIR de la campanya vàlid', validBundle(rec) === true, validBundle(rec))
        check('Location de campanya: MOBL/vehicle o edifici', ['MOBL'].includes(l.type[0].coding[0].code), `${l.type[0].coding[0].code} · ${l.physicalType.coding[0].code}`)
      } else check('campanya d\'avui ja sense franges', true)
    }
    await page.screenshot({ path: `${OUT}05-campanya.png`, fullPage: true })
  }
  await page.close()

  /* ── 4. Historial en FHIR ── */
  page = await open('?s=history')
  const hist = await page.$eval('.json pre', (e) => JSON.parse(e.innerText))
  check('historial FHIR vàlid', validBundle(hist) === true, hist.entry.map((e) => e.resource.resourceType).join(','))
  await page.close()

  /* ── 5. La resta de pantalles es pinten sense errors ── */
  for (const s of ['home', 'community', 'profile', 'impact']) {
    const before = errors.length
    page = await open(`?s=${s}`)
    const len = (await text(page)).length
    check(`pantalla «${s}» sense errors`, errors.length === before && len > 100)
    if (s === 'community') check('fòrum: zona antiga normalitzada a comarca', (await text(page)).includes('Barcelonès'))
    if (s === 'home') {
      // El QR que veu el donant: un enllaç al backoffice amb el JSON (llegit de la captura, com una càmera)
      await page.waitForSelector('.qr-svg svg')
      const png = PNG.sync.read(Buffer.from(await (await page.$('.qr-real')).screenshot()))
      const read = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data || ''
      check('QR d\'Inici: enllaç que obre el backoffice', /#\/backoffice\/scan\?d=/.test(read), read.slice(0, 70) + '…')
      check('QR d\'Inici: porta el JSON del donant', (() => { try { return parseQr(read).donor_id === 'BST-10001' } catch { return false } })())
    }
    await page.close()
  }
} catch (e) {
  errors.push('FALLA: ' + e.message)
} finally {
  await browser.close()
  await server.close()
}
const failed = results.filter(([ok]) => !ok).length
console.log(`\n${results.length - failed} correctes, ${failed} fallades · captures a ${OUT}`)
console.log('ERRORS:\n' + (errors.join('\n') || '(cap)'))
process.exit(failed || errors.length ? 1 : 0)
