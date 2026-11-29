/**
 * .audiosticker — stickers con sonido (formato oficial de WhatsApp, nov 2026).
 *
 * Flujo:
 *   1. Usuario responde a un VIDEO con .audiosticker → el bot convierte los
 *      primeros 10 s a WebP animado y extrae su audio → manda el sticker con
 *      sonido. Si el video no tiene audio audible, manda el sticker normal.
 *   2. Usuario manda una FOTO con .audiosticker → se guarda en sesión (60 s)
 *      → el usuario manda el audio o nota de voz → el bot los combina.
 *   3. `.audiosticker cancelar` cancela la sesión.
 *
 * Límite oficial del formato: 10 segundos de audio. El receptor necesita un
 * WhatsApp actualizado para oír el sonido; en clientes viejos el sticker se
 * ve sin sonido. El envío usa src/libraries/sound-sticker.js (formato
 * 134 › 1 › 26 › 26, con streamingSidecar), basado en
 * https://github.com/coelhobugado/whatsapp-figurinhas-com-som (MIT).
 *
 * Sin dependencias nuevas: solo ffmpeg (que el bot ya usa) y node-webpmux
 * (vía addExif de src/libraries/sticker.js). No usa el fork de Elaina.
 */
import fs from 'fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { addExif } from '../src/libraries/sticker.js';
import { sendSoundSticker } from '../src/libraries/sound-sticker.js';

const execFileAsync = promisify(execFile);
const MAX_SECONDS = 10; // límite oficial del formato de sticker con sonido
const MAX_ANIMATED_BYTES = 500000;
const MAX_STATIC_BYTES = 100000;
const MAX_AUDIO_BYTES = 256000;
const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const SESSION_SECONDS = 60;
const SILENCE_DB = -50;

const sessions = new Map(); // sender -> { stickerBuffer, isAnimated, expiresAt, processing, timer }

function getTradutor(m) {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  return _translate.plugins.sticker_audiosticker;
}

function detectMedia(node) {
  if (!node) return { kind: null, node: null };
  const mime = String((node.msg || node).mimetype || node.mediaType || node.mtype || '').toLowerCase();
  if (/video/i.test(mime)) return { kind: 'video', node };
  if (/webp/i.test(mime)) return { kind: 'webp', node };
  if (/image/i.test(mime)) return { kind: 'image', node };
  if (/audio|ogg|opus|mpeg|mp3|wav|m4a|aac/i.test(mime)) return { kind: 'audio', node };
  return { kind: null, node };
}

function extFor(kind, mime) {
  const m = String(mime || '').toLowerCase();
  if (kind === 'video') return 'mp4';
  if (kind === 'webp') return 'webp';
  if (kind === 'image') return /png/.test(m) ? 'png' : /webp/.test(m) ? 'webp' : 'jpg';
  if (/ogg|opus/.test(m)) return 'ogg';
  if (/mp4|m4a|aac/.test(m)) return 'm4a';
  if (/wav/.test(m)) return 'wav';
  return 'mp3';
}

