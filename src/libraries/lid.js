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

// Busca el teléfono de un LID opaco en el servidor (USYNC) y lo guarda
// en el mapeo persistido. Fire-and-forget: NO bloquea el handler.
// Se llama cuando llega un mensaje de un LID opaco que aún no está
// mapeado. En privado los mensajes no traen LID + teléfono juntos, así
// que `learnLidMappingFromMessage` nunca lo aprende solo y
// `canonicalUserJid` resolvía a una clave distinta por mensaje
// (registro partido: `.work` acreditaba al teléfono y `.levelup` leía
// un registro vacío bajo el LID). Con el USYNC, a partir del primer
// mensaje con LID el mapeo queda guardado y los mensajes siguientes
// resuelven al teléfono de forma determinista, aunque vengan sin `alt`
// y con la caché fría. Si no hay `getPNForLID`, si falla o si no hay
// teléfono, simplemente no hace nada (el próximo mensaje lo reintenta).
export function ensureLidMapping(conn, lidJid) {
  try {
    if (!conn || !lidJid) return false;
    const lid = jidNormalizedUser(lidJid);
    if (!isLidJid(lid)) return false; // no es LID: nada que mapear
    // Ya resuelto (caché en memoria o mapeo persistido): no hace falta buscar.
    if (phoneForLid(conn, lid)) return false;
    const getPN = conn.signalRepository?.lidMapping?.getPNForLID;
    if (typeof getPN !== 'function') return false;
    Promise.resolve()
      .then(() => getPN.call(conn.signalRepository.lidMapping, lid))
      .then((phone) => { if (phone) learnLidMapping(lid, phone); })
      .catch(() => { /* sin teléfono: el próximo mensaje lo reintenta */ });
    return true;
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

// Claves de DB que pueden ser el registro de un usuario (LID y teléfono).
// El EXP puede quedar partido en dos registros (uno bajo el LID opaco y
// otro bajo el teléfono) cuando el mapeo LID -> teléfono aún no se
// aprendió o la caché resolvió distinto entre despachos: el aviso de
// nivel lee uno y `.levelup` otro, y el usuario ve "faltan 37 de EXP"
// aunque el aviso le dijo que ya puede subir. Devuelve las claves que
// existen en la DB, sin duplicados: la propia, la canónica, las que da
// la caché viva (LID y teléfono) y las ligadas por el mapeo persistido
// (en ambos sentidos). El llamador elige cuál usar (p. ej. la de más EXP).
export function userRecordKeys(conn, jid) {
  const keys = [];
  let users = {};
  try { users = global.db?.data?.users || {}; } catch { users = {}; }
  const add = (k) => {
    if (!k) return;
    let key = k;
    try { key = conn?.decodeJid?.(k) || jidNormalizedUser(k) || k; } catch { /* usar k tal cual */ }
    if (key && !keys.includes(key) && users[key]) keys.push(key);
  };
  try {
    add(jid);
    add(canonicalUserJid(conn, jid));
    // LID y teléfono según la caché viva (si la hay): el registro puede
    // estar bajo el LID aunque la resolución canónica devuelva el
    // teléfono (o al revés), porque la caché se calienta entre despachos.
    try {
      const r = conn?.resolveUser?.(jid);
      if (r?.lid) add(r.lid);
      if (r?.jid) add(r.jid);
    } catch { /* sin caché: seguir con el mapeo */ }
    const map = lidMap();
    const norm = jidNormalizedUser(jid);
    if (map[norm]) add(map[norm]);
    for (const [lid, phone] of Object.entries(map)) {
      if (phone === norm) add(lid);
    }
  } catch { /* sin claves: el llamador usa su fallback */ }
  return keys;
}

// --- Etiqueta legible para listas de grupo (.fantasmas y similares) -----
// En grupo LID participants[].id es el LID opaco: imprimir numOf(id) en
// una tabla AIRich (celdas de texto plano, sin mención que lo reemplace)
// muestra el número LID crudo. La forma teléfono del participante viene
// en participants[].phoneNumber (Baileys 7) y antes se ignoraba.
// resolveDisplayUser() devuelve { label, mentionJid, phoneJid }:
//   label: '@<teléfono>' si se resuelve el teléfono (phoneNumber del
//     participante, caché resolveUser, mapeo persistido o clave de DB),
//     si no '@<username>' del UsernameMappingStore (solo lectura local,
//     sin USync/red por usuario), si no el nombre de contacto/registro,
//     si no el genérico que pase el comando (texto de idioma).
//     NUNCA los dígitos de un LID.
//   mentionJid: JID real para mentions/contextInfo (teléfono si hay,
//     si no el LID normalizado: la identidad es real aunque la etiqueta
//     visible sea nombre/username/genérico).
//   phoneJid: teléfono resuelto o null (para filtros por prefijo).
// Acepta un JID suelto o el objeto participante { id, phoneNumber, lid }.
const displayForms = (target) => {
  if (!target) return [];
  if (typeof target === 'string') return [target];
  return [target.phoneNumber, target.id, target.lid, target.jid].filter(Boolean);
};

export function phoneJidFor(conn, target) {
  const forms = displayForms(target);
  for (const form of forms) {
    if (isPhoneJid(form)) {
      try { return jidNormalizedUser(form); } catch { return form; }
    }
  }
  for (const form of forms) {
    try {
      const canon = canonicalUserJid(conn, form);
      if (canon && isPhoneJid(canon)) return canon;
    } catch { /* seguir con la siguiente forma */ }
    try {
      const phone = phoneForLid(conn, form);
      if (phone && isPhoneJid(phone)) return phone;
    } catch { /* seguir */ }
  }
  return null;
}

export function mentionJidFor(conn, target) {
  const phone = phoneJidFor(conn, target);
  if (phone) return phone;
  const form = displayForms(target).find((f) => isLidJid(f)) || displayForms(target)[0];
  if (!form) return null;
  try { return conn?.decodeJid?.(form) || jidNormalizedUser(form) || form; } catch { return form; }
}

// Nombre usable o null: fuera JIDs y fuera "nombres" que son solo un
// número formateado (getName sin contacto devuelve el LID como si fuera
// teléfono internacional; eso es el LID crudo disfrazado).
const cleanDisplayName = (value, forms) => {
  const name = String(value ?? '').trim();
  if (!name || name.includes('@')) return null;
  if (/^[+\d][\d\s().-]*$/.test(name)) return null;
  const digits = name.replace(/[^0-9]/g, '');
  if (digits && forms.some((f) => phoneOf(f) === digits)) return null;
  return name.slice(0, 60);
};

export async function resolveDisplayUser(conn, target, { generic = 'Usuario', allowPhone = true } = {}) {
  const forms = displayForms(target);
  const phoneJid = phoneJidFor(conn, target);
  const mentionJid = phoneJid || mentionJidFor(conn, target);
  if (allowPhone && phoneJid) return { label: '@' + phoneOf(phoneJid), mentionJid, phoneJid };
  // Username del store local (Baileys2027): getUsernameForLID del store
  // es lectura local; el de conn puede salir a USync y no se usa aquí
  // para no hacer una llamada de red por cada fila de la lista.
  const ownUsername = target && typeof target === 'object' ? String(target.username ?? '').trim().replace(/^@/, '') : '';
  if (ownUsername && !ownUsername.includes('@') && !/^\d+$/.test(ownUsername)) {
    return { label: '@' + ownUsername, mentionJid, phoneJid };
  }
  const lidForm = forms.find((f) => isLidJid(f));
  if (lidForm) {
    try {
      const store = conn?.signalRepository?.usernameMapping;
      if (typeof store?.getUsernameForLID === 'function') {
        const username = await store.getUsernameForLID(lidForm);
        const clean = String(username ?? '').trim().replace(/^@/, '');
        if (clean && !clean.includes('@') && !/^\d+$/.test(clean)) {
          return { label: '@' + clean, mentionJid, phoneJid };
        }
      }
    } catch { /* sin username: seguir con nombre/genérico */ }
  }
  // Nombre: participante, contacto en conn.chats (cualquiera de las
  // formas) o nombre registrado en la DB. Sin conn.getName: sin
  // contacto devuelve el número/LID formateado (ver cleanDisplayName).
  const candidates = [];
  if (target && typeof target === 'object') {
    candidates.push(target.name, target.notify, target.verifiedName);
  }
  try {
    const chats = conn?.chats || {};
    for (const form of [...forms, phoneJid, mentionJid].filter(Boolean)) {
      const chat = chats[form] || chats[jidNormalizedUser(form)];
      if (chat) candidates.push(chat.name, chat.notify, chat.vname, chat.verifiedName);
    }
  } catch { /* sin chats: seguir */ }
  try {
    const users = global.db?.data?.users || {};
    for (const form of [...forms, phoneJid, mentionJid].filter(Boolean)) {
      const entry = users[form] || users[canonicalUserJid(conn, form)];
      if (entry?.name) candidates.push(entry.name);
    }
  } catch { /* sin DB: seguir */ }
  for (const candidate of candidates) {
    const name = cleanDisplayName(candidate, forms);
    if (name) return { label: name, mentionJid, phoneJid };
  }
  return { label: generic, mentionJid, phoneJid };
}

export async function resolveDisplayUsers(conn, targets, options = {}) {
  return Promise.all((targets || []).map((t) => resolveDisplayUser(conn, t, options)));
}
