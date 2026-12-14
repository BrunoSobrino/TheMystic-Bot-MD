
import { canonicalUserJid } from '../src/libraries/lid.js';
import { cleanRichLabel, sendCouponOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {isPrems, conn, usedPrefix}) => {
  const datas = global
  // Clave canónica (LID -> teléfono): con LID frío `users[m.sender]`
  // no existe y leer `.language` rompería el comando antes del resto.
  // `?.` cae al idioma por defecto si no hay registro.
  const who = canonicalUserJid(conn, m.sender);
  const idioma = datas.db.data.users[who]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_cofre

  const time = global.db.data.users[who].lastcofre + 86400000; // 36000000 10 Horas //86400000 24 Horas
  if (new Date - global.db.data.users[who].lastcofre < 86400000) throw `${tradutor.texto1[0]} *${msToTime(time - new Date())}* ${tradutor.texto1[1]}`;

  const img = 'https://img.freepik.com/vector-gratis/cofre-monedas-oro-piedras-preciosas-cristales-trofeo_107791-7769.jpg?w=2000';
  const dia = Math.floor(Math.random() * 30);
  // Fase 5: el cofre ya no da `joincount` (0-9): nadie lo consume
  // (solo se acumula; se puede vender con `.vender`, pero un cofre
  // diario de nivel 5 merece algo con valor directo). En su lugar da
  // 2-5 pociones: curan al instante lo que la regen tardaría horas.
  // El campo `joincount` sigue en la DB (no se borra) y `.adventure`
  // lo sigue dando; el stock existente se puede vender con `.vender`.
  const pot = Math.floor(Math.random() * 4) + 2;
  const mystic = Math.floor(Math.random() * 4000);
  const expp = Math.floor(Math.random() * 5000);

  global.db.data.users[who].limit += dia;
  global.db.data.users[who].money += mystic;
  global.db.data.users[who].potion += pot;
  global.db.data.users[who].exp += expp;

  const texto = `
${tradutor.texto2[0]}
${tradutor.texto2[1]}
${tradutor.texto2[2]}
║➢ *${dia} ${tradutor.texto2[3]}
║➢ *${pot} ${tradutor.texto2[4]}
║➢ *${mystic} ${tradutor.texto2[5]}
║➢ *${expp} ${tradutor.texto2[6]}
${tradutor.texto2[7]}`;

  const fkontak = {
    'key': {
      'participants': '0@s.whatsapp.net',
      'remoteJid': 'status@broadcast',
      'fromMe': false,
      'id': 'Halo',
    },
    'message': {
      'contactMessage': {
        'vcard': `BEGIN:VCARD\nVERSION:3.0\nN:Sy;Bot;;;\nFN:y\nitem1.TEL;waid=${m.sender.split('@')[0]}:${m.sender.split('@')[0]}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`,
      },
    },
    'participant': '0@s.whatsapp.net',
  };

  // Fase 4 estilos: Android cupón limited_time_offer (patrón .probar
  // cupon; expira cuando se puede volver a abrir, en 24 h, y el código
  // a copiar es el propio comando); Web/iOS/unknown la imagen con
  // caption de siempre.
  const prefix = usedPrefix || '.';
  await sendCouponOrText(conn, m, {
    title: 'TheMystic-Bot',
    body: texto,
    footer: global.wm || 'TheMystic-Bot-MD',
    offerText: cleanRichLabel(tradutor.texto2[1]),
    copyCode: `${prefix}cofre`,
    expirationTime: Math.floor((Date.now() + 86400000) / 1000),
    rows: [
      { title: `🎁 ${prefix}daily`, description: 'daily', id: `${prefix}daily` },
      { title: `🎒 ${prefix}inventario`, description: 'inventario', id: `${prefix}inventario` }
    ],
    fallback: () => conn.sendFile(m.chat, img, 'mystic.jpg', texto, fkontak)
  });
  // await conn.sendButton(m.chat, texto, wm, img, [['🔰 𝙼𝙴𝙽𝚄', '/menu'] ], fkontak, m)
  global.db.data.users[who].lastcofre = new Date * 1;
};
handler.help = ['cofre', 'coffer', 'abrircofre'];
handler.tags = ['xp'];
handler.command = ['coffer', 'cofre', 'abrircofre', 'cofreabrir'];
handler.level = 5;
export default handler;

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function msToTime(duration) {
  const milliseconds = parseInt((duration % 1000) / 100);
  let seconds = Math.floor((duration / 1000) % 60);
  let minutes = Math.floor((duration / (1000 * 60)) % 60);
  let hours = Math.floor((duration / (1000 * 60 * 60)) % 24);

  hours = (hours < 10) ? '0' + hours : hours;
  minutes = (minutes < 10) ? '0' + minutes : minutes;
  seconds = (seconds < 10) ? '0' + seconds : seconds;

  return hours + ' Horas ' + minutes + ' Minutos';
}
