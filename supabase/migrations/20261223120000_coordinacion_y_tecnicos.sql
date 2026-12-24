-- Coordinación y técnicos, segunda etapa:
-- · fotos del estado inicial y final de cada servicio (solo para Ricser)
-- · el número de caso de garantía que da HanColor, para avisarle al cliente
-- · pedidos de repuestos a HanColor que la fábrica ve y despacha (sin precios ni datos del caso)
-- · el reporte de garantía del técnico llega a la vez a Coordinación y a HanColor
-- · el cierre técnico de un trabajo de taller
-- · consultas entre técnicos

-- ---------------------------------------------------------------- Columnas nuevas
alter table public.case_attachments add column stage text check (stage in ('antes', 'despues'));
comment on column public.case_attachments.stage is 'Registro gráfico del técnico: cómo encontró el equipo o cómo lo dejó.';
alter table public.cases add column factory_claim text not null default '';
comment on column public.cases.factory_claim is 'Número del caso de garantía que dio HanColor.';

alter table public.stock_orders add column waybill text not null default '';
alter table public.stock_orders add column carrier text not null default '';
alter table public.stock_orders add column dispatched_at timestamptz;
alter table public.stock_orders add column case_number text references public.cases (number);
alter table public.stock_orders add column line_id text not null default '';
alter table public.stock_orders drop constraint stock_orders_status_check;
alter table public.stock_orders add constraint stock_orders_status_check check (status in ('pedido', 'despachado', 'recibido'));

