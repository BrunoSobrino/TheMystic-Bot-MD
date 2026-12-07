import fetch from 'node-fetch';
import { FormData, Blob } from 'formdata-node';
import { fileTypeFromBuffer } from 'file-type';

/**
 * Upload file to Catbox
 * Supported mimetypes:
 * - `image/jpeg`
 * - `image/jpg`
 * - `image/png`
 * - `video/mp4`
 * - `video/webm`
 * - `audio/mpeg`
 * - `audio/wav`
 * @param {Buffer} buffer File Buffer
 * @return {Promise<string>}
 */
export default async (buffer) => {
  const { ext, mime } = await fileTypeFromBuffer(buffer);
  const form = new FormData();
  // FIX: `buffer.toArrayBuffer()` NO existe en Node.js (se eliminó antes de
  // v0.12; tampoco existe en Node 22 del panel ni en Node 24). El Blob de
  // formdata-node acepta el Buffer directo como parte. Sin este cambio,
  // uploadImage siempre tira `TypeError: buffer.toArrayBuffer is not a
  // function` y `.nanobanana` (y `.tourl`, `.toanime`, `.upscale`, etc.)
  // fallan al subir la imagen.
  const blob = new Blob([buffer], { type: mime });
  form.append('fileToUpload', blob, 'tmp.' + ext);
  form.append('reqtype', 'fileupload');
  const res = await fetch('https://catbox.moe/user/api.php', {
    method: 'POST',
    body: form,
  });
  const result = await res.text();
  if (result.startsWith('https://files.catbox.moe/')) {
    return result;
  } else {
    throw new Error('Failed to upload the file to Catbox');
  }
};
/*import { fileTypeFromBuffer } from "file-type"

export default async (buffer) => {
 const f = await fileTypeFromBuffer(buffer)
 const file = new File([buffer], `${Date.now()}.${f.ext}`, { type: f.mime })
 const form = new FormData()
 form.append('upfile', file)
 const origin = 'https://uploadf.com'
 const r = await fetch(origin + '/upload.php', {
  'body': form,
  'method': 'post'
 })
 if(!r.ok) throw Error (`${r.status} ${r.statusText}`)
 const fileId = '/' + r.url.split("/").pop()
 const result = origin + '/file' + fileId;
 return result;

}*/

