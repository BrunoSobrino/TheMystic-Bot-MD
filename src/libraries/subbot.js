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
 *   { type: 'connected', viaToken, webOnly }   la sesión abrió (sub-bot conectado)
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

import { areJidsSameUser, DisconnectReason, jidNormalizedUser, makeCacheableSignalKeyStore, useMultiFileAuthState, useSingleFileAuthState } from 'baileys';
import NodeCache from 'node-cache';
import P from 'pino';
import fs from 'fs';
import { EventEmitter } from 'events';
import { makeWASocket } from './simple.js';
import { fetchLatestWaVersion } from './wa-version.js';
import store from './store.js';
import { reportError } from './errorReport.js';
import { editRestartNotice } from './restart-notice.js';
import { ensureSubBotPanelPassword } from './subbotPanelAuth.js';
import { elaina150ViewOnceOptions, elaina150ShouldFlipToAndroid } from './elaina150.js';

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
const STABILITY_RESET_MS = 30 * 1000;
// Detalle de logout explícito en el error de stream (heurística de
// Marimo, reimplementada; sin verificar contra los 401 reales de
// Bruno: el detalle crudo queda en el diagnóstico P5 para ajustarla).
const HARD_LOGOUT_RE = /device_removed|logged_out|deleted/i;
// Archivo persistente del enfriamiento (sobrevive a reinicios):
// ./src/session/subbot-restrictions.json (número -> { until, count }).
const SUBBOT_RESTRICTIONS_FILE = './src/session/subbot-restrictions.json';

// Chrome actual en Android (estable, verificado 2026-12-11). Ver el
// comentario en main.js: la versión (browser[2]) NO se transmite a
// WhatsApp; corregirla es higiene + diagnóstico, no huella de red.
export const SUBBOT_CHROME_VERSION = '159.0.8154.58';
// El código de emparejamiento vale 60 s (igual que P2 del #604).
const CODE_WINDOW_MS = 60 * 1000;
// Aviso de clave del panel tras el primer open (P-F, como el welcome
// del principal que espera 15 s para no parecer automatizado).
const PANEL_PASSWORD_DELAY_MS = 15 * 1000;
// Copias de sesión antes de purgar en un 401 (P-E): gitignorado
// (jadibts está en .gitignore) y NUNCA se suben a ningún PR.
const SUBBOT_BACKUP_DIR = './jadibts/backups';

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

