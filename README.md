# Garage Cloud

Aplicación personal para guardar anuncios de **Wallapop**, **coches.net**, **Milanuncios** y **AutoScout24**. Pegas un enlace y Garage archiva la ficha, la descripción, el historial de precio y **todas las fotos**, aunque el anuncio original desaparezca.

Funciona sin tener el PC encendido: vive en Cloudflare.

- **App:** <https://guigarmon3.online/coches/>
- **Uso:** personal, con cuentas separadas. La sesión caduca a los 7 días sin uso y como máximo a los 30 días.

> El registro está abierto: solo pide nombre, correo y contraseña, sin código de invitación. Cada cuenta empieza con el garaje vacío y solo ve sus propios coches.

> Copia pública del código. No incluye datos, credenciales, fotos ni copias de seguridad: la app en producción usa su propia base de datos D1 y su propio almacén KV.

![Garage Cloud — acceso](docs/preview.png)

## Cómo funciona

```
Navegador (React)                      Cloudflare
────────────────                      ──────────────────────────────
pegas el enlace
  │
  ├─ GET /coches/api/fetch ──────────▶ Worker descarga el HTML
  │                                     (fetch plano + UA de escritorio)
  │◀──────────── HTML ────────────────┘
  │
  ├─ parsea con cheerio (en tu navegador, no gasta CPU del Worker)
  │
  ├─ POST /coches/api/cars ──────────▶ D1 guarda la ficha
  │
  ├─ POST /coches/api/cars/:id/media ▶ Worker descarga cada foto y la
  │      (una por una)                  guarda en KV (R2 no hace falta)
  │
  └─ GET /coches/media/... ──────────▶ KV sirve la foto con la sesión
```

- **D1** (`garage-db`) guarda usuarios, sesiones, coches, estados, notas, atributos e historial de precio.
- **KV** (`MEDIA`) guarda las fotos y el estado temporal de las verificaciones.
- **Browser Rendering** solo se usa si una plataforma pide captcha: abre una ventana remota (Live View) para que la resuelvas y sigue sola. Si el bloqueo es por IP o geolocalización (no hay captcha que resolver), lo detecta en segundos y ofrece el plan B con el HTML guardado.
- Los parsers viven en `shared/sources/` y se ejecutan en el navegador para respetar los **10 ms de CPU** del plan Free.

## Cuentas, sesiones y seguridad

