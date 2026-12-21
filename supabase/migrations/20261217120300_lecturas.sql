-- Qué recibe cada rol al entrar. Los nombres de columnas son los de las tablas, para que el portal use un solo traductor.

-- Quién soy. Nulo si no hay sesión o la cuenta está desactivada.
create function public.mi_sesion() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'rol', p.role, 'nombre', p.full_name, 'correo', p.email, 'puesto', p.position, 'zona', p.zone, 'telefono', p.phone,
    'empresa', p.client_id, 'contacto', (select k.id from public.client_contacts k where k.profile_id = p.id))
  from public.profiles p where p.id = (select auth.uid()) and p.active
$$;

-- Último registro del historial: si cambió, hay algo nuevo para traer.
create function public.ultimo_cambio() returns bigint
language sql stable security definer set search_path = '' as $$
  select case when app.mi_rol() is null then null else (select coalesce(max(a.id), 0) from public.audit_logs a) end
$$;

-- ---------------------------------------------------------------- Ricser (Coordinación y Administrador General)
-- Corre con los permisos de quien la llama: si no es de Ricser, RLS devuelve todo vacío.
create function app.filas_de_casos(p_casos text[], p_con_detalle text[]) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'cases', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]') from public.cases c where c.number = any (p_casos)),
    'case_events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]') from public.case_events e where e.case_number = any (p_casos)),
    'case_messages', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at, m.id), '[]') from public.case_messages m where m.case_number = any (p_con_detalle)),
    'case_observations', (select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at, o.id), '[]') from public.case_observations o where o.case_number = any (p_con_detalle)),
    'case_attachments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at, a.id), '[]') from public.case_attachments a where a.case_number = any (p_con_detalle)))
$$;

create function public.portal_ricser() returns jsonb
language sql stable set search_path = '' as $$
  with todos as (select array_agg(c.number) as n, array_agg(c.number) filter (where c.status <> 'cerrado' or c.closed_at > now() - interval '180 days') as detalle from public.cases c)
  select app.filas_de_casos(coalesce(todos.n, '{}'), coalesce(todos.detalle, '{}')) || jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]') from public.profiles p),
    'clients', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('last_contact_at', (select a.occurred_at from public.audit_logs a where a.client_id = c.id and a.source = 'accion' order by a.id desc limit 1)) order by c.name), '[]') from public.clients c),
    'client_contacts', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at, p.full_name), '[]') from public.client_contacts p),
    'client_billing_entities', (select coalesce(jsonb_agg(to_jsonb(b) order by b.is_primary desc, b.created_at), '[]') from public.client_billing_entities b),
    'equipments', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at, e.serial), '[]') from public.equipments e),
    'equipment_charges', (select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]') from public.equipment_charges k),
    'communications', (select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at), '[]') from (select * from public.communications order by created_at desc limit 600) w),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(av) order by av.created_at), '[]') from (select * from public.notifications order by created_at desc limit 300) av),
    'after_hours_inquiries', (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at), '[]') from public.after_hours_inquiries q),
    'stock_items', (select coalesce(jsonb_agg(to_jsonb(s) order by s.part), '[]') from public.stock_items s),
    'stock_orders', (select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at), '[]') from public.stock_orders o),
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(a) - array['old_data', 'new_data'] order by a.id), '[]') from (select * from public.audit_logs where source = 'accion' order by id desc limit 1200) a))
  from todos
$$;

-- El historial completo de un caso, un cliente o un equipo, con lo que falte de ese caso.
create function public.historial_ricser(p_caso text default null, p_cliente uuid default null, p_equipo uuid default null) returns jsonb
language sql stable set search_path = '' as $$
  select app.filas_de_casos(array_remove(array[p_caso], null), array_remove(array[p_caso], null)) || jsonb_build_object(
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(a) - array['old_data', 'new_data'] order by a.id), '[]') from (
      select * from public.audit_logs x where x.source = 'accion'
        and ((p_caso is not null and x.case_number = p_caso) or (p_cliente is not null and x.client_id = p_cliente) or (p_equipo is not null and x.equipment_id = p_equipo))
      order by x.id desc limit 500) a))
$$;

-- Registro técnico (antes y después de cada dato), para auditorías.
create function public.auditoria_tecnica(p_registro text, p_limite integer default 100) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.id desc), '[]') from (
    select * from public.audit_logs x where x.source = 'automatico' and (x.case_number = p_registro or x.record_id = p_registro)
    order by x.id desc limit least(greatest(p_limite, 1), 500)) a
