/**
 * Caja: lee los avisos y cartolas del banco en tu Gmail y los manda a la API.
 *
 * Este archivo se sube solo desde GitHub (carpeta gmail/, ver README). No lo edites en script.google.com:
 * el próximo push lo reemplaza.
 *
 * Instalación (una vez):
 *   1. Propiedades del script (Configuración del proyecto):
 *        CAJA_API_URL  https://TU-API.vercel.app/api
 *        CAJA_API_KEY  la misma APP_API_KEY de Vercel
 *   2. Ejecuta "instalar": revisa los correos cada 5 minutos y pide el resumen a las 8.
 *   3. Implementar > Nueva implementación > Aplicación web (ejecutar como tú, acceso: cualquier persona).
 *      Así la app puede pedirle cosas al script; responde solo a quien tenga tu clave.
 */

const QUERY = '(from:bancochile.cl OR from:bancoestado.cl)';
const OVERLAP_MS = 15 * 60 * 1000; // vuelve a mirar 15 minutos hacia atrás por si Gmail indexó tarde
const FIRST_RUN_DAYS = 3; // la primera vez trae los últimos 3 días
const HISTORY_FROM = '2026/09/01'; // desde cuándo traer cartolas antiguas si no se indica

// ---------- lo que se puede pedir desde la app ----------

const ACTIONS = {
  revisar: function () { return revisar_(null); },
  revisar30: function () { return revisar_(Date.now() - 30 * 86400000); },
  // las cartolas pueden ser decenas: corren en segundo plano por tandas y la app mira el avance con "estado"
  cartolas: function (p) { return iniciarTrabajo_({ kind: 'cartolas', desde: p.desde || HISTORY_FROM }); },
  // borra lo que vino de cartolas de esa cuenta y las vuelve a importar todas, de la más antigua a la más nueva
  rehacer: function (p) { return iniciarTrabajo_({ kind: 'rehacer', account: p.account || 'BancoEstado', desde: p.desde || '2020/01/01' }); },
  estado: function () { return estado_(); },
};

/** La API llama aquí con { secret, action, desde? }. */
function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'El cuerpo no es JSON.' });
  }
  const { key } = config_();
  if (!body.secret || body.secret !== key) return json_({ ok: false, error: 'Clave incorrecta.' });
  const action = ACTIONS[body.action];
  if (!action) return json_({ ok: false, error: 'No conozco la acción "' + body.action + '".' });
  try {
    return json_(Object.assign({ ok: true }, action(body)));
  } catch (err) {
    guardar_(body.action, { ok: false, error: err.message });
    return json_({ ok: false, error: err.message });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Lo último que hizo el script, para mostrarlo en la app. */
function estado_() {
  const p = PropertiesService.getScriptProperties();
  const read = function (k) {
    try {
      return JSON.parse(p.getProperty(k) || 'null');
    } catch (e) {
      return null;
    }
  };
  const job = read('CAJA_TRABAJO');
  return {
    lastCheck: Number(p.getProperty('CAJA_DESDE')) || null,
    revisar: read('CAJA_ULTIMO_revisar'),
    cartolas: read('CAJA_ULTIMO_cartolas'),
    // trabajo en curso: qué es y cuántas cartolas lleva
    job: job ? resumenTrabajo_(job) : null,
    triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }),
  };
}

function guardar_(kind, result) {
  const r = Object.assign({ at: Date.now() }, result);
  PropertiesService.getScriptProperties().setProperty('CAJA_ULTIMO_' + (kind === 'revisar30' ? 'revisar' : kind), JSON.stringify(r));
  return r;
}

// ---------- API ----------

function config_() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('CAJA_API_URL');
  const key = p.getProperty('CAJA_API_KEY');
  if (!url || !key) throw new Error('Faltan CAJA_API_URL o CAJA_API_KEY en las propiedades del script.');
  return { url: url.replace(/\/$/, ''), key: key, props: p };
}

function call_(path, payload) {
  const { url, key } = config_();
  const res = UrlFetchApp.fetch(url + path, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': key },
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code >= 300) throw new Error('La API respondió ' + code + ': ' + text);
  return JSON.parse(text);
}

// ---------- correos ----------

/** Revisa los correos nuevos del banco. Corre sola cada 5 minutos. */
function revisarCorreos() {
  vigilarTrabajo_();
  revisar_(null);
}

/** Vuelve a leer los avisos de los últimos 30 días (no duplica nada). */
function revisarUltimos30Dias() {
  revisar_(Date.now() - 30 * 86400000);
}

