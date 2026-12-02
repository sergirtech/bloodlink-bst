// Catàleg de l'app: tipus de donació i punts de donació REALS del Banc de Sang i Teixits.
// Els punts surten de src/data/points.json, que genera scripts/sync-points.mjs a partir de
// bancsang.net (hospitals i calendari de campanyes) i OpenStreetMap (coordenades).
// Les dades dels donants, cites, donacions i fòrum són a Supabase.
import RAW from './data/points.json' with { type: 'json' }
import { fmtIntervals, intervalsOn, isOpenAt, isoDay } from './lib/schedule.js'

export const DONATION_TYPES = [
  { id: 'whole_blood', label: 'Sang', icon: 'drop', minutes: 30, volume: 450 },
  { id: 'plasma', label: 'Plasma', icon: 'activity', minutes: 45, volume: 600 },
  { id: 'platelets', label: 'Plaquetes', icon: 'platelets', minutes: 75, volume: 250 },
  { id: 'tissue_marrow', label: 'Teixits / Medul·la', icon: 'tissue', minutes: 20, volume: null },
]
export const VOLUME_ML = { whole_blood: 450, plasma: 600, platelets: 250, tissue_marrow: null }

// Comarques de Catalunya (zones del fòrum i del backoffice)
export const ZONES = [
  'Alt Camp', 'Alt Empordà', 'Alt Penedès', 'Alt Urgell', 'Alta Ribagorça', 'Anoia', 'Aran', 'Bages', 'Baix Camp',
  'Baix Ebre', 'Baix Empordà', 'Baix Llobregat', 'Baix Penedès', 'Barcelonès', 'Berguedà', 'Cerdanya',
  'Conca de Barberà', 'Garraf', 'Garrigues', 'Garrotxa', 'Gironès', 'Lluçanès', 'Maresme', 'Moianès', 'Montsià',
  'Noguera', 'Osona', 'Pallars Jussà', 'Pallars Sobirà', "Pla d'Urgell", "Pla de l'Estany", 'Priorat',
  "Ribera d'Ebre", 'Ripollès', 'Segarra', 'Segrià', 'Selva', 'Solsonès', 'Tarragonès', 'Terra Alta', 'Urgell',
  'Vallès Occidental', 'Vallès Oriental',
]
const LEGACY_ZONES = { 'barcelona - barcelones': 'Barcelonès', 'barcelona - baix llobregat': 'Baix Llobregat', 'valles occ.': 'Vallès Occidental', "val d'aran": 'Aran' }
const plain = (t) => (t || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
/** Zona antiga o variant → comarca oficial. */
export function normalizeZone(z) {
  if (!z) return null
  const p = plain(z)
  return LEGACY_ZONES[p] || ZONES.find((x) => plain(x) === p) || ZONES.find((x) => p.includes(plain(x))) || z
}

// «Hospitalet de Llobregat, L'» → «L'Hospitalet de Llobregat»
export const muniName = (m) => (m || '')
  .replace(/^(.*), (L')$/i, '$2$1')
  .replace(/^(.*), (El|La|Els|Les)$/i, '$2 $1')

const fullAddress = (street, postal, muni) => [street, [postal, muniName(muni)].filter(Boolean).join(' ')].filter(Boolean).join(', ')

export const HOSPITALS = RAW.hospitals.map((h) => ({
  code: h.code, kind: 'hospital', icon: 'hospital',
  name: h.name, municipality: muniName(h.municipality), comarca: normalizeZone(h.comarca), zone: normalizeZone(h.comarca),
  street: h.street, postalCode: h.postal_code, address: fullAddress(h.street, h.postal_code, h.municipality),
  phone: h.phone, lat: h.lat, lng: h.lng, approx: h.geo_precision === 'municipality',
  schedule: h.schedule, hoursText: h.hours_text, notes: h.notes, openDays: h.open_days, closed: h.closed,
  types: ['whole_blood', ...(h.plasma_code ? ['plasma'] : []), 'platelets', 'tissue_marrow'],
  url: h.url, bstId: h.bst_id,
}))

export const CAMPAIGNS = RAW.campaigns.map((c) => {
  const mobile = /unitat\s+m[òo]bil/i.test(c.place)
  return {
    code: c.code, kind: mobile ? 'mobile_unit' : 'campaign', icon: mobile ? 'bus' : 'building',
    name: mobile ? `Unitat mòbil · ${muniName(c.municipality)}` : `${c.place} · ${muniName(c.municipality)}`,
    place: c.place, municipality: muniName(c.municipality), comarca: normalizeZone(c.comarca), zone: normalizeZone(c.comarca),
    street: c.street, postalCode: c.postal_code, address: fullAddress(c.street, c.postal_code, c.municipality),
    lat: c.lat, lng: c.lng, approx: c.geo_precision === 'municipality',
    date: c.date, slots: c.slots, types: ['whole_blood', ...(c.plasma_code ? ['plasma'] : [])],
    url: c.url, bstId: c.bst_id,
  }
})

// Punts antics de la demo (només per mostrar registres anteriors)
const LEGACY = [
  { code: 'BST-MOB-UPC', kind: 'mobile_unit', icon: 'bus', name: 'Autobús Campus Nord UPC', municipality: 'Barcelona', comarca: 'Barcelonès', zone: 'Barcelonès', address: 'C/ Jordi Girona 1–3, 08034 Barcelona', lat: 41.3894, lng: 2.113, closed: true, types: [] },
  { code: 'BST-MOB-UAB', kind: 'mobile_unit', icon: 'bus', name: 'Unitat mòbil UAB', municipality: 'Cerdanyola del Vallès', comarca: 'Vallès Occidental', zone: 'Vallès Occidental', address: 'Plaça Cívica, 08193 Bellaterra', lat: 41.502, lng: 2.105, closed: true, types: [] },
]

/** Tots els punts coneguts (per mostrar registres): hospitals, campanyes i punts antics. */
export const CENTERS = [...HOSPITALS, ...CAMPAIGNS, ...LEGACY]
const BY_CODE = new Map(CENTERS.map((c) => [c.code, c]))
export const pointByCode = (code) => BY_CODE.get(code) || null

/** Punts on es pot reservar: hospitals oberts i campanyes d'avui endavant. */
export function bookablePoints(now = new Date()) {
  const today = isoDay(now)
  return [...HOSPITALS.filter((h) => !h.closed), ...CAMPAIGNS.filter((c) => c.date >= today)]
}
export const POINTS = bookablePoints()

export const POINTS_UPDATED = RAW.generated_at
export const POINTS_SOURCE = RAW.source

export const KIND_LABEL = { hospital: 'Hospital', mobile_unit: 'Unitat mòbil', campaign: 'Campanya' }

/** Obert ara? */
export const isOpenNow = (point, now = new Date()) => isOpenAt(point, now)

/** Horari d'un punt per a un dia («08:30 - 21:00», «09:00 - 14:00 · 16:00 - 20:00» o «Tancat»). */
export const hoursOn = (point, date = new Date()) => fmtIntervals(intervalsOn(point, date))

/** Propers dies amb horari a partir de `from` (màxim `count`, mirant fins a `horizon` dies). */
export function openDays(point, from = new Date(), count = 5, horizon = 60) {
  if (point.kind !== 'hospital') {
    const d = new Date(`${point.date}T00:00:00`)
    return d >= new Date(new Date(from).setHours(0, 0, 0, 0)) ? [d] : []
  }
  const out = []
  const d = new Date(from); d.setHours(0, 0, 0, 0)
  for (let i = 0; i < horizon && out.length < count; i++, d.setDate(d.getDate() + 1)) {
    if (intervalsOn(point, d).length) out.push(new Date(d))
  }
  return out
}

/** Coordenades aproximades d'un municipi, comarca o codi postal (a partir dels punts coneguts). */
export function placeCenter(text) {
  const q = plain(text)
  if (!q) return null
  const words = q.split(/[\s,/]+/).filter((w) => w.length > 2 || /^\d{5}$/.test(w))
  const match = (p) => {
    const hay = plain(`${p.municipality} ${p.comarca || ''} ${p.postalCode || ''}`)
    return words.some((w) => (/^\d{5}$/.test(w) ? (p.postalCode || '').slice(0, 4) === w.slice(0, 4) : hay.includes(w)))
  }
  const found = CENTERS.filter((p) => p.lat != null && match(p))
  if (!found.length) return null
  return { lat: found.reduce((a, p) => a + p.lat, 0) / found.length, lng: found.reduce((a, p) => a + p.lng, 0) / found.length }
}

export const RATING_FIELDS = [
  { key: 'time', label: 'Temps', hint: 'Espera i durada' },
  { key: 'satisfaction', label: 'Satisfacció', hint: 'Tracte i experiència' },
  { key: 'again', label: 'Tornaria a donar', hint: 'Probabilitat de repetir' },
]

/** Distància en km entre dos punts (fórmula de Haversine). */
export function distanceKm(a, b) {
  if (a?.lat == null || b?.lat == null) return Infinity
  const R = 6371, rad = (x) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
export const fmtKm = (km) => (!Number.isFinite(km) ? '' : km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`)

/** Enllaç per arribar-hi (Google Maps a mòbil i ordinador). */
export const directionsUrl = (p) => (p.lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}`)