$$;

-- Lo que cambió desde la última vez. Mira un poco más atrás por si dos cambios se grabaron cruzados.
create function public.cambios_ricser(p_desde bigint) returns jsonb
language sql stable set search_path = '' as $$
  with cambio as (select distinct a.case_number, a.client_id, a.table_name, a.record_id from public.audit_logs a where a.id > p_desde - 50),
  casos as (select coalesce(array_agg(distinct x.n), '{}') as n from (
    select case_number as n from cambio where case_number is not null) x),
  empresas as (select coalesce(array_agg(distinct client_id), '{}') as n from cambio where client_id is not null and table_name in ('clients', 'client_contacts', 'client_billing_entities', 'equipments'))
  select app.filas_de_casos(casos.n, casos.n) || jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'demasiados', cardinality(casos.n) > 400 or cardinality(empresas.n) > 200,
    'profiles', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.profiles p where p.id::text in (select record_id from cambio where table_name = 'profiles')),
    'clients', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('last_contact_at', (select a.occurred_at from public.audit_logs a where a.client_id = c.id and a.source = 'accion' order by a.id desc limit 1))), '[]')
      from public.clients c where c.id in (select client_id from cambio)),
    'client_contacts', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.client_contacts p where p.client_id = any (empresas.n)),
    'client_billing_entities', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from public.client_billing_entities b where b.client_id = any (empresas.n)),
    'equipments', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.equipments e where e.client_id = any (empresas.n)),
    'equipment_charges', (select coalesce(jsonb_agg(to_jsonb(k)), '[]') from public.equipment_charges k where k.id::text in (select record_id from cambio where table_name = 'equipment_charges')),
    'communications', (select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at), '[]') from (select * from public.communications order by created_at desc limit 60) w),
    'notifications', (select coalesce(jsonb_agg(to_jsonb(av) order by av.created_at), '[]') from (select * from public.notifications order by created_at desc limit 60) av),
    'after_hours_inquiries', (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at), '[]') from public.after_hours_inquiries q where q.id::text in (select record_id from cambio where table_name = 'after_hours_inquiries')),
    'stock_items', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.stock_items s where s.id::text in (select record_id from cambio where table_name = 'stock_items')),
    'stock_orders', (select coalesce(jsonb_agg(to_jsonb(o)), '[]') from public.stock_orders o where o.id::text in (select record_id from cambio where table_name = 'stock_orders')),
    'audit_logs', (select coalesce(jsonb_agg(to_jsonb(a) - array['old_data', 'new_data'] order by a.id), '[]') from public.audit_logs a where a.source = 'accion' and a.id > p_desde - 50))
  from casos, empresas
$$;

