/**
 * Claves del panel para sub-usuarios (dueños de sub-bots).
 *
 * Cada sub-bot tiene su propia clave para entrar al panel y gestionar
 * SOLO su sub-bot. La clave se genera sola al conectarse el sub-bot
 * (ver `ensureSubBotPanelPassword`) y se le manda a su dueño por
 * WhatsApp; el dueño (Bruno) solo la regenera si hace falta.
 *
 * Seguridad:
 * - La clave NUNCA se guarda en texto plano: solo su hash SHA-256 con
 *   un salt aleatorio por sub-bot, en la config del sub-bot
 *   (./jadibts/<número>/config.json, campo `panelPassword`).
 * - La comparación usa `crypto.timingSafeEqual` (y devuelve false sin
 *   revelar el motivo si no hay hash guardado).
 * - La clave en texto plano solo se devuelve al llamador UNA vez (al
 *   generar o regenerar), para mostrarla o mandarla por WhatsApp. No
 *   se registra en consola ni en logs.
 */
import crypto from 'crypto';
import { getSubBotConfig, setSubBotConfig } from './subbotConfig.js';

// Alfabeto legible: sin 0/O, 1/l/I, para no confundir al copiarla.
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const PASSWORD_LENGTH = 12;
const MIN_PASSWORD_LENGTH = 8;

function normalizeNumber(number) {
  return String(number || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

/** Clave aleatoria legible de 12 caracteres (sin caracteres ambiguos). */
export function generatePanelPassword() {
  const bytes = crypto.randomBytes(PASSWORD_LENGTH);
  let password = '';
  for (const b of bytes) password += PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length];
  return password;
}

function hashPanelPassword(password, salt) {
  return crypto.createHash('sha256').update(salt + password).digest('hex');
}

function isValidStoredPassword(stored) {
  return stored && typeof stored === 'object'
    && typeof stored.salt === 'string' && /^[0-9a-f]{32}$/.test(stored.salt)
    && typeof stored.hash === 'string' && /^[0-9a-f]{64}$/.test(stored.hash);
}

/**
 * Asegura que el sub-bot tenga clave del panel. Si ya tiene una
 * guardada (hash válido), devuelve `{ password: null, isNew: false }`
 * sin tocarla. Si no, genera una, guarda su hash y devuelve
 * `{ password, isNew: true }` (el texto plano, una sola vez).
 */
export function ensureSubBotPanelPassword(number) {
  const clean = normalizeNumber(number);
  if (!clean) return { password: null, isNew: false };
  try {
    const cfg = getSubBotConfig(clean);
    if (isValidStoredPassword(cfg.panelPassword)) return { password: null, isNew: false };
    const password = generatePanelPassword();
    const salt = crypto.randomBytes(16).toString('hex');
    setSubBotConfig(clean, { panelPassword: { salt, hash: hashPanelPassword(password, salt) } });
    return { password, isNew: true };
  } catch {
    return { password: null, isNew: false };
  }
}

/**
 * Verifica la clave de un sub-bot contra su hash guardado. Devuelve
 * false si no hay hash guardado, si la clave está vacía o si no
 * coincide (sin revelar el motivo).
 */
export function verifySubBotPanelPassword(number, password) {
  try {
    const clean = normalizeNumber(number);
    if (!clean || typeof password !== 'string' || !password) return false;
    const cfg = getSubBotConfig(clean);
    if (!isValidStoredPassword(cfg.panelPassword)) return false;
    const expected = Buffer.from(cfg.panelPassword.hash, 'hex');
    const actual = Buffer.from(hashPanelPassword(password, cfg.panelPassword.salt), 'hex');
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/** Genera una clave nueva, guarda su hash y devuelve el texto plano (una sola vez). */
export function regenerateSubBotPanelPassword(number) {
  const clean = normalizeNumber(number);
  if (!clean) return null;
  const password = generatePanelPassword();
  const salt = crypto.randomBytes(16).toString('hex');
  setSubBotConfig(clean, { panelPassword: { salt, hash: hashPanelPassword(password, salt) } });
  return password;
}

/**
 * Guarda el hash de una clave dada (cambio de clave por el propio
 * sub-usuario). Valida longitud mínima 8. Devuelve false si no se pudo.
 */
export function setSubBotPanelPassword(number, password) {
  const clean = normalizeNumber(number);
  if (!clean || typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return false;
  const salt = crypto.randomBytes(16).toString('hex');
  setSubBotConfig(clean, { panelPassword: { salt, hash: hashPanelPassword(password, salt) } });
  return true;
}