- Registro abierto con **nombre, correo y contraseña**. El correo es el identificador; no se envían correos de verificación. No hay código de invitación.
- Contraseñas nuevas: **mínimo 12 y máximo 256 caracteres**. El máximo solo limita el cuerpo de la petición; no debilita la contraseña. Se rechazan las más comunes, las secuencias evidentes, el nombre y el correo dentro de la contraseña. El login sigue aceptando la contraseña antigua de 8 caracteres para no dejar fuera a la cuenta existente.
- **PBKDF2-HMAC-SHA256 con 100.000 iteraciones** (el máximo que permite Workers), sal aleatoria de 16 bytes e iteraciones guardadas dentro del hash. Al iniciar sesión, un hash antiguo se rehashea automáticamente a 100.000. Nunca se guarda la contraseña en texto plano.
- Sesiones en D1: la cookie `__Secure-garage_session` solo lleva un token aleatorio; en D1 se guarda su SHA-256. `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/coches`, 30 días de máximo absoluto. La sesión se cierra tras **7 días sin uso** y solo se actualiza el latido una vez por hora.
- Máximo **10 sesiones por cuenta**: al crear una nueva se elimina la más antigua. Cambiar la contraseña cierra todas las demás sesiones y conserva la actual; **Cerrar todas las sesiones** revoca todas.
- **Todas** las consultas y mutaciones filtran por `user_id`. Un coche, una foto o una verificación de otra cuenta devuelven **404**, igual que si no existieran.
- Límites de intentos en D1 (consistente entre ubicaciones): login **20/15 min por IP** y **10/15 min por correo**; registro **5/hora por IP** y **30/hora global**; cambio de contraseña **5/15 min por usuario**. Las respuestas 429 incluyen `Retry-After`.
- Límites de uso de los endpoints caros, también en D1: descarga de anuncios **40/10 min**, fotos **300/10 min**, archivo de fotos **240/10 min**, altas **120/10 min**, ediciones **240/10 min**, borrados **60/10 min**, exportaciones **30/10 min**. La ventana remota se limita a **10/hora por usuario y 20/hora global** para no agotar la cuota gratuita de Browser Rendering. Los errores internos de red o del navegador se registran en Cloudflare y se devuelven como mensajes genéricos.
- **CSRF:** los POST/PATCH exigen `Content-Type: application/json`, `Origin` exacto (o `Sec-Fetch-Site` de confianza) y `Sec-Fetch-Site` que no sea cruzado.
- **SSRF:** las descargas de anuncios y fotos usan allowlist de dominios con coincidencia exacta o subdominio real, solo HTTPS, puerto 443, sin credenciales y validando cada redirección.
- Las fotos (`/coches/media/...`) comprueban la propiedad del coche y se sirven con caché privada. El proxy `/api/img` limita tamaño y tipo.
- Cuerpo máximo de petición: **1 MB**. Los IDs se validan como UUID y el CSV neutraliza fórmulas para evitar *CSV injection*.
- Cabeceras en todas las respuestas: CSP restrictiva (sin iframes de terceros salvo la ventana remota de Browser Rendering), HSTS con `includeSubDomains; preload`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP/CORP, `X-DNS-Prefetch-Control: off` y `noindex`. El HTML y los 404 no se cachean; los assets con hash sí.
- Cierre de sesión desde el menú de la cuenta y desde el pie de página. El menú **Seguridad y contraseña** permite cambiarla o cerrar todas las sesiones.
- Un cron diario (`17 4 * * *`) limpia sesiones y límites caducados.

## Comandos

```bash
npm install          # dependencias
npm run dev          # Vite en local (solo interfaz)
npm run typecheck    # TypeScript de cliente y Worker
npm run build        # compila la interfaz en dist/
npm run deploy       # build + wrangler deploy
npm run db:init      # aplica worker/schema.sql en D1 remoto (instalación nueva)
```

Migraciones ya aplicadas en producción:

```bash
npx wrangler d1 execute garage-db --remote --file=worker/migrations/0002_accounts.sql
npx wrangler d1 execute garage-db --remote --file=worker/migrations/0003_security.sql
```

La migración `0003` añade `sessions.last_seen_at`, crea `rate_limits` e invalida todas las sesiones anteriores para forzar un login limpio con la cookie nueva.

Haz una copia antes de migrar:

```bash
npx wrangler d1 export garage-db --remote --output=backups/garage-pre-accounts.sql
```

No hay secretos adicionales: las sesiones viven en D1 y las contraseñas se guardan con PBKDF2.

## Estructura

| Ruta | Qué hace |
| --- | --- |
| `worker/index.ts` | Router, cuentas, `/api/fetch`, CRUD, export, media y proxy de imágenes |
| `worker/db.ts` | Consultas D1 filtradas por usuario y conversión de filas a `Car` |
| `worker/users.ts` | Usuarios, sesiones D1 con inactividad y tope de 10 |
| `worker/security.ts` | Límites atómicos de intentos en D1 y limpieza diaria |
| `worker/safe-fetch.ts` | Allowlist de dominios y redirecciones seguras contra SSRF |
| `worker/media.ts` | Descarga y archivo de fotos en KV, con autorización por coche |
| `worker/auth.ts` | PBKDF2, política de contraseñas, cookies de sesión y normalización |
| `worker/challenge.ts` | Verificación remota, detección de bloqueo duro y guardado del HTML |
| `worker/http.ts` | Cabeceras por plataforma, streaming y clasificación captcha / bloqueo de IP |
| `worker/payload.ts` | Validación de anuncios y parches |
| `worker/schema.sql` | Esquema completo para una instalación nueva |
| `worker/migrations/` | Migraciones aplicadas sobre la base existente |
| `shared/sources/*` | Parsers de Wallapop, coches.net, Milanuncios y AutoScout24 |
| `src/lib/importer.ts` | Fetch + parseo + guardado + archivo de fotos |
| `src/components/*` | Interfaz, ficha, filtros, importador y verificación |