-- ---------------------------------------------------------------- Técnico: sus visitas y la ficha técnica de esos equipos
-- Sin costos, precios, cobros, facturación ni conversaciones con HanColor.
create function public.portal_tecnico() returns jsonb
language sql stable security definer set search_path = '' as $$
  with yo as (select p.* from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'tecnico'),
  mios as (select c.* from public.cases c join yo on c.technician_id = yo.id where c.type in ('visita', 'remoto')),
  equipos as (select e.* from public.equipments e where e.id in (select equipment_id from mios)),
  otros as (select c.* from public.cases c where c.number not in (select number from mios)
    and (c.origin_case in (select number from mios) or c.equipment_id in (select id from equipos))),
  todos as (select *, true as propio from mios union all select *, false from otros)
  select jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'profiles', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'role', role, 'full_name', full_name, 'zone', zone, 'phone', phone, 'active', active)), '[]') from yo),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'locality', c.locality)), '[]') from public.clients c where c.id in (select client_id from mios)),
    'client_contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'client_id', p.client_id, 'full_name', p.full_name, 'position', p.position, 'phone', p.phone)), '[]')
      from public.client_contacts p where p.id in (select contact_id from mios union select contact_id from equipos)),
    'equipments', (select coalesce(jsonb_agg(to_jsonb(e) - array['billing_entity_id']), '[]') from equipos e),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'type', c.type, 'status', c.status, 'urgency', c.urgency, 'client_id', c.client_id, 'contact_id', c.contact_id, 'equipment_id', c.equipment_id,
        'technician_id', case when c.propio then c.technician_id end, 'origin_case', c.origin_case, 'subtype', c.subtype, 'equipment_state', c.equipment_state, 'piece', c.piece, 'description', c.description, 'coverage', c.coverage,
        'scheduled_at', c.scheduled_at, 'shipping_origin', case when c.received_at is not null then 'Ricser' else '' end, 'received_at', c.received_at, 'resolution', c.resolution, 'first_time_fix', c.first_time_fix,
        'created_at', c.created_at, 'closed_at', c.closed_at, 'workshop', case when c.type = 'taller' then jsonb_build_object('ingreso', c.workshop -> 'ingreso') end) order by c.created_at), '[]') from todos c),
    'case_events', (select coalesce(jsonb_agg(jsonb_build_object('case_number', e.case_number, 'status', e.status, 'actor_name', e.actor_name, 'actor_role', e.actor_role, 'occurred_at', e.occurred_at) order by e.id), '[]')
      from public.case_events e where e.case_number in (select number from todos)),
    'case_messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'case_number', m.case_number, 'channel', m.channel, 'via', m.via, 'author_name', m.author_name, 'author_role', m.author_role, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]')
      from public.case_messages m where m.channel = 'interno' and m.case_number in (select number from mios)),
    'case_observations', (select coalesce(jsonb_agg(jsonb_build_object('case_number', o.case_number, 'author_name', o.author_name, 'body', o.body, 'created_at', o.created_at) order by o.created_at), '[]')
      from public.case_observations o where o.case_number in (select number from todos)),
    'case_attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'case_number', a.case_number, 'name', a.name, 'kind', a.kind, 'size_bytes', a.size_bytes, 'author_name', a.author_name, 'author_role', a.author_role, 'created_at', a.created_at) order by a.created_at), '[]')
      from public.case_attachments a where a.case_number in (select number from mios)))
  where exists (select 1 from yo)
$$;

-- ---------------------------------------------------------------- Cliente: los pedidos de su empresa
-- En qué tramo está un envío: 0 aceptado, 1 despacho, 2 recorrido hasta el equipo, 3 entregado.
-- La posición se estima con la fecha de despacho y la de llegada. No dice si la pieza viene de fábrica.
create function app.etapa_envio(p_despacho timestamptz, p_llegada date, p_recibido timestamptz, p_origen text) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when p_recibido is not null then jsonb_build_object('tramo', 3, 'p', 1, 'demorado', false)
    when p_despacho is null then jsonb_build_object('tramo', 0, 'p', 0, 'demorado', false)
    when x.f < x.corte then jsonb_build_object('tramo', 1, 'p', 0, 'demorado', x.crudo > 1)
    else jsonb_build_object('tramo', 2, 'p', round(least(0.92, greatest(0.08, (x.f - x.corte) / (1 - x.corte))), 3), 'demorado', x.crudo > 1) end
  from (select y.crudo, least(0.95, greatest(0.06, y.crudo)) as f, y.corte from (
    select case when p_origen = 'HanColor' then 0.75 else 0.3 end as corte,
      (extract(epoch from now() - p_despacho) / greatest(86400, extract(epoch from
        coalesce((p_llegada + time '18:00') at time zone 'America/Argentina/Buenos_Aires', p_despacho + make_interval(days => case when p_origen = 'HanColor' then 12 else 3 end)) - p_despacho)))::numeric as crudo) y) x
$$;

