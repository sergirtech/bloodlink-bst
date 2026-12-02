-- ════════════════════════════════════════════════════════════════
--  BST App · Migració 004: punts de donació reals i registres FHIR
--  (després de TOT_EN_UN.sql; es pot tornar a executar)
-- ════════════════════════════════════════════════════════════════

-- 1. Punts de donació: coordenades, municipi, comarca i estat
alter table centers add column if not exists municipality text;
alter table centers add column if not exists comarca text;
alter table centers add column if not exists lat double precision;
alter table centers add column if not exists lng double precision;
alter table centers add column if not exists active boolean not null default true;
alter table centers add column if not exists bst_id int;
alter table centers drop constraint if exists centers_kind_check;
alter table centers add constraint centers_kind_check check (kind in ('hospital', 'mobile_unit', 'fixed_point', 'campaign'));

-- Hospitals amb espai de donació (bancsang.net). Coordenades: OpenStreetMap.
-- >>> hospitals (generat per scripts/build-sql.mjs a partir de bancsang.net)
insert into centers (code, name, kind, address, zone, municipality, comarca, lat, lng, active, bst_id) values
  ('BST-HGTP', 'Germans Trias i Pujol', 'hospital', 'Carretera del Canyet, s/n, 08916 Badalona', 'Barcelonès', 'Badalona', 'Barcelonès', 41.484719, 2.238989, true, 4),
  ('BST-HCB', 'Hospital Clínic', 'hospital', 'Villarroel, 170 Esc1 1r pis, 08036 Barcelona', 'Barcelonès', 'Barcelona', 'Barcelonès', 41.389446, 2.152276, true, 3),
  ('BST-HSP', 'Hospital de la Santa Creu i Sant Pau', 'hospital', 'Sant Quintí, 77 - 79, 08025 Barcelona', 'Barcelonès', 'Barcelona', 'Barcelonès', 41.413976, 2.175547, true, 2),
  ('BST-HVH', 'Hospital Universitari Vall d''Hebron', 'hospital', 'Passeig Vall d''Hebron 119 - 129, 08035 Barcelona', 'Barcelonès', 'Barcelona', 'Barcelonès', 41.428025, 2.140694, true, 1),
  ('BST-TRU', 'Hospital Universitari de Girona Doctor Josep Trueta', 'hospital', 'Av. de França, s/n, 17007 Girona', 'Gironès', 'Girona', 'Gironès', 42.007014, 2.816489, true, 9),
  ('BST-LHSE', 'BST L’Hospitalet - Santa Eulàlia', 'hospital', 'C/ Jacint Verdaguer, 12, 08902 L''Hospitalet de Llobregat', 'Barcelonès', 'L''Hospitalet de Llobregat', 'Barcelonès', 41.366512, 2.127695, true, 30),
  ('BST-HUB', 'Hospital Universitari de Bellvitge', 'hospital', 'Feixa Llarga, s/n. Mòduls a la sortida de la parada de metro Hospital de Bellvitge, 08907 L''Hospitalet de Llobregat', 'Barcelonès', 'L''Hospitalet de Llobregat', 'Barcelonès', 41.345361, 2.104786, false, 5),
  ('BST-HAV', 'Hospital Universitari Arnau de Vilanova', 'hospital', 'Av. Alcalde Rovira Roure, 80, 25198 Lleida', 'Segrià', 'Lleida', 'Segrià', 41.626897, 0.612894, true, 10),
  ('BST-ALT', 'Fundació Althaia - Hospital Sant Joan de Déu', 'hospital', 'Dr. Joan Soler, 1 - 3, 08243 Manresa', 'Bages', 'Manresa', 'Bages', 41.720476, 1.839188, true, 7),
  ('BST-HSJR', 'Hospital Universitari Sant Joan de Reus', 'hospital', 'Av. Josep Laporte, 1, planta baixa, zona D (groga), 43205 Reus', 'Baix Camp', 'Reus', 'Baix Camp', 41.144965, 1.123169, true, 13),
  ('BST-HJ23', 'Hospital Universitari Joan XXIII', 'hospital', 'Dr. Mallafré i Guasch, 4, planta baixa, 43007 Tarragona', 'Tarragonès', 'Tarragona', 'Tarragonès', 41.124548, 1.238522, true, 11),
  ('BST-HMT', 'Hospital Universitari Mútua Terrassa', 'hospital', 'Plaça del Doctor Robert, 5, 08221 Terrassa', 'Vallès Occidental', 'Terrassa', 'Vallès Occidental', 41.563831, 2.017148, true, 8),
  ('BST-HVC', 'Hospital Universitari de Tortosa Verge de la Cinta', 'hospital', 'Carrer de les Esplanetes, s/n, 43500 Tortosa', 'Baix Ebre', 'Tortosa', 'Baix Ebre', 40.811145, 0.524653, true, 12)
on conflict (code) do update set
  name = excluded.name, kind = excluded.kind, address = excluded.address, zone = excluded.zone,
  municipality = excluded.municipality, comarca = excluded.comarca, lat = excluded.lat, lng = excluded.lng,
  active = excluded.active, bst_id = excluded.bst_id;
-- <<< hospitals

-- Punts antics de la demo: es conserven per als registres, però ja no es poden reservar
update centers set active = false where code in ('BST-MOB-UPC', 'BST-MOB-UAB');

