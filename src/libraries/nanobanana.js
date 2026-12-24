/**
 * Edición de imágenes (img2img) con Nano Banana vía unwatermark.ai.
 *
 * Adaptado del Nano Banana Scraper de XvnSynC (t.me/luyatiem):
 * https://github.com/xvnsync/scraper/blob/main/ai/nanobanana.js
 * Crédito al autor original.
 *
 * Sin proxies de terceros ni `undici`: la API responde directo.
 *
 * Panel: el multipart se arma a mano como Buffer con boundary propio.
 * Antes se usaba formdata-node sin encoder: node-fetch no serializa
 * ese FormData y el create-job fallaba en el panel aunque la misma
 * API funcionaba con fetch/FormData nativos. Un Buffer ya codificado
 * lo acepta cualquier fetch (node-fetch incluido, que api.js pone
 * como global).
 *
 * La imagen se normaliza con sharp (máx. 1024 px, JPEG) y, si el
 * primer intento falla por algo que no sea el límite gratuito, se
 * reintenta una vez a 768 px.
 *
 * Flujo: POST multipart a /create-job (target_images + prompt +
 * ratio), polling a /get-job/<id> cada 5 s hasta status 1 y descarga
 * de output_url. El servicio da unos pocos usos gratis por IP y
 * luego limita (remaining_free_times / refresh_seconds).
 */
import fetch from 'node-fetch';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import fs from 'fs';

const BASE = 'https://api.unwatermark.ai/api/web/v1/photo-editor-nano-banana';
const PRODUCT_CODE = '067003';
const POLL_INTERVAL_MS = 5000;
const MAX_POLLS = 60;

function headers() {
  return {
    'Product-Code': PRODUCT_CODE,
    'Product-Serial': randomUUID(),
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  };
}

function apiMessage(json) {
  if (!json?.message) return '';
  if (typeof json.message === 'string') return json.message;
  return json.message.en || json.message.msg || '';
}

const LIMIT_RE = /limit|quota|free.*times|too many|rate/i;

function nanoError(message, { limit = false } = {}) {
  const err = new Error(message);
  err.code = limit ? 'NANOBANANA_LIMIT' : 'NANOBANANA_ERROR';
  return err;
}

/** Multipart ya codificado: campos de texto + un archivo JPEG. */
export function buildMultipart({ prompt, imageBuffer, boundary = `----Mystic${randomUUID().replace(/-/g, '')}` }) {
  const chunks = [];
  const field = (name, value) => {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    ));
  };
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="target_images"; filename="image.jpg"\r\n` +
    'Content-Type: image/jpeg\r\n\r\n',
  ));
  chunks.push(imageBuffer);
  chunks.push(Buffer.from('\r\n'));
  field('prompt', String(prompt).trim());
  field('ratio', 'match_input_image');
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

/** Normaliza a JPEG de máx. `maxSide` px por lado (sin agrandar). */
export async function prepareImage(imageBuffer, maxSide = 1024) {
  try {
    return await sharp(imageBuffer)
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw nanoError('NanoBanana: formato de imagen no válido');
  }
}

async function apiJson(fetchImpl, url, options = {}) {
  const res = await fetchImpl(url, {
    ...options,
    headers: { ...headers(), ...(options.headers || {}) },
    signal: AbortSignal.timeout(options.timeout || 60000),
  });
  const json = await res.json().catch(() => null);
  if (!json) throw nanoError(`NanoBanana HTTP ${res.status}: respuesta no JSON`);
  return { status: res.status, json };
}

async function runJob(fetchImpl, imageBuffer, prompt) {
  const { body, contentType } = buildMultipart({ prompt, imageBuffer });
  const created = await apiJson(fetchImpl, `${BASE}/create-job`, {
    method: 'POST',
    body,
    headers: { 'Content-Type': contentType, 'Content-Length': String(body.length) },
    timeout: 180000,
  });
  const jobId = created.json?.result?.job_id;
  if (!jobId) {
    const msg = apiMessage(created.json) || `no se creó el job (HTTP ${created.status})`;
    throw nanoError(`NanoBanana: ${msg}`, { limit: LIMIT_RE.test(msg) || created.status === 429 });
  }

  for (let attempt = 0; attempt < MAX_POLLS; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const { json } = await apiJson(fetchImpl, `${BASE}/get-job/${encodeURIComponent(jobId)}`);
    const result = json?.result || {};

    if (result.status === 1) {
      const output = Array.isArray(result.output_url) ? result.output_url[0] : result.output_url;
      if (!output || !/^https:\/\//.test(output)) throw nanoError('NanoBanana: job sin imagen de salida');
      const res = await fetchImpl(output, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw nanoError(`NanoBanana: descarga HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length) throw nanoError('NanoBanana: imagen de salida vacía');
      return buffer;
    }

    const msg = apiMessage(json);
    if (/fail|error|invalid|denied|reject|nsfw|limit|quota|not\s*found|expired|cancel/i.test(msg)) {
      throw nanoError(`NanoBanana: ${msg}`, { limit: LIMIT_RE.test(msg) });
    }
    // status 0 / code 300006 = sigue procesando.
  }
  throw nanoError('NanoBanana: tiempo de espera agotado');
}

export async function img2img(imageBuffer, prompt, { fetchImpl = fetch, prepare = prepareImage } = {}) {
  if (!imageBuffer?.length) throw nanoError('Imagen vacía');
  if (!prompt || !String(prompt).trim()) throw nanoError('Prompt vacío');

  try {
    return await runJob(fetchImpl, await prepare(imageBuffer, 1024), prompt);
  } catch (err) {
    // El límite gratuito no se arregla reintentando: error claro ya.
    if (err?.code === 'NANOBANANA_LIMIT') throw err;
    return runJob(fetchImpl, await prepare(imageBuffer, 768), prompt);
  }
}

export async function img2imgFromFile(filePath, prompt) {
  return img2img(fs.readFileSync(filePath), prompt);
}
