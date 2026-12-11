/**
 * Personalización por sub-bot (Serbot Fase 3).
 *
 * Cada sub-bot puede tener su propia configuración — nombre que se
 * muestra en el menú, texto del menú e imagen del menú — sin afectar
 * al bot principal ni a los demás sub-bots. La configuración vive
 * junto a la sesión del sub-bot, en ./jadibts/<número>/config.json,
 * y la imagen en ./jadibts/<número>/menu-image.<ext>.
 *
 * Lo que NO se puede cambiar es la foto y el nombre de la cuenta de
 * WhatsApp en sí: eso lo controla WhatsApp. Lo personalizable es lo
 * que el bot muestra en el menú y en sus mensajes.
 *
 * La configuración se edita desde el panel web (server.js) y por
 * comandos de WhatsApp (plugins/mipilot-subbotconfig.js, solo owner).
 * El menú (plugins/menus-menu.js) lee la config del sub-bot que
 * recibe el mensaje, no la global.
 */
import fs from 'fs';
import path from 'path';

const MAX_NAME = 60;
const MAX_MENUTEXT = 2000;
const IMAGE_EXTS = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp' };
// La imagen del menú SOLO vale con el nombre que escribe
// setSubBotMenuImage (menu-image.jpg/png/webp). Un config.json con
// otro valor en menuImage (p. ej. '../../otro-archivo' o una ruta
// absoluta) se descarta: sin esto, getSubBotMenuImage haría
// path.join(jadibts, número, menuImage) con ese valor y el endpoint
// GET /api/subbots/:jid/config/image serviría cualquier archivo del
// servidor que terminara en imagen (o cualquier archivo, con el MIME
// por defecto). El panel nunca escribe otro valor, así que el
// allowlist no rompe nada legítimo.
const MENU_IMAGE_RE = /^menu-image\.(jpg|png|webp)$/;
function cleanMenuImage(v) {
  return typeof v === 'string' && MENU_IMAGE_RE.test(v.trim()) ? v.trim() : null;
}

function normalizeNumber(number) {
  // Un JID LID trae sufijo (ej. 5219833079450:5@lid): se quita el
  // ":5" para que el número coincida con la carpeta de sesión.
  return String(number || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

function configPath(number) {
  return path.join('.', 'jadibts', normalizeNumber(number), 'config.json');
}

function imagePath(number, ext) {
  return path.join('.', 'jadibts', normalizeNumber(number), `menu-image.${ext}`);
}

function emptyConfig() {
  return { name: null, menuText: null, menuImage: null, panelPassword: null };
}

// Clave del panel del sub-usuario: solo vale si es {salt, hash} con
// el formato que genera subbotPanelAuth.js (salt hex de 16 bytes,
// hash SHA-256 hex). Si no, se descarta. El hash NUNCA sale por los
// endpoints del panel (server.js solo devuelve name/menuText/hasImage).
function isValidPanelPassword(v) {
  return v && typeof v === 'object'
    && typeof v.salt === 'string' && /^[0-9a-f]{32}$/.test(v.salt)
    && typeof v.hash === 'string' && /^[0-9a-f]{64}$/.test(v.hash);
}

function cleanConfig(raw) {
  const cfg = emptyConfig();
  if (raw && typeof raw === 'object') {
    if (typeof raw.name === 'string' && raw.name.trim()) cfg.name = raw.name.trim().slice(0, MAX_NAME);
    if (typeof raw.menuText === 'string' && raw.menuText.trim()) cfg.menuText = raw.menuText.trim().slice(0, MAX_MENUTEXT);
    if (typeof raw.menuImage === 'string' && raw.menuImage.trim()) cfg.menuImage = cleanMenuImage(raw.menuImage);
    if (isValidPanelPassword(raw.panelPassword)) cfg.panelPassword = { salt: raw.panelPassword.salt, hash: raw.panelPassword.hash };
  }
  return cfg;
}

/** Configuración de un sub-bot (valores por defecto si no tiene). */
export function getSubBotConfig(number) {
  const clean = normalizeNumber(number);
  if (!clean) return emptyConfig();
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(clean), 'utf-8'));
    const cfg = cleanConfig(raw);
    // La imagen solo vale si el archivo existe de verdad.
    if (cfg.menuImage && !fs.existsSync(path.join('.', 'jadibts', clean, cfg.menuImage))) cfg.menuImage = null;
    return cfg;
  } catch {
    return emptyConfig();
  }
}

