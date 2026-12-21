-- Una sola puerta para escribir. El servidor corre la regla del negocio y acá se guarda todo junto o nada:
-- se vuelve a verificar quién es, qué puede tocar su rol y que nadie haya cambiado el dato en el medio.
-- Estas funciones solo las puede llamar el servidor (service_role), nunca el navegador.

create function app.nombre_rol(p_rol public.app_role) returns text
language sql immutable set search_path = '' as $$
  select case p_rol when 'coordinacion' then 'Coordinación' when 'tecnico' then 'Técnico' when 'fabrica' then 'Fábrica' when 'cliente' then 'Cliente' else 'Administrador' end
$$;

-- ¿Ese caso es de su empresa, de sus visitas o un reclamo enviado a la fábrica?
create function app.caso_al_alcance(p public.profiles, p_caso text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.role = 'coordinacion' or exists (
    select 1 from public.cases c where c.number = p_caso and case p.role
      when 'cliente' then c.client_id = p.client_id
      when 'tecnico' then c.technician_id = p.id or exists (select 1 from public.cases o where o.number = c.origin_case and o.technician_id = p.id)
      when 'fabrica' then c.factory_referred_at is not null
      else false end)
$$;

create function app.verificar_escritura(p public.profiles, p_tabla text, p_op text, p_id text, p_fila jsonb) returns void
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

-- p_cambios: { contadores: [{kind, year, antes, despues}], insertar: [{tabla, fila}], actualizar: [{tabla, id, version, fila}], acciones: [{accion, detalle, caso, cliente, equipo}] }
create function public.aplicar_cambios(p_actor uuid, p_cambios jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_perfil public.profiles%rowtype;
  v jsonb;
  v_tabla text;
  v_fila jsonb;
  v_rol text;
  v_columnas text;
  v_clave text;
  v_n integer;
begin
  select * into v_perfil from public.profiles where id = p_actor;
  if not found or not v_perfil.active then raise exception 'Tu cuenta no está activa.' using errcode = '42501'; end if;
  v_rol := app.nombre_rol(v_perfil.role);
  perform set_config('app.actor', p_actor::text, true);

  -- Si otra persona tomó el número mientras tanto, se reintenta con el siguiente.
  for v in select value from jsonb_array_elements(coalesce(p_cambios -> 'contadores', '[]')) loop
    insert into public.counters as k (kind, year, last) values (v ->> 'kind', (v ->> 'year')::integer, (v ->> 'despues')::integer)
    on conflict (kind, year) do update set last = excluded.last where k.last = (v ->> 'antes')::integer;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'conflicto' using errcode = '40001'; end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_cambios -> 'insertar', '[]')) loop
    v_tabla := v ->> 'tabla';
    v_fila := v -> 'fila';
    perform app.verificar_escritura(v_perfil, v_tabla, 'insertar', null, v_fila);
    -- La firma la pone la base, no quien manda los datos.
    v_fila := v_fila || case v_tabla
      when 'cases' then jsonb_build_object('created_by', p_actor, 'created_by_name', v_perfil.full_name)
      when 'case_events' then jsonb_build_object('actor_id', p_actor, 'actor_name', v_perfil.full_name, 'actor_role', v_rol)
      when 'case_messages' then jsonb_build_object('author_id', p_actor, 'author_name', v_perfil.full_name, 'author_role', v_rol)
      when 'case_observations' then jsonb_build_object('author_id', p_actor, 'author_name', v_perfil.full_name)
      when 'case_attachments' then jsonb_build_object('uploaded_by', p_actor, 'author_name', v_perfil.full_name, 'author_role', v_rol)
      else '{}'::jsonb end;
    if v_tabla = 'case_attachments' then
      -- Solo entra un archivo que esa persona subió de verdad y que todavía no se usó.
      update public.upload_tickets t set used_at = now()
      where t.storage_path = v_fila ->> 'storage_path' and t.uploaded_by = p_actor and t.used_at is null
        and exists (select 1 from storage.objects o where o.bucket_id = 'evidencia' and o.name = t.storage_path);
      get diagnostics v_n = row_count;
      if v_n = 0 then raise exception 'Un archivo no terminó de subirse: volvé a elegirlo.' using errcode = 'P0001'; end if;
    end if;
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_columnas
    from pg_catalog.pg_attribute a
    where a.attrelid = format('public.%I', v_tabla)::regclass and a.attnum > 0 and not a.attisdropped and a.attidentity = '' and v_fila ? a.attname::text
      and a.attname not in ('version', 'created_at', 'updated_at', 'occurred_at', 'importance', 'last_activity_at');
    execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)', v_tabla, v_columnas) using v_fila;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_cambios -> 'actualizar', '[]')) loop
    v_tabla := v ->> 'tabla';
    v_fila := v -> 'fila';
    perform app.verificar_escritura(v_perfil, v_tabla, 'actualizar', v ->> 'id', v_fila);
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_columnas
    from pg_catalog.pg_attribute a
    where a.attrelid = format('public.%I', v_tabla)::regclass and a.attnum > 0 and not a.attisdropped and v_fila ? a.attname::text
      and a.attname not in ('id', 'number', 'client_id', 'version', 'created_at', 'updated_at', 'created_by', 'created_by_name', 'importance');
    if v_columnas is null then continue; end if;
    v_clave := case when v_tabla = 'cases' then 't.number = $2' else 't.id = $2::uuid' end;
    execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)), version = t.version + 1, updated_at = now() where %3$s and t.version = $3', v_tabla, v_columnas, v_clave)
      using v_fila, v ->> 'id', (v ->> 'version')::integer;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'conflicto' using errcode = '40001'; end if;
  end loop;

  -- Lo que pasó, en palabras: es lo que se lee en la pantalla Historial.
  insert into public.audit_logs (source, user_id, user_name, user_role, action, detail, case_number, client_id, equipment_id)
  select 'accion', p_actor, v_perfil.full_name, v_rol, a ->> 'accion', coalesce(a ->> 'detalle', ''), nullif(a ->> 'caso', ''), nullif(a ->> 'cliente', '')::uuid, nullif(a ->> 'equipo', '')::uuid
  from jsonb_array_elements(coalesce(p_cambios -> 'acciones', '[]')) with ordinality as x (a, orden) order by orden;
  update public.cases set last_activity_at = now()
  where number in (select a ->> 'caso' from jsonb_array_elements(coalesce(p_cambios -> 'acciones', '[]')) a);

  set constraints all immediate;
  return jsonb_build_object('ok', true);
