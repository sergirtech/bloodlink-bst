// Sincronitza els punts de donació reals del Banc de Sang i Teixits (bancsang.net):
//  - els hospitals amb espai de donació (horari, adreça, telèfon, dies oberts)
//  - el calendari de campanyes (unitats mòbils i punts als municipis), amb franges i places
// i els geolocalitza amb OpenStreetMap (Nominatim), amb una memòria cau a scripts/geocache.json.
//
//   npm run sync:points            → escriu src/data/points.json
//
// S'executa cada dia a GitHub Actions abans de publicar. Si el web del BST no respon o
// canvia de format, el procés falla i es manté el points.json anterior.
import fs from 'node:fs'
import { parseSchedule } from '../src/lib/schedule.js'

const BASE = 'https://www.bancsang.net'
const UA = 'Mozilla/5.0 (compatible; bst-points-sync/1.0)'
const OUT = new URL('../src/data/points.json', import.meta.url)
const CACHE = new URL('./geocache.json', import.meta.url)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Codis estables dels hospitals (id del web del BST → codi de l'app)
const HOSPITAL_CODES = {
  1: 'BST-HVH', 2: 'BST-HSP', 3: 'BST-HCB', 4: 'BST-HGTP', 5: 'BST-HUB', 7: 'BST-ALT', 8: 'BST-HMT',
  9: 'BST-TRU', 10: 'BST-HAV', 11: 'BST-HJ23', 12: 'BST-HVC', 13: 'BST-HSJR', 30: 'BST-LHSE',
}

/* ───────────── HTML → text ───────────── */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', middot: '·', ordm: 'º', ordf: 'ª', ndash: '–', mdash: '—', euro: '€' }
export const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
const strip = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/[ \t ]+/g, ' ').trim()
export function toLines(html) {
  return decode(html
    .replace(/<(script|style|svg|nav|header|footer)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|tr|section|article|ul)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map((l) => l.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean)
}

let last = 0
async function get(path) {
  const wait = 500 - (Date.now() - last)
  if (wait > 0) await sleep(wait)
  last = Date.now()
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(path.startsWith('http') ? path : BASE + path, { headers: { 'User-Agent': UA, 'Accept-Language': 'ca' }, signal: AbortSignal.timeout(30000) })
      if (res.ok) return await res.text()
      if (res.status === 404) return null
    } catch { /* torna-ho a provar */ }
    await sleep(1500 * (i + 1))
  }
  throw new Error(`No s'ha pogut llegir ${path}`)
}

const dmyToIso = (d) => { const [dd, mm, yy] = d.split('-'); return `${yy}-${mm}-${dd}` }
const hhmm = (t) => t.padStart(5, '0')

