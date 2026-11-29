# Caja

App para el teléfono que se conecta a la planilla **Calculo gastos prima** de Google Sheets: te dice cuánto puedes gastar al día hasta el próximo sueldo, te deja anotar gastos e ingresos con el formato de la planilla e importa la cartola del Banco de Chile sin duplicar movimientos.

![Pantallas de la app](docs/pantallas.png)

## Cómo está armado

```
app/   App en Expo (React Native, Expo Router, SDK 58)
api/   API en Vercel que lee y escribe la planilla con una cuenta de servicio de Google
```

La app nunca toca Google directamente: le habla a la API con una clave (`x-api-key`). La API guarda las credenciales de Google, escribe en la pestaña **Caja** y lee los cálculos ya hechos en **Estadísticas** y **Resumen**. La planilla sigue siendo la fuente de verdad: lo que cambies desde la app aparece en Sheets y al revés.

| Pantalla | Qué hace |
|---|---|
| Hoy | Lo que te queda para hoy, la línea del sueldo, saldo por cuenta, gastos fijos que vienen, la semana y los últimos movimientos |
| Movimientos | Lista por mes, con búsqueda y filtro de gastos o ingresos |
| Agregar | Formulario con monto, tipo, comercio o persona y fecha; muestra cómo quedará en la planilla y su categoría |
| Importar cartola | Eliges la cuenta (Banco de Chile, BancoEstado, Tenpo), ves qué falta y lo agregas; los traspasos entre tus cuentas se emparejan solos |
| Gastos fijos | Arriendo, planes y suscripciones; lo pendiente antes del sueldo se descuenta de tu diario y se marca pagado solo |
| Análisis | Mes a mes, gasto por categoría, compras por día contra tu máximo, ciclos de sueldo y proyección a 6 ciclos |
| Ajustes | Conexión con la API y los supuestos del presupuesto (colchón, recorte, gasto hormiga, días post sueldo) |

## Puesta en marcha

### 1. Cuenta de servicio de Google (una vez)

1. En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto y activa **Google Sheets API**.
2. En *IAM y administración → Cuentas de servicio* crea una cuenta y genérale una clave **JSON**.
3. Abre la planilla, pulsa **Compartir** y agrega el correo de la cuenta de servicio (termina en `iam.gserviceaccount.com`) como **Editor**.
4. Convierte el JSON a base64: `base64 -w0 credenciales.json` (en macOS: `base64 -i credenciales.json`).

No subas el JSON al repo. `.gitignore` ya ignora `*.json` de credenciales y los `.env`.

### 2. API en Vercel

```bash
cd api
npx vercel@latest link          # crea o conecta el proyecto; Root Directory: api
npx vercel@latest env add SPREADSHEET_ID production
npx vercel@latest env add GOOGLE_SERVICE_ACCOUNT_B64 production
npx vercel@latest env add APP_API_KEY production      # genera una con: openssl rand -hex 32
npx vercel@latest deploy --prod
```

También puedes importar el repo desde el panel de Vercel con **Root Directory = `api`** y cargar las mismas tres variables. Prueba que responde con `curl https://TU-API.vercel.app/api/health`.

### 3. App

```bash
cd app
npm install
npx expo start
```

Abre el código QR con **Expo Go**. En la pestaña **Ajustes**, pega la URL de la API y la clave de `APP_API_KEY`, y toca **Guardar y probar conexión**.

### 4. Publicar la app

**Android (APK instalable, sin Play Store):**

```bash
cd app
npm exec --yes -- eas-cli@latest login            # cuenta gratis en expo.dev
npm exec --yes -- eas-cli@latest build:configure  # la primera vez: vincula el proyecto
npm run build:apk                   # compila en la nube (10 a 20 min) y entrega un link al .apk
```

Se usa `npm exec` en vez de `npx` para no depender de un `npx` viejo instalado aparte (da el error `cb.apply is not a function`).

Abre el link en el teléfono, descarga el .apk e instálalo (Android pide permitir "instalar apps desconocidas" una vez).

**Web (sirve en cualquier teléfono, también iPhone):** importa el repo en Vercel como un **segundo proyecto** con **Root Directory = `app`**. El `app/vercel.json` ya trae el comando de build y la carpeta de salida. No necesita variables: la URL y la clave de la API se ponen en Ajustes. Desde el navegador del teléfono, *Agregar a pantalla de inicio* la deja como un ícono más.

**iPhone nativo:** requiere cuenta de Apple Developer (USD 99 al año). Mientras tanto usa la versión web o Expo Go.

## Desarrollo sin tocar la planilla

```bash
cd api && npm run demo      # API local con una copia de tus datos en test/fixtures, clave "demo"
```

