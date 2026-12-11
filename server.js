/*
 * Panel web de TheMystic-Bot-MD — dashboard para gestionar el bot.
 *
 * Sirve una página (views/dashboard.html) con:
 *   - Secciones (Resumen, Sub-bots, Ajustes, Actividad, Contraseña)
 *     con menú lateral y botón de tres rayitas en el celular.
 *   - Estado del bot principal y de los sub-bots en vivo por socket.io,
 *     con uptime que se actualiza cada segundo y estado de cada
 *     sub-bot (en línea, conectando, sin conexión, error).
 *   - Conectar un sub-bot nuevo por QR o por código de emparejamiento,
 *     reconectar uno con sesión guardada, desconectar / eliminar.
 *   - Reiniciar el bot principal desde el panel.
 *   - Ajustes del bot (autoread, self, antispam, etc.) con efecto real:
 *     escriben exactamente lo mismo que el comando `.enable`
 *     (plugins/config-funciones.js) — por bot en la base de datos
 *     o globales en `global.opts` — y la base de datos se guarda sola
 *     cada 30 segundos (main.js), así que el cambio queda guardado.
 *   - Registro de actividad reciente.
 *   - Todo lo que se ejecuta desde el panel se anuncia en la consola
 *     con un aviso remarcado ("Se ejecutó ... desde la web").
 *
 * La raíz (/) es la página pública para vincular un sub-bot nuevo
 * (views/link.html, sin contraseña); el panel autenticado vive en
 * /panel. El dueño entra por /login (contraseña fija o código de un
 * solo uso por WhatsApp) y el sub-bot por /login/subbot.
 *
 * Acceso solo con contraseña: se toma de la variable de entorno
 * WEB_PASSWORD, y si no hay, se genera una y se guarda en
 * src/session/web-password.txt. Ya no se muestra en la consola al
 * arrancar (inicio limpio): la primera vez, el bot la manda por
 * WhatsApp al dueño principal al conectar. Se puede cambiar desde el
 * propio panel.
 *
 * Reemplaza al server.js anterior (49 líneas), que solo servía el QR
 * del bot principal como PNG y solo arrancaba con --server.
 */

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { toDataURL } from 'qrcode';
import crypto from 'crypto';
import chalk from 'chalk';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectSubBot, listSubBots, findSubBot, disconnectSubBot, deleteSubBot, hasSubBotSession, subbotEvents, getSubBotRestriction } from './src/libraries/subbot.js';
import { getSubBotConfig, setSubBotConfig, getSubBotMenuImage, setSubBotMenuImage, deleteSubBotMenuImage } from './src/libraries/subbotConfig.js';
import { listErrors, getError, deleteError, clearErrors, errorEvents } from './src/libraries/errorReport.js';
import { verifySubBotPanelPassword, regenerateSubBotPanelPassword, setSubBotPanelPassword } from './src/libraries/subbotPanelAuth.js';
import chatRoutes from './src/libraries/chatRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Ajustes por bot: escriben en global.db.data.settings[jid], igual que
// el comando `.enable`. `dbKey` es la llave real en la base de datos
// (autoread se guarda como autoread2, anticall como antiCall...).
// `optKey` es el ajuste global (global.opts, que pone `.enable` o
// --self) que se usa como valor inicial si el bot no tiene uno propio
// puesto: cada bot tiene sus propios ajustes y el global solo es el
// valor que se muestra al principio.
const BOT_SETTINGS = [
  { key: 'self', dbKey: 'self', optKey: 'self', label: 'Solo yo (self)', desc: 'El bot solo responde a su dueño. Solo afecta a este bot.' },
  { key: 'autoread', dbKey: 'autoread2', label: 'Lectura automática', desc: 'Marca los mensajes como leídos al recibirlos.' },
  { key: 'audios_bot', dbKey: 'audios_bot', label: 'Audios del bot', desc: 'El bot responde a los audios y notas de voz.' },
  { key: 'antispam', dbKey: 'antispam', label: 'Anti-spam', desc: 'Bloquea comandos repetidos muy rápido.' },
  { key: 'anticall', dbKey: 'antiCall', label: 'Anti-llamadas', desc: 'Rechaza las llamadas y avisa al que llama.' },
  { key: 'antiprivado', dbKey: 'antiPrivate', label: 'Anti-privado', desc: 'Bloquea los mensajes en privado.' },
  { key: 'restrict', dbKey: 'restrict', label: 'Restringir', desc: 'Restringe funciones de grupo.' },
  { key: 'modejadibot', dbKey: 'modejadibot', label: 'Permitir sub-bots', desc: 'Si está apagado, el comando .serbot no funciona.' },
  { key: 'modoia', dbKey: 'modoia', label: 'Modo IA', desc: 'Respuestas con inteligencia artificial.' },
  // Antes eran ajustes globales (global.opts) y afectaban a TODOS los
  // bots. Ahora son por bot, igual que los de arriba.
  { key: 'nyimak', dbKey: 'nyimak', optKey: 'nyimak', label: 'Modo nyimak', desc: 'El bot solo observa y no responde nada. Solo afecta a este bot.' },
  { key: 'pconly', dbKey: 'pconly', optKey: 'pconly', label: 'Solo privados', desc: 'El bot solo responde en chats privados. Solo afecta a este bot.' },
  { key: 'gconly', dbKey: 'gconly', optKey: 'gconly', label: 'Solo grupos', desc: 'El bot solo responde en grupos. Solo afecta a este bot.' },
  { key: 'swonly', dbKey: 'swonly', optKey: 'swonly', label: 'Solo estados', desc: 'El bot solo responde a estados. Solo afecta a este bot.' },
];

const CLOSED_MESSAGES = {
  'retries-exhausted': 'Se agotaron los reintentos de conexión (3).',
  'qr-expired': 'Se agotó el tiempo para escanear el QR (3 intentos).',
  'bad-session': 'Sesión inválida, se borró y hay que vincular de nuevo.',
  'logged-out': 'Sesión cerrada desde el teléfono, hay que vincular de nuevo.',
  'logged-out-repeated': 'Sesión cerrada 2 veces seguidas (401): la cuenta puede estar restringida, no vincular hasta que pase el enfriamiento.',
  'restricted': 'Sub-bot en enfriamiento por cierres repetidos (401).',
  'already-connected': 'Ese sub-bot ya está conectado.',
  'code-already-sent': 'Ya se envió un código hace menos de 60 segundos.',
  'replaced': 'La sesión se abrió en otro lado (conexión reemplazada).',
  'stopped': 'Conexión detenida.',
  'closed': 'Conexión cerrada, reintentando...',
  'lost': 'Conexión perdida, reintentando...',
  'timeout': 'Tiempo de espera agotado, reintentando...',
  'unknown': 'Conexión cerrada.',
};

