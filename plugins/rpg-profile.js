import {createHash} from 'crypto';
import PhoneNumber from 'awesome-phonenumber';
import fetch from 'node-fetch';
import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';

const handler = async (m, {conn, usedPrefix, participants, isPrems}) => {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.rpg_perfil
 let texto = await m.mentionedJid
 let who = texto.length > 0 ? texto[0] : (m.quoted ? await m.quoted.sender : m.sender)
 // Canonizar a teléfono antes del lookup: con LID sin resolver el `in`
 // fallaba ("no registrado") y el teléfono salía roto (@lid en vez de PN).
 who = canonicalUserJid(conn, who)
 if (!(who in global.db.data.users)) throw tradutor.texto1;
 try {
 const pp = await conn.profilePictureUrl(who, 'image').catch(_ => 'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png?q=60');
 const {name, limit, lastclaim, registered, regTime, age, premiumTime} = global.db.data.users[who];
 const username = await conn.getName(who);
 const prem = global.prems.includes(phoneOf(who));
 // El SN se calcula sobre los dígitos canónicos, igual que en
 // .verificar/.myns, para que no cambie con la forma del JID (M13).
 const sn = createHash('md5').update(phoneOf(who)).digest('hex');
 const str = `—◉ ${tradutor.texto2[0]} ${username} ${registered ? '(' + name + ') ': ''}
—◉ ${tradutor.texto2[1]} ${PhoneNumber('+' + phoneOf(who)).getNumber('international')}
—◉ ${tradutor.texto2[2]} wa.me/${phoneOf(who)} ${registered ? tradutor.texto2[7] + age + tradutor.texto2[8] : ''}
—◉ ${tradutor.texto2[3]} ${limit} ${tradutor.texto2[9]}
—◉ ${tradutor.texto2[4]} ${registered ? tradutor.texto2[10] : tradutor.texto2[11]}
—◉ ${tradutor.texto2[5]} ${premiumTime > 0 ? '𝚂𝙸' : (isPrems ? tradutor.texto2[10] : tradutor.texto2[11]) || ''}
—◉ ${tradutor.texto2[6]}  
${sn}`;
    conn.sendMessage(m.chat, {image: {url: pp}, caption: str}, {quoted: m});
  } catch (error) {
  console.log(error);
 }
};

handler.help = ['profile'];
handler.tags = ['xp'];
handler.command = /^(perfil|profile?)$/i;

export default handler;

function formatNumber(num) {
  let string = {
    '0': '𝟶',
    '1': '𝟷',
    '2': '𝟸',
    '3': '𝟹',
    '4': '𝟺',
    '5': '𝟻',
    '6': '𝟼',
    '7': '𝟽',
    '8': '𝟾',
    '9': '𝟿',
    ',': ',',
  };

  let numString = num.toLocaleString().replace(/,/g, '#');
  let result = '';
  for (let i = 0; i < numString.length; i++) {
    if (numString[i] === '#') {
      result += ',';
    } else {
      result += string[numString[i]];
    }
  }
  return result;
}
