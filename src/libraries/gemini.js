// gemini.js — cliente Gemini para .ia (2026-12-14, orden de Bruno).
//
// Base: gemini_multimodal.js / ask.js que envió Bruno (sesiones con
// historial + parts inlineData base64 para imagen/video/audio/PDF),
// adaptado al bot:
// - REST directo a generativelanguage.googleapis.com, SIN dependencia
//   nueva: el SDK de la base (@google/generative-ai) quedó deprecado
//   (sunset 2025-11-30) y el REST evita npm install en el panel.
// - Clave SOLO desde el entorno: GEMINI_API_KEY en las variables del
//   panel o en el .env raíz (lector loadenv.js ya corregido, releído en
//   caliente). Sin clave hardcodeada; la clave viaja en el header
//   x-goog-api-key, nunca en la URL ni en logs.
// - Modelo configurable con GEMINI_MODEL; por defecto gemini-2.5-flash
//   (la base traía gemini-1.5-flash, ya retirado).
// - La persona NO es la de la base ("Soky"): el plugin pasa la persona
//   actual del bot (texto2 de herramientas_chatgpt, por idioma) como
//   systemInstruction.
// - Memoria persistente por usuario+chat en gemini-memory.json (raíz del
//   bot, junto a database.json; ruta cambiable con GEMINI_MEMORY_FILE),
//   con poda: últimos 20 mensajes por sesión, 4000 caracteres por
//   mensaje, máximo 500 sesiones y caducidad de 30 días. Solo se guarda
//   texto: la media se anota como marcador ([imagen], [documento: x.pdf])
//   para no inflar el archivo con base64.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadEnv } from './loadenv.js';

export const DEFAULT_MODEL = 'gemini-2.5-flash';
// Gemini acepta ~20 MB por petición inline; con base64 (+33%) el límite
// seguro de media es ~12 MB.
export const MAX_INLINE_BYTES = 12 * 1024 * 1024;
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_SESSIONS = 500;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class GeminiConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

export function getGeminiConfig() {
  loadEnv();
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim().replace(/^models\//, '') || DEFAULT_MODEL;
  return { apiKey, model };
}

export function assertGeminiConfigured() {
  const { apiKey, model } = getGeminiConfig();
  if (!apiKey) {
    throw new GeminiConfigError(
      'Falta GEMINI_API_KEY: ponla en las variables del panel o en el archivo .env de la raíz del bot ' +
      '(GEMINI_API_KEY=tu-clave) y vuelve a intentarlo. La clave se crea gratis en Google AI Studio.'
    );
  }
  return { apiKey, model };
}

// ---------- Memoria persistente ----------
function memoryFile() {
  if (process.env.GEMINI_MEMORY_FILE) return process.env.GEMINI_MEMORY_FILE;
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return path.resolve(here, '..', '..', 'gemini-memory.json');
  } catch {
    return path.join(process.cwd(), 'gemini-memory.json');
  }
}

let memoryCache = null;
let memoryCacheFile = null;

export function loadMemory() {
  const file = memoryFile();
  if (memoryCache && memoryCacheFile === file) return memoryCache;
  let data = { sessions: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.sessions && typeof parsed.sessions === 'object') {
      data = parsed;
    }
  } catch { /* sin archivo o corrupto: se empieza vacío */ }
  memoryCache = data;
  memoryCacheFile = file;
  return data;
}

export function saveMemory() {
  const file = memoryFile();
  const data = loadMemory();
  pruneSessions(data);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function pruneSessions(data, now = Date.now()) {
  const entries = Object.entries(data.sessions || {});
  const alive = entries.filter(([, s]) => s && Array.isArray(s.messages) && s.messages.length && now - (s.updatedAt || 0) < SESSION_TTL_MS);
  alive.sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  data.sessions = Object.fromEntries(alive.slice(0, MAX_SESSIONS));
  return data;
}

export function pruneHistory(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((msg) => msg && (msg.role === 'user' || msg.role === 'model') && typeof msg.text === 'string' && msg.text.trim())
    .map((msg) => ({ role: msg.role, text: msg.text.slice(0, MAX_MESSAGE_CHARS) }))
    .slice(-MAX_HISTORY_MESSAGES);
}

export function getHistory(sessionKey) {
  const session = loadMemory().sessions[sessionKey];
  return pruneHistory(session?.messages);
}

export function appendTurn(sessionKey, userText, modelText) {
  const data = loadMemory();
  const messages = pruneHistory([
    ...getHistory(sessionKey),
    { role: 'user', text: String(userText || '') },
    { role: 'model', text: String(modelText || '') }
  ]);
  data.sessions[sessionKey] = { messages, updatedAt: Date.now() };
  saveMemory();
  return messages;
}

export function clearHistory(sessionKey) {
  const data = loadMemory();
  delete data.sessions[sessionKey];
  saveMemory();
}

// ---------- Petición ----------
export function summarizeParts(parts) {
  const bits = [];
  for (const part of parts || []) {
    if (part?.text) bits.push(part.text);
    else if (part?.inlineData) {
      const mime = part.inlineData.mimeType || '';
      const label = mime.startsWith('image/') ? '[imagen]'
        : mime.startsWith('video/') ? '[video]'
        : mime.startsWith('audio/') ? '[audio]'
        : mime === 'application/pdf' ? '[documento PDF]'
        : `[archivo ${mime}]`;
      bits.push(part.fileName ? `${label} ${part.fileName}` : label);
    }
  }
  return bits.join('\n').trim();
}

export function buildRequestBody({ history = [], parts = [], systemInstruction = '' } = {}) {
  const contents = pruneHistory(history).map((msg) => ({ role: msg.role, parts: [{ text: msg.text }] }));
  // Gemini exige turnos alternos empezando en user: si la poda dejó un
  // model primero, se descarta.
  while (contents.length && contents[0].role !== 'user') contents.shift();
  contents.push({
    role: 'user',
    parts: (parts || []).map(({ fileName, ...part }) => part)
  });
  const body = {
    contents,
    generationConfig: { maxOutputTokens: 2048 }
  };
  if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };
  return body;
}

export async function askGemini({ sessionKey, parts, systemInstruction = '', fetchImpl = globalThis.fetch, timeoutMs = 120000 } = {}) {
  const { apiKey, model } = assertGeminiConfigured();
  const history = sessionKey ? getHistory(sessionKey) : [];
  const body = buildRequestBody({ history, parts, systemInstruction });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Gemini tardó demasiado en responder, inténtalo de nuevo.');
    throw new Error('No se pudo contactar con Gemini, inténtalo de nuevo.');
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.error?.message || `HTTP ${response.status}`;
    if (response.status === 400 || response.status === 403) {
      throw new GeminiConfigError(`Gemini rechazó la petición (${detail}). Revisa GEMINI_API_KEY y GEMINI_MODEL (${model}).`);
    }
    throw new Error(`Gemini respondió con error: ${detail}`);
  }

  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts || []).map((part) => part?.text || '').join('').trim();
  if (!text) {
    const reason = data?.promptFeedback?.blockReason || candidate?.finishReason || 'sin respuesta';
    throw new Error(`Gemini no devolvió texto (${reason}). Prueba con otro pedido.`);
  }

  if (sessionKey) appendTurn(sessionKey, summarizeParts(parts), text);
  return text;
}
