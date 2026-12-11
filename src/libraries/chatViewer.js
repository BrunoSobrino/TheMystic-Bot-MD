/*
 * Visor de chats del panel: guarda, POR BOT (principal y sub-bots), los
 * chats y mensajes que ve cada conexión, para mostrarlos en /chats como
 * en WhatsApp Web. store.js llama a attach(conn) en cada bind().
 * Los mensajes se guardan en src/session/chat-viewer.json (sin miniaturas).
 */
import { EventEmitter } from 'events';
import fs from 'fs';

const { normalizeMessageContent, getContentType, jidNormalizedUser, isJidBroadcast } = await import('baileys');

export const chatEvents = new EventEmitter();

const FILE = './src/session/chat-viewer.json';
const MAX_CHATS = 300;
const MAX_MSGS = 150;
const LABEL = { image: '📷 Foto', video: '🎞 Video', audio: '🎤 Audio', sticker: '🏷 Sticker', doc: '📄 Documento', location: '📍 Ubicación', contact: '👤 Contacto', poll: '📊 Encuesta', other: 'Mensaje' };

let bots = {}; // número -> { chats: { jid: {...} }, msgs: { jid: [...] } }
let dirty = false;
const askedGroups = new Set();
try { bots = JSON.parse(fs.readFileSync(FILE, 'utf-8')); } catch {}

// Topes también al cargar: un archivo escrito antes de los topes (o
// editado a mano) no puede quedarse por encima del límite en memoria.
// Devuelve cuántos chats/mensajes recortó.
function pruneBot(b) {
  if (!b || typeof b !== 'object') return 0;
  let cut = 0;
  for (const jid of Object.keys(b.msgs || {})) {
    const list = b.msgs[jid];
    if (Array.isArray(list) && list.length > MAX_MSGS) { cut += list.length - MAX_MSGS; b.msgs[jid] = list.slice(-MAX_MSGS); }
  }
  const keys = Object.keys(b.chats || {});
  if (keys.length > MAX_CHATS) {
    const oldest = keys.sort((a, c) => (b.chats[a]?.ts || 0) - (b.chats[c]?.ts || 0)).slice(0, keys.length - MAX_CHATS);
    cut += oldest.length;
    for (const k of oldest) { delete b.chats[k]; delete b.msgs[k]; }
  }
  return cut;
}
let prunedAtLoad = 0;
if (bots && typeof bots === 'object') for (const n of Object.keys(bots)) prunedAtLoad += pruneBot(bots[n]);
if (prunedAtLoad) dirty = true;

const num = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const bot = (n) => (bots[n] ||= { chats: {}, msgs: {} });
const asNum = (v) => Number(v?.toNumber ? v.toNumber() : v) || 0;
const preview = (m) => m.text || LABEL[m.kind] || '';

// LID -> teléfono cuando la conexión conoce el mapeo (igual que store.js).
function canon(conn, jid) {
  const d = jidNormalizedUser(jid) || jid;
  if (!d.endsWith('@lid')) return d;
  try { return conn.resolveUser?.(d)?.jid || d; } catch { return d; }
}

function parse(m) {
  const c = normalizeMessageContent(m.message);
  const type = c && getContentType(c);
  if (!type || ['protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage'].includes(type)) return null;
  const x = c[type] || {};
  const kinds = {
    conversation: ['text', c.conversation], extendedTextMessage: ['text', x.text],
    imageMessage: ['image', x.caption], videoMessage: ['video', x.caption],
    audioMessage: ['audio'], stickerMessage: ['sticker'], documentMessage: ['doc', x.fileName],
    locationMessage: ['location', x.name], contactMessage: ['contact', x.displayName], pollCreationMessage: ['poll', x.name],
  };
  const [kind, text] = kinds[type] || ['other'];
  const out = { kind, text: text || '' };
  if (x.jpegThumbnail && (kind === 'image' || kind === 'video')) out.thumb = 'data:image/jpeg;base64,' + Buffer.from(x.jpegThumbnail).toString('base64');
  return out;
}