-- ---------------------------------------------------------------- Consultas entre técnicos
-- La consulta guarda el modelo y la falla, no los datos del cliente: la leen técnicos que no tienen ese caso.
create table public.tech_questions (
  id uuid primary key default gen_random_uuid(),
  case_number text references public.cases (number),
  equipment_model text not null default '',
  piece text not null default '',
  body text not null check (btrim(body) <> ''),
  author_id uuid references public.profiles (id),
  author_name text not null default '',
  solved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create table public.tech_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.tech_questions (id),
  body text not null check (btrim(body) <> ''),
  author_id uuid references public.profiles (id),
  author_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create index tech_answers_por_consulta on public.tech_answers (question_id, created_at);

-- La firma la pone la base con quien hace la acción (aplicar_cambios deja app.actor), no quien manda los datos.
create function app.firmar_autor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := nullif(current_setting('app.actor', true), '')::uuid;
begin
  if v_actor is not null then
    new.author_id := v_actor;
    new.author_name := coalesce((select p.full_name from public.profiles p where p.id = v_actor), '');
  end if;
  return new;
end $$;
create trigger firmar before insert on public.tech_questions for each row execute function app.firmar_autor();
create trigger firmar before insert on public.tech_answers for each row execute function app.firmar_autor();

do $$
declare t text;
begin
  foreach t in array array['tech_questions', 'tech_answers'] loop
    execute format('create trigger no_se_borra before delete on public.%I for each statement execute function app.no_se_borra()', t);
    execute format('create trigger no_se_vacia before truncate on public.%I for each statement execute function app.no_se_borra()', t);
    execute format('create trigger auditar after insert or update on public.%I for each row execute function app.auditar()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy ricser_lee on public.%I for select to authenticated using ((select app.mi_rol()) in (''coordinacion'', ''admin_general''))', t);
  end loop;
end $$;
create trigger no_se_reescribe before update on public.tech_answers for each row execute function app.no_se_reescribe();

-- ---------------------------------------------------------------- Pedidos de repuestos que ve HanColor
create view public.factory_orders with (security_barrier = true) as
select o.id, s.part, s.models, o.quantity, o.status, o.eta, o.waybill, o.carrier, o.dispatched_at, o.received_at, o.created_at
from public.stock_orders o
join public.stock_items s on s.id = o.stock_item_id
where lower(o.supplier) = 'hancolor'
  and (select app.mi_rol()) = 'fabrica';
comment on view public.factory_orders is 'Lo único que HanColor ve de un pedido de repuestos: sin precios ni el caso que lo originó.';
revoke all on public.factory_orders from anon, authenticated;
grant select on public.factory_orders to authenticated;

-- ---------------------------------------------------------------- Permisos de escritura
-- ¿Es el reporte de garantía que mandó un técnico? Ese ya llega derivado a HanColor, con la evidencia que eligió.
create function app.es_reporte_tecnico(p_caso text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cases c where c.number = p_caso and c.type = 'repuesto' and c.channel = 'tecnico' and c.factory_referred_at is not null)
$$;

create or replace function app.verificar_escritura(p public.profiles, p_tabla text, p_op text, p_id text, p_fila jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_caso text := coalesce(p_fila ->> 'case_number', case when p_tabla = 'cases' then p_id end);
  v_columnas text[] := array(select jsonb_object_keys(p_fila));
  v_ok boolean := false;
begin
  if p.role = 'coordinacion' then
    v_ok := p_tabla = any (array['clients', 'client_contacts', 'client_billing_entities', 'equipments', 'equipment_charges', 'cases', 'case_events', 'case_messages', 'case_observations',
      'case_attachments', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders', 'tech_questions', 'tech_answers'])
      and not (p_tabla = 'client_contacts' and 'profile_id' = any (v_columnas));       -- las cuentas las maneja el Administrador General

  elsif p.role = 'admin_general' and p_op = 'insertar' then                              -- para dar acceso a un cliente nuevo, puede cargar su empresa
    v_ok := case p_tabla
      when 'clients' then exists (select 1 from public.profiles c where c.id = (p_fila ->> 'coordinator_id')::uuid and c.role = 'coordinacion' and c.active)
      when 'client_contacts' then not ('profile_id' = any (v_columnas))
      when 'client_billing_entities' then true
      else false end;

  elsif p.role = 'cliente' and p_op = 'insertar' then
    v_ok := case p_tabla
      when 'cases' then (p_fila ->> 'client_id')::uuid = p.client_id and p_fila ->> 'channel' = 'portal' and p_fila ->> 'type' in ('repuesto', 'remoto', 'visita') and p_fila ->> 'status' = 'nuevo'
      when 'case_messages' then p_fila ->> 'channel' = 'cliente' and app.caso_al_alcance(p, v_caso)
      when 'case_attachments' then (p_fila ->> 'visible_to_client')::boolean and not coalesce((p_fila ->> 'visible_to_factory')::boolean, false) and app.caso_al_alcance(p, v_caso)
      when 'notifications' then (p_fila ->> 'client_id')::uuid = p.client_id
      when 'after_hours_inquiries' then (p_fila ->> 'client_id')::uuid = p.client_id
      else false end;
  elsif p.role = 'cliente' then                                                         -- al pedir una visita por una falla, su equipo queda "con fallas"
    v_ok := p_tabla = 'equipments' and v_columnas <@ array['operational_status'] and exists (select 1 from public.equipments e where e.id = p_id::uuid and e.client_id = p.client_id);

  elsif p.role = 'tecnico' and p_op = 'insertar' then
    v_ok := case p_tabla
      when 'cases' then p_fila ->> 'type' = 'repuesto' and p_fila ->> 'channel' = 'tecnico' and p_fila ->> 'status' in ('nuevo', 'fabrica')
        and exists (select 1 from public.cases o where o.number = p_fila ->> 'origin_case' and o.technician_id = p.id and o.client_id = (p_fila ->> 'client_id')::uuid)
      when 'case_events' then app.caso_al_alcance(p, v_caso)
      when 'case_observations' then app.caso_al_alcance(p, v_caso)
      when 'case_attachments' then app.caso_al_alcance(p, v_caso) and (not coalesce((p_fila ->> 'visible_to_factory')::boolean, false) or app.es_reporte_tecnico(v_caso))
      when 'notifications' then app.caso_al_alcance(p, v_caso)
      when 'communications' then p_fila ->> 'audience' = 'fabrica' and p_fila ->> 'channel' = 'mail' and app.caso_al_alcance(p, v_caso) and app.es_reporte_tecnico(v_caso)
      when 'tech_questions' then p_fila ->> 'case_number' is null or app.caso_al_alcance(p, v_caso)
      when 'tech_answers' then true
      else false end;
  elsif p.role = 'tecnico' then
    v_ok := (p_tabla = 'cases' and v_columnas <@ array['status', 'workshop'] and exists (select 1 from public.cases c where c.number = p_id and c.technician_id = p.id
          and (not p_fila ? 'workshop' or coalesce(p_fila -> 'workshop', '{}') - 'cierreTecnico' = coalesce(c.workshop, '{}') - 'cierreTecnico')))   -- del taller, solo su cierre técnico
      or (p_tabla = 'tech_questions' and v_columnas <@ array['solved'] and exists (select 1 from public.tech_questions q where q.id = p_id::uuid and q.author_id = p.id))
      or (p_tabla = 'equipments' and v_columnas <@ array['operational_status'] and exists (select 1 from public.cases c where c.equipment_id = p_id::uuid and c.technician_id = p.id));

  elsif p.role = 'fabrica' and p_op = 'insertar' then
    v_ok := app.caso_al_alcance(p, v_caso) and (p_tabla in ('case_events', 'notifications') or (p_tabla = 'case_messages' and p_fila ->> 'channel' = 'fabrica'));
  elsif p.role = 'fabrica' then
    v_ok := (p_tabla = 'cases' and app.caso_al_alcance(p, p_id) and v_columnas <@ array['status', 'factory_resolution', 'factory_response', 'factory_responded_at', 'order_number', 'waybill', 'carrier',
        'shipping_origin', 'dispatched_at', 'eta', 'received_at', 'client_notice'])
      or (p_tabla = 'communications' and v_columnas <@ array['is_read'] and exists (select 1 from public.communications w where w.id = p_id::uuid and w.audience = 'fabrica'))
      or (p_tabla = 'stock_orders' and v_columnas <@ array['status', 'waybill', 'carrier', 'eta', 'dispatched_at'] and coalesce(p_fila ->> 'status', 'despachado') = 'despachado'
          and exists (select 1 from public.stock_orders o where o.id = p_id::uuid and lower(o.supplier) = 'hancolor' and o.status = 'pedido'));
  end if;
  if v_ok is not true then
    raise exception 'Tu usuario no tiene permiso para hacer este cambio.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------- Lecturas
create or replace function public.contexto_accion(p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  with pedidos as (select coalesce(array_agg(x), '{}') as n from (
    select jsonb_array_elements_text(coalesce(p -> 'casos', '[]')) as x
    union select w.case_number from public.communications w where w.id = (p ->> 'comunicacion')::uuid and w.case_number is not null
    union select c.number from public.cases c where c.type = 'repuesto' and c.piece = p ->> 'pieza') t),
  directas as (select coalesce(array_agg(x), '{}') as n from (
    select jsonb_array_elements_text(coalesce(p -> 'clientes', '[]'))::uuid as x
    union select c.client_id from public.cases c, pedidos where c.number = any (pedidos.n)
    union select q.client_id from public.after_hours_inquiries q where q.id = (p ->> 'consulta')::uuid) t),
  casos as (select coalesce(array_agg(c.number), '{}') as n from public.cases c, pedidos, directas where
    c.number = any (pedidos.n)
    or c.origin_case = any (pedidos.n)
    or c.number in (select o.origin_case from public.cases o where o.number = any (pedidos.n))
    or (c.status <> 'cerrado' and c.client_id = any (directas.n))
    or (coalesce((p ->> 'taller')::boolean, false) and c.type = 'taller' and c.status <> 'cerrado')),
  empresas as (select coalesce(array_agg(x), '{}') as n from (
    select unnest(directas.n) as x from directas
    union select c.client_id from public.cases c, casos where c.number = any (casos.n)
    union select c.id from public.clients c where coalesce((p ->> 'maestros')::boolean, false)) t)
  select app.filas_de_casos(casos.n, casos.n) || jsonb_build_object(
    'profiles', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from public.profiles f where f.role <> 'cliente' or f.client_id = any (empresas.n)),
    'clients', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.clients c where c.id = any (empresas.n)),
    'client_contacts', (select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]') from public.client_contacts k where k.client_id = any (empresas.n)),
    'client_billing_entities', (select coalesce(jsonb_agg(to_jsonb(b) order by b.created_at), '[]') from public.client_billing_entities b where b.client_id = any (empresas.n)),
    'equipments', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.equipments e where e.client_id = any (empresas.n)),
    'communications', (select coalesce(jsonb_agg(to_jsonb(w)), '[]') from public.communications w where w.id = (p ->> 'comunicacion')::uuid or w.id::text in (select jsonb_array_elements_text(coalesce(p -> 'avisos', '[]')))),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(av)), '[]') from public.notifications av where av.id::text in (select jsonb_array_elements_text(coalesce(p -> 'avisos', '[]')))),
    'after_hours_inquiries', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from public.after_hours_inquiries q where q.id = (p ->> 'consulta')::uuid),
    'stock_items', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.stock_items s),
    'stock_orders', (select coalesce(jsonb_agg(to_jsonb(o)), '[]') from public.stock_orders o where o.status in ('pedido', 'despachado')),
    'tech_questions', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from public.tech_questions q where coalesce((p ->> 'consultasTec')::boolean, false)),
    'counters', (select coalesce(jsonb_object_agg(k.kind, k.last), '{}') from public.counters k where k.year = extract(year from now() at time zone 'America/Argentina/Buenos_Aires')))
  from casos, empresas
