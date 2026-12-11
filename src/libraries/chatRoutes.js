/*
 * Rutas del visor de chats (/chats). Se registran desde server.js con
 * una sola llamada. Acceso por rol:
 *   - Dueño: cualquier bot.
 *   - Sub-usuario: solo su propio sub-bot (por :bot); otro bot, 403.
 *   GET  /chats                       página tipo WhatsApp Web
 *   GET  /api/chats/:bot              lista de chats de un bot (número)
 *   GET  /api/chats/:bot/messages     mensajes de un chat (?jid=&limit=)
 *   POST /api/chats/:bot/read         marca un chat como leído
 *   POST /api/chats/:bot/send         envía un texto desde ese bot
 *   DELETE /api/chats/:bot            borra el historial guardado de ese bot
 *   DELETE /api/chats                borra todo el historial (solo dueño)
 * En vivo: emite 'chat-message' por socket.io a los sockets del dueño
 * y a los del sub-bot dueño de ese bot (vía emitToBot; si no se pasa,
 * solo a los dueños).
 */
import fs from 'fs';
import vm from 'vm';
import { listChats, getMessages, markRead, deleteBotData, deleteAllData, chatEvents } from './chatViewer.js';

export default function chatRoutes({ app, requireAuth, getSession, emitToOwners, emitToBot, getMainConn, findSubBot, normalizeNumber, logWebAction, __dirname, path }) {
  const connFor = (number) => {
    const mc = getMainConn();
    if (mc?.user && normalizeNumber(mc.user.id) === number) return mc;
    return findSubBot(number);
  };

  // Acceso a los chats de un bot (:bot): el dueño pasa con cualquiera;
  // un sub-usuario solo con su propio número (sesión { role: 'subbot',
  // number }). Sin sesión: 401 en /api/*, redirect a /login en páginas.
  // Con sesión pero de otro bot: 403 en /api/*, redirect en páginas.
  function requireChatAccess(req, res, next) {
    const session = getSession(req);
    if (!session) {
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'No autorizado' });
      return res.redirect('/login');
    }
    if (session.role === 'owner') return next();
    if (session.role === 'subbot' && session.number && session.number === normalizeNumber(req.params.bot)) return next();
    if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'No autorizado' });
    return res.redirect('/login');
  }

  // Solo dueño (para DELETE /api/chats, todo el historial): sin sesión
  // 401, sub-usuario 403 (igual que requireChatAccess con otro bot).
  function requireOwnerApi(req, res, next) {
    const session = getSession(req);
    if (!session) return res.status(401).json({ error: 'No autorizado' });
    if (session.role === 'owner') return next();
    return res.status(403).json({ error: 'No autorizado' });
  }

  app.get('/chats', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'views', 'chats.html'));
  });

  app.get('/api/chats/:bot', requireChatAccess, (req, res) => {
    res.json(listChats(normalizeNumber(req.params.bot)));
  });

  app.get('/api/chats/:bot/messages', requireChatAccess, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 150);
    res.json(getMessages(normalizeNumber(req.params.bot), String(req.query.jid || ''), limit));
  });

  app.post('/api/chats/:bot/read', requireChatAccess, (req, res) => {
    markRead(normalizeNumber(req.params.bot), String(req.body?.jid || ''));
    res.json({ ok: true });
  });

  app.post('/api/chats/:bot/send', requireChatAccess, async (req, res) => {
    const number = normalizeNumber(req.params.bot);
    const jid = String(req.body?.jid || '');
    const text = String(req.body?.text || '').trim();
    const conn = connFor(number);
    if (!conn?.user) return res.status(404).json({ error: 'Ese bot no está conectado' });
    if (!jid || !text) return res.status(400).json({ error: 'Falta el chat o el texto' });
    try {
      await conn.sendMessage(jid, { text });
    } catch (e) {
      return res.status(500).json({ error: 'No se pudo enviar: ' + (e?.message || e) });
    }
    logWebAction('envío de mensaje', `chat ${jid.split('@')[0]} (bot +${number})`);
    return res.json({ ok: true });
  });

  // Borrado del historial guardado (Fase 6, control manual de recursos
  // del servidor). DELETE /api/chats/:bot borra solo ese bot (dueño:
  // cualquiera; sub-bot: solo el suyo, vía requireChatAccess).
  // DELETE /api/chats borra todo (solo dueño). El borrado persiste de
  // inmediato en chat-viewer.json (no espera al intervalo de 30 s).
  app.delete('/api/chats/:bot', requireChatAccess, (req, res) => {
    const n = normalizeNumber(req.params.bot);
    const deleted = deleteBotData(n);
    logWebAction('borrado de historial de chats', `bot +${n}`);
    res.json({ ok: true, deleted });
  });

  app.delete('/api/chats', requireOwnerApi, (req, res) => {
    const deleted = deleteAllData();
    logWebAction('borrado de historial de chats', 'todos los bots');
    res.json({ ok: true, deleted });
  });

  // Logo oficial de WhatsApp (views/whatsapp-logo.png)
  app.get('/whatsapp-logo.png', requireAuth, (req, res) => res.sendFile(path.join(__dirname, 'views', 'whatsapp-logo.png')));

  // Textos del panel principal (views/dashboard.js) para reutilizar sus
  // traducciones (nombres de ajustes, botones...) en el visor de chats.
  let i18n = null;
  app.get('/api/i18n', requireAuth, (req, res) => {
    if (!i18n) {
      try {
        const src = fs.readFileSync(path.join(__dirname, 'views', 'dashboard.js'), 'utf-8');
        i18n = vm.runInNewContext('(' + src.match(/const I18N = (\{[\s\S]*?\n\});/)[1] + ')');
      } catch { i18n = {}; }
    }
    const lang = String(req.query.lang || 'es');
    res.json({ es: i18n.es || {}, [lang]: i18n[lang] || {} });
  });

  // Foto de perfil (jid=me para la del propio bot). Se cachea 1 hora.
  const pics = new Map();
  app.get('/api/chats/:bot/avatar', requireChatAccess, async (req, res) => {
    const n = normalizeNumber(req.params.bot);
    const conn = connFor(n);
    const jid = req.query.jid === 'me' ? conn?.user?.id : String(req.query.jid || '');
    if (!conn || !jid) return res.json({ url: null });
    const key = n + jid;
    const hit = pics.get(key);
    if (hit && Date.now() - hit.t < 3600000) return res.json({ url: hit.url });
    let url = null;
    try { url = await conn.profilePictureUrl(jid, 'preview'); } catch {}
    pics.set(key, { url, t: Date.now() });
    return res.json({ url });
  });

  chatEvents.on('message', (event) => {
    emitToOwners('chat-message', event);
    // Además al sub-bot dueño de ese bot (si el servidor pasa emitToBot).
    if (typeof emitToBot === 'function') emitToBot(event.bot, 'chat-message', event);
  });
}