function saveConfig(number, cfg) {
  const dir = path.join('.', 'jadibts', normalizeNumber(number));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(configPath(number), JSON.stringify(cfg, null, 1));
  return cfg;
}

/**
 * Actualiza la configuración (solo los campos que vienen en `patch`).
 * Un valor vacío ('' o null) borra ese campo. Devuelve la config.
 */
export function setSubBotConfig(number, patch = {}) {
  const clean = normalizeNumber(number);
  if (!clean) return emptyConfig();
  const cfg = getSubBotConfig(clean);
  if (patch.name !== undefined) cfg.name = patch.name && String(patch.name).trim() ? String(patch.name).trim().slice(0, MAX_NAME) : null;
  if (patch.menuText !== undefined) cfg.menuText = patch.menuText && String(patch.menuText).trim() ? String(patch.menuText).trim().slice(0, MAX_MENUTEXT) : null;
  if (patch.menuImage !== undefined) cfg.menuImage = cleanMenuImage(patch.menuImage);
  // La clave del panel solo se toca si el patch la trae explícitamente
  // (la gestiona subbotPanelAuth.js); un patch de nombre/texto/imagen
  // nunca la borra.
  if (patch.panelPassword !== undefined) cfg.panelPassword = isValidPanelPassword(patch.panelPassword) ? { salt: patch.panelPassword.salt, hash: patch.panelPassword.hash } : null;
  return saveConfig(clean, cfg);
}

/** Imagen del menú de un sub-bot (Buffer) o null si no tiene. */
export function getSubBotMenuImage(number) {
  const clean = normalizeNumber(number);
  if (!clean) return null;
  const cfg = getSubBotConfig(clean);
  if (!cfg.menuImage || !MENU_IMAGE_RE.test(cfg.menuImage)) return null;
  try {
    return fs.readFileSync(path.join('.', 'jadibts', clean, cfg.menuImage));
  } catch {
    return null;
  }
}

/** Guarda la imagen del menú (buffer) y la registra en la config. */
export function setSubBotMenuImage(number, buffer, ext) {
  const clean = normalizeNumber(number);
  if (!clean || !Buffer.isBuffer(buffer) || !buffer.length) return null;
  const safeExt = IMAGE_EXTS[String(ext || '').toLowerCase().replace(/^\./, '')] || 'jpg';
  const dir = path.join('.', 'jadibts', clean);
  fs.mkdirSync(dir, { recursive: true });
  // Borrar la imagen anterior si tenía otra extensión.
  const old = getSubBotConfig(clean).menuImage;
  if (old && old !== `menu-image.${safeExt}` && MENU_IMAGE_RE.test(old)) {
    try { fs.unlinkSync(path.join(dir, old)); } catch {}
  }
  const filename = `menu-image.${safeExt}`;
  fs.writeFileSync(path.join(dir, filename), buffer);
  const cfg = getSubBotConfig(clean);
  cfg.menuImage = filename;
  return saveConfig(clean, cfg);
}

/** Quita la imagen del menú de un sub-bot. Devuelve la config. */
export function deleteSubBotMenuImage(number) {
  const clean = normalizeNumber(number);
  if (!clean) return emptyConfig();
  const cfg = getSubBotConfig(clean);
  if (cfg.menuImage && MENU_IMAGE_RE.test(cfg.menuImage)) {
    try { fs.unlinkSync(path.join('.', 'jadibts', clean, cfg.menuImage)); } catch {}
  }
  cfg.menuImage = null;
  return saveConfig(clean, cfg);
}

/** Borra toda la personalización de un sub-bot (config + imagen). */
export function deleteSubBotConfig(number) {
  const clean = normalizeNumber(number);
  if (!clean) return false;
  try { fs.unlinkSync(path.join('.', 'jadibts', clean, 'menu-image.jpg')); } catch {}
  try { fs.unlinkSync(path.join('.', 'jadibts', clean, 'menu-image.png')); } catch {}
  try { fs.unlinkSync(path.join('.', 'jadibts', clean, 'menu-image.webp')); } catch {}
  try { fs.unlinkSync(configPath(clean)); } catch {}
  return true;
}