$$;

create or replace function public.portal_tecnico() returns jsonb
language sql stable security definer set search_path = '' as $$
  with yo as (select p.* from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'tecnico'),
  mios as (select c.* from public.cases c join yo on c.technician_id = yo.id where c.type in ('visita', 'remoto', 'taller')),
  equipos as (select e.* from public.equipments e where e.id in (select equipment_id from mios)),
  otros as (select c.* from public.cases c where c.number not in (select number from mios)
    and (c.origin_case in (select number from mios) or c.equipment_id in (select id from equipos))),
  todos as (select *, true as propio from mios union all select *, false from otros)
  select jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'tech_questions', (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc), '[]') from public.tech_questions q),
    'tech_answers', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at), '[]') from public.tech_answers r),
    'profiles', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'role', role, 'full_name', full_name, 'zone', zone, 'phone', phone, 'active', active)), '[]') from yo),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'locality', c.locality)), '[]') from public.clients c where c.id in (select client_id from mios)),
    'client_contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'client_id', p.client_id, 'full_name', p.full_name, 'position', p.position, 'phone', p.phone)), '[]')
      from public.client_contacts p where p.id in (select contact_id from mios union select contact_id from equipos)),
    'equipments', (select coalesce(jsonb_agg(to_jsonb(e) - array['billing_entity_id']), '[]') from equipos e),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'type', c.type, 'status', c.status, 'urgency', c.urgency, 'client_id', c.client_id, 'contact_id', c.contact_id, 'equipment_id', c.equipment_id,
        'technician_id', case when c.propio then c.technician_id end, 'origin_case', c.origin_case, 'subtype', c.subtype, 'equipment_state', c.equipment_state, 'piece', c.piece, 'description', c.description, 'coverage', c.coverage,
        'scheduled_at', c.scheduled_at, 'shipping_origin', case when c.received_at is not null then 'Ricser' else '' end, 'received_at', c.received_at, 'resolution', c.resolution, 'first_time_fix', c.first_time_fix,
        'created_at', c.created_at, 'closed_at', c.closed_at, 'workshop', case when c.type = 'taller' and c.propio then jsonb_build_object(
          'ingreso', c.workshop -> 'ingreso', 'trajo', c.workshop -> 'trajo', 'recibio', c.workshop -> 'recibio', 'accesorios', c.workshop -> 'accesorios',
          'otros', c.workshop -> 'otros', 'estadoFisico', c.workshop -> 'estadoFisico', 'ubicacion', c.workshop -> 'ubicacion', 'prometido', c.workshop -> 'prometido',
          'diagnostico', c.workshop -> 'diagnostico', 'trabajo', c.workshop -> 'trabajo', 'sinCargo', c.workshop -> 'sinCargo', 'cierreTecnico', c.workshop -> 'cierreTecnico',
          'repuestos', (select coalesce(jsonb_agg(jsonb_build_object('id', r -> 'id', 'pieza', r -> 'pieza', 'cantidad', r -> 'cantidad', 'estado', r -> 'estado')), '[]')
            from jsonb_array_elements(coalesce(c.workshop -> 'repuestos', '[]')) r),
          'reparaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', x -> 'id', 'tecnicoId', x -> 'tecnicoId', 'fecha', x -> 'fecha', 'horas', x -> 'horas', 'trabajo', x -> 'trabajo', 'repuestos', x -> 'repuestos')), '[]')
            from jsonb_array_elements(coalesce(c.workshop -> 'reparaciones', '[]')) x))
        when c.type = 'taller' then jsonb_build_object('ingreso', c.workshop -> 'ingreso') end) order by c.created_at), '[]') from todos c),
    'case_events', (select coalesce(jsonb_agg(jsonb_build_object('case_number', e.case_number, 'status', e.status, 'actor_name', e.actor_name, 'actor_role', e.actor_role, 'occurred_at', e.occurred_at) order by e.id), '[]')
      from public.case_events e where e.case_number in (select number from todos)),
    'case_messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'case_number', m.case_number, 'channel', m.channel, 'via', m.via, 'author_name', m.author_name, 'author_role', m.author_role, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]')
      from public.case_messages m where m.channel = 'interno' and m.case_number in (select number from mios)),
    'case_observations', (select coalesce(jsonb_agg(jsonb_build_object('case_number', o.case_number, 'author_name', o.author_name, 'body', o.body, 'created_at', o.created_at) order by o.created_at), '[]')
      from public.case_observations o where o.case_number in (select number from todos)),
    'case_attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'case_number', a.case_number, 'stage', a.stage, 'name', a.name, 'kind', a.kind, 'size_bytes', a.size_bytes, 'author_name', a.author_name, 'author_role', a.author_role, 'created_at', a.created_at) order by a.created_at), '[]')
      from public.case_attachments a where a.case_number in (select number from mios)))
  where exists (select 1 from yo)
$$;

create or replace function public.portal_fabrica() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'factory_cases', (select coalesce(jsonb_agg(to_jsonb(c) order by c.referred_at desc), '[]') from public.factory_cases c),
    'factory_attachments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at, a.id), '[]') from public.factory_attachments a),
    'factory_messages', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]') from public.factory_messages m),
    'factory_mails', (select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at desc), '[]') from public.factory_mails w),
    'factory_orders', (select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]') from public.factory_orders o))
$$;

notify pgrst, 'reload schema';