-- Un caso como lo puede ver el cliente: sin costos, notas, prioridad, coordinador ni pasos con la fábrica.
create function app.casos_para_cliente(p_casos text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'type', c.type,
    'status', case when c.type <> 'repuesto' then c.status when c.status = 'cerrado' then 'cerrado' when c.received_at is not null then 'recibido' when c.dispatched_at is not null then 'despachado' else 'nuevo' end,
    'client_id', c.client_id, 'contact_id', c.contact_id, 'equipment_id', c.equipment_id, 'billing_entity_id', c.billing_entity_id, 'technician_id', c.technician_id,
    'subtype', c.subtype, 'equipment_state', c.equipment_state, 'piece', c.piece, 'description', c.description, 'contact_schedule', c.contact_schedule, 'off_hours', c.off_hours,
    'coverage', case when c.received_at is not null then c.coverage else '' end,
    'scheduled_at', c.scheduled_at, 'order_number', c.order_number, 'waybill', c.waybill, 'carrier', c.carrier, 'shipping_origin', case when c.shipping_origin <> '' then 'Ricser' else '' end,
    'dispatched_at', c.dispatched_at, 'eta', c.eta, 'received_at', c.received_at, 'shipping_stage', app.etapa_envio(c.dispatched_at, c.eta, c.received_at, c.shipping_origin),
    'resolution', c.resolution, 'created_at', c.created_at, 'closed_at', c.closed_at,
    'workshop', case when c.workshop is not null then jsonb_build_object('ingreso', c.workshop -> 'ingreso', 'prometido', c.workshop -> 'prometido', 'accesorios', c.workshop -> 'accesorios', 'otros', c.workshop -> 'otros',
      'sinReparar', c.workshop -> 'sinReparar',
      'presupuestos', (select coalesce(jsonb_agg(jsonb_build_object('version', x -> 'version', 'respuesta', x -> 'respuesta')), '[]') from jsonb_array_elements(c.workshop -> 'presupuestos') x where x -> 'version' = c.workshop -> 'vigente'),
      'vigente', c.workshop -> 'vigente',
      'retiro', case when jsonb_typeof(c.workshop -> 'retiro') = 'object' then jsonb_build_object('fecha', c.workshop -> 'retiro' -> 'fecha') end,
      -- quién reparó, sin las horas: solo queda el orden
      'reparaciones', (select coalesce(jsonb_agg(jsonb_build_object('tecnicoId', r.t, 'horas', r.orden, 'repuestos', '[]'::jsonb) order by r.orden desc), '[]') from (
        select x ->> 'tecnicoId' as t, row_number() over (order by sum((x ->> 'horas')::numeric)) as orden from jsonb_array_elements(c.workshop -> 'reparaciones') x group by 1) r)) end) order by c.created_at), '[]')
  from public.cases c where c.number = any (p_casos)
$$;
-- Del recorrido solo se informa si llegó a completarse.
create function app.eventos_para_cliente(p_casos text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('case_number', e.case_number, 'status', e.status, 'occurred_at', e.occurred_at) order by e.id), '[]')
  from public.case_events e join public.cases c on c.number = e.case_number
  where e.case_number = any (p_casos)
    and e.status = case c.type when 'repuesto' then 'recibido' when 'remoto' then 'realizado' when 'visita' then 'informada' else 'entregado' end
$$;

create function public.portal_cliente() returns jsonb
language sql stable security definer set search_path = '' as $$
  with yo as (select p.client_id as empresa from public.profiles p where p.id = (select auth.uid()) and p.active and p.role = 'cliente'),
  mios as (select c.number, c.technician_id, c.workshop from public.cases c join yo on c.client_id = yo.empresa where c.type <> 'insumos'),
  n as (select coalesce(array_agg(number), '{}') as l from mios)
  select jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'clients', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'locality', c.locality)) from public.clients c where c.id = yo.empresa),
    'client_contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'client_id', p.client_id, 'profile_id', case when f.active then p.profile_id end, 'full_name', p.full_name, 'position', p.position, 'phone', p.phone, 'email', p.email) order by p.full_name), '[]')
      from public.client_contacts p left join public.profiles f on f.id = p.profile_id where p.client_id = yo.empresa),
    'client_billing_entities', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'client_id', b.client_id, 'legal_name', b.legal_name, 'cuit', b.cuit, 'tax_condition', b.tax_condition, 'address', b.address, 'is_primary', b.is_primary) order by b.is_primary desc, b.legal_name), '[]')
      from public.client_billing_entities b where b.client_id = yo.empresa),
    'equipments', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'client_id', e.client_id, 'billing_entity_id', e.billing_entity_id, 'model', e.model, 'photo_key', e.photo_key, 'serial', e.serial, 'address', e.address, 'locality', e.locality, 'installed_on', e.installed_on) order by e.model), '[]')
      from public.equipments e where e.client_id = yo.empresa),
    'profiles', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'role', p.role, 'full_name', p.full_name, 'active', p.active)), '[]') from public.profiles p where p.role = 'tecnico' and (
      p.id in (select technician_id from mios) or exists (select 1 from mios m, jsonb_array_elements(m.workshop -> 'reparaciones') r where r ->> 'tecnicoId' = p.id::text))),
    'cases', app.casos_para_cliente(n.l),
    'case_events', app.eventos_para_cliente(n.l),
    'case_messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'case_number', m.case_number, 'channel', m.channel, 'via', m.via, 'author_name', m.author_name, 'author_role', m.author_role, 'contact_id', m.contact_id, 'off_hours', m.off_hours, 'body', m.body, 'created_at', m.created_at) order by m.created_at), '[]')
      from public.case_messages m where m.channel = 'cliente' and m.case_number = any (n.l)),
    'case_attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'case_number', a.case_number, 'name', a.name, 'kind', a.kind, 'size_bytes', a.size_bytes, 'author_name', a.author_name, 'author_role', a.author_role, 'visible_to_client', true, 'created_at', a.created_at) order by a.created_at), '[]')
      from public.case_attachments a where a.visible_to_client and a.case_number = any (n.l)),
    'after_hours_inquiries', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'client_id', q.client_id, 'contact_id', q.contact_id, 'body', q.body, 'status', q.status, 'answer', q.answer, 'answered_at', q.answered_at, 'created_at', q.created_at) order by q.created_at), '[]')
      from public.after_hours_inquiries q where q.client_id = yo.empresa))
  from yo, n
