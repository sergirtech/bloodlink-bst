// Horaris dels punts de donació.
// parseSchedule converteix el text del web del BST («Dilluns a divendres de 8.30 a 21 h. Dissabtes de 10 a 20 h.»)
// en un horari setmanal: { 1: [['08:30', '21:00']], 6: [['10:00', '20:00']] }  (0 = diumenge … 6 = dissabte)

const DAYS = [
  ['diumenge', 0], ['dilluns', 1], ['dimarts', 2], ['dimecres', 3], ['dijous', 4], ['divendres', 5], ['dissabte', 6],
]
const DAY_RE = /\b(diumenges?|dilluns|dimarts|dimecres|dijous|divendres|dissabtes?)\b/
const dayNum = (w) => DAYS.find(([n]) => w.startsWith(n))[1]
const time = (h, m) => `${String(+h).padStart(2, '0')}:${m ? m.padStart(2, '0') : '00'}`

export function parseSchedule(text) {
  const src = (text || '').toLowerCase()
  // Fitxes: dies i franges en ordre d'aparició
  const tokens = []
  const re = new RegExp(`${DAY_RE.source}|\\bde\\s+(\\d{1,2})(?:[.:h](\\d{2}))?\\s*h?\\s+a\\s+(\\d{1,2})(?:[.:h](\\d{2}))?`, 'g')
  let m
  while ((m = re.exec(src))) {
    if (m[1]) tokens.push({ day: dayNum(m[1]), at: m.index, end: m.index + m[0].length })
    else tokens.push({ range: [time(m[2], m[3]), time(m[4], m[5])], at: m.index })
  }
  const out = {}
  let group = [], open = false
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.day != null) {
      if (open) { group = []; open = false }
      const prev = tokens[i - 1]
      // «dilluns a divendres»: interval de dies
      if (prev?.day != null && /^\s+a\s+$/.test(src.slice(prev.end, t.at)) && group.length) {
        const from = group[group.length - 1]
        for (let d = from + 1; d <= (t.day === 0 ? 7 : t.day); d++) group.push(d % 7)
      } else group.push(t.day)
      // «Diumenge i festius, tancat»
      if (/^\s*(i festius)?\s*,?\s*tancat/.test(src.slice(t.end, t.end + 25))) { group = []; open = false }
    } else if (group.length) {
      for (const d of group) (out[d] = out[d] || []).push(t.range)
      open = true
    }
  }
  for (const d of Object.keys(out)) {
    out[d] = out[d].filter((r, i, a) => r[0] < r[1] && a.findIndex((x) => x[0] === r[0] && x[1] === r[1]) === i)
      .sort((a, b) => a[0].localeCompare(b[0]))
    if (!out[d].length) delete out[d]
  }
  return out
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const isoDay = iso
const minutes = (t) => +t.slice(0, 2) * 60 + +t.slice(3)
export const toMin = minutes

/** Franges d'obertura d'un punt un dia concret ([] si és tancat). */
export function intervalsOn(point, date) {
  if (!point || point.closed) return []
  const day = iso(date)
  if (point.kind === 'hospital') {
    if (point.openDays?.length && !point.openDays.includes(day)) {
      // Fora del calendari publicat pel BST només es compta l'horari habitual si és més enllà de l'última data publicada
      if (day <= point.openDays[point.openDays.length - 1]) return []
    }
    return point.schedule?.[date.getDay()] || []
  }
  return point.date === day ? point.slots.map((s) => [s.from, s.to]) : []
}

/** Obert ara mateix? */
export function isOpenAt(point, now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes()
  return intervalsOn(point, now).some(([a, b]) => m >= minutes(a) && m < minutes(b))
}

export const fmtIntervals = (list) => (list.length ? list.map(([a, b]) => `${a} - ${b}`).join(' · ') : 'Tancat')
