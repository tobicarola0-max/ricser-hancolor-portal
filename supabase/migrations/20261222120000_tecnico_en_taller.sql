-- El técnico también ve los equipos del taller que tiene a su cargo: qué dejó el cliente, dónde está, el diagnóstico,
-- los repuestos y las reparaciones. Nunca el presupuesto ni los precios. Es la misma función de antes con esa parte sumada.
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
          'diagnostico', c.workshop -> 'diagnostico', 'trabajo', c.workshop -> 'trabajo', 'sinCargo', c.workshop -> 'sinCargo',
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
    'case_attachments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'case_number', a.case_number, 'name', a.name, 'kind', a.kind, 'size_bytes', a.size_bytes, 'author_name', a.author_name, 'author_role', a.author_role, 'created_at', a.created_at) order by a.created_at), '[]')
      from public.case_attachments a where a.case_number in (select number from mios)))
  where exists (select 1 from yo)
$$;