function revisar_(desdeForzado) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(desdeForzado ? 30000 : 1000)) return { busy: true };
  try {
    const { props } = config_();
    const now = Date.now();
    const last = Number(props.getProperty('CAJA_DESDE')) || now - FIRST_RUN_DAYS * 86400000;
    const since = desdeForzado || last - OVERLAP_MS;
    const after = Math.floor(since / 1000);

    const emails = [];
    const cartolas = [];
    GmailApp.search(QUERY + ' after:' + after, 0, 300).forEach(function (t) {
      t.getMessages().forEach(function (m) {
        if (m.getDate().getTime() < since) return;
        if (esCartola_(m)) {
          cartolas.push(m);
          return;
        }
        const plain = m.getPlainBody();
        // Los avisos del Banco de Chile son tablas en HTML: el texto plano que arma Gmail pierde las tablas
        // y no se puede leer el destinatario ni el monto. De BancoEstado basta el texto plano.
        const html = /bancochile/i.test(m.getFrom()) || !(plain && plain.trim());
        emails.push({
          id: m.getId(),
          from: m.getFrom(),
          subject: m.getSubject(),
          date: m.getDate().toISOString(),
          body: html ? '' : plain,
          html: html ? m.getBody() : undefined,
        });
      });
    });

    // el mismo correo puede llegar en dos revisiones por el traslape: avisar de un correo raro solo una vez
    const cache = CacheService.getScriptCache();
    const seen = cache.getAll(emails.map(function (e) { return 'u:' + e.id; }));
    const alreadySeen = emails.filter(function (e) { return seen['u:' + e.id]; }).map(function (e) { return e.id; });

    const total = { received: 0, added: 0, linked: 0, existing: 0, ignored: 0, unrecognized: 0 };
    // de a 20: un aviso en HTML pesa ~60 KB y Vercel acepta hasta 4,5 MB por llamada
    for (let i = 0; i < emails.length; i += 20) {
      const r = call_('/ingest/email', { emails: emails.slice(i, i + 20), alreadySeen: alreadySeen });
      Object.keys(total).forEach(function (k) { total[k] += r[k] || 0; });
    }
    const marks = {};
    emails.forEach(function (e) { marks['u:' + e.id] = '1'; });
    if (emails.length) cache.putAll(marks, 21600);
    const statements = cartolas.map(function (m) { return importarCartola_(m, 'email'); });
    props.setProperty('CAJA_DESDE', String(now));
    console.log('Recibidos ' + total.received + ', nuevos ' + total.added + ', enlazados ' + total.linked + ', ya estaban ' + total.existing + ', ignorados ' + total.ignored + ', sin leer ' + total.unrecognized);
    // las revisiones de cada 5 minutos sin nada nuevo no pisan el último resultado interesante
    const result = { ok: true, since: since, emails: total, statements: statements };
    if (desdeForzado || total.received || statements.length) guardar_('revisar', result);
    return result;
  } finally {
    lock.releaseLock();
  }
}

// ---------- cartolas ----------

function esCartola_(m) {
  return /cartola/i.test(m.getSubject()) && pdfDe_(m) !== null;
}

function pdfDe_(m) {
  const pdf = m.getAttachments().filter(function (a) { return /\.pdf$/i.test(a.getName()) || a.getContentType() === 'application/pdf'; });
  return pdf.length ? pdf[0] : null;
}

/** Manda la cartola a la API. Importar dos veces la misma no duplica nada. */
function importarCartola_(m, source) {
  const pdf = pdfDe_(m);
  const base = { subject: m.getSubject(), date: m.getDate().toISOString() };
  try {
    const r = call_('/import', { fileBase64: Utilities.base64Encode(pdf.getBytes()), commit: true, source: source || 'email' });
    console.log('Cartola ' + r.account + ' ' + (r.period ? r.period.from + ' a ' + r.period.to : '') + ': nuevos ' + r.added + ', confirmados ' + r.confirmed.length + (r.check ? ', cuadra: ' + r.check.ok : ''));
    return Object.assign(base, {
      ok: true,
      account: r.account,
      period: r.period,
      added: r.added,
      confirmed: r.confirmed.length,
      paired: r.paired,
      check: r.check ? { bank: r.check.bank, sheet: r.check.sheet, ok: r.check.ok } : null,
    });
  } catch (e) {
    console.error('No pude importar "' + m.getSubject() + '" del ' + m.getDate() + ': ' + e.message);
    return Object.assign(base, { ok: false, error: e.message });
  }
}

function resultadoTrabajo_(job, extra) {
  return Object.assign(
    {
      ok: job.okCount === job.next,
      kind: job.kind,
      desde: job.desde,
      rebuild: job.rebuild,
      total: job.next,
      squared: job.squared,
      // solo las que no cuadran o fallaron (cabe en 9 KB)
      statements: job.problems,
    },
    extra,
  );
}

/** Cartolas desde una fecha (AAAA/MM/DD), de la más antigua a la más nueva. */
function buscarCartolas_(desde) {
  const mensajes = [];
  GmailApp.search(QUERY + ' subject:cartola has:attachment after:' + desde, 0, 200).forEach(function (t) {
    t.getMessages().forEach(function (m) { if (esCartola_(m)) mensajes.push(m); });
  });
  mensajes.sort(function (a, b) { return a.getDate() - b.getDate(); });
  return mensajes;
}