$$;

-- ---------------------------------------------------------------- HanColor: solo las vistas factory_*
create function public.portal_fabrica() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'cursor', public.ultimo_cambio(),
    'factory_cases', (select coalesce(jsonb_agg(to_jsonb(c) order by c.referred_at desc), '[]') from public.factory_cases c),
    'factory_attachments', (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at, a.id), '[]') from public.factory_attachments a),
    'factory_messages', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]') from public.factory_messages m),
    'factory_mails', (select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at desc), '[]') from public.factory_mails w))
$$;

-- ---------------------------------------------------------------- Seguimiento sin ingresar
-- Solo con el número exacto de caso (o la guía) y sin nada que identifique al cliente. La llama el servidor, que limita los intentos.
create function public.seguimiento_publico(p_codigo text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (select regexp_replace(app.clave(p_codigo), '^awb', '') as v),
  hit as (select c.number, c.equipment_id from public.cases c, k
    where length(k.v) >= 6 and c.type <> 'insumos' and (app.clave(c.number) = k.v or (c.waybill <> '' and regexp_replace(app.clave(c.waybill), '^awb', '') = k.v)) limit 1)
  select jsonb_build_object(
    'cases', app.casos_para_cliente(array[hit.number]) #- '{0,description}' #- '{0,resolution}' #- '{0,contact_schedule}',
    'case_events', app.eventos_para_cliente(array[hit.number]),
    'equipments', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'client_id', e.client_id, 'model', e.model, 'photo_key', e.photo_key)), '[]') from public.equipments e where e.id = hit.equipment_id))
  from hit
$$;

-- ---------------------------------------------------------------- Descarga de un archivo
-- Dice dónde está guardado solo si esa persona puede verlo. Con eso el servidor arma un enlace que vence.
create function public.adjunto_visible(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ruta', a.storage_path, 'tipo', a.kind, 'mime', a.mime_type, 'nombre', case when app.mi_rol() = 'fabrica' then a.case_number || '_evidencia' else a.name end)
  from public.case_attachments a join public.cases c on c.number = a.case_number
  where a.id = p_id and case app.mi_rol()
    when 'coordinacion' then true
    when 'admin_general' then true
    when 'tecnico' then c.technician_id = (select auth.uid())
    when 'cliente' then a.visible_to_client and c.client_id = app.mi_empresa()
    when 'fabrica' then a.visible_to_factory and a.kind <> 'pdf' and c.factory_referred_at is not null
    else false end
$$;

revoke execute on function public.mi_sesion(), public.ultimo_cambio(), public.portal_ricser(), public.historial_ricser(text, uuid, uuid), public.auditoria_tecnica(text, integer), public.cambios_ricser(bigint),
  public.portal_tecnico(), public.portal_cliente(), public.portal_fabrica(), public.seguimiento_publico(text), public.adjunto_visible(uuid) from public, anon, authenticated;
grant execute on function public.mi_sesion(), public.ultimo_cambio(), public.portal_ricser(), public.historial_ricser(text, uuid, uuid), public.auditoria_tecnica(text, integer), public.cambios_ricser(bigint),
  public.portal_tecnico(), public.portal_cliente(), public.portal_fabrica(), public.adjunto_visible(uuid) to authenticated;
grant execute on function public.seguimiento_publico(text) to service_role;
grant execute on function app.filas_de_casos(text[], text[]) to authenticated;
