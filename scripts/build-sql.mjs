// Genera la llista d'hospitals de la migració 004 a partir de src/data/points.json
// i torna a muntar supabase/migrations/TOT_EN_UN.sql (002 + 003 + 004).
//   npm run build:sql
import fs from 'node:fs'

const M = new URL('../supabase/migrations/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, M), 'utf8')
const { hospitals } = JSON.parse(fs.readFileSync(new URL('../src/data/points.json', import.meta.url), 'utf8'))

const lit = (v) => (v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
const muni = (m) => m.replace(/^(.*), (L')$/i, '$2$1').replace(/^(.*), (El|La|Els|Les)$/i, '$2 $1')
const comarca = (c) => (c || 'Catalunya').replace(/^(el|la|els|les|l') /i, '')
const rows = hospitals.map((h) => `  (${[
  lit(h.code), lit(h.name), "'hospital'", lit([h.street, [h.postal_code, muni(h.municipality)].filter(Boolean).join(' ')].filter(Boolean).join(', ')),
  lit(comarca(h.comarca)), lit(muni(h.municipality)), lit(comarca(h.comarca)), lit(h.lat), lit(h.lng), h.closed ? 'false' : 'true', lit(h.bst_id),
].join(', ')})`)

const block = `-- >>> hospitals (generat per scripts/build-sql.mjs a partir de bancsang.net)
insert into centers (code, name, kind, address, zone, municipality, comarca, lat, lng, active, bst_id) values
${rows.join(',\n')}
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, address = excluded.address, zone = excluded.zone,
  municipality = excluded.municipality, comarca = excluded.comarca, lat = excluded.lat, lng = excluded.lng,
  active = excluded.active, bst_id = excluded.bst_id;
-- <<< hospitals`

let m4 = read('004_punts_reals.sql')
m4 = m4.includes('-- >>> hospitals')
  ? m4.replace(/-- >>> hospitals[\s\S]*?-- <<< hospitals/, block)
  : m4.replace('-- __HOSPITALS__', block)
fs.writeFileSync(new URL('004_punts_reals.sql', M), m4)

const header = `-- ════════════════════════════════════════════════════════════════
--  BST App · TOT EN UN: migracions 002 + 003 + 004. Pega-ho sencer a Supabase → SQL Editor → Run.
--  No esborra dades i es pot tornar a executar. Després, l'app passa sola a l'inici de sessió real.
-- ════════════════════════════════════════════════════════════════
`
fs.writeFileSync(new URL('TOT_EN_UN.sql', M), [header, read('002_auth_qr.sql'), read('003_posada_en_marxa.sql'), m4].join('\n'))
console.log(`✔ ${hospitals.length} hospitals a 004_punts_reals.sql · TOT_EN_UN.sql refet`)
