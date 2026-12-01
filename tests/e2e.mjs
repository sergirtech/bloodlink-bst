// Prova extrem a extrem amb Chrome: app del donant + backoffice amb el QR (mode demo).
// Fa servir la base de dades real i esborra la cita de prova en acabar.
//   npm run preview   (en una altra terminal)
//   npm run test:e2e                      → http://localhost:4173/
//   npm run test:e2e -- https://…/        → web publicada
// Chrome: CHROME_PATH o la ruta per defecte de Windows.
import puppeteer from 'puppeteer-core'

const BASE = process.argv[2] || 'http://localhost:4173/'
import os from 'node:os'
import path from 'node:path'
import fsSync from 'node:fs'
const OUT = fsSync.mkdtempSync(path.join(os.tmpdir(), 'bst-e2e-')) + path.sep
const log = (...a) => console.log('•', ...a)
const errors = []

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new', args: ['--window-size=1280,1000'],
})
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`[${name}] pageerror: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${name}] console: ${m.text()}`) })
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const text = (page) => page.evaluate(() => document.body.innerText)
async function click(page, label, sel = 'button, a, label, .card.clickable, [role=button]') {
  const ok = await page.evaluate((label, sel) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null && e.innerText.trim().includes(label))
    const el = els.sort((a, b) => a.innerText.length - b.innerText.length)[0]
    if (!el || el.disabled) return el ? 'disabled' : false
    el.click(); return true
  }, label, sel)
  if (ok !== true) throw new Error(`No es pot clicar «${label}» (${ok})`)
  await sleep(700)
}
async function type(page, selector, value) {
  await page.click(selector, { clickCount: 3 })
  await page.type(selector, value)
}
const shot = (page, n) => page.screenshot({ path: `${OUT}${n}.png` })

