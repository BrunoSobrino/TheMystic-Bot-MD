// Helpers canónicos para JIDs con LID (auditoría LID 2026-12-07).
// En grupos con LID el mismo usuario/bot aparece en varias formas:
//   - teléfono: 5219833079450@s.whatsapp.net
//   - LID decodificado: 5219833079450@lid
//   - LID crudo con sufijo de dispositivo: 5219833079450:5@lid
//   - LID opaco (no es el teléfono): 1192804525580827@lid
// `jidNormalizedUser` NO iguala `@lid` con `@s.whatsapp.net` (solo quita
// el `:N` y normaliza `c.us`). Por eso las comparaciones directas y los
// `split('@')[0]` fallan. Usar estos helpers en vez de comparar a mano.
import { areJidsSameUser, jidNormalizedUser } from 'baileys';

// Dígitos del número, sin dominio ni sufijo de dispositivo.
// phoneOf('5219833079450:5@lid') === '5219833079450'
// phoneOf('5219833079450@s.whatsapp.net') === '5219833079450'
// OJO: con un LID opaco (p. ej. 1192804525580827@lid) devuelve los dígitos
// del LID, que NO son un teléfono; no usarlo para construir wa.me/ ni
// para llamar a APIs que esperan un número de teléfono real.
export const phoneOf = (jid) =>
  String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

// Alias corto, mismo que el `num()` de los juegos.
export const numOf = phoneOf;

// true si dos JIDs son el mismo usuario, sin importar dominio ni `:N`.
// sameUserJid('5219833079450:5@lid', '5219833079450@s.whatsapp.net') === true
export const sameUserJid = (a, b) => {
  if (!a || !b) return false;
  try {
    return areJidsSameUser(a, b);
  } catch {
    return false;
  }
};

// --- Mapeo LID -> teléfono persistido en la DB ---------------------------
// Un LID opaco (p. ej. 1192804525580827@lid) NO se puede relacionar con su
// teléfono por los dígitos, y `resolveUser` (caché en memoria de Baileys)
// se vacía al reiniciar. Sin un mapeo persistido, tras un reinicio el bot
// no encuentra el registro real del usuario (que está bajo su teléfono) y
// crea uno vacío bajo el LID, o `_user` llega undefined y el handler se
// rompe al leer `.level` (error visto con `.play` 2026-12-08).
// El mapeo se aprende cada vez que el bot ve el LID y el teléfono juntos
// (participantAlt/remoteJidAlt del mensaje, o resolveUser con caché tibia)
// y se guarda en `global.db.data.lidMapping`, que se persiste con la DB.
// Así, una vez aprendido, el registro real se encuentra aunque la caché
// en memoria esté fría.
export function lidMap() {
  try {
    if (typeof global !== 'undefined' && global.db?.data) {
      if (typeof global.db.data.lidMapping !== 'object' || global.db.data.lidMapping === null) {
        global.db.data.lidMapping = {};
      }
      return global.db.data.lidMapping;
    }
  } catch { /* sin DB: no hay mapeo persistido */ }
  return {};
}

const isLidJid = (jid) => String(jid || '').includes('@lid');
const isPhoneJid = (jid) => {
  const s = String(jid || '');
  return s.endsWith('@s.whatsapp.net') || s.endsWith('@c.us');
};

// Guarda LID -> teléfono. No pisa un mapeo distinto ya guardado.
export function learnLidMapping(lidJid, phoneJid) {
  try {
    if (!lidJid || !phoneJid) return false;
    const lid = jidNormalizedUser(lidJid);
    const phone = jidNormalizedUser(phoneJid);
    if (!isLidJid(lid) || !isPhoneJid(phone)) return false;
    if (sameUserJid(lid, phone)) return false; // LID no opaco: no hace falta
    const map = lidMap();
    if (map[lid] && map[lid] !== phone) return false; // no pisar otro teléfono
    map[lid] = phone;
    return true;
  } catch {
    return false;
  }
}

// Teléfono para un LID: primero la caché en memoria de Baileys, luego el
// mapeo persistido en la DB. null si no se puede resolver.
export function phoneForLid(conn, lidJid) {
  if (!lidJid) return null;
  try {
    const resolved = conn?.resolveUser?.(lidJid);
    if (resolved?.jid && isPhoneJid(resolved.jid)) return resolved.jid;
  } catch { /* seguir */ }
  try {
    const lid = jidNormalizedUser(lidJid);
    const phone = lidMap()[lid];
    if (phone && isPhoneJid(phone)) return phone;
  } catch { /* seguir */ }
  return null;
}

// Aprende el mapeo LID -> teléfono a partir de un mensaje: el remitente
// crudo puede ser LID y el mensaje traer el teléfono en participantAlt /
// remoteJidAlt (o resolverlo con la caché). No rompe nunca el handler.
export function learnLidMappingFromMessage(conn, m) {
  try {
    if (!m || !conn) return false;
    const raw = conn.decodeJid?.(m.key?.participant || m.key?.remoteJid || '') || '';
    const alt = m.key?.participantAlt || m.key?.remoteJidAlt || '';
    // El remitente resuelto (m.sender) ya prefiere el teléfono si lo conoce.
    const sender = m.sender || '';
    let lid = null;
    let phone = null;
    if (isLidJid(raw)) lid = raw;
    if (isPhoneJid(alt)) phone = alt;
    if (!phone && sender && isPhoneJid(sender) && lid) phone = sender;
    if (!lid && sender && isLidJid(sender)) {
      // El remitente es LID pero el teléfono llegó por otro lado.
      lid = sender;
      if (!phone && alt && isPhoneJid(alt)) phone = alt;
    }
    if (!lid || !phone) {
      // Intentar resolver el LID crudo con la caché y guardar el resultado.
      if (lid) {
        const p = phoneForLid(conn, lid);
        if (p) return learnLidMapping(lid, p);
      }
      return false;
    }
    return learnLidMapping(lid, phone);
  } catch {
    return false;
  }
}

// JID canónico de un usuario para usarlo como clave de DB / sesión /
// historial: el teléfono si se puede resolver, si no la clave que ya
// existe en la DB para ese usuario (para no crear un segundo registro),
// y si no el JID decodificado (sin `:N`). Nunca devuelve un JID con `:N`.
export function canonicalUserJid(conn, jid) {
  if (!jid) return jid;
  // 1. Resolver LID -> teléfono con la caché síncrona de Baileys.
  try {
    const resolved = conn?.resolveUser?.(jid);
    if (resolved?.jid) return resolved.jid;
  } catch { /* seguir */ }
  // 1b. Resolver LID -> teléfono con el mapeo persistido en la DB
  // (sobrevive a reinicios con la caché en memoria fría).
  try {
    if (isLidJid(jid)) {
      const phone = phoneForLid(conn, jid);
      if (phone) return phone;
    }
  } catch { /* seguir */ }
  // 2. Buscar en las claves de la DB por número (mismo usuario, otra forma).
  try {
    const users = global.db?.data?.users || {};
    const key = Object.keys(users).find((k) => sameUserJid(k, jid));
    if (key) return key;
  } catch { /* seguir */ }
  // 3. Decodificar (quita `:N`, conserva el dominio).
  try {
    return conn?.decodeJid?.(jid) || jidNormalizedUser(jid) || jid;
  } catch {
    return jid;
  }
}
