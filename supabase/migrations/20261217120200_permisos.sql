-- Permisos. La regla es "nada, salvo lo que se abre acá":
--  · Nadie escribe directo en una tabla: las altas y los cambios entran solo por el servidor (ver 20261217120400_escritura.sql).
--  · Coordinación y el Administrador General leen las tablas.
--  · Técnicos, clientes y HanColor NO leen ninguna tabla: reciben funciones y vistas que eligen columna por columna.
--  · No existe ninguna política de DELETE.

-- Rol de quien tiene la sesión. Sin sesión, sin perfil o con la cuenta desactivada: nulo, y no ve nada.
create function app.mi_rol() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.active
$$;
create function app.mi_empresa() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.client_id from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'cliente'
$$;

-- Supabase abre por defecto todo lo que se crea en "public": acá se cierra, también para lo que se agregue después.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Ni siquiera la clave del servidor puede borrar o reescribir el historial.
revoke delete, truncate on all tables in schema public from service_role;
revoke update on public.audit_logs, public.case_events, public.case_messages, public.case_observations, public.equipment_charges from service_role;

grant usage on schema app to authenticated, service_role;
grant execute on function app.mi_rol(), app.mi_empresa() to authenticated;

do $$
declare t text;
begin
  -- RLS en todas las tablas, sin excepción.
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- Lectura para Ricser.
  foreach t in array array['clients', 'client_contacts', 'client_billing_entities', 'equipments', 'equipment_charges', 'cases', 'case_events', 'case_messages',
    'case_observations', 'case_attachments', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders', 'audit_logs', 'profiles']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy ricser_lee on public.%I for select to authenticated using ((select app.mi_rol()) in (''coordinacion'', ''admin_general''))', t);
  end loop;
end $$;

-- Cada persona puede leer su propio perfil (y nada más de esa tabla).
create policy propio on public.profiles for select to authenticated using (id = (select auth.uid()));

-- counters, upload_tickets y rate_limits quedan sin políticas: solo los usa el servidor.

-- ---------------------------------------------------------------- HanColor: lo único que existe para la fábrica
-- Estas vistas corren con los permisos de su dueño a propósito: la fábrica no puede leer las tablas, solo estas columnas.
-- Sin nombre del cliente, razones sociales, contactos, direcciones, precios, costos ni notas internas.
create view public.factory_cases with (security_barrier = true) as
select
  c.number as case_number,
  case when c.factory_resolution = 'rechazada' then 'rechazado'            -- sigue rechazada aunque Ricser envíe la pieza por su cuenta
       when c.status in ('fabrica', 'aprobado', 'despachado', 'recibido') then c.status
       else 'cerrado' end as status,
  c.factory_referred_at as referred_at,
  e.model, e.photo_key, e.serial, e.batch,
  c.piece,
  c.factory_description as technical_description,
  c.factory_resolution as resolution,
  c.factory_response as response,
  c.factory_responded_at as responded_at,
  case when c.shipping_origin = 'HanColor' then c.waybill end as waybill,
  case when c.shipping_origin = 'HanColor' then c.carrier end as carrier,
  case when c.shipping_origin = 'HanColor' then c.dispatched_at end as dispatched_at,
  case when c.shipping_origin = 'HanColor' then c.eta end as eta,
  case when c.shipping_origin = 'HanColor' then c.received_at end as received_at
from public.cases c
join public.equipments e on e.id = c.equipment_id
where c.factory_referred_at is not null
  and (select app.mi_rol()) = 'fabrica';
comment on view public.factory_cases is 'Lo único que HanColor puede ver de un caso de garantía.';

-- La evidencia viaja con un nombre neutro: el original puede traer el nombre del cliente.
create view public.factory_attachments with (security_barrier = true) as
select
  a.id, a.case_number, a.kind, a.size_bytes, a.created_at,
  format('%s_evidencia-%s.%s', a.case_number, row_number() over (partition by a.case_number order by a.created_at, a.id),
    case a.kind when 'video' then 'mp4' else 'jpg' end) as name
from public.case_attachments a
join public.cases c on c.number = a.case_number
where a.visible_to_factory and a.kind <> 'pdf' and c.factory_referred_at is not null
  and (select app.mi_rol()) = 'fabrica';