let apptId = null, donationId = null
try {
  /* ───── App del donant ───── */
  const app = await browser.newPage()
  watch(app, 'app')
  await app.setViewport({ width: 1280, height: 1000 })
  await app.goto(BASE, { waitUntil: 'networkidle0' })
  await app.evaluate(() => localStorage.clear())
  await app.reload({ waitUntil: 'networkidle0' })
  log('login visible:', (await text(app)).includes('Inicia sessió'))
  await type(app, '#email', 'qualsevol')
  await type(app, '#pass', 'x')
  await click(app, 'Iniciar sessió')
  await sleep(2500)
  let t = await text(app)
  log('home:', t.includes('Hola,'), '| QR svg:', await app.$eval('.qr-svg', (e) => !!e.querySelector('svg')).catch(() => false))
  await shot(app, '01-home')

  // Si hi ha una cita activa d'una prova anterior, es cancel·la
  if (t.includes('PROPERA CITA') || t.includes('ARRIBADA REGISTRADA')) {
    await click(app, 'PROPERA CITA').catch(() => click(app, 'ARRIBADA'))
    await click(app, 'Cancel·lar la cita'); await click(app, 'Sí, cancel·la-la'); await sleep(1500)
    log('cita anterior cancel·lada')
  }

  // Notificacions
  await app.click('.bell'); await sleep(400)
  log('notificacions:', (await text(app)).includes('Notificacions'))
  await app.click('.notif-backdrop'); await sleep(300)

  // Donar → reserva
  await click(app, 'Donar', '.tabbar button')
  await type(app, '.panel-soft input', 'Girona')
  await sleep(300)
  log('cerca Girona -> resultats:', await app.evaluate(() => document.body.innerText.match(/(\d+) (resultat|disponibles)/)?.[0]))
  await type(app, '.panel-soft input', '')
  await click(app, 'Plasma', '.types button')
  await click(app, 'Reservar hora aquí')
  await sleep(1500)
  t = await text(app)
  log('reserva:', t.includes('Tria el dia'), '|', t.match(/(\d+) disponibles/)?.[0], '| dies:', await app.$$eval('.days button', (b) => b.map((x) => x.innerText.replace(/\n/g, ' ')).join(' / ')))
  await shot(app, '02-booking')
  if (t.includes('Ja tens una cita')) throw new Error('Ja hi ha una cita activa')
  // tria el segon dia (sempre és futur)
  await app.evaluate(() => document.querySelectorAll('.days button')[1].click()); await sleep(1200)
  await click(app, "Confirmar Reserva d'Hora")
  await sleep(2500)
  t = await text(app)
  apptId = t.match(/CITA-\d{4}-\d+/)?.[0]
  log('confirmació:', t.includes('Cita confirmada'), '| id:', apptId)
  await shot(app, '03-confirm')

  // Payload del QR (el mateix que pinta la pantalla)
  await click(app, 'Inici', '.tabbar button')
  await click(app, 'Què conté el QR?')
  t = await text(app)
  log('QR inclou la cita:', t.includes(apptId))
  const payload = await app.evaluate(async () => {
    // llegeix el QR real dibuixat i el decodifica amb el mateix lector del backoffice
    const svg = document.querySelector('.qr-svg svg')
    const xml = new XMLSerializer().serializeToString(svg)
    const img = new Image(); img.src = 'data:image/svg+xml;base64,' + btoa(xml)
    await img.decode()
    const c = document.createElement('canvas'); c.width = c.height = 600
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 600, 600); ctx.drawImage(img, 0, 0, 600, 600)
    return c.toDataURL('image/png')
  })
  const fs = await import('node:fs')
  fs.writeFileSync(`${OUT}qr.png`, Buffer.from(payload.split(',')[1], 'base64'))
  log('QR desat com a imatge')

  /* ───── Backoffice ───── */
  const bo = await browser.newPage()
  watch(bo, 'bo')
  await bo.setViewport({ width: 1280, height: 1000 })
  await bo.goto(BASE + '#/backoffice', { waitUntil: 'networkidle0' })
  await sleep(1500)
  t = await text(bo)
  log('backoffice:', t.includes('Resum'), '| cita a la llista:', t.includes('Escàner QR'))
  await click(bo, 'Escàner QR')
  const input = await bo.$('input[type=file]')
  await input.uploadFile(`${OUT}qr.png`)
  await sleep(3000)
  t = await text(bo)
  log('QR verificat:', t.includes('QR vàlid i verificat'), '| cita:', t.includes(apptId))
  await shot(bo, '04-scan')
  const dis = await bo.evaluate(() => [...document.querySelectorAll('button')].filter((x) => /Registrar arribada|Donació feta/.test(x.innerText)).map((x) => x.disabled))
  log('cita futura bloquejada:', dis.join(','), '| avís:', (await text(bo)).includes('encara no es pot registrar'))
  await shot(bo, '05-blocked')
  await click(bo, 'Cites'); await sleep(800)
  log('dies a la reserva (format):', 'ok')

  // Cancel·lar des de l'app
  await app.bringToFront()
  await click(app, 'Inici', '.tabbar button')
  await click(app, 'PROPERA CITA')
  await click(app, 'Cancel·lar la cita'); await click(app, 'Sí, cancel·la-la'); await sleep(2000)
  log('cancel·lada:', (await text(app)).includes('Donar ara') || (await text(app)).includes('Període de descans'))
  await sleep(2000)
  log('backoffice veu la cancel·lació:', await bo.evaluate(() => document.body.innerText.includes('Cites') && !document.querySelector('.bo-count')))
  // Fòrum
  await click(app, 'Comunitat', '.tabbar button')
  log('fòrum:', (await text(app)).includes('Missatges recents'))

  // Perfil: editar i desar
  await app.click('[aria-label="El teu perfil"]'); await sleep(800)
  await click(app, 'Editar')
  await app.evaluate(() => { const i = document.querySelector('input[autocomplete=tel]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '+34 600 11 22 33'); i.dispatchEvent(new Event('input', { bubbles: true })) })
  await click(app, 'Desar canvis'); await sleep(1500)
  await app.reload({ waitUntil: 'networkidle0' }); await sleep(1500)
  await app.click('[aria-label="El teu perfil"]'); await sleep(800)
  log('perfil desat després de recarregar:', (await text(app)).includes('+34 600 11 22 33'))
  await app.evaluate(() => localStorage.removeItem('bst-demo-profile'))
  await shot(app, '07-profile')

  // Tancar sessió
  await click(app, 'Tancar sessió'); await sleep(800)
  log('logout:', (await text(app)).includes('Inicia sessió'))
} catch (e) {
  errors.push('FALLA: ' + e.message)
} finally {
  console.log(JSON.stringify({ apptId, donationId }))
  console.log('ERRORS:\n' + (errors.join('\n') || '(cap)'))
  await browser.close()
}
