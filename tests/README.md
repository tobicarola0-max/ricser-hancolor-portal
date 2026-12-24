# Pruebas

Desde la carpeta del proyecto, con Chrome instalado:

```powershell
npm run build
npm test
```

`npm run build` hace falta la primera vez y después de cada cambio en el portal.

- **`reglas.test.ts`**: la hora argentina esté donde esté la computadora, la traducción entre la base y el portal, qué acciones
  puede pedir cada rol y el mail a HanColor (con Resend simulado).
- **`base.test.ts`**: contra un Postgres real con las mismas migraciones que Supabase. RLS en todas las tablas, que nadie escriba
  ni borre directo, lo que ve cada rol, el historial, los informes del Administrador General y que la carga inicial cree solo al equipo.
- **`portal-e2e.ts`**: el portal compilado en Chrome, con un Supabase simulado (`tests/local/`). Entrada y roles, Coordinación,
  taller, HanColor, técnico en el celular, clientes, Administrador General, Claude simulado, varias personas a la vez, la sesión
  que se renueva sola y el portal recién cargado, sin clientes. También los filtros, la reasignación de técnicos, las fotos de
  antes y después con su vista previa, el cierre técnico con la devolución y el archivo, los reportes de garantía, los pedidos
  de repuestos a HanColor y las consultas entre técnicos.

Las pruebas usan clientes y casos de ejemplo, todos ficticios, que el portal real no carga. Nunca salen a internet: Claude y el
mail se simulan y los enlaces de WhatsApp no se abren.

Opciones de `portal-e2e.ts`: `SOLO` corre solo las partes cuyo nombre contiene ese texto (varios, separados por `|`, para repartirlas en dos procesos), `UNA` corta en la primera falla y
`SHOTS` guarda capturas en esa carpeta.