/* ───────────── Hospitals ───────────── */
async function hospitals() {
  const html = await get('/ca/donacions/sang/on/')
  const out = []
  for (const blk of html.split('data-name="').slice(1)) {
    const province = blk.slice(0, blk.indexOf('"'))
    const m = blk.match(/<span class="is-size-9">([\s\S]*?)<\/span>\s*<span class="is-block is-size-8 mt-2">([\s\S]*?)<\/span>/)
    const id = blk.match(/\/donacions\/sang\/hospital\/c\/(\d+)\//)?.[1]
    if (!m || !id) continue
    const plasma = blk.match(/plasma\/inscripcio\/\/?\?hospital=([^"&]+)/)?.[1] || null
    out.push({ id: +id, province, municipality: strip(m[1]), name: strip(m[2]), plasma })
  }
  const unique = [...new Map(out.map((h) => [h.id, h])).values()]
  if (unique.length < 8) throw new Error(`Només s'han trobat ${unique.length} hospitals: el web ha canviat?`)

  const result = []
  for (const h of unique) {
    const info = toLines(await get(`/ca/hospitals/${h.id}/x`) || '')
    const closed = info.some((l) => /tancat permanentment/i.test(l))
    const iH = info.findIndex((l) => l === 'Horari')
    const iU = info.findIndex((l, i) => i > iH && /^Ubicaci[óo]$/.test(l))
    const hourLines = iH >= 0 ? info.slice(iH + 1, iU > iH ? iU : iH + 8) : []
    const regular = hourLines.filter((l) => !isException(l))
    const notes = hourLines.filter(isException).map((l) => l.replace(/^[-–•*]\s*/, ''))
    const addrLine = iU >= 0 ? info[iU + 1] : ''
    const phone = iU >= 0 ? info.slice(iU + 1, iU + 4).find((l) => /^\+?[\d ]{9,}$/.test(l)) || null : null
    const pc = addrLine.match(/\b(\d{5})\b/)
    const street = pc ? addrLine.slice(0, pc.index).trim().replace(/,$/, '') : addrLine.replace(new RegExp(`\\s*${h.municipality.replace(/[.*+?^${}()|[\]\\']/g, '.')}$`), '')

    const cal = await get(`/ca/donacions/sang/hospital/c/${h.id}/`) || ''
    const openDays = [...new Set([...cal.matchAll(/class="cal--obert\s*"\s*data-time="(\d{2}-\d{2}-\d{4})"/g)].map((x) => dmyToIso(x[1])))].sort()

    const schedule = parseSchedule(regular.join(' '))
    if (!closed && !Object.keys(schedule).length) console.warn(`⚠ Horari no reconegut (${h.name}): ${regular.join(' ')}`)
    result.push({
      code: HOSPITAL_CODES[h.id] || `BST-H${h.id}`, bst_id: h.id, plasma_code: h.plasma,
      name: h.name, province: h.province, municipality: h.municipality,
      street, postal_code: pc?.[1] || null, phone,
      closed, hours_text: regular.join(' '), schedule, notes, open_days: closed ? [] : openDays,
      url: `${BASE}/ca/hospitals/${h.id}/x`,
    })
    process.stdout.write('.')
  }
  console.log(` ${result.length} hospitals`)
  return result
}
// Línies d'avisos puntuals (dates concretes), no de l'horari habitual
const MONTHS = /(gener|febrer|març|abril|maig|juny|juliol|agost|setembre|octubre|novembre|desembre)/i
const isException = (l) => /^[-–•*]/.test(l) || MONTHS.test(l) || /\d{1,2}\/\d{1,2}/.test(l) || /romandrà|estarà|párking|pàrquing|parking/i.test(l)

/* ───────────── Campanyes ───────────── */
async function campaigns() {
  const html = await get('/ca/donacions/sang/calendari-de-recollida/')
  const parts = html.split(/<time datetime="(\d{4}-\d{2}-\d{2})">/)
  const list = []
  for (let k = 1; k < parts.length; k += 2) {
    const date = parts[k]
    for (const blk of parts[k + 1].split('<h3').slice(1)) {
      const h = blk.indexOf('</h3>')
      const municipality = strip(blk.slice(blk.indexOf('>') + 1, h))
      const p1 = blk.indexOf('<p>', h), p2 = blk.indexOf('</p>', p1)
      const lines = blk.slice(p1 + 3, p2).split(/<br\s*\/?>/i).map(strip).filter(Boolean)
      const tail = blk.slice(p2, p2 + 1500)
      const link = tail.match(/href="(\/ca\/donacions\/sang\/recollida\/poblacio\/(\d+)\/[^"]+)"/)
      if (!link) continue
      const plasma = tail.match(/plasma\/inscripcio\/\?hospital=([^"&]+)/)?.[1] || null
      list.push({ date, municipality, place: lines[0] || municipality, street: lines.slice(1).join(', ') || null, bst_id: +link[2], path: link[1], plasma_code: plasma })
    }
  }
  if (!list.length) throw new Error("No s'ha trobat cap campanya: el web ha canviat?")

  for (const [i, c] of list.entries()) {
    const lines = toLines(await get(c.path) || '')
    const slots = []
    for (const m of lines.join(' ').matchAll(/Ocupació:\s*(\d+)\s*\/\s*(\d+)\s+De\s+(\d{1,2}:\d{2})\s+a\s+(\d{1,2}:\d{2})/gi)) {
      slots.push({ from: hhmm(m[3]), to: hhmm(m[4]), capacity: +m[2], booked: +m[1] })
    }
    if (!slots.length) {
      const m = lines.join(' ').match(/(\d{1,2}:\d{2})\s+a\s+(\d{1,2}:\d{2})/)
      if (m) slots.push({ from: hhmm(m[1]), to: hhmm(m[2]), capacity: null, booked: null })
    }
    c.slots = slots
    c.url = BASE + c.path
    delete c.path
    if (i % 20 === 0) process.stdout.write(`${i}…`)
  }
  console.log(` ${list.length} campanyes`)
  return list.map((c) => ({ code: `BST-C${c.bst_id}-${c.date.replace(/-/g, '')}`, ...c }))
}

/* ───────────── Geolocalització (OpenStreetMap Nominatim) ───────────── */
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {}
const ABBR = [[/\bC\/\s*/g, 'Carrer '], [/\bC\.\s*/g, 'Carrer '], [/\bAv(da)?\.\s*/gi, 'Avinguda '], [/\bPl\.\s*/g, 'Plaça '], [/\bPg\.\s*/g, 'Passeig '],
  [/\bRbla\.\s*/g, 'Rambla '], [/\bCtra\.\s*/g, 'Carretera '], [/\bTrav\.\s*/g, 'Travessera '], [/\bPtge\.\s*/g, 'Passatge '], [/\bUrb\.\s*/g, 'Urbanització ']]
const cleanStreet = (s) => {
  if (!s) return null
  let x = s.replace(/\(.*?\)/g, ' ').replace(/\bs\/n\b/gi, ' ').replace(/,?\s*(Esc\.?\s*\d|planta|zona|pis|local|baixos|km\.?)\b.*$/i, '')
  for (const [re, to] of ABBR) x = x.replace(re, to)
  x = x.replace(/\b(\d+)\s*[-–]\s*\d+\b/g, '$1') // «77 - 79» → «77»
  return x.replace(/\s+amb\s+.*$/i, '').replace(/[.\s]+(Mòduls|Parc|Parada)\b.*$/i, '').replace(/\s*,\s*$/, '').replace(/\s+/g, ' ').trim() || null
}
const CAT = '0.15,42.90,3.35,40.50' // Catalunya (viewbox)
let lastGeo = 0
async function nominatim(params) {
  const key = JSON.stringify(params)
  if (key in cache) return cache[key]
  const wait = 1100 - (Date.now() - lastGeo)
  if (wait > 0) await sleep(wait)
  lastGeo = Date.now()
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    format: 'jsonv2', addressdetails: '1', limit: '1', countrycodes: 'es', viewbox: CAT, bounded: '1', 'accept-language': 'ca', ...params,
  })
  let hit = null
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
    if (res.ok) {
      const [r] = await res.json()
      if (r) hit = { lat: +(+r.lat).toFixed(6), lng: +(+r.lon).toFixed(6), postcode: r.address?.postcode || null, county: r.address?.county || null }
    } else if (res.status === 429 || res.status >= 500) return null // no ho desa: es tornarà a provar
  } catch { return null }
  cache[key] = hit
  return hit
}
async function geocode(p) {
  const city = p.municipality.replace(/^(.*), (L'|El|La|Els|Les)$/i, '$2 $1').replace(/^(L') (.*)$/, '$1$2')
  const street = cleanStreet(p.street)
  const noNumber = street && street.replace(/,?\s*\d+[a-z]?\s*$/i, '').trim()
  const hospital = !p.place && p.name
  const tries = [
    hospital && [{ q: `${p.name}, ${city}` }, 'address'],
    hospital && / Universitari /.test(p.name) && [{ q: `${p.name.replace(/ Universitari /, ' ')}, ${city}` }, 'address'],
    street && [{ street, city }, 'address'],
    p.place && [{ q: `${p.place}, ${city}` }, 'place'],
    noNumber && noNumber !== street && [{ street: noNumber, city }, 'street'],
    [{ city }, 'municipality'],
    [{ q: `${city}, Catalunya` }, 'municipality'],
    // El BST també fa campanyes a Andorra
    street && [{ street, city, countrycodes: 'ad', bounded: '0' }, 'address'],
    [{ city, countrycodes: 'ad', bounded: '0' }, 'municipality'],
  ].filter(Boolean)
  for (const [params, precision] of tries) {
    const r = await nominatim(params)
    if (r) return { ...r, precision }
  }
  console.warn(`⚠ Sense coordenades: ${p.municipality} · ${p.street || p.place}`)
  return null
}

/* ───────────── Execució ───────────── */
// --geo: només torna a geolocalitzar les dades ja descarregades (sense tornar a llegir el web del BST)
const GEO_ONLY = process.argv.includes("--geo")
const prev = GEO_ONLY ? JSON.parse(fs.readFileSync(OUT, "utf8")) : null
const H = GEO_ONLY ? prev.hospitals : await hospitals()
const C = GEO_ONLY ? prev.campaigns : await campaigns()
const ids = new Set()
for (const c of C) { if (ids.has(c.code)) c.code += '-' + C.indexOf(c); ids.add(c.code) }

let n = 0
for (const p of [...H, ...C]) {
  const g = await geocode(p)
  p.lat = g?.lat ?? null
  p.lng = g?.lng ?? null
  p.geo_precision = g?.precision ?? null
  p.comarca = g?.county ?? null
  p.postal_code = p.postal_code || (g?.precision === 'address' ? g.postcode : null)
  if (++n % 25 === 0) { process.stdout.write(`geo ${n}… `); fs.writeFileSync(CACHE, JSON.stringify(cache, null, 0)) }
}
fs.writeFileSync(CACHE, JSON.stringify(cache, null, 0))

// Comarca dels municipis que no en tenen (per exemple, coordenades d'un altre punt del mateix municipi)
const comarcaOf = Object.fromEntries([...H, ...C].filter((p) => p.comarca).map((p) => [p.municipality, p.comarca]))
for (const p of [...H, ...C]) p.comarca = p.comarca || comarcaOf[p.municipality] || null

const data = {
  source: `${BASE}/ca/donacions/sang/on/`,
  generated_at: GEO_ONLY ? prev.generated_at : new Date().toISOString(),
  geocoding: 'OpenStreetMap Nominatim (© OpenStreetMap contributors, ODbL)',
  hospitals: H,
  campaigns: C,
}
fs.mkdirSync(new URL('../src/data/', import.meta.url), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n')
const geo = [...H, ...C].reduce((a, p) => ({ ...a, [p.geo_precision]: (a[p.geo_precision] || 0) + 1 }), {})
console.log(`\n✔ ${H.length} hospitals i ${C.length} campanyes → src/data/points.json`, geo)
