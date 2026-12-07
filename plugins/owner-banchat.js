import { areJidsSameUser } from 'baileys';

const handler = async (m, { conn }) => {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.owner_banchat;

  const testi = await m.mentionedJid;
  if (testi && testi.length > 0) {
    const mentionedBot = testi[0];

    // conn.user.id trae sufijo de dispositivo (:N) y el mencionado puede
    // venir como LID: comparar por usuario, no por string.
    const isThisBot = [conn.user.id, conn.user.jid, conn.user.lid]
      .filter(Boolean)
      .some((botJid) => areJidsSameUser(conn.decodeJid?.(mentionedBot) || mentionedBot, botJid));
    if (!isThisBot) return;

    if (global.db.data.chats[m.chat].isBanned) {
      m.reply(tradutor.texto2);
      return;
    }

    global.db.data.chats[m.chat].isBanned = true;
    m.reply(`${tradutor.texto3[0]}${conn.user.name || 'actual'}${tradutor.texto3[1]}`);
    return;
  }

  if (global.db.data.chats[m.chat].isBanned) {
    m.reply(tradutor.texto2);
    return;
  }

  global.db.data.chats[m.chat].isBanned = true;
  m.reply(tradutor.texto1);
};

handler.help = ['banchat', 'banchat @bot'];
handler.tags = ['owner'];
handler.command = /^banchat$/i;
handler.rowner = true;
export default handler;

