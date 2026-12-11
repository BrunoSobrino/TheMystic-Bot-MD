/*
 * SerBot / JadiBot — motor compartido para conectar sub-bots.
 *
 * Es el mismo flujo que el plugin `mipilot-serbot.js` (PR #456), movido
 * aquí para que lo usen dos frentes con la misma lógica: el comando
 * de WhatsApp (.serbot / .code) y el panel web (server.js).
 *
 * Código original de Aiden_NotLogic (https://github.com/ferhacks),
 * creado para TheMystic-Bot-MD (https://github.com/BrunoSobrino/TheMystic-Bot-MD),
 * con parches de ReyEndymion (https://github.com/ReyEndymion)
 * y BrunoSobrino (https://github.com/BrunoSobrino).
 *
 * La librería NO manda mensajes de WhatsApp: emite eventos y el
 * llamador decide qué hacer con ellos (mandar un mensaje, mostrar
 * un QR en la web, etc.).
 *
 * Eventos que emite `connectSubBot` (vía `emit`):
 *   { type: 'qr', qr }                          QR para escanear (solo si no es por código)
 *   { type: 'code-requested' }                  se pidió el código de emparejamiento
 *   { type: 'code', code }                      el código de emparejamiento (8 dígitos)
 *   { type: 'version-error' }                   no se pudo obtener la versión de Baileys
 *   { type: 'invalid-token' }                   el token base64 no es válido
 *   { type: 'connected', viaToken }             la sesión abrió (sub-bot conectado)
 *   { type: 'closed', kind, statusCode, retries, until }
 *     kind: 'retries-exhausted' | 'bad-session' | 'logged-out' |
 *           'logged-out-repeated' | 'restricted' | 'already-connected' |
 *           'code-already-sent' | 'replaced' | 'stopped' | 'closed' |
 *           'lost' | 'timeout' | 'unknown'
 *     until: solo en 'logged-out-repeated' y 'restricted' (fin del
 *           enfriamiento, timestamp en ms).
 *
 * `subbotEvents` es un emisor global de cambios de estado ('status')
 * para que el panel web actualice la lista de sub-bots en vivo.
 */

import { areJidsSameUser, DisconnectReason, jidNormalizedUser, makeCacheableSignalKeyStore, useMultiFileAuthState } from 'baileys';
import NodeCache from 'node-cache';
import P from 'pino';
import fs from 'fs';
import { EventEmitter } from 'events';
import { makeWASocket } from './simple.js';
import { fetchLatestWaVersion } from './wa-version.js';
import store from './store.js';
import { reportError } from './errorReport.js';
import { ensureSubBotPanelPassword } from './subbotPanelAuth.js';

if (!Array.isArray(global.conns)) global.conns = [];
if (!Array.isArray(global.dataconst)) global.dataconst = [];

export const subbotEvents = new EventEmitter();

// Intentos de conexión en curso (fase QR/código, sin conn.user aún),
// por número. Al iniciar un intento nuevo para el mismo número se
// cancela el anterior: si no, quedan dos sockets vivos con la misma
// sesión (.serbot y luego .code) y el QR del primero sigue siendo
// escaneable tras conectar por código (doble sesión). Solo guarda
// intentos pendientes: al conectar, el intento sale del mapa y el
// sub-bot vive en global.conns, así que re-ejecutar .code estando
// conectado sigue el comportamiento actual.
const pendingSubBots = new Map();

// Último código de emparejamiento enviado por número (P2): si se pide
// otro .code antes de que expire el anterior (< 60 s), no se crea un
// socket nuevo ni se cancela el intento en curso.
const lastCodeAt = new Map();

// Registro en memoria de los 401 por número (P3): 2 o más en 30 min
// indican que WhatsApp marcó la cuenta y se activa el enfriamiento.
const subbot401Log = new Map();
// Ventana para contar 401 repetidos y duración del enfriamiento.
const REPEATED_401_WINDOW_MS = 30 * 60 * 1000;
const REPEATED_401_MIN = 2;
const SUBBOT_COOLDOWN_MS = 6 * 3600 * 1000;
// Gate 401 (P-A): la conexión tiene que estar estable este tiempo
// para que el contador de 401 seguidos se resetee (ver
// consecutive401 en connectSubBot). Un flap abre→401→abre→401 no
// llega a 30 s estables, así que el segundo 401 purga.
// Exportado para la vía de prueba .code2 (subbottest.js): reutiliza
// el mismo gate sin duplicarlo.
export const STABILITY_RESET_MS = 30 * 1000;
// Detalle de logout explícito en el error de stream (heurística de
// Marimo, reimplementada; sin verificar contra los 401 reales de
// Bruno: el detalle crudo queda en el diagnóstico P5 para ajustarla).
// Exportado para la vía de prueba .code2 (subbottest.js).
export const HARD_LOGOUT_RE = /device_removed|logged_out|deleted/i;
// Archivo persistente del enfriamiento (sobrevive a reinicios):
// ./src/session/subbot-restrictions.json (número -> { until, count }).
const SUBBOT_RESTRICTIONS_FILE = './src/session/subbot-restrictions.json';