-- 2. Reserva: hospitals actius i campanyes del calendari del BST
--    Les campanyes tenen el codi BST-C<id del BST>-<AAAAMMDD>: la cita ha de ser aquell dia.
--    El registre (p_record) és un Bundle FHIR R4; la base de dades hi posa l'identificador de la cita.
create or replace function public.book_appointment(
  p_type text, p_center text, p_start timestamptz,
  p_name text, p_phone text, p_email text, p_record jsonb
) returns appointments
language plpgsql security definer set search_path = public as $$
declare
  d donors; a appointments; c centers; v_id text; v_last donations; v_loc jsonb;
  capacity constant int := 2;     -- donants per franja i punt
begin
  select * into d from donors where auth_user_id = auth.uid();
  if d.id is null then raise exception 'Has d''iniciar sessió com a donant'; end if;
  if p_start <= now() then raise exception 'Aquesta hora ja ha passat. Tria''n una altra.'; end if;
  if p_start > now() + interval '60 days' then raise exception 'Només es pot reservar amb 60 dies d''antelació'; end if;

  select * into c from centers where code = p_center;
  if c.code is null then
    if p_center !~ '^BST-C[0-9]+-[0-9]{8}$' then raise exception 'Punt de donació desconegut'; end if;
    if to_char(p_start at time zone 'Europe/Madrid', 'YYYYMMDD') <> right(p_center, 8) then
      raise exception 'La cita ha de ser el dia de la campanya';
    end if;
    -- Dades del punt a partir del recurs Location del registre FHIR
    select e->'resource' into v_loc from jsonb_array_elements(coalesce(p_record->'entry', '[]'::jsonb)) e
      where e->'resource'->>'resourceType' = 'Location' limit 1;
    insert into centers (code, name, kind, address, zone, municipality, comarca, lat, lng, bst_id)
    values (p_center,
            left(coalesce(v_loc->>'name', 'Campanya del BST'), 200),
            case when v_loc->'physicalType'->'coding'->0->>'code' = 've' then 'mobile_unit' else 'campaign' end,
            left(v_loc->'address'->>'text', 300),
            coalesce(v_loc->'address'->>'district', 'Catalunya'),
            left(v_loc->'address'->>'city', 120),
            left(v_loc->'address'->>'district', 120),
            case when (v_loc->'position'->>'latitude') ~ '^-?[0-9.]+$' then (v_loc->'position'->>'latitude')::double precision end,
            case when (v_loc->'position'->>'longitude') ~ '^-?[0-9.]+$' then (v_loc->'position'->>'longitude')::double precision end,
            substring(p_center from '^BST-C([0-9]+)-')::int)
    on conflict (code) do nothing;
  elsif not c.active then
    raise exception 'Aquest punt de donació ja no està actiu. Tria''n un altre.';
  end if;

  if exists (select 1 from appointments where donor_id = d.id and status in ('scheduled', 'checked_in') and scheduled_start > now() - interval '3 hours') then
    raise exception 'Ja tens una cita programada. Cancel·la-la abans de reservar-ne una altra.';
  end if;

  select * into v_last from donations where donor_id = d.id order by performed_at desc limit 1;
  if v_last.id is not null and p_start < v_last.performed_at + make_interval(days => wait_days(v_last.donation_type)) then
    raise exception 'Encara no pots tornar a donar. Podràs a partir del %',
      to_char((v_last.performed_at + make_interval(days => wait_days(v_last.donation_type))) at time zone 'Europe/Madrid', 'DD/MM/YYYY');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_center || p_start::text));
  if (select count(*) from appointments where center_code = p_center and scheduled_start = p_start
      and status in ('scheduled', 'checked_in')) >= capacity then
    raise exception 'Aquesta franja s''acaba d''omplir. Tria''n una altra.';
  end if;

  loop
    v_id := 'CITA-' || to_char(p_start at time zone 'Europe/Madrid', 'YYYY') || '-' || (floor(random() * 900000) + 100000)::int;
    exit when not exists (select 1 from appointments where id = v_id);
  end loop;

  insert into appointments (id, donor_id, donor_name, phone, email, donation_type, center_code, scheduled_start, status, record)
  values (v_id, d.id, coalesce(nullif(trim(p_name), ''), d.full_name), p_phone, p_email, p_type, p_center, p_start, 'scheduled',
          replace(coalesce(p_record, '{}'::jsonb)::text, 'PENDING-ID', v_id)::jsonb)
  returning * into a;
  return a;
end $$;

revoke execute on function public.book_appointment(text, text, timestamptz, text, text, text, jsonb) from public, anon;
grant execute on function public.book_appointment(text, text, timestamptz, text, text, text, jsonb) to authenticated;

-- 3. Zones antigues → comarques oficials
update donors      set zone = 'Barcelonès'        where zone = 'Barcelona - Barcelonès';
update donors      set zone = 'Baix Llobregat'    where zone = 'Barcelona - Baix Llobregat';
update donors      set zone = 'Vallès Occidental' where zone = 'Vallès Occ.';
update forum_posts set zone = 'Barcelonès'        where zone = 'Barcelona - Barcelonès';
update forum_posts set zone = 'Baix Llobregat'    where zone = 'Barcelona - Baix Llobregat';
update forum_posts set zone = 'Vallès Occidental' where zone = 'Vallès Occ.';
update centers     set zone = 'Barcelonès'        where zone = 'Barcelona - Barcelonès';
update centers     set zone = 'Baix Llobregat'    where zone = 'Barcelona - Baix Llobregat';
update centers     set zone = 'Vallès Occidental' where zone = 'Vallès Occ.';
