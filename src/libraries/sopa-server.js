// Cliente de sesiones de sopa en brunosobrino.tech (2026-12-25).
// El bot crea la sesión firmada con HMAC (SOPA_SECRET o IA_DOCS_KEY,
// que ya comparten bot y servidor), el widget reporta la victoria al
// servidor y el bot consulta/reclama el premio una sola vez. La
// identidad se registra en todas sus formas (número, JID, LID) y se
// puede consultar por cualquiera de ellas sin confusión.
import crypto from 'crypto';
import {canonicalUserJid, phoneForLid, lidMap} from './lid.js';

const BASE = () => process.env.SOPA_API_URL || 'https://brunosobrino.tech/api/sopa';
const secret = () => process.env.SOPA_SECRET || process.env.IA_DOCS_KEY || '';
const hmac = (msg) => crypto.createHmac('sha256', secret()).update(msg).digest('hex');

// Expande una forma de identidad a sus claves equivalentes (igual que
// el servidor): dígitos, @s.whatsapp.net y @lid.
export function expandAlias(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return [];
  const digits = s.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  const out = new Set();
  if (s.includes('@')) out.add(digits + '@' + s.split('@')[1]);
  if (digits) {
    out.add(digits);
    out.add(digits + '@s.whatsapp.net');
    out.add(digits + '@lid');
  }
  return [...out];
}

// Todas las formas conocidas del remitente: sender, participant,
// participantAlt/remoteJidAlt, canónico, teléfono del LID, LID de la
// caché y mapeo persistido en ambos sentidos.
export function senderAliases(conn, m) {
  const forms = new Set();
  const add = (j) => { if (j) expandAlias(j).forEach((a) => forms.add(a)); };
  add(m?.sender);
  add(m?.key?.participant);
  add(m?.key?.participantAlt);
  add(m?.key?.remoteJidAlt);
  if (!m?.isGroup) add(m?.key?.remoteJid);
  try { add(canonicalUserJid(conn, m?.sender)); } catch {}
  try {
    const r = conn?.resolveUser?.(m?.sender);
    add(r?.jid); add(r?.lid);
  } catch {}
  for (const a of [...forms]) {
    if (a.endsWith('@lid')) {
      try { add(phoneForLid(conn, a)); } catch {}
    }
  }
  try {
    const map = lidMap();
    for (const [lid, phone] of Object.entries(map)) {
      if (forms.has(lid) || forms.has(phone)) { add(lid); add(phone); }
    }
  } catch {}
  return [...forms].slice(0, 40);
}

async function post(body) {
  if (!secret()) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(BASE(), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return await r.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Crea la sesión en el servidor. Devuelve {id, token, expiresAt} o
// null si el servidor no responde (el juego sigue por coordenadas).
export async function crearSesionSopa(partida, aliases, ttl = 180) {
  const id = crypto.randomBytes(16).toString('hex');
  const sorted = [...new Set(aliases.flatMap(expandAlias))].slice(0, 40).sort();
  const word = String(partida.palabra).toUpperCase();
  const sig = hmac(['create', id, sorted.join(','), word, partida.fila, partida.columna, partida.direccion || '', ttl].join('|'));
  const out = await post({action: 'create', id, aliases: sorted, word, fila: partida.fila, columna: partida.columna, direccion: partida.direccion || '', ttl, sig});
  return out?.ok ? {id, token: out.token, expiresAt: out.expiresAt} : null;
}

const signed = (action, parts) => {
  const ts = Date.now();
  return {action, ...parts, ts, sig: hmac([action, ...Object.values(parts), ts].join('|'))};
};

export const estadoSesionSopa = (id) => post(signed('status', {id}));
export const reclamarSesionSopa = (id) => post(signed('claim', {id}));
export const cerrarSesionSopa = (id) => post(signed('close', {id}));
// Consulta por cualquier forma: número, JID o LID.
export const buscarSesionSopa = (alias) => post(signed('lookup', {alias: String(alias)}));
