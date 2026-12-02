// buttons-config.js — interruptor global de botones (interactiveMessage).
//
// Cuando el bot usa una librería Baileys sin botones (p. ej. el Baileys
// oficial), los mensajes interactivos no se ven. Con este interruptor el
// dueño puede apagar los botones y todo comando que los use manda texto
// plano (con las opciones escritas), y volver a encenderlos cuando usa una
// librería que sí los muestra. No requiere reinicio: el comando .botones
// lo cambia en caliente y lo guarda.
//
// Precedencia al arrancar:
//   1. Variable de entorno USE_BUTTONS (panel / .env): si está puesta,
//      manda. 'false', '0' o 'no' (sin importar mayúsculas) apagan;
//      cualquier otro valor enciende.
//   2. Archivo src/button-config.json (lo escribe el comando .botones).
//   3. Default: activados (true).
//
// Este módulo NO depende de 'baileys' (solo fs/path/url), así que config.js
// puede importarlo al arrancar sin cargar la librería de WhatsApp.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Archivo de persistencia: src/button-config.json (solo { "enabled": true/false }).
export const BUTTONS_CONFIG_PATH = path.join(__dirname, '..', 'button-config.json');

// Interpreta USE_BUTTONS. null = no está puesta (o vacía).
// 'false' | '0' | 'no' -> false; cualquier otro valor -> true.
export function parseButtonsEnv(value) {
  if (value === undefined || value === null) return null;
  const v = String(value).trim().toLowerCase();
  if (!v) return null;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return true;
}

// Lee el JSON de persistencia. null si no existe, está vacío o es inválido.
export function readButtonsConfig() {
  try {
    const data = JSON.parse(fs.readFileSync(BUTTONS_CONFIG_PATH, 'utf8'));
    if (data && typeof data.enabled === 'boolean') return data.enabled;
  } catch {}
  return null;
}

// Resuelve el estado inicial: USE_BUTTONS > button-config.json > true.
export function resolveButtonsEnabled() {
  const env = parseButtonsEnv(process.env.USE_BUTTONS);
  if (env !== null) return env;
  const file = readButtonsConfig();
  if (file !== null) return file;
  return true;
}

// Escribe el JSON de persistencia (solo { enabled }).
export function writeButtonsConfig(enabled) {
  fs.writeFileSync(BUTTONS_CONFIG_PATH, JSON.stringify({ enabled: !!enabled }, null, 2) + '\n', 'utf8');
}

// Cambia la bandera en caliente y la persiste. No requiere reinicio.
export function setButtonsEnabled(enabled) {
  const value = !!enabled;
  global.useButtons = value;
  writeButtonsConfig(value);
  return value;
}

// Estado actual: global.useButtons si está definido (lo pone config.js al
// arrancar); si no, se resuelve (útil en tests y antes de que cargue config).
export function buttonsEnabled() {
  if (typeof global !== 'undefined' && typeof global.useButtons === 'boolean') return global.useButtons;
  return resolveButtonsEnabled();
}

export default { buttonsEnabled, setButtonsEnabled, resolveButtonsEnabled, readButtonsConfig, writeButtonsConfig, parseButtonsEnv, BUTTONS_CONFIG_PATH };
