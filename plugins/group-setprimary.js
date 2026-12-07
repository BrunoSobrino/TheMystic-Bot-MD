import fs from 'fs';
import ws from 'ws'

const handler = async (m, { conn, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.group_setprimary
  const subBots = [...new Set([...global.conns.filter((conn) => conn.user && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED).map((conn) => conn.user.jid)])];

  if (!subBots.includes(global.conn.user.jid)) {
    subBots.push(global.conn.user.jid);
  }

  const testi = (await m?.mentionedJid || [])[0];
  const who = testi ? testi : (m?.quoted ? await m?.quoted?.sender : false)
  const chat = global.db.data.chats[m.chat];

  if (command === 'setprimary') {
  if (!who) return conn.reply(m.chat, tradutor.texto1, m);

  // Comparar por número (sin dominio ni sufijo LID): la mención o la
  // respuesta trae el JID LID (5219833079450:5@lid) y el user.jid del
  // bot puede ser el de teléfono, así que un includes directo falla.
  const phoneOf = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!subBots.some((b) => phoneOf(b) === phoneOf(who))) return conn.reply(m.chat, tradutor.texto2, m);

    if (chat.setPrimaryBot === who) {
      return conn.reply(m.chat, `${tradutor.texto3}${who.split`@`[0]}${tradutor.texto3_1}`, m, { mentions: [who] });
    }

    try {
      chat.setPrimaryBot = who;
      // Guardar en disco de inmediato: la escritura periódica es cada 30 s
      // y si el servidor reinicia antes, el primario se pierde.
      await global.db.write?.();
      conn.reply(m.chat, `${tradutor.texto4}${who.split`@`[0]}${tradutor.texto4_1}`, m, { mentions: [who] });
    } catch (e) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
      await m.reply(tradutor.texto5);
    }
  } else if (command === 'delprimary') {
    if (!chat.setPrimaryBot) {
      return conn.reply(m.chat, tradutor.texto6, m);
    }

    try {
      const previousBot = chat.setPrimaryBot;
      delete chat.setPrimaryBot
      await global.db.write?.();
      conn.reply(m.chat, `${tradutor.texto7}${previousBot.split`@`[0]}${tradutor.texto7_1}`, m, { mentions: [previousBot] });
    } catch (e) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
      await m.reply(tradutor.texto8);
    }
  }
};

handler.help = ['setprimary', 'delprimary'];
handler.tags = ['group'];
handler.command = ['setprimary', 'delprimary'];
handler.admin = true;

export default handler;
