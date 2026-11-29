/**
 * Personalización por sub-bot (Serbot Fase 3).
 *
 * Comandos para que cada sub-bot tenga su propio nombre, texto e
 * imagen del menú, sin afectar al bot principal ni a los demás
 * sub-bots. Solo funcionan cuando el mensaje lo recibe un sub-bot
 * (en el principal no tienen sentido) y solo los puede usar el
 * dueño (handler.owner, igual que .stop).
 *
 *   .setbotname <nombre>   nombre que sale en el menú
 *   .delbotname            quitar el nombre (vuelve el de siempre)
 *   .setmenutext <texto>   texto propio del encabezado del menú
 *   .delmenutext           quitar el texto propio
 *   .setmenuimg            responder a una imagen para ponerla de foto del menú
 *   .delmenuimg            quitar la foto propia
 *   .mybot                 ver la configuración actual del sub-bot
 *
 * El texto del menú admite las variables del menú normal: @username,
 * @botname, @bottype, @uptime, @week, @date, @rtotal y @rtotalreg.
 * La foto y el nombre de la cuenta de WhatsApp NO se pueden cambiar:
 * eso lo controla WhatsApp. Lo que cambia es lo que el bot muestra.
 */
import fs from 'fs';
import { getSubBotConfig, setSubBotConfig, setSubBotMenuImage, deleteSubBotMenuImage } from '../src/libraries/subbotConfig.js';

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje || 'es';
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.mipilot_subbotconfig;

  // La personalización es por sub-bot: en el bot principal no aplica.
  const isSubBot = conn.user?.jid && global.conn?.user?.jid && conn.user.jid !== global.conn.user.jid;
  if (!isSubBot) return conn.reply(m.chat, tradutor.texto2, m);
  const number = String(conn.user.jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!number) return conn.reply(m.chat, tradutor.texto2, m);

  const arg = (text || '').trim();

  if (command === 'setbotname') {
    if (!arg) return conn.reply(m.chat, tradutor.texto1, m);
    const cfg = setSubBotConfig(number, { name: arg });
    return conn.reply(m.chat, tradutor.texto3.replace('@name', cfg.name || arg), m);
  }

  if (command === 'delbotname') {
    setSubBotConfig(number, { name: null });
    return conn.reply(m.chat, tradutor.texto4, m);
  }

  if (command === 'setmenutext') {
    if (!arg) return conn.reply(m.chat, tradutor.texto1, m);
    setSubBotConfig(number, { menuText: arg });
    return conn.reply(m.chat, tradutor.texto5, m);
  }

  if (command === 'delmenutext') {
    setSubBotConfig(number, { menuText: null });
    return conn.reply(m.chat, tradutor.texto6, m);
  }

  if (command === 'setmenuimg') {
    const q = m.quoted ? m.quoted : m;
    const mime = (q.msg || q).mimetype || q.mediaType || '';
    if (!mime || !mime.startsWith('image/')) return conn.reply(m.chat, tradutor.texto9, m);
    try {
      const buf = await q.download?.();
      if (!buf || !buf.length) return conn.reply(m.chat, tradutor.texto9, m);
      const ext = mime.split('/')[1]?.split(';')[0] || 'jpg';
      setSubBotMenuImage(number, buf, ext);
      return conn.reply(m.chat, tradutor.texto7, m);
    } catch (e) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
      return conn.reply(m.chat, `${tradutor.texto12} ${e.message || e}`, m);
    }
  }

  if (command === 'delmenuimg') {
    deleteSubBotMenuImage(number);
    return conn.reply(m.chat, tradutor.texto8, m);
  }

  // .mybot — ver la configuración actual
  const cfg = getSubBotConfig(number);
  if (!cfg.name && !cfg.menuText && !cfg.menuImage) return conn.reply(m.chat, tradutor.texto11, m);
  const msg = tradutor.texto10
    .replace('@name', cfg.name || '—')
    .replace('@menutext', cfg.menuText ? (cfg.menuText.length > 200 ? cfg.menuText.slice(0, 200) + '…' : cfg.menuText) : '—')
    .replace('@menuimg', cfg.menuImage ? '✅' : '❌');
  return conn.reply(m.chat, msg, m);
};

handler.help = ['setbotname <nombre>', 'delbotname', 'setmenutext <texto>', 'delmenutext', 'setmenuimg', 'delmenuimg', 'mybot'];
handler.tags = ['jadibot'];
handler.command = /^(setbotname|delbotname|setmenutext|delmenutext|setmenuimg|delmenuimg|mybot)$/i;
handler.owner = true;
export default handler;
