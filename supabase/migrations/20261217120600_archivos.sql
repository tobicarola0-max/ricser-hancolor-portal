-- Fotos, videos y PDF. El bucket es privado: se sube con un enlace firmado que arma el servidor y va directo del navegador
-- a Supabase (no pasa por Vercel, que corta en 4,5 MB), y se abre con otro enlace que vence a la hora.
-- 50 MB es el máximo del plan gratuito de Supabase. Con el plan Pro se puede subir: acá y en Storage → Settings.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencia', 'evidencia', false, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- A propósito no hay ninguna política sobre storage.objects: con la sesión de un usuario no se puede listar, leer, pisar ni borrar
-- un archivo. Todo pasa por los enlaces firmados, que el servidor arma después de revisar el permiso (función adjunto_visible).

-- ---------------------------------------------------------------- Control final
-- Si una función quedó abierta para quien no inició sesión, la migración falla acá y no en producción.
do $$
declare v_abiertas text;
begin
  select string_agg(p.proname, ', ') into v_abiertas
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
    and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e');
  if v_abiertas is not null then raise exception 'Funciones abiertas sin sesión: %', v_abiertas; end if;
  select string_agg(c.relname, ', ') into v_abiertas
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if v_abiertas is not null then raise exception 'Tablas sin RLS: %', v_abiertas; end if;
end $$;
