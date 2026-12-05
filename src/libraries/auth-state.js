// src/libraries/auth-state.js
// Manejo de sesión del bot principal: auth de UN SOLO ARCHIVO (nuevo,
// Baileys2027 PR #8: useSingleFileAuthState) con migración segura desde el
// multi-archivo viejo (carpeta MysticSession/) y fallback al viejo si el
// nuevo no está disponible.
//
// Reglas:
// - La sesión NO debe perderse: migrar nunca borra la carpeta vieja (queda
//   como respaldo) y si el auth nuevo falla al cargar, se vuelve al viejo.
// - Si el Baileys instalado aún no trae useSingleFileAuthState (PR #8 sin
//   fusionar en Baileys2027), se usa el multi-archivo de siempre, sin romper.
// - El archivo único vive en la raíz del repo (MysticSession.json) y está en
//   .gitignore: NUNCA se sube al repo (contiene las credenciales del bot).

import fs from 'fs';
import path from 'path';

// Archivo único de sesión (en la raíz del repo, junto a main.js).
export const SINGLE_FILE = 'MysticSession.json';
// Carpeta del auth multi-archivo viejo (global.authFile).
export const MULTI_FOLDER = 'MysticSession';

// Tipos de clave de señal que guarda Baileys (SignalDataTypeMap). Orden:
// el prefijo más largo primero, para que 'app-state-sync-key' gane a
// 'session' al parsear el nombre del archivo.
const KEY_TYPES = [
  'app-state-sync-version',
  'app-state-sync-key',
  'sender-key-memory',
  'sender-key',
  'pre-key',
  'session',
];

// Parsea un archivo de clave del multi-archivo: '<tipo>-<id>.json'
// (con fixFileName aplicado: '/' -> '__' y ':' -> '-').
// Devuelve { type, rawId } o null si no es un archivo de clave conocido.
function parseKeyFileName(fileName) {
  if (!fileName.endsWith('.json')) return null;
  const base = fileName.slice(0, -'.json'.length);
  for (const type of KEY_TYPES) {
    if (base.startsWith(type + '-')) {
      return { type, rawId: base.slice(type.length + 1) };
    }
  }
  return null;
}

// Restaura el ':' de un JID LID (<número>:<dispositivo>@lid). En el
// archivo el ':' es '-' (fixFileName). Solo se restaura en ese caso:
// los números de teléfono no llevan '-' y los JID de grupo (@g.us) llevan
// un '-' REAL que no se toca.
function restoreJidColon(jid) {
  const at = jid.lastIndexOf('@');
  if (at <= 0 || jid.slice(at + 1) !== 'lid') return jid;
  const user = jid.slice(0, at);
  const dash = user.lastIndexOf('-');
  if (dash > 0 && /^\d+$/.test(user.slice(0, dash)) && /^\d+$/.test(user.slice(dash + 1))) {
    return user.slice(0, dash) + ':' + user.slice(dash + 1) + jid.slice(at);
  }
  return jid;
}

// Revierte fixFileName en el id de una clave y devuelve el id original.
// - '__' -> '/' (sin ambigüedad).
// - ':' -> '-': solo se restaura donde se sabe que había un ':'.
//   * session: el id es un JID (LID con ':' o teléfono sin ':').
//   * sender-key / sender-key-memory: el id es
//     '<groupJid>::<senderJid>::<deviceId>' (SenderKeyName.serialize); en
//     el archivo los '::' son '--'. Se separa en 3 partes y se restaura
//     el ':' del remitente si es LID. El groupJid (@g.us) lleva un '-'
//     real y no se toca.
//   * pre-key, app-state-sync-key, app-state-sync-version: ids simples
//     sin ':', no se toca nada.
function restoreId(type, rawId) {
  let id = rawId.replace(/__/g, '/');
  if (type === 'session') {
    return restoreJidColon(id);
  }
  if (type === 'sender-key' || type === 'sender-key-memory') {
    const parts = id.split('--');
    if (parts.length === 3) {
      parts[1] = restoreJidColon(parts[1]);
      return parts.join('::');
    }
  }
  return id;
}

