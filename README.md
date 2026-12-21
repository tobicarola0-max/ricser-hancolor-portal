# Portal de Servicio Técnico de Ricser

Next.js (App Router) en Vercel + Supabase (PostgreSQL, Auth y Storage). Cada persona entra con su cuenta y ve solo lo suyo.

| Dónde | Qué hay |
|---|---|
| `app/`, `componentes/`, `proxy.ts` | Páginas, API y middleware (en Next 16 el archivo se llama `proxy.ts`) |
| `servidor/` | Sesión, permisos por rol, acciones, mail a HanColor, cuentas y lectura de datos |
| `portal/` | Reglas del negocio (`reglas.js`, corren en el servidor) y pantallas |
| `supabase/migrations/` | Tablas, RLS, vista de HanColor, historial, informes y bucket de archivos |
| `scripts/` | `migrar.ts` (tablas) y `seed.ts` (datos de prueba) |
| `tests/` | Pruebas. `tests/local/` imita a Supabase sobre un Postgres real, para probar sin cuenta |

## Cómo se protege

1. **Middleware:** sin sesión, a la entrada; con sesión, solo al espacio de su rol.
2. **Servidor:** cada acción tiene una lista de roles (`servidor/permisos.ts`) y revisa que el caso sea de esa persona.
3. **Base:** RLS en todas las tablas. Nadie escribe directo: todo entra por `aplicar_cambios`, que vuelve a controlar rol y alcance.
   Clientes, técnicos y HanColor no leen ninguna tabla, solo funciones y vistas con columnas elegidas.
4. **Nada se borra:** no hay políticas de DELETE ni botones, y unos triggers lo impiden incluso con la clave del servidor.
5. **HanColor:** lee solo las vistas `factory_*`. Las fotos y los videos se suben sin la ubicación GPS.

## Probarlo en esta computadora, sin Supabase

```powershell
npm install
npm run local
```

Abre http://localhost:3000 como arranca el portal real, con el equipo cargado y sin clientes, y muestra en la terminal las cuentas y la
clave, la misma para todas (también quedan en `.local/credenciales.txt`). Para las pruebas: `npm run build` y `npm test` (ver `tests/README.md`).

## A confirmar con Ricser

Horario de atención y feriados; plazos por tipo de caso; valor de la hora de taller (USD 25) y condiciones del presupuesto;
repuestos que cambia el cliente; piezas, mínimos y precios del depósito; jornada de HanColor; títulos del Excel de Nexa.
El portal de HanColor está en español y con hora argentina.

---

# Guía para publicarlo

**Antes de empezar:** el proyecto actual de Vercel (`ricser-hancolor-portal`) ya tiene conectada otra base, Neon, la del sitio
anterior, con los mismos nombres de variables que usa Supabase. Por eso la guía crea un **proyecto nuevo** y no toca el viejo.

### 1. Proyecto en Vercel

```powershell
vercel link
```
Elegí "crear un proyecto nuevo", por ejemplo `ricser-portal`.

### 2. Supabase desde Vercel

En el proyecto nuevo: **Storage → Create Database → Supabase**. Región **São Paulo** (la misma que usa `vercel.json`). Conectala a
Production, Preview y Development. Crea sola las variables: verás `SUPABASE_SECRET_KEY` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, los
nombres nuevos de `SUPABASE_SERVICE_ROLE_KEY` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`. El portal acepta los dos.

### 3. Tablas y cuentas del equipo

```powershell
vercel env pull .env.local
npm install
npm run db:migrar
npm run db:seed
```
El último comando crea las cuentas del equipo de Ricser y de HanColor, sin clientes ni casos. Muestra la tabla con las claves y la
guarda en `credenciales-de-prueba.txt` (no se sube a git). Si las perdés: `npm run db:seed -- --claves`.

Las cuentas se crean como `nombre@ricser.example`. Si los mails reales siguen el formato `nombre@dominio`, agregá
`SEED_DOMINIO=dominio` en `.env.local` antes de correr el seed y se crean ya con el mail real; los demás se corrigen en el paso 7.

### 4. Ajustes en Supabase

- **Authentication → URL Configuration:** en *Site URL*, la dirección del portal; en *Redirect URLs*, esa dirección + `/auth/confirmar`.
- **Authentication → Sign In / Providers:** apagá *Allow new users to sign up*. Las cuentas las crea el Administrador General.
- **Authentication → Email:** subí el vencimiento del enlace (*OTP expiration*) a 86400 segundos (24 horas).
- Plantilla *Reset password*, para que el enlace sirva en cualquier dispositivo:
  `{{ .SiteURL }}/clave?token_hash={{ .TokenHash }}&type=recovery`

El correo propio de Supabase manda 2 mails por hora y solo a tu equipo. Hasta configurar un SMTP (Resend sirve), pasá los accesos
desde **Administrador General → Usuarios → Enlace para la clave**, por WhatsApp.

### 5. Mail a HanColor (opcional)

En [resend.com](https://resend.com) verificá el dominio y cargá en Vercel `RESEND_API_KEY` y `EMAIL_FROM`. Sin eso, el mail queda
registrado en Comunicaciones pero no sale.

### 6. Publicar

```powershell
vercel deploy --prod
```

### 7. Antes de empezar a usarlo

- En **Administrador General → Usuarios → Editar**, revisá que cada persona tenga su mail real y mandale **Enlace para la clave**:
  cada uno elige la suya. Completá también su WhatsApp y, en los técnicos, la zona.
- La cuenta de HanColor tiene un nombre de prueba (Li Wei): cambiá nombre y mail por los del contacto real.
- **Los clientes los carga Coordinación**: uno por uno en *Clientes → Nuevo cliente*, o todos juntos con *Importar desde Nexa*.
  Las cuentas para que entren al portal las crea el Administrador General en *Usuarios → Crear una cuenta*; si la empresa todavía no está,
  la puede cargar ahí mismo.
- El plan gratuito de Supabase admite archivos de hasta 50 MB, 1 GB en total, y pausa el proyecto tras una semana sin uso.
- Hacé privado el repositorio de GitHub: hoy es público.

## Cuentas iniciales

Las crea el paso 3, con una clave al azar para cada una: no se escribe acá porque el repositorio es público. El portal arranca
sin clientes ni casos.

| Perfil | Personas | Mail | Entra a |
|---|---|---|---|
| Administrador General | Alan, Edgar y Carolina | `alan@`, `edgar@`, `carolina@` | `/admin` |
| Coordinación | Matías y Rocío | `matias@`, `rocio@` | `/coordinacion` |
| Técnicos de Matías | Cristian, Hugo, Jonathan, Marcos y Mariano | `cristian@`, `hugo@`, `jonathan@`, `marcos@`, `mariano@` | `/tecnicos` |
| Técnicos de Rocío | Ian y Leonardo | `ian@`, `leonardo@` | `/tecnicos` |
| Fábrica | Li Wei (nombre de prueba) | `hancolor@` | `/fabrica` |

Seguimiento sin ingresar: en la entrada, con el número de caso.
