// TheMystic-Bot-MD@BrunoSobrino - _antitoxic.js

import { canonicalUserJid } from '../src/libraries/lid.js';

const toxicRegex = /\b(puto|puta|rata|estupido|imbecil|rctmre|mrd|verga|vrga|maricon)\b/i;

export async function before(m, {isAdmin, isBotAdmin, isOwner}) {
 
const chat = global.db.data.chats[m.chat];
 
 if (!chat.antiToxic) {
  return !1;
 }

  // M7: clave canónica del remitente. Sin esto los warns se parten
  // entre la entrada LID y la PN del mismo usuario y nunca llegan a
  // 5 al cambiar de forma. canonicalUserJid resuelve a PN si el
  // mapeo se conoce, o reusa la clave que ya existe en la DB para
  // ese usuario; la causa raíz (fusión en handler.js) es A8.
  const userKey = canonicalUserJid(m.conn, m.sender);
  const datas = global
    const idioma = datas.db.data.users[userKey]?.language || global.defaultLenguaje
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
    const tradutor = _translate.plugins._antitoxic

  if (m.isBaileys && m.fromMe) {
    return !0;
  }
  if (!m.isGroup) {
    return !1;
  }
  const user = global.db.data.users[userKey];
  if (!user) return !1;
  const isToxic = toxicRegex.exec(m.text);

  if (isToxic && chat.antiToxic && !isOwner && !isAdmin) {
    user.warn = (user.warn || 0) + 1;
    if (!(user.warn >= 5)) await m.reply(`${tradutor.texto1}` + `${user.warn == 1 ? `@${m.sender.split`@`[0]}` : `@${m.sender.split`@`[0]}`}, ${tradutor.texto1_1}"${isToxic}" ${tradutor.texto1_2} ${user.warn}/5` + '*', false, {mentions: [m.sender]});
  }

  if (user.warn >= 5) {
    user.warn = 0;
    await m.reply(`${tradutor.texto2} @${m.sender.split('@')[0]}, ${tradutor.texto2_1}`, false, {mentions: [m.sender]});
    user.banned = true;
    await m.conn.groupParticipantsUpdate(m.chat, [m.sender], 'remove');
    // await this.updateBlockStatus(m.sender, 'block')
  }
  return !1;
}
