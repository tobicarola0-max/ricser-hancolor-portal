-- Portal de Servicio Técnico de Ricser · tablas
-- Todo lo que el portal guarda. Ninguna tabla admite borrado (ver 20261217120100_historial.sql) y todas tienen RLS
-- (ver 20261217120200_permisos.sql). Los valores de estado y tipo son los mismos que usa el código.

-- Funciones internas: este esquema no lo publica la API de Supabase.
create schema if not exists app;

-- Compara textos sin mayúsculas, acentos ni signos: "Gráfica S.A." = "grafica sa"
create function app.clave(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(lower(normalize(coalesce(t, ''), nfd)), '[^a-z0-9]', '', 'g')
$$;
create function app.digitos(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g')
$$;

create type public.app_role as enum ('admin_general', 'coordinacion', 'tecnico', 'fabrica', 'cliente');

-- ---------------------------------------------------------------- Empresas cliente (mini CRM)
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  crm_class text not null default 'normal' check (crm_class in ('prioridad', 'normal')),
  locality text not null default '',
  customer_since date not null default current_date,
  note text not null default '',
  coordinator_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create unique index clients_nombre_unico on public.clients (app.clave(name));

-- ---------------------------------------------------------------- Personas que ingresan al portal
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  role public.app_role not null,
  full_name text not null check (btrim(full_name) <> ''),
  email text not null default '',
  position text not null default '',
  phone text not null default '',
  zone text not null default '',
  active boolean not null default true,
  client_id uuid references public.clients (id),            -- solo usuarios de una empresa cliente
  coordinator_id uuid references public.profiles (id),      -- de qué coordinador depende cada técnico
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  constraint cliente_con_empresa check ((role = 'cliente') = (client_id is not null)),
  constraint coordinador_de_tecnico check (coordinator_id is null or role = 'tecnico')
);
create index profiles_por_empresa on public.profiles (client_id) where client_id is not null;
create index profiles_por_coordinador on public.profiles (coordinator_id) where coordinator_id is not null;
alter table public.clients add constraint clients_coordinator_fk foreign key (coordinator_id) references public.profiles (id);
create index clients_por_coordinador on public.clients (coordinator_id);

-- Contactos de cada empresa. Si uno tiene cuenta para ingresar, profile_id dice cuál es.
create table public.client_contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  profile_id uuid unique references public.profiles (id),
  full_name text not null check (btrim(full_name) <> ''),
  position text not null default 'Contacto',
  phone text not null default '',
  email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (client_id, id)
);

-- Doble facturación: una empresa puede tener varias razones sociales y una es la principal.
create table public.client_billing_entities (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  legal_name text not null check (btrim(legal_name) <> ''),
  cuit text not null check (length(app.digitos(cuit)) = 11),
  tax_condition text not null default 'Responsable inscripto',
  address text not null default '',
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (client_id, id),
  -- Se revisa al terminar la operación: cambiar la principal toca dos filas.
  constraint razon_principal_unica exclude using btree (client_id with =) where (is_primary) deferrable initially deferred
);
create unique index razon_cuit_unico on public.client_billing_entities (app.digitos(cuit));

-- ---------------------------------------------------------------- Equipos
create table public.equipments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  billing_entity_id uuid,
  contact_id uuid,
  model text not null check (btrim(model) <> ''),
  photo_key text not null default '',
  serial text not null check (btrim(serial) <> ''),
  batch text not null default '',
  address text not null check (btrim(address) <> ''),       -- dirección propia de cada equipo
  locality text not null check (btrim(locality) <> ''),
  installed_on date,
  warranty_until date,
  usage_hours numeric(10, 1) not null default 0 check (usage_hours >= 0),
  head_installed_on date,
  operational_status text not null default 'operativo' check (operational_status in ('operativo', 'con-fallas', 'detenido')),
  installation_data jsonb not null default '{}',
  activation_codes jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (client_id, id),
  foreign key (client_id, billing_entity_id) references public.client_billing_entities (client_id, id),
  foreign key (client_id, contact_id) references public.client_contacts (client_id, id)
);
create unique index equipments_serie_unica on public.equipments (app.clave(serial));

