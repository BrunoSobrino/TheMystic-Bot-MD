/**
 * Reporte de errores de comandos al panel web (Fase 4).
 *
 * Antes el handler mandaba los errores a un servidor externo
 * (https://themysticbot.cloud:2083/error, hoy muerto) y, si el bot
 * era de otro, por WhatsApp al creador. Ahora quedan guardados en el
 * propio bot y se gestionan desde el panel (sección Errores): la lista
 * muestra el resumen (hora, bot, plugin, comando y primera línea del
 * error) y cada error se puede ver completo (con el stack), borrar o
 * limpiar todos.
 *
 * Guardado: en memoria y en MysticSession/error-reports.json (la misma
 * carpeta gitignorada que la contraseña del panel), así sobreviven a
 * un reinicio. Se guardan como mucho MAX_ERRORS (los más recientes).
 * Si el archivo no se puede leer o escribir, el reporte sigue
 * funcionando solo en memoria (nunca rompe el bot).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { EventEmitter } from 'node:events';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_PATH = path.join(__dirname, '..', '..', 'MysticSession', 'error-reports.json');
const MAX_ERRORS = 100;

export const errorEvents = new EventEmitter();

let errors = [];
let counter = 0;
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const data = JSON.parse(raw);
    if (Array.isArray(data)) errors = data.filter((e) => e && typeof e === 'object').slice(0, MAX_ERRORS);
  } catch {}
}

function save() {
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(errors, null, 1));
  } catch {}
}

function summary(e) {
  const firstLine = String(e.message || '').split('\n')[0].trim();
  return {
    id: e.id,
    time: e.time,
    bot: e.bot,
    plugin: e.plugin,
    command: e.command,
    user: e.user,
    chat: e.chat,
    message: firstLine,
  };
}

/**
 * Registra un error de comando. `message` ya debe venir con las API
 * keys ocultas (el handler lo hace antes de llamar). Devuelve la
 * entrada creada (resumen) o null si no se pudo registrar.
 */
export function reportError({ bot, plugin, command, user, chat, message, stack }) {
  load();
  const entry = {
    id: `err-${Date.now().toString(36)}-${(counter = (counter + 1) % 10000)}`,
    time: Date.now(),
    bot: bot ? String(bot) : null,
    plugin: plugin ? String(plugin) : null,
    command: command ? String(command) : '',
    user: user ? String(user) : null,
    chat: chat ? String(chat) : null,
    message: message ? String(message) : 'Error sin mensaje',
    stack: stack ? String(stack) : null,
  };
  errors.unshift(entry);
  if (errors.length > MAX_ERRORS) errors.length = MAX_ERRORS;
  save();
  errorEvents.emit('reported', summary(entry));
  return summary(entry);
}

/**
 * Reporta un error que un plugin ya atrapó y manejó (Fase 4b).
 * Los plugins que atrapan el error y responden con un mensaje amable
 * ("Ocurrió un error...") nunca llegan al catch del handler, así que
 * sin esto esos fallos no aparecían en el panel. Se llama desde el
 * catch del plugin con una línea:
 *   import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(m, conn, err)).catch(() => {});
 * Nunca rompe el bot: todo va en try/catch y las API keys se ocultan
 * (igual que hace el handler). Si `conn` no está en ámbito, usa el
 * bot principal como respaldo.
 */
export function reportCaughtError(m, conn, error) {
  try {
    let message = String(error?.message || error || 'Error');
    try {
      for (const key of Object.values(globalThis.APIKeys || {})) {
        if (typeof key === 'string' && key) message = message.split(key).join('#HIDDEN#');
      }
    } catch {}
    return reportError({
      bot: conn?.user?.id || globalThis.conn?.user?.id || null,
      plugin: m?.plugin || null,
      command: m?.text || '',
      user: m?.sender || null,
      chat: m?.chat || null,
      message,
      stack: error?.stack || null,
    });
  } catch {
    return null;
  }
}

/** Lista de errores (resumen, sin el stack), del más reciente al más viejo. */
export function listErrors() {
  load();
  return errors.map(summary);
}

/** Un error completo (con el stack) por su id, o null. */
export function getError(id) {
  load();
  return errors.find((e) => e.id === id) || null;
}

/** Borra un error por su id. Devuelve true si existía. */
export function deleteError(id) {
  load();
  const i = errors.findIndex((e) => e.id === id);
  if (i === -1) return false;
  errors.splice(i, 1);
  save();
  return true;
}

/** Borra todos los errores. */
export function clearErrors() {
  errors = [];
  save();
}