function readSubBotRestrictions() {
  try {
    const data = JSON.parse(fs.readFileSync(SUBBOT_RESTRICTIONS_FILE, 'utf-8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeSubBotRestrictions(data) {
  try {
    fs.mkdirSync('./src/session', { recursive: true });
    fs.writeFileSync(SUBBOT_RESTRICTIONS_FILE, JSON.stringify(data));
  } catch {}
}

// Entrada de enfriamiento vigente para el número, o null si no hay o
// ya caducó. La usa el panel (server.js) además de connectSubBot.
export function getSubBotRestriction(number) {
  const clean = normalizeNumber(number);
  if (!clean) return null;
  const entry = readSubBotRestrictions()[clean];
  if (!entry || typeof entry.until !== 'number' || entry.until <= Date.now()) return null;
  return entry;
}

// Registra un 401 para el número. Solo se llama cuando el 401 ya
// agotó su reintento y la sesión se va a borrar (no cuenta el primer
// 401 transitorio). Si hay 2 o más en 30 min, escribe el enfriamiento
// de 6 h y devuelve la entrada; si no, devuelve null.
function recordSubBot401(number) {
  const now = Date.now();
  const log = (subbot401Log.get(number) || []).filter((t) => now - t < REPEATED_401_WINDOW_MS);
  log.push(now);
  subbot401Log.set(number, log);
  if (log.length < REPEATED_401_MIN) return null;
  const entry = { until: now + SUBBOT_COOLDOWN_MS, count: log.length };
  const all = readSubBotRestrictions();
  all[number] = entry;
  writeSubBotRestrictions(all);
  return entry;
}

// Edad de la sesión en ms (Date.now() - mtime de creds.json), o null
// si no se puede leer (carpeta borrada, sin creds.json).
function subBotSessionAgeMs(number) {
  try {
    return Date.now() - fs.statSync(`${sessionFolder(number)}/creds.json`).mtimeMs;
  } catch {
    return null;
  }
}

// Detalle legible del error de stream de un 401 (gate P-A). Baileys2027
// deja el nodo en error.data: el nodo entero ({ tag, attrs }) en
// CB:stream:error, o sus attrs sueltos en CB:failure. Sin detalle no
// hay nada que verificar: se devuelve '' y el gate trata el 401 como
// transitorio (igual que el PR #603). El regex del logout explícito
// solo se aplica sobre este texto, nunca sobre el mensaje de Boom.
// Exportado para la vía de prueba .code2 (subbottest.js).
export function streamErrorDetail(error) {
  const data = error?.data;
  if (data == null) return '';
  if (typeof data === 'string') return data;
  const parts = [];
  if (typeof data.tag === 'string') parts.push(data.tag);
  const attrs = data.attrs && typeof data.attrs === 'object'
    ? data.attrs
    : (!data.tag && typeof data === 'object' ? data : null);
  if (attrs) {
    for (const k of ['code', 'text', 'reason', 'type']) {
      if (attrs[k] != null) parts.push(String(attrs[k]));
    }
  }
  if (parts.length) return parts.join(' ');
  try {
    return JSON.stringify(data).slice(0, 300);
  } catch {
    return '';
  }
}

// Normaliza un número mexicano para el pairing: WhatsApp usa `52 1` +
// 10 dígitos. La inserción del `1` es idempotente: solo se agrega cuando
// el número viene como `52` + 10 dígitos (12 dígitos, sin el `1`); si ya
// viene como `521` + 10 dígitos se deja intacto. Antes se insertaba
// siempre que empezara con `52` y un número tecleado CON el `1` quedaba
// con el `1` duplicado (`5211...`, 14 dígitos): el código MYSTIC se pedía
// para un número que no es el teléfono y el vínculo no se completaba
// (401 a los 43 s en la prueba .code2 del 2026-12-11). El idiom ya existe
// en index.js (formatearNumeroTelefono); aquí se usa el regex estricto
// para no tocar tampoco longitudes inválidas (p. ej. un `5211...` ya
// corrupto no se vuelve a tocar).
// Exportado para la vía de prueba .code2 (subbottest.js).
export function normalizeMxNumber(number) {
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (/^52\d{10}$/.test(digits)) return '521' + digits.slice(2);
  return digits;
}

// Formato corto de una edad en ms para los avisos (12 min, 3 h, 45 s).
// Exportado para la vía de prueba .code2 (subbottest.js).
export function formatSubBotAge(ms) {
  if (ms == null) return 'desconocida';
  if (ms < 60000) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)} min`;
  return `${Math.floor(ms / 3600000)} h`;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Avisa al dueño por WhatsApp y deja el motivo en la sección Errores
// del panel cuando algo pasa con un sub-bot (se desconecta, no
// auto-conecta al arrancar). La consola del panel no guarda
// historial, así que sin esto el motivo de una caída se pierde.
// `logError`: además del aviso, guarda la entrada en Errores (para
// revisarla después); en una conexión exitosa solo se avisa, no es error.
// `whatsapp`: si es false, NO se manda el aviso por WhatsApp al dueño
// (solo queda el registro en Errores). Los avisos de activado
// (conectado) y desactivado (detenido con .stop / desde el panel) ya no
// van por WhatsApp: solo quedan en Errores. Las desconexiones
// inesperadas SÍ siguen avisando por WhatsApp.
// Nunca rompe el flujo del sub-bot: todo va en try/catch y el envío
// por WhatsApp no se espera (si el bot principal no está conectado, se
// salta el aviso pero el registro en Errores sigue).
function notifySubBotEvent({ number, title, detail, kind, statusCode, logError = true, whatsapp = true }) {
  const text = `\u{1F916} *Sub-bot ${number}*\n${title}${detail ? `\n${detail}` : ''}`;
  if (whatsapp) {
    try {
      const ownerNumber = global.owner?.[0]?.[0];
      const mainConn = global.conn;
      if (ownerNumber && mainConn?.user) {
        mainConn.sendMessage(ownerNumber + '@s.whatsapp.net', { text }).catch(() => {});
      }
    } catch {}
  }
  if (!logError) return;
  try {
    reportError({
      bot: String(number),
      plugin: 'subbot.js',
      command: `sub-bot ${number}`,
      user: null,
      chat: null,
      message: `${title}${detail ? ` ${detail}` : ''}`.trim(),
      stack: kind ? `kind=${kind} statusCode=${statusCode ?? '?'}` : null,
    });
  } catch {}
}

// Carpeta de sesión de un sub-bot: ./jadibts/<número>
export function sessionFolder(number) {
  return `./jadibts/${number}`;
}

function normalizeNumber(number) {
  // Un JID LID trae sufijo (ej. 5219833079450:5@lid): se quita el
  // ":5" para que el número coincida con la carpeta de sesión.
  return String(number || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

// Recuerda si un sub-bot se detuvo a propósito (.stop o Desconectar del
// panel): se guarda en su creds.json como `fstop: true`, que es lo que
// lee el arranque automático (subBotManager.initializeSubBots) para NO
// volver a conectarlo al reiniciar el bot. Al reconectar se pone en
// false, así la última decisión es la que manda.
export function setSubBotStopped(number, stopped) {
  const clean = normalizeNumber(number);
  if (!clean) return false;
  const credsPath = `${sessionFolder(clean)}/creds.json`;
  try {
    const creds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
    creds.fstop = !!stopped;
    fs.writeFileSync(credsPath, JSON.stringify(creds));
    return true;
  } catch {
    return false;
  }
}

// Busca un sub-bot conectado por su JID o por su número.
export function findSubBot(jidOrNumber) {
  const needle = normalizeNumber(String(jidOrNumber || '').split('@')[0]);
  if (!needle) return null;
  return global.conns.find((c) => normalizeNumber(c?.user?.id?.split('@')[0]) === needle) || null;
}

export function listSubBots() {
  return global.conns
    // B3: comparar identidades de bot con areJidsSameUser, no con !==:
    // el user.id del principal puede venir en otra forma (LID con :N)
    // entre reconexiones y el principal se colaría en la lista.
    .filter((c) => c?.user?.id && !areJidsSameUser(c.user.id, global.conn?.user?.id || ''))
    .map((c) => ({
      jid: c.user.id,
      number: normalizeNumber(c.user.id),
      name: c.user.name || normalizeNumber(c.user.id),
      connected: !!c.user,
      uptime: c.uptime ? Date.now() - c.uptime : null,
    }));
}

function removeFromConns(conn) {
  const i = global.conns.indexOf(conn);
  if (i >= 0) global.conns.splice(i, 1);
  subbotEvents.emit('status');
}

// Desconecta un sub-bot sin borrar su sesión (se puede volver a conectar).
// Queda marcado como detenido para que el arranque automático no lo
// vuelva a conectar al reiniciar el bot.
export async function disconnectSubBot(jidOrNumber) {
  const conn = findSubBot(jidOrNumber);
  if (!conn) return false;
  conn.fstop = true;
  try {
    conn.ws.close();
  } catch {}
  removeFromConns(conn);
  setSubBotStopped(jidOrNumber, true);
  return true;
}

// Desconecta un sub-bot y borra su sesión (hay que vincularlo de nuevo).
export async function deleteSubBot(jidOrNumber) {
  const number = normalizeNumber(String(jidOrNumber || '').split('@')[0]);
  const conn = findSubBot(jidOrNumber);
  if (conn) {
    conn.fstop = true;
    try {
      conn.ws.close();
    } catch {}
    removeFromConns(conn);
  }
  if (number) {
    try {
      fs.rmSync(sessionFolder(number), { recursive: true, force: true });
    } catch {}
  }
  return true;
}

/*
 * Conecta un sub-bot. `number` es el número a vincular (solo dígitos),
 * `useCode` pide código de emparejamiento en vez de QR, `token` es un
 * token base64 de sesión (opcional, como `.serbot <token>`).
 * Devuelve un handle `{ number, cancel }` para cancelar la conexión
 * mientras espera el escaneo/código.
 */
// Cuántas veces se envía el QR antes de cancelar por no vincular a
// tiempo (el QR expira a los 60 s el primero y a los 20 s los
// siguientes; Baileys genera uno nuevo mientras queden refs).
const MAX_QR_ATTEMPTS = 3;

export async function connectSubBot({ number, useCode = false, token = null, emit = () => {} }) {
  const uniqid = normalizeNumber(number);
  // P1: ya conectado: no se crea un segundo socket con la misma sesión
  // (el panel ya lo rechaza con findSubBot, pero .serbot/.code no).
  // Re-vincular un sub-bot conectado tumbaba la sesión con 401
  // (doble .code con 1 min de diferencia, 2026-12-09 13:24).
  // Solo se bloquea si el socket que hay es uno vivo (ws abierto):
  // tras un creloadHandler quedan sockets viejos (cerrados) en
  // global.conns y bloquear por ellos impediría re-vincular un
  // sub-bot caído (p. ej. tras borrar la sesión por 401).
  const already = findSubBot(uniqid);
  if (already && already.ws?.readyState === 1) {
    await emit({ type: 'closed', kind: 'already-connected' });
    return { number: uniqid, cancel() {} };
  }
  // P3: en enfriamiento por 401 repetidos: no se crea socket ni se
  // toca la carpeta; el llamador avisa hasta qué hora esperar.
  const restricted = getSubBotRestriction(uniqid);
  if (restricted) {
    await emit({ type: 'closed', kind: 'restricted', until: restricted.until });
    return { number: uniqid, cancel() {} };
  }
  // Reconectar es una decisión explícita: se borra la marca de
  // "detenido" para que el arranque automático lo vuelva a conectar.
  setSubBotStopped(uniqid, false);
  let currentToken = token || null;
  let conn = null;
  let cancelled = false;
  // Contadores de la fase QR (antes de vincular, conn.user no existe):
  // qrCount = QR enviados, qrRestarts = reinicios sin haber llegado a
  // enviar un QR (p. ej. fallo de red). Con cualquiera de los dos en 3
  // se cancela en vez de reintentar para siempre.
  let qrCount = 0;
  let qrRestarts = 0;
  let qrExpiredEmitted = false;
  // Ya se reintentó una vez un 405 con versión fresca en esta conexión:
  // si vuelve a dar 405, es sesión mala de verdad (ver connectionUpdate).
  let retried405 = false;
  // Gate 401 (P-A): 401 seguidos en esta conexión. Reemplaza al flag
  // retried401 del PR #603: ese flag se reseteaba en cada `open`, así
  // que un flap abre→401→abre→401 reintentaba siempre (una vez por
  // apertura). El contador solo se resetea tras 30 s de conexión
  // estable con el mismo socket (stabilityTimer): dos 401 en ventana
  // corta purgan la sesión. hasEverOpened: la sesión llegó a `open`
  // al menos una vez en este intento. hadRegisteredCreds: el auth
  // guardado ya traía identidad (creds.me), o sea la sesión existía
  // antes de este intento. Para reintentar basta una de las dos: un
  // 401 puede llegar antes del primer `open` del intento nuevo
  // (carrera de doble conexión en un reinicio, el caso que cubría el
  // #603) y ahí creds.me es la señal de que la sesión no nació muerta;
  // si no hay ni apertura ni identidad guardada, no hay nada que
  // salvar con un reintento.
  let consecutive401 = 0;
  let hasEverOpened = false;
  let hadRegisteredCreds = false;
  let stabilityTimer = null;

  function clearStabilityTimer() {
    if (stabilityTimer != null) {
      clearTimeout(stabilityTimer);
      stabilityTimer = null;
    }
  }

  function armStabilityTimer() {
    clearStabilityTimer();
    const sockAtArm = conn;
    stabilityTimer = setTimeout(() => {
      // Solo resetea si sigue activo el mismo socket: si un
      // creloadHandler lo reemplazó, el socket nuevo arma su propio
      // timer al abrir.
      if (!cancelled && conn === sockAtArm) consecutive401 = 0;
      stabilityTimer = null;
    }, STABILITY_RESET_MS);
  }

  // Aviso único de que se acabó el tiempo del QR (no se emite dos
  // veces aunque el cierre del socket vuelva a pasar por aquí).
  async function emitQrExpired(statusCode) {
    if (qrExpiredEmitted) return;
    qrExpiredEmitted = true;
    await emit({ type: 'closed', kind: 'qr-expired', statusCode });
  }

  const handle = {
    number: uniqid,
    cancel() {
      cancelled = true;
      clearStabilityTimer();
      if (conn) {
        conn.fstop = true;
        try {
          conn.ws.close();
        } catch {}
      }
    },
  };

  // Saca el intento del mapa cuando termina (conectó, se canceló por
  // error o se acabó el tiempo). Solo borra si sigue siendo el intento
  // actual para ese número.
  function finishPending() {
    if (pendingSubBots.get(uniqid) === handle) pendingSubBots.delete(uniqid);
  }

  // P2: ya se envió un código hace menos de 60 s y el intento sigue
  // pendiente: no se crea un socket nuevo ni se cancela el intento en
  // curso (el código que el usuario está tecleando sigue valiendo).
  if (useCode && pendingSubBots.has(uniqid) && Date.now() - (lastCodeAt.get(uniqid) || 0) < 60000) {
    await emit({ type: 'closed', kind: 'code-already-sent' });
    return handle;
  }

  // Si ya hay un intento pendiente para este número (.serbot y luego
  // .code, o dos .serbot seguidos), se cancela antes de crear el
  // socket nuevo. El intento anterior queda silenciado por el flag
  // `cancelled` que consulta connectionUpdate.
  const previous = pendingSubBots.get(uniqid);
  if (previous) previous.cancel();
  pendingSubBots.set(uniqid, handle);

  async function start() {
    fs.mkdirSync(sessionFolder(uniqid), { recursive: true });

    // Restaurar la sesión desde un token (.serbot <token base64>).
    if (currentToken) {
      try {
        const creds = JSON.parse(Buffer.from(currentToken, 'base64').toString('utf-8'));
        fs.writeFileSync(`${sessionFolder(uniqid)}/creds.json`, JSON.stringify(creds, null, '\t'));
      } catch {
        if (!cancelled) await emit({ type: 'invalid-token' });
        finishPending();
        return handle;
      }
    }

    // Baileys 7: sin la versión actual de WhatsApp Web la conexión falla
    // con 405/loggedOut (igual que en main.js). Se busca con el helper
    // compartido (WaWeb primero, luego Baileys, 3 intentos, solo isLatest).
    let version = await fetchLatestWaVersion();
    if (!version) {
      if (!cancelled) await emit({ type: 'version-error' });
      finishPending();
      return handle;
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionFolder(uniqid));
    // La sesión ya existía antes de este intento (tiene identidad
    // guardada): un 401 antes del primer `open` no es una sesión que
    // nació muerta (ver el gate 401 en connectionUpdate).
    hadRegisteredCreds = !!state.creds?.me;
    const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
    const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
    // Navegador según si el sub-bot ya tiene sesión: Web para vincular
    // (WhatsApp Business acepta el QR/código), Android para ya conectado
    // (view-once). Igual que el bot principal en main.js (pickBrowser):
    // se vincula como Web y al reconectar tras el primer vínculo (515)
    // creloadHandler cambia a Android antes de recrear el socket.
    const pickSubBrowser = () => {
      if (state.creds.me) {
        return useCode ? ['Android', 'Chrome', '20.0.04'] : ['Android', 'Chrome', '2.0.0'];
      }
      return useCode ? ['Ubuntu', 'Chrome', '20.0.04'] : ['TheMystic-Bot-MD', 'Safari', '2.0.0'];
    };
    const connectionOptions = {
      printQRInTerminal: false,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, P({ level: 'silent' })),
      },
      logger: P({ level: 'silent' }),
      // El browser lo elige pickSubBrowser() según si ya hay sesión (ver
      // arriba): Web para vincular, Android para ya conectado (view-once).
      browser: pickSubBrowser(),
      markOnlineOnConnect: true,
      generateHighQualityLinkPreview: true,
      syncFullHistory: false,
      getMessage: async (key) => {
        try {
          const jid = jidNormalizedUser(key.remoteJid);
          const msg = await store.loadMessage(jid, key.id);
          return msg?.message || '';
        } catch {
          return '';
        }
      },
      msgRetryCounterCache,
      msgRetryCounterMap: new Map(),
      userDevicesCache,
      defaultQueryTimeoutMs: undefined,
      keepAliveIntervalMs: 55000,
      maxIdleTimeMs: 60000,
      version,
    };

    // El intento pudo cancelarse mientras se buscaba la versión (otro
    // .serbot/.code para el mismo número): no se crea el socket.
    if (cancelled) {
      finishPending();
      return handle;
    }

    conn = makeWASocket(connectionOptions);
    conn.isInit = false;
    conn.uptime = Date.now();
    let isInit = true;
    let handlerModule = global.handler;

    // B3: sin el :N, para que la clave en global.dataconst no se parta
    // si user.id cambia de forma (PN <-> LID) entre reconexiones.
    const number = () => normalizeNumber(conn.user?.id);

    async function creloadHandler(restartConn) {
      try {
        // OJO: la librería vive en src/libraries/, así que handler.js
        // está dos niveles arriba (antes era '../handler.js' cuando
        // este código vivía en plugins/ y apuntaba a src/handler.js,
        // que no existe: el import fallaba y handlerModule quedaba
        // undefined, reventando en `handlerModule.handler`).
        const Handler = await import('../../handler.js?update=' + Date.now()).catch(console.error);
        if (Handler && Object.keys(Handler).length) handlerModule = Handler;
      } catch (e) {
        console.error(e);
      }
      if (!handlerModule) throw new Error('No se pudo cargar handler.js para el sub-bot');
      if (restartConn) {
        try {
          conn.ws.close();
        } catch {}
        conn.ev.removeAllListeners();
        // Al reconectar, buscar la versión ACTUAL de WhatsApp Web (igual
        // que el bot principal en main.js): si WhatsApp actualizó su
        // versión web, la que se buscó al conectar ya es vieja y
        // reconectar con ella vuelve a dar 405. Se actualiza
        // connectionOptions.version (y la variable version) para que el
        // socket nuevo use la actual. La sesión NO se toca: el auth
        // multi-archivo (jadibts/) se reusa tal cual, así que reconecta
        // sin reescanear. Si la búsqueda falla, se sigue con la versión
        // que ya se tenía (no se lanza error: un reintento con la vieja
        // es mejor que no reconectar). Sin logs: ya se corroboró que el
        // refresco funciona y los avisos eran ruido.
        try {
          const fresh = await fetchLatestWaVersion();
          if (fresh && Array.isArray(fresh)) {
            if (fresh.join('.') !== (connectionOptions.version || []).join('.')) {
              connectionOptions.version = fresh;
              version = fresh;
            }
          }
        } catch {}
        // Web -> Android: si el sub-bot ya tiene sesión, el socket nuevo
        // debe ir como Android para el view-once; sin sesión se queda Web
        // para vincular con WhatsApp Business.
        connectionOptions.browser = pickSubBrowser();
        conn = makeWASocket(connectionOptions);
        conn.isInit = false;
        conn.uptime = Date.now();
        isInit = true;
        const n = number();
        if (n && global.dataconst[n]) global.dataconst[n]++;
      }
      if (!isInit) {
        store.bind(conn);
        conn.ev.off('messages.upsert', conn.handler);
        conn.ev.off('group-participants.update', conn.participantsUpdate);
        conn.ev.off('groups.update', conn.groupsUpdate);
        conn.ev.off('message.delete', conn.onDelete);
        conn.ev.off('call', conn.onCall);
        conn.ev.off('connection.update', conn.connectionUpdate);
        conn.ev.off('creds.update', conn.credsUpdate);
      }
      conn.handler = handlerModule.handler.bind(conn);
      conn.participantsUpdate = handlerModule.participantsUpdate.bind(conn);
      conn.groupsUpdate = handlerModule.groupsUpdate.bind(conn);
      conn.onDelete = handlerModule.deleteUpdate.bind(conn);
      conn.onCall = handlerModule.callUpdate.bind(conn);
      conn.connectionUpdate = connectionUpdate.bind(conn);
      conn.credsUpdate = saveCreds.bind(conn, true);
      conn.ev.on('messages.upsert', conn.handler);
      conn.ev.on('group-participants.update', conn.participantsUpdate);
      conn.ev.on('groups.update', conn.groupsUpdate);
      conn.ev.on('message.delete', conn.onDelete);
      conn.ev.on('call', conn.onCall);
      conn.ev.on('connection.update', conn.connectionUpdate);
      conn.ev.on('creds.update', conn.credsUpdate);
      conn.subreloadHandler = creloadHandler;
      isInit = false;
      return true;
    }

    async function connectionUpdate(update) {
      // Un intento cancelado (otro .serbot/.code para el mismo número
      // lo reemplazó) no emite nada más ni se reinicia: su socket ya
      // está cerrado y el intento nuevo es el que manda.
      if (cancelled) return;
      const { connection, lastDisconnect, isNewLogin, qr } = update;
      if (isNewLogin) conn.isInit = false;

      if (qr && !useCode) {
        qrCount++;
        if (qrCount > MAX_QR_ATTEMPTS) {
          // Ya se enviaron los 3 QR y no se vinculó a tiempo: se
          // cancela, no se manda un cuarto QR.
          await emitQrExpired();
          try {
            conn.ws.close();
          } catch {}
          removeFromConns(conn);
          finishPending();
          return;
        }
        await emit({ type: 'qr', qr, attempt: qrCount });
      }
      if (qr && useCode) {
        // Número mexicano normalizado (idempotente): solo se agrega el
        // `1` si viene sin él; si ya viene como `521` + 10 dígitos no se
        // toca (antes se duplicaba y el pairing pedía el código para
        // otro número).
        let senderNumber = normalizeMxNumber(uniqid);
        // Código de emparejamiento personalizado: 'MYSTIC' + 2 dígitos aleatorios (8 caracteres).
        const pairingCode = 'MYSTIC' + String(Math.floor(Math.random() * 100)).padStart(2, '0');
        const code = await conn.requestPairingCode(senderNumber, pairingCode);
        await emit({ type: 'code-requested' });
        await sleep(5000);
        await emit({ type: 'code', code });
        // P2: se anota cuándo se envió el código para no re-emitir
        // otro antes de que expire (60 s).
        lastCodeAt.set(uniqid, Date.now());
      }

      if (connection === 'close') {
        // El socket murió: el timer de estabilidad de este socket ya
        // no tiene nada que resetear (el socket nuevo, si lo hay, arma
        // el suyo al abrir).
        clearStabilityTimer();
        const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode;
        const retries = number() ? global.dataconst[number()] : undefined;
        if (conn.user && retries == 3) {
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Se agotaron los reintentos de conexión.', kind: 'retries-exhausted', statusCode });
          await emit({ type: 'closed', kind: 'retries-exhausted', statusCode, retries });
          finishPending();
          return;
        }
        // Fase QR: el sub-bot aún no se ha vinculado (no hay conn.user)
        // y el socket se cerró (QR expirado o conexión caída antes de
        // vincular). No es un error de reconexión: se reintenta en
        // silencio para que llegue el siguiente QR, sin mandar el
        // mensaje de "se intentará reconectar... 0/3". Con 3 QR
        // enviados (o 3 reinicios sin QR) se cancela.
        if (!conn.user && !conn.fstop && (statusCode === DisconnectReason.timedOut || statusCode === DisconnectReason.connectionClosed || statusCode === DisconnectReason.connectionLost)) {
          qrRestarts++;
          if (qrCount >= MAX_QR_ATTEMPTS || qrRestarts >= MAX_QR_ATTEMPTS) {
            await emitQrExpired(statusCode);
            removeFromConns(conn);
            finishPending();
            return;
          }
          await creloadHandler(true).catch(console.error);
          return;
        }
        if (statusCode == 405 || statusCode == 404) {
          // Un 405 puede ser solo la versión vieja de WhatsApp Web (no
          // una sesión mala): se reintenta UNA vez con la versión fresca,
          // SIN borrar la sesión. creloadHandler(true) ya re-busca la
          // versión antes de recrear el socket. Si vuelve a dar 405 con
          // la versión fresca, entonces sí es sesión mala: se borra
          // creds.json y se vuelve a vincular (QR/código). El flag evita
          // el bucle de 405.
          if (!retried405) {
            retried405 = true;
            await creloadHandler(true).catch(console.error);
            return;
          }
          try {
            fs.unlinkSync(`${sessionFolder(uniqid)}/creds.json`);
          } catch {}
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Sesión inválida (405 con versión fresca). Se borró creds.json, hay que volver a vincular con .serbot.', kind: 'bad-405', statusCode });
          // Sin limpiar el token el reintento volvería a escribir el mismo
          // token inválido y caería en un bucle de 405.
          currentToken = null;
          return start();
        }
        if (statusCode === DisconnectReason.badSession) {
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Sesión inválida (bad-session). Se borró la carpeta de sesión, hay que volver a vincular con .serbot.', kind: 'bad-session', statusCode });
          await emit({ type: 'closed', kind: 'bad-session', statusCode, retries });
          fs.rmSync(sessionFolder(uniqid), { recursive: true, force: true });
          finishPending();
        } else if (statusCode === DisconnectReason.loggedOut) {
          // Gate 401 (P-A, estructura de Marimo reimplementada sin
          // copiar su código): no todo 401 merece un reintento.
          // 1) Detalle del stream error (Baileys2027 lo deja en
          // error.data): si el servidor ya dijo explícito que el
          // dispositivo fue eliminado o la sesión se cerró, reintentar
          // es inútil: se purga directo y se ahorra un reconnect.
          // 2) Contador consecutivo: un 401 puede ser transitorio
          // (doble conexión en un reinicio), por eso se reintenta UNA
          // vez; el segundo 401 en ventana corta purga. El contador
          // solo se resetea tras 30 s estables (stabilityTimer), no
          // en cada `open` (eso permitía flap infinito).
          // 3) La sesión tiene que haber abierto alguna vez o tener
          // identidad guardada (creds.me): si nunca abrió ni se
          // registró, no hay nada que salvar con un reintento.
          // Caveat: el regex es heurística de Marimo, sin verificar
          // contra los 401 reales de Bruno; el detalle crudo queda en
          // el diagnóstico (P5) para ajustarlo con el próximo 401.
          const detail401 = streamErrorDetail(lastDisconnect?.error);
          const hardLogout = HARD_LOGOUT_RE.test(detail401);
          consecutive401++;
          if (!hardLogout && (hasEverOpened || hadRegisteredCreds) && consecutive401 < 2) {
            await creloadHandler(true).catch(console.error);
            return;
          }
          // P5: contexto del 401 para el próximo diagnóstico (queda en
          // Errores y en el aviso al dueño): edad de la sesión, tupla
          // de browser en uso, si había otro intento en curso y el
          // detalle crudo del error (para verificar el regex del
          // gate). "Otro intento" es uno distinto de este: si el
          // intento actual sigue pendiente, es él mismo, no otro.
          const sessionAgeMs = subBotSessionAgeMs(uniqid);
          const otherPending = pendingSubBots.get(uniqid) && pendingSubBots.get(uniqid) !== handle;
          const diag = ` [sesión: ${formatSubBotAge(sessionAgeMs)} · browser: ${connectionOptions.browser.join('/')} · otro intento: ${otherPending ? 'sí' : 'no'}]${detail401 ? ` · detalle 401: ${detail401.slice(0, 200)}` : ''}`;
          const newSessionNote = sessionAgeMs != null && sessionAgeMs < 3600000
            ? ' La sesión tenía menos de 1 hora: WhatsApp está revocando sesiones nuevas en esta cuenta.'
            : '';
          // P3: 2 o más 401 en 30 min: la cuenta puede estar
          // restringida por WhatsApp. Se escribe el enfriamiento de
          // 6 h y el aviso dice que NO se re-vincule todavía.
          const repeated401 = recordSubBot401(uniqid);
          if (repeated401) {
            const untilStr = new Date(repeated401.until).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
            notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: `Este sub-bot se cerró 2 veces seguidas con 401. La cuenta puede estar restringida por WhatsApp: NO lo vuelvas a vincular hasta las ${untilStr}, o la restricción se puede alargar. Se borró la carpeta de sesión.${newSessionNote}${diag}`, kind: 'logged-out-repeated', statusCode });
            await emit({ type: 'closed', kind: 'logged-out-repeated', statusCode, retries, until: repeated401.until });
          } else {
            notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: `Sesión cerrada desde el teléfono (logged-out). Se borró la carpeta de sesión, hay que volver a vincular con .serbot.${newSessionNote}${diag}`, kind: 'logged-out', statusCode });
            await emit({ type: 'closed', kind: 'logged-out', statusCode, retries });
          }
          fs.rmSync(sessionFolder(uniqid), { recursive: true, force: true });
          finishPending();
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Conexión reemplazada por otra sesión.', kind: 'replaced', statusCode });
          await emit({ type: 'closed', kind: 'replaced', statusCode, retries });
          finishPending();
        } else if (statusCode === DisconnectReason.restartRequired) {
          await creloadHandler(true).catch(console.error);
        } else if (statusCode === DisconnectReason.connectionClosed) {
          if (conn.fstop) {
            notifySubBotEvent({ number: uniqid, title: '\u23F8\uFE0F Detenido', detail: 'Se detuvo con .stop o desde el panel. Usa .serbot para reconectarlo.', kind: 'stopped', statusCode, whatsapp: false });
            await emit({ type: 'closed', kind: 'stopped', statusCode, retries });
            finishPending();
          } else {
            await emit({ type: 'closed', kind: 'closed', statusCode, retries });
            await creloadHandler(true).catch(console.error);
          }
        } else if (statusCode === DisconnectReason.connectionLost || statusCode === DisconnectReason.timedOut) {
          await emit({ type: 'closed', kind: statusCode === DisconnectReason.timedOut ? 'timeout' : 'lost', statusCode, retries });
          await creloadHandler(true).catch(console.error);
        } else {
          // Códigos no contemplados (p. ej. 503 del servidor): son transitorios
          // como connectionLost/timedOut, así que se reintenta la conexión en
          // vez de darlo por muerto. El límite de 3 reintentos (arriba) evita
          // el bucle si no se recupera: ahí sí se notifica "retries-exhausted".
          // Antes solo notificaba "Motivo desconocido" y no reconectaba, por
          // eso un 503 dejaba al sub-bot caído hasta reiniciar el servidor.
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Motivo desconocido.', kind: 'unknown', statusCode });
          await emit({ type: 'closed', kind: 'unknown', statusCode, retries, connection });
          await creloadHandler(true).catch(console.error);
          finishPending();
        }
        removeFromConns(conn);
        return;
      }

      if (global.db.data == null) loadDatabase();
      if (connection === 'open') {
        // La conexión se estableció: un 405 posterior es un caso nuevo
        // y merece su propio reintento con versión fresca.
        // El 401 NO se resetea aquí (gate P-A): el PR #603 reseteaba
        // retried401 en cada `open`, así que un flap abre→401→abre→401
        // reintentaba siempre. consecutive401 solo se resetea tras
        // 30 s estables con el mismo socket (stabilityTimer).
        retried405 = false;
        hasEverOpened = true;
        armStabilityTimer();
        conn.isInit = true;
        // Sin duplicados: un creloadHandler deja el socket viejo
        // (cerrado) en global.conns y el nuevo se metería encima; se
        // sacan todos los viejos de este número antes de meter el
        // nuevo, para que findSubBot/listSubBots no vean sockets muertos.
        for (const c of [...global.conns]) {
          if (c !== conn && normalizeNumber(c?.user?.id?.split('@')[0]) === uniqid) removeFromConns(c);
        }
        global.conns.push(conn);
        finishPending();
        await emit({ type: 'connected', viaToken: !!currentToken });
        // Conectado (activado): ya NO se avisa por WhatsApp al dueño
        // (antes: '✅ Conectado', solo WhatsApp, sin registro en
        // Errores). El estado en vivo del panel sigue mostrando el
        // sub-bot conectado; solo se quita el mensaje de WhatsApp.
        // Clave del panel del sub-usuario: se genera sola la primera
        // vez que el sub-bot se conecta (si ya tiene, no hace nada) y
        // se le manda a su dueño por WhatsApp con el bot principal.
        // No se registra la clave en consola ni en logs. Si falla, no
        // rompe la conexión.
        try {
          const { password, isNew } = ensureSubBotPanelPassword(uniqid);
          if (isNew && password && global.conn?.user) {
            const panelLine = global.panelUrl ? `Panel: ${global.panelUrl}\n` : '';
            const text = `🔐 *Acceso al panel de tu sub-bot*\n${panelLine}Usuario: ${uniqid}\nClave: ${password}\nGuárdala bien, solo se muestra una vez. Puedes cambiarla desde tu panel.`;
            global.conn.sendMessage(uniqid + '@s.whatsapp.net', { text }).catch(() => {});
          }
        } catch {}
        if (number()) global.dataconst[number()] = 1;
        subbotEvents.emit('status');
        await creloadHandler(false).catch(console.error);
      }
    }

    // Limpia conexiones muertas cada minuto. No toca un socket que
    // todavía está en la fase de QR (esperando a que escaneen): esa
    // fase tiene su propio límite de 3 QR y su cancelación. Antes este
    // intervalo cerraba el socket a los 60 s (justo cuando expira el
    // primer QR) y por eso solo llegaban 2 QR en vez de 3.
    setInterval(async () => {
      if (cancelled) return;
      if (!conn.user && qrCount >= MAX_QR_ATTEMPTS) {
        try {
          conn.ws.close();
        } catch {}
        conn.ev.removeAllListeners();
        removeFromConns(conn);
      }
    }, 60000);

    await creloadHandler(false);
    return handle;
  }

  return start();
}

// Arranca los sub-bots guardados al iniciar el bot principal.
// Reemplaza al viejo subBotManager (obfuscado): usa el mismo motor
// limpio que .serbot y el panel. No imprime nada en consola: los
// avisos van a global.startupNotices, que muestra el panel web.
// Respeta la última decisión: una sesión marcada como detenida
// (creds.json con fstop:true, por .stop o Desconectar) NO se arranca.
export async function initializeSubBots() {
  const notice = (text) => {
    if (!Array.isArray(global.startupNotices)) global.startupNotices = [];
    global.startupNotices.push({ time: Date.now(), text });
  };
  // M21: los ajustes se escriben bajo user.id (config-funciones.js),
  // pero user.jid puede traer otra forma (:N): se leen ambas claves,
  // con id ganando, como hacen group-warn.js y group-listanum_kicknum.js.
  const mainSettings = {
    ...(global.db?.data?.settings?.[global.conn?.user?.jid] || {}),
    ...(global.db?.data?.settings?.[global.conn?.user?.id] || {}),
  };
  const modejadibot = mainSettings.modejadibot ?? true;
  if (!modejadibot) {
    notice('El modo sub-bot está desactivado en la configuración del bot principal.');
    return { started: 0, skipped: 0 };
  }
  if (!fs.existsSync('./jadibts')) {
    notice('No hay sub-bots guardados.');
    return { started: 0, skipped: 0 };
  }
  let started = 0;
  let skipped = 0;
  for (const dir of fs.readdirSync('./jadibts', { withFileTypes: true })) {
    if (!dir.isDirectory() || !/^[0-9]+$/.test(dir.name)) continue;
    const credsPath = `./jadibts/${dir.name}/creds.json`;
    if (!fs.existsSync(credsPath)) {
      notifySubBotEvent({ number: dir.name, title: '\u26A0\uFE0F No se auto-conectó', detail: 'No tiene sesión guardada. Hay que vincularlo con .serbot.', kind: 'no-creds' });
      skipped++;
      continue;
    }
    let creds;
    try {
      creds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
    } catch {
      notifySubBotEvent({ number: dir.name, title: '\u26A0\uFE0F No se auto-conectó', detail: 'No se pudo leer su sesión.', kind: 'unreadable-creds' });
      notice(`Sub-bot ${dir.name}: no se pudo leer su sesión, no se arranca.`);
      skipped++;
      continue;
    }
    if (creds.fstop === true) {
      notifySubBotEvent({ number: dir.name, title: '\u23F8\uFE0F No se auto-conectó', detail: 'Está detenido (.stop). Usa .serbot para reconectarlo.', kind: 'stopped', whatsapp: false });
      notice(`Sub-bot ${dir.name}: detenido, no se auto-conecta (usa Reconectar).`);
      skipped++;
      continue;
    }
    try {
      await connectSubBot({
        number: dir.name,
        useCode: false,
        emit: async (event) => {
          if (event.type === 'connected') notice(`Sub-bot ${dir.name} conectado.`);
          else if (event.type === 'closed') {
            const reason = event.kind === 'bad-session' ? 'sesión inválida, se borró'
              : event.kind === 'logged-out' ? 'sesión cerrada desde el teléfono'
              : event.kind === 'retries-exhausted' ? 'se agotaron los reintentos'
              : event.kind === 'stopped' ? 'detenido'
              : 'desconectado';
            notice(`Sub-bot ${dir.name}: ${reason}.`);
          } else if (event.type === 'version-error') notice(`Sub-bot ${dir.name}: no se pudo obtener la versión de WhatsApp Web.`);
          else if (event.type === 'invalid-token') notice(`Sub-bot ${dir.name}: token inválido.`);
        },
      });
      started++;
    } catch (e) {
      notifySubBotEvent({ number: dir.name, title: '\u26A0\uFE0F No se auto-conectó', detail: `Error al arrancar: ${e?.message || e}`, kind: 'startup-error' });
      notice(`Sub-bot ${dir.name}: error al arrancar (${e?.message || e}).`);
      skipped++;
    }
  }
  return { started, skipped };
}
