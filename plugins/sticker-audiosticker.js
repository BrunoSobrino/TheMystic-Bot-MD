/**
 * .audiosticker — stickers con sonido (formato oficial de WhatsApp, nov 2026).
 *
 * Flujo:
 *   1. Usuario responde a un VIDEO con .audiosticker → el bot convierte los
 *      primeros 10 s a WebP animado y extrae su audio → manda el sticker con
 *      sonido. Si el video no tiene audio audible, manda el sticker normal.
 *   2. Usuario manda una FOTO con .audiosticker → se guarda en sesión (60 s)
 *      → el usuario manda el audio o nota de voz → el bot los combina.
 *   3. Al revés (idea de saudio.js, FioCode/code.jhx.my.id): el usuario manda
 *      un AUDIO con .audiosticker → se guarda en sesión (60 s) → luego manda
 *      la foto con .audiosticker → el bot los combina.
 *   4. De una vez: foto + audio en el mismo mensaje (uno citado y el otro
 *      adjunto) con .audiosticker → se combinan sin sesión.
 *   5. `.audiosticker cancelar` cancela la sesión.
 *   6. `.safull` (alias audiostickerfull/stickerconsonidofull/saudfull):
 *      igual que .sa pero SIN recorte cuadrado: el WebP conserva la
 *      proporción completa del video/foto (p. ej. 16:9 -> 512x288,
 *      9:16 -> 288x512). .sa recorta al cuadrado centrado 512x512
 *      (crop al lado menor, sin pad transparente). Citado igual que .sa.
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
import { sendSoundSticker, sendSoundSticker150 } from '../src/libraries/sound-sticker.js';
import { canonicalUserJid } from '../src/libraries/lid.js';

const execFileAsync = promisify(execFile);
const MAX_SECONDS = 10; // límite oficial del formato de sticker con sonido
const MAX_ANIMATED_BYTES = 500000;
const MAX_STATIC_BYTES = 100000;
const MAX_AUDIO_BYTES = 256000;
const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const SESSION_SECONDS = 60;
const SILENCE_DB = -50;

const sessions = new Map(); // sender canónico -> { stickerBuffer, isAnimated, audioBuffer, audioMs, kind, full, expiresAt, processing, timer }
// B19: la clave de sesión es el JID canónico (canonicalUserJid resuelve
// LID->PN con la caché de Baileys). Si el mapeo se aprende entre la foto
// y el audio, el remitente cambia de forma; al buscar se canonizan
// también las claves ya guardadas, así la sesión guardada bajo LID se
// encuentra cuando el usuario vuelve como PN (y viceversa).
function resolveSessionKey(conn, sender) {
  const key = canonicalUserJid(conn, sender);
  for (const stored of sessions.keys()) {
    if (canonicalUserJid(conn, stored) === key) return stored;
  }
  return key;
}
// kind: 'image' (se guardó primero la foto, se espera el audio) o 'audio'
// (se guardó primero el audio, se espera la foto).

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

async function encodeAnimatedWebp(inPath, dir, full = false) {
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
      await runAnimatedEncode(src, outPath, fps, qv, size, full);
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
      await runAnimatedEncode(src, outPath, fps, qv, size, full);
    }
    const webp = await fs.promises.readFile(outPath);
    if (webp.length <= MAX_ANIMATED_BYTES - 2000) return webp;
  }
  throw new Error('WEBP-500KB');
}

// Filtro de escala: .sa recorta al cuadrado centrado (crop al lado menor)
// y escala a size x size, sin pad: con pad transparente WhatsApp mostraba
// el contenido con su proporción original (vertical u horizontal), no el
// cuadrado. .safull escala a que el lado mayor sea `size` conservando la
// proporción completa, sin pad ni recorte (16:9 -> 512x288).
// force_divisible_by=2 deja dimensiones pares en .safull.
export function stickerScaleFilter(size, full = false) {
  return full
    ? `scale=${size}:${size}:force_original_aspect_ratio=decrease:force_divisible_by=2`
    : `crop='min(iw,ih)':'min(iw,ih)',scale=${size}:${size}`;
}

async function runAnimatedEncode(inPath, outPath, fps, qv, size, full = false) {
  const args = [
    '-y', '-loglevel', 'error',
    '-i', inPath,
    '-t', String(MAX_SECONDS),
    '-vf', `format=yuv420p,fps=${fps},${stickerScaleFilter(size, full)},format=yuva420p,setsar=1`,
    '-c:v', 'libwebp',
    '-lossless', '0',
    '-compression_level', '6',
    '-q:v', String(qv),
    '-loop', '0',
    '-preset', 'picture',
    '-an',
    // ffmpeg 7+ (Termux) quitó '-vsync' ("Unrecognized option
    // 'vsync'", 2026-12-12): el reemplazo es '-fps_mode passthrough'
    // (equivale al viejo -vsync 0).
    '-fps_mode', 'passthrough',
    outPath,
  ];
  try {
    await execFileAsync('ffmpeg', args, { timeout: 120000 });
  } catch (err) {
    // ffmpeg viejo (< 5.1) no conoce '-fps_mode': se reintenta sin
    // esa opción (el filtro fps ya fija la cadencia). Cualquier
    // otro error se propaga como antes.
    const text = String(err?.stderr || err?.message || '');
    if (!/fps_mode/.test(text) || !/unrecognized|not found|invalid/i.test(text)) throw err;
    const retryArgs = args.filter((a, i) => a !== '-fps_mode' && args[i - 1] !== '-fps_mode');
    await execFileAsync('ffmpeg', retryArgs, { timeout: 120000 });
  }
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

async function encodeStaticWebp(inPath, dir, full = false) {
  const outPath = path.join(dir, 'sticker.webp');
  for (const qv of [80, 65, 50, 35, 20]) {
    await execFileAsync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', inPath,
      '-vf', `format=yuv420p,${stickerScaleFilter(512, full)},format=yuva420p,setsar=1`,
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
    // Elaina 1.5.0 fase 2: payload completo de la librería nueva
    // (wrapper, emoji, mediaDomainInfo, messageSecret, reuse). Si la
    // librería instalada aún no lo trae o la preparación falla antes
    // de enviar, se cae al encoder propio de siempre.
    const sent150 = await sendSoundSticker150(conn, m.chat, {
      sticker: stickerBuffer,
      audio,
      durationMs,
      isAnimated,
      quoted: m,
    });
    if (sent150) return true;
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
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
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

function startSession(m, conn, data, tradutor) {
  const key = resolveSessionKey(conn, m.sender);
  clearSession(key);
  const kind = data.kind || (data.stickerBuffer ? 'image' : 'audio');
  const timer = setTimeout(() => {
    if (!sessions.has(key)) return;
    sessions.delete(key);
    // El aviso depende de qué se guardó primero (foto o audio).
    const text = kind === 'audio' ? tradutor.texto11 : tradutor.texto7;
    conn.sendMessage(m.chat, { text }, { quoted: m }).catch(() => {});
  }, SESSION_SECONDS * 1000);
  sessions.set(key, {
    stickerBuffer: data.stickerBuffer || null,
    isAnimated: !!data.isAnimated,
    audioBuffer: data.audioBuffer || null,
    audioMs: data.audioMs || 0,
    kind,
    full: !!data.full,
    expiresAt: Date.now() + SESSION_SECONDS * 1000,
    processing: false,
    timer,
  });
  return conn.reply(m.chat, kind === 'audio' ? tradutor.texto10 : tradutor.texto2, m);
}

// Extrae el audio de un nodo (audio o nota de voz) y lo deja listo para el
// sticker (Opus 48 kHz mono, máx. 10 s). Devuelve { audio, seconds }.
async function extractAudioBuffer(audioNode) {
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
  return { audio, seconds };
}

// Sesión con FOTO guardada + llega el AUDIO: se combina y se manda.
async function consumeSession(m, conn, audioNode, tradutor) {
  const key = resolveSessionKey(conn, m.sender);
  const session = sessions.get(key);
  if (!session || !session.stickerBuffer) return false;
  if (session.processing) return true;
  session.processing = true;
  try {
    const { audio, seconds } = await extractAudioBuffer(audioNode);
    clearSession(key);
    await sendWithSoundOrFallback(
      conn, m, session.stickerBuffer, session.isAnimated,
      audio, Math.max(1, Math.min(MAX_SECONDS, Math.round(seconds))) * 1000, tradutor,
    );
    return true;
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    session.processing = false;
    console.error('[AUDIOSTICKER SESSION ERROR]', err);
    await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    return true;
  }
}

// AUDIO con el comando y sin sesión (o para reemplazar el audio guardado):
// se guarda el audio y se espera la foto. Devuelve true si se guardó.
async function saveAudioSession(m, conn, audioNode, tradutor, full = false) {
  const key = m.sender;
  try {
    const { audio, seconds } = await extractAudioBuffer(audioNode);
    const audioMs = Math.max(1, Math.min(MAX_SECONDS, Math.round(seconds))) * 1000;
    return startSession(m, conn, { audioBuffer: audio, audioMs, kind: 'audio', full }, tradutor);
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    console.error('[AUDIOSTICKER AUDIO ERROR]', err);
    await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    return true;
  }
}

// Sesión con AUDIO guardado + llega la FOTO: se combina y se manda.
async function consumeAudioSession(m, conn, visualNode, tradutor, full = false) {
  const key = resolveSessionKey(conn, m.sender);
  const session = sessions.get(key);
  if (!session || !session.audioBuffer) return false;
  if (session.processing) return true;
  session.processing = true;
  try {
    const mime = String((visualNode.msg || visualNode).mimetype || visualNode.mediaType || '');
    const buf = await visualNode.download?.();
    if (!buf || !buf.length) throw new Error('ARCHIVO-VACIO');
    if (buf.length > MAX_INPUT_BYTES) throw new Error('ARCHIVO-GRANDE');
    const ext = extFor('image', mime);
    const webp = await withTempDir(async (dir) => {
      const inPath = path.join(dir, `image.${ext}`);
      await fs.promises.writeFile(inPath, buf);
      return encodeStaticWebp(inPath, dir, full || session.full);
    });
    const stickerBuffer = await withExif(webp);
    clearSession(key);
    await sendWithSoundOrFallback(
      conn, m, stickerBuffer, false,
      session.audioBuffer, session.audioMs, tradutor,
    );
    return true;
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    session.processing = false;
    console.error('[AUDIOSTICKER SESSION ERROR]', err);
    await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    return true;
  }
}

// FOTO + AUDIO en el mismo mensaje con el comando: se combinan de una vez.
async function sendPhotoAudioOneShot(m, conn, visualNode, audioNode, tradutor, full = false) {
  try {
    const [webp, audioRes] = await Promise.all([
      (async () => {
        const mime = String((visualNode.msg || visualNode).mimetype || visualNode.mediaType || '');
        const buf = await visualNode.download?.();
        if (!buf || !buf.length) throw new Error('ARCHIVO-VACIO');
        if (buf.length > MAX_INPUT_BYTES) throw new Error('ARCHIVO-GRANDE');
        const ext = extFor('image', mime);
        const webp = await withTempDir(async (dir) => {
          const inPath = path.join(dir, `image.${ext}`);
          await fs.promises.writeFile(inPath, buf);
          return encodeStaticWebp(inPath, dir, full);
        });
        return withExif(webp);
      })(),
      extractAudioBuffer(audioNode),
    ]);
    await sendWithSoundOrFallback(
      conn, m, webp, false,
      audioRes.audio, Math.max(1, Math.min(MAX_SECONDS, Math.round(audioRes.seconds))) * 1000, tradutor,
    );
    return true;
  } catch (err) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
    console.error('[AUDIOSTICKER ONESHOT ERROR]', err);
    await conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    return true;
  }
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const tradutor = getTradutor(m);
  // .safull y alias: proporción completa sin recorte cuadrado.
  const full = /full$/i.test(String(command || ''));
  const rawText = String(text || '').trim();
  const key = resolveSessionKey(conn, m.sender);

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
  const photo = visual && visual.kind !== 'video' ? visual : null;

  // Foto + audio en el mismo mensaje: de una vez, sin sesión.
  if (photo && audioInfo) {
    return sendPhotoAudioOneShot(m, conn, photo.node, audioInfo.node, tradutor, full);
  }

  // Sesión con AUDIO guardado + llega la FOTO: se combina.
  if (session && !session.processing && session.audioBuffer && photo && !audioInfo) {
    return consumeAudioSession(m, conn, photo.node, tradutor, full);
  }

  // Sesión con FOTO guardada + llega el AUDIO (sin foto): se combina.
  if (session && !session.processing && session.stickerBuffer && audioInfo && !visual) {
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
            encodeAnimatedWebp(inPath, dir, full),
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
        import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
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
        return encodeStaticWebp(inPath, dir, full);
      });
      const stickerBuffer = await withExif(webp);
      return startSession(m, conn, { stickerBuffer, isAnimated: false, kind: 'image', full }, tradutor);
    } catch (err) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, err)).catch(() => {});
      console.error('[AUDIOSTICKER IMAGE ERROR]', err);
      return conn.reply(m.chat, `${tradutor.texto5}${err?.message || String(err)}`, m);
    }
  }

  // Audio con el comando y sin sesión: se guarda y se espera la foto
  // (también reemplaza el audio de una sesión de audio existente).
  if (audioInfo) return saveAudioSession(m, conn, audioInfo.node, tradutor, full);

  if (session) {
    return conn.reply(m.chat, session.audioBuffer ? tradutor.texto10 : tradutor.texto2, m);
  }
  return conn.reply(m.chat, full ? (tradutor.texto12 || tradutor.texto1) : tradutor.texto1, m);
};

handler.before = async (m, { conn }) => {
  const session = sessions.get(resolveSessionKey(conn, m.sender));
  // Solo las sesiones con FOTO guardada se completan con un audio suelto
  // (sin comando). Una sesión con AUDIO guardado se completa con la foto
  // usando el comando, para no combinarla con cualquier foto que se mande.
  if (!session || session.processing || !session.stickerBuffer) return false;
  const own = detectMedia(m);
  const quoted = m.quoted ? detectMedia(m.quoted) : { kind: null, node: null };
  const visual = ['video', 'image', 'webp'].includes(own.kind) || ['video', 'image', 'webp'].includes(quoted.kind);
  const audioInfo = own.kind === 'audio' ? own : quoted.kind === 'audio' ? quoted : null;
  if (!audioInfo || visual) return false;
  const tradutor = getTradutor(m);
  await consumeSession(m, conn, audioInfo.node, tradutor);
  return true;
};

handler.help = ['audiosticker', 'safull'];
handler.tags = ['sticker'];
handler.command = ['audiosticker', 'stickerconsonido', 'sa', 'saud', 'safull', 'audiostickerfull', 'stickerconsonidofull', 'saudfull'];
export default handler;
