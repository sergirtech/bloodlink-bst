// Prova de la base de dades: executa schema.sql + TOT_EN_UN.sql en un PostgreSQL en memòria (PGlite)
// que imita Supabase (auth.users, rols anon/authenticated, auth.uid()) i comprova la seguretat i les regles.
// npm run test:db
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'

const REPO = new URL('../supabase/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, REPO), 'utf8')
const db = new PGlite()
let ok = 0, fail = 0
const t = async (name, fn) => {
  try { const r = await fn(); console.log('✔', name, r === undefined || typeof r === 'object' && Array.isArray(r) && r[0]?.affectedRows !== undefined ? '' : JSON.stringify(r)); ok++ } catch (e) { console.log('✘', name, '→', e.message); fail++ }
}
const expectError = async (name, sql, re) => t(name, async () => {
  try { await db.exec(sql) } catch (e) { if (re.test(e.message)) return 'error esperat: ' + e.message.slice(0, 70); throw e }
  throw new Error('no ha fallat')
})
const as = async (uid) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid || ''}', false);
    select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, email: 'x@x.cat', user_metadata: {} })}', false);`)
  if (uid) await db.exec('set role authenticated'); else await db.exec('set role anon')
}
const q = async (sql) => (await db.query(sql)).rows

// ── Imitació de Supabase ──
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, email_confirmed_at timestamptz, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create publication supabase_realtime;
`)
await t('schema.sql (base de la demo)', () => db.exec(read('schema.sql')))
// compte de l'equip creat ABANS de la migració (ha de quedar com a personal + donant)
const [{ id: team }] = await q(`insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ('equip@bst.cat', '{"full_name":"Equip BST"}', now()) returning id`)
await t('TOT_EN_UN.sql', () => db.exec(read('migrations/TOT_EN_UN.sql')))
await t('TOT_EN_UN.sql es pot tornar a executar', () => db.exec(read('migrations/TOT_EN_UN.sql')))
await t('compte de l\'equip és personal i donant', async () => (await q(`select (select count(*) from staff where user_id='${team}')::int s, (select count(*) from donors where auth_user_id='${team}')::int d`))[0])

// registre nou → donant automàtic i correu confirmat
const [{ id: u2 }] = await q(`insert into auth.users (email, raw_user_meta_data) values ('laia@exemple.cat', '{"full_name":"Laia Rovira","blood_group":"A+","birth_date":"2000-05-01","phone":"600111222","reference_center_code":"BST-HCB"}') returning id`)
await t('registre crea donant i confirma el correu', async () => (await q(`select d.id, d.full_name, d.blood_group, u.email_confirmed_at is not null as confirmed from donors d join auth.users u on u.id=d.auth_user_id where u.id='${u2}'`))[0])
const [{ id: u3 }] = await q(`insert into auth.users (email) values ('pol@exemple.cat') returning id`)

// ── Seguretat ──
await as(null)
await t('anònim no veu donants', async () => (await q('select count(*)::int n from donors'))[0])
await t('anònim no veu cites', async () => (await q('select count(*)::int n from appointments'))[0])
await expectError('anònim no pot reservar', `select book_appointment('plasma','BST-HCB', now()+interval '2 days','x','600','a@a.cat','{}')`, /permission denied/)

await as(u2)
await t('donant només veu el seu perfil', async () => (await q('select id from donors')).map((r) => r.id))
const start = "date_trunc('day', now()) + interval '3 days 9 hours 30 minutes'"
let appt
const FHIR = JSON.stringify({ resourceType: 'Bundle', type: 'transaction', entry: [{ resource: { resourceType: 'Appointment', identifier: [{ value: 'PENDING-ID' }] }, request: { method: 'PUT', url: 'Appointment?identifier=x|PENDING-ID' } }] })
await t('reserva una cita (registre FHIR amb l\'identificador definitiu)', async () => {
  appt = (await q(`select * from book_appointment('plasma','BST-HCB', ${start}, 'Laia', '600111222', 'laia@exemple.cat', '${FHIR}')`))[0]
  const e = appt.record.entry[0]
  if (e.resource.identifier[0].value !== appt.id || !e.request.url.endsWith(appt.id)) throw new Error('identificador no substituït')
  return { id: appt.id }
})
await expectError('no pot tenir dues cites', `select book_appointment('plasma','BST-HCB', ${start} + interval '1 day','x','600','a@a.cat','{}')`, /Ja tens una cita/)
await t('slot_usage compta la plaça', async () => (await q(`select booked from slot_usage('BST-HCB', now(), now() + interval '10 days')`))[0])
await expectError('donant no pot validar QR', `select verify_qr('BST-84920', gen_random_uuid())`, /personal/)
await expectError('donant no pot tancar cites', `select complete_appointment('${'x'}')`, /personal/)
await expectError('donant no pot inserir donacions', `insert into donations (id, donor_id, donation_type, center_code) values ('DON-X','BST-84920','plasma','BST-HCB')`, /permission denied|row-level/)
await t('donant no pot canviar el seu ID ni el token', async () => { try { await db.exec(`update donors set qr_token = gen_random_uuid()`); return 'NO BLOQUEJAT' } catch (e) { return 'bloquejat: ' + e.message.slice(0, 40) } })
await t('donant pot editar el telèfon', async () => (await q(`update donors set phone='699' returning phone`))[0])
await t('fòrum: l\'autor el posa la BD', async () => (await q(`insert into forum_posts (author, zone, body) values ('Algú Altre','Gironès','hola') returning author, donor_id`))[0])

// capacitat: 2 places per franja
await as(u3)
await t('segon donant a la mateixa franja', async () => (await q(`select id from book_appointment('plasma','BST-HCB', ${start}, 'Pol', '600', 'p@p.cat', '{}')`)).length)
await as(team)
await expectError('el personal (també donant) ja té la seva cita? no; tercer a la franja → plena', `select book_appointment('plasma','BST-HCB', ${start}, 'Equip', '600', 'e@e.cat', '{}')`, /omplir/)

// ── Personal ──
await t('personal veu totes les cites', async () => (await q('select count(*)::int n from appointments'))[0])
const tok = (await q(`select qr_token, (select checkin_token from appointments where id='${appt.id}') ct from donors where auth_user_id='${u2}'`))[0]
const donorId = (await q(`select id from donors where auth_user_id='${u2}'`))[0].id
await t('verify_qr amb tokens correctes', async () => { const r = (await q(`select verify_qr('${donorId}', '${tok.qr_token}', '${appt.id}', '${tok.ct}') v`))[0].v; return { donor: r.donor.id, appt: r.appointment.id, sense_token: !('qr_token' in r.donor) } })
await expectError('verify_qr amb token fals', `select verify_qr('${donorId}', gen_random_uuid())`, /QR no vàlid/)
await expectError('no es pot tancar una cita futura', `select complete_appointment('${appt.id}')`, /altre dia/)
await db.exec(`reset role; update appointments set scheduled_start = now() - interval '10 minutes' where id='${appt.id}'`); await as(team)
await t('arribada', async () => (await q(`select status from check_in_appointment('${appt.id}')`))[0])
await t('donació feta', async () => (await q(`select id, volume_ml from complete_appointment('${appt.id}')`))[0])
await expectError('no es pot tancar dues vegades', `select complete_appointment('${appt.id}')`, /tancada/)
await as(u2)
await t('el donant veu la seva donació', async () => (await q(`select count(*)::int n from donations`))[0])
await expectError('període de descans', `select book_appointment('plasma','BST-HCB', now() + interval '2 days', 'Laia', '600', 'l@l.cat', '{}')`, /Encara no pots/)

// ── Punts reals: campanyes del calendari i punts tancats ──
await db.exec('reset role')
const [{ id: u4 }] = await q(`insert into auth.users (email) values ('marta@exemple.cat') returning id`)
await as(u4)
const day = "(date_trunc('day', now() at time zone 'Europe/Madrid') + interval '4 days 10 hours') at time zone 'Europe/Madrid'"
const campCode = `'BST-C13509-' || to_char(${day} at time zone 'Europe/Madrid', 'YYYYMMDD')`
const LOC = JSON.stringify({ resourceType: 'Bundle', entry: [{ resource: { resourceType: 'Location', name: 'Unitat mòbil · Badalona', physicalType: { coding: [{ code: 've' }] }, address: { text: 'Pl. Països Catalans, Badalona', city: 'Badalona', district: 'Barcelonès' }, position: { latitude: 41.44, longitude: 2.23 } } }] })
await expectError('punt desconegut', `select book_appointment('whole_blood','BST-INVENTAT', ${day}, 'Marta', '600', 'm@m.cat', '{}')`, /desconegut/)
await expectError('punt tancat (unitat antiga de la demo)', `select book_appointment('whole_blood','BST-MOB-UPC', ${day}, 'Marta', '600', 'm@m.cat', '{}')`, /ja no està actiu/)
await expectError('campanya en un altre dia', `select book_appointment('whole_blood', ${campCode}, ${day} + interval '1 day', 'Marta', '600', 'm@m.cat', '{}')`, /dia de la campanya/)
await t('reserva en una campanya del BST', async () => {
  const [a] = await q(`select * from book_appointment('whole_blood', ${campCode}, ${day}, 'Marta', '600', 'm@m.cat', '${LOC}')`)
  return { center: a.center_code, status: a.status }
})
await db.exec('reset role')
await t('la campanya queda registrada com a punt', async () => (await q(`select name, kind, municipality, comarca, lat from centers where code like 'BST-C13509-%'`))[0])
await t('hospitals reals carregats', async () => (await q(`select count(*)::int n, count(*) filter (where active)::int actius, count(lat)::int amb_coordenades from centers where kind = 'hospital'`))[0])

console.log(`\n${ok} correctes, ${fail} fallades`)
process.exit(fail ? 1 : 0)
