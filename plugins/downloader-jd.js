/**
 * RE-JD — comando de prueba para TheMystic-Bot-MD.
 * Adaptado de https://github.com/ReyEndymion/RE-JD (GPL-3.0, idea de Rey).
 *
 * Flujo:
 *   1. Usuario: .jd <nombre o enlace>
 *   2. El bot le pide a JDownloader 2 (por HTTP) que analice el enlace.
 *   3. El servidor responde con los formatos disponibles.
 *   4. El bot pregunta en WhatsApp qué archivo quiere y en qué calidad.
 *   5. El usuario responde con el número; el bot descarga y envía el
 *      archivo por WhatsApp, y borra el temporal.
 *
 * JDownloader 2 es Java y corre en un proceso aparte del bot. Hay dos modos:
 *   - LOCAL (original): JD2 corre en la MISMA máquina que el bot y el bot
 *     lee el archivo descargado del disco con fs.
 *   - REMOTO (p. ej. Replit): JD2 corre en otro servidor y el bot baja el
 *     archivo por HTTP desde un puente de archivos. Se activa poniendo
 *     JD_FILE_URL (p. ej. https://tu-servidor/files) y JD_API_URL apuntando
 *     al puente del API (p. ej. https://tu-servidor/api). El puente usa la
 *     misma autenticación (JD_API_USER / JD_API_PASSWORD).
 *
 * Configuración (variables de entorno del panel; sin .env en este bot):
 *   JD_API_URL       por defecto http://127.0.0.1:3129 (JD2 en la misma máquina)
 *   JD_API_USER / JD_API_PASSWORD   solo si JD2 (o el puente) pide autenticación
 *   DOWNLOAD_DIR     carpeta de descarga de JD2 (por defecto ./downloads)
 *   JD_FILE_URL      base del puente de archivos; si está puesta, modo remoto
 *   MAX_FILE_MB      límite por archivo (por defecto 500)
 *
 * Sin un JD2 corriendo, el comando responde que el servidor no responde.
 * La elección pendiente vive en memoria: se pierde si el bot reinicia.
 */
import fs from 'fs';
import path from 'path';
import { JDownloaderClient } from '../src/libraries/jdownloader.js';
import { normalizeVariants, variantsText } from '../src/libraries/jd-formats.js';
import { canonicalUserJid } from '../src/libraries/lid.js';

const jd = new JDownloaderClient();
const pendingChoices = new Map(); // sender canónico -> { variants, chatId }
// B8: la clave es el JID canónico (canonicalUserJid resuelve LID->PN con
// la caché de Baileys). Si el mapeo LID se aprende entre el .jd y la
// respuesta, la clave guardada (LID) canoniza al mismo PN que el
// remitente actual, así que la elección pendiente no se pierde. La
// búsqueda recorre además las claves guardadas canonizándolas, por si
// la sesión se guardó antes de que el mapeo existiera.
const pendingKey = (conn, sender) => canonicalUserJid(conn, sender);
const findPending = (conn, sender) => {
  const key = pendingKey(conn, sender);
  if (pendingChoices.has(key)) return { key, pending: pendingChoices.get(key) };
  for (const [storedKey, stored] of pendingChoices) {
    if (pendingKey(conn, storedKey) === key) return { key: storedKey, pending: stored };
  }
  return { key, pending: undefined };
};

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const datas = global;
  const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.downloader_jd;

  const input = (text || '').trim();
  if (!input) {
    return conn.reply(m.chat, `${tradutor.texto1[0]} ${usedPrefix + command} ${tradutor.texto1[1]}`, m);
  }

  const health = await jd.health();
  if (!health.ok) {
    return conn.reply(m.chat, tradutor.texto2[0], m);
  }

  await conn.reply(m.chat, tradutor.texto3[0], m);
  let result;
  try {
    result = await jd.ask(input, { chatId: m.chat });
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    return conn.reply(m.chat, `${tradutor.texto4[0]}${err.message}`, m);
  }

  const variants = normalizeVariants(result.links);
  console.log(`[jd] .jd "${input.slice(0, 80)}" -> ${variants.length} variante(s)`);
  if (variants.length === 0) {
    return conn.reply(m.chat, tradutor.texto5[0], m);
  }

  if (variants.length === 1) {
    // Un solo formato: no hay nada que preguntar, se descarga directo.
    return downloadAndSend(conn, m, variants[0], tradutor);
  }

  pendingChoices.set(pendingKey(conn, m.sender), { variants, chatId: m.chat });
  return conn.reply(m.chat, `${tradutor.texto6[0]}\n\n${variantsText(variants)}`, m);
};

handler.before = async (m, { conn }) => {
  const { key, pending } = findPending(conn, m.sender);
  if (!pending || !m.text) return false;
  const choice = Number((m.text || '').trim());
  if (!Number.isInteger(choice) || choice < 1 || choice > pending.variants.length) return false;
  pendingChoices.delete(key);
  const variant = pending.variants[choice - 1];
  const datas = global;
  const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.downloader_jd;
  await downloadAndSend(conn, m, variant, tradutor);
  return true;
};

async function downloadAndSend(conn, m, variant, tradutor) {
  await conn.reply(m.chat, `${tradutor.texto7[0]} ${variant.nombre} (${variant.tamanoTexto})...`, m);
  try {
    const result = await jd.download(m.chat, {
      linkIds: [variant.variantId],
      fileName: variant.nombre,
    });
    // Modo remoto: el archivo está en el servidor de JD2; se baja por HTTP
    // desde el puente a un temporal, se envía y se borra el temporal.
    if (result.fileUrl) {
      const tmpDir = './src/tmp';
      try { fs.mkdirSync(tmpDir, { recursive: true }); } catch {}
      const tmpPath = path.join(tmpDir, `jd-${Date.now()}-${variant.nombre}`);
      await jd.fetchFile(result.fileUrl, tmpPath);
      if (!fs.existsSync(tmpPath) || !fs.statSync(tmpPath).isFile()) {
        return conn.reply(m.chat, tradutor.texto8[0], m);
      }
      await conn.sendFile(m.chat, tmpPath, variant.nombre, '', m);
      try { fs.unlinkSync(tmpPath); } catch {}
      return;
    }
    // Modo local: el archivo está en el disco del servidor donde corre JD2;
    // el bot lo lee de ahí, por eso JD2 debe correr en la misma máquina que el bot.
    const { filePath } = result;
    let file = filePath && fs.existsSync(filePath) ? filePath : null;
    if (file && fs.statSync(file).isDirectory()) {
      const candidate = path.join(file, variant.nombre);
      file = fs.existsSync(candidate) ? candidate : null;
    }
    if (!file || !fs.statSync(file).isFile()) {
      return conn.reply(m.chat, tradutor.texto8[0], m);
    }
    await conn.sendFile(m.chat, file, variant.nombre, '', m);
    // Limpieza del temporal: el archivo ya se envió, no se guarda.
    try {
      fs.unlinkSync(file);
    } catch {}
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    await conn.reply(m.chat, `${tradutor.texto9[0]}${err.message}`, m);
  }
}

handler.help = ['jd <nombre o enlace>'];
handler.tags = ['downloader'];
handler.command = ['jd', 'jdownloader'];
export default handler;