// Migra la sesión multi-archivo (carpeta) al archivo único.
// Lee creds.json y cada '<tipo>-<id>.json' y los escribe como un solo
// objeto JSON { creds, '<tipo><id>': valor, ... } (el formato que lee
// useSingleFileAuthState). Los valores se copian tal cual (JSON.parse sin
// reviver y JSON.stringify sin replacer): la codificación BufferJSON
// ({type:'Buffer',data:[...]}) se preserva byte a byte y el auth nuevo la
// revive al cargar.
// La carpeta vieja NO se borra: queda como respaldo y como fallback.
// Devuelve { migrated, keys, skipped, reason?, error? }.
export function migrateMultiFileToSingleFile(folder = MULTI_FOLDER, singleFile = SINGLE_FILE) {
  const credsPath = path.join(folder, 'creds.json');
  if (!fs.existsSync(credsPath)) {
    return { migrated: false, keys: 0, skipped: [], reason: 'no-creds' };
  }
  let creds;
  try {
    creds = JSON.parse(fs.readFileSync(credsPath, 'utf-8'));
  } catch (e) {
    return { migrated: false, keys: 0, skipped: [], reason: 'creds-corrupt', error: e?.message || String(e) };
  }
  if (!creds || typeof creds !== 'object') {
    return { migrated: false, keys: 0, skipped: [], reason: 'creds-corrupt' };
  }
  let files;
  try {
    files = fs.readdirSync(folder);
  } catch (e) {
    return { migrated: false, keys: 0, skipped: [], reason: 'no-folder', error: e?.message || String(e) };
  }
  // Se construye todo en memoria primero: si algo falla no se escribe nada.
  const data = { creds };
  let keys = 0;
  const skipped = [];
  for (const file of files) {
    if (file === 'creds.json' || !file.endsWith('.json')) continue;
    const parsed = parseKeyFileName(file);
    if (!parsed) {
      skipped.push(file);
      continue;
    }
    let value;
    try {
      value = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf-8'));
    } catch {
      skipped.push(file);
      continue;
    }
    data[parsed.type + restoreId(parsed.type, parsed.rawId)] = value;
    keys++;
  }
  // Escritura atómica (temporal + rename) con modo 0600, igual que el
  // auth nuevo. Si falla, no queda un archivo a medias.
  const tmp = `${singleFile}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, singleFile);
    try {
      fs.chmodSync(singleFile, 0o600);
    } catch {}
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return { migrated: false, keys: 0, skipped, reason: 'write-failed', error: e?.message || String(e) };
  }
  return { migrated: true, keys, skipped };
}

// ¿Hay una sesión REGISTRADA (lista para conectar sin QR ni código)?
// True si el archivo único tiene creds con registered (o con `me`), o si
// la carpeta vieja tiene creds.json con registered. Un archivo corrupto o
// sin registrar cuenta como "no hay sesión" (el bot pedirá login).
export function hasExistingSession(folder = MULTI_FOLDER, singleFile = SINGLE_FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(singleFile, 'utf-8'));
    const creds = data && data.creds;
    if (creds && (creds.registered === true || (creds.me && typeof creds.me.id === 'string'))) return true;
  } catch {}
  try {
    const creds = JSON.parse(fs.readFileSync(path.join(folder, 'creds.json'), 'utf-8'));
    if (creds && (creds.registered === true || (creds.me && typeof creds.me.id === 'string'))) return true;
  } catch {}
  return false;
}

// Carga el estado de auth del bot principal.
// Orden: 1) archivo único si ya existe; 2) migrar desde la carpeta vieja
// y usar el único; 3) instalación nueva: único nuevo; 4) si todo falla (o
// el Baileys instalado no trae el auth nuevo): multi-archivo de siempre.
// Devuelve { state, saveCreds, backend } con backend 'single-file' o
// 'multi-file'. `baileys` es opcional (para pruebas con stubs); si no se
// pasa, se importa 'baileys' aquí.
export async function loadAuthState(baileys, folder = MULTI_FOLDER, singleFile = SINGLE_FILE) {
  const mod = baileys || await import('baileys');
  const useSingle = mod.useSingleFileAuthState;
  const useMulti = mod.useMultiFileAuthState;

  // Baileys viejo (sin PR #8): multi-archivo como siempre, sin romper.
  if (typeof useSingle !== 'function') {
    const r = await useMulti(folder);
    return { state: r.state, saveCreds: r.saveCreds, backend: 'multi-file' };
  }

  // 1) Ya existe el archivo único: usarlo.
  if (fs.existsSync(singleFile)) {
    try {
      const r = await useSingle(singleFile);
      return { state: r.state, saveCreds: r.saveCreds, backend: 'single-file' };
    } catch (e) {
      console.warn(`[auth] No se pudo cargar ${singleFile} (${e?.message || e}); se prueba el multi-archivo.`);
    }
  }

  // 2) No existe el único pero sí la carpeta vieja: migrar y usarlo.
  if (!fs.existsSync(singleFile) && fs.existsSync(path.join(folder, 'creds.json'))) {
    const mig = migrateMultiFileToSingleFile(folder, singleFile);
    if (mig.migrated) {
      console.log(`[auth] Sesión migrada a ${singleFile} (${mig.keys} claves${mig.skipped.length ? `, ${mig.skipped.length} archivos omitidos` : ''}). La carpeta ${folder} queda como respaldo.`);
      try {
        const r = await useSingle(singleFile);
        return { state: r.state, saveCreds: r.saveCreds, backend: 'single-file' };
      } catch (e) {
        console.warn(`[auth] La migración se escribió pero no cargó (${e?.message || e}); se usa el multi-archivo.`);
      }
    } else {
      console.warn(`[auth] No se pudo migrar la sesión (${mig.reason}); se usa el multi-archivo.`);
    }
  }

  // 3) Instalación nueva (no hay sesión en ningún lado): único nuevo.
  if (!fs.existsSync(singleFile) && !fs.existsSync(path.join(folder, 'creds.json'))) {
    try {
      const r = await useSingle(singleFile);
      return { state: r.state, saveCreds: r.saveCreds, backend: 'single-file' };
    } catch (e) {
      console.warn(`[auth] No se pudo crear ${singleFile} (${e?.message || e}); se usa el multi-archivo.`);
    }
  }

  // 4) Último recurso: multi-archivo como siempre.
  const r = await useMulti(folder);
  return { state: r.state, saveCreds: r.saveCreds, backend: 'multi-file' };
}
