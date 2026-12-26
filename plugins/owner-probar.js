// Plugin de pruebas (solo owner) para lo nuevo de Baileys2027 y lo existente.
// - Lote 2: VoIP, Store, audio-sticker, flujos nativos,
//   mensajes programados, mensajes modernos, temas de chat, edición descifrada.
// - Botones (builders.ts): copy (cta_copy), call (cta_call), url (cta_url),
//   webview (cta_open_webview), además de reply/lista/encuesta/carrusel.
// - Fakes (createFakeQuoted, PR #528): citas falsas de documento, contacto,
//   ubicación, imagen, vídeo, audio, sticker, pedido y producto.
// - Lo anterior: AIRich + HTML apps.
//
// Uso (solo owner):
//   .probar                  -> muestra la ayuda
//   .probar voip             -> revisa VoIP (WASM + wrtc)
//   .probar voip <número>    -> llamada REAL (30 s, en silencio)
//   .probar voip colgar      -> termina la llamada
//   .probar voippvtts <número> <texto> -> llamada 1:1 que dice el texto
//     con el motor TTS del bot y cuelga al terminar
//   .probar voippv <número> "<canción>" -> busca en YouTube, descarga el
//     audio completo, avisa y llama 1:1 reproduciéndolo
//   .probar voipgc "<canción>" -> igual, pero llamada de grupo en este
//     grupo (suena en todos los participantes)
//   .probar voipvc "<canción>" -> igual, pero chat de voz del grupo
//     (se abre y entra quien quiera, sin timbrar)
//   .probar autoresponder    -> estado/ayuda del autoresponder VoIP
//     (apagado por defecto; on/off, tts, musica, permitir/bloquear,
//     duracion, grabar, historial)
//   .probar store            -> Store en memoria
//   .probar audiosticker     -> responde a un vídeo
//   .probar flujos           -> flujos nativos Web/iOS
//   .probar programado       -> mensaje programado
//   .probar moderno          -> mensaje moderno (pregunta)
//   .probar tema [nombre]    -> temas de chat (sin nombre lista ejemplos)
//   .probar edicion          -> edición descifrada (cómo probarla)
//   .probar copy|call|url|webview -> botones CTA
//   .probar fakedoc|fakecontacto|fakeubicacion|fakeimagen|fakevideo|fakeaudio|fakesticker|fakepedido|fakeproducto
//   .probar airich|html|htmldoc|htmlart|metaai|botones|lista|encuesta|carrusel
//     airich y metaai se envían como reenvío de Meta AI (forwarded +
//     botJid de Meta AI) para que Android renderice la tarjeta; html y
//     htmlart ya reenvían por defecto.
//   .probar viewonce         -> estado Elaina 1.5.0 fases 0-5 (opciones
//     viewOnce activas + helpers presentes, sin red ni envíos); citando
//     un view-once lo revela con readViewOnce de la librería (.rvo intacto)
//   .probar variantes        -> citando media: grupos HD/HEVC/motion del
//     store y calidad elegida (getMediaVariants/getMediaVariant)
//   .probar newsletter [jid|invite] -> solo lectura: sin argumento lista
//     métodos sin red; con argumento, newsletterMetadata resumido
//   .probar catalogo [jid]   -> solo lectura: sin argumento lista métodos
//     sin red; con argumento, getCatalog+getCollections resumidos
//   .probar username [@usuario|lid] -> solo lectura: sin argumento lista
//     métodos sin red; con @usuario resuelve su LID (store + USync) y con
//     un LID resuelve su username. Solo owner; no vuelca el store.
//   .probar estado           -> cita fabricada de estado (status@broadcast):
//     tarjeta "WhatsApp · Estado / Contacto" sobre un texto de prueba
//   .probar cupon|dashboard  -> interactivo crudo { interactive } con imagen
//     de cabecera, single_select y limited_time_offer (messageParamsJson);
//     necesita la forma cruda de Baileys2027 #22 ya fusionado
//   .probar enlace [mini] [1-5] -> externalAdReply con miniatura grande
//     (renderLargerThumbnail); con "mini" la miniatura va pequeña.
//     Variante 1 (defecto) = forma Elaina: texto sin URL, sin mediaUrl,
//     sin quoted. 2 = +quoted, 3 = +URL en el texto, 4 = +mediaUrl,
//     5 = showAdAttribution + containsAutoReply (aislamiento en 1 pasada)
//   .probar interactivo [quick] -> interactivo crudo con imagen de cabecera
//     y nativeFlow sin botones; con argumento, botones quick_reply
//   .probar reenvio          -> reenvía una respuesta rica REAL de Meta AI
//     (responde a ese mensaje): usa forwardRichResponse, con la firma de Meta
//     intacta. Si el citado no trae richResponseMessage, avisa en vez de romper.
//
// Cada prueba comprueba que la función exista en el Baileys instalado antes
// de llamarla: si el panel aún no actualizó Baileys, responde que no está
// disponible en vez de romper. Los auth stores NO son un sub-comando: cambian
// cómo el bot guarda su sesión (cambio de configuración en main.js, PR aparte).
import fs from 'fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  elaina150Status, isViewOnceContent, mediaVariantsReport,
  parseNewsletterArg, parseCatalogArg, summarizeNewsletter,
  summarizeCatalog, viewOnceSendPayload,
} from '../src/libraries/elaina150.js';
import botStore from '../src/libraries/store.js';

const execFileAsync = promisify(execFile);

// Estado VoIP (una sola llamada activa a la vez).
let voipClient = null;
let voipCall = null;
let voipWatchdog = null;
// Nota debug de la llamada activa (panel Errores): disconnectPrevious
// y «voip colgar» no tienen el callLog a mano y sin esto no quedaba
// rastro de quién desconectó ni cuándo.
let voipDebugNote = null;

// Desconecta el VoipClient anterior ANTES de crear otro: cada cliente
// deja su motor WASM y sus handlers en el socket, y acumularlos hacía
// que startVoipCall rechazara con 70008 aunque el peer estuviera bien.
const disconnectPreviousVoipClient = (reason = 'sin-motivo') => {
  if (voipDebugNote) voipDebugNote(`disconnectPreviousVoipClient: ${reason} (hadCall=${!!voipCall} hadClient=${!!voipClient} hadWatchdog=${!!voipWatchdog})`);
  // Una llamada saliente reemplaza al cliente del autoresponder:
  // queda apagado hasta reactivarlo (una llamada por sesión).
  try {
    if (autoresponder.client && voipClient === autoresponder.client && !reason.startsWith('autoresponder')) {
      autoresponder.enabled = false;
      autoresponder.client = null;
    }
  } catch {}
  if (voipWatchdog) { clearTimeout(voipWatchdog); voipWatchdog = null; }
  if (voipCall) { try { voipCall.end(); } catch {} voipCall = null; }
  if (voipClient) { try { voipClient.disconnect(); } catch {} voipClient = null; }
};

// 70008: rechazo síncrono antes del offer (no timbra). Baileys2027 nuevo
// trae status/hasTcToken en el error; el viejo solo el texto.
const isVoip70008 = (e) => e?.status === 70008 || /\b70008\b/.test(String(e?.message || e || ''));
const voip70008Reply = (e) => {
  const causa = e?.hasTcToken === false
    ? 'Causa probable: ese contacto aún no tiene TC token (peer nuevo). Mándale primero un mensaje de texto y reintenta la llamada.'
    : e?.hasTcToken === true
      ? 'Causa probable: lista de dispositivos/LID del peer no aceptada o una llamada anterior viva. Ya desconecté el cliente anterior: reintenta.'
      : 'Causa probable: peer nuevo sin TC token o un cliente VoIP anterior acumulado. Ya desconecté el anterior: mándale primero un mensaje y reintenta.';
  return `❌ VoIP: WhatsApp rechazó la llamada antes de timbrar (70008).\n${causa}`;
};

// Chat de voz no confirmado (Baileys2027 nuevo): ack con error
// (p. ej. 412), watchdog sin Active o fin antes de confirmar. El
// error trae ackError/timedOut/confirmed:false, sin JIDs ni IDs.
const isVoipVoiceChatUnconfirmed = (e) => e?.confirmed === false;
const voipVoiceChatErrorReply = (tradutor, e) => {
  if (e?.ackError) return tradutor.texto21.replace('%ack%', String(e.ackError));
  if (e?.timedOut) return tradutor.texto22.replace('%segundos%', '20');
  return tradutor.texto23;
};
// Watchdog del bot para voipvc: éxito solo con estado Active (6).
// Con Baileys2027 nuevo callGroup ya regresa confirmado; con uno
// viejo regresaba sin ack y se anunciaba un lobby inexistente, con
// el cliente vivo procesando el lobby de otro. Sin Active en 25 s
// se termina y desconecta aquí mismo.
const VOIP_VC_CONFIRM_TIMEOUT_MS = 25000;
const waitVoipVoiceChatActive = (call, timeoutMs = VOIP_VC_CONFIRM_TIMEOUT_MS) => new Promise((resolve) => {
  if (call?.state === 6) return resolve(true);
  let settled = false;
  const finish = (ok) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    try { call.off('connected', onConnected); } catch {}
    try { call.off('ended', onEnded); } catch {}
    resolve(ok);
  };
  const onConnected = () => finish(true);
  const onEnded = () => finish(false);
  const timer = setTimeout(() => finish(false), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  call.once('connected', onConnected);
  call.once('ended', onEnded);
});

// ── VoIP con audio (voippvtts / voippv / voipgc) ─────────────
// La fuente de audio NUNCA viene directa del chat: TTS genera sus
// URLs y YouTube se descarga a un temporal propio validado. Sin
// lavfi: ni rutas del usuario (el feeder aceptaría ambas).
const VOIP_TTS_MAX_CHARS = 1000;
// Topes de la canción de YouTube para llamada: 10 min / 25 MB.
const VOIP_YT_MAX_SECONDS = 600;
const VOIP_YT_MAX_BYTES = 25 * 1024 * 1024;
const VOIP_YT_EXTS = new Set(['mp3', 'm4a', 'ogg', 'opus', 'webm', 'wav', 'aac']);
// Tope de invitados en voipgc: la llamada grupal admite 32 en total
// contando al bot; invitar a todo un grupo grande da ack 439.
const VOIP_GC_MAX_PARTICIPANTS = 31;
// Chat de voz (voipvc) no timbra a nadie, pero con un solo
// participante el motor lo convierte en llamada 1:1 al peer, sin
// lobby @call. Invitar a todo el grupo (30 miembros) dio ack 412
// del servidor, así que subconjunto mínimo: quien manda el comando
// y un participante más; el resto entra al chat si quiere.
const VOIP_VC_MAX_PARTICIPANTS = 2;