En Ajustes usa `http://TU-IP-LOCAL:3030` y la clave `demo`. En modo demo nada se escribe.

```bash
cd api && npm test          # formato, categorías, cálculos y escritura
CARTOLA_SEP=ruta/cartola_sep.xls CARTOLA_OCT=ruta/cartola_oct.xls npm test   # además prueba tus cartolas reales
cd app && npm run typecheck && npm run lint
```

## Endpoints

Todos piden el header `x-api-key`, salvo `/api/health`.

| Método y ruta | Uso |
|---|---|
| `GET /api/dashboard?month=AAAA-MM` | Presupuesto, ciclos, proyección, mes elegido con categorías y compras por día, últimos movimientos |
| `GET /api/movements?month=AAAA-MM` | Movimientos del mes, del más nuevo al más viejo |
| `POST /api/movements` | `{ items: [{ date, kind, name, amount }] }`; `kind`: `pago`, `traspaso_a`, `traspaso_de`, `sueldo`, `otro_ingreso`, `otro_egreso` o `interno` (con `account` y `toAccount`) |
| `POST /api/import` | `{ fileBase64, account?, commit? }`; reconoce la cuenta sola (PDF y Excel del Chile, PDF de BancoEstado); sin `commit` solo muestra qué haría. Responde `account`, `accountDetected`, `period`, `opening`, `check` (cuadra con el banco), `notInStatement`, `confirmed`, `fresh` |
| `PUT /api/fixed` | `{ items: [{ name, amount, day, match, active }] }`; reemplaza la lista de Gastos fijos |
| `POST /api/pair` | Vuelve a buscar traspasos entre tus cuentas para emparejar |
| `PUT /api/settings` | `{ cushion, cut, antThreshold, postPaydayDays }`; escribe en Resumen!E12:E15 |
| `POST /api/ingest/email` | `{ emails: [{ id, from, subject, date, body \| html }], alreadySeen? }`; lo usa el script de Gmail |
| `POST /api/digest` | Manda el resumen del día por Telegram |
| `GET /api/pending` | Movimientos provisorios y los que llevan más de 5 días sin aparecer en la cartola |
| `POST /api/balance` | `{ account, balance }`: el saldo que ves en el banco; agrega un ajuste por lo que falta (se achica con los avisos y se borra con la cartola) |
| `GET /api/insights` | Suscripciones (alzas, próximo cobro, si están en gastos fijos), cobros dobles y comisiones del último año |
| `GET /api/people` | Quién te debe: préstamos, compartidos y devoluciones |
| `PUT /api/tags` | `{ row, date, amount, kind: 'Préstamo' \| 'Compartido' \| 'Devolución' \| null, person?, mine? }`; se guarda en la pestaña Etiquetas |
| `GET /api/gmail/status` | Última revisión de correos y cartolas del script de Gmail |
| `POST /api/gmail` | `{ action: 'revisar' \| 'revisar30' \| 'cartolas', desde? }`: le pide al script de Gmail que revise correos o traiga cartolas |
| `POST /api/telegram/setup` | Registra el webhook del bot (una vez) |
| `POST /api/telegram` | Lo llama Telegram; pide el header de secreto del webhook, no la `x-api-key` |

## Automático: correos del banco y Telegram

Cada aviso que el banco te manda al correo queda anotado en la planilla en minutos, sin abrir la app.

**Qué lee**

| Banco | Correo | Queda como |
|---|---|---|
| Banco de Chile | Cargo en Cuenta | `Pago:comercio` |
| Banco de Chile | Transferencia a Terceros | `Traspaso A:persona`, o traspaso entre tus cuentas si el destino eres tú |
| Banco de Chile | Aviso de transferencia de fondos | la llegada del traspaso a tu otra cuenta (mismo número de operación, no se duplica) |
| BancoEstado | Notificación de compra (débito, e-commerce, internacional) | `Pago:comercio` |
| BancoEstado | Cobro pasaje QR | `Pago:metro Pasaje Qr` |
| BancoEstado | Notificación de giro | `Giro Cajero ...` |
| BancoEstado | Aviso de envío o recepción de dinero | `Traspaso De:persona` |

Se ignoran los pagos rechazados, los pasajes que no se pudieron cobrar, cambios de clave y cartolas. Si llega un aviso del banco que no sabe leer, te avisa por Telegram. Tenpo no manda correos: sigue entrando con la cartola.

**Provisorio y confirmado.** Caja tiene dos columnas nuevas: **Estado** (G) e **ID** (H); el saldo pasó a la columna I. Lo que llega por correo o anotas a mano queda *Provisorio* (en cursiva gris). Al importar la cartola, cada provisorio se cruza con su línea (misma cuenta y monto, hasta 3 días de diferencia) y pasa a *Confirmado* con la fecha y descripción del banco. Nada se duplica:

