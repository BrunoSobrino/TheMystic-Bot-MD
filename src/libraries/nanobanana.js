/**
 * Edición de imágenes (img2img) con Nano Banana vía unwatermark.ai.
 *
 * Adaptado del Nano Banana Scraper de XvnSynC (t.me/luyatiem):
 * https://github.com/xvnsync/scraper/blob/main/ai/nanobanana.js
 * Crédito al autor original.
 *
 * A diferencia del scraper, NO usa proxies de terceros ni `undici`:
 * la API responde directo desde la IP del panel (probado en vivo), así
 * la imagen del usuario no pasa por proxies desconocidos. Solo usa
 * dependencias que el bot ya tiene (node-fetch + formdata-node).
 *
 * Flujo: POST multipart a /create-job (target_images + prompt + ratio),
 * polling a /get-job/<id> cada 5 s hasta status 1 y descarga de
 * output_url. El servicio da unos pocos usos gratis por IP y luego
 * limita (remaining_free_times / refresh_seconds en la respuesta).
 */
import fetch from 'node-fetch';
import { FormData, Blob } from 'formdata-node';
import { fileTypeFromBuffer } from 'file-type';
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

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...headers(), ...(options.headers || {}) },
    signal: AbortSignal.timeout(options.timeout || 60000),
  });
  const json = await res.json().catch(() => null);
  if (!json) throw new Error(`NanoBanana HTTP ${res.status}: respuesta no JSON`);
  return { status: res.status, json };
}

export async function img2img(imageBuffer, prompt) {
  if (!imageBuffer?.length) throw new Error('Imagen vacía');
  if (!prompt || !String(prompt).trim()) throw new Error('Prompt vacío');

  const type = await fileTypeFromBuffer(imageBuffer).catch(() => null);
  const mime = type?.mime?.startsWith('image/') ? type.mime : 'image/jpeg';
  const ext = type?.ext || 'jpg';

  const form = new FormData();
  form.append('target_images', new Blob([imageBuffer], { type: mime }), `image.${ext}`);
  form.append('prompt', String(prompt).trim());
  form.append('ratio', 'match_input_image');

  const created = await apiJson(`${BASE}/create-job`, {
    method: 'POST',
    body: form,
    timeout: 180000,
  });
  const jobId = created.json?.result?.job_id;
  if (!jobId) {
    throw new Error(apiMessage(created.json) || `NanoBanana: no se creó el job (HTTP ${created.status})`);
  }

  for (let attempt = 0; attempt < MAX_POLLS; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const { json } = await apiJson(`${BASE}/get-job/${encodeURIComponent(jobId)}`);
    const result = json?.result || {};

    if (result.status === 1) {
      const output = Array.isArray(result.output_url) ? result.output_url[0] : result.output_url;
      if (!output || !/^https:\/\//.test(output)) throw new Error('NanoBanana: job sin imagen de salida');
      const res = await fetch(output, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`NanoBanana: descarga HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length) throw new Error('NanoBanana: imagen de salida vacía');
      return buffer;
    }

    const msg = apiMessage(json);
    if (/fail|error|invalid|denied|reject|nsfw|limit|quota|not\s*found|expired|cancel/i.test(msg)) {
      throw new Error(`NanoBanana: ${msg}`);
    }
    // status 0 / code 300006 = sigue procesando.
  }
  throw new Error('NanoBanana: tiempo de espera agotado');
}

export async function img2imgFromFile(filePath, prompt) {
  return img2img(fs.readFileSync(filePath), prompt);
}