-- ---------------------------------------------------------------- Casos
create table public.cases (
  number text primary key check (number ~ '^CASO-[0-9]{4}-[0-9]{4,}$'),
  type text not null check (type in ('repuesto', 'remoto', 'visita', 'insumos', 'taller')),
  status text not null default 'nuevo',
  urgency text not null default 'media' check (urgency in ('alta', 'media', 'baja')),
  importance smallint not null default 0,                    -- prioridad del cliente + urgencia: lo calcula la base
  channel text not null default 'portal' check (channel in ('portal', 'telefono', 'tecnico', 'taller')),
  off_hours boolean not null default false,
  client_id uuid not null references public.clients (id),
  contact_id uuid not null,
  equipment_id uuid,
  billing_entity_id uuid,
  coordinator_id uuid references public.profiles (id),
  technician_id uuid references public.profiles (id),
  origin_case text references public.cases (number),
  subtype text not null default '',
  equipment_state text not null default '' check (equipment_state in ('', 'detenido', 'con-fallas', 'preventivo')),
  piece text not null default '',
  description text not null default '',
  items jsonb not null default '[]',
  contact_schedule jsonb,
  coverage text not null default '' check (coverage in ('', 'garantia', 'cargo')),
  scheduled_at timestamptz,
  -- Reclamo a HanColor
  factory_referred_at timestamptz,
  factory_description text not null default '',
  factory_resolution text check (factory_resolution in ('pendiente', 'aprobada', 'rechazada')),
  factory_response text not null default '',
  factory_responded_at timestamptz,
  -- Envío (waybill es la guía aérea cuando despacha HanColor)
  order_number text not null default '',
  waybill text not null default '',
  carrier text not null default '',
  shipping_origin text not null default '' check (shipping_origin in ('', 'HanColor', 'Ricser')),
  dispatched_at timestamptz,
  eta date,
  received_at timestamptz,
  -- Solo Ricser
  cost numeric(12, 2) not null default 0 check (cost >= 0),
  price numeric(12, 2) not null default 0 check (price >= 0),
  client_notice jsonb,                                       -- novedad que falta avisarle al cliente
  reminder_at timestamptz,                                   -- próximo recordatorio: antes de esa fecha no se avisa
  last_reminder_at timestamptz,
  first_time_fix boolean,
  resolution text not null default '',
  closed_at timestamptz,
  workshop jsonb,                                            -- ingreso, repuestos, presupuestos y reparaciones del taller
  workshop_draft jsonb,                                      -- presupuesto que se está escribiendo: no es historial
  created_by uuid references public.profiles (id),
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  foreign key (client_id, contact_id) references public.client_contacts (client_id, id),
  foreign key (client_id, equipment_id) references public.equipments (client_id, id),
  foreign key (client_id, billing_entity_id) references public.client_billing_entities (client_id, id),
  constraint estado_del_tipo check (
    (type = 'repuesto' and status in ('nuevo', 'revision', 'fabrica', 'aprobado', 'rechazado', 'despachado', 'recibido', 'cerrado'))
    or (type = 'remoto' and status in ('nuevo', 'agendado', 'realizado', 'cerrado'))
    or (type = 'visita' and status in ('nuevo', 'asignada', 'en_sitio', 'informada', 'cerrado'))
    or (type = 'insumos' and status in ('nuevo', 'preparacion', 'despachado', 'entregado', 'cerrado'))
    or (type = 'taller' and status in ('ingresado', 'diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba', 'listo', 'entregado', 'cerrado'))),
  constraint cerrado_con_fecha check ((status = 'cerrado') = (closed_at is not null)),
  constraint taller_con_ficha check ((type = 'taller') = (workshop is not null))
);
create index cases_por_cliente on public.cases (client_id);
create index cases_por_equipo on public.cases (equipment_id);
create index cases_por_tecnico on public.cases (technician_id) where technician_id is not null;
create index cases_abiertos on public.cases (coordinator_id, importance desc) where status <> 'cerrado';
create index cases_por_alta on public.cases (created_at);
create index cases_por_cierre on public.cases (closed_at) where closed_at is not null;
create index cases_por_origen on public.cases (origin_case) where origin_case is not null;
create unique index cases_guia_unica on public.cases (app.clave(waybill)) where waybill <> '';
-- Un equipo no puede estar dos veces en el taller
create unique index cases_un_ingreso_por_equipo on public.cases (equipment_id) where type = 'taller' and status <> 'cerrado';

create table public.case_events (
  id bigint generated always as identity primary key,
  case_number text not null references public.cases (number),
  status text not null,
  actor_id uuid references public.profiles (id),
  actor_name text not null default '',
  actor_role text not null default '',
  occurred_at timestamptz not null default now()
);
create index case_events_por_caso on public.case_events (case_number, id);

create table public.case_messages (
  id uuid primary key default gen_random_uuid(),
  case_number text not null references public.cases (number),
  channel text not null check (channel in ('cliente', 'interno', 'fabrica')),
  via text not null default 'portal' check (via in ('portal', 'whatsapp')),
  author_id uuid references public.profiles (id),
  author_name text not null default '',
  author_role text not null default '',
  contact_id uuid references public.client_contacts (id),
  off_hours boolean not null default false,
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now()
);
create index case_messages_por_caso on public.case_messages (case_number, created_at);

create table public.case_observations (
  id uuid primary key default gen_random_uuid(),
  case_number text not null references public.cases (number),
  author_id uuid references public.profiles (id),
  author_name text not null default '',
  body text not null check (btrim(body) <> ''),
  created_at timestamptz not null default now()
);
create index case_observations_por_caso on public.case_observations (case_number, created_at);

