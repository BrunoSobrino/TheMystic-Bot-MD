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