async function withTempDir(fn) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'audiosticker-'));
  try {
    return await fn(dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function parseFfmpegSeconds(stderrText) {
  const matches = [...String(stderrText || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  if (!matches.length) return 0;
  const last = matches[matches.length - 1];
  const sec = Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
  return Number.isFinite(sec) ? sec : 0;
}

function parseMaxVolume(stderrText) {
  const raw = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(String(stderrText || ''))?.[1];
  if (raw === undefined) return null;
  return raw === '-inf' ? -Infinity : Number(raw);
}

async function encodeAnimatedWebp(inPath, dir) {
  const outPath = path.join(dir, 'sticker.webp');
  const profiles = [
    [15, 30, 512],
    [12, 24, 512],
    [10, 18, 512],
    [8, 14, 512],
    [8, 20, 384],
    [6, 24, 320],
    [5, 24, 256],
  ];
  let src = inPath;
  let colorFixed = false;
  for (const [fps, qv, size] of profiles) {
    try {
      await runAnimatedEncode(src, outPath, fps, qv, size);
    } catch (err) {
      // Algunos videos traen el espacio de color como "reserved" (metadatos
      // inválidos) y ffmpeg 7 rechaza el frame antes de codificar
      // ("Invalid color space/range"). Se reescribe el VUI a bt709 con
      // copia de stream (sin re-encode) y se reintenta una sola vez.
      if (colorFixed) throw err;
      const fixed = await fixColorMetadata(inPath, dir).catch(() => null);
      if (!fixed) throw err;
      colorFixed = true;
      src = fixed;
      await runAnimatedEncode(src, outPath, fps, qv, size);
    }
    const webp = await fs.promises.readFile(outPath);
    if (webp.length <= MAX_ANIMATED_BYTES - 2000) return webp;
  }
  throw new Error('WEBP-500KB');
}

async function runAnimatedEncode(inPath, outPath, fps, qv, size) {
  await execFileAsync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', inPath,
    '-t', String(MAX_SECONDS),
    '-vf', `format=yuv420p,fps=${fps},scale=${size}:${size}:force_original_aspect_ratio=decrease,format=yuva420p,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1`,
    '-c:v', 'libwebp',
    '-lossless', '0',
    '-compression_level', '6',
    '-q:v', String(qv),
    '-loop', '0',
    '-preset', 'picture',
    '-an',
    '-vsync', '0',
    outPath,
  ], { timeout: 120000 });
}

async function fixColorMetadata(inPath, dir) {
  const outPath = path.join(dir, 'video-fixed.mp4');
  let codec = '';
  try {
    await execFileAsync('ffmpeg', ['-i', inPath], { timeout: 30000 });
  } catch (err) {
    const text = String(err.stderr || err.stdout || '');
    const m = text.match(/Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Video: (\w+)/);
    codec = m ? m[1].toLowerCase() : '';
  }
  const bsf = codec === 'hevc'
    ? 'hevc_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1'
    : codec === 'h264'
      ? 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1'
      : null;
  if (!bsf) return null;
  await execFileAsync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', inPath,
    '-c', 'copy',
    '-bsf:v', bsf,
    outPath,
  ], { timeout: 60000 });
  return outPath;
}

async function encodeStaticWebp(inPath, dir) {
  const outPath = path.join(dir, 'sticker.webp');
  for (const qv of [80, 65, 50, 35, 20]) {
    await execFileAsync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', inPath,
      '-vf', 'format=yuv420p,scale=512:512:force_original_aspect_ratio=decrease,format=yuva420p,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1',
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', String(qv),
      '-an',
      outPath,
    ], { timeout: 60000 });
    const webp = await fs.promises.readFile(outPath);
    if (webp.length <= MAX_STATIC_BYTES) return webp;
  }
  throw new Error('WEBP-100KB');
}

async function extractAudio(inPath, dir, { fromVideo }) {
  const outPath = path.join(dir, 'audio-out.ogg');
  const fadeOut = (MAX_SECONDS - 0.12).toFixed(3);
  const args = [
    '-y', '-loglevel', 'info',
    '-t', String(MAX_SECONDS),
    '-i', inPath,
  ];
  if (fromVideo) args.push('-map', '0:a:0');
  args.push(
    '-vn', '-sn', '-dn',
    '-ac', '1', '-ar', '48000',
    '-af', `afade=t=in:d=0.02,afade=t=out:st=${fadeOut}:d=0.12,volumedetect`,
    '-c:a', 'libopus', '-b:a', '64k',
    '-application', 'audio',
    '-map_metadata', '-1',
    '-f', 'ogg',
    outPath,
  );
  const { stderr } = await execFileAsync('ffmpeg', args, { timeout: 60000 });
  const audio = await fs.promises.readFile(outPath);
  if (!audio.length) throw new Error('AUDIO-VACIO');
  if (audio.length > MAX_AUDIO_BYTES) throw new Error('AUDIO-GRANDE');
  const maxVolume = parseMaxVolume(stderr);
  const seconds = parseFfmpegSeconds(stderr);
  return { audio, seconds: seconds > 0 ? seconds : 5, silent: maxVolume !== null && maxVolume <= SILENCE_DB };
}