function connect(conn, PORT) {
  const app = global.app = express();
  const server = global.server = createServer(app);
  const io = new Server(server);
  // La conexión principal cambia al reconectar (main.js reasigna
  // global.conn a un socket nuevo); por eso NO se captura en un const:
  // se lee siempre la actual para no quedarse con el socket viejo.
  const getMainConn = () => global.conn || conn;

  // ---- Contraseña del panel ----
  // Sesiones: token -> { role: 'owner' } (panel general) o
  // { role: 'subbot', number } (sub-usuario: solo su propio sub-bot).
  const sessions = new Map();
  const activity = [];
  const connectSessions = new Map(); // sessionId -> { number, handle, pub }
  // Código de un solo uso (OTP) del dueño: un solo código activo,
  // con hash SHA-256 en memoria (nunca se guarda ni se registra el
  // código en claro) y caducidad de 5 minutos.
  const OTP_TTL_MS = 5 * 60 * 1000;
  let ownerOtp = null; // { hash: Buffer, expiresAt: number } | null
  // Límites de los endpoints públicos (mismo patrón que loginAttempts):
  // OTP: 3 peticiones por IP cada 15 min; vinculación pública: 5
  // intentos por IP cada 10 min y 3 vinculaciones públicas a la vez.
  const OTP_REQUEST_MAX = 3;
  const OTP_REQUEST_WINDOW_MS = 15 * 60 * 1000;
  const LINK_MAX_ATTEMPTS = 5;
  const LINK_WINDOW_MS = 10 * 60 * 1000;
  const MAX_PUBLIC_LINK_SESSIONS = 3;
  const PUBLIC_LINK_ERROR = 'No se pudo iniciar la vinculación. Inténtalo de nuevo más tarde.';
  const otpRequestAttempts = new Map(); // key -> { count, resetAt }
  const linkAttempts = new Map(); // key -> { count, resetAt }

  // Rate limiting simple en memoria para el login (por IP + número/rol):
  // 5 intentos fallidos seguidos bloquean 5 minutos. El contador se
  // reinicia al acertar y el bloqueo caduca solo: nunca bloquea al
  // dueño de forma permanente.
  const loginAttempts = new Map(); // key -> { count, blockedUntil }
  function loginBlocked(key) {
    const a = loginAttempts.get(key);
    if (!a) return false;
    if (a.blockedUntil && Date.now() < a.blockedUntil) return true;
    if (a.blockedUntil) loginAttempts.delete(key);
    return false;
  }
  function loginFailed(key) {
    const a = loginAttempts.get(key) || { count: 0, blockedUntil: 0 };
    a.count += 1;
    if (a.count >= 5) a.blockedUntil = Date.now() + 5 * 60 * 1000;
    loginAttempts.set(key, a);
  }
  function loginOk(key) {
    loginAttempts.delete(key);
  }
  function loginKey(req, who) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    return `${ip}:${who}`;
  }

  // Limitador genérico en memoria (mismo patrón que loginAttempts):
  // `max` intentos dentro de la ventana; al vencer la ventana el
  // contador se reinicia solo. No guarda nada sensible.
  function rateLimited(map, key, max, windowMs) {
    const a = map.get(key);
    if (!a) return false;
    if (Date.now() >= a.resetAt) { map.delete(key); return false; }
    return a.count >= max;
  }
  function rateLimitHit(map, key, max, windowMs) {
    const a = map.get(key) || { count: 0, resetAt: Date.now() + windowMs };
    if (Date.now() >= a.resetAt) { a.count = 0; a.resetAt = Date.now() + windowMs; }
    a.count += 1;
    map.set(key, a);
  }

  // Emite un evento solo a los sockets del dueño (panel general).
  // Un sub-usuario no debe recibir actividad, errores ni QRs/códigos
  // de otros sub-bots.
  function emitToOwners(event, data) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.session?.role === 'owner') socket.emit(event, data);
    }
  }

  // Emite un evento solo a los sockets del sub-bot de ese número
  // (su panel y el visor de chats). Lo usa chatRoutes.js para el
  // evento 'chat-message' en vivo de ese bot.
  function emitToBot(number, event, data) {
    const n = normalizeNumber(number);
    for (const socket of io.sockets.sockets.values()) {
      if (socket.session?.role === 'subbot' && socket.session.number && socket.session.number === n) socket.emit(event, data);
    }
  }

  // Versión de los archivos del panel (CSS/JS): cambia cada vez que
  // cambian en el disco, así el navegador no se queda con una versión
  // vieja en caché tras un git pull (eso dejaba la web "bugueada": el
  // HTML nuevo con el CSS/JS viejos). Se inyecta en la página como
  // ?v=... y además se manda no-cache para que siempre revalide.
  let assetVersion = '1';
  try {
    const viewsDir = path.join(__dirname, 'views');
    const mtimes = ['dashboard.html', 'dashboard.css', 'dashboard.js', 'login.html', 'login-subbot.html', 'link.html', 'subbot-admin.html', 'chats.html', 'subbot.html', 'subbot.js'].map((f) => {
      try { return fs.statSync(path.join(viewsDir, f)).mtimeMs; } catch { return 0; }
    });
    assetVersion = String(Math.floor(Math.max(...mtimes) / 1000));
  } catch {}

  function logActivity(text) {
    activity.unshift({ time: Date.now(), text });
    if (activity.length > 100) activity.length = 100;
    emitToOwners('activity', activity.slice(0, 30));
  }

  // Avisos de inicio (sub-bots, cookies de YouTube...): antes se
  // imprimían en la consola al arrancar; ahora se guardan en
  // global.startupNotices y el panel los muestra (arranque limpio).
  function getNotices() {
    if (!Array.isArray(global.startupNotices)) global.startupNotices = [];
    return global.startupNotices.slice(0, 50);
  }

  // Cookies de YouTube (src/libraries/ytmusic.txt): se suben desde el
  // panel y ytmusic.js las lee en cada uso, sin reiniciar.
  const YT_COOKIE_PATH = path.join(__dirname, 'src', 'libraries', 'ytmusic.txt');
  function getCookieStatus() {
    try {
      const stat = fs.statSync(YT_COOKIE_PATH);
      const content = fs.readFileSync(YT_COOKIE_PATH, 'utf-8');
      return { loaded: content.trim().length > 0, size: stat.size, updatedAt: stat.mtimeMs };
    } catch {
      return { loaded: false, size: 0, updatedAt: null };
    }
  }

  // Aviso en consola cuando se ejecuta algo desde el panel: remarcado
  // para que se distinga de los mensajes del bot.
  function logWebAction(action, target) {
    const tag = chalk.black(chalk.bgCyan(' 🌐 WEB '));
    console.log(`${tag} ${chalk.cyan(`Se ejecutó ${action}${target ? ' para ' + target : ''} desde la web`)}`);
    logActivity(`Web: ${action}${target ? ' (' + target + ')' : ''}.`);
  }

  // Un JID LID trae sufijo (ej. 5219833079450:5@lid): se quita el ":5"
  // para que el número coincida con la carpeta de sesión y no se vea
  // el sufijo en el panel ni en la consola. Sin esto, Desconectar
  // creaba una segunda entrada en el mapa (la del arranque es
  // "5219833079450" y la de desconectar "5219833079450:5") y Reconectar
  // buscaba la sesión "52198330794505" (el 5 pegado) y fallaba.
  const normalizeNumber = (value) => String(value || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

  // Estado de cada sub-bot (online, connecting, offline, error): se
  // recuerda aunque se desconecte, para que el panel lo siga mostrando
  // con su estado en vez de que desaparezca de la lista. Al arrancar
  // se listan las sesiones guardadas en ./jadibts/ como "offline"
  // (se pueden reconectar desde el panel): carpetas multi-archivo
  // (existentes) y archivos únicos .json (nuevos).
  const subBotStates = new Map(); // number -> { jid, number, name, status, reason, updatedAt }
  function setSubBotState(number, patch) {
    const prev = subBotStates.get(number) || { jid: number + '@s.whatsapp.net', number, name: '+' + number, status: 'offline', reason: '', updatedAt: Date.now() };
    subBotStates.set(number, { ...prev, ...patch, updatedAt: Date.now() });
  }
  try {
    for (const dir of fs.readdirSync('./jadibts', { withFileTypes: true })) {
      if (dir.isDirectory() && /^[0-9]+$/.test(dir.name) && fs.existsSync(`./jadibts/${dir.name}/creds.json`)) setSubBotState(dir.name, { status: 'offline', reason: 'Sin conectar desde el arranque' });
      else if (dir.isFile() && /^([0-9]+)\.json$/.test(dir.name)) setSubBotState(dir.name.replace(/\.json$/, ''), { status: 'offline', reason: 'Sin conectar desde el arranque' });
    }
  } catch {}

  // La contraseña vive en un archivo en src/session/ (que está en
  // .gitignore), NO en la base de datos: antes se guardaba
  // en settings del bot principal, pero si el bot no estaba conectado
  // (pidiendo QR) no había JID y la contraseña se generaba de nuevo
  // en cada intento de login, así que la de la consola nunca servía.
  function passwordFile() {
    return path.join(global.authFile || './src/session', 'web-password.txt');
  }

  // Marca de que la contraseña ya se mandó por WhatsApp al dueño.
  // main.js la escribe tras mandarla, para no repetirla en cada arranque.
  function passwordSentFile() {
    return path.join(global.authFile || './src/session', 'web-password-sent.txt');
  }

  function getPassword() {
    if (process.env.WEB_PASSWORD) return { password: process.env.WEB_PASSWORD, fromEnv: true };
    try {
      const saved = fs.readFileSync(passwordFile(), 'utf-8').trim();
      if (saved) return { password: saved, fromEnv: false };
    } catch {}
    const password = crypto.randomBytes(6).toString('base64url');
    try {
      fs.mkdirSync(path.dirname(passwordFile()), { recursive: true });
      fs.writeFileSync(passwordFile(), password);
    } catch {}
    return { password, fromEnv: false, generated: true };
  }

  function readSessionCookie(req) {
    const cookie = req.headers?.cookie || '';
    const match = cookie.match(/(?:^|;\s*)mystic_dash=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  // Sesión de la petición (o null): { role: 'owner' } o
  // { role: 'subbot', number }.
  function getSession(req) {
    const token = readSessionCookie(req);
    return (token && sessions.get(token)) || null;
  }

  function isAuthed(req) {
    return getSession(req);
  }

  function requireAuth(req, res, next) {
    if (isAuthed(req)) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'No autorizado' });
    return res.redirect('/login');
  }

  // Solo el dueño (panel general). Un sub-usuario recibe 401.
  function requireOwner(req, res, next) {
    const session = isAuthed(req);
    if (session?.role === 'owner') return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'No autorizado' });
    return res.redirect('/login');
  }

  // Acceso a la config de un sub-bot: el dueño puede con cualquiera;
  // un sub-usuario solo con el suyo (si pide otro, 403).
  function requireSubBotAccess(req, res, next) {
    const session = isAuthed(req);
    if (!session) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'No autorizado' });
      return res.redirect('/login');
    }
    if (session.role === 'owner') return next();
    const number = normalizeNumber(req.params.jid);
    if (session.role === 'subbot' && session.number && session.number === number) return next();
    return res.status(403).json({ error: 'No autorizado' });
  }

  app.use(express.json({ limit: '2mb' })); // las cookies pueden pesar hasta 1 MB
  app.use(express.urlencoded({ extended: true }));

  // ---- Páginas ----
  // Login del dueño: solo contraseña (o código de un solo uso, ver
  // POST /login). El campo `number` ya no se acepta aquí: el login de
  // sub-bot vive en /login/subbot.
  app.get('/login', (req, res) => {
    if (isAuthed(req)) return res.redirect('/panel');
    const error = req.query.error ? '<p class="error">Contraseña incorrecta.</p>' : '';
    const html = fs.readFileSync(path.join(__dirname, 'views', 'login.html'), 'utf-8')
      .replaceAll('__ASSET_V__', assetVersion)
      .replace('<!--ERROR-->', error);
    res.set('Cache-Control', 'no-cache');
    res.send(html);
  });

  // Login del sub-bot: número + clave auto-generada del panel.
  app.get('/login/subbot', (req, res) => {
    if (isAuthed(req)) return res.redirect('/panel');
    const error = req.query.error ? '<p class="error">Número o clave incorrectos.</p>' : '';
    const html = fs.readFileSync(path.join(__dirname, 'views', 'login-subbot.html'), 'utf-8')
      .replaceAll('__ASSET_V__', assetVersion)
      .replace('<!--ERROR-->', error);
    res.set('Cache-Control', 'no-cache');
    res.send(html);
  });

  app.post('/login', (req, res) => {
    const given = String(req.body?.password || '');
    const code = String(req.body?.code || '').trim();
    // Login de dueño: contraseña fija del panel (siempre funciona como
    // respaldo) o código de un solo uso enviado por WhatsApp al dueño
    // (POST /api/otp/request). Si viene `code` se verifica el código;
    // si no, la contraseña. El error es genérico en ambos casos.
    // El limitador ya distingue por rol (clave 'owner'), sin cambios.
    const key = loginKey(req, 'owner');
    if (loginBlocked(key)) return res.redirect('/login?error=1');
    let ok = false;
    if (code) {
      if (ownerOtp && Date.now() < ownerOtp.expiresAt) {
        const hash = crypto.createHash('sha256').update(code).digest();
        ok = hash.length === ownerOtp.hash.length && crypto.timingSafeEqual(hash, ownerOtp.hash);
      }
      if (ok) ownerOtp = null; // un solo uso: se consume al acertar
    } else {
      const { password } = getPassword();
      ok = given.length === password.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(password));
    }
    if (!ok) { loginFailed(key); return res.redirect('/login?error=1'); }
    loginOk(key);
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { role: 'owner' });
    logActivity('Inicio de sesión en el panel.');
    res.setHeader('Set-Cookie', `mystic_dash=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 7}`);
    return res.redirect('/panel');
  });

  app.post('/login/subbot', (req, res) => {
    const given = String(req.body?.password || '');
    const number = normalizeNumber(String(req.body?.number || '').trim());
    // El error es genérico: no revela si el número existe ni si la
    // clave está mal. El limitador distingue por número
    // ('subbot:<número>'), sin cambios.
    const key = loginKey(req, 'subbot:' + (number || 'none'));
    if (loginBlocked(key)) return res.redirect('/login/subbot?error=1');
    const ok = !!number && verifySubBotPanelPassword(number, given);
    if (!ok) { loginFailed(key); return res.redirect('/login/subbot?error=1'); }
    loginOk(key);
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { role: 'subbot', number });
    logActivity(`Inicio de sesión en el panel (sub-bot +${number}).`);
    res.setHeader('Set-Cookie', `mystic_dash=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 7}`);
    return res.redirect('/panel');
  });

  // Código de un solo uso para entrar como dueño: se manda por
  // WhatsApp al dueño principal (mismo JID que el mensaje de
  // bienvenida de main.js: global.owner[0][0]). Sin sesión: la página
  // de login lo pide sin estar autenticada. La respuesta es SIEMPRE la
  // misma genérica (200, mismo cuerpo) haya o no principal conectado
  // y se haya podido enviar o no: un 503 distinto revelaría si el
  // código se envió. Solo un código activo a la vez; 3 peticiones por
  // IP cada 15 min (ese 429 sí es distinto: es el limitador).
  app.post('/api/otp/request', async (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `otp:${ip}`;
    if (rateLimited(otpRequestAttempts, key, OTP_REQUEST_MAX, OTP_REQUEST_WINDOW_MS)) {
      return res.status(429).json({ error: 'Demasiados intentos. Inténtalo más tarde.' });
    }
    rateLimitHit(otpRequestAttempts, key, OTP_REQUEST_MAX, OTP_REQUEST_WINDOW_MS);
    const genericOk = () => res.json({ ok: true, message: 'Si el bot está conectado, el código fue enviado.' });
    const mc = getMainConn();
    const ownerNumber = global.owner?.[0]?.[0];
    if (!mc?.user || !ownerNumber) return genericOk();
    if (!ownerOtp || Date.now() >= ownerOtp.expiresAt) {
      const code = String(crypto.randomInt(100000, 1000000));
      ownerOtp = { hash: crypto.createHash('sha256').update(code).digest(), expiresAt: Date.now() + OTP_TTL_MS };
      try {
        await mc.sendMessage(ownerNumber + '@s.whatsapp.net', {
          text: `🔐 *Código de acceso al panel*

Tu código de un solo uso es: *${code}*
Caduca en 5 minutos y solo se puede usar una vez. Si no lo pediste tú, ignora este mensaje.`,
        });
      } catch {
        ownerOtp = null;
        return genericOk();
      }
    }
    return genericOk();
  });

  app.get('/logout', (req, res) => {
    const token = readSessionCookie(req);
    const session = token ? sessions.get(token) : null;
    if (token) sessions.delete(token);
    res.setHeader('Set-Cookie', 'mystic_dash=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return res.redirect(session?.role === 'subbot' ? '/login/subbot' : '/login');
  });

  // Página pública para vincular un sub-bot nuevo (sin contraseña):
  // solo el formulario, su QR/código y enlaces a los logins. No expone
  // estado, lista de sub-bots, actividad ni errores del panel.
  app.get('/', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    const html = fs.readFileSync(path.join(__dirname, 'views', 'link.html'), 'utf-8').replaceAll('__ASSET_V__', assetVersion);
    res.send(html);
  });

  // Panel autenticado (antes en /): dueño -> dashboard, sub-bot -> su vista.
  app.get('/panel', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    const session = isAuthed(req);
    const file = session?.role === 'subbot' ? 'subbot.html' : 'dashboard.html';
    const html = fs.readFileSync(path.join(__dirname, 'views', file), 'utf-8').replaceAll('__ASSET_V__', assetVersion);
    res.send(html);
  });

  // Vista admin del dueño para UN sub-bot (separada del dashboard).
  // 404 si no hay sesión ni registro de ese sub-bot.
  app.get('/admin/subbots/:jid', requireOwner, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number || (!hasSubBotSession(number) && !subBotStates.has(number) && !findSubBot(number))) {
      return res.status(404).send('Sub-bot no encontrado');
    }
    const html = fs.readFileSync(path.join(__dirname, 'views', 'subbot-admin.html'), 'utf-8')
      .replaceAll('__ASSET_V__', assetVersion)
      .replaceAll('__SUBBOT_JID__', number + '@s.whatsapp.net');
    res.set('Cache-Control', 'no-cache');
    res.send(html);
  });

  // JS de la página del sub-usuario (solo con sesión válida; el
  // contenido no tiene datos sensibles, cualquier rol puede pedirlo).
  app.get('/subbot.js', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'subbot.js'));
  });

  app.get('/dashboard.js', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'dashboard.js'));
  });

  app.get('/dashboard.css', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'dashboard.css'));
  });

  app.get('/login-pc.jpg', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'login-pc.jpg'));
  });

  app.get('/login-mobile.jpg', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'login-mobile.jpg'));
  });

  // ---- API ----
  // Estado de un sub-bot a partir de cómo se cerró su conexión.
  function statusFromClosedKind(kind) {
    if (kind === 'stopped') return { status: 'offline', reason: 'Detenido' };
    if (kind === 'logged-out') return { status: 'error', reason: 'Sesión cerrada desde el teléfono' };
    if (kind === 'logged-out-repeated') return { status: 'error', reason: 'Cerrado 2 veces seguidas (401): posible restricción, no vincular todavía' };
    if (kind === 'restricted') return { status: 'error', reason: 'En enfriamiento por cierres repetidos' };
    if (kind === 'already-connected') return { status: 'online', reason: 'Ya conectado' };
    if (kind === 'code-already-sent') return { status: 'connecting', reason: 'Código ya enviado, esperando...' };
    if (kind === 'bad-session') return { status: 'error', reason: 'Sesión inválida' };
    if (kind === 'replaced') return { status: 'error', reason: 'Conexión reemplazada' };
    if (kind === 'retries-exhausted') return { status: 'error', reason: 'Se agotaron los reintentos' };
    if (kind === 'qr-expired') return { status: 'error', reason: 'Tiempo del QR agotado (3 intentos)' };
    if (kind === 'closed' || kind === 'lost' || kind === 'timeout') return { status: 'connecting', reason: 'Reintentando conectar...' };
    return { status: 'error', reason: CLOSED_MESSAGES[kind] || CLOSED_MESSAGES.unknown };
  }

  function getStatus() {
    const mc = getMainConn();
    const main = mc?.user ? {
      jid: mc.user.id,
      number: normalizeNumber(mc.user.id),
      name: mc.user.name || normalizeNumber(mc.user.id),
      connected: true,
      status: 'online',
      uptime: Math.floor(process.uptime() * 1000),
    } : { jid: null, number: null, name: 'Bot principal', connected: false, status: 'offline', uptime: Math.floor(process.uptime() * 1000) };
    // Los conectados mandan (uptime en vivo); los que están en el mapa
    // pero no conectados conservan su estado (offline / error).
    const live = new Map(listSubBots().map((b) => [b.number, b]));
    const subbots = [];
    for (const [number, s] of subBotStates) {
      const b = live.get(number);
      if (b) subbots.push({ jid: b.jid, number: b.number, name: b.name, status: 'online', reason: '', uptime: b.uptime });
      else subbots.push({ jid: s.jid, number: s.number, name: s.name, status: s.status, reason: s.reason, uptime: null });
    }
    for (const [number, b] of live) {
      if (!subBotStates.has(number)) subbots.push({ jid: b.jid, number: b.number, name: b.name, status: 'online', reason: '', uptime: b.uptime });
    }
    return { main, subbots, activity: activity.slice(0, 30), notices: getNotices(), cookies: getCookieStatus(), errorCount: listErrors().length };
  }

  // Estado recortado para un sub-usuario: solo su sub-bot (o null si
  // no existe). Nunca lleva el bot principal, otros sub-bots,
  // actividad, cookies ni errorCount.
  function scopedStatus(full, session) {
    if (!session || session.role === 'owner') return full;
    const subbot = full.subbots.find((b) => b.number === session.number) || null;
    return { role: 'subbot', subbot, notices: [] };
  }

  function getStatusFor(session) {
    return scopedStatus(getStatus(), session);
  }

  function broadcastStatus() {
    const full = getStatus();
    for (const socket of io.sockets.sockets.values()) {
      if (socket.session?.role === 'link') continue; // socket anónimo: sin estado del panel
      socket.emit('status', scopedStatus(full, socket.session));
    }
  }

  app.get('/api/me', requireAuth, (req, res) => {
    const session = isAuthed(req);
    if (session?.role === 'subbot') return res.json({ role: 'subbot', number: session.number });
    return res.json({ role: 'owner' });
  });

  app.get('/api/status', requireAuth, (req, res) => {
    res.json(getStatusFor(isAuthed(req)));
  });

  app.get('/api/settings', requireOwner, (req, res) => {
    const mc = getMainConn();
    const mainJid = mc?.user?.id;
    const botJid = req.query.bot === 'main' || !req.query.bot ? mainJid : req.query.bot;
    // Si el bot principal está desconectado no hay JID que devolver:
    // se responde 503 claro en vez de reventar con TypeError (antes,
    // botJid === mainJid era undefined === undefined -> true y el
    // acceso a .user.name sin ?. lanzaba el error).
    if (!botJid) return res.status(503).json({ error: 'Bot no conectado' });
    // B7: la igualdad cruda fallaba si el panel mandaba el JID del
    // principal en otra forma (LID con :N): se compara por número.
    // Y el jid devuelto es el canónico (mainJid), no el crudo, para
    // que la lectura de settings de abajo use la misma clave que el
    // POST y que el handler (que lee settings[this.user.id]).
    const isMain = !!mainJid && normalizeNumber(botJid) === normalizeNumber(mainJid);
    const bot = isMain
      ? { jid: mainJid, number: normalizeNumber(mainJid), name: mc?.user?.name || normalizeNumber(mainJid), isMain: true }
      : (() => {
        const sub = findSubBot(botJid);
        return sub ? { jid: sub.user.id, number: normalizeNumber(sub.user.id), name: sub.user.name || normalizeNumber(sub.user.id), isMain: false } : null;
      })();
    if (!bot) return res.status(404).json({ error: 'Bot no encontrado' });
    const stored = global.db?.data?.settings?.[bot.jid] || {};
    const botSettings = {};
    // Valor efectivo: el propio del bot si está puesto, si no el global
    // (global.opts) como valor inicial.
    for (const s of BOT_SETTINGS) {
      const v = stored[s.dbKey];
      botSettings[s.key] = v !== undefined ? !!v : (s.optKey ? !!global.opts?.[s.optKey] : false);
    }
    res.json({ bot, botSettings, botMeta: BOT_SETTINGS });
  });

  app.post('/api/settings', requireOwner, (req, res) => {
    const { bot: botParam, key, value } = req.body || {};
    const on = value === true || value === 'true' || value === 1 || value === '1';
    const botDef = BOT_SETTINGS.find((s) => s.key === key);
    if (botDef) {
      const rawJid = botParam === 'main' || !botParam ? getMainConn()?.user?.id : botParam;
      if (!rawJid) return res.status(400).json({ error: 'Bot no conectado' });
      // M17: canonizar como el GET antes de escribir. Si el panel
      // manda el JID crudo (LID con :N), escribir bajo esa forma
      // dejaba el ajuste en una clave que nadie lee: el handler lee
      // settings[this.user.id] y el GET settings[sub.user.id].
      const mainJid = getMainConn()?.user?.id;
      const botJid = mainJid && normalizeNumber(rawJid) === normalizeNumber(mainJid)
        ? mainJid
        : findSubBot(rawJid)?.user?.id;
      if (!botJid) return res.status(404).json({ error: 'Bot no encontrado' });
      if (!global.db?.data?.settings) return res.status(500).json({ error: 'Base de datos no lista' });
      if (typeof global.db.data.settings[botJid] !== 'object' || !global.db.data.settings[botJid]) global.db.data.settings[botJid] = {};
      global.db.data.settings[botJid][botDef.dbKey] = on;
      global.db.write().catch(() => {});
      logWebAction(`ajuste "${botDef.label}" ${on ? 'activado' : 'desactivado'}`, `bot +${normalizeNumber(botJid)}`);
      logActivity(`Ajuste "${botDef.label}" ${on ? 'activado' : 'desactivado'} (${normalizeNumber(botJid)}).`);
      broadcastStatus();
      return res.json({ ok: true });
    }
    return res.status(400).json({ error: 'Ajuste desconocido' });
  });

  app.post('/api/password', requireOwner, (req, res) => {
    const next = String(req.body?.password || '').trim();
    if (next.length < 4) return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres' });
    if (process.env.WEB_PASSWORD) return res.status(400).json({ error: 'La contraseña viene de la variable WEB_PASSWORD, cámbiala ahí' });
    try {
      fs.mkdirSync(path.dirname(passwordFile()), { recursive: true });
      fs.writeFileSync(passwordFile(), next);
    } catch {
      return res.status(500).json({ error: 'No se pudo guardar la contraseña' });
    }
    logWebAction('cambio de contraseña del panel', null);
    logActivity('Contraseña del panel cambiada.');
    return res.json({ ok: true });
  });

  // Emite un evento de vinculación: a la sala link:<sessionId> si la
  // sesión es pública (solo la recibe el visitante que la inició), o
  // solo a los dueños si la inició el dueño desde el panel.
  function emitLinkEvent(sessionId, event, data) {
    const sess = sessionId ? connectSessions.get(sessionId) : null;
    if (sess?.pub) io.to(`link:${sessionId}`).emit(event, data);
    else emitToOwners(event, data);
  }
  // Al terminar o cancelar una vinculación pública, la sala se vacía:
  // el socket anónimo deja de recibir eventos de esa vinculación.
  function closeLinkRoom(sessionId) {
    const sess = sessionId ? connectSessions.get(sessionId) : null;
    if (sess?.pub) io.in(`link:${sessionId}`).socketsLeave(`link:${sessionId}`);
  }

  // Eventos de una conexión de sub-bot (nueva o reconexión): actualiza
  // el estado recordado, avisa al cliente que espera el QR/código
  // (sessionId) y emite el estado general. Con sessionId null (una
  // reconexión sin UI) solo se actualiza el estado.
  async function handleSubBotEvent(sessionId, event, number) {
    if (event.type === 'qr') {
      if (!sessionId) return;
      const dataUrl = await toDataURL(event.qr, { width: 512, margin: 1 });
      emitLinkEvent(sessionId, 'subbot-qr', { sessionId, dataUrl });
    } else if (event.type === 'code-requested') {
      if (sessionId) emitLinkEvent(sessionId, 'subbot-code-requested', { sessionId });
    } else if (event.type === 'code') {
      if (sessionId) emitLinkEvent(sessionId, 'subbot-code', { sessionId, code: event.code });
    } else if (event.type === 'version-error') {
      setSubBotState(number, { status: 'error', reason: 'No se pudo obtener la versión de WhatsApp Web.' });
      if (sessionId) {
        emitLinkEvent(sessionId, 'subbot-error', { sessionId, message: 'No se pudo obtener la versión de WhatsApp Web.' });
        closeLinkRoom(sessionId);
        connectSessions.delete(sessionId);
      }
      broadcastStatus();
    } else if (event.type === 'invalid-token') {
      setSubBotState(number, { status: 'error', reason: 'Token inválido.' });
      if (sessionId) {
        emitLinkEvent(sessionId, 'subbot-error', { sessionId, message: 'Token inválido.' });
        closeLinkRoom(sessionId);
        connectSessions.delete(sessionId);
      }
      broadcastStatus();
    } else if (event.type === 'connected') {
      setSubBotState(number, { status: 'online', reason: '' });
      if (sessionId) {
        emitLinkEvent(sessionId, 'subbot-connected', { sessionId, number });
        closeLinkRoom(sessionId);
        connectSessions.delete(sessionId);
      }
      logActivity(`Sub-bot ${number} conectado.`);
      broadcastStatus();
    } else if (event.type === 'closed') {
      setSubBotState(number, statusFromClosedKind(event.kind));
      if (sessionId) {
        emitLinkEvent(sessionId, 'subbot-error', { sessionId, message: CLOSED_MESSAGES[event.kind] || CLOSED_MESSAGES.unknown });
        if (['bad-session', 'logged-out', 'logged-out-repeated', 'restricted', 'already-connected', 'replaced', 'retries-exhausted', 'stopped', 'qr-expired'].includes(event.kind)) {
          closeLinkRoom(sessionId);
          connectSessions.delete(sessionId);
        }
      }
      broadcastStatus();
    }
  }

  app.post('/api/connect', requireOwner, async (req, res) => {
    const number = normalizeNumber(req.body?.number);
    const method = req.body?.method === 'code' ? 'code' : 'qr';
    if (number.length < 7 || number.length > 15) return res.status(400).json({ error: 'Número inválido (7 a 15 dígitos)' });
    if (findSubBot(number)) return res.status(400).json({ error: 'Ese número ya está conectado como sub-bot' });
    // P3: en enfriamiento por 401 repetidos: no se vincula hasta la
    // hora que indica el registro (evita el bucle de re-vínculos que
    // provocó la restricción de WhatsApp).
    const restrictedConnect = getSubBotRestriction(number);
    if (restrictedConnect) return res.status(400).json({ error: `Ese sub-bot está en enfriamiento hasta las ${new Date(restrictedConnect.until).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })} por cierres repetidos (401). Espera a esa hora para vincularlo.` });
    // El formulario es solo para sub-bots NUEVOS. Si ya existe una
    // sesión para ese número (aunque esté sin conexión), no se arranca
    // otro QR encima: se reconecta con el botón Reconectar de la lista.
    // Antes se dejaba crear y el panel mostraba el aviso "conectado"
    // con la lista todavía en "Conectando...".
    if (hasSubBotSession(number)) return res.status(400).json({ error: 'Ese sub-bot ya existe. Usa el botón Reconectar en la lista de sub-bots.' });
    for (const s of connectSessions.values()) {
      if (s.number === number) return res.status(400).json({ error: 'Ya hay una conexión en curso para ese número' });
    }
    const sessionId = crypto.randomUUID();
    const session = { number, handle: null, pub: false };
    connectSessions.set(sessionId, session);
    setSubBotState(number, { status: 'connecting', reason: 'Conectando...' });
    logWebAction(`conexión de sub-bot por ${method === 'code' ? 'código' : 'QR'}`, '+' + number);
    logActivity(`Conectando sub-bot ${number} por ${method === 'code' ? 'código' : 'QR'}...`);
    broadcastStatus();
    try {
      session.handle = await connectSubBot({
        number,
        useCode: method === 'code',
        emit: async (event) => handleSubBotEvent(sessionId, event, number),
      });
    } catch (e) {
      connectSessions.delete(sessionId);
      setSubBotState(number, { status: 'error', reason: 'No se pudo iniciar la conexión: ' + (e?.message || e) });
      broadcastStatus();
      return res.status(500).json({ error: 'No se pudo iniciar la conexión: ' + (e?.message || e) });
    }
    return res.json({ sessionId });
  });

  app.delete('/api/connect/:sessionId', requireOwner, (req, res) => {
    const session = connectSessions.get(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });
    try {
      session.handle?.cancel();
    } catch {}
    connectSessions.delete(req.params.sessionId);
    setSubBotState(session.number, { status: 'offline', reason: 'Conexión cancelada' });
    logWebAction('cancelación de conexión de sub-bot', '+' + session.number);
    logActivity(`Conexión de sub-bot ${session.number} cancelada.`);
    broadcastStatus();
    return res.json({ ok: true });
  });

  // Vinculación pública (sin auth): mismo flujo que POST /api/connect
  // (connectSubBot + enfriamiento por 401 + hasSubBotSession + control
  // de conexión en curso), pero con errores GENÉRICOS: el endpoint de
  // dueño enumera sub-bots existentes y el público no debe hacerlo.
  // Límite propio por IP (5 intentos cada 10 min) y tope de 3
  // vinculaciones públicas simultáneas. Responde solo { sessionId }.
  app.post('/api/link', async (req, res) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `link:${ip}`;
    if (rateLimited(linkAttempts, key, LINK_MAX_ATTEMPTS, LINK_WINDOW_MS)) {
      return res.status(429).json({ error: PUBLIC_LINK_ERROR });
    }
    rateLimitHit(linkAttempts, key, LINK_MAX_ATTEMPTS, LINK_WINDOW_MS);
    const number = normalizeNumber(req.body?.number);
    const method = req.body?.method === 'code' ? 'code' : 'qr';
    const genericFail = () => res.status(400).json({ error: PUBLIC_LINK_ERROR });
    if (number.length < 7 || number.length > 15) return genericFail();
    if (findSubBot(number)) return genericFail();
    if (getSubBotRestriction(number)) return genericFail();
    if (hasSubBotSession(number)) return genericFail();
    for (const sess of connectSessions.values()) {
      if (sess.number === number) return genericFail();
    }
    let pubCount = 0;
    for (const sess of connectSessions.values()) if (sess.pub) pubCount++;
    if (pubCount >= MAX_PUBLIC_LINK_SESSIONS) return res.status(429).json({ error: PUBLIC_LINK_ERROR });
    const sessionId = crypto.randomUUID();
    const session = { number, handle: null, pub: true };
    connectSessions.set(sessionId, session);
    setSubBotState(number, { status: 'connecting', reason: 'Conectando...' });
    logWebAction(`vinculación pública de sub-bot por ${method === 'code' ? 'código' : 'QR'}`, '+' + number);
    logActivity(`Vinculación pública de sub-bot ${number} por ${method === 'code' ? 'código' : 'QR'}...`);
    broadcastStatus();
    try {
      session.handle = await connectSubBot({
        number,
        useCode: method === 'code',
        emit: async (event) => handleSubBotEvent(sessionId, event, number),
      });
    } catch (e) {
      connectSessions.delete(sessionId);
      setSubBotState(number, { status: 'error', reason: 'No se pudo iniciar la conexión.' });
      broadcastStatus();
      return res.status(500).json({ error: PUBLIC_LINK_ERROR });
    }
    return res.json({ sessionId });
  });

  // Cancelación pública: el sessionId (UUID) es la única credencial.
  // Solo cancela vinculaciones públicas; las del dueño siguen en
  // DELETE /api/connect/:sessionId (requireOwner).
  app.delete('/api/link/:sessionId', (req, res) => {
    const session = connectSessions.get(req.params.sessionId);
    if (!session || !session.pub) return res.status(404).json({ error: 'Sesión no encontrada' });
    try {
      session.handle?.cancel();
    } catch {}
    connectSessions.delete(req.params.sessionId);
    io.in(`link:${req.params.sessionId}`).socketsLeave(`link:${req.params.sessionId}`);
    setSubBotState(session.number, { status: 'offline', reason: 'Conexión cancelada' });
    logActivity(`Vinculación pública de sub-bot ${session.number} cancelada.`);
    broadcastStatus();
    return res.json({ ok: true });
  });

  // Reconecta un sub-bot con su sesión guardada (sin QR ni código).
  app.post('/api/subbots/:jid/reconnect', requireOwner, async (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    if (findSubBot(number)) return res.status(400).json({ error: 'Ese sub-bot ya está conectado' });
    // P3: en enfriamiento por 401 repetidos: no se reconecta hasta la
    // hora que indica el registro.
    const restrictedReconnect = getSubBotRestriction(number);
    if (restrictedReconnect) return res.status(400).json({ error: `Ese sub-bot está en enfriamiento hasta las ${new Date(restrictedReconnect.until).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })} por cierres repetidos (401). Espera a esa hora para vincularlo.` });
    if (!hasSubBotSession(number)) return res.status(400).json({ error: 'Sin sesión guardada: conéctalo de nuevo por QR o código' });
    setSubBotState(number, { status: 'connecting', reason: 'Reconectando...' });
    logWebAction('reconexión de sub-bot', '+' + number);
    logActivity(`Reconectando sub-bot ${number}...`);
    broadcastStatus();
    try {
      await connectSubBot({ number, useCode: false, emit: async (event) => handleSubBotEvent(null, event, number) });
    } catch (e) {
      setSubBotState(number, { status: 'error', reason: 'No se pudo iniciar la conexión: ' + (e?.message || e) });
      broadcastStatus();
      return res.status(500).json({ error: 'No se pudo iniciar la conexión: ' + (e?.message || e) });
    }
    return res.json({ ok: true });
  });

  // Reinicia el bot principal (igual que el comando .restart: le pide
  // al proceso padre que lo reinicie). La respuesta se manda antes.
  app.post('/api/restart', requireOwner, (req, res) => {
    if (typeof process.send !== 'function') return res.status(400).json({ error: 'Reinicio no disponible: el bot no corre bajo un supervisor' });
    logWebAction('reinicio del bot principal', 'bot principal');
    logActivity('Reinicio del bot desde el panel.');
    res.json({ ok: true });
    setTimeout(() => { try { process.send('reset'); } catch {} }, 300);
  });

  app.post('/api/subbots/:jid/disconnect', requireOwner, async (req, res) => {
    const ok = await disconnectSubBot(req.params.jid);
    if (!ok) return res.status(404).json({ error: 'Sub-bot no encontrado' });
    const number = normalizeNumber(req.params.jid);
    setSubBotState(number, { status: 'offline', reason: 'Desconectado desde el panel' });
    logWebAction('desconexión de sub-bot', '+' + number);
    logActivity(`Sub-bot ${number} desconectado.`);
    broadcastStatus();
    return res.json({ ok: true });
  });

  app.delete('/api/subbots/:jid', requireOwner, async (req, res) => {
    await deleteSubBot(req.params.jid);
    const number = normalizeNumber(req.params.jid);
    subBotStates.delete(number);
    logWebAction('eliminación de sub-bot', '+' + number);
    logActivity(`Sub-bot ${number} eliminado.`);
    broadcastStatus();
    return res.json({ ok: true });
  });

  // ---- Personalización por sub-bot (Serbot Fase 3) ----
  // Nombre, texto e imagen del menú propios de cada sub-bot, sin
  // afectar al principal ni a los demás. La config vive en
  // ./jadibts/<número>/config.json y la imagen en menu-image.<ext>.
  // La imagen se sube como data URL (el navegador la lee con
  // FileReader), máximo 2 MB, solo jpg/png/webp.
  app.get('/api/subbots/:jid/config', requireSubBotAccess, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    const cfg = getSubBotConfig(number);
    return res.json({ config: { name: cfg.name, menuText: cfg.menuText, hasImage: !!cfg.menuImage } });
  });

  app.get('/api/subbots/:jid/config/image', requireSubBotAccess, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    const cfg = getSubBotConfig(number);
    // La imagen solo vale si es el nombre que escribe setSubBotMenuImage
    // (menu-image.jpg/png/webp): un config.json con otro valor (p. ej.
    // una ruta con ..) nunca se sirve (ver subbotConfig.js).
    if (!cfg.menuImage || !/^menu-image\.(jpg|png|webp)$/.test(cfg.menuImage)) return res.status(404).json({ error: 'Sin foto personalizada' });
    const buf = getSubBotMenuImage(number);
    if (!buf) return res.status(404).json({ error: 'Sin foto personalizada' });
    const ext = cfg.menuImage.split('.').pop().toLowerCase();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    res.set('Content-Type', mime);
    res.set('Cache-Control', 'no-cache');
    res.send(buf);
  });

  app.post('/api/subbots/:jid/config', requireSubBotAccess, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    const { name, menuText } = req.body || {};
    if (name !== undefined && typeof name !== 'string') return res.status(400).json({ error: 'Nombre no válido' });
    if (menuText !== undefined && typeof menuText !== 'string') return res.status(400).json({ error: 'Texto no válido' });
    const cfg = setSubBotConfig(number, { name, menuText });
    logWebAction('personalización de sub-bot', '+' + number);
    logActivity(`Personalización de sub-bot ${number} guardada.`);
    return res.json({ ok: true, config: { name: cfg.name, menuText: cfg.menuText, hasImage: !!cfg.menuImage } });
  });

  app.post('/api/subbots/:jid/config/image', requireSubBotAccess, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    const content = req.body?.content;
    const match = typeof content === 'string' ? content.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!match) return res.status(400).json({ error: 'La imagen debe ser JPG, PNG o WebP' });
    const buf = Buffer.from(match[2], 'base64');
    if (!buf.length || buf.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'La imagen es demasiado grande (máximo 2 MB)' });
    const cfg = setSubBotMenuImage(number, buf, match[1]);
    if (!cfg) return res.status(500).json({ error: 'No se pudo guardar la imagen' });
    logWebAction('foto del menú de sub-bot', '+' + number);
    logActivity(`Foto del menú de sub-bot ${number} guardada.`);
    return res.json({ ok: true, config: { name: cfg.name, menuText: cfg.menuText, hasImage: !!cfg.menuImage } });
  });

  app.delete('/api/subbots/:jid/config/image', requireSubBotAccess, (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    const cfg = deleteSubBotMenuImage(number);
    logWebAction('eliminación de foto del menú de sub-bot', '+' + number);
    logActivity(`Foto del menú de sub-bot ${number} quitada.`);
    return res.json({ ok: true, config: { name: cfg.name, menuText: cfg.menuText, hasImage: !!cfg.menuImage } });
  });

  // Regenera la clave del panel de un sub-bot (solo dueño). Se
  // devuelve UNA sola vez para mostrarla/copiarla en el panel, y se le
  // manda al dueño del sub-bot por WhatsApp con el bot principal.
  app.post('/api/subbots/:jid/panel-password', requireOwner, async (req, res) => {
    const number = normalizeNumber(req.params.jid);
    if (!number) return res.status(400).json({ error: 'Sub-bot no válido' });
    if (!hasSubBotSession(number)) return res.status(400).json({ error: 'Sub-bot no encontrado' });
    const password = regenerateSubBotPanelPassword(number);
    if (!password) return res.status(500).json({ error: 'No se pudo generar la clave' });
    try {
      const mc = getMainConn();
      if (mc?.user) {
        const panelLine = global.panelUrl ? `Panel: ${global.panelUrl}\n` : '';
        await mc.sendMessage(number + '@s.whatsapp.net', {
          text: `🔐 *Acceso al panel de tu sub-bot*\n${panelLine}Usuario: ${number}\nClave: ${password}\nGuárdala bien, solo se muestra una vez. Puedes cambiarla desde tu panel.\n\n⚠️ Aviso: el dueño del panel puede leer los chats de este sub-bot.`,
        });
      }
    } catch {}
    logWebAction('regeneración de clave del panel de sub-bot', '+' + number);
    logActivity(`Clave del panel del sub-bot ${number} regenerada.`);
    return res.json({ ok: true, password });
  });

  // El sub-usuario cambia su propia clave del panel. El dueño usa
  // /api/password (esta ruta le da 403).
  app.post('/api/subbot/password', requireAuth, (req, res) => {
    const session = isAuthed(req);
    if (!session || session.role !== 'subbot') return res.status(403).json({ error: 'No autorizado' });
    const current = String(req.body?.current || '');
    const next = String(req.body?.next || '');
    if (!verifySubBotPanelPassword(session.number, current)) return res.status(400).json({ error: 'La clave actual no es correcta' });
    if (next.length < 8) return res.status(400).json({ error: 'La clave nueva debe tener al menos 8 caracteres' });
    if (!setSubBotPanelPassword(session.number, next)) return res.status(500).json({ error: 'No se pudo guardar la clave' });
    logActivity(`Clave del panel del sub-bot ${session.number} cambiada.`);
    return res.json({ ok: true });
  });

  // Cookies de YouTube: se suben como texto (el navegador lee el
  // archivo con FileReader y lo manda en JSON, sin dependencias nuevas)
  // y se guardan en src/libraries/ytmusic.txt. ytmusic.js las lee en
  // cada descarga, así que no hace falta reiniciar. Máximo 1 MB.
  app.post('/api/cookies', requireOwner, (req, res) => {
    const content = req.body?.content;
    if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: 'El archivo de cookies está vacío' });
    if (content.length > 1024 * 1024) return res.status(400).json({ error: 'El archivo es demasiado grande (máximo 1 MB)' });
    try {
      fs.mkdirSync(path.dirname(YT_COOKIE_PATH), { recursive: true });
      fs.writeFileSync(YT_COOKIE_PATH, content);
    } catch (e) {
      return res.status(500).json({ error: 'No se pudo guardar el archivo: ' + (e?.message || e) });
    }
    if (Array.isArray(global.startupNotices)) global.startupNotices.push({ time: Date.now(), text: 'Cookies de YouTube subidas desde el panel.' });
    logWebAction('subida de cookies de YouTube', 'ytmusic.txt');
    logActivity('Cookies de YouTube subidas desde el panel.');
    broadcastStatus();
    return res.json({ ok: true, cookies: getCookieStatus() });
  });

  app.delete('/api/cookies', requireOwner, (req, res) => {
    try {
      fs.unlinkSync(YT_COOKIE_PATH);
    } catch {}
    if (Array.isArray(global.startupNotices)) global.startupNotices.push({ time: Date.now(), text: 'Cookies de YouTube quitadas desde el panel.' });
    logWebAction('eliminación de cookies de YouTube', 'ytmusic.txt');
    logActivity('Cookies de YouTube quitadas desde el panel.');
    broadcastStatus();
    return res.json({ ok: true, cookies: getCookieStatus() });
  });

  // ---- Errores de comandos (Fase 4) ----
  // El handler registra cada error de un comando en
  // src/libraries/errorReport.js (en memoria + src/session/
  // error-reports.json). La lista es el resumen (sin el stack) para
  // que no sea larga; el detalle completo se pide por id.
  app.get('/api/errors', requireOwner, (req, res) => {
    res.json({ errors: listErrors() });
  });

  app.get('/api/errors/:id', requireOwner, (req, res) => {
    const err = getError(req.params.id);
    if (!err) return res.status(404).json({ error: 'Error no encontrado' });
    res.json({ error: err });
  });

  app.delete('/api/errors/:id', requireOwner, (req, res) => {
    if (!deleteError(req.params.id)) return res.status(404).json({ error: 'Error no encontrado' });
    logWebAction('eliminación de un error reportado', null);
    broadcastStatus();
    return res.json({ ok: true });
  });

  app.delete('/api/errors', requireOwner, (req, res) => {
    clearErrors();
    logWebAction('limpieza de errores reportados', null);
    broadcastStatus();
    return res.json({ ok: true });
  });

  // ---- Tiempo real ----
  io.use((socket, next) => {
    const cookie = socket.handshake?.headers?.cookie || '';
    const match = cookie.match(/(?:^|;\s*)mystic_dash=([^;]+)/);
    const token = match ? decodeURIComponent(match[1]) : null;
    const session = token ? sessions.get(token) : null;
    if (session) {
      socket.session = session;
      return next();
    }
    // Segunda clase de socket: anónimo, solo para una vinculación
    // pública. Tiene que presentar un sessionId vigente de /api/link
    // (query o auth); se une solo a la sala link:<sessionId> y solo
    // recibe los eventos de ESA vinculación (ver emitLinkEvent).
    const linkSessionId = socket.handshake?.auth?.linkSessionId || socket.handshake?.query?.linkSessionId;
    const linkSession = typeof linkSessionId === 'string' ? connectSessions.get(linkSessionId) : null;
    if (linkSession?.pub) {
      socket.session = { role: 'link', sessionId: linkSessionId };
      socket.join(`link:${linkSessionId}`);
      return next();
    }
    return next(new Error('No autorizado'));
  });

  io.on('connection', (socket) => {
    if (socket.session?.role === 'link') return; // sin estado del panel
    socket.emit('status', getStatusFor(socket.session));
  });

  subbotEvents.on('status', broadcastStatus);

  // Visor de chats (otro archivo del mismo PR #612): rutas /chats y
  // /api/chats/*, con acceso por rol (dueño: cualquier bot; sub-bot:
  // solo el suyo). Sin este archivo el panel no arranca: el import de
  // arriba es estático a propósito.
  chatRoutes({ app, requireAuth, getSession, emitToOwners, emitToBot, getMainConn, findSubBot, normalizeNumber, logWebAction, __dirname, path });

  // Cada error nuevo se avisa en vivo al panel (para que la lista se
  // actualice sin recargar) y se actualiza el contador del estado.
  errorEvents.on('reported', (err) => {
    emitToOwners('error-reported', err);
    broadcastStatus();
  });

  // El panel se mantiene al día aunque nadie toque nada: cada 10 s se
  // emite el estado (y el uptime de cada bot se recalcula en el cliente
  // cada segundo a partir del último estado recibido).
  setInterval(broadcastStatus, 10000);

  // URL del panel para el mensaje de WhatsApp: si hay una URL pública
  // (variable PANEL_URL, la que se pone en el hosting), se usa esa; si
  // no, se usa la IP del servidor (pública si hay internet, si no la
  // local de la red) para que el enlace sí abra desde el celular en vez
  // de salir localhost, que solo sirve en la propia máquina.
  // IP local (LAN) de la máquina: la primera IPv4 no interna
  function getLocalIP() {
    for (const ifaces of Object.values(os.networkInterfaces())) {
      for (const i of ifaces || []) {
        if (i.family === 'IPv4' && !i.internal) return i.address;
      }
    }
    return '127.0.0.1';
  }

  // IP pública real del servidor (necesita internet). Si falla, devuelve null
  async function getPublicIP() {
    try {
      const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(5000) });
      return (await res.json()).ip || null;
    } catch {
      return null;
    }
  }

  // Construye la URL del panel: PANEL_URL/PUBLIC_URL manda si existe;
  // si no, IP pública; si no, IP local
  async function resolvePanelUrl() {
    const pub = (process.env.PANEL_URL || process.env.PUBLIC_URL || '').trim();
    if (pub) return pub.replace(/\/+$/, '');
    const ip = (await getPublicIP()) || getLocalIP();
    return `http://${ip}:${PORT}`;
  }

  server.listen(PORT, async () => {
    const { password, fromEnv } = getPassword();
    // Arranque limpio: el puerto y la contraseña ya no salen en la
    // consola. La contraseña se manda por WhatsApp al dueño principal
    // (main.js, al conectar el bot) la primera vez que hace falta: si
    // viene de WEB_PASSWORD el dueño ya la sabe; si está en el archivo
    // y nunca se ha mandado (no hay marca en web-password-sent.txt),
    // main.js la manda y escribe la marca.
    global.panelPassword = fromEnv ? null : password;
    global.panelPasswordNotify = !fromEnv && !fs.existsSync(passwordSentFile());
    global.panelUrl = await resolvePanelUrl();
    logActivity('Panel web iniciado en el puerto ' + PORT + '.');
  });

  server.on('error', (err) => {
    console.error('[ ⚠️ ] No se pudo iniciar el panel web:', err.message);
  });
}

export default connect;

