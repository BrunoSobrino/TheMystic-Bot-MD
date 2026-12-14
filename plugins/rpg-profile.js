import {createHash} from 'crypto';
import PhoneNumber from 'awesome-phonenumber';
import fetch from 'node-fetch';
import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';
import { xpRange } from '../src/libraries/levelling.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText, supportsRich } from '../src/libraries/rich-style.js';

const handler = async (m, {conn, usedPrefix, participants, isPrems}) => {
 const datas = global
 // Idioma del registro canónico: con LID frío `users[m.sender]` no
 // existe y leer `.language` rompería el comando antes del lookup
 // canónico de abajo. `?.` cae al idioma por defecto si no hay registro.
 const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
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
 const {name, limit, lastclaim, registered, regTime, age, premiumTime, level, exp, role, money, bank, health, potion} = global.db.data.users[who];
 const username = await conn.getName(who);
 const prem = global.prems.includes(phoneOf(who));
 // Progreso de EXP en este nivel (Fase 1): `xpRange` da el mínimo y el
 // máximo del nivel; `exp - min` es el progreso y `max - exp` lo que
 // falta para el siguiente nivel.
 const { min, xp: xpNeeded, max } = xpRange(level || 0, global.multiplier);
 // El SN se calcula sobre los dígitos canónicos, igual que en
 // .verificar/.myns, para que no cambie con la forma del JID (M13).
 const sn = createHash('md5').update(phoneOf(who)).digest('hex');
 const str = `—◉ ${tradutor.texto2[0]} ${username} ${registered ? '(' + name + ') ': ''}
—◉ ${tradutor.texto2[1]} ${PhoneNumber('+' + phoneOf(who)).getNumber('international')}
—◉ ${tradutor.texto2[2]} wa.me/${phoneOf(who)} ${registered ? tradutor.texto2[7] + age + tradutor.texto2[8] : ''}
—◉ ${tradutor.texto2[3]} ${limit} ${tradutor.texto2[9]}
—◉ ${tradutor.texto2[12]} ${level}
—◉ ${tradutor.texto2[13]} ${exp - min}/${xpNeeded} (${tradutor.texto2[19]} ${max - exp})
—◉ ${tradutor.texto2[14]} ${role}
—◉ ${tradutor.texto2[15]} ${money}
—◉ ${tradutor.texto2[16]} ${bank}
—◉ ${tradutor.texto2[17]} ${health}
—◉ ${tradutor.texto2[18]} ${potion}
—◉ ${tradutor.texto2[4]} ${registered ? tradutor.texto2[10] : tradutor.texto2[11]}
—◉ ${tradutor.texto2[5]} ${premiumTime > Date.now() ? '𝚂𝙸' : (isPrems ? tradutor.texto2[10] : tradutor.texto2[11]) || ''}
—◉ ${tradutor.texto2[6]}  
${sn}`;
    // Fase 4 estilos: Android tarjeta AIRich (infos en tabla + foto de
    // perfil por Buffer, única forma de imagen confirmada; si la
    // descarga falla, imagen del menú); Web/iOS/unknown la imagen con
    // caption de siempre.
    await sendRichOrText(conn, m, {
      rich: async () => {
        let foto = null;
        if (supportsRich(m)) {
          try {
            const res = await fetch(pp);
            if (res.ok) foto = Buffer.from(await res.arrayBuffer());
          } catch {}
          if (!foto?.length && Buffer.isBuffer(global.imagen1) && global.imagen1.length) foto = global.imagen1;
        }
        return sendAIRichCard(conn, m, (rich) => {
          rich.setTitle(String(username));
          rich.addTable([
            [cleanRichLabel(tradutor.texto2[0]), `${username}${registered ? ' (' + name + ')' : ''}`],
            [cleanRichLabel(tradutor.texto2[1]), PhoneNumber('+' + phoneOf(who)).getNumber('international')],
            [cleanRichLabel(tradutor.texto2[2]), `wa.me/${phoneOf(who)}${registered ? tradutor.texto2[7] + age + tradutor.texto2[8] : ''}`],
            [cleanRichLabel(tradutor.texto2[3]), `${limit} ${tradutor.texto2[9]}`],
            [cleanRichLabel(tradutor.texto2[12]), String(level)],
            [cleanRichLabel(tradutor.texto2[13]), `${exp - min}/${xpNeeded} (${tradutor.texto2[19]} ${max - exp})`],
            [cleanRichLabel(tradutor.texto2[14]), String(role)],
            [cleanRichLabel(tradutor.texto2[15]), String(money)],
            [cleanRichLabel(tradutor.texto2[16]), String(bank)],
            [cleanRichLabel(tradutor.texto2[17]), String(health)],
            [cleanRichLabel(tradutor.texto2[18]), String(potion)],
            [cleanRichLabel(tradutor.texto2[4]), registered ? tradutor.texto2[10] : tradutor.texto2[11]],
            [cleanRichLabel(tradutor.texto2[5]), premiumTime > Date.now() ? '𝚂𝙸' : (isPrems ? tradutor.texto2[10] : tradutor.texto2[11])],
            [cleanRichLabel(tradutor.texto2[6]), sn]
          ]);
          if (foto) rich.addImage(foto);
        });
      },
      fallback: () => conn.sendMessage(m.chat, {image: {url: pp}, caption: str}, {quoted: m})
    });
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
