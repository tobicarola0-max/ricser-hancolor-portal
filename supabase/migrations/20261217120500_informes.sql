-- Informes del Administrador General, calculados en el momento sobre los casos reales.
-- Si los pide otra persona, la base los rechaza aunque llame a la función directo.
-- Definiciones (a validar con Ricser):
--  · Efectividad de un técnico: visitas y remotos resueltos en la primera intervención.
--  · Efectividad de Coordinación y general: casos cerrados completos dentro del plazo de cada tipo.
--  · Respuesta de Coordinación: horas de atención (lunes a viernes de 9 a 18) desde que entra un pedido hasta la primera acción.

-- Plazo objetivo en días corridos. Es el mismo que usa la pantalla (PLAZOS, en portal/reglas.js).
create function app.plazo(p_tipo text, p_urgencia text) returns integer
language sql immutable set search_path = '' as $$
  select case p_tipo when 'remoto' then 3 when 'visita' then case when p_urgencia = 'alta' then 2 else 7 end when 'repuesto' then 20 when 'insumos' then 5 else 10 end
$$;

-- Minutos dentro del horario de atención entre dos momentos
create function app.minutos_habiles(p_desde timestamptz, p_hasta timestamptz) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(sum(greatest(0, extract(epoch from least(x.fin, d + interval '18 hours') - greatest(x.ini, d + interval '9 hours')))) / 60, 0)
  from (select p_desde at time zone 'America/Argentina/Buenos_Aires' as ini, p_hasta at time zone 'America/Argentina/Buenos_Aires' as fin) x,
    generate_series(date_trunc('day', x.ini), date_trunc('day', x.fin), interval '1 day') d
  where extract(isodow from d) <= 5 and p_hasta > p_desde
$$;

