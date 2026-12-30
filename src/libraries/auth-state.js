// src/libraries/auth-state.js
// Manejo de sesión del bot principal: auth de UN SOLO ARCHIVO
// (MysticSession.json, Baileys2027 PR #8: useSingleFileAuthState).
//
// La carpeta vieja multi-archivo (MysticSession/) YA NO SE USA para el
// bot principal: el .json lleva tiempo probado y es estable, así que la
// migración desde la carpeta y el fallback al multi-archivo se
// eliminaron. Si el Baileys instalado no trae useSingleFileAuthState, el
// arranque falla con un error claro en vez de volver al multi-archivo.
//
// El archivo único vive en la raíz del repo (MysticSession.json) y está en
// .gitignore: NUNCA se sube al repo (contiene las credenciales del bot).
// Para borrar la sesión y volver a escanear basta quitar MysticSession.json.
//
// OJO: esto es solo el bot principal. Los sub-bots siguen en multi-archivo
// bajo jadibts/<número>/ (src/libraries/subbot.js) y no se tocan.
// Los archivos del panel web (web-password.txt, web-password-sent.txt,
// error-reports.json) viven en src/session/ (config.js: global.authFile),
// que no es sesión de auth: la sesión del bot principal es solo el .json.

import fs from 'fs';
import { reportError } from './errorReport.js';

// Archivo único de sesión (en la raíz del repo, junto a main.js).
export const SINGLE_FILE = 'MysticSession.json';

// ¿Hay una sesión REGISTRADA (lista para conectar sin QR ni código)?
// True si el archivo único tiene creds con registered (o con `me`).
// Un archivo corrupto o sin registrar cuenta como "no hay sesión"
// (el bot pedirá login).
export function hasExistingSession(singleFile = SINGLE_FILE) {
  // SessionGuard: si el principal está corrupto pero el respaldo .bak
  // tiene sesión registrada, Baileys2027 lo recupera al cargar; aquí
  // también cuenta como sesión existente para no pedir QR/código.
  for (const candidate of [singleFile, `${singleFile}.bak`]) {
    try {
      const data = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
      const creds = data && data.creds;
      if (creds && (creds.registered === true || (creds.me && typeof creds.me.id === 'string'))) return true;
    } catch {}
  }
  return false;
}

// Carga el estado de auth del bot principal (solo archivo único).
// Devuelve { state, saveCreds, flush, backend } con backend
// 'single-file'. `flush` fuerza la persistencia inmediata del
// archivo (el guardado normal es diferido 3 s): lo usa .restart
// antes del reset para no perder la sender-key del aviso.
// `baileys` es opcional (para pruebas con stubs); si no se pasa, se
// importa 'baileys' aquí. Si el Baileys instalado no trae el auth de
// un solo archivo, lanza un error claro en vez de usar el multi-archivo.
export async function loadAuthState(baileys, singleFile = SINGLE_FILE) {
  const mod = baileys || await import('baileys');
  const useSingle = mod.useSingleFileAuthState;

  if (typeof useSingle !== 'function') {
    throw new Error(`El Baileys instalado no trae useSingleFileAuthState (se necesita Baileys2027 PR #8). El bot principal ya no usa el multi-archivo (MysticSession/).`);
  }

  // SessionGuard (Baileys2027): validación, respaldo .bak, cuarentena
  // de entradas corruptas y anti-clobber de la sesión registrada. Los
  // eventos no llevan identidades y van a Errores del panel, sin logs
  // extra en consola.
  const r = await useSingle(singleFile, {
    onEvent: (event) => {
      try {
        reportError({
          bot: 'principal',
          plugin: 'session-guard',
          command: '',
          message: `SessionGuard: ${event.type}${event.count ? ` (${event.count})` : ''}`,
        });
      } catch {}
    },
  });
  return { state: r.state, saveCreds: r.saveCreds, flush: r.flush, backend: 'single-file' };
}