- el mismo correo dos veces se reconoce por su ID;
- si ya habías anotado el gasto a mano (o venía de la cartola), el correo solo le pone el ID;
- un traspaso a tu propia cuenta se anota con sus dos patas de una vez, venga primero el correo de salida o el de llegada.

**Cartolas solas.** El Banco de Chile (mensual) y BancoEstado (cada ~15 días) mandan la cartola en PDF con clave. El script las detecta y las importa sin que hagas nada:

- reconoce de qué banco y cuenta es, sin elegir nada;
- comprueba cada línea contra el saldo que trae la cartola; si algo no calza, no importa nada;
- confirma los provisorios y agrega lo que faltaba;
- la primera cartola de una cuenta pone su **saldo inicial** (va en "Entre mis cuentas", así no cuenta como ingreso del mes);
- empareja los traspasos entre tus cuentas ("TEF DE BASTIAN POOL ROJAS LILLO" con el "Traspaso A:Bastian Rojas" del Chile), con hasta 3 días de diferencia cuando las dos patas tienen tu nombre;
- te manda por Telegram cuántos nuevos, confirmados y traspasos hubo, y si el saldo de la planilla **cuadra con el del banco**; si no, cuánto falta y qué provisorios no aparecieron.

Para abrir los PDF agrega en Vercel `CARTOLA_PDF_PASSWORD` con los 4 últimos dígitos de tu RUT (sin dígito verificador). Para traer las cartolas antiguas, en el script ejecuta una vez `importarCartolasAntiguas` (desde septiembre, de la más antigua a la más nueva; repetirla no duplica nada).

**Sin duplicados, importes lo que importes.** Puedes subir la misma cartola las veces que quieras, en PDF o en Excel, en cualquier orden, desde la app o desde el correo:

- cada línea de una cartola PDF tiene su identificador (BancoEstado: número de documento; Banco de Chile: cartola y posición), así que dos compras iguales el mismo día, una en cada cartola, nunca se confunden;
- un Excel o CSV (sin identificador) se cruza por cuenta, fecha y monto con todo lo que ya está, también con lo que vino de un PDF;
- un aviso que llega después de la cartola reconoce su línea y no la vuelve a agregar;
- los ajustes de "cuadrar con el banco" y el saldo inicial nunca se toman como movimientos;
- si falta una cartola (el banco no la mandó o no se importó), la pestaña **Cartolas** lo nota: el saldo final de una no es el inicial de la siguiente. Se agrega un ajuste exacto por ese tramo ("Ajuste: falta la cartola del … al …", en Entre mis cuentas) y desaparece solo cuando importas la que faltaba;
- `api/test/simulation.test.ts` prueba todo esto contra una planilla simulada (y con tus PDF reales si defines `CARTOLA_PDF_BE`, `CARTOLA_PDF_CHILE` y `CARTOLA_PDF_PASSWORD`).

**Telegram.** Por cada movimiento nuevo te llega un mensaje con lo que llevas del día y lo que te queda. A las 8 llega el resumen: el diario de hoy, lo de ayer, gastos fijos de los próximos 3 días y provisorios que no aparecen en la cartola hace más de 5 días. Comandos del bot: `/hoy`, `/gasto 4500 almuerzo` (agrega `bancoestado` o `tenpo` al final si no fue con el Chile), `/pendientes`, `/puedo 45000` (si te alcanza y cómo queda tu diario), `/deben` y `/suscripciones`. El resumen de la mañana también avisa alzas de suscripciones, cobros que vienen sin estar en gastos fijos y posibles cobros dobles; el día de pago resume el ciclo anterior.

### Ponerlo en marcha

1. **Bot de Telegram.** En Telegram, habla con @BotFather, manda `/newbot` y copia el token.
2. **Variables en Vercel** (proyecto de la API, Settings > Environment Variables):
   - `TELEGRAM_BOT_TOKEN`: el token del paso 1.
   - `TELEGRAM_WEBHOOK_SECRET`: cualquier texto largo al azar (solo letras, números, `_` y `-`).
   - `TELEGRAM_CHAT_ID`: déjalo vacío por ahora.
   Vuelve a desplegar.
3. **Conectar el bot:** `curl -X POST https://TU-API.vercel.app/api/telegram/setup -H "x-api-key: TU_CLAVE"`. Escríbele cualquier cosa al bot: te responde con tu chat id. Ponlo en `TELEGRAM_CHAT_ID` y despliega otra vez.
4. **Script de Gmail.** Vive en la carpeta `gmail/` y se sube solo desde GitHub (ver abajo). En script.google.com solo se configuran las dos propiedades (`CAJA_API_URL`, `CAJA_API_KEY`) y se ejecuta `instalar` una vez. Corre dentro de tu cuenta de Google.