-- Los mensajes no dicen qué persona de Ricser escribió.
create view public.factory_messages with (security_barrier = true) as
select m.id, m.case_number, m.body, m.created_at, case when m.author_role = 'Fábrica' then 'HanColor' else 'Ricser' end as author
from public.case_messages m
join public.cases c on c.number = m.case_number
where m.channel = 'fabrica' and c.factory_referred_at is not null
  and (select app.mi_rol()) = 'fabrica';

create view public.factory_mails with (security_barrier = true) as
select w.id, w.case_number, w.subject, w.body, w.is_read, w.created_at
from public.communications w
where w.channel = 'mail' and w.audience = 'fabrica'
  and (select app.mi_rol()) = 'fabrica';

revoke all on public.factory_cases, public.factory_attachments, public.factory_messages, public.factory_mails from anon, authenticated;
grant select on public.factory_cases, public.factory_attachments, public.factory_messages, public.factory_mails to authenticated;

-- Segunda barrera: aunque el servidor se equivoque, la base no acepta un texto para HanColor con datos de ese cliente.
create function app.texto_plano(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select ' ' || btrim(regexp_replace(regexp_replace(lower(normalize(coalesce(t, ''), nfd)), E'[̀-ͯ]', '', 'g'), '[^a-z0-9@]+', ' ', 'g')) || ' '
$$;
create function app.datos_del_cliente(p_texto text, p_cliente uuid) returns text
language sql stable security definer set search_path = '' as $$
  with t as (select app.texto_plano(p_texto) as plano, app.digitos(p_texto) as digitos),
  prohibido as (
    select c.name as valor from public.clients c where c.id = p_cliente
    union all select c.locality from public.clients c where c.id = p_cliente
    union all select b.legal_name from public.client_billing_entities b where b.client_id = p_cliente
    union all select p.full_name from public.client_contacts p where p.client_id = p_cliente
    union all select p.email from public.client_contacts p where p.client_id = p_cliente
    union all select e.address from public.equipments e where e.client_id = p_cliente
    union all select e.locality from public.equipments e where e.client_id = p_cliente)
  select coalesce(
    (select p.valor from prohibido p, t where length(btrim(app.texto_plano(p.valor))) >= 4 and position(app.texto_plano(p.valor) in t.plano) > 0 limit 1),
    (select b.cuit from public.client_billing_entities b, t where b.client_id = p_cliente and position(app.digitos(b.cuit) in t.digitos) > 0 limit 1))
$$;
create function app.proteger_fabrica() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_texto text;
  v_cliente uuid;
  v_dato text;
begin
  if tg_table_name = 'cases' then
    if new.factory_referred_at is null then return new; end if;
    v_texto := new.piece || ' ' || new.factory_description;
    v_cliente := new.client_id;
  elsif tg_table_name = 'case_messages' then
    if new.channel <> 'fabrica' or new.author_role = 'Fábrica' then return new; end if;
    v_texto := new.body;
    select c.client_id into v_cliente from public.cases c where c.number = new.case_number;
  else
    if new.audience not in ('fabrica', 'grupo-fabrica') or new.case_number is null then return new; end if;
    v_texto := new.subject || ' ' || new.body;
    select c.client_id into v_cliente from public.cases c where c.number = new.case_number;
  end if;
  v_dato := app.datos_del_cliente(v_texto, v_cliente);
  if v_dato is not null then
    raise exception 'El texto incluye datos que HanColor no puede ver: "%". Sacalos para continuar.', v_dato using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger z_proteger_fabrica before insert or update of piece, factory_description, factory_referred_at on public.cases for each row execute function app.proteger_fabrica();
create trigger z_proteger_fabrica before insert on public.case_messages for each row execute function app.proteger_fabrica();
create trigger z_proteger_fabrica before insert or update of subject, body on public.communications for each row execute function app.proteger_fabrica();

-- ---------------------------------------------------------------- Piezas cambiadas por garantía, por equipo
create view public.equipment_warranty_parts with (security_invoker = true) as
select c.equipment_id, c.number as case_number, c.piece, c.received_at
from public.cases c
where c.type = 'repuesto' and c.coverage = 'garantia' and c.status in ('recibido', 'cerrado') and c.received_at is not null;
revoke all on public.equipment_warranty_parts from anon, authenticated;
grant select on public.equipment_warranty_parts to authenticated;