create function app.mes(p_fecha timestamptz) returns text
language sql immutable set search_path = '' as $$ select to_char(p_fecha at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM') $$;
create function app.porcentaje(p_parte bigint, p_total bigint) returns integer
language sql immutable set search_path = '' as $$ select case when p_total > 0 then round(p_parte * 100.0 / p_total)::integer end $$;

create view app.metricas as
select c.number, c.type, c.status, c.channel, c.urgency, c.coordinator_id, c.technician_id, c.equipment_id, c.piece, c.first_time_fix, c.workshop, c.factory_referred_at, c.factory_resolution, c.factory_responded_at,
  app.mes(c.created_at) as mes_alta, app.mes(c.closed_at) as mes_cierre,
  (extract(epoch from c.closed_at - c.created_at) / 86400)::numeric as dias,
  h.completo, r.respondido,
  case when r.respondido is not null then app.minutos_habiles(c.created_at, r.respondido) / 60 end as horas_respuesta,
  c.closed_at is not null and h.completo and case when coalesce(c.workshop ->> 'prometidoInicial', '') <> ''
    then (c.closed_at at time zone 'America/Argentina/Buenos_Aires')::date <= (c.workshop ->> 'prometidoInicial')::date   -- cuenta la primera fecha prometida
    else extract(epoch from c.closed_at - c.created_at) / 86400 <= app.plazo(c.type, c.urgency) end as en_plazo
from public.cases c
cross join lateral (select exists (select 1 from public.case_events e where e.case_number = c.number
  and e.status = case c.type when 'repuesto' then 'recibido' when 'remoto' then 'realizado' when 'visita' then 'informada' else 'entregado' end) as completo) h
-- Lo cargado por teléfono o recibido en el taller se atiende en el momento: no tiene "primera respuesta".
cross join lateral (select case when c.channel not in ('telefono', 'taller') then least(
  (select min(e.occurred_at) from public.case_events e where e.case_number = c.number and e.actor_role = 'Coordinación' and e.occurred_at >= c.created_at),
  (select min(m.created_at) from public.case_messages m where m.case_number = c.number and m.author_role = 'Coordinación' and m.channel <> 'interno' and m.created_at >= c.created_at)) end as respondido) r;

create function app.informe_tecnico(p_id uuid, p_mes text) returns jsonb
language sql stable security definer set search_path = '' as $$
  -- En el taller cuenta quién hizo la reparación, no quién hizo el diagnóstico.
  with servicios as (select * from app.metricas m where m.mes_cierre = p_mes and m.completo and (
    (m.type in ('visita', 'remoto') and m.technician_id = p_id)
    or (m.type = 'taller' and exists (select 1 from jsonb_array_elements(m.workshop -> 'reparaciones') r where r ->> 'tecnicoId' = p_id::text))))
  select jsonb_build_object('servicios', count(*), 'efectividad', app.porcentaje(count(*) filter (where first_time_fix), count(first_time_fix)), 'dias', avg(dias),
    'horas', (select coalesce(sum((r ->> 'horas')::numeric), 0) from public.cases c, jsonb_array_elements(c.workshop -> 'reparaciones') r where c.type = 'taller' and r ->> 'tecnicoId' = p_id::text and left(r ->> 'fecha', 7) = p_mes),
    'abiertos', (select count(*) from public.cases c where c.technician_id = p_id and c.status <> 'cerrado'))
  from servicios
$$;

create function app.informe_coordinador(p_id uuid, p_mes text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with suyos as (select * from app.metricas m where m.coordinator_id = p_id),
  altas as (select * from suyos where mes_alta = p_mes),
  cierres as (select * from suyos where mes_cierre = p_mes)
  select jsonb_build_object(
    'creados', (select count(*) from altas), 'cerrados', (select count(*) from cierres),
    'respuesta', (select avg(horas_respuesta) from altas),
    'rapidas', (select app.porcentaje(count(*) filter (where horas_respuesta <= 2), count(horas_respuesta)) from altas),
    'efectividad', (select app.porcentaje(count(*) filter (where en_plazo), count(*)) from cierres),
    'abiertos', (select count(*) from suyos where status <> 'cerrado'),
    'sinRespuesta', (select count(*) from suyos where status <> 'cerrado' and channel not in ('telefono', 'taller') and respondido is null),
    'garantias', (select count(*) from suyos where status <> 'cerrado' and factory_referred_at is not null),
    'visitas', (select count(*) from cierres where type = 'visita' and completo),
    'porTipo', (select jsonb_agg(jsonb_build_array(t.k, (select count(*) from altas a where a.type = t.k), (select count(*) from cierres x where x.type = t.k)) order by t.orden)
      from (values ('repuesto', 1), ('remoto', 2), ('visita', 3), ('insumos', 4), ('taller', 5)) t (k, orden)))
$$;

-- Piezas que se repiten en un mismo modelo: 3 o más en el mes, dos meses seguidos, o con el equipo detenido.
create function app.informe_fallas(p_mes text, p_anterior text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with f as (select m.piece, e.model, m.mes_alta, e.batch, m.urgency from app.metricas m join public.equipments e on e.id = m.equipment_id where m.type = 'repuesto' and m.mes_alta in (p_mes, p_anterior)),
  g as (select piece, model, count(*) filter (where mes_alta = p_mes) as n, count(*) filter (where mes_alta = p_anterior) as np, count(*) filter (where mes_alta = p_mes and urgency = 'alta') as criticas,
    coalesce(jsonb_agg(distinct batch) filter (where mes_alta = p_mes and batch <> ''), '[]') as lotes from f group by piece, model),
  h as (select *, array_remove(array[case when n >= 3 then 'Recurrente' end, case when n >= 2 and np >= 2 then 'Se repite dos meses seguidos' end, case when criticas > 0 then 'Crítica: equipo detenido' end], null) as etiquetas from g where n > 0)
  select coalesce(jsonb_agg(jsonb_build_object('pieza', piece, 'modelo', model, 'n', n, 'np', np, 'criticas', criticas, 'lotes', lotes, 'etiquetas', etiquetas) order by n desc, np desc, piece, model), '[]') from h where cardinality(etiquetas) > 0
$$;

create function app.informe_global(p_mes text, p_anterior text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with cierres as (select * from app.metricas where mes_cierre = p_mes)
  select jsonb_build_object(
    'efectividad', (select app.porcentaje(count(*) filter (where en_plazo), count(*)) from cierres),
    'primeraVez', (select app.porcentaje(count(*) filter (where first_time_fix), count(first_time_fix)) from cierres where type in ('visita', 'remoto', 'taller') and completo),
    'respuesta', (select avg(horas_respuesta) from app.metricas where mes_alta = p_mes),
    'resolucion', (select avg(dias) from cierres),
    'rechazo', (select app.porcentaje(count(*) filter (where factory_resolution = 'rechazada'), count(*)) from app.metricas where app.mes(factory_responded_at) = p_mes),
    'recurrentes', jsonb_array_length(app.informe_fallas(p_mes, p_anterior)),
    'cerrados', (select count(*) from cierres))
$$;

create function public.informe_gestion(p_mes text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_previo text;
  v_tras text;
begin
  if app.mi_rol() is distinct from 'admin_general' then
    raise exception 'Estos informes son solo del Administrador General.' using errcode = '42501';
  end if;
  if p_mes !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'Mes inválido.' using errcode = 'P0001'; end if;
  v_previo := to_char((p_mes || '-01')::date - interval '1 month', 'YYYY-MM');
  v_tras := to_char((p_mes || '-01')::date - interval '2 months', 'YYYY-MM');
  return jsonb_build_object('mes', p_mes, 'anterior', v_previo, 'calculado', now(),
    'tecnicos', (select coalesce(jsonb_object_agg(p.id, jsonb_build_object('a', app.informe_tecnico(p.id, p_mes), 'b', app.informe_tecnico(p.id, v_previo))), '{}') from public.profiles p where p.role = 'tecnico'),
    'coordinadores', (select coalesce(jsonb_object_agg(p.id, jsonb_build_object('a', app.informe_coordinador(p.id, p_mes), 'b', app.informe_coordinador(p.id, v_previo))), '{}') from public.profiles p where p.role = 'coordinacion'),
    'global', jsonb_build_object('a', app.informe_global(p_mes, v_previo), 'b', app.informe_global(v_previo, v_tras)),
    'fallas', app.informe_fallas(p_mes, v_previo));
end $$;

revoke execute on function public.informe_gestion(text) from public, anon, authenticated;
grant execute on function public.informe_gestion(text) to authenticated;
