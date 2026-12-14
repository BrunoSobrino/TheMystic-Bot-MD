

import { phoneOf } from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {conn, isOwner}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_banlist


  const chats = Object.entries(global.db.data.chats).filter((chat) => chat[1].isBanned);
  const users = Object.entries(global.db.data.users).filter((user) => user[1].banned);
  // Mostrar cada JID como @teléfono si se resuelve a PN; si queda un LID
  // sin resolver, solo los últimos dígitos (sin '@', para que parseMention
  // no fabrique una mención a un teléfono fantasma).
  const displayJid = (jid) => {
    const resolved = conn.resolveUser?.(jid)?.jid || conn.decodeJid?.(jid) || jid;
    if (String(resolved).endsWith('@s.whatsapp.net')) return '@' + phoneOf(resolved);
    return 'LID ••••' + phoneOf(jid).slice(-6);
  };
  const caption = `
┌${tradutor.texto1}
├ Total : ${users.length} ${users ? '\n' + users.map(([jid], i) => `
├ ${isOwner ? displayJid(jid) : jid}`.trim()).join('\n') : '├'}
└────

┌${tradutor.texto2}
├ Total : ${chats.length} ${chats ? '\n' + chats.map(([jid], i) => `
├ ${isOwner ? displayJid(jid) : jid}`.trim()).join('\n') : '├'}
└────
`.trim();
  // Fase 5 estilos: Android dos tablas AIRich (usuarios/chats) con el
  // mismo enmascarado de displayJid; Web/iOS el texto de siempre.
  const rowsOf = (list) => list.map(([jid], i) => [String(i + 1), isOwner ? displayJid(jid) : jid]);
  await sendRichOrText(conn, m, {
    rich: () => (users.length || chats.length) ? sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1));
      rich.addText(`Total : ${users.length}`);
      if (users.length) rich.addTable([['#', '👤'], ...rowsOf(users)]);
      rich.addText(cleanRichLabel(tradutor.texto2));
      rich.addText(`Total : ${chats.length}`);
      if (chats.length) rich.addTable([['#', '💬'], ...rowsOf(chats)]);
    }) : false,
    text: caption,
    mentions: conn.parseMention(caption)
  });
};
handler.command = /^(banlist(ned)?|ban(ned)?list|daftarban(ned)?)$/i;
handler.rowner = true;
handler.help = ['banlist', 'daftarban'];
handler.tags = ['owner'];
export default handler;
