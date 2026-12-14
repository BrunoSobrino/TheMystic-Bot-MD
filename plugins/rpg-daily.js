import { dailyLimitBonus } from '../src/libraries/guild.js';
import fetch from 'node-fetch';
import { canonicalUserJid } from '../src/libraries/lid.js';
import { sendCouponOrText } from '../src/libraries/rich-style.js';


const handler = async (m, {isPrems, conn, usedPrefix}) => {
  const datas = global
  // Idioma del registro canónico: con LID frío `users[m.sender]` no
  // existe y leer `.language` rompería el comando antes del lookup
  // canónico de abajo. `?.` cae al idioma por defecto si no hay registro.
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_daily

  const fkontak = m //{'key': {'participants': '0@s.whatsapp.net', 'remoteJid': 'status@broadcast', 'fromMe': false, 'id': 'Halo'}, 'message': {'contactMessage': {'vcard': `BEGIN:VCARD\nVERSION:3.0\nN:Sy;Bot;;;\nFN:y\nitem1.TEL;waid=${m.sender.split('@')[0]}:${m.sender.split('@')[0]}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`}}, 'participant': '0@s.whatsapp.net'};
  const mystic = './src/assets/images/menu/languages/es/menu.png';
  const dos = [md];
  // Clave canónica (LID -> teléfono) y premium derivado: el handler
  // deriva `user.premium` de `premiumTime` al cargar el usuario, así
  // que aquí se lee el registro real (no el del LID) con el valor ya
  // derivado. `premiumTime` es un timestamp en ms (0 = nunca premium).
  const user = global.db.data.users[canonicalUserJid(conn, m.sender)];
  const premium = user.premium;

  const exp = `${pickRandom([500, 600, 700, 800, 900, 999, 1000, 1300, 1500, 1800])}` * 1;
  const exppremium = `${pickRandom([1000, 1500, 1800, 2100, 2500, 2900, 3300, 3600, 4000, 4500])}` * 1;

  const money = `${pickRandom([300, 500, 700, 900, 500, 800, 900, 1100, 1350, 1500])}` * 1;
  const moneypremium = `${pickRandom([800, 1300, 1600, 1900, 2200, 2500, 2700, 3000, 3300, 3500])}` * 1;

  // Fase 5: la recompensa ya no trae ítems sin uso. `.daily` daba
  // `tiketcoin`, `eleksirb` y `umpan`, que nadie consume (solo se
  // acumulan; se pueden vender con `.vender`, pero regalar algo que
  // solo sirve para venderlo no es un regalo). Se sustituyen por más
  // pociones (de 1-5 a 2-6; premium de 2-12 a 4-14): la poción sí
  // tiene valor (cura al instante lo que la regen tardaría ~4 h).
  // Los campos siguen en la DB (no se borran); el stock que los
  // usuarios ya tienen se puede vender con `.vender`.
  const potion = `${pickRandom([2, 3, 4, 5, 6])}` * 1;
  const potionpremium = `${pickRandom([4, 6, 8, 10, 12, 14])}` * 1;

  // let gata = Math.floor(Math.random() * 2000)

  const recompensas = {
    exp: premium ? exppremium : exp,
    money: premium ? moneypremium : money,
    potion: premium ? potionpremium : potion,
  };

  // Fase 4: bono diario de límite según el nivel (el nivel es lo que
  // determina el rango): a mayor rango, más 💎 al reclamar. La tabla
  // vive en src/libraries/guild.js (una sola fuente de verdad para
  // todos los beneficios por nivel); aquí solo se usa.
  const limitBonus = dailyLimitBonus(user.level || 0);

  const time = user.lastclaim + 7200000; // 2 Horas 7200000
  if (new Date - user.lastclaim < 7200000) return await conn.reply(m.chat, `${tradutor.texto1[0]} *${msToTime(time - new Date())}* ${tradutor.texto1[1]}`, fkontak, m);
  // await conn.sendButton(m.chat, `𝙔𝘼 𝙍𝙀𝘾𝙇𝘼𝙈𝘼𝙎𝙏𝙀 𝙏𝙐 𝙍𝙀𝙂𝘼𝙇𝙊 🎁\n𝙑𝙐𝙀𝙇𝙑𝙀 𝙀𝙉 *${msToTime(time - new Date())}* 𝙋𝘼𝙍𝘼 𝙑𝙊𝙇𝙑𝙀𝙍 𝘼 𝙍𝙀𝘾𝙇𝘼𝙈𝘼𝙍`, wm, null, [['𝗠 𝗘 𝗡 𝗨 ☘️', '/menu']], fkontak, m)
  let texto = '';
  for (const reward of Object.keys(recompensas)) {
    if (!(reward in user)) continue;
    user[reward] += recompensas[reward];
    texto += `*+${recompensas[reward]}* ${global.rpgshop.emoticon(reward)}\n┃ `;
  }
  // Fase 3: el bono de límite se acredita aparte (no va en `recompensas`
  // para no mostrar `+0 💎` a niveles 0-9) y se anuncia en el mensaje.
  if (limitBonus > 0) {
    user.limit = (user.limit || 0) + limitBonus;
    texto += `*+${limitBonus} 💎* ${tradutor.texto4}\n┃ `;
  }
  const text = `${tradutor.texto3[0]}
${tradutor.texto3[1]}
┃ *${premium ? tradutor.texto3[2] : tradutor.texto3[3]}*
┃ ${texto}
${tradutor.texto3[4]} ${premium ? '✅' : '❌'}\n${wm}`;
  const img = './src/assets/images/menu/languages/es/menu.png';
  // Fase 4 estilos: Android cupón limited_time_offer (patrón .probar
  // cupon; expira cuando se puede volver a reclamar, en 2 h, y el
  // código a copiar es el propio comando); Web/iOS/unknown la imagen
  // con caption de siempre.
  const prefix = usedPrefix || '.';
  await sendCouponOrText(conn, m, {
    title: 'TheMystic-Bot',
    body: text,
    footer: global.wm || 'TheMystic-Bot-MD',
    offerText: premium ? tradutor.texto3[2] : tradutor.texto3[3],
    copyCode: `${prefix}daily`,
    expirationTime: Math.floor((Date.now() + 7200000) / 1000),
    rows: [
      { title: `⛰️ ${prefix}cofre`, description: 'cofre', id: `${prefix}cofre` },
      { title: `💎 ${prefix}balance`, description: 'balance', id: `${prefix}balance` }
    ],
    fallback: () => conn.sendFile(m.chat, img, 'mystic.jpg', text, fkontak)
  });
  // await conn.sendButton(m.chat, text, texto + `\n\n🎟️ 𝗣 𝗥 𝗘 𝗠 𝗜 𝗨 𝗠 ⇢ ${premium ? '✅' : '❌'}\n${wm}`, img, [['⛰️ 𝘼𝘽𝙍𝙄𝙍 𝘾𝙊𝙁𝙍𝙀 | 𝘾𝙊𝙁𝙁𝙀𝙍 ⛰️', '/cofre'], ['𝙑𝙤𝙡𝙫𝙚𝙧 𝙖𝙡 𝙈𝙚𝙣𝙪́ | 𝘽𝙖𝙘𝙠 𝙩𝙤 𝙈𝙚𝙣𝙪 ☘️', '/menu']], m, dos.getRandom())
  user.lastclaim = new Date * 1;
};
handler.help = ['daily'];
handler.tags = ['xp'];
handler.command = ['daily', 'reclamar', 'reclamo', 'regalo', 'claim'];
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