function ingest(conn, m, live) {
  const n = num(conn.user?.id);
  let jid = m.key?.remoteJid;
  if (!n || !jid || isJidBroadcast(jid)) return;
  jid = canon(conn, jid);
  const p = parse(m);
  if (!p) return;
  const b = bot(n);
  const list = (b.msgs[jid] ||= []);
  if (list.some((x) => x.id === m.key.id)) return;
  const group = jid.endsWith('@g.us');
  const msg = { id: m.key.id, fromMe: !!m.key.fromMe, ts: asNum(m.messageTimestamp) || Math.floor(Date.now() / 1000), ...p };
  if (group && !msg.fromMe) msg.who = m.pushName || num(canon(conn, m.key.participant || ''));
  list.push(msg);
  list.sort((a, c) => a.ts - c.ts);
  if (list.length > MAX_MSGS) list.shift();

  const chat = (b.chats[jid] ||= { jid, group, name: '', ts: 0, unread: 0 });
  if (!group && !msg.fromMe && m.pushName) chat.name = m.pushName;
  if (msg.ts >= chat.ts) { chat.ts = msg.ts; chat.last = preview(msg); }
  if (live) chat.unread = msg.fromMe ? 0 : chat.unread + 1;
  const keys = Object.keys(b.chats);
  if (keys.length > MAX_CHATS) {
    const oldest = keys.sort((a, c) => b.chats[a].ts - b.chats[c].ts).slice(0, keys.length - MAX_CHATS);
    for (const k of oldest) { delete b.chats[k]; delete b.msgs[k]; }
  }
  if (group && !chat.name && !askedGroups.has(jid)) {
    askedGroups.add(jid);
    conn.groupMetadata?.(jid).then((g) => { chat.name = g.subject; dirty = true; chatEvents.emit('message', { bot: n, jid, chat }); }).catch(() => {});
  }
  dirty = true;
  if (live) chatEvents.emit('message', { bot: n, jid, chat, msg });
}

export function attach(conn) {
  if (conn.__chatViewer) return;
  conn.__chatViewer = true;
  conn.ev.on('messages.upsert', ({ messages }) => {
    for (const m of messages) { try { ingest(conn, m, true); } catch {} }
  });
  conn.ev.on('messaging-history.set', ({ messages = [] }) => {
    for (const m of messages) { try { ingest(conn, m, false); } catch {} }
  });
}

export const listChats = (n) => Object.values(bots[n]?.chats || {}).sort((a, b) => b.ts - a.ts);
export const getMessages = (n, jid, limit = 100) => (bots[n]?.msgs[jid] || []).slice(-limit);
export function markRead(n, jid) {
  const c = bots[n]?.chats[jid];
  if (c) { c.unread = 0; dirty = true; }
}

// Escritura inmediata a disco (misma que el intervalo de 30 s).
function persistNow() {
  try {
    fs.mkdirSync('./src/session', { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(bots, (k, v) => (k === 'thumb' ? undefined : v)));
  } catch {}
}

// Borrado (Fase 6, control manual de recursos del servidor): borra el
// historial guardado de un bot, o todo. El scoping por rol lo hace
// requireChatAccess / requireOwnerApi en chatRoutes.js. Se persiste de
// inmediato: un reinicio antes de los 30 s no resucita el borrado.
// Devuelve true si había datos que borrar.
export function deleteBotData(n) {
  const b = bots[n];
  const had = !!(b && (Object.keys(b.chats || {}).length || Object.keys(b.msgs || {}).length));
  delete bots[n];
  dirty = true;
  persistNow();
  return had;
}
export function deleteAllData() {
  const had = Object.keys(bots).length > 0;
  bots = {};
  dirty = true;
  persistNow();
  return had;
}

setInterval(() => {
  if (!dirty) return;
  dirty = false;
  persistNow();
}, 30000).unref();
