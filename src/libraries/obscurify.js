// Obscurify AI (https://obscurify.ai) — chat con IA en modo invitado (anónimo),
// sin API key, vía su endpoint OpenAI-compatible /anon/chat/completions.
// Adaptado de forma limpia del scraper de haidarsnippets "Obcurify AI anonymus"
// (https://haidarsnippets.vercel.app/wp7mf8). Solo se conserva el chat de
// invitado: NO se incluye el login con API key, ni la creación de cuentas,
// ni la lectura/escritura de config en ~/.config (el original guardaba la
// key en disco). El modo invitado tiene límite por IP, así que el servicio
// puede responder 429 si la IP del panel ya consumió su cuota.
// Probado en vivo el 2026-12-03: responde en ~2 s con el modelo
// deepseek/deepseek-v4-flash. Sin dependencias nuevas: solo fetch global.
// Nota de privacidad: el texto del usuario se envía a obscurify.ai, igual
// que los demás comandos de IA del bot envían el texto a su API.
export const OBSCURIFY_BASE_URL = 'https://obscurify.ai';
export const OBSCURIFY_GUEST_MODEL = 'deepseek/deepseek-v4-flash';
const GUEST_ENDPOINT = '/anon/chat/completions';

/**
 * Envía un mensaje al chat de Obscurify en modo invitado.
 * Devuelve { content, model } con la respuesta del modelo.
 */
export async function chatObscurify(prompt, { model = OBSCURIFY_GUEST_MODEL, timeoutMs = 60000 } = {}) {
  const text = String(prompt || '').trim();
  if (!text) throw new TypeError('La pregunta no puede estar vacía.');

  const response = await fetch(`${OBSCURIFY_BASE_URL}${GUEST_ENDPOINT}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'obscurify-client-js/1.0',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: text }],
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (response.status === 429) {
    throw new Error('Obscurify: límite de invitados alcanzado para esta IP, inténtalo más tarde.');
  }
  if (!response.ok) {
    throw new Error(`Obscurify: HTTP ${response.status}`);
  }

  const data = await response.json();
  const choice = (data && data.choices && data.choices[0]) || {};
  const message = choice.message || {};
  let content = message.content === undefined ? '' : message.content;
  if (Array.isArray(content)) content = content.map((part) => (part && part.text ? part.text : '')).join('');
  content = String(content || '').trim();
  if (!content) throw new Error('Obscurify: respuesta vacía.');
  return { content, model: (data && data.model) || model };
}