async function withExif(webp) {
  try {
    return await addExif(webp, global.packname, global.author, ['🔊'], { isAiSticker: true });
  } catch {
    return webp;
  }
}

async function sendWithSoundOrFallback(conn, m, stickerBuffer, isAnimated, audio, durationMs, tradutor) {
  try {
    try {
      await sendSoundSticker(conn, m.chat, {
        sticker: stickerBuffer,
        audio,
        durationMs,
        isAnimated,
        quoted: m,
      });
    } catch {
      // Reintento sin citar, por si el citado no trae forma de WAMessage.
      await sendSoundSticker(conn, m.chat, {
        sticker: stickerBuffer,
        audio,
        durationMs,
        isAnimated,
      });
    }
    return true;
  } catch (err) {
    console.error('[AUDIOSTICKER SEND ERROR]', err);
    await conn.sendFile(m.chat, stickerBuffer, 'sticker.webp', '', m);
    await conn.reply(m.chat, tradutor.texto9, m);
    return false;
  }
}

function clearSession(key) {
  const existing = sessions.get(key);
  if (existing?.timer) clearTimeout(existing.timer);
  sessions.delete(key);
}

function startSession(m, conn, stickerBuffer, isAnimated, tradutor) {
  const key = m.sender;
  clearSession(key);
  const timer = setTimeout(() => {
    if (!sessions.has(key)) return;
    sessions.delete(key);
    conn.sendMessage(m.chat, { text: tradutor.texto7 }, { quoted: m }).catch(() => {});
  }, SESSION_SECONDS * 1000);
  sessions.set(key, {
    stickerBuffer,
    isAnimated,
    expiresAt: Date.now() + SESSION_SECONDS * 1000,
    processing: false,
    timer,
  });
  return conn.reply(m.chat, tradutor.texto2, m);
}

