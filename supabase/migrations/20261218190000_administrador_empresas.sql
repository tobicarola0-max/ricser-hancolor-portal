-- El Administrador General puede cargar una empresa nueva al darle acceso a un cliente: la empresa, su contacto y su CUIT.
-- Solo agrega: modificar clientes, equipos y casos sigue siendo de Coordinación. Es la misma función de antes con esa parte sumada.
create or replace function app.verificar_escritura(p public.profiles, p_tabla text, p_op text, p_id text, p_fila jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_caso text := coalesce(p_fila ->> 'case_number', case when p_tabla = 'cases' then p_id end);
  v_columnas text[] := array(select jsonb_object_keys(p_fila));
  v_ok boolean := false;
begin
  if p.role = 'coordinacion' then
    v_ok := p_tabla = any (array['clients', 'client_contacts', 'client_billing_entities', 'equipments', 'equipment_charges', 'cases', 'case_events', 'case_messages', 'case_observations',
      'case_attachments', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders'])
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
      when 'cases' then p_fila ->> 'type' = 'repuesto' and p_fila ->> 'channel' = 'tecnico' and p_fila ->> 'status' = 'nuevo'
        and exists (select 1 from public.cases o where o.number = p_fila ->> 'origin_case' and o.technician_id = p.id and o.client_id = (p_fila ->> 'client_id')::uuid)
      when 'case_events' then app.caso_al_alcance(p, v_caso)
      when 'case_observations' then app.caso_al_alcance(p, v_caso)
      when 'case_attachments' then app.caso_al_alcance(p, v_caso) and not coalesce((p_fila ->> 'visible_to_factory')::boolean, false)
      when 'notifications' then app.caso_al_alcance(p, v_caso)
      else false end;
  elsif p.role = 'tecnico' then
    v_ok := (p_tabla = 'cases' and v_columnas <@ array['status'] and exists (select 1 from public.cases c where c.number = p_id and c.technician_id = p.id))
      or (p_tabla = 'equipments' and v_columnas <@ array['operational_status'] and exists (select 1 from public.cases c where c.equipment_id = p_id::uuid and c.technician_id = p.id));

  elsif p.role = 'fabrica' and p_op = 'insertar' then
    v_ok := app.caso_al_alcance(p, v_caso) and (p_tabla in ('case_events', 'notifications') or (p_tabla = 'case_messages' and p_fila ->> 'channel' = 'fabrica'));
  elsif p.role = 'fabrica' then
    v_ok := (p_tabla = 'cases' and app.caso_al_alcance(p, p_id) and v_columnas <@ array['status', 'factory_resolution', 'factory_response', 'factory_responded_at', 'order_number', 'waybill', 'carrier',
        'shipping_origin', 'dispatched_at', 'eta', 'received_at', 'client_notice'])
      or (p_tabla = 'communications' and v_columnas <@ array['is_read'] and exists (select 1 from public.communications w where w.id = p_id::uuid and w.audience = 'fabrica'));
  end if;
  if v_ok is not true then
    raise exception 'Tu usuario no tiene permiso para hacer este cambio.' using errcode = '42501';
  end if;
end $$;
