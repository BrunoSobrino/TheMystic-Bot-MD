import fetch from 'node-fetch';
import { FormData, Blob } from 'formdata-node';
import { fileTypeFromBuffer } from 'file-type';

/**
 * Upload file to Catbox (con respaldo en tmpfiles.org).
 * Supported mimetypes:
 * - `image/jpeg`
 * - `image/jpg`
 * - `image/png`
 * - `video/mp4`
 * - `video/webm`
 * - `audio/mpeg`
 * - `audio/wav`
 * @param {Buffer} buffer File Buffer
 * @return {Promise<string>} URL pública del archivo
 *
 * Catbox es el principal. Si Catbox falla (caído 2026-12-06: acepta el
 * archivo y nunca responde), se usa tmpfiles.org como respaldo y se
 * devuelve su URL de descarga directa (/dl/). Los archivos de tmpfiles
 * expiran a los 60 minutos, suficiente para usarlos de inmediato
 * (p. ej. `.nanobanana` los manda a Pollinations al momento).
 * Ambas subidas tienen timeout de 30 s para no colgarse.
 */
const CATBOX_TIMEOUT_MS = 30000;
const TMPFILES_TIMEOUT_MS = 30000;

async function uploadToCatbox(buffer, ext, mime) {
  const form = new FormData();
  // `buffer.toArrayBuffer()` NO existe en Node.js (fix PR #561).
  const blob = new Blob([buffer], { type: mime });
  form.append('fileToUpload', blob, 'tmp.' + ext);
  form.append('reqtype', 'fileupload');
  const res = await fetch('https://catbox.moe/user/api.php', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(CATBOX_TIMEOUT_MS),
  });
  const result = await res.text();
  if (result.startsWith('https://files.catbox.moe/')) {
    return result.trim();
  }
  throw new Error('Failed to upload the file to Catbox');
}

async function uploadToTmpfiles(buffer, ext, mime) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mime });
  form.append('file', blob, 'tmp.' + ext);
  const res = await fetch('https://tmpfiles.org/api/v1/upload', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(TMPFILES_TIMEOUT_MS),
  });
  const json = await res.json();
  const url = json?.data?.url;
  if (json?.status === 'success' && typeof url === 'string' && url.startsWith('https://tmpfiles.org/')) {
    // La URL normal es una página HTML; /dl/ es la descarga directa.
    return url.replace('https://tmpfiles.org/', 'https://tmpfiles.org/dl/');
  }
  throw new Error('Failed to upload the file to tmpfiles.org');
}

export default async (buffer) => {
  const { ext, mime } = await fileTypeFromBuffer(buffer);
  try {
    return await uploadToCatbox(buffer, ext, mime);
  } catch (catboxError) {
    // Respaldo: tmpfiles.org. Si también falla, se reporta el error de Catbox.
    try {
      return await uploadToTmpfiles(buffer, ext, mime);
    } catch {
      throw catboxError;
    }
  }
};
