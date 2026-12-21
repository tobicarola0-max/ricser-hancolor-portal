-- Historial con respaldo legal: registro automático de cada cambio y prohibición de borrar.

-- Quién está haciendo el cambio: la sesión del usuario o, si escribe el servidor, la persona en cuyo nombre lo hace.
create function app.actor() returns uuid
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('app.actor', true), '')::uuid, auth.uid())
$$;

-- ---------------------------------------------------------------- Registro automático
create function app.auditar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := app.actor();
  v_perfil record;
  v_antes jsonb;
  v_despues jsonb;
  v_fila jsonb := to_jsonb(new);
  v_accion text := 'alta';
begin
  if tg_op = 'UPDATE' then
    -- Solo las columnas que cambiaron. Leer un aviso o escribir un borrador no es un cambio de datos.
    select jsonb_object_agg(k, to_jsonb(old) -> k), jsonb_object_agg(k, v_fila -> k) into v_antes, v_despues
    from jsonb_object_keys(v_fila) k
    where to_jsonb(old) -> k is distinct from v_fila -> k
      and k not in ('updated_at', 'version', 'is_read', 'workshop_draft', 'last_activity_at');
    if v_despues is null then return null; end if;
    v_accion := case when v_despues ? 'status' then 'cambio_de_estado' else 'edicion' end;
  else
    v_despues := v_fila - 'workshop_draft';
    if tg_table_name = 'case_attachments' then v_accion := 'adjunto'; end if;
  end if;
  select p.full_name, p.role::text as role into v_perfil from public.profiles p where p.id = v_actor;
  insert into public.audit_logs (source, user_id, user_name, user_role, action, table_name, record_id, case_number, client_id, equipment_id, old_data, new_data)
  values ('automatico', v_actor, coalesce(v_perfil.full_name, 'Sistema'), coalesce(v_perfil.role, 'sistema'), v_accion, tg_table_name,
    coalesce(v_fila ->> 'id', v_fila ->> 'number', ''),
    coalesce(v_fila ->> 'case_number', case when tg_table_name = 'cases' then v_fila ->> 'number' end),
    coalesce((v_fila ->> 'client_id')::uuid, case when tg_table_name = 'clients' then (v_fila ->> 'id')::uuid end),
    coalesce((v_fila ->> 'equipment_id')::uuid, case when tg_table_name = 'equipments' then (v_fila ->> 'id')::uuid end),
    v_antes, v_despues);
  return null;
end $$;

-- ---------------------------------------------------------------- Nada se borra ni se reescribe
create function app.no_se_borra() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'En el portal de Ricser no se borra nada: % es parte del historial.', tg_table_name using errcode = '42501';
end $$;
create function app.no_se_reescribe() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Este registro no se puede modificar: % es parte del historial.', tg_table_name using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['clients', 'profiles', 'client_contacts', 'client_billing_entities', 'equipments', 'cases', 'case_events', 'case_messages',
    'case_observations', 'case_attachments', 'equipment_charges', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders', 'audit_logs']
  loop
    execute format('create trigger no_se_borra before delete on public.%I for each statement execute function app.no_se_borra()', t);
    execute format('create trigger no_se_vacia before truncate on public.%I for each statement execute function app.no_se_borra()', t);
  end loop;
  foreach t in array array['clients', 'profiles', 'client_contacts', 'client_billing_entities', 'equipments', 'cases', 'case_messages',
    'case_observations', 'case_attachments', 'equipment_charges', 'communications', 'after_hours_inquiries', 'stock_items', 'stock_orders']
  loop
    execute format('create trigger auditar after insert or update on public.%I for each row execute function app.auditar()', t);
  end loop;
  -- Lo que se dijo, se cobró o se registró queda como fue escrito.
  foreach t in array array['audit_logs', 'case_events', 'case_messages', 'case_observations', 'equipment_charges']
  loop
    execute format('create trigger no_se_reescribe before update on public.%I for each row execute function app.no_se_reescribe()', t);
  end loop;
end $$;

-- La fecha de grabación la pone siempre la base, aunque el dato se cargue con otra.
create function app.fechar_historial() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_at := clock_timestamp();
  return new;
end $$;
create trigger fechar before insert on public.audit_logs for each row execute function app.fechar_historial();

-- Un archivo cambia solo para compartirlo: ni el nombre, ni el contenido, ni quién lo subió.
create function app.adjunto_solo_se_comparte() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - array['visible_to_client', 'visible_to_factory', 'updated_at', 'version']) is distinct from
     (to_jsonb(old) - array['visible_to_client', 'visible_to_factory', 'updated_at', 'version']) then
    raise exception 'Un archivo cargado no se puede cambiar.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger solo_se_comparte before update on public.case_attachments for each row execute function app.adjunto_solo_se_comparte();

-- ---------------------------------------------------------------- Numeración automática
create function app.siguiente_numero(p_tipo text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_anio integer := extract(year from now() at time zone 'America/Argentina/Buenos_Aires');
  v_n integer;
begin
  insert into public.counters as k (kind, year, last) values (p_tipo, v_anio, 1)
  on conflict (kind, year) do update set last = k.last + 1
  returning last into v_n;
  return format('%s-%s-%s', case p_tipo when 'caso' then 'CASO' when 'pedido' then 'PED' else 'PRE' end, v_anio, lpad(v_n::text, 4, '0'));
end $$;
create function app.numerar_caso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.number is null then new.number := app.siguiente_numero('caso'); end if;
  return new;
end $$;
create trigger a_numerar before insert on public.cases for each row execute function app.numerar_caso();

-- ---------------------------------------------------------------- Importancia: prioridad del cliente + urgencia
create function app.puntaje(p_clase text, p_urgencia text) returns smallint
language sql immutable set search_path = '' as $$
  select ((case when p_clase = 'prioridad' then 2 else 0 end) + (case p_urgencia when 'alta' then 2 when 'media' then 1 else 0 end))::smallint
$$;
create function app.calcular_importancia() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.importance := app.puntaje((select c.crm_class from public.clients c where c.id = new.client_id), new.urgency);
  return new;
end $$;
create trigger b_importancia before insert or update of urgency, client_id on public.cases for each row execute function app.calcular_importancia();
create function app.reordenar_por_clase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cases set importance = app.puntaje(new.crm_class, urgency) where client_id = new.id and status <> 'cerrado';
  return null;
end $$;
create trigger reordenar after update of crm_class on public.clients for each row when (old.crm_class is distinct from new.crm_class) execute function app.reordenar_por_clase();

-- ---------------------------------------------------------------- Coherencia entre personas
create function app.revisar_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.coordinator_id is not null and not exists (select 1 from public.profiles p where p.id = new.coordinator_id and p.role = 'coordinacion') then
    raise exception 'Un técnico solo puede depender de alguien de Coordinación.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger revisar before insert or update of coordinator_id, role on public.profiles for each row execute function app.revisar_perfil();

-- El acceso al portal de un contacto es siempre de su misma empresa.
create function app.revisar_contacto() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_id is not null and not exists (select 1 from public.profiles p where p.id = new.profile_id and p.client_id = new.client_id) then
    raise exception 'Esa cuenta es de otra empresa.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger revisar before insert or update of profile_id, client_id on public.client_contacts for each row execute function app.revisar_contacto();
