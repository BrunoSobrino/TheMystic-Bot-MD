import fs from 'fs';
import { sendButtonCard } from '../src/libraries/buttons-policy.js';
import { canonicalUserJid } from '../src/libraries/lid.js';


const timeout = 60000;
const poin = 500;
// Fase 6 estilos: el acertijo es de respuesta abierta (no Sí/No como
// Akinator), así que los botones son Pista/Rendirse. IDs comando
// reales (`<prefix>acertijo pista|rendirse`): en grupo CTA citado, en
// privado quick clásico y en iOS texto con el ID escrito, todo vía
// sendButtonCard. Responder sigue igual: citar la tarjeta (el cuerpo
// empieza con ⷮ, lo que busca game-acertijo_resp.js) y escribir la
// respuesta.
const handler = async (m, {conn, usedPrefix, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_acertijo


  conn.tekateki = conn.tekateki ? conn.tekateki : {};
  const id = m.chat;
  const sub = String(text || '').trim().toLowerCase();
  if (sub === 'pista' || sub === 'rendirse') {
    if (!(id in conn.tekateki)) return m.reply(_translate.plugins.game_acertijo_resp.texto1);
    const json = conn.tekateki[id][1];
    if (sub === 'pista') {
      // Pista: primera letra de cada palabra y el resto enmascarado.
      const clue = String(json.response).split(' ')
        .map((word) => word ? word[0] + word.slice(1).replace(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '_') : word)
        .join(' ');
      return conn.reply(m.chat, `💡 *Pista:* ${clue}`, conn.tekateki[id][0]);
    }
    // Rendirse: solo quien inició el acertijo (en grupo, que un
    // tercero no cierre el juego de otro tocando el botón).
    const starter = conn.tekateki[id][4];
    if (starter && canonicalUserJid(conn, starter) !== canonicalUserJid(conn, m.sender)) return m.reply('🏳️ Solo quien inició el acertijo puede rendirse.');
    clearTimeout(conn.tekateki[id][3]);
    delete conn.tekateki[id];
    return m.reply(`🏳️ *Respuesta:* ${json.response}`);
  }
  if (id in conn.tekateki) {
    conn.reply(m.chat, tradutor.texto1, conn.tekateki[id][0]);
    throw false;
  }
  const tekateki = tradutor.texto4;
  /*Para agregar más preguntas vaya a la carpeta de language en el archivo json de su
  idioma preferido, busque "acertijo" justo después del texto4 puede agregar sus preguntas*/

  const json = tekateki[Math.floor(Math.random() * tekateki.length)];
  const caption = `
ⷮ *${json.question}*
${tradutor.texto2[0]} ${(timeout / 1000).toFixed(2)} segundos
${tradutor.texto2[1]} +${poin} Exp
`.trim();
  let sent;
  try {
    sent = await sendButtonCard(conn, m, {
      body: caption,
      footer: 'The Mystic - Bot',
      buttons: [
        ['💡 Pista', `${usedPrefix}acertijo pista`],
        ['🏳️ Rendirse', `${usedPrefix}acertijo rendirse`]
      ]
    });
  } catch {
    sent = await conn.reply(m.chat, caption, m);
  }
  // game-acertijo_resp.js compara m.quoted.id con tekateki[id][0].id:
  // el mensaje de sendButtonCard trae key.id; se espeja en .id.
  if (sent && !sent.id && sent.key?.id) sent.id = sent.key.id;
  conn.tekateki[id] = [
    sent, json,
    poin,
    setTimeout(async () => {
      if (conn.tekateki[id]) await conn.reply(m.chat, `${tradutor.texto3} ${json.response}`, conn.tekateki[id][0]);
      delete conn.tekateki[id];
    }, timeout),
    m.sender];
};
handler.help = ['acertijo'];
handler.tags = ['game'];
handler.command = /^(acertijo|acert|adivinanza|tekateki)$/i;
export default handler;
