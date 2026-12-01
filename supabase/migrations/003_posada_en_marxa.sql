-- ════════════════════════════════════════════════════════════════
--  BST App · Migració 003: posada en marxa (després de 002_auth_qr.sql)
-- ════════════════════════════════════════════════════════════════

-- 1. Confirmació automàtica del correu.
--    El correu gratuït de Supabase només arriba als membres del projecte: fins que hi hagi
--    un SMTP propi, els comptes es confirmen sols. Per exigir la confirmació:
--      drop trigger auto_confirm_email on auth.users;
create or replace function public.auto_confirm_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;
revoke execute on function public.auto_confirm_email() from public, anon, authenticated;

drop trigger if exists auto_confirm_email on auth.users;
create trigger auto_confirm_email before insert on auth.users
  for each row execute function public.auto_confirm_email();

update auth.users set email_confirmed_at = now() where email_confirmed_at is null;

-- 2. Perfil de donant per als comptes creats abans de la migració 002
insert into donors (id, auth_user_id, full_name, birth_date, blood_group, email, phone, zone,
                    reference_center_code, municipality, district, postal_code)
select
  'BST-' || nextval('donor_seq'),
  u.id,
  coalesce(nullif(trim(m->>'full_name'), ''), split_part(u.email, '@', 1)),
  case when m->>'birth_date' ~ '^\d{4}-\d{2}-\d{2}$' then (m->>'birth_date')::date end,
  case when m->>'blood_group' in ('0-','0+','A-','A+','B-','B+','AB-','AB+') then m->>'blood_group' end,
  u.email,
  nullif(trim(m->>'phone'), ''),
  nullif(m->>'zone', ''),
  (select code from centers where code = m->>'reference_center_code'),
  nullif(trim(m->>'municipality'), ''),
  nullif(trim(m->>'district'), ''),
  nullif(trim(m->>'postal_code'), '')
from auth.users u
cross join lateral (select coalesce(u.raw_user_meta_data, '{}'::jsonb) as m) meta
where not exists (select 1 from donors d where d.auth_user_id = u.id);

-- 3. Personal del BST: els comptes que ja existien en aplicar aquesta migració
--    (el de l'equip). Els comptes nous que es registrin a l'app són només donants.
--    Per donar d'alta més personal:
--      insert into staff (user_id, full_name) select id, 'Nom' from auth.users where email = '...';
insert into staff (user_id, full_name, center_code)
select u.id, coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1)), 'BST-HCB'
from auth.users u
on conflict (user_id) do nothing;
