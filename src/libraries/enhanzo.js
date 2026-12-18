// Cliente Enhanzo (proxy Replicate de la app com.techneoo.ai.photo.enhancer).
// Adaptado del gist de ayashiiiyo: enhance/upscale con Real-ESRGAN y
// remove-bg con 851-labs/background-remover. Sin dependencias nuevas:
// usa fetch/FormData/Blob nativos (Node 18+).
import { randomUUID } from 'node:crypto';

const BASE = 'https://replicate-proxy.itechcoderdev.workers.dev';
// Clave pública de la app (viene en el APK y en el gist); se puede
// sobreescribir con ENHANZO_APP_KEY en el panel/.env.
const APP_KEY = 'J68dkDXwAxtjRVeQ8BXOn1iB99aWNqW0gxJUAGCps8c=';
const MODELS = {
  esrgan: 'nightmareai/real-esrgan:b3ef194191d13140337468c916c2c5b96dd0cb06dffc032a022a31807f6a5ea8',
  background: '851-labs/background-remover:a029dff38972b5fda4ec5d75d7d1cd25aeff621d2cf4946a41055d7db66b80bc'
};

// Un device-id por proceso: el proxy lo usa para límites por dispositivo.
const deviceId = process.env.ENHANZO_DEVICE_ID || randomUUID();

function headers(extra = {}) {
  return {
    'x-app-key': process.env.ENHANZO_APP_KEY || APP_KEY,
    'x-device-id': deviceId,
    accept: 'application/json',
    ...extra
  };
}

async function request(path, { method = 'GET', body, form, timeout = 60000 } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: headers(body !== undefined ? { 'content-type': 'application/json' } : {}),
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    signal: AbortSignal.timeout(timeout)
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    const err = new Error(`enhanzo ${method} ${path} -> ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function upload(buffer, mimetype = 'image/jpeg') {
  const ext = mimetype.includes('png') ? 'png' : mimetype.includes('webp') ? 'webp' : 'jpg';
  const form = new FormData();
  form.set('content', new Blob([buffer], { type: mimetype }), `image.${ext}`);
  const data = await request('/v1/files', { method: 'POST', form });
  const url = data?.urls?.get;
  if (!url) throw new Error('enhanzo: upload sin urls.get');
  return url;
}

async function run(version, input, { timeout = 240000, interval = 3000 } = {}) {
  const created = await request('/v1/predictions', { method: 'POST', body: { version, input } });
  if (!created?.id) throw new Error('enhanzo: predicción sin id');
  const started = Date.now();
  for (;;) {
    const current = await request(`/v1/predictions/${encodeURIComponent(created.id)}`);
    if (current.status === 'succeeded') {
      const out = Array.isArray(current.output) ? current.output[0] : current.output;
      if (!out) throw new Error('enhanzo: predicción sin output');
      return out;
    }
    if (current.status === 'failed' || current.status === 'canceled') {
      throw new Error(`enhanzo: predicción ${current.status}${current.error ? `: ${current.error}` : ''}`);
    }
    if (Date.now() - started > timeout) throw new Error('enhanzo: timeout esperando predicción');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`enhanzo: descarga -> ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error('enhanzo: descarga vacía');
  return buffer;
}

/** Enhance/upscale con Real-ESRGAN. scale 1-4, faceEnhance on/off. */
export async function enhanzoEnhance(buffer, { scale = 2, faceEnhance = true, mimetype } = {}) {
  const value = Number(scale);
  if (!Number.isInteger(value) || value < 1 || value > 4) throw new Error('enhanzo: scale debe ser 1-4');
  const image = await upload(buffer, mimetype);
  const out = await run(MODELS.esrgan, { image, scale: value, face_enhance: Boolean(faceEnhance) });
  return download(out);
}

/** Quita el fondo; devuelve PNG con alpha. */
export async function enhanzoRemoveBg(buffer, { mimetype } = {}) {
  const image = await upload(buffer, mimetype);
  const out = await run(MODELS.background, { image });
  return download(out);
}

export { MODELS as ENHANZO_MODELS };