/** Para ejecutar a mano desde el editor. */
function importarCartolasAntiguas() {
  iniciarTrabajo_({ kind: 'cartolas', desde: HISTORY_FROM });
}

// ---------- trabajos largos en segundo plano ----------

const JOB_BUDGET_MS = 3.5 * 60 * 1000; // Apps Script corta a los 6 minutos y una cartola puede tardar ~1 min
const JOB_STALE_MS = 10 * 60 * 1000; // sin avance en 10 minutos: se da por cortado y se reanuda
const MAX_PROBLEMS = 15; // las propiedades del script guardan hasta 9 KB: solo se guardan los problemas
const PAUSE_MS = 1500; // Google Sheets permite 60 lecturas por minuto

function iniciarTrabajo_(job) {
  const p = PropertiesService.getScriptProperties();
  const current = p.getProperty('CAJA_TRABAJO');
  if (current) {
    const j = JSON.parse(current);
    // uno sin avance hace rato se da por perdido
    if (Date.now() - (j.updatedAt || j.startedAt) < JOB_STALE_MS) return { started: false, busy: true, job: resumenTrabajo_(j) };
  }
  job.startedAt = job.updatedAt = Date.now();
  job.step = job.kind === 'rehacer' ? 'rebuild' : 'import';
  job.next = 0;
  job.total = null;
  job.okCount = 0;
  job.squared = 0;
  job.problems = [];
  guardarTrabajo_(job);
  programarTrabajo_();
  return { started: true, job: { kind: job.kind } };
}

function guardarTrabajo_(job) {
  job.updatedAt = Date.now();
  PropertiesService.getScriptProperties().setProperty('CAJA_TRABAJO', JSON.stringify(job));
}

function resumenTrabajo_(j) {
  return { kind: j.kind, done: j.next, total: j.total, startedAt: j.startedAt, updatedAt: j.updatedAt, step: j.step };
}

/** Lo llama la revisión de cada 5 minutos: si un trabajo quedó cortado, lo reanuda. */
function vigilarTrabajo_() {
  const raw = PropertiesService.getScriptProperties().getProperty('CAJA_TRABAJO');
  if (!raw) return;
  const job = JSON.parse(raw);
  const scheduled = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'trabajo'; });
  if (!scheduled && Date.now() - (job.updatedAt || job.startedAt) > 2 * 60 * 1000) programarTrabajo_();
}

function programarTrabajo_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'trabajo') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('trabajo').timeBased().after(1000).create();
}

/** Lo corre el disparador: avanza el trabajo hasta donde alcance y, si queda, se vuelve a programar. */
function trabajo() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'trabajo') ScriptApp.deleteTrigger(t); });
  const p = PropertiesService.getScriptProperties();
  const raw = p.getProperty('CAJA_TRABAJO');
  if (!raw) return;
  const job = JSON.parse(raw);
  // trabajos guardados con la versión anterior (que guardaba cada cartola y se llenaba)
  if (!job.problems) {
    delete job.statements;
    job.problems = [];
    job.okCount = job.next || 0;
    job.squared = 0;
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return programarTrabajo_();
  const start = Date.now();
  try {
    if (job.step === 'rebuild') {
      job.rebuild = call_('/rebuild', { account: job.account, confirm: true });
      job.step = 'import';
      guardarTrabajo_(job);
    }
    const mensajes = buscarCartolas_(job.desde);
    job.total = mensajes.length;
    while (job.next < mensajes.length && Date.now() - start < JOB_BUDGET_MS) {
      const r = importarCartola_(mensajes[job.next], 'historial');
      if (r.ok) job.okCount++;
      if (r.ok && r.check && r.check.ok) job.squared++;
      if ((!r.ok || (r.check && !r.check.ok)) && job.problems.length < MAX_PROBLEMS) job.problems.push(r);
      job.next++;
      guardarTrabajo_(job);
      Utilities.sleep(PAUSE_MS);
    }
    if (job.next < mensajes.length) return programarTrabajo_();
    const pair = call_('/pair');
    guardar_('cartolas', resultadoTrabajo_(job, { paired: pair.paired }));
    p.deleteProperty('CAJA_TRABAJO');
  } catch (e) {
    // se guarda el error y se suelta el trabajo para que se pueda volver a lanzar
    guardar_('cartolas', resultadoTrabajo_(job, { ok: false, error: e.message }));
    p.deleteProperty('CAJA_TRABAJO');
  } finally {
    lock.releaseLock();
  }
}

// ---------- resumen y disparadores ----------

/** Manda el resumen de la mañana por Telegram. Corre sola a las 8. */
function resumenDiario() {
  call_('/digest');
}

/** Crea los dos disparadores. Ejecútala una vez. */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCorreos').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('resumenDiario').timeBased().atHour(8).nearMinute(5).everyDays(1).inTimezone('America/Santiago').create();
  revisarCorreos();
  console.log('Listo: reviso tus correos cada 5 minutos y te mando el resumen a las 8.');
}