### Script de Gmail sincronizado con GitHub

Cada push a `main` que cambie `gmail/` corre la Action **Script de Gmail**: sube el código con [clasp](https://github.com/google/clasp) y actualiza la aplicación web, que mantiene la misma URL. Nunca más se pega a mano.

Una sola vez:

1. Activa la API de Apps Script en <https://script.google.com/home/usersettings>.
2. En tu computador: `npm exec --yes -- @google/clasp@3.4.1 login` (abre el navegador; entra con la cuenta del Gmail del banco). Queda un archivo `~/.clasprc.json`.
3. En la carpeta del repo:
   ```
   gh secret set CLASPRC_JSON < ~/.clasprc.json
   gh secret set APPS_SCRIPT_ID      # pega el ID: script.google.com > Configuración del proyecto > ID de la secuencia de comandos
   gh workflow run "Script de Gmail"
   ```
   La primera corrida reemplaza el `Código.gs` que pegaste por `caja.gs`. Las propiedades y los disparadores se mantienen.
4. En script.google.com: **Implementar > Nueva implementación**, tipo **Aplicación web**, ejecutar como **Yo**, acceso **Cualquier persona**. Solo responde a quien mande tu `APP_API_KEY`.
5. Copia la URL de la aplicación web a `GMAIL_SCRIPT_URL` en Vercel (proyecto de la API) y haz Redeploy. Copia el ID de implementación: `gh secret set APPS_SCRIPT_DEPLOYMENT_ID`.

Desde ahí, en la app (Ajustes > Lo que entra solo) ves cuándo fue la última revisión y tienes los botones **Revisar correos ahora**, **Releer los últimos 30 días** y **Traer cartolas desde septiembre**. La API los pasa al script con `POST /api/gmail { action }` y `GET /api/gmail/status`.

La primera vez trae los avisos de los últimos 3 días. Lo de BancoEstado aparece desde ese momento: para que su saldo calce, importa una vez su cartola o anota su saldo inicial como un ingreso.

## Varias cuentas y traspasos entre ellas

La pestaña **Caja** tiene una columna **Cuenta** y otra **Entre mis cuentas**. Cuando importas la cartola de BancoEstado o Tenpo:

- Los duplicados se buscan solo dentro de la misma cuenta.
- Un abono que calza con un cargo de otra de tus cuentas (mismo monto, mismo día o el siguiente) se empareja: los dos montos pasan a **Entre mis cuentas** y no cuentan como gasto ni ingreso. El saldo total queda bien porque las dos patas se anulan.
- Un traspaso a otra persona ("Traspaso A:Luna Barrientos") nunca se empareja. Tus nombres se configuran con la variable `OWN_NAMES` en Vercel (por defecto `bastian rojas`).
- Para BancoEstado y Tenpo se usa un lector genérico (xls, xlsx o csv con columnas Fecha, Descripción/Detalle y Cargos/Abonos o Monto). Si alguna cartola no se reconoce, la app dice qué columnas faltan.

## Cómo escribe en la planilla

- Agrega las filas al final de **Caja** (columnas A a H) y después ordena por fecha, con los ingresos primero dentro del mismo día. La columna SALDO (I) es una fórmula y se recalcula sola.
- Las descripciones quedan como las tuyas: `Pago:jumbo Puente Alto`, `Traspaso A:Luna Barrientos`.
- Al importar, compara fecha y monto contando repeticiones: si hubo dos pagos iguales el mismo día y en la planilla hay uno, agrega solo el que falta. Los provisorios se confirman aunque la fecha difiera hasta 3 días.
- Las categorías salen de las reglas de **Estadísticas!I55:I62**. Si cambias una regla allá, la app la usa de inmediato.
- Si mueves celdas en la planilla, actualiza `api/src/layout.ts`.

## Límites conocidos

- Estadísticas y Resumen tienen columnas de meses solo de septiembre a diciembre 2026. Para enero en adelante hay que ampliar esas tablas en la planilla.
- El formato de la tabla Caja llega a la fila 507. Si se pasa, la API copia el formato a las filas nuevas.
- El lector de cartolas está hecho para la cartola histórica del Banco de Chile.

## Diseño

Sigue el modo claro u oscuro del teléfono. La idea visual es **la línea del sueldo**: cada ciclo de sueldo se dibuja como una línea de Metro, con los días como estaciones y hoy como la estación actual. Las categorías usan colores de líneas, y el rojo y el verde quedan solo para "te falta" y "te sobra". La tipografía es Barlow Condensed para cifras y títulos (de letrero) y Barlow para el texto. Los detalles están en `app/src/lib/theme.ts`.
