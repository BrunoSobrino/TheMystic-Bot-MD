
import { canonicalUserJid } from '../src/libraries/lid.js';
import fs from 'fs';

const ro = 3000;
const handler = async (m, {conn, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_rob


  const time = global.db.data.users[m.sender].lastrob + 7200000;
  if (new Date - global.db.data.users[m.sender].lastrob < 7200000) throw `${tradutor.texto1[0]} ${msToTime(time - new Date())} ${tradutor.texto1[1]}`;
  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0] || (m.quoted ? await m?.quoted?.sender : false);
  // En privado no hay a quién robar: antes `who = m.chat` era el propio
  // JID y el usuario se robaba a sí mismo (neto 0) consumiendo el
  // cooldown de 2 h. Se rechaza antes de tocar nada.
  else throw tradutor.texto2;
  if (!who) throw tradutor.texto2;
  // Canonizar a la víctima antes de tocar la DB: si llega como LID sin
  // resolver pero su registro está bajo el teléfono, el `in` fallaría y
  // el robo iría al registro equivocado (o a uno fantasma).
  who = canonicalUserJid(conn, who);
  if (!(who in global.db.data.users)) throw tradutor.texto3;
  const users = global.db.data.users[who];
  const rob = Math.floor(Math.random() * ro);
  if (users.exp < rob) return m.reply(`😔 @${who.split`@`[0]} ${tradutor.texto4[0]} *${ro} ${tradutor.texto4[1]}":`, null, {mentions: [who]});
  global.db.data.users[m.sender].exp += rob;
  global.db.data.users[who].exp -= rob;
  m.reply(`${tradutor.texto5[0]} ${rob} ${tradutor.texto5[1]} @${who.split`@`[0]}*`, null, {mentions: [who]});
  global.db.data.users[m.sender].lastrob = new Date * 1;
};
handler.help = ['rob'];
handler.tags = ['xp'];
handler.command = ['robar', 'rob'];
export default handler;
function msToTime(duration) {
  const milliseconds = parseInt((duration % 1000) / 100);
  let seconds = Math.floor((duration / 1000) % 60);
  let minutes = Math.floor((duration / (1000 * 60)) % 60);
  let hours = Math.floor((duration / (1000 * 60 * 60)) % 24);
  hours = (hours < 10) ? '0' + hours : hours;
  minutes = (minutes < 10) ? '0' + minutes : minutes;
  seconds = (seconds < 10) ? '0' + seconds : seconds;
  return hours + ' Hora(s) ' + minutes + ' Minuto(s)';
}
