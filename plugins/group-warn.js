import {canonicalUserJid, numOf, sameUserJid} from '../src/libraries/lid.js';

const handler = async (m, {conn, args, text, command, usedPrefix}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_warn

  const testi = await m?.mentionedJid || [];
  // M4 (LID): la guarda anti-autowarn usaba .includes() con igualdad
  // exacta; con mención LID el bot no se reconocía y un admin podía
  // advertirlo. Comparar por usuario en todas las formas del bot.
  const botIds = [conn.user.jid, conn.user.lid, conn.user.id].filter(Boolean);
  if (testi.some((j) => botIds.some((b) => sameUserJid(b, j)))) return;
  const pp = './src/assets/images/menu/main/warn.png';
  let who;
  if (m.isGroup) {
    who = testi.length > 0 ?
      testi[0] :
      conn.parseMention(text).length > 0 ?
      conn.parseMention(text)[0] :
      m.quoted ?
      await m?.quoted?.sender :
      text;
  } else who = m.chat;
  const warntext = `${tradutor.texto1}\n*${
    usedPrefix + command
  } @${global.suittag}*`;
  if (!who) {
    throw m.reply(warntext, m.chat, {mentions: conn.parseMention(warntext)});
  }
  // A5 (LID): canonizar who UNA sola vez al inicio. Sin esto, el mismo
  // usuario acumulaba warns bajo claves distintas según el camino
  // (mención resuelta a teléfono, parseMention, citado LID) y el kick
  // a los 3 nunca disparaba. canonicalUserJid resuelve LID->teléfono
  // con la caché de Baileys, reutiliza la clave que ya existe en la DB
  // para ese usuario, y si no devuelve el JID decodificado (sin ':N').
  // Un texto pelado (número sin dominio) se completa a '@s.whatsapp.net'.
  if (!String(who).includes('@')) who = String(who).replace(/[^0-9]/g, '') + '@s.whatsapp.net';
  who = canonicalUserJid(conn, who);
  let user = global.db.data.users[who];
  // A5: sin entrada en la DB, `user.warn += 1` reventaba con TypeError.
  if (!user) user = global.db.data.users[who] = {warn: 0};
  // Los ajustes del bot viven bajo conn.user.id (así los crean handler.js y
  // #enable restrict); conn.user.jid es ese id decodificado y difiere
  // cuando trae sufijo de dispositivo (:N@). Combinar ambas claves
  // (gana la de conn.user.id, que es donde escribe #enable restrict)
  // para que el restrict no se lea siempre apagado.
  const bot = { ...(global.db.data.settings[conn.user.jid] || {}), ...(global.db.data.settings[conn.user.id] || {}) };
  const dReason = 'Sin motivo';
  const msgtext = text || dReason;
  const sdms = msgtext.replace(/@\d+-?\d* /g, '');
  user.warn = (user.warn || 0) + 1;
  await m.reply(
      `${
      user.warn == 1 ? `*@${numOf(who)}*` : `*@${numOf(who)}*`
      } ${tradutor.texto2[0]} ${sdms}\n${tradutor.texto2[1]} ${
        user.warn
      }/3*`,
      null,
      {mentions: [who]},
  );
  if (user.warn >= 3) {
    if (!bot.restrict) {
      return m.reply(
          `${tradutor.texto3[0]} (#𝚎𝚗𝚊𝚋𝚕𝚎 𝚛𝚎𝚜𝚝𝚛𝚒𝚌𝚝) ${tradutor.texto3[1]}`,
      );
    }
    user.warn = 0;
    await m.reply(
        `${tradutor.texto4[0]}\n*@${
          numOf(who)
        }* ${tradutor.texto4[1]}`,
        null,
        {mentions: [who]},
    );
    await conn.groupParticipantsUpdate(m.chat, [who], 'remove');
  }
  return !1;
};

handler.tags = ['group'];
handler.help = ['warn'];
handler.command = /^(advertir|advertencia|warn|warning)$/i;
handler.group = true;
handler.admin = true;
handler.botAdmin = true;
export default handler;