end $$;

-- Lo que una regla necesita leer para decidir: el caso, su cliente y lo compartido (personas, depósito, numeración).
-- p: { casos: [], clientes: [], maestros: bool, taller: bool, pieza: texto, avisos: [], consulta: id, comunicacion: id }
create function public.contexto_accion(p jsonb) returns jsonb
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
    'stock_orders', (select coalesce(jsonb_agg(to_jsonb(o)), '[]') from public.stock_orders o where o.status = 'pedido'),
    'counters', (select coalesce(jsonb_object_agg(k.kind, k.last), '{}') from public.counters k where k.year = extract(year from now() at time zone 'America/Argentina/Buenos_Aires')))
  from casos, empresas
$$;

-- ---------------------------------------------------------------- Subida de archivos
-- El servidor anota qué se va a subir y quién; con eso pide a Storage un enlace de subida. El nombre original no va en la ruta.
create function public.pedir_subida(p_actor uuid, p_nombre text, p_tipo text, p_mime text, p_tamano bigint, p_extension text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_ruta text := format('casos/%s/%s.%s', to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY/MM'), v_id, lower(regexp_replace(coalesce(p_extension, ''), '[^a-zA-Z0-9]', '', 'g')));
begin
  if not exists (select 1 from public.profiles where id = p_actor and active and role in ('coordinacion', 'tecnico', 'cliente')) then
    raise exception 'Tu usuario no puede cargar archivos.' using errcode = '42501';
  end if;
  if (select count(*) from public.upload_tickets where uploaded_by = p_actor and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'Subiste muchos archivos seguidos. Esperá unos minutos y seguí.' using errcode = 'P0001';
  end if;
  insert into public.upload_tickets (id, storage_path, uploaded_by, name, kind, mime_type, size_bytes) values (v_id, v_ruta, p_actor, left(p_nombre, 200), p_tipo, p_mime, p_tamano);
  return jsonb_build_object('id', v_id, 'ruta', v_ruta);
end $$;

-- Los archivos que esa persona ya subió y todavía no usó, con el peso real que informa Storage.
create function public.leer_subidas(p_actor uuid, p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ruta', t.storage_path, 'nombre', t.name, 'tipo', t.kind, 'mime', t.mime_type, 'tamano', coalesce((o.metadata ->> 'size')::bigint, t.size_bytes))), '[]')
  from public.upload_tickets t join storage.objects o on o.bucket_id = 'evidencia' and o.name = t.storage_path
  where t.uploaded_by = p_actor and t.used_at is null and t.id = any (p_ids)
$$;

-- ---------------------------------------------------------------- Límite de intentos (ingreso y seguimiento público)
create function public.permitir(p_clave text, p_maximo integer, p_segundos integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  insert into public.rate_limits as r (key, window_start) values (p_clave, to_timestamp(floor(extract(epoch from now()) / p_segundos) * p_segundos))
  on conflict (key, window_start) do update set hits = r.hits + 1 returning hits into v_n;
  if random() < 0.02 then delete from public.rate_limits where window_start < now() - interval '1 day'; end if;
  return v_n <= p_maximo;
end $$;

-- ---------------------------------------------------------------- Resultado del mail a HanColor
create function public.anotar_envio(p_id uuid, p_estado text, p_error text default '') returns void
language sql security definer set search_path = '' as $$
  update public.communications set status = p_estado, error = left(coalesce(p_error, ''), 300), sent_at = case when p_estado in ('enviado', 'simulado') then now() end, updated_at = now(), version = version + 1
  where id = p_id and channel = 'mail' and p_estado in ('enviado', 'simulado', 'error')
$$;

-- ---------------------------------------------------------------- Cuentas: solo el Administrador General
-- p_datos: role, full_name, email, position, phone, zone, client_id, coordinator_id, active, contact_id
create function public.guardar_cuenta(p_actor uuid, p_id uuid, p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin public.profiles%rowtype;
  v_antes public.profiles%rowtype;
  v_ahora public.profiles%rowtype;
  v_existia boolean;
  v_cambios text[] := '{}';
  v_n integer;
begin
  select * into v_admin from public.profiles where id = p_actor;
  if v_admin.role is distinct from 'admin_general' or not v_admin.active then
    raise exception 'Solo el Administrador General maneja las cuentas.' using errcode = '42501';
  end if;
  perform set_config('app.actor', p_actor::text, true);
  select * into v_antes from public.profiles where id = p_id;
  v_existia := found;
  v_ahora := jsonb_populate_record(v_antes, p_datos - array['id', 'created_at', 'updated_at', 'version', 'contact_id']);
  v_ahora.id := p_id;
  v_ahora.active := coalesce(v_ahora.active, true);
  if v_ahora.role <> 'cliente' then v_ahora.client_id := null; end if;
  if v_ahora.role <> 'tecnico' then v_ahora.coordinator_id := null; end if;

  if v_ahora.role = 'cliente' and v_ahora.client_id is null then raise exception 'Elegí de qué empresa es.' using errcode = 'P0001'; end if;
  if v_ahora.role = 'tecnico' and v_ahora.coordinator_id is null then raise exception 'Elegí de qué coordinador depende.' using errcode = 'P0001'; end if;
  if v_existia and v_antes.role = 'cliente' and (v_ahora.role <> 'cliente' or v_ahora.client_id is distinct from v_antes.client_id) then
    raise exception 'Una cuenta de cliente no se puede pasar a otra empresa ni a otro rol: desactivala y creá una nueva.' using errcode = 'P0001';
  end if;
  if v_existia and p_id = p_actor and (not v_ahora.active or v_ahora.role <> 'admin_general') then
    raise exception 'No podés quitarte el acceso a vos mismo.' using errcode = 'P0001';
  end if;
  -- Nadie deja trabajo huérfano.
  if v_existia and v_antes.role = 'coordinacion' and (not v_ahora.active or v_ahora.role <> 'coordinacion') then
    select (select count(*) from public.clients where coordinator_id = p_id) + (select count(*) from public.profiles where coordinator_id = p_id and active) into v_n;
    if v_n > 0 then raise exception 'Todavía tiene clientes o técnicos a cargo: pasalos a otro coordinador primero.' using errcode = 'P0001'; end if;
  end if;
  if v_existia and v_antes.role = 'tecnico' and (not v_ahora.active or v_ahora.role <> 'tecnico') then
    select count(*) into v_n from public.cases where technician_id = p_id and type in ('visita', 'remoto') and status in ('asignada', 'en_sitio', 'agendado');
    if v_n > 0 then raise exception 'Tiene % visitas o soportes pendientes: Coordinación los tiene que reasignar primero.', v_n using errcode = 'P0001'; end if;
  end if;

  if not v_existia then
    insert into public.profiles (id, role, full_name, email, position, phone, zone, active, client_id, coordinator_id)
    values (p_id, v_ahora.role, btrim(v_ahora.full_name), coalesce(v_ahora.email, ''), coalesce(v_ahora.position, ''), coalesce(v_ahora.phone, ''), coalesce(v_ahora.zone, ''), v_ahora.active, v_ahora.client_id, v_ahora.coordinator_id);
    v_cambios := array['cuenta nueva · ' || app.nombre_rol(v_ahora.role)];
  else
    update public.profiles set role = v_ahora.role, full_name = btrim(v_ahora.full_name), email = coalesce(v_ahora.email, ''), position = coalesce(v_ahora.position, ''), phone = coalesce(v_ahora.phone, ''),
      zone = coalesce(v_ahora.zone, ''), active = v_ahora.active, client_id = v_ahora.client_id, coordinator_id = v_ahora.coordinator_id, updated_at = now(), version = version + 1
    where id = p_id;
    if v_antes.active is distinct from v_ahora.active then v_cambios := v_cambios || case when v_ahora.active then 'activada' else 'desactivada' end; end if;
    if v_antes.role is distinct from v_ahora.role then v_cambios := v_cambios || format('rol: %s → %s', app.nombre_rol(v_antes.role), app.nombre_rol(v_ahora.role)); end if;
    if v_antes.coordinator_id is distinct from v_ahora.coordinator_id then
      v_cambios := v_cambios || format('depende de: %s → %s', coalesce((select full_name from public.profiles where id = v_antes.coordinator_id), '—'), coalesce((select full_name from public.profiles where id = v_ahora.coordinator_id), '—'));
    end if;
    if (v_antes.full_name, v_antes.position, v_antes.phone, v_antes.zone, v_antes.email) is distinct from (btrim(v_ahora.full_name), v_ahora.position, v_ahora.phone, v_ahora.zone, v_ahora.email) then v_cambios := v_cambios || 'datos personales'::text; end if;
  end if;

  -- La persona de una empresa cliente también es un contacto: se enlaza con el que ya estaba o se crea.
  if v_ahora.role = 'cliente' and not v_existia then
    if nullif(p_datos ->> 'contact_id', '') is not null then
      update public.client_contacts set profile_id = p_id, email = v_ahora.email, updated_at = now(), version = version + 1
      where id = (p_datos ->> 'contact_id')::uuid and client_id = v_ahora.client_id and profile_id is null;
      get diagnostics v_n = row_count;
      if v_n = 0 then raise exception 'Ese contacto ya tiene una cuenta o es de otra empresa.' using errcode = 'P0001'; end if;
    else
      insert into public.client_contacts (client_id, profile_id, full_name, position, phone, email)
      values (v_ahora.client_id, p_id, btrim(v_ahora.full_name), coalesce(nullif(v_ahora.position, ''), 'Contacto'), coalesce(v_ahora.phone, ''), coalesce(v_ahora.email, ''));
    end if;
  elsif v_ahora.role = 'cliente' then
    update public.client_contacts set full_name = btrim(v_ahora.full_name), position = coalesce(nullif(v_ahora.position, ''), position), phone = coalesce(v_ahora.phone, ''), email = coalesce(v_ahora.email, ''), updated_at = now(), version = version + 1
    where profile_id = p_id;
  end if;

  if cardinality(v_cambios) > 0 then
    insert into public.audit_logs (source, user_id, user_name, user_role, action, detail, client_id)
    values ('accion', p_actor, v_admin.full_name, 'Administrador', case when v_existia then 'Cambió una cuenta' else 'Creó una cuenta' end, btrim(v_ahora.full_name) || ' · ' || array_to_string(v_cambios, ' · '), v_ahora.client_id);
  end if;
  return jsonb_build_object('id', p_id, 'nueva', not v_existia);
end $$;

revoke execute on function public.aplicar_cambios(uuid, jsonb), public.contexto_accion(jsonb), public.pedir_subida(uuid, text, text, text, bigint, text), public.leer_subidas(uuid, uuid[]),
  public.permitir(text, integer, integer), public.anotar_envio(uuid, text, text), public.guardar_cuenta(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.aplicar_cambios(uuid, jsonb), public.contexto_accion(jsonb), public.pedir_subida(uuid, text, text, text, bigint, text), public.leer_subidas(uuid, uuid[]),
  public.permitir(text, integer, integer), public.anotar_envio(uuid, text, text), public.guardar_cuenta(uuid, uuid, jsonb) to service_role;