## Editar un coche

En la ficha, pulsa **Editar** para abrir el formulario. Puedes cambiar el título, marca, modelo, versión, año, precio, kilómetros, combustible, cambio, potencia, cilindrada, puertas, plazas, carrocería, color, ubicación, vendedor, tipo de vendedor y descripción. Los campos vacíos se borran.

Los cambios se guardan con `PATCH /coches/api/cars/:id`, se validan en el Worker (título obligatorio, rangos numéricos y longitudes máximas) y solo afectan a tu copia: el anuncio original de Wallapop, coches.net, Milanuncios o AutoScout24 no se modifica. Las notas personales siguen guardándose solas al escribir.

## Datos y copias

- **Exportar:** botón del menú lateral o `GET /coches/api/export?format=json|csv`.
- **Borrar un coche:** elimina también sus fotos de KV.
- Las fotos se guardan en un solo tamaño y se reutilizan para 400/800/1800 px.
- La app local original sigue en `../garage` como referencia.

## Límites del plan gratuito

| Recurso | Límite diario |
| --- | --- |
| Worker | 100 000 peticiones · 10 ms CPU por invocación |
| D1 | 5 millones de filas leídas · 100 000 escritas · 5 GB |
| KV | 100 000 lecturas · 1 000 escrituras · 1 GB |
| Browser Rendering | 10 minutos · 3 sesiones simultáneas |

Para uso personal es de sobra. Cada importación gasta: 1 fetch + 1 alta en D1 + 1 escritura KV por foto. Evita importar listados enteros o repetir importaciones en bucle.

## Si una plataforma bloquea

Garage distingue dos casos:

- **Captcha real:** abre la **ventana remota** (Live View), resuelves la verificación y, al desaparecer, descarga el HTML y guarda el anuncio solo.
- **Bloqueo duro por IP o geolocalización:** la web rechaza la conexión del centro de datos y no muestra ningún captcha resoluble. Garage lo detecta en unos segundos, cierra la ventana y no te deja esperando cinco minutos.

Ante un bloqueo duro, la app ofrece dos botones:

1. **Abrir el anuncio en mi navegador** — lo abre en una pestaña normal, donde tu IP sí está permitida.
2. **Importar con el HTML guardado** — abre el importador con la URL ya puesta y el panel **Tengo problemas** desplegado.

El flujo manual:

1. Abre el anuncio en Chrome.
2. Pulsa `Ctrl+S` y guarda como «Página web, solo HTML».
3. Sube el archivo desde **Tengo problemas**. Si estabas actualizando una ficha, el botón cambia a **Actualizar desde archivo** y conserva el historial de precio.

> Comprobado en noviembre de 2026: Wallapop (CloudFront 403), coches.net y Milanuncios bloquean la IP de Browser Rendering. La ventana remota carga, pero no hay captcha que resolver; usa el plan B. El `fetch` normal del Worker sigue funcionando para las cuatro plataformas (AutoScout24 incluida), así que el camino rápido es pegar el enlace directamente.

## Notas

- Cada cuenta ve solo su garaje. No hay sincronización ni compartición entre cuentas.
- Respeta los términos de uso de cada plataforma y no hagas importaciones masivas.
- Los parsers dependen del HTML público de cada web; si cambian su estructura, habrá que ajustarlos.
- Las fotos se archivan para consulta personal; los derechos siguen siendo de sus autores.