async function consumeSession(m, conn, audioNode, tradutor) {
  const key = m.sender;
  const session = sessions.get(key);
  if (!session) return false;
  if (session.processing) return true;
  session.processing = true;
  try {
    const info = detectMedia(audioNode);
    const mime = String((audioNode.msg || audioNode).mimetype || audioNode.mediaType || '');
    const buf = await audioNode.download?.();
    if (!buf || !buf.length) throw new Error('AUDIO-VACIO');
    if (buf.length > MAX_INPUT_BYTES) throw new Error('ARCHIVO-GRANDE');
    const ext = extFor('audio', mime);
    const { audio, seconds, silent } = await withTempDir(async (dir) => {
      const inPath = path.join(dir, `audio.${ext}`);
      await fs.promises.writeFile(inPath, buf);
      return extractAudio(inPath, dir, { fromVideo: false });
    });
    if (silent) throw new Error('AUDIO-SILENCIO');
    clearSession(key);
    await sendWithSoundOrFallback(
      conn, m, session.stickerBuffer, session.isAnimated,
      audio, Math.max(1, Math.min(MAX_SECONDS, Math.round(seconds))) * 1000, tradutor,
    );
    return true;
  } catch (err) {
    session.processing = false;
    console.error('[AUDIOSTICKER SESSION ERROR]', err);
    await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    return true;
  }
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const tradutor = getTradutor(m);
  const rawText = String(text || '').trim();
  const key = m.sender;

  if (/^(batal|cancelar|cancel)$/i.test(rawText)) {
    if (!sessions.has(key)) return conn.reply(m.chat, tradutor.texto6, m);
    clearSession(key);
    return conn.reply(m.chat, tradutor.texto8, m);
  }

  const session = sessions.get(key);
  const own = detectMedia(m);
  const quoted = m.quoted ? detectMedia(m.quoted) : { kind: null, node: null };
  const visual = ['video', 'image', 'webp'].includes(own.kind) ? own : ['video', 'image', 'webp'].includes(quoted.kind) ? quoted : null;
  const audioInfo = own.kind === 'audio' ? own : quoted.kind === 'audio' ? quoted : null;

  if (session && !session.processing && audioInfo && !visual) {
    return consumeSession(m, conn, audioInfo.node, tradutor);
  }

  if (visual) {
    const node = visual.node;
    const mime = String((node.msg || node).mimetype || node.mediaType || '');
    let buf;
    try {
      buf = await node.download?.();
    } catch {}
    if (!buf || !buf.length) return conn.reply(m.chat, `${tradutor.texto5}ARCHIVO-VACIO`, m);
    if (buf.length > MAX_INPUT_BYTES) return conn.reply(m.chat, `${tradutor.texto5}ARCHIVO-GRANDE`, m);
    const ext = extFor(visual.kind, mime);

    if (visual.kind === 'video') {
      try {
        const { webp, audioRes } = await withTempDir(async (dir) => {
          const inPath = path.join(dir, `video.${ext}`);
          await fs.promises.writeFile(inPath, buf);
          const [webpResult, audioResult] = await Promise.allSettled([
            encodeAnimatedWebp(inPath, dir),
            extractAudio(inPath, dir, { fromVideo: true }),
          ]);
          if (webpResult.status !== 'fulfilled') throw webpResult.reason;
          return { webp: webpResult.value, audioRes: audioResult.status === 'fulfilled' ? audioResult.value : null };
        });
        const stickerBuffer = await withExif(webp);
        if (audioRes && !audioRes.silent) {
          await sendWithSoundOrFallback(
            conn, m, stickerBuffer, true, audioRes.audio,
            Math.max(1, Math.min(MAX_SECONDS, Math.round(audioRes.seconds))) * 1000, tradutor,
          );
        } else {
          await conn.sendFile(m.chat, stickerBuffer, 'sticker.webp', '', m);
        }
      } catch (err) {
        console.error('[AUDIOSTICKER VIDEO ERROR]', err);
        await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
      }
      return;
    }

    // Foto o webp: se guarda en sesión y se espera el audio.
    try {
      const webp = await withTempDir(async (dir) => {
        const inPath = path.join(dir, `image.${ext}`);
        await fs.promises.writeFile(inPath, buf);
        return encodeStaticWebp(inPath, dir);
      });
      const stickerBuffer = await withExif(webp);
      return startSession(m, conn, stickerBuffer, false, tradutor);
    } catch (err) {
      console.error('[AUDIOSTICKER IMAGE ERROR]', err);
      return conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    }
  }

  if (audioInfo) return conn.reply(m.chat, tradutor.texto6, m);

  if (session) {
    return conn.reply(m.chat, tradutor.texto2, m);
  }
  return conn.reply(m.chat, tradutor.texto1, m);
};

handler.before = async (m, { conn }) => {
  const session = sessions.get(m.sender);
  if (!session || session.processing) return false;
  const own = detectMedia(m);
  const quoted = m.quoted ? detectMedia(m.quoted) : { kind: null, node: null };
  const visual = ['video', 'image', 'webp'].includes(own.kind) || ['video', 'image', 'webp'].includes(quoted.kind);
  const audioInfo = own.kind === 'audio' ? own : quoted.kind === 'audio' ? quoted : null;
  if (!audioInfo || visual) return false;
  const tradutor = getTradutor(m);
  await consumeSession(m, conn, audioInfo.node, tradutor);
  return true;
};

handler.help = ['audiosticker'];
handler.tags = ['sticker'];
handler.command = ['audiosticker', 'stickerconsonido'];
export default handler;
