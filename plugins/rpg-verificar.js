import {createHash} from 'crypto';
import fs from 'fs';
import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';
const Reg = /\|?(.*)([.|] *?)([0-9]*)$/i;

const handler = async function(m, {conn, text, usedPrefix, command}) {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_verificar

  const user = global.db.data.users[m.sender];
  const name2 = await conn.getName(m.sender);
  const pp = await conn.profilePictureUrl(m.sender, 'image').catch((_) => global.imagen1);
  if (user.registered === true) throw `${tradutor.texto1[0]}\n*${usedPrefix}unreg* ${tradutor.texto1[1]}`;
  if (!Reg.test(text)) throw `${tradutor.texto2[0]} : ${usedPrefix + command} ${tradutor.texto2[1]} ${usedPrefix + command} Shadow.18*`;
  let [_, name, splitter, age] = text.match(Reg);
  if (!name) throw tradutor.texto3;
  if (!age) throw tradutor.texto5;
  if (name.length >= 30) throw tradutor.texto6;
  age = parseInt(age);
  if (age > 100) throw tradutor.texto6;
  if (age < 5) throw tradutor.texto7;
  // ¿Es la PRIMERA vez que se registra? Se calcula ANTES de tocar
  // `regTime` (que se pisa abajo con la fecha actual). El bono de
  // registro (10 000 money y 10 000 EXP) solo se paga la primera vez:
  // `unreg` no reinicia `everRegistered`, así que un ciclo verificar →
  // unreg → verificar no vuelve a pagarlo. El `regTime > 0` cubre a
  // quienes ya se registraron antes de que existiera este marcador (su
  // regTime quedó guardado del registro anterior y `unreg` tampoco lo
  // reinicia).
  const firstRegistration = !user.everRegistered && !(user.regTime > 0);
  user.name = name.trim();
  user.age = age;
  user.regTime = + new Date;
  user.registered = true;
  // El SN se calcula sobre los dígitos canónicos (teléfono resuelto si se
  // conoce el mapeo), no sobre m.sender tal cual: md5(PN) != md5(LID) y
  // el mismo usuario veía otro SN al cambiar de forma (M13).
  const sn = createHash('md5').update(phoneOf(canonicalUserJid(conn, m.sender))).digest('hex');
  const caption = `${tradutor.texto8[0]}
${tradutor.texto8[1]}」
${tradutor.texto8[2]}
${tradutor.texto8[3]} ${name}
${tradutor.texto8[4]} ${age} ${tradutor.texto8[5]}
${tradutor.texto8[6]} 
┃ ${sn}
${tradutor.texto8[7]}
${tradutor.texto8[8]} 
${tradutor.texto8[9]}
${tradutor.texto8[10]}
${tradutor.texto8[11]}`;
  // let author = global.author
  await conn.sendFile(m.chat, pp, 'mystic.jpg', caption, m);
  // conn.sendButton(m.chat, caption, `¡𝚃𝚄 𝙽𝚄𝙼𝙴𝚁𝙾 𝙳𝙴 𝚂𝙴𝚁𝙸𝙴 𝚃𝙴 𝚂𝙴𝚁𝚅𝙸𝚁𝙰 𝙿𝙾𝚁 𝚂𝙸 𝙳𝙴𝚂𝙴𝙰𝚂 𝙱𝙾𝚁𝚁𝙰𝚁 𝚃𝚄 𝚁𝙴𝙶𝙸𝚂𝚃𝚁𝙾 𝙴𝙽 𝙴𝙻 𝙱𝙾𝚃!\n${author}`, [['¡¡𝙰𝙷𝙾𝚁𝙰 𝚂𝙾𝚈 𝚄𝙽 𝚅𝙴𝚁𝙸𝙵𝙸𝙲𝙰𝙳𝙾/𝙰!!', '/profile']], m)
  // (El bono solo se paga si es el primer registro: ver el cálculo de
  // `firstRegistration` arriba, antes de pisar `regTime`.)
  user.everRegistered = true;
  if (firstRegistration) {
    user.money += 10000;
    user.exp += 10000;
  }
};
handler.help = ['verificar'];
handler.tags = ['xp'];
handler.command = /^(verify|register|verificar|reg|registrar)$/i;
export default handler;