-- Archivos: acá va la referencia; el contenido está en Supabase Storage (bucket "evidencia").
create table public.case_attachments (
  id uuid primary key default gen_random_uuid(),
  case_number text not null references public.cases (number),
  name text not null,
  kind text not null check (kind in ('foto', 'video', 'pdf')),
  mime_type text not null default '',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  storage_path text not null unique,
  uploaded_by uuid references public.profiles (id),
  author_name text not null default '',
  author_role text not null default '',
  visible_to_client boolean not null default false,
  visible_to_factory boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  constraint pdf_nunca_a_fabrica check (not (kind = 'pdf' and visible_to_factory))
);
create index case_attachments_por_caso on public.case_attachments (case_number, created_at);

-- Permiso de subida de un archivo: se pide antes de subirlo y se usa una sola vez al guardarlo en un caso.
create table public.upload_tickets (
  id uuid primary key default gen_random_uuid(),
  storage_path text not null unique,
  uploaded_by uuid not null references public.profiles (id),
  name text not null,
  kind text not null check (kind in ('foto', 'video', 'pdf')),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  used_at timestamptz
);

-- ---------------------------------------------------------------- Cobros, avisos y consultas
create table public.equipment_charges (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipments (id),
  case_number text references public.cases (number),
  billing_entity_id uuid references public.client_billing_entities (id),
  concept text not null check (btrim(concept) <> ''),
  amount numeric(12, 2) not null check (amount > 0),
  status text not null default 'Pendiente' check (status in ('Pendiente', 'Cobrado')),
  receipt text not null default '',
  created_at timestamptz not null default now()
);
create index equipment_charges_por_equipo on public.equipment_charges (equipment_id);

-- Mails a HanColor y avisos por WhatsApp (a clientes y al grupo con la fábrica).
create table public.communications (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('mail', 'whatsapp')),
  audience text not null check (audience in ('cliente', 'fabrica', 'grupo-fabrica')),
  recipient text not null default '',
  contact_id uuid references public.client_contacts (id),
  subject text not null default '',
  body text not null default '',
  case_number text references public.cases (number),
  author_name text not null default '',
  is_read boolean not null default false,
  status text not null default 'enviado' check (status in ('pendiente', 'enviado', 'simulado', 'programado', 'error')),
  send_from timestamptz,
  sent_at timestamptz,
  error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create index communications_por_fecha on public.communications (created_at desc);
create index communications_por_caso on public.communications (case_number);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  case_number text references public.cases (number),
  client_id uuid references public.clients (id),
  coordinator_id uuid references public.profiles (id),
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create index notifications_sin_leer on public.notifications (coordinator_id, created_at desc) where not is_read;

create table public.after_hours_inquiries (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id),
  contact_id uuid not null references public.client_contacts (id),
  body text not null check (btrim(body) <> ''),
  status text not null default 'pendiente' check (status in ('pendiente', 'atendida')),
  answer text not null default '',
  answered_by text not null default '',
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create index after_hours_pendientes on public.after_hours_inquiries (created_at) where status = 'pendiente';

-- ---------------------------------------------------------------- Depósito de repuestos del taller
create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  part text not null check (btrim(part) <> ''),
  models jsonb not null default '[]',                        -- vacío: sirve para todos los modelos
  quantity integer not null default 0 check (quantity >= 0),
  min_quantity integer not null default 0 check (min_quantity >= 0),
  location text not null default 'Sin ubicar',
  price numeric(12, 2) not null default 0 check (price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create table public.stock_orders (
  id uuid primary key default gen_random_uuid(),
  stock_item_id uuid not null references public.stock_items (id),
  quantity integer not null check (quantity > 0),
  supplier text not null,
  eta date,
  status text not null default 'pedido' check (status in ('pedido', 'recibido')),
  ordered_by text not null default '',
  received_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);

-- ---------------------------------------------------------------- Numeración, historial y límites
-- Último número usado por año: CASO-2026-0001, PED-2026-0001 y PRE-2026-0001.
create table public.counters (
  kind text not null check (kind in ('caso', 'pedido', 'presupuesto')),
  year integer not null,
  last integer not null default 0 check (last >= 0),
  primary key (kind, year)
);

-- Historial inalterable. source = 'automatico': lo escribe un trigger con el antes y el después de cada fila.
-- source = 'accion': la acción en palabras, como se lee en la pantalla Historial.
create table public.audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(), -- cuándo se grabó: lo pone siempre la base
  occurred_at timestamptz not null default now(),            -- cuándo pasó: solo difiere en datos cargados con historia
  source text not null default 'automatico' check (source in ('automatico', 'accion')),
  user_id uuid,
  user_name text not null default '',
  user_role text not null default '',
  action text not null,
  detail text not null default '',
  table_name text not null default '',
  record_id text not null default '',
  case_number text,
  client_id uuid,
  equipment_id uuid,
  old_data jsonb,
  new_data jsonb
);
create index audit_logs_por_caso on public.audit_logs (case_number, id desc) where case_number is not null;
create index audit_logs_por_cliente on public.audit_logs (client_id, id desc) where client_id is not null;
create index audit_logs_por_equipo on public.audit_logs (equipment_id, id desc) where equipment_id is not null;
create index audit_logs_acciones on public.audit_logs (id desc) where source = 'accion';

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (key, window_start)
);