const stripQuotes = (s) => String(s || '').trim().replace(/^["'“”«]+|["'“”»]+$/g, '').trim();

// Número válido para llamar: solo dígitos, 10 a 15 (con código país).
const parseVoipNumber = (raw) => {
  const numero = String(raw || '').replace(/\D/g, '');
  return numero.length >= 10 && numero.length <= 15 ? numero : null;
};

// Parte el texto en trozos que Google TTS acepta (máx. 200 por URL).
const chunkTtsText = (text, max = 180) => {
  const chunks = [];
  let rest = String(text || '').replace(/\s+/g, ' ').trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('. ', max);
    if (cut < max * 0.4) cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) cut = max;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
};

// URLs MP3 del motor TTS del bot (@sefinek/google-tts-api, el de .tts).
const ttsAudioUrls = async (text, idioma) => {
  const googleTTS = await import('@sefinek/google-tts-api');
  const lang = { 'pt-br': 'pt' }[idioma] || idioma || 'es';
  let urls = [];
  if (typeof googleTTS.getAllAudioUrls === 'function') {
    urls = googleTTS.getAllAudioUrls(text, { lang, slow: false, host: 'https://translate.google.com' }).map((x) => x.url);
  } else {
    urls = chunkTtsText(text).map((chunk) => googleTTS.getAudioUrl(chunk, { lang, slow: false, host: 'https://translate.google.com' }));
  }
  // Solo URLs https del host de Google Translate que genera la librería.
  urls = urls.filter((u) => typeof u === 'string' && u.startsWith('https://translate.google.com/'));
  if (!urls.length) throw new Error('TTS sin URLs de audio');
  return urls;
};

// Busca la canción y descarga el audio COMPLETO a un temporal propio
// validado (misma cadena que .ytmp3, sin tocar .play). La llamada se
// genera después, con el archivo ya listo. Si algo falla, lanza y no
// se llama. Devuelve { file, title, timestamp, seconds, cleanup }.
const downloadYtAudioForCall = async (query) => {
  const { searchMusic, getAudioBuffer } = await import('../src/libraries/ytmusic.js');
  const result = await searchMusic(query, 'songs');
  if (!result?.videoId) throw new Error('VOIP_YT_SIN_RESULTADO');
  const seconds = Number(result.duration?.seconds) || 0;
  if (seconds > VOIP_YT_MAX_SECONDS) throw new Error('VOIP_YT_MUY_LARGA');
  const { buffer, ext } = await getAudioBuffer(result.videoId);
  if (!buffer?.length || buffer.length > VOIP_YT_MAX_BYTES) throw new Error('VOIP_YT_MUY_PESADA');
  const safeExt = VOIP_YT_EXTS.has(String(ext || '').toLowerCase()) ? String(ext).toLowerCase() : 'mp3';
  const file = path.join(os.tmpdir(), `probar-voip-yt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`);
  fs.writeFileSync(file, buffer);
  return {
    file,
    title: result.title || query,
    timestamp: result.timestamp || result.duration?.timestamp || '',
    seconds,
    cleanup: () => { try { fs.unlinkSync(file); } catch {} },
  };
};

// Detalle al panel Errores; en chat solo va el error corto.
const reportVoipError = (m, conn, e) => {
  import('../src/libraries/errorReport.js')
    .then(({ reportCaughtError }) => reportCaughtError(m, conn, e))
    .catch(() => {});
};

// Enmascara números/JIDs/callIds de una línea de log VoIP antes de
// guardarla en el panel Errores (sin números ni JIDs en los reportes).
const maskVoipLogLine = (line) => String(line)
  .replace(/[A-Za-z0-9._-]+(:\d+)?@(s\.whatsapp\.net|lid|g\.us|hosted|hosted\.lid|call|broadcast|newsletter)/g, '<jid>')
  .replace(/\b[0-9A-Fa-f]{16,}\b/g, '<hex>')
  .replace(/\b\d{10,}\b/g, '<num>');


// Log VoIP persistente en archivo: si el proceso se congela y hay que
// reiniciar el servidor, el registro en Errores nunca se vuelca; este
// archivo sobrevive al reinicio. Líneas ya enmascaradas, append
// síncrono por línea y rotación simple a .1 al pasar 512 KB.
const VOIP_DEBUG_LOG = path.join(process.cwd(), 'src', 'session', 'voip-debug.log');
const appendVoipDebugLog = (line) => {
  try {
    fs.mkdirSync(path.dirname(VOIP_DEBUG_LOG), { recursive: true });
    try {
      if (fs.statSync(VOIP_DEBUG_LOG).size > 512 * 1024) fs.renameSync(VOIP_DEBUG_LOG, `${VOIP_DEBUG_LOG}.1`);
    } catch {}
    fs.appendFileSync(VOIP_DEBUG_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {}
};

// Registro agrupado de una llamada VoIP: buffer con timestamps
// relativos y UN solo registro en el panel Errores al terminar la
// llamada (o a los 90 s), con la secuencia de estados incluida.
// Antes cada línea [RTC] era un error separado y tapaba el panel.
const makeVoipCallLog = (m, conn) => {
  const startedAt = Date.now();
  const lines = [];
  let lastLine = '';
  let flushed = false;
  // Debug del bloqueo: lag del event loop y mensajes entrantes
  // durante la llamada. Sin contenido ni JIDs: solo conteos, tipo
  // de chat y si el texto parece comando. Si el proceso se congela,
  // el intervalo se retrasa y el lag queda registrado al volver.
  let maxLagMs = 0;
  let lagTicks = 0;
  let lastTickAt = Date.now();
  let incomingMessages = 0;
  let incomingCommands = 0;
  const push = (line) => {
    const masked = maskVoipLogLine(line).slice(0, 500);
    if (!masked || masked === lastLine || lines.length >= 300) return;
    lastLine = masked;
    const stamped = `+${((Date.now() - startedAt) / 1000).toFixed(1)}s ${masked}`;
    lines.push(stamped);
    appendVoipDebugLog(stamped);
  };
  const lagTimer = setInterval(() => {
    const now = Date.now();
    const lag = now - lastTickAt - 1000;
    lastTickAt = now;
    lagTicks += 1;
    if (lag > maxLagMs) maxLagMs = lag;
    if (lag >= 250) push(`[debug] event-loop lag ${lag}ms`);
  }, 1000);
  if (typeof lagTimer.unref === 'function') lagTimer.unref();
  const onMessagesUpsert = (ev) => {
    try {
      for (const msg of ev?.messages || []) {
        incomingMessages += 1;
        const text = msg?.message?.conversation || msg?.message?.extendedTextMessage?.text || '';
        const isCommand = /^[.!#$/]/.test(String(text).trim());
        if (isCommand) incomingCommands += 1;
        push(`[debug] mensaje entrante #${incomingMessages} type=${ev?.type || '?'} fromMe=${!!msg?.key?.fromMe} grupo=${String(msg?.key?.remoteJid || '').endsWith('@g.us')} comando=${isCommand} textoLen=${String(text).length}`);
      }
    } catch {}
  };
  try { conn?.ev?.on?.('messages.upsert', onMessagesUpsert); } catch {}
  const stopProbes = () => {
    clearInterval(lagTimer);
    try { conn?.ev?.off?.('messages.upsert', onMessagesUpsert); } catch {}
  };
  const flush = (reason) => {
    if (flushed) return;
    flushed = true;
    clearTimeout(timer);
    stopProbes();
    push(`[debug] resumen: lagMax=${maxLagMs}ms lagTicks=${lagTicks} mensajesEntrantes=${incomingMessages} comandos=${incomingCommands} duracion=${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
    if (voipDebugNote === note) voipDebugNote = null;
    if (!lines.length) return;
    const body = lines.join('\n').slice(0, 12000);
    // Mensaje corto y detalle una sola vez: antes el cuerpo iba en el
    // mensaje y el panel lo repetía completo en el stack.
    const err = new Error(`VoIP llamada (${reason}) — ${lines.length} líneas`);
    err.stack = body;
    reportVoipError(m, conn, err);
  };
  const timer = setTimeout(() => flush('90s'), 90000);
  if (typeof timer.unref === 'function') timer.unref();
  const note = (event) => { try { push(`[evento] ${event}`); } catch {} };
  voipDebugNote = note;
  note(`debug iniciado: listeners messages.upsert=${typeof conn?.ev?.listenerCount === 'function' ? conn.ev.listenerCount('messages.upsert') : -1} wsCBcall=${typeof conn?.ws?.listenerCount === 'function' ? conn.ws.listenerCount('CB:call') : -1}`);
  return {
    // Logger para el VoipClient: solo estado/transporte/error.
    logger: (...args) => {
      try {
        const line = args.map((a) => {
          if (typeof a === 'string') return a;
          try { return JSON.stringify(a); } catch { return String(a); }
        }).join(' ');
        if (!/\[RTC|transport|relay|CallState|error|fail/i.test(line)) return;
        push(line);
      } catch {}
    },
    note,
    flush,
  };
};

// ── Autoresponder VoIP (fase 3) ──────────────────────────────
// Apagado por defecto y solo en memoria: al reiniciar el bot no
// contesta solo hasta que el owner lo active con .probar
// autoresponder on. Contesta con TTS (con aviso de grabación) o
// música descargada al configurar, graba el PCM entrante y manda
// la nota de voz al chat donde se activó. Permitidos: si hay
// lista, solo ellos; bloqueados: se rechaza la llamada.
const AUTORESPONDER_AVISO = 'Esta llamada puede ser grabada.';
const autoresponder = {
  enabled: false,
  mode: 'tts',
  text: 'Hola, soy el asistente automático. Deja tu mensaje después del aviso y te responderemos.',
  idioma: 'es',
  ttsUrls: null,
  music: null,
  allow: new Set(),
  block: new Set(),
  maxSeconds: 60,
  record: true,
  notifyChat: null,
  history: [],
  client: null,
  delaySeconds: 0,
  action: 'accept',
  stats: { aceptadas: 0, rechazadas: 0, ignoradas: 0, terminadas: 0 },
  lidCache: new Map(),
  reconnectHandler: null,
};
const maskPeerDigits = (digits) => (digits && digits.length > 4 ? `…${digits.slice(-4)}` : 'desconocido');
const autoresponderHistory = (action, digits) => {
  autoresponder.history.unshift({ at: new Date().toISOString(), action, peer: maskPeerDigits(digits) });
  autoresponder.history = autoresponder.history.slice(0, 20);
  appendVoipDebugLog(`[autoresponder] ${action} peer=${maskPeerDigits(digits)}`);
};
const prepareAutoresponderAudio = async () => {
  if (autoresponder.mode === 'musica') {
    if (!autoresponder.music) throw new Error('AUTORESPONDER_SIN_MUSICA');
    return;
  }
  autoresponder.ttsUrls = await ttsAudioUrls(`${AUTORESPONDER_AVISO} ${autoresponder.text}`, autoresponder.idioma);
};
// Graba el PCM entrante (Float32 mono 16 kHz) y al colgar manda la
// nota de voz al owner. Tope: duración máxima configurada.
const attachAutoresponderRecorder = (call, conn, digits) => {
  const startedAt = Date.now();
  const buffers = [];
  let samples = 0;
  const maxSamples = autoresponder.maxSeconds * 16000;
  call.on('audio', (pcm) => {
    if (!autoresponder.record || samples >= maxSamples || !pcm?.length) return;
    const take = Math.min(pcm.length, maxSamples - samples);
    const int16 = Buffer.alloc(take * 2);
    for (let i = 0; i < take; i++) {
      const s = Math.max(-1, Math.min(1, pcm[i] || 0));
      int16.writeInt16LE(Math.round(s * 32767), i * 2);
    }
    buffers.push(int16);
    samples += take;
  });
  call.once('ended', async (reason) => {
    if (voipCall === call) voipCall = null;
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    autoresponder.stats.terminadas++;
    autoresponderHistory(`terminada (${reason || '?'}, ${seconds}s)`, digits);
    if (!autoresponder.record || samples < 8000 || !autoresponder.notifyChat) return;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rawFile = path.join(os.tmpdir(), `probar-autoresponder-${stamp}.raw`);
    const oggFile = path.join(os.tmpdir(), `probar-autoresponder-${stamp}.ogg`);
    try {
      fs.writeFileSync(rawFile, Buffer.concat(buffers));
      await execFileAsync('ffmpeg', ['-y', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', rawFile, '-c:a', 'libopus', '-b:a', '24k', oggFile]);
      const audio = fs.readFileSync(oggFile);
      await conn.sendMessage(autoresponder.notifyChat, { text: `📞 Grabación del autoresponder (${maskPeerDigits(digits)}, ${seconds}s):` });
      await conn.sendMessage(autoresponder.notifyChat, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true });
    } catch (e) {
      appendVoipDebugLog(`[autoresponder] error al enviar grabación: ${maskVoipLogLine(e?.message || e)}`);
    } finally {
      try { fs.unlinkSync(rawFile); } catch {}
      try { fs.unlinkSync(oggFile); } catch {}
    }
  });
};
const autoresponderHandler = (conn) => async (incoming) => {
  const peerJid = String(incoming?.peerJid || '');
  let digits = peerJid.split(':')[0].split('@')[0].replace(/\D/g, '');
  if (peerJid.endsWith('@lid')) {
    const cached = autoresponder.lidCache.get(peerJid);
    if (cached) digits = cached;
    else {
      try {
        // Con tope: la decisión no debe tardar; el offer ya entró
        // al motor y la llamada timbra mientras se resuelve.
        const pn = await Promise.race([
          conn.signalRepository?.lidMapping?.getPNForLID?.(peerJid),
          new Promise((r) => setTimeout(() => r(null), 800)),
        ]);
        const pnDigits = String(pn || '').split(':')[0].split('@')[0].replace(/\D/g, '');
        if (pnDigits) { digits = pnDigits; autoresponder.lidCache.set(peerJid, pnDigits); }
      } catch {}
    }
  }
  if (!autoresponder.enabled) { autoresponder.stats.ignoradas++; return 'ignore'; }
  if (digits && autoresponder.block.has(digits)) {
    autoresponder.stats.rechazadas++;
    autoresponderHistory('rechazada (bloqueado)', digits);
    return 'reject';
  }
  if (autoresponder.allow.size && !autoresponder.allow.has(digits)) {
    autoresponder.stats.ignoradas++;
    autoresponderHistory('ignorada (no permitido)', digits);
    return 'ignore';
  }
  if (autoresponder.action === 'reject') {
    autoresponder.stats.rechazadas++;
    autoresponderHistory('rechazada (modo)', digits);
    return 'reject';
  }
  if (autoresponder.action === 'ignore') {
    autoresponder.stats.ignoradas++;
    autoresponderHistory('ignorada (modo)', digits);
    return 'ignore';
  }
  if (autoresponder.delaySeconds > 0) {
    await new Promise((r) => setTimeout(r, autoresponder.delaySeconds * 1000));
    if (!autoresponder.enabled) return 'ignore';
  }
  return {
    action: 'accept',
    ...(autoresponder.mode === 'musica'
      ? { audioSource: autoresponder.music.file }
      : { playlist: autoresponder.ttsUrls }),
    durationMs: autoresponder.maxSeconds * 1000,
    endWhenQueueEmpty: false,
    onAccepted: (call) => {
      // Solo anunciar si el motor creó la llamada (ReceivedCall=3,
      // AcceptSent=4, AcceptReceived=5, Active=6); en Idle era falso.
      if (![3, 4, 5, 6].includes(Number(call?.state))) {
        appendVoipDebugLog(`[autoresponder] no contestada (estado ${Number(call?.state) || 0}) peer=…${String(digits).slice(-4)}`);
        return;
      }
      voipCall = call;
      autoresponder.stats.aceptadas++;
      autoresponderHistory('contestada', digits);
      if (autoresponder.notifyChat) {
        conn.sendMessage(autoresponder.notifyChat, { text: `📞 Autoresponder contestó a ${maskPeerDigits(digits)}.` }).catch(() => {});
      }
      attachAutoresponderRecorder(call, conn, digits);
    },
  };
};
const startAutoresponder = async (m, conn, baileys, idioma) => {
  if (typeof baileys.makeVoipSessionManager !== 'function' && typeof baileys.makeVoipClient !== 'function') throw new Error('AUTORESPONDER_SIN_VOIP');
  autoresponder.idioma = idioma || autoresponder.idioma;
  await prepareAutoresponderAudio();
  disconnectPreviousVoipClient('autoresponder-on');
  const makeClient = typeof baileys.makeVoipSessionManager === 'function'
    ? (c, o) => baileys.makeVoipSessionManager(c, { ...o, maxConcurrentCalls: 2 })
    : baileys.makeVoipClient;
  const client = await makeClient(conn, {
    receiveAudio: true,
    logger: (...args) => {
      try {
        const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
        if (/\[RTC|error|fail/i.test(line)) appendVoipDebugLog(maskVoipLogLine(line).slice(0, 500));
      } catch {}
    },
    onIncomingCall: autoresponderHandler(conn),
  });
  if (typeof client.setIncomingCallHandler !== 'function') {
    try { client.disconnect(); } catch {}
    throw new Error('AUTORESPONDER_SIN_SOPORTE');
  }
  voipClient = client;
  autoresponder.client = client;
  autoresponder.enabled = true;
  autoresponder.notifyChat = m.chat;
  // Reenganche tras reconexión: el ws nuevo no trae los handlers
  // CB:call del cliente VoIP y el autoresponder quedaba sordo.
  if (autoresponder.reconnectHandler) { try { conn.ev.off('connection.update', autoresponder.reconnectHandler); } catch {} }
  autoresponder.reconnectHandler = ({ connection }) => {
    if (connection !== 'open' || !autoresponder.enabled || autoresponder.client !== client) return;
    Promise.resolve(client.attach?.(conn)).then(() => appendVoipDebugLog('[autoresponder] reenganchado tras reconexión')).catch((e) => appendVoipDebugLog(`[autoresponder] error reenganche: ${maskVoipLogLine(e?.message || e)}`));
  };
  try { conn.ev.on('connection.update', autoresponder.reconnectHandler); } catch {}
};
const stopAutoresponder = (conn) => {
  autoresponder.enabled = false;
  if (conn && autoresponder.reconnectHandler) { try { conn.ev.off('connection.update', autoresponder.reconnectHandler); } catch {} }
  autoresponder.reconnectHandler = null;
  if (autoresponder.client) {
    try { autoresponder.client.setIncomingCallHandler(null); } catch {}
  }
  if (voipClient && voipClient === autoresponder.client) disconnectPreviousVoipClient('autoresponder-off');
  autoresponder.client = null;
};
const autoresponderStatus = () => [
  `📞 Autoresponder: ${autoresponder.enabled ? 'ACTIVO' : 'apagado'}`,
  `• Modo: ${autoresponder.mode === 'musica' ? `música (${autoresponder.music?.title || 'sin descargar'})` : 'TTS'}`,
  `• Texto: ${autoresponder.text}`,
  `• Duración máxima: ${autoresponder.maxSeconds}s`,
  `• Grabación: ${autoresponder.record ? 'sí' : 'no'} (con aviso al contestar)`,
  `• Acción: ${autoresponder.action} · demora: ${autoresponder.delaySeconds}s`,
  `• Stats: aceptadas ${autoresponder.stats.aceptadas} · rechazadas ${autoresponder.stats.rechazadas} · ignoradas ${autoresponder.stats.ignoradas} · terminadas ${autoresponder.stats.terminadas}`,
  `• Permitidos: ${autoresponder.allow.size ? [...autoresponder.allow].map(maskPeerDigits).join(', ') : 'todos'}`,
  `• Bloqueados: ${autoresponder.block.size ? [...autoresponder.block].map(maskPeerDigits).join(', ') : 'ninguno'}`,
  '',
  'Comandos:',
  '.probar autoresponder on',
  '.probar autoresponder off',
  '.probar autoresponder tts <texto>',
  '.probar autoresponder musica <canción>',
  '.probar autoresponder permitir <número>',
  '.probar autoresponder quitar <número>',
  '.probar autoresponder bloquear <número>',
  '.probar autoresponder desbloquear <número>',
  '.probar autoresponder duracion <segundos>',
  '.probar autoresponder grabar on|off',
  '.probar autoresponder historial',
  '.probar autoresponder demora <0-10>',
  '.probar autoresponder accion accept|reject|ignore',
].join('\n');

// createFakeQuoted (src/libraries/fake-messages.js, PR #528), con caché.
let _fakeQuotedFn = null;
const getFakeQuoted = async () => {
  if (_fakeQuotedFn) return _fakeQuotedFn;
  try {
    const mod = await import('../src/libraries/fake-messages.js');
    if (typeof mod.createFakeQuoted === 'function') { _fakeQuotedFn = mod.createFakeQuoted; return _fakeQuotedFn; }
  } catch {}
  return null;
};

const handler = async (m, { conn, text }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.owner_probar;

  const parts = (text || '').trim().split(/\s+/);
  const sub = (parts[0] || 'ayuda').toLowerCase();
  const args = parts.slice(1);
  if (sub === 'ayuda' || sub === 'help' || sub === 'menu') {
    return m.reply(tradutor.texto1);
  }

  // Importa Baileys de forma dinámica: si el Baileys instalado aún no trae
  // lo nuevo, el import no rompe; las funciones simplemente no existen.
  let baileys = {};
  try {
    baileys = await import('baileys');
  } catch {
    baileys = {};
  }

  const notAvailable = (fn) => m.reply(`${tradutor.texto2} (${fn})`);
  const ok = (que) => m.reply(`${tradutor.texto4} ${que}`);
  const botJid = conn.user?.id || '0@s.whatsapp.net';

  // Manda un mensaje citando un contenido falso (createFakeQuoted).
  const sendFake = async (content, label) => {
    const createFakeQuoted = await getFakeQuoted();
    if (!createFakeQuoted) return notAvailable('createFakeQuoted');
    const quoted = createFakeQuoted(content, { remoteJid: m.chat, participant: botJid });
    await conn.sendMessage(m.chat, { text: `Cita falsa: ${label}.` }, { quoted });
    return ok(`cita falsa: ${label}`);
  };

  // Imagen del menú (Buffer que carga config.js) para cabeceras/tarjetas.
  const menuImage = () => (Buffer.isBuffer(global.imagen1) && global.imagen1.length ? global.imagen1 : null);
  // Miniatura jpeg reducida con sharp. Si sharp falla NO se manda el
  // Buffer original (PNG de ~1,5 MB como thumbnail puede hacer que el
  // cliente normal descarte la tarjeta): mejor sin thumbnail.
  const thumbJpeg = async (size = 640) => {
    const source = menuImage();
    if (!source) return null;
    try {
      const sharpMod = await import('sharp');
      const sharp = sharpMod.default || sharpMod;
      return await sharp(source).resize(size, size, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
    } catch {
      return null;
    }
  };
  // Interactivo crudo { interactive: {...} } de Baileys2027 #22: header con
  // imagen Buffer, body/footer y nativeFlow { buttons, messageParamsJson }.
  // Una librería vieja no conoce la clave y revienta con "Invalid media
  // type": se traduce a un aviso claro de reinstalar Baileys.
  const sendRawInteractive = async (interactive) => {
    if (typeof baileys.generateWAMessageContent !== 'function') {
      await notAvailable('generateWAMessageContent (interactivo crudo, Baileys2027 #22)');
      return false;
    }
    try {
      await conn.sendMessage(m.chat, { interactive }, { quoted: m });
      return true;
    } catch (e) {
      if (/invalid media type/i.test(e?.message || '')) {
        await m.reply('❌ El Baileys instalado no soporta el interactivo crudo { interactive } (Baileys2027 #22). Actualiza con pull + `rm -rf node_modules/baileys && npm install` + reinicio.');
        return false;
      }
      throw e;
    }
  };

  try {
    // ── NUEVO ──────────────────────────────────────────
    if (sub === 'airich') {
      if (typeof baileys.AIRich !== 'function') return notAvailable('AIRich');
      const rich = new baileys.AIRich(conn);
      rich.setTitle('Prueba AIRich');
      rich.addText('Esto es un mensaje AIRich de prueba desde el bot.');
      rich.addSuggest(['¿Qué es AIRich?', 'Probar HTML', 'Ver botones']);
      rich.addFooterAction({ text: 'Ver Baileys2027', type: 'OPEN_FULL_VIEW', url: 'https://github.com/BrunoSobrino/Baileys2027' });
      // Reenvío de Meta AI: Android solo renderiza la tarjeta AIRich cuando
      // viene como forward de Meta AI (botJid de Meta AI); como mensaje
      // propio del bot la enmascara. Verificado en vivo con `=>` (2026-12-11).
      await rich.send(m.chat, { forwarded: true, forwardWrapper: true, botJid: baileys.AIRich.DEFAULT_BOT_JID || '867051314767696@bot' });
      return ok('AIRich (texto + píldoras + acción de pie)');
    }

    if (sub === 'html') {
      if (typeof baileys.sendHtmlApp !== 'function') return notAvailable('sendHtmlApp');
      // La mini-app solo renderiza si el ancho Y el alto van bien definidos
      // (viewport + CSS 260x160, verificado en vivo 2026-12-11). Aun así es
      // solo WhatsApp Business: el WhatsApp normal la rechaza ("actualizar
      // WhatsApp") por límite del cliente; ahí la vía es .probar htmlart.
      const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=260, initial-scale=1"><style>html,body{margin:0;padding:0;width:260px;height:160px}body{font-family:sans-serif;text-align:center}</style></head><body><h1>Mini-app de prueba</h1><p>Enviada por el bot como reenvío de Meta AI.</p></body></html>';
      await baileys.sendHtmlApp(conn, m.chat, html, {
        title: 'Prueba HTML',
        height: 160,
        bypassDownload: true,
        label: 'Mini-app de prueba',
        quoted: m,
        forwarded: true,
        forwardWrapper: true,
        botJid: (baileys.AIRich && baileys.AIRich.DEFAULT_BOT_JID) || '867051314767696@bot'
      });
      return ok('mini-app HTML (sendHtmlApp)');
    }

    if (sub === 'htmldoc') {
      if (typeof baileys.sendHtmlDocument !== 'function') return notAvailable('sendHtmlDocument');
      const html = '<!doctype html><html><head><meta charset="utf-8"><title>Prueba</title></head><body><h1>Documento HTML de prueba</h1><p>Enviado por el bot con sendHtmlDocument.</p></body></html>';
      await baileys.sendHtmlDocument(conn, m.chat, html, { fileName: 'prueba.html', caption: 'Documento HTML de prueba' });
      return ok('HTML como documento (sendHtmlDocument)');
    }

    if (sub === 'htmlart') {
      if (typeof baileys.sendHtmlArtifact !== 'function') return notAvailable('sendHtmlArtifact');
      const html = '<!doctype html><html><head><meta charset="utf-8"><title>Prueba</title></head><body><h1>Artefacto HTML de prueba</h1><p>Enviado por el bot con sendHtmlArtifact.</p></body></html>';
      await baileys.sendHtmlArtifact(conn, m.chat, html, { fileName: 'prueba.html', title: 'Prueba HTML' });
      return ok('HTML como artefacto (sendHtmlArtifact)');
    }

    if (sub === 'metaai') {
      if (typeof baileys.sendAIRichMessage !== 'function' || typeof baileys.quizSection !== 'function' || typeof baileys.quizQuestion !== 'function') return notAvailable('sendAIRichMessage/quizSection');
      const quiz = baileys.quizSection({
        title: 'Quiz de prueba',
        subject: 'Baileys2027',
        questions: [
          baileys.quizQuestion({
            question: '¿Qué librería usa el bot?',
            options: ['Baileys2027', 'Otra', 'Ninguna'],
            correctIndices: [0],
            explanation: 'El bot usa Baileys2027.'
          })
        ]
      });
      // Igual que airich: reenvío de Meta AI para que Android renderice el quiz.
      await baileys.sendAIRichMessage(conn, m.chat, { sections: [quiz], forwarded: true, forwardWrapper: true, botJid: (baileys.AIRich && baileys.AIRich.DEFAULT_BOT_JID) || '867051314767696@bot' });
      return ok('quiz estilo Meta AI (quizSection)');
    }

    // ── AIRich tabla/imagen + interactivos fake/nativo (demos) ────────────
    // tabla e imagen se envían como reenvío de Meta AI (forwarded +
    // forwardWrapper + botJid de Meta AI): es lo que hace que Android
    // renderice la tarjeta AIRich (verificado en vivo 2026-12-11); como
    // mensaje propio del bot, Android la enmascara.
    if (sub === 'tabla') {
      if (typeof baileys.AIRich !== 'function') return notAvailable('AIRich');
      const rich = new baileys.AIRich(conn);
      rich.setTitle('Comandos TheMystic-Bot');
      rich.addText('📋 Lista rápida');
      rich.addTable([
        ['Comando', 'Descripción'],
        ['.ping', 'Latencia del bot'],
        ['.menu', 'Menú del bot'],
        ['.serbot', 'Crear un sub-bot']
      ]);
      rich.addText('TheMystic-Bot-MD');
      await rich.send(m.chat, { forwarded: true, forwardWrapper: true, botJid: baileys.AIRich.DEFAULT_BOT_JID || '867051314767696@bot' });
      return ok('tabla AIRich (addTable, reenvío de Meta AI)');
    }

    if (sub === 'imagen') {
      if (typeof baileys.AIRich !== 'function') return notAvailable('AIRich');
      const rich = new baileys.AIRich(conn);
      rich.setTitle('Prueba de imagen');
      // Imagen pública y estable de Wikimedia Commons (Blue Marble, NASA/
      // Apollo 17, dominio público), miniatura 960x960 para no cargar el
      // original de 3000x3000. Firma: addImage(url, { width, height, status }).
      rich.addImage('https://thumb.wikimedia.org/wikipedia/commons/thumb/c/cb/The_Blue_Marble_%28remastered%29.jpg/960px-The_Blue_Marble_%28remastered%29.jpg', { width: 960, height: 960, status: 'READY' });
      rich.addText('Imagen de prueba desde Wikimedia Commons (Blue Marble, Apollo 17).');
      // bypassDownload: tarjeta GenAI con media (fase 2): la primera
      // stanza va sin unifiedResponse y luego llega la edición completa
      // con edit=1 (fase 0). Explícito para ejercitar ese camino.
      await rich.send(m.chat, { forwarded: true, forwardWrapper: true, bypassDownload: true, botJid: baileys.AIRich.DEFAULT_BOT_JID || '867051314767696@bot' });
      return ok('imagen AIRich GenAI (addImage, bypassDownload, reenvío de Meta AI)');
    }

    // Interactivos vía el atajo curried sendInteractiveMessage de
    // builders.ts: sendInteractiveMessage(conn)(jid, data, quoted). El
    // builder Interactive lee header.title y body.text (un body como string
    // se pierde: bodyText cae a title), y resolveNativeFlowButtons deja pasar
    // los botones ya formateados { name, buttonParamsJson }. No se añade
    // additionalNodes/biz a mano: el relay del socket añade el nodo biz de
    // flujo nativo.
    if (sub === 'fake') {
      if (typeof baileys.sendInteractiveMessage !== 'function') return notAvailable('sendInteractiveMessage');
      await baileys.sendInteractiveMessage(conn)(m.chat, {
        header: { title: 'TheMystic-Bot' },
        body: { text: 'Panel de control' },
        footer: 'Sistema de Control',
        buttons: [{ name: 'inapp_signup', buttonParamsJson: '{}' }]
      }, m);
      return ok('fake interactivo (inapp_signup)');
    }

    if (sub === 'nativo') {
      if (typeof baileys.sendInteractiveMessage !== 'function') return notAvailable('sendInteractiveMessage');
      await baileys.sendInteractiveMessage(conn)(m.chat, {
        header: { title: 'TheMystic-Bot' },
        body: { text: 'Elige una opción de la lista nativa.' },
        footer: 'Sistema de Control',
        buttons: [{
          name: 'single_select',
          buttonParamsJson: JSON.stringify({
            title: 'Ver opciones',
            sections: [{
              title: 'Opciones de prueba',
              rows: [
                { title: 'Opción 1', description: 'Primera opción', id: 'opcion1' },
                { title: 'Opción 2', description: 'Segunda opción', id: 'opcion2' },
                { title: 'Opción 3', description: 'Tercera opción', id: 'opcion3' }
              ]
            }]
          })
        }]
      }, m);
      return ok('lista nativa (single_select)');
    }

    // ── Tipos nuevos: estado / cupón / enlace / interactivo crudo ─────────
    // Cita de estado: el citado apunta a status@broadcast con el remitente
    // como participante; generateWAMessageFromContent pone remoteJid,
    // participant, stanzaId y quotedMessage en el contextInfo, y WhatsApp
    // dibuja la tarjeta "WhatsApp · Estado / Contacto".
    if (sub === 'estado' || sub === 'status') {
      const participant = /@s\.whatsapp\.net$/.test(m.sender || '')
        ? m.sender
        : botJid.split(':')[0].split('@')[0] + '@s.whatsapp.net';
      const stanzaId = typeof baileys.generateMessageIDV2 === 'function'
        ? baileys.generateMessageIDV2()
        : '3EB0' + Array.from({ length: 16 }, () => '0123456789ABCDEF'[Math.floor(Math.random() * 16)]).join('');
      const quoted = {
        key: { remoteJid: 'status@broadcast', fromMe: false, id: stanzaId, participant },
        message: { conversation: 'Estado de prueba de TheMystic-Bot 🔮' }
      };
      await conn.sendMessage(m.chat, { text: '👀 Cita de estado de prueba: arriba debería verse la tarjeta del estado citado.' }, { quoted });
      return ok('cita de estado (status@broadcast)');
    }

    // Cupón/dashboard: interactivo crudo con oferta de tiempo limitado
    // (limited_time_offer en messageParamsJson) y lista single_select.
    if (sub === 'cupon' || sub === 'cupón' || sub === 'dashboard') {
      const user = global.db?.data?.users?.[m.sender] || {};
      const nivel = Number(user.level) || 0;
      const exp = Number(user.exp) || 0;
      const progreso = Math.min(10, Math.max(0, Math.floor((exp % 1000) / 100)));
      const barra = '█'.repeat(progreso) + '░'.repeat(10 - progreso);
      const body = [
        '🔮 *TheMystic-Bot-MD — Panel*',
        '',
        `👤 *Perfil:* ${m.pushName || 'Owner'}`,
        `⭐ *Nivel:* ${nivel} · *EXP:* ${exp}`,
        `📈 *Progreso:* [${barra}] ${progreso * 10}%`,
        '',
        '🖥️ *Sistema*',
        `• Bot: ${global.wm || 'TheMystic-Bot'}`,
        `• Plataforma: ${process.platform} · Node ${process.version}`,
        `• Activo: ${Math.floor(process.uptime() / 60)} min`,
        '',
        '🎟️ Tienes una oferta activa: copia el código *MYSTIC* antes de que expire y abre el menú para seguir.'
      ].join('\n');
      const image = menuImage();
      const sent = await sendRawInteractive({
        header: { title: 'TheMystic-Bot', ...(image ? { image } : {}) },
        body: { text: body },
        footer: 'TheMystic-Bot-MD · Panel de prueba',
        nativeFlow: {
          buttons: [{
            name: 'single_select',
            buttonParamsJson: JSON.stringify({
              title: 'Abrir menú',
              sections: [{
                title: 'Acciones rápidas',
                rows: [
                  { title: 'Ping', description: 'Latencia del bot', id: '.ping' },
                  { title: 'Menú', description: 'Menú principal del bot', id: '.menu' }
                ]
              }]
            })
          }],
          messageParamsJson: JSON.stringify({
            limited_time_offer: {
              text: 'Dashboard',
              url: 'https://github.com/BrunoSobrino/TheMystic-Bot-MD',
              copy_code: 'MYSTIC',
              expiration_time: Math.floor(Date.now() / 1000) + 86400
            }
          })
        }
      });
      if (!sent) return;
      return ok('cupón/dashboard (limited_time_offer + single_select)');
    }

    // Enlace con tarjeta externalAdReply: miniatura grande por defecto;
    // ".probar enlace mini" manda la pequeña para comparar.
    // Forma por defecto (variante 1) = la documentada de Elaina, que sí se
    // ve en WhatsApp normal: texto SIN URL, sin mediaUrl, sin quoted,
    // showAdAttribution:false y solo sourceUrl. El intento anterior
    // añadía mediaUrl = sourceUrl: con mediaType IMAGE el
    // cliente espera una imagen en mediaUrl y recibía la página HTML,
    // así que descartaba la tarjeta en normal (Business la dibujaba).
    // Variantes de aislamiento por si la 1 aún no se ve:
    //   2 = +quoted   3 = +URL en el texto   4 = +mediaUrl = sourceUrl
    //   5 = showAdAttribution:true + containsAutoReply:true
    if (sub === 'enlace' || sub === 'link') {
      const tokens = args.map((a) => a.toLowerCase());
      const mini = tokens.includes('mini');
      const variantToken = tokens.find((a) => /^\d+$/.test(a));
      const variant = variantToken ? Number(variantToken) : 1;
      if (variant < 1 || variant > 5) {
        return m.reply('Uso: *.probar enlace [mini] [1-5]* — 1 forma Elaina (defecto), 2 +quoted, 3 +URL en texto, 4 +mediaUrl, 5 atribución.');
      }
      const sourceUrl = 'https://github.com/BrunoSobrino/TheMystic-Bot-MD';
      const thumbnail = await thumbJpeg(mini ? 200 : 640);
      const descriptions = {
        1: 'forma Elaina: sin URL en texto, sin mediaUrl, sin quoted',
        2: 'forma Elaina + quoted',
        3: 'forma Elaina + URL en el texto',
        4: 'forma Elaina + mediaUrl = sourceUrl',
        5: 'forma Elaina + showAdAttribution + containsAutoReply'
      };
      await conn.sendMessage(m.chat, {
        text: `🔗 Prueba de enlace con tarjeta ${mini ? 'pequeña' : 'grande'} (externalAdReply), variante ${variant}.${variant === 3 ? `\n${sourceUrl}` : ''}`,
        // Sin link preview normal: la tarjeta ES la vista previa; un
        // matchedText competidor también puede ocultar externalAdReply.
        linkPreview: null,
        contextInfo: {
          ...(variant === 5 ? { containsAutoReply: true } : {}),
          externalAdReply: {
            title: 'TheMystic-Bot-MD',
            body: 'Bot de WhatsApp en JavaScript con Baileys2027',
            mediaType: 1,
            ...(thumbnail ? { thumbnail } : {}),
            renderLargerThumbnail: !mini,
            sourceUrl,
            ...(variant === 4 ? { mediaUrl: sourceUrl } : {}),
            showAdAttribution: variant === 5
          }
        }
      }, variant === 2 ? { quoted: m } : {});
      return ok(`enlace externalAdReply variante ${variant} (${descriptions[variant]}; miniatura ${mini ? 'pequeña' : 'grande'}${thumbnail ? '' : ', SIN thumbnail: sharp no disponible'})`);
    }

    // Interactivo crudo mínimo: imagen de cabecera y nativeFlow sin
    // botones; con argumento (p. ej. "quick") lleva quick_reply.
    if (sub === 'interactivo') {
      const conBotones = args.length > 0;
      const image = menuImage();
      const sent = await sendRawInteractive({
        header: { title: 'TheMystic-Bot', ...(image ? { image } : {}) },
        body: { text: conBotones ? 'Interactivo de prueba con botones quick_reply.' : 'Interactivo de prueba sin botones (nativeFlow vacío).' },
        footer: 'TheMystic-Bot-MD',
        nativeFlow: {
          buttons: conBotones
            ? [
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Ping', id: '.ping' }) },
                { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: 'Menú', id: '.menu' }) }
              ]
            : []
        }
      });
      if (!sent) return;
      return ok(`interactivo crudo (${conBotones ? 'quick_reply' : 'sin botones'})`);
    }

    // ── Reenvío de respuesta rica REAL de Meta AI (prueba) ─────────────────
    // Responde a un mensaje de Meta AI con .probar reenvio: el bot lo reenvía
    // tal cual con forwardRichResponse (firma de Meta intacta, sin re-firmar).
    // El citado puede venir procesado (m.quoted) o crudo (contextInfo); se
    // prueban los dos. Si ninguno trae richResponseMessage, avisa el error.
    if (sub === 'reenvio' || sub === 'reenviar') {
      if (typeof baileys.forwardRichResponse !== 'function') return notAvailable('forwardRichResponse');
      const quoted = m.quoted;
      if (!quoted) return m.reply('❌ Responde a un mensaje de Meta AI con *.probar reenvio*.');
      const candidates = [quoted];
      const rawQuoted = m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      if (rawQuoted) candidates.push({ message: rawQuoted });
      let lastErr = null;
      for (const cand of candidates) {
        try {
          await baileys.forwardRichResponse(conn, m.chat, cand);
          return ok('reenvío de respuesta rica de Meta AI');
        } catch (e) {
          lastErr = e;
        }
      }
      throw lastErr;
    }

    // ── NUEVO LOTE 2 ─────────────────────────────
    // Arranca una llamada VoIP con audio reusando voipClient/voipCall
    // (una sola activa por sesión: la nueva reemplaza a la anterior).
    // onEnded limpia temporales al colgar, termine como termine.
    const startVoipAudioCall = async (target, callOpts, { group = false, onEnded = null, voiceChatConfirm = null, expectedMs = 0 } = {}) => {
      if (typeof baileys.makeVoipClient !== 'function' && typeof baileys.VoipClient !== 'function') return null;
      try { await import('@roamhq/wrtc'); } catch { throw new Error('VOIP_SIN_WRTC'); }
      const callLog = makeVoipCallLog(m, conn);
      const reuseManager = autoresponder.enabled && autoresponder.client && typeof autoresponder.client.callMany === 'function' ? autoresponder.client : null;
      if (!reuseManager) disconnectPreviousVoipClient('antes-de-crear-cliente');
      callLog.note(reuseManager ? 'reusando pool autoresponder' : 'creando VoipClient');
      const client = reuseManager || await baileys.makeVoipClient(conn, { logger: callLog.logger, receiveAudio: false });
      voipClient = client;
      let call;
      try {
        call = group
          ? await client.callGroup(target, callOpts)
          : await client.call(target, callOpts);
      } catch (e) {
        callLog.note(`error al iniciar: ${e?.message || e}`);
        callLog.flush('error al iniciar');
        // Cliente que no arrancó no se queda acumulado para la próxima.
        if (!reuseManager && voipClient === client) disconnectPreviousVoipClient('error-al-iniciar');
        throw e;
      }
      voipCall = call;
      // Watchdog duro: si al acabar el audio no llega ended (feeder
      // colgado, motor sin Active), el cliente quedaba vivo sobre el
      // socket y el bot dejaba de responder mensajes. Pasado lo
      // esperado + timbrado se desconecta sí o sí.
      if (expectedMs > 0) {
        if (voipWatchdog) clearTimeout(voipWatchdog);
        voipWatchdog = setTimeout(() => {
          voipWatchdog = null;
          if (voipCall === call && voipClient === client) {
            callLog.note('watchdog: sin ended tras el audio, desconectando cliente VoIP');
            if (reuseManager) { try { call.end(); } catch {} } else disconnectPreviousVoipClient('watchdog-bot');
            if (onEnded) { try { onEnded(); } catch {} }
            callLog.flush('watchdog');
          }
        }, expectedMs + 60000);
        if (typeof voipWatchdog.unref === 'function') voipWatchdog.unref();
      }
      // Avisos de estado: la próxima prueba dice si timbra, si el motor
      // marca conectado y si cuelga solo al vaciar la cola.
      callLog.note(`llamada creada: state=${call.state} expectedMs=${expectedMs} group=${group}`);
      call.once('ringing', () => { callLog.note('ringing'); m.reply(tradutor.texto15).catch(() => {}); });
      call.once('connected', () => { callLog.note('connected'); m.reply(tradutor.texto16).catch(() => {}); });
      try { call.on('idle', () => callLog.note('idle (cola de audio vacía)')); } catch {}
      try { call.on('track', () => callLog.note('track start')); } catch {}
      try { call.on('trackend', () => callLog.note('track end')); } catch {}
      // Sin confirmar el chat de voz no se anuncia «terminada»: el
      // mensaje que manda es el de no confirmado (texto21-23).
      call.once('ended', (reason) => { callLog.note(`ended reason=${reason || '?'}`); if (!voiceChatConfirm || voiceChatConfirm.confirmed) m.reply(tradutor.texto17).catch(() => {}); });
      call.once('ended', () => {
        if (voipWatchdog) { clearTimeout(voipWatchdog); voipWatchdog = null; }
        if (voipCall === call) voipCall = null;
        // Cliente desconectado al terminar: sin motor/handlers vivos
        // que dejen la llamada zombie para la siguiente.
        if (!reuseManager && voipClient === client) disconnectPreviousVoipClient('ended');
        if (onEnded) { try { onEnded(); } catch {} }
        callLog.flush('terminada');
      });
      return call;
    };
    const voipErrorReply = (e) => {
      reportVoipError(m, conn, e);
      if (isVoipVoiceChatUnconfirmed(e)) return m.reply(voipVoiceChatErrorReply(tradutor, e));
      if (isVoip70008(e)) return m.reply(voip70008Reply(e));
      return m.reply(e?.message === 'VOIP_SIN_WRTC' ? tradutor.texto8 : tradutor.texto7);
    };

    if (sub === 'voippvtts') {
      const numero = parseVoipNumber(args[0]);
      const texto = stripQuotes(args.slice(1).join(' '));
      if (!numero || !texto) return m.reply(tradutor.texto5);
      if (texto.length > VOIP_TTS_MAX_CHARS) return m.reply(tradutor.texto5);
      try {
        const urls = await ttsAudioUrls(texto, idioma);
        // Tope de llamada: tiempo estimado de habla + timbrado.
        const speechMs = Math.ceil(texto.length / 12) * 1000;
        const durationMs = Math.min(300000, Math.max(45000, speechMs + 30000));
        const call = await startVoipAudioCall(numero, { playlist: urls, endWhenQueueEmpty: true, durationMs }, { expectedMs: speechMs });
        if (!call) return notAvailable('makeVoipClient/VoipClient');
        return m.reply(tradutor.texto6.replace('%numero%', numero));
      } catch (e) {
        return voipErrorReply(e);
      }
    }

    if (sub === 'voippv') {
      const numero = parseVoipNumber(args[0]);
      const query = stripQuotes(args.slice(1).join(' '));
      if (!numero || !query) return m.reply(tradutor.texto9);
      let audio = null;
      try {
        // Primero descarga completa; si falla, no se llama.
        audio = await downloadYtAudioForCall(query);
      } catch (e) {
        reportVoipError(m, conn, e);
        return m.reply(tradutor.texto11);
      }
      try {
        await m.reply(tradutor.texto10.replace('%titulo%', audio.title).replace('%duracion%', audio.timestamp || ''));
        const durationMs = Math.min(900000, Math.max(90000, (audio.seconds || 300) * 1000 + 45000));
        const call = await startVoipAudioCall(numero, { audioSource: audio.file, endWhenQueueEmpty: true, durationMs }, { onEnded: audio.cleanup, expectedMs: (audio.seconds || 300) * 1000 });
        if (!call) { audio.cleanup(); return notAvailable('makeVoipClient/VoipClient'); }
        return m.reply(tradutor.texto12.replace('%numero%', numero));
      } catch (e) {
        audio.cleanup();
        return voipErrorReply(e);
      }
    }

    if (sub === 'voipgc' || sub === 'voipvc') {
      const voiceChat = sub === 'voipvc';
      const query = stripQuotes(args.join(' '));
      if (!m.chat?.endsWith('@g.us') || !query) return m.reply(voiceChat ? tradutor.texto18 : tradutor.texto13);
      let audio = null;
      try {
        // Primero descarga completa; si falla, no se llama.
        audio = await downloadYtAudioForCall(query);
      } catch (e) {
        reportVoipError(m, conn, e);
        return m.reply(tradutor.texto11);
      }
      try {
        await m.reply((voiceChat ? tradutor.texto19 : tradutor.texto10).replace('%titulo%', audio.title).replace('%duracion%', audio.timestamp || ''));
        const durationMs = Math.min(900000, Math.max(90000, (audio.seconds || 300) * 1000 + 45000));
        // Subconjunto con tope: quien manda el comando primero y el
        // resto hasta VOIP_GC_MAX_PARTICIPANTS, sin el propio bot.
        let participants;
        try {
          const metadata = await conn.groupMetadata(m.chat);
          const selfIds = new Set([conn.user?.id, conn.user?.lid].filter(Boolean).map((j) => String(j).split(':')[0]));
          const ids = (metadata?.participants || [])
            .map((p) => p.id || p.jid)
            .filter((j) => j && !selfIds.has(String(j).split(':')[0].split('@')[0]));
          participants = [...new Set([m.sender, ...ids])].slice(0, voiceChat ? VOIP_VC_MAX_PARTICIPANTS : VOIP_GC_MAX_PARTICIPANTS);
        } catch {}
        const voiceChatConfirm = voiceChat ? { confirmed: false } : null;
        const call = await startVoipAudioCall(m.chat, { audioSource: audio.file, endWhenQueueEmpty: true, durationMs, voiceChat, ...(participants?.length ? { participants } : {}) }, { group: true, onEnded: audio.cleanup, voiceChatConfirm, expectedMs: (audio.seconds || 300) * 1000 });
        if (!call) { audio.cleanup(); return notAvailable('makeVoipClient/VoipClient'); }
        if (!voiceChat) return m.reply(tradutor.texto14);
        // Éxito solo tras confirmación real (ack limpio + Active en
        // Baileys2027 nuevo; watchdog del bot si el instalado es viejo).
        const confirmed = await waitVoipVoiceChatActive(call);
        if (!confirmed) {
          // Terminar y desconectar ya: nada de cliente vivo con
          // handlers procesando el lobby ajeno ni log a los 90 s
          // (el ended de la desconexión vuelca el log agrupado).
          disconnectPreviousVoipClient('voipvc-sin-confirmar');
          audio.cleanup();
          return m.reply(tradutor.texto22.replace('%segundos%', String(Math.round(VOIP_VC_CONFIRM_TIMEOUT_MS / 1000))));
        }
        voiceChatConfirm.confirmed = true;
        return m.reply(tradutor.texto20);
      } catch (e) {
        audio.cleanup();
        return voipErrorReply(e);
      }
    }

    if (sub === 'autoresponder' || sub === 'autorespondedor' || sub === 'contestador') {
      const action = (args[0] || 'estado').toLowerCase();
      const rest = stripQuotes(args.slice(1).join(' '));
      try {
        if (action === 'on' || action === 'activar') {
          await startAutoresponder(m, conn, baileys, idioma);
          return m.reply(`✅ Autoresponder activo (${autoresponder.mode}, máx ${autoresponder.maxSeconds}s, grabación ${autoresponder.record ? 'sí' : 'no'}). Llámame al número del bot para probarlo.`);
        }
        if (action === 'off' || action === 'desactivar') {
          stopAutoresponder(conn);
          return m.reply('📞 Autoresponder apagado.');
        }
        if (action === 'tts') {
          if (!rest || rest.length > VOIP_TTS_MAX_CHARS) return m.reply('Uso: .probar autoresponder tts <texto>');
          autoresponder.mode = 'tts';
          autoresponder.text = rest;
          autoresponder.idioma = idioma;
          await prepareAutoresponderAudio();
          return m.reply(`✅ Al contestar dirá el aviso de grabación y: «${rest}»`);
        }
        if (action === 'musica' || action === 'música') {
          if (!rest) return m.reply('Uso: .probar autoresponder musica <canción>');
          const audio = await downloadYtAudioForCall(rest);
          if (autoresponder.music) autoresponder.music.cleanup();
          autoresponder.music = audio;
          autoresponder.mode = 'musica';
          return m.reply(`✅ Al contestar reproducirá: ${audio.title} ${audio.timestamp || ''}`.trim());
        }
        if (['permitir', 'quitar', 'bloquear', 'desbloquear'].includes(action)) {
          const numero = parseVoipNumber(args[1]);
          if (!numero) return m.reply(`Uso: .probar autoresponder ${action} <número con código país>`);
          if (action === 'permitir') autoresponder.allow.add(numero);
          if (action === 'quitar') autoresponder.allow.delete(numero);
          if (action === 'bloquear') autoresponder.block.add(numero);
          if (action === 'desbloquear') autoresponder.block.delete(numero);
          return m.reply(autoresponderStatus());
        }
        if (action === 'duracion' || action === 'duración') {
          const seconds = Math.round(Number(args[1]));
          if (!seconds || seconds < 10 || seconds > 300) return m.reply('Uso: .probar autoresponder duracion <10-300>');
          autoresponder.maxSeconds = seconds;
          return m.reply(`✅ Duración máxima: ${seconds}s.`);
        }
        if (action === 'grabar') {
          const value = (args[1] || '').toLowerCase();
          if (!['on', 'off', 'si', 'sí', 'no'].includes(value)) return m.reply('Uso: .probar autoresponder grabar on|off');
          autoresponder.record = ['on', 'si', 'sí'].includes(value);
          return m.reply(`✅ Grabación: ${autoresponder.record ? 'sí' : 'no'}.`);
        }
        if (action === 'demora' || action === 'delay') {
          const seconds = Math.round(Number(args[1]));
          if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10) return m.reply('Uso: .probar autoresponder demora <0-10>');
          autoresponder.delaySeconds = seconds;
          return m.reply(`✅ Demora al contestar: ${seconds}s.`);
        }
        if (action === 'accion' || action === 'acción') {
          const value = (args[1] || '').toLowerCase();
          if (!['accept', 'reject', 'ignore'].includes(value)) return m.reply('Uso: .probar autoresponder accion accept|reject|ignore');
          autoresponder.action = value;
          return m.reply(`✅ Acción autoresponder: ${value}.`);
        }
        if (action === 'historial') {
          if (!autoresponder.history.length) return m.reply('📞 Autoresponder: sin llamadas registradas.');
          return m.reply(['📞 Historial autoresponder:', ...autoresponder.history.map((h) => `• ${h.at.slice(0, 16).replace('T', ' ')} ${h.action} ${h.peer}`)].join('\n'));
        }
        return m.reply(autoresponderStatus());
      } catch (e) {
        reportVoipError(m, conn, e);
        if (e?.message === 'AUTORESPONDER_SIN_SOPORTE') return m.reply('❌ El Baileys instalado aún no trae autoresponder: pull, reinstala Baileys y reinicia.');
        if (e?.message === 'AUTORESPONDER_SIN_MUSICA') return m.reply('❌ Primero: .probar autoresponder musica <canción>');
        return m.reply(`❌ Autoresponder: ${e?.message || e}`);
      }
    }


    if (sub === 'voipmulti') {
      // .probar voipmulti <num1,num2> "<canción>" — varias llamadas
      // simultáneas en la misma sesión (pool, máx 2 por defecto).
      if (typeof baileys.makeVoipSessionManager !== 'function') return m.reply('❌ El Baileys instalado aún no trae pool VoIP: pull, reinstala Baileys y reinicia.');
      const numeros = String(args[0] || '').split(',').map((n) => parseVoipNumber(n)).filter(Boolean).slice(0, 2);
      const cancion = stripQuotes(args.slice(1).join(' '));
      if (!numeros.length || !cancion) return m.reply('Uso: .probar voipmulti <num1,num2> "<canción>"');
      let audio = null;
      try {
        audio = await downloadYtAudioForCall(cancion);
        await m.reply('🎵 Audio descargado, iniciando llamadas…');
        let manager = autoresponder.enabled && autoresponder.client?.callMany ? autoresponder.client : null;
        if (!manager) {
          disconnectPreviousVoipClient('antes-de-crear-pool');
          const callLog = makeVoipCallLog(m, conn);
          manager = await baileys.makeVoipSessionManager(conn, { logger: callLog.logger, receiveAudio: false, maxConcurrentCalls: 2 });
          voipClient = manager;
        }
        const results = await manager.callMany(numeros, { audioSource: audio.file, durationMs: Math.min(900000, Math.max(90000, (audio.seconds || 300) * 1000 + 45000)), endWhenQueueEmpty: true });
        let pending = results.filter((r) => r.call).length;
        if (!pending) { audio.cleanup(); return m.reply('❌ Ninguna llamada arrancó: ' + results.map((r) => `${maskPeerDigits(r.phoneNumber)} ${r.error || ''}`).join(' · ')); }
        for (const r of results) {
          if (!r.call) continue;
          r.call.once('ended', () => {
            pending--;
            if (pending <= 0) {
              audio.cleanup();
              if (!autoresponder.enabled && voipClient === manager) disconnectPreviousVoipClient('voipmulti-ended');
            }
          });
        }
        return m.reply('📞 Llamadas simultáneas:\n' + results.map((r) => `• ${maskPeerDigits(r.phoneNumber)}: ${r.call ? 'timbrando' : `❌ ${r.error}`}`).join('\n'));
      } catch (e) {
        if (audio) audio.cleanup();
        return voipErrorReply(e);
      }
    }

    if (sub === 'voipactivas') {
      const calls = voipClient?.activeCalls || (voipCall ? [voipCall] : []);
      if (!calls.length) return m.reply('📞 Sin llamadas VoIP activas.');
      return m.reply('📞 Llamadas activas:\n' + calls.map((c, i) => `• ${i}: ${c.incoming ? 'entrante' : 'saliente'} estado ${c.state}`).join('\n') + '\nColgar una: .probar voipcolgar <índice>');
    }

    if (sub === 'voipcolgar') {
      const index = Math.round(Number(args[0] || 0));
      if (voipClient?.hangup && voipClient.hangup(index)) return m.reply(`📞 Colgando llamada ${index}.`);
      if (voipCall) { try { voipCall.end(); } catch {} return m.reply('📞 Colgando llamada.'); }
      return m.reply('📞 Sin llamadas VoIP activas.');
    }

    if (sub === 'voip') {
      if (typeof baileys.makeVoipClient !== 'function' && typeof baileys.VoipClient !== 'function') return notAvailable('makeVoipClient/VoipClient');
      const arg = (args[0] || '').toLowerCase();
      // Colgar la llamada activa.
      if (arg === 'colgar' || arg === 'fin' || arg === 'cortar') {
        disconnectPreviousVoipClient('comando-colgar');
        return m.reply('📞 Llamada VoIP terminada.');
      }
      // Revisión de disponibilidad (sin número): WASM + wrtc.
      if (!arg) {
        let wrtc = false;
        try { await import('@roamhq/wrtc'); wrtc = true; } catch {}
        let stack;
        if (voipClient) {
          // Ya hay cliente (llamada en curso): no crear otro encima.
          stack = 'listo (cliente ya activo)';
        } else {
          try {
            const client = await baileys.makeVoipClient(conn, { receiveAudio: false });
            stack = 'listo (WASM cargado)';
            try { client.disconnect(); } catch {}
          } catch (e) {
            stack = `falló: ${e?.message || e}`;
          }
        }
        return m.reply(`📞 *VoIP*\n• Cliente: ${typeof baileys.makeVoipClient === 'function' ? 'makeVoipClient ✅' : 'VoipClient ✅'}\n• wrtc (@roamhq/wrtc): ${wrtc ? 'instalado ✅' : 'NO instalado ❌ (sin él no hay audio/vídeo en la llamada)'}\n• Stack WASM: ${stack}\n\nPara llamar: *.probar voip <número>* (llamada REAL, 30 s, en silencio).`);
      }
      // Llamada REAL al número dado (30 s, en silencio).
      const numero = arg.replace(/\D/g, '');
      if (!numero) return m.reply('❌ Dame un número: *.probar voip 5219996125657*');
      try { await import('@roamhq/wrtc'); } catch { return m.reply('❌ VoIP: falta @roamhq/wrtc. Instálalo en el panel para llamar.'); }
      const callLog = makeVoipCallLog(m, conn);
      disconnectPreviousVoipClient('antes-de-crear-cliente');
      const client = await baileys.makeVoipClient(conn, { logger: callLog.logger, receiveAudio: false });
      voipClient = client;
      let call;
      try {
        call = await client.call(numero, { durationMs: 30000, audioSource: 'silence' });
      } catch (e) {
        callLog.note(`error al iniciar: ${e?.message || e}`);
        callLog.flush('error al iniciar');
        if (voipClient === client) disconnectPreviousVoipClient('error-al-iniciar');
        reportVoipError(m, conn, e);
        return m.reply(isVoip70008(e) ? voip70008Reply(e) : tradutor.texto7);
      }
      voipCall = call;
      call.once('ringing', () => callLog.note('ringing'));
      call.once('connected', () => callLog.note('connected'));
      call.once('ended', (reason) => {
        callLog.note(`ended reason=${reason || '?'}`);
        if (voipCall === call) voipCall = null;
        if (voipClient === client) disconnectPreviousVoipClient('ended');
        callLog.flush('terminada');
      });
      return m.reply(`📞 Llamando a ${numero} (máx. 30 s, en silencio). Para colgar: *.probar voip colgar*`);
    }

    if (sub === 'store') {
      if (typeof baileys.makeInMemoryStore !== 'function') return notAvailable('makeInMemoryStore');
      const { EventEmitter } = await import('node:events');
      const ev = new EventEmitter();
      const store = baileys.makeInMemoryStore();
      store.bind(ev);
      const fake = { key: { remoteJid: m.chat, id: 'prueba-store-1', fromMe: true }, messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: 'Mensaje de prueba del Store' } };
      ev.emit('messages.upsert', { messages: [fake], type: 'notify' });
      let got = await store.loadMessage(m.chat, 'prueba-store-1');
      if (!got && store.messages) {
        const jidGuardado = Object.keys(store.messages)[0];
        if (jidGuardado) got = await store.loadMessage(jidGuardado, 'prueba-store-1');
      }
      // Fase 4: alias PDO en el store de la librería (si lo trae) y en
      // el store propio del bot, que es el que usa .rvo.
      let aliasLib = 'sin alias PDO (librería vieja)';
      if (typeof store.registerPdoAlias === 'function' && typeof store.loadMessageById === 'function') {
        store.registerPdoAlias('prueba-store-1', '3EB0PRUEBAALIAS');
        const byAlias = await store.loadMessageById('3EB0PRUEBAALIAS');
        aliasLib = byAlias?.key?.id === 'prueba-store-1' ? 'alias PDO librería ✅' : 'alias PDO librería ❌';
      }
      let aliasBot = 'sin alias PDO en store del bot';
      if (typeof botStore.registerPdoAlias === 'function' && typeof botStore.loadMessageById === 'function') {
        const stamp = Date.now();
        botStore.upsertMessage(m.chat, { key: { remoteJid: m.chat, id: `prueba-pdo-${stamp}`, fromMe: true }, message: { conversation: 'PDO' }, messageStubParameters: [`3EB0PDO${stamp}`] });
        const byAlias = botStore.loadMessageById(`3EB0PDO${stamp}`);
        aliasBot = byAlias?.key?.id === `prueba-pdo-${stamp}` ? 'alias PDO store del bot ✅' : 'alias PDO store del bot ❌';
      }
      if (got?.key?.id === 'prueba-store-1') return ok(`Store en memoria (guardó y leyó el mensaje de prueba; ${aliasLib}; ${aliasBot})`);
      return m.reply('⚠️ Store creado, pero loadMessage no devolvió el mensaje de prueba.');
    }

    if (sub === 'audiosticker') {
      if (typeof baileys.prepareAudioStickerMessage !== 'function') return notAvailable('prepareAudioStickerMessage');
      const quoted = m.quoted;
      if (!quoted) return m.reply('❌ Responde a un vídeo con *.probar audiosticker*.');
      if (!/video/i.test(quoted.mtype || '')) return m.reply('❌ Cita un vídeo (el audio-sticker necesita vídeo con sonido).');
      let buf = null;
      try { buf = await quoted.download?.(); } catch {}
      if ((!buf || !buf.length) && typeof conn.downloadMediaMessage === 'function') {
        try { buf = await conn.downloadMediaMessage(quoted); } catch {}
      }
      if (!buf || !buf.length) return m.reply('❌ No pude descargar el vídeo citado.');
      if (typeof conn.waUploadToServer !== 'function') return m.reply('❌ Este socket no expone waUploadToServer.');
      // Extrae el audio (máx. 10 s) a Opus con ffmpeg.
      let audioBuf = null;
      const stamp = Date.now();
      const inPath = path.join(os.tmpdir(), `probar-audiosticker-${stamp}.mp4`);
      const outPath = path.join(os.tmpdir(), `probar-audiosticker-${stamp}.ogg`);
      try {
        fs.writeFileSync(inPath, buf);
        await execFileAsync('ffmpeg', ['-y', '-i', inPath, '-t', '10', '-vn', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', outPath]);
        audioBuf = fs.readFileSync(outPath);
      } catch (e) {
        return m.reply(`❌ ffmpeg no pudo extraer el audio: ${e?.message || e}`);
      } finally {
        try { fs.unlinkSync(inPath); } catch {}
        try { fs.unlinkSync(outPath); } catch {}
      }
      if (!audioBuf?.length) return m.reply('❌ El vídeo no tiene audio audible.');
      const result = await baileys.prepareAudioStickerMessage({ video: buf, audio: audioBuf }, { upload: conn.waUploadToServer });
      const sticker = result?.audioStickerMessage?.message?.stickerMessage;
      if (!sticker) return m.reply('❌ prepareAudioStickerMessage no devolvió el payload audioStickerMessage.');
      // Fase 2: payload completo (wrapper, emoji, mediaDomainInfo,
      // messageSecret). Sale por relayMessage: sendMessage no conoce
      // audioStickerMessage y lo degradaría a media normal.
      if (typeof baileys.generateWAMessageFromContent !== 'function' || typeof conn.relayMessage !== 'function') {
        return notAvailable('generateWAMessageFromContent/relayMessage');
      }
      const msg = baileys.generateWAMessageFromContent(m.chat, result, { userJid: conn.user?.id, quoted: m });
      await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
      const completo = sticker.emojis && sticker.contextInfo?.mediaDomainInfo
        && sticker.audioMessage?.contextInfo?.mediaDomainInfo
        && result.messageContextInfo?.messageSecret;
      return m.reply(`✅ Audio sticker enviado con el payload completo (fase 2): emoji ${sticker.emojis || '—'}, mediaDomainInfo ${completo ? '✅' : '❌'}, messageSecret ${result.messageContextInfo?.messageSecret ? '✅' : '❌'}.\nVídeo ${buf.length} bytes → WebP animado + audio Opus ${audioBuf.length} bytes.`);
    }

    if (sub === 'flujos') {
      if (typeof baileys.checkNativeFlowButtons !== 'function') return notAvailable('checkNativeFlowButtons');
      const soloReply = baileys.checkNativeFlowButtons(['quick_reply']);
      const ctas = baileys.checkNativeFlowButtons(['cta_copy', 'cta_url', 'cta_call', 'single_select']);
      const nombres = ['quick_reply', 'cta_copy', 'cta_url', 'cta_call', 'single_select', 'cta_catalog'];
      const porBoton = nombres.map((n) => {
        const okWeb = typeof baileys.isWebSupportedButtonName === 'function' ? baileys.isWebSupportedButtonName(n) : null;
        return `• ${n}: Web/iOS ${okWeb === null ? '?' : okWeb ? 'sí' : 'no'}`;
      }).join('\n');
      return m.reply(`🔘 *Flujos nativos*\n\nquick_reply solo → ok: ${soloReply.ok}, límite: ${soloReply.limit}${soloReply.problems.length ? `\n  problemas: ${soloReply.problems.join(' | ')}` : ''}\n\nCTAs (copy, url, call, lista) → ok: ${ctas.ok}, límite: ${ctas.limit}${ctas.problems.length ? `\n  problemas: ${ctas.problems.join(' | ')}` : ''}${ctas.unsupported.length ? `\n  no soportados: ${ctas.unsupported.join(', ')}` : ''}\n\nPor botón (Web/iOS):\n${porBoton}\n\nNota: el catálogo dice que cta_copy sí es soportado, pero en Web/iOS no llega (bug abierto, no es el catálogo).`);
    }

    if (sub === 'programado') {
      if (typeof baileys.encodeScheduledMessage !== 'function' || typeof baileys.isScheduledTimeValid !== 'function') return notAvailable('encodeScheduledMessage/isScheduledTimeValid');
      const ts = Math.floor(Date.now() / 1000) + 600;
      const valid = baileys.isScheduledTimeValid(ts);
      let encInfo;
      try {
        const enc = baileys.encodeScheduledMessage({ conversation: 'Mensaje programado de prueba' });
        encInfo = `codificado: sí (payload ${enc.encPayload?.length || 0} bytes, revealKeyId ${enc.revealKeyId || '?'})`;
      } catch (e) {
        const msg = e?.message || String(e);
        encInfo = /ConditionalRevealMessage/i.test(msg)
          ? 'codificar: NO (falta proto sync: Message.ConditionalRevealMessage)'
          : `codificar: error: ${msg}`;
      }
      return m.reply(`⏰ *Mensaje programado*\n• Hora +10 min válida: ${valid ? 'sí' : 'no'}\n• ${encInfo}\n\nEnviarlo de verdad necesita el nodo meta + proto sync (aún no).`);
    }

    if (sub === 'moderno') {
      if (typeof baileys.makeQuestionMessage !== 'function') return notAvailable('makeQuestionMessage');
      const content = baileys.makeQuestionMessage({ text: '¿Funciona el mensaje de pregunta?' });
      await conn.sendMessage(m.chat, content, { quoted: m });
      return ok('mensaje moderno (pregunta)');
    }

    if (sub === 'tema') {
      if (typeof baileys.prepareChatThemeMessage !== 'function') return notAvailable('prepareChatThemeMessage');
      // Fase 0: stock 2027 (wallpaper_happy_new_year_2027 /
      // wallpaper_midnight_2027) y enlaces con espacios o esquema en
      // mayúsculas: se une todo el argumento y la librería normaliza.
      const rawName = args.join(' ').trim();
      const name = rawName.toLowerCase();
      if (!name) {
        const presets = baileys.CHAT_THEME_PRESETS ? Object.keys(baileys.CHAT_THEME_PRESETS).slice(0, 12) : [];
        const stock2027 = ['wallpaper_happy_new_year_2027', 'wallpaper_midnight_2027']
          .filter((id) => baileys.getChatThemeExamples?.().themes?.[id]);
        return m.reply(`🎨 *Temas de chat*\nUsa: *.probar tema <nombre>* o *.probar tema reset*\n\nEjemplos: ${presets.join(', ') || 'no disponibles'}${presets.length ? '…' : ''}\nStock 2027: ${stock2027.join(', ') || 'no disponibles (librería vieja)'}\nTambién: *.probar tema <url de imagen>*`);
      }
      if (name === 'reset' || name === 'default' || name === 'quitar') {
        const built = await baileys.prepareChatThemeMessage({ reset: true });
        await conn.sendMessage(m.chat, { protocolMessage: built.protocolMessage });
        return ok('tema restablecido (reset)');
      }
      const presets = baileys.CHAT_THEME_PRESETS || {};
      const colors = baileys.CHAT_THEME_COLOR_PRESETS || {};
      const examples = baileys.getChatThemeExamples?.().themes || {};
      const isUrl = /^https?:\/\//i.test(rawName);
      if (!presets[name] && !colors[name] && !examples[name] && !isUrl && !name.startsWith('#') && !/^[0-9a-f]{6}$/i.test(name)) {
        return m.reply(`❌ Tema desconocido: ${name}. Usa *.probar tema* para ver la lista.`);
      }
      const built = await baileys.prepareChatThemeMessage(
        { theme: isUrl ? rawName : name },
        typeof conn.waUploadToServer === 'function' ? { upload: conn.waUploadToServer } : {},
      );
      await conn.sendMessage(m.chat, { protocolMessage: built.protocolMessage });
      return ok(`tema de chat aplicado: ${name}`);
    }

    if (sub === 'edicion') {
      const has = typeof baileys.decryptMessageEdit === 'function';
      return m.reply(`✏️ *Edición descifrada*\n• decryptMessageEdit: ${has ? 'presente ✅' : 'NO disponible ❌'}\n\nEs automática: edita un mensaje que TÚ enviaste en este chat y el bot lo recibe como actualización con el texto nuevo. No hay que mandar nada.\n\nPara probarlo: manda un mensaje, edítalo, y revisa si el bot lo procesa (p. ej. en los logs).`);
    }

    // ── Elaina 1.5.0 conectado: variantes / newsletter / catálogo ──────────
    // Mensaje citado como WAMessage completo: primero el original del
    // store del bot (trae claves y asociación de variantes); si no está,
    // se reconstruye desde la copia citada del contexto.
    const quotedWAMessage = () => {
      const quoted = m.quoted;
      if (!quoted) return null;
      const qid = quoted.id || m.msg?.contextInfo?.stanzaId;
      try {
        const stored = qid && (botStore.loadMessageById?.(qid) || botStore.loadMessage?.(m.chat, qid));
        if (stored?.message) return stored;
      } catch {}
      const rawQuoted = m.msg?.contextInfo?.quotedMessage
        || m.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      if (!rawQuoted) return null;
      return {
        key: {
          remoteJid: m.msg?.contextInfo?.remoteJid || m.chat,
          id: qid || '',
          participant: m.msg?.contextInfo?.participant,
          fromMe: !!quoted.fromMe,
        },
        message: rawQuoted,
      };
    };
    const storePool = () => {
      try {
        const buckets = botStore.toJSON?.().messages || {};
        const mine = [buckets[m.chat], buckets[m.quoted?.chat]].filter(Array.isArray);
        const chosen = mine.length ? mine : Object.values(buckets).filter(Array.isArray);
        return chosen.flatMap((arr) => arr.slice(-1000));
      } catch {
        return [];
      }
    };

    if (sub === 'variantes' || sub === 'variants') {
      if (typeof baileys.getMediaVariants !== 'function' && typeof baileys.getMediaVariant !== 'function') {
        return notAvailable('getMediaVariants/getMediaVariant');
      }
      const quotedMsg = quotedWAMessage();
      if (!quotedMsg) return m.reply('❌ Responde a una imagen o vídeo con *.probar variantes* (busca sus variantes HD/HEVC/motion en el store).');
      try {
        const report = mediaVariantsReport(baileys, quotedMsg, storePool());
        return m.reply(['🎞️ *Variantes de media (fase 1)*', ...report.lines].join('\n'));
      } catch (e) {
        return m.reply(`❌ Variantes: ${e?.message || e}`);
      }
    }

    if (sub === 'newsletter' || sub === 'canal') {
      const methods = ['newsletterMetadata', 'newsletterUpdateAdminProfileSetting'];
      const presence = methods.map((name) => `• ${name}: ${typeof conn[name] === 'function' ? '✅' : '❌'}`).join('\n');
      if (!args[0]) {
        return m.reply(`📰 *Newsletter (fase 3, solo lectura)*\n${presence}\n\nSin argumento no se llama a la red. Uso: *.probar newsletter <jid@newsletter|invite|enlace de canal>*`);
      }
      const parsed = parseNewsletterArg(args[0]);
      if (!parsed) return m.reply('❌ Argumento inválido. Uso: *.probar newsletter <123@newsletter|código invite|https://whatsapp.com/channel/...>*');
      if (typeof conn.newsletterMetadata !== 'function') return notAvailable('newsletterMetadata');
      try {
        const meta = await conn.newsletterMetadata(parsed.type, parsed.key);
        return m.reply(['📰 *Newsletter (solo lectura)*', ...summarizeNewsletter(meta)].join('\n'));
      } catch (e) {
        return m.reply(`❌ newsletterMetadata: ${e?.message || e}`);
      }
    }

    if (sub === 'catalogo' || sub === 'catalog' || sub === 'catálogo') {
      const methods = ['getCatalog', 'getCollections'];
      const presence = methods.map((name) => `• ${name}: ${typeof conn[name] === 'function' ? '✅' : '❌'}`).join('\n');
      if (!args[0]) {
        return m.reply(`🛍️ *Catálogo (fase 3, solo lectura)*\n${presence}\n\nSin argumento no se llama a la red. Uso: *.probar catalogo <jid del negocio>*`);
      }
      const jid = parseCatalogArg(args[0]);
      if (!jid) return m.reply('❌ Argumento inválido. Uso: *.probar catalogo <número o jid@s.whatsapp.net del negocio>*');
      if (typeof conn.getCatalog !== 'function' && typeof conn.getCollections !== 'function') {
        return notAvailable('getCatalog/getCollections');
      }
      const lines = ['🛍️ *Catálogo (solo lectura)*'];
      let catalog = null;
      let collections = null;
      if (typeof conn.getCatalog === 'function') {
        try { catalog = await conn.getCatalog({ jid, limit: 10 }); }
        catch (e) { lines.push(`• getCatalog falló: ${e?.message || e}`); }
      } else lines.push('• getCatalog: ❌ no disponible');
      if (typeof conn.getCollections === 'function') {
        try { collections = await conn.getCollections(jid, 10); }
        catch (e) { lines.push(`• getCollections falló: ${e?.message || e}`); }
      } else lines.push('• getCollections: ❌ no disponible');
      lines.push(...summarizeCatalog(catalog, collections));
      return m.reply(lines.join('\n'));
    }

    if (sub === 'username' || sub === 'usuario') {
      const methods = ['getLIDForUsername', 'getUsernameForLID', 'onWhatsAppUsername', 'getUsernames'];
      const presence = methods.map((name) => `• ${name}: ${typeof conn[name] === 'function' ? '✅' : '❌'}`).join('\n');
      const storeOk = typeof conn.signalRepository?.usernameMapping?.getLIDForUsername === 'function';
      if (!args[0]) {
        return m.reply(`👤 *Username ↔ LID (solo lectura)*\n${presence}\n• signalRepository.usernameMapping: ${storeOk ? '✅' : '❌'}\n\nSin argumento no se llama a la red. Uso: *.probar username @usuario* o *.probar username <lid@lid>*`);
      }
      const arg = args[0].trim();
      try {
        if (/@(hosted\.)?lid$/i.test(arg)) {
          if (typeof conn.getUsernameForLID !== 'function') return notAvailable('getUsernameForLID');
          const username = await conn.getUsernameForLID(arg);
          return m.reply(username ? `👤 *Username ↔ LID*\n• LID: ${arg}\n• Username: @${username}` : `👤 Sin username conocido para ese LID (ni en el store ni por USync).`);
        }
        const username = arg.replace(/^@/, '');
        if (typeof conn.getLIDForUsername !== 'function') return notAvailable('getLIDForUsername');
        const lid = await conn.getLIDForUsername(username);
        return m.reply(lid ? `👤 *Username ↔ LID*\n• Username: @${username}\n• LID: ${lid}` : `👤 Sin LID conocido para @${username} (ni en el store ni por USync; puede no existir o pedir PIN).`);
      } catch (e) {
        return m.reply(`❌ username: ${e?.message || e}`);
      }
    }

    if (sub === 'viewonce') {
      // Citando un view-once: se revela con readViewOnce de la librería
      // (ruta de prueba; .rvo sigue intacto). Sin citado: diagnóstico.
      if (m.quoted) {
        const quotedMsg = quotedWAMessage();
        if (!quotedMsg || !isViewOnceContent(quotedMsg.message)) {
          return m.reply('❌ El mensaje citado no parece view-once. Cita un view-once con *.probar viewonce*, o mándalo sin citar para el diagnóstico.');
        }
        if (typeof baileys.readViewOnce !== 'function') return notAvailable('readViewOnce (usa .rvo mientras tanto)');
        try {
          const result = await baileys.readViewOnce(conn, quotedMsg, { store: botStore, timeoutMs: 30000 });
          const payload = viewOnceSendPayload(result || {});
          if (!payload) {
            const text = result?.caption || '';
            return m.reply(text ? `👁️ *View-once de texto:*\n${text}` : '❌ readViewOnce no devolvió contenido (puede haber expirado o faltar en el store; prueba .rvo).');
          }
          await conn.sendMessage(m.chat, payload, { quoted: m });
          return ok(`view-once revelado con readViewOnce (${result.mediaType || result.mimetype || 'media'}, ${result.buffer.length} bytes)`);
        } catch (e) {
          return m.reply(`❌ readViewOnce: ${e?.message || e} (prueba .rvo)`);
        }
      }
      const st = elaina150Status(baileys, conn);
      const yn = (v) => (v ? '✅' : '❌');
      const line = (label, obj) => `• ${label}: ${Object.entries(obj).map(([k, v]) => `${k} ${yn(v)}`).join(' · ')}`;
      return m.reply([
        '👁️ *Elaina 1.5.0 en el bot (fases 0-5)*',
        `• viewOnce del socket: placeholderResend ${yn(st.viewOnceOptions.placeholderResend)} · spoofAndroid ${yn(st.viewOnceOptions.spoofAndroid)}`,
        line('Fase 0 tema/AiRich', st.fase0),
        line('Fase 1 media', st.fase1),
        line('Fase 2 audio sticker', st.fase2),
        line('Fase 3 newsletter/catálogo', st.fase3),
        `• Fase 4 placeholderResend ${yn(st.fase4.placeholderResend)} · store alias PDO ${yn(st.fase4.storeAliasPdo)} · readViewOnce ${yn(st.fase4.readViewOnce)}`,
        `• Fase 5 spoofAndroid ${yn(st.fase5.spoofAndroid)} · flip Web→Android ${st.flipWebToAndroid ? 'activo' : 'CANCELADO (login Android vía spoof)'}`,
        '',
        'Si algo sale ❌, falta fusionar Baileys2027 #20 y reinstalar: pull + `rm -rf node_modules/baileys && npm install` + reinicio.',
        'Pruebas conectadas: *.probar variantes* (citando media) · *.probar newsletter [jid|invite]* · *.probar catalogo [jid]* · *.probar viewonce* citando un view-once lo revela.',
        '⚠️ Nunca probar el spoof con la cuenta marcada en reposo hasta el 2026-12-18.',
      ].join('\n'));
    }

    // ── BOTONES (builders.ts) ───────────────────────────────────────────────
    if (sub === 'copy') {
      // cta_copy solo renderiza en privado con header de imagen
      // (probado en vivo 2026-12-18); se manda la forma cruda con
      // global.imagen1 de cabecera y biz mixed v9 vía relayMessage.
      if (typeof baileys.generateWAMessageFromContent !== 'function' || typeof baileys.prepareWAMessageMedia !== 'function') return notAvailable('generateWAMessageFromContent');
      const image = menuImage();
      const media = image ? await baileys.prepareWAMessageMedia({ image }, { upload: conn.waUploadToServer }) : null;
      const msg = baileys.generateWAMessageFromContent(m.chat, {
        interactiveMessage: {
          header: { hasMediaAttachment: !!media?.imageMessage, imageMessage: media?.imageMessage || null },
          body: { text: 'Prueba del botón de copiar (cta_copy). Tócalo para copiar el código.' },
          footer: { text: 'Botón de copiar de prueba' },
          nativeFlowMessage: {
            buttons: [{ name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copiar código', copy_code: 'MISTIC-2027', id: 'MISTIC-2027' }) }],
            messageParamsJson: '',
          },
        },
      }, { userJid: conn.user.jid, quoted: m });
      await conn.relayMessage(m.chat, msg.message, {
        messageId: msg.key.id,
        additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }],
      });
      return ok('botón de copiar (cta_copy)');
    }

    if (sub === 'call' || sub === 'num') {
      if (typeof baileys.Button !== 'function') return notAvailable('Button');
      const num = (conn.user?.id || '').split(':')[0].split('@')[0] || '5219996125657';
      const btn = new baileys.Button(conn);
      btn.setBody('Prueba del botón de llamada (cta_call). Tócalo para marcar el número del bot.');
      btn.setFooter('Botón de llamada de prueba');
      btn.call('Llamar al bot', num);
      await btn.send(m.chat);
      return ok('botón de llamada (cta_call)');
    }

    if (sub === 'url') {
      if (typeof baileys.Button !== 'function') return notAvailable('Button');
      const btn = new baileys.Button(conn);
      btn.setBody('Prueba del botón de enlace (cta_url).');
      btn.setFooter('Botón de enlace de prueba');
      btn.url('Abrir Baileys2027', 'https://github.com/BrunoSobrino/Baileys2027');
      await btn.send(m.chat);
      return ok('botón de enlace (cta_url)');
    }

    if (sub === 'webview') {
      if (typeof baileys.Button !== 'function') return notAvailable('Button');
      const btn = new baileys.Button(conn);
      btn.setBody('Prueba del botón webview (cta_open_webview).');
      btn.setFooter('Botón webview de prueba');
      btn.openWebview('Abrir página del bot', 'https://brunosobrino.github.io/TheMystic-Bot-MD/');
      await btn.send(m.chat);
      return ok('botón webview (cta_open_webview)');
    }

    // ── EXISTENTE (Baileys2027) ─────────────────────────────────────────────
    if (sub === 'botones') {
      // Botones clásicos quick-reply (buttonsMessage): se ven en WhatsApp
      // Web y en Android, a diferencia de los CTA/flujo nativo. Truco de
      // cabecera de ubicación (headerType 6 = LOCATION en el proto): el
      // locationMessage con jpegThumbnail renderiza la imagen arriba y
      // name/address debajo, como una tarjeta. Va envuelto en
      // viewOnceMessage. Nota: conn.sendMessage con { buttons } NO sirve
      // para esto: generateWAMessageContent lo convierte en
      // interactiveMessage quick_reply e ignora la imagen.
      if (typeof baileys.generateWAMessageFromContent !== 'function') return notAvailable('generateWAMessageFromContent');
      const botName = global.wm || 'TheMystic-Bot';
      // Miniatura con sharp (dependencia del bot desde el PR #597), cargado
      // en diferido y con fallo suave: sin sharp o sin imagen, el demo se
      // manda igual sin jpegThumbnail. Fuente: global.imagen1 (Buffer del
      // menú que carga config.js) o, si no está, una imagen pública estable.
      let thumb = null;
      try {
        const sharpMod = await import('sharp');
        const sharp = sharpMod.default || sharpMod;
        let source = Buffer.isBuffer(global.imagen1) ? global.imagen1 : null;
        if (!source) {
          const res = await fetch('https://thumb.wikimedia.org/wikipedia/commons/thumb/c/cb/The_Blue_Marble_%28remastered%29.jpg/960px-The_Blue_Marble_%28remastered%29.jpg');
          if (res.ok) source = Buffer.from(await res.arrayBuffer());
        }
        if (source) thumb = await sharp(source).resize(300, 300, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer();
      } catch {
        thumb = null;
      }
      const msg = baileys.generateWAMessageFromContent(m.chat, {
        viewOnceMessage: {
          message: {
            buttonsMessage: {
              locationMessage: {
                degreesLatitude: 0,
                degreesLongitude: 0,
                name: botName,
                address: 'TheMystic-Bot-MD',
                jpegThumbnail: thumb || undefined
              },
              contentText: 'Prueba de botones clásicos quick-reply.',
              footerText: botName,
              buttons: [
                { buttonId: '.ping', buttonText: { displayText: 'Ping' }, type: 1 },
                { buttonId: '.menu', buttonText: { displayText: 'Menú' }, type: 1 }
              ],
              headerType: 6,
              contextInfo: { mentionedJid: [m.sender] }
            }
          }
        }
      }, { quoted: m, userJid: conn.user.id });
      await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
      return ok('botones clásicos quick-reply (buttonsMessage, cabecera de ubicación)');
    }

    if (sub === 'lista') {
      await conn.sendMessage(m.chat, {
        text: 'Prueba de lista single-select.',
        footer: 'Lista de prueba',
        list: {
          title: 'Prueba de lista',
          buttonText: 'Ver opciones',
          sections: [
            { title: 'Opciones', rows: [
              { title: 'Opción A', description: 'Primera opción', id: 'probar_lista_a' },
              { title: 'Opción B', description: 'Segunda opción', id: 'probar_lista_b' }
            ] }
          ]
        }
      }, { quoted: m });
      return ok('lista single-select');
    }

    if (sub === 'encuesta') {
      await conn.sendMessage(m.chat, {
        poll: { name: '¿Funciona la encuesta?', values: ['Sí', 'No', 'No sé'], selectableOptionsCount: 1 }
      }, { quoted: m });
      return ok('encuesta (poll)');
    }

    if (sub === 'carrusel') {
      if (typeof baileys.Carousel !== 'function') return notAvailable('Carousel');
      const carousel = new baileys.Carousel(conn);
      carousel.setCaption('Prueba de carrusel');
      carousel.setFooter('Carrusel de prueba');
      carousel.card({ text: 'Tarjeta 1', id: 'probar_card_1' });
      carousel.card({ text: 'Tarjeta 2', id: 'probar_card_2' });
      await carousel.send(m.chat);
      return ok('carrusel');
    }

    // ── FAKES (createFakeQuoted, PR #528) ───────────────────────────────────
    // Cada uno manda un mensaje citando un contenido falso del tipo indicado,
    // para ver cómo se ve la cita. No hay fake de pago ni de llamada: el proto
    // no tiene esos tipos como contenido citable.
    if (sub === 'fakedoc') {
      return sendFake({ documentMessage: { title: 'Documento de prueba', fileName: 'prueba.pdf', mimetype: 'application/pdf', fileLength: 12345, pageCount: 1 } }, 'documento');
    }

    if (sub === 'fakecontacto') {
      return sendFake({ contactMessage: { displayName: 'Bot Prueba', vcard: 'BEGIN:VCARD\nVERSION:3.0\nN:Prueba;Bot;;;\nFN:Bot Prueba\nTEL;TYPE=CELL:5219996125657\nEND:VCARD' } }, 'contacto');
    }

    if (sub === 'fakeubicacion') {
      return sendFake({ locationMessage: { degreesLatitude: 20.97, degreesLongitude: -89.62, name: 'Mérida, Yucatán', address: 'Mérida, Yucatán, México', comment: 'Ubicación de prueba' } }, 'ubicación');
    }

    if (sub === 'fakeimagen') {
      return sendFake({ imageMessage: { caption: 'Imagen de prueba', mimetype: 'image/jpeg' } }, 'imagen');
    }

    if (sub === 'fakevideo') {
      return sendFake({ videoMessage: { caption: 'Video de prueba', mimetype: 'video/mp4', seconds: 10 } }, 'vídeo');
    }

    if (sub === 'fakeaudio') {
      return sendFake({ audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 5, ptt: true } }, 'audio (nota de voz)');
    }

    if (sub === 'fakesticker') {
      return sendFake({ stickerMessage: { mimetype: 'image/webp', isAnimated: false } }, 'sticker');
    }

    if (sub === 'fakepedido') {
      return sendFake({ orderMessage: { orderId: 'PRUEBA-001', orderTitle: 'Pedido de prueba', itemCount: 2, sellerJid: botJid, message: 'Pedido de prueba del bot' } }, 'pedido');
    }

    if (sub === 'fakeproducto') {
      return sendFake({ productMessage: { productId: 'PRUEBA-001', title: 'Producto de prueba', description: 'Producto de prueba del bot', currencyCode: 'MXN', priceAmount1000: 100000, businessOwnerJid: botJid } }, 'producto');
    }

    return m.reply(tradutor.texto3);
  } catch (e) {
    return m.reply(`❌ Error en la prueba *${sub}*: ${e?.message || e}`);
  }
};

handler.help = ['probar [subcomando]'];
handler.tags = ['owner'];
handler.command = /^(probar)$/i;
handler.rowner = true;

export default handler;
