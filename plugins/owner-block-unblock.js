
import { phoneOf } from '../src/libraries/lid.js';

const handler = async (m, {text, conn, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_block_unblock

  const why = `${tradutor.texto1} ${usedPrefix + command} @${m.sender.split('@')[0]}*`;
  const who = (await m.mentionedJid)[0] || (m.quoted ? await m?.quoted?.sender : text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : false);
  if (!who) conn.reply(m.chat, why, m, {mentions: [m.sender]});
  const res = [];
  switch (command) {
    case 'blok': case 'block':
      if (who) {
        await conn.updateBlockStatus(who, 'block').then(() => {
          res.push(who);
        });
      } else conn.reply(m.chat, why, m, {mentions: [m.sender]});
      break;
    case 'unblok': case 'unblock':
      if (who) {
        await conn.updateBlockStatus(who, 'unblock').then(() => {
          res.push(who);
        });
      } else conn.reply(m.chat, why, m, {mentions: [m.sender]});
      break;
  }
  if (res[0]) {
    // Mostrar como @teléfono si se resuelve a PN; si queda un LID sin
    // resolver, solo los últimos dígitos. Las menciones reales (mentions)
    // siguen usando el JID tal cual, que sí es válido.
    const display = res.map((v) => {
      const resolved = conn.resolveUser?.(v)?.jid || conn.decodeJid?.(v) || v;
      return String(resolved).endsWith('@s.whatsapp.net') ? '@' + phoneOf(resolved) : 'LID ••••' + phoneOf(v).slice(-6);
    });
    conn.reply(m.chat, `${tradutor.texto2[0]} ${command} ${tradutor.texto2[1]} ${display}*`, m, {mentions: res});
  }
};
handler.command = /^(block|unblock)$/i;
handler.rowner = true;
handler.help = ['block', 'unblock'];
handler.tags = ['owner'];
export default handler;