// Edad de la sesión en ms (Date.now() - mtime del archivo de sesión),
// o null si no se puede leer (sesión borrada, sin archivo).
function subBotSessionAgeMs(number) {
  // Sesión de un solo archivo (nueva) o creds.json de la carpeta
  // multi-archivo (existente): la edad se lee del archivo que exista.
  try {
    return Date.now() - fs.statSync(sessionFile(number)).mtimeMs;
  } catch {}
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
function streamErrorDetail(error) {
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
// (401 a los 43 s del 2026-12-11). El idiom ya existe
// en index.js (formatearNumeroTelefono); aquí se usa el regex estricto
// para no tocar tampoco longitudes inválidas (p. ej. un `5211...` ya
// corrupto no se vuelve a tocar). Se mantiene exportado: la suite de
// regresión del #608 lo extrae por nombre para probarlo directo.
export function normalizeMxNumber(number) {
  const digits = String(number || '').replace(/[^0-9]/g, '');
  if (/^52\d{10}$/.test(digits)) return '521' + digits.slice(2);
  return digits;
}

// Formato corto de una edad en ms para los avisos (12 min, 3 h, 45 s).
function formatSubBotAge(ms) {
  if (ms == null) return 'desconocida';
  if (ms < 60000) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)} min`;
  return `${Math.floor(ms / 3600000)} h`;
}

// (Sin sleep: el código MYSTIC se emite sin esperar 5 s; el usuario
// tarda más que eso en leer y teclear el código.)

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

// Archivo único de sesión de un sub-bot (Fase 3): ./jadibts/<número>.json
// (auth de un solo archivo de Baileys2027, el mismo del bot principal
// MysticSession.json). Un archivo por
// número; el token de auth es el único que lo escribe (atómico,
// tmp + rename, modo 0600).
export function sessionFile(number) {
  return `./jadibts/${normalizeNumber(number)}.json`;
}

// ¿Tiene este número una sesión guardada (de un solo archivo o
// multi-archivo)? La usa el panel para decidir si es nuevo (QR/código)
// o reconexión.
export function hasSubBotSession(number) {
  const clean = normalizeNumber(number);
  if (!clean) return false;
  try {
    if (fs.existsSync(sessionFile(clean))) return true;
  } catch {}
  try {
    if (fs.existsSync(`${sessionFolder(clean)}/creds.json`)) return true;
  } catch {}
  return false;
}

// ¿La sesión de este número sigue en multi-archivo (carpeta con
// creds.json)? Las sesiones existentes NO se migran a la fuerza: se
// siguen leyendo y escribiendo en su carpeta; solo los vínculos nuevos
// usan el archivo único.
function isLegacySession(number) {
  try {
    return fs.existsSync(`${sessionFolder(normalizeNumber(number))}/creds.json`);
  } catch {
    return false;
  }
}

// Escritura atómica (tmp + rename, modo 0600) para los archivos que
// este código escribe a mano (restaurar un token, limpiar la marca
// vieja de creds.json). El token de auth de un solo archivo ya escribe
// atómico por su cuenta (Baileys2027).
function atomicWriteFile(file, content) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}

// Copia la sesión a ./jadibts/backups/ antes de borrarla en un 401
// (P-E). Se llama DESPUÉS de saveCreds (flush), así la copia tiene
// las creds al día. Devuelve el nombre de la copia o null si no se
// pudo. La carpeta es gitignorada y la copia NUNCA se sube a ningún PR.
function backupSubBotSession(number) {
  const clean = normalizeNumber(number);
  if (!clean) return null;
  const src = isLegacySession(clean) ? `${sessionFolder(clean)}/creds.json` : sessionFile(clean);
  try {
    fs.mkdirSync(SUBBOT_BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = `${SUBBOT_BACKUP_DIR}/${clean}-${stamp}.json`;
    fs.copyFileSync(src, dest);
    return `${clean}-${stamp}.json`;
  } catch {
    return null;
  }
}

// Borra SOLO la sesión (archivo único o creds.json de la carpeta),
// sin tocar la config del panel (config.json, imagen) ni la marca de
// detenido. La usa el 405 con versión fresca: hay que re-vincular,
// pero la personalización y la clave del panel se conservan.
function removeSubBotSession(number) {
  const clean = normalizeNumber(number);
  if (!clean) return;
  try {
    if (isLegacySession(clean)) fs.unlinkSync(`${sessionFolder(clean)}/creds.json`);
    else fs.unlinkSync(sessionFile(clean));
  } catch {}
}

// Purga completa de la sesión de un sub-bot (bad-session, 401): borra
// la sesión (archivo único o carpeta multi-archivo entera, como
// antes) y la marca de detenido. La config del panel vive en la
// carpeta multi-archivo, así que en ese caso se borra con ella (igual
// que antes); en archivo único la carpeta de config se borra también
// para que "eliminar" siga dejando todo limpio.
function purgeSubBotSession(number) {
  const clean = normalizeNumber(number);
  if (!clean) return;
  removeSubBotSession(clean);
  try { fs.rmSync(sessionFolder(clean), { recursive: true, force: true }); } catch {}
  try { fs.unlinkSync(stoppedSidecarPath(clean)); } catch {}
}

// Marca de "detenido" (.stop / Desconectar del panel): archivo sidecar
// ./jadibts/<número>.stopped (vacío; su presencia es la marca). NO
// vive en la sesión: antes era `fstop` dentro de creds.json y cada
// cambio reescribía el archivo entero (read-modify-write sin lock,
// P-D/H5: un creds.update de Baileys entre la lectura y la escritura
// se perdía). El archivo de sesión ahora solo lo toca el token de auth.
function stoppedSidecarPath(number) {
  return `./jadibts/${normalizeNumber(number)}.stopped`;
}

// Recuerda si un sub-bot se detuvo a propósito (.stop o Desconectar del
// panel): se guarda en el sidecar (ver arriba), que es lo que lee el
// arranque automático (initializeSubBots) para NO volver a conectarlo
// al reiniciar el bot. Al reconectar se quita, así la última decisión
// es la que manda.
export function setSubBotStopped(number, stopped) {
  const clean = normalizeNumber(number);
  if (!clean) return false;
  // Sidecar: crear o borrar; la sesión NO se toca.
  try {
    fs.mkdirSync('./jadibts', { recursive: true });
    if (stopped) fs.writeFileSync(stoppedSidecarPath(clean), '');
    else fs.unlinkSync(stoppedSidecarPath(clean));
  } catch {}
  // Limpieza única de la marca vieja: si la carpeta multi-archivo
  // todavía trae `fstop` en su creds.json, se quita la clave (sin
  // reescribir nada más) para que la última decisión mande también
  // tras un reinicio. Solo se TOCA para quitar la marca, nunca para
  // ponerla: la marca vive en el sidecar.
  if (!stopped) {
    try {
      const credsPath = `${sessionFolder(clean)}/creds.json`;
      const creds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
      if ('fstop' in creds) {
        delete creds.fstop;
        atomicWriteFile(credsPath, JSON.stringify(creds));
      }
    } catch {}
  }
  return true;
}

// ¿Está detenido este sub-bot? Vale el sidecar; si no hay sidecar,
// vale la marca vieja en creds.json (sesiones multi-archivo que aún
// no pasaron por setSubBotStopped con este cambio).
export function isSubBotStopped(number) {
  const clean = normalizeNumber(number);
  if (!clean) return false;
  try {
    if (fs.existsSync(stoppedSidecarPath(clean))) return true;
  } catch {}
  try {
    const creds = JSON.parse(fs.readFileSync(`${sessionFolder(clean)}/creds.json`, 'utf-8'));
    if (creds.fstop === true) return true;
  } catch {}
  return false;
}

function normalizeNumber(number) {
  // Un JID LID trae sufijo (ej. 5219833079450:5@lid): se quita el
  // ":5" para que el número coincida con la carpeta de sesión.
  return String(number || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

// (setSubBotStopped / isSubBotStopped viven arriba, junto a los
// helpers de sesión: la marca de detenido es un sidecar, no `fstop`
// dentro de creds.json.)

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
  if (number) purgeSubBotSession(number);
  return true;
}

/*
 * Conecta un sub-bot. `number` es el número a vincular (solo dígitos),
 * `useCode` pide código de emparejamiento en vez de QR, `token` es un
 * token base64 de sesión (opcional, como `.serbot <token>`), `webOnly`
 * deja la sesión en Web todo el rato (para cuentas en riesgo). Con
 * spoofAndroid activo el flip está cancelado en todos los modos y el
 * login Android lo pone el spoof, también en --web.
 * Devuelve un handle `{ number, cancel }` para cancelar la conexión
 * mientras espera el escaneo/código.
 */
// Cuántas veces se envía el QR antes de cancelar por no vincular a
// tiempo (el QR expira a los 60 s el primero y a los 20 s los
// siguientes; Baileys genera uno nuevo mientras queden refs).
const MAX_QR_ATTEMPTS = 3;

export async function connectSubBot({ number, useCode = false, token = null, webOnly = false, emit = () => {} }) {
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
  if (already && already.ws?.readyState === 1 && !already.fstop) {
    await emit({ type: 'closed', kind: 'already-connected' });
    return { number: uniqid, cancel() {} };
  }
  // Socket anterior detenido con .stop (fstop, aún en su espera de
  // 5 s o ya cerrándose) o muerto (readyState 2/3): se saca de
  // global.conns ANTES de crear el socket nuevo. Si se quedaba, el
  // primer .code tras un .stop chocaba con ese socket y su cierre
  // se reportaba como "Motivo desconocido" / "Razón desconocida.
  // : close" en vez de reconectar limpio (2026-12-11).
  if (already && (already.fstop || already.ws?.readyState === 2 || already.ws?.readyState === 3)) {
    removeFromConns(already);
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
    // Modo Web: vive en el handle (el intento), no en una variable
    // suelta, para que pickSubBrowser lo vea igual tras cada re-inicio
    // de start() (405) y cada creloadHandler (515/restart).
    webOnly: !!webOnly,
    // Código MYSTIC del intento (P-B): se pide una sola vez y se
    // reutiliza vigente (< 60 s); vive en el handle para que sobreviva
    // a los re-inicios de start() y a los reinicios de creloadHandler.
    pairingCode: null,
    pairingCodeAt: 0,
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
    fs.mkdirSync('./jadibts', { recursive: true });

    // Restaurar la sesión desde un token (.serbot <token base64>).
    // En archivo único el token (solo creds) se guarda como
    // { creds }: el backend de un solo archivo lee `creds` de ahí y
    // las claves empiezan vacías. En multi-archivo va a creds.json
    // como antes. Escritura atómica (P-D).
    if (currentToken) {
      try {
        const creds = JSON.parse(Buffer.from(currentToken, 'base64').toString('utf-8'));
        if (isLegacySession(uniqid)) {
          atomicWriteFile(`${sessionFolder(uniqid)}/creds.json`, JSON.stringify(creds, null, '\t'));
        } else {
          atomicWriteFile(sessionFile(uniqid), JSON.stringify({ creds }, null, '\t'));
        }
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

    // Sesión: archivo único para vínculos nuevos; multi-archivo solo
    // si la carpeta con creds.json ya existe (Fase 3, sin migración
    // forzada: las sesiones existentes se siguen leyendo en su
    // carpeta). El backend de un solo archivo es el mismo del bot
    // principal (MysticSession.json): escribe atómico (tmp + rename,
    // modo 0600) y solo lo toca el token de auth.
    const legacy = isLegacySession(uniqid);
    const { state, saveCreds, flush: flushSession } = legacy
      ? await useMultiFileAuthState(sessionFolder(uniqid))
      : await useSingleFileAuthState(sessionFile(uniqid));
    // La sesión ya existía antes de este intento (tiene identidad
    // guardada): un 401 antes del primer `open` no es una sesión que
    // nació muerta (ver el gate 401 en connectionUpdate).
    hadRegisteredCreds = !!state.creds?.me;
    const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
    const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
    // P-A + H3: tupla corregida (Chrome actual, no '20.0.04' ni
    // '2.0.0'), pero el flip a Android solo con sesión registrada Y
    // persistida (creds.me + registered). Sin registrar se usa Web,
    // que es lo que pide WhatsApp Business para vincular; al recargar
    // con la sesión ya registrada se pasa a Android para no perder el
    // view-once. En modo Web (webOnly) NO hay flip: la sesión se
    // queda en Web aunque ya esté registrada (un cliente real de Web
    // nunca cambia de plataforma; contrapartida: en Web no se ve el
    // view-once).
    const pickSubBrowser = () => {
      if (handle.webOnly) return ['Ubuntu', 'Chrome', SUBBOT_CHROME_VERSION];
      const registered = !!(state.creds && state.creds.me && state.creds.registered);
      // Flip CANCELADO con spoofAndroid activo (ver elaina150.js): la
      // tupla se queda Web y el login Android lo pone el spoof.
      if (registered && elaina150ShouldFlipToAndroid()) return ['Android', 'Chrome', SUBBOT_CHROME_VERSION];
      return useCode ? ['Ubuntu', 'Chrome', SUBBOT_CHROME_VERSION] : ['TheMystic-Bot-MD', 'Safari', SUBBOT_CHROME_VERSION];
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
      // Elaina 1.5.0 fases 4-5: placeholder resend
      // view-once + spoofAndroid en el login, también en modo --web.
      // El flip Web->Android queda CANCELADO con el spoof activo
      // (instrucción de Bruno para probarlo de verdad); reactivarlo es
      // poner spoofAndroid en false en elaina150.js. Nunca probar con
      // la cuenta marcada en reposo hasta el 2026-12-18.
      viewOnce: elaina150ViewOnceOptions(),
      // P-F: como el principal. El sub-bot no pone presencia online
      // al conectar: un cliente real no anuncia nada al conectar.
      markOnlineOnConnect: false,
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
        // (archivo único o carpeta multi-archivo) se reusa tal cual, así
        // que reconecta sin reescanear. Si la búsqueda falla, se sigue
        // con la versión que ya se tenía (no se lanza error: un reintento
        // con la vieja es mejor que no reconectar). Sin logs: ya se
        // corroboró que el refresco funciona y los avisos eran ruido.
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
      // Flush inmediato para .restart (ver main.js). La sesión
      // multi-archivo heredada no trae flush: sus claves se
      // escriben al momento y saveCreds basta.
      conn.flushSession = flushSession || saveCreds;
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

    // Pide el código MYSTIC UNA sola vez por intento (P-B). Si ya hay
    // uno vigente (< 60 s) se re-registra EL MISMO en el socket actual
    // (la librería, de Baileys2027, lo ata al socket nuevo) sin
    // mandar otro mensaje: el usuario ya lo tiene. Solo se pide uno
    // nuevo si expiró o si el intento se canceló. El código nunca se
    // escribe en logs. Sin el sleep de 5 s que tenía el productivo:
    // el usuario tarda más que eso en leer y teclear el código.
    async function ensurePairingCode() {
      if (state.creds && state.creds.registered) return null;
      // Número mexicano normalizado (idempotente): solo se agrega el
      // `1` si viene sin él; si ya viene como `521` + 10 dígitos no se
      // toca (antes se duplicaba y el pairing pedía el código para
      // otro número).
      const senderNumber = normalizeMxNumber(uniqid);
      const now = Date.now();
      if (handle.pairingCode && now - handle.pairingCodeAt < CODE_WINDOW_MS) {
        // Reutilizar: mismo código, sin re-emitir (P-B).
        try {
          await conn.requestPairingCode(senderNumber, handle.pairingCode);
        } catch {}
        return handle.pairingCode;
      }
      // Código de emparejamiento personalizado: 'MYSTIC' + 2 dígitos aleatorios (8 caracteres).
      const pairingCode = 'MYSTIC' + String(Math.floor(Math.random() * 100)).padStart(2, '0');
      const code = await conn.requestPairingCode(senderNumber, pairingCode);
      handle.pairingCode = code;
      handle.pairingCodeAt = Date.now();
      await emit({ type: 'code-requested' });
      await emit({ type: 'code', code });
      // P2: se anota cuándo se envió el código para no re-emitir
      // otro antes de que expire (60 s).
      lastCodeAt.set(uniqid, Date.now());
      return code;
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
        // Cada evento qr es una oportunidad de (re)pedir el código,
        // pero P-B manda pedirlo UNA vez por intento: el qr repetido
        // solo re-registra el mismo código vigente.
        try {
          await ensurePairingCode();
        } catch {}
      }

      if (connection === 'close') {
        // El socket murió: el timer de estabilidad de este socket ya
        // no tiene nada que resetear (el socket nuevo, si lo hay, arma
        // el suyo al abrir).
        clearStabilityTimer();
        const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode;
        const retries = number() ? global.dataconst[number()] : undefined;
        // Detenido intencional (.stop o panel): fstop manda sobre
        // cualquier statusCode, salvo un 401 real (loggedOut), que
        // sigue su gate de abajo. El cierre de .stop llega sin
        // statusCode (conn.end()/ws.close() local) o con 428, y
        // antes caía al else final: aviso "Motivo desconocido",
        // emit 'unknown' y hasta creloadHandler reconectando un
        // sub-bot que el usuario acababa de detener (2026-12-11).
        if (conn.fstop && statusCode !== DisconnectReason.loggedOut) {
          notifySubBotEvent({ number: uniqid, title: '\u23F8\uFE0F Detenido', detail: 'Se detuvo con .stop o desde el panel. Usa .serbot para reconectarlo.', kind: 'stopped', statusCode, whatsapp: false });
          await emit({ type: 'closed', kind: 'stopped', statusCode, retries });
          finishPending();
          removeFromConns(conn);
          return;
        }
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
          // la versión fresca, entonces sí es sesión mala: se borra la
          // sesión (archivo único o creds.json) y se vuelve a vincular
          // (QR/código). El flag evita el bucle de 405.
          if (!retried405) {
            retried405 = true;
            await creloadHandler(true).catch(console.error);
            return;
          }
          removeSubBotSession(uniqid);
          // La sesión borrada ya no vale: el próximo vínculo pide un
          // código nuevo (no se reutiliza el del intento anterior).
          handle.pairingCode = null;
          handle.pairingCodeAt = 0;
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: 'Sesión inválida (405 con versión fresca). Se borró la sesión, hay que volver a vincular con .serbot.', kind: 'bad-405', statusCode });
          // Sin limpiar el token el reintento volvería a escribir el mismo
          // token inválido y caería en un bucle de 405.
          currentToken = null;
          return start();
        }
        if (statusCode === DisconnectReason.badSession) {
          // P-E: antes de purgar, flush y copia de la sesión (la copia
          // es gitignorada y NUNCA se sube a ningún PR).
          try { await saveCreds(); } catch {}
          const backupBadSession = backupSubBotSession(uniqid);
          notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: `Sesión inválida (bad-session). Se borró la sesión${backupBadSession ? ` (copia guardada: ${backupBadSession})` : ''}, hay que volver a vincular con .serbot.`, kind: 'bad-session', statusCode });
          await emit({ type: 'closed', kind: 'bad-session', statusCode, retries });
          purgeSubBotSession(uniqid);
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
          // P-E: antes de purgar, flush y copia de la sesión (sin la
          // copia, el 401 se lleva la única evidencia de qué tenía la
          // sesión). La edad se leyó ANTES del flush: saveCreds
          // reescribe el archivo y su mtime pasaría a ser "ahora".
          // La copia es gitignorada y NUNCA se sube a ningún PR.
          try { await saveCreds(); } catch {}
          const backup401 = backupSubBotSession(uniqid);
          const diag = ` [sesión: ${formatSubBotAge(sessionAgeMs)} · browser: ${connectionOptions.browser.join('/')} · otro intento: ${otherPending ? 'sí' : 'no'}${backup401 ? ` · copia: ${backup401}` : ''}]${detail401 ? ` · detalle 401: ${detail401.slice(0, 200)}` : ''}`;
          const newSessionNote = sessionAgeMs != null && sessionAgeMs < 3600000
            ? ' La sesión tenía menos de 1 hora: WhatsApp está revocando sesiones nuevas en esta cuenta.'
            : '';
          // P3: 2 o más 401 en 30 min: la cuenta puede estar
          // restringida por WhatsApp. Se escribe el enfriamiento de
          // 6 h y el aviso dice que NO se re-vincule todavía.
          const repeated401 = recordSubBot401(uniqid);
          if (repeated401) {
            const untilStr = new Date(repeated401.until).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
            notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: `Este sub-bot se cerró 2 veces seguidas con 401. La cuenta puede estar restringida por WhatsApp: NO lo vuelvas a vincular hasta las ${untilStr}, o la restricción se puede alargar. Se borró la sesión.${newSessionNote}${diag}`, kind: 'logged-out-repeated', statusCode });
            await emit({ type: 'closed', kind: 'logged-out-repeated', statusCode, retries, until: repeated401.until });
          } else {
            notifySubBotEvent({ number: uniqid, title: '\u26A0\uFE0F Desconectado', detail: `Sesión cerrada desde el teléfono (logged-out). Se borró la sesión, hay que volver a vincular con .serbot.${newSessionNote}${diag}`, kind: 'logged-out', statusCode });
            await emit({ type: 'closed', kind: 'logged-out', statusCode, retries });
          }
          purgeSubBotSession(uniqid);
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
        // El 401 NO se resetea aquí (gate P-A): el reseteaba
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
        // Si el .restart se pidió desde este sub-bot, el aviso lo
        // mandó él y solo él puede editarlo al volver (el principal
        // lo deja pasar). requireBotMatch: un sub-bot nunca consume
        // el aviso del principal ni uno viejo sin identidad.
        editRestartNotice(conn, { requireBotMatch: true }).catch(() => {});
        await emit({ type: 'connected', viaToken: !!currentToken, webOnly: handle.webOnly });
        // Conectado (activado): ya NO se avisa por WhatsApp al dueño
        // (antes: '✅ Conectado', solo WhatsApp, sin registro en
        // Errores). El estado en vivo del panel sigue mostrando el
        // sub-bot conectado; solo se quita el mensaje de WhatsApp.
        // Clave del panel del sub-usuario: se genera sola la primera
        // vez que el sub-bot se conecta (si ya tiene, no hace nada) y
        // se le manda a su dueño por WhatsApp con el bot principal.
        // No se registra la clave en consola ni en logs. Si falla, no
        // rompe la conexión.
        // P-F: la clave NO se manda al instante al conectar (antes
        // salía inmediata): se espera 15 s, como la bienvenida del
        // principal, para no parecer automatizado. Si el sub-bot ya
        // no está conectado cuando vence el plazo, no se manda.
        try {
          const { password, isNew } = ensureSubBotPanelPassword(uniqid);
          if (isNew && password && global.conn?.user) {
            const panelLine = global.panelUrl ? `Panel: ${global.panelUrl}\n` : '';
            const text = `🔐 *Acceso al panel de tu sub-bot*\n${panelLine}Usuario: ${uniqid}\nClave: ${password}\nGuárdala bien, solo se muestra una vez. Puedes cambiarla desde tu panel.\n\n⚠️ Aviso: el dueño del panel puede leer los chats de este sub-bot.`;
            setTimeout(() => {
              try {
                // Solo si el socket actual del intento sigue vivo: los
                // sockets viejos quedan en global.conns hasta el
                // siguiente `open` (H8), así que buscar en conns no
                // basta para saber si sigue conectado.
                if (cancelled || conn?.ws?.readyState !== 1) return;
                global.conn.sendMessage(uniqid + '@s.whatsapp.net', { text }).catch(() => {});
              } catch {}
            }, PANEL_PASSWORD_DELAY_MS);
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
// (sidecar .stopped, o el fstop viejo en creds.json, por .stop o
// Desconectar) NO se arranca.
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
  // Sesiones guardadas: carpetas multi-archivo (existentes) Y archivos
  // únicos .json (nuevos). Una carpeta de solo config (sin creds.json,
  // p. ej. solo con config.json del panel) NO es una sesión y se ignora,
  // salvo el aviso de siempre si tampoco hay archivo único.
  const numbers = new Set();
  for (const entry of fs.readdirSync('./jadibts', { withFileTypes: true })) {
    if (entry.isDirectory() && /^[0-9]+$/.test(entry.name)) {
      if (fs.existsSync(`./jadibts/${entry.name}/creds.json`)) numbers.add(entry.name);
      else if (!fs.existsSync(sessionFile(entry.name))) {
        notifySubBotEvent({ number: entry.name, title: '\u26A0\uFE0F No se auto-conectó', detail: 'No tiene sesión guardada. Hay que vincularlo con .serbot.', kind: 'no-creds' });
        skipped++;
      }
    } else if (entry.isFile() && /^([0-9]+)\.json$/.test(entry.name)) {
      numbers.add(entry.name.replace(/\.json$/, ''));
    }
  }
  for (const number of numbers) {
    // Marca de detenido (sidecar o fstop viejo en creds.json): no se arranca.
    if (isSubBotStopped(number)) {
      notifySubBotEvent({ number, title: '\u23F8\uFE0F No se auto-conectó', detail: 'Está detenido (.stop). Usa .serbot para reconectarlo.', kind: 'stopped', whatsapp: false });
      notice(`Sub-bot ${number}: detenido, no se auto-conecta (usa Reconectar).`);
      skipped++;
      continue;
    }
    // La sesión tiene que leerse (si el archivo está corrupto, no se arranca).
    let readable = false;
    try {
      if (isLegacySession(number)) {
        JSON.parse(fs.readFileSync(`./jadibts/${number}/creds.json`, 'utf-8'));
      } else {
        const data = JSON.parse(fs.readFileSync(sessionFile(number), 'utf-8'));
        if (!data || typeof data !== 'object' || !data.creds) throw new Error('sin creds');
      }
      readable = true;
    } catch {
      readable = false;
    }
    if (!readable) {
      notifySubBotEvent({ number, title: '\u26A0\uFE0F No se auto-conectó', detail: 'No se pudo leer su sesión.', kind: 'unreadable-creds' });
      notice(`Sub-bot ${number}: no se pudo leer su sesión, no se arranca.`);
      skipped++;
      continue;
    }
    try {
      await connectSubBot({
        number,
        useCode: false,
        emit: async (event) => {
          if (event.type === 'connected') notice(`Sub-bot ${number} conectado.`);
          else if (event.type === 'closed') {
            const reason = event.kind === 'bad-session' ? 'sesión inválida, se borró'
              : event.kind === 'logged-out' ? 'sesión cerrada desde el teléfono'
              : event.kind === 'retries-exhausted' ? 'se agotaron los reintentos'
              : event.kind === 'stopped' ? 'detenido'
              : 'desconectado';
            notice(`Sub-bot ${number}: ${reason}.`);
          } else if (event.type === 'version-error') notice(`Sub-bot ${number}: no se pudo obtener la versión de WhatsApp Web.`);
          else if (event.type === 'invalid-token') notice(`Sub-bot ${number}: token inválido.`);
        },
      });
      started++;
    } catch (e) {
      notifySubBotEvent({ number, title: '\u26A0\uFE0F No se auto-conectó', detail: `Error al arrancar: ${e?.message || e}`, kind: 'startup-error' });
      notice(`Sub-bot ${number}: error al arrancar (${e?.message || e}).`);
      skipped++;
    }
  }
  return { started, skipped };
}
