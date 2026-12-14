import ws from 'ws';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

async function handler(m, { conn: _envio, usedPrefix }) {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.mipilot_serbot_info

  const users = [...new Set([...global.conns.filter((conn) => conn.user && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED).map((conn) => conn)])];
  function convertirMsADiasHorasMinutosSegundos(ms) {
  var segundos = Math.floor(ms / 1000);
  var minutos = Math.floor(segundos / 60);
  var horas = Math.floor(minutos / 60);
  var días = Math.floor(horas / 24);

  segundos %= 60;
  minutos %= 60;
  horas %= 24;

  var resultado = "";
  if (días !== 0) {
    resultado += días + tradutor.texto3[0];
  }
  if (horas !== 0) {
    resultado += horas + tradutor.texto3[1];
  }
  if (minutos !== 0) {
    resultado += minutos + tradutor.texto3[2];
  }
  if (segundos !== 0) {
    resultado += segundos + tradutor.texto3[3];
  }

  return resultado;
}

  // B12: quitar el :N antes de sacar dígitos: con un JID crudo
  // (521...:5@lid) el replace pegaba el 5 al número y el wa.me/ y la
  // @mención salían inválidos. Hoy user.jid viene decodificado, pero
  // se deja a prueba de un cambio en Baileys.
  const rows = [];
  const message = users.map((v, index) => {
    const num = String(v.user.jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    const uptime = v.uptime ? convertirMsADiasHorasMinutosSegundos(Date.now() - v.uptime) : "Desconocido";
    rows.push([String(index + 1), '@' + num, v.user.name || '-', uptime, `wa.me/${num}?text=${usedPrefix}estado`]);
    return `*${index + 1}.-* @${num}\n${tradutor.texto4[0]} wa.me/${num}?text=${usedPrefix}estado\n${tradutor.texto4[1]} ${v.user.name || '-'}\n${tradutor.texto4[2]} ${uptime}`;
  }).join('\n\n');
  const replyMessage = message.length === 0 ? tradutor.texto1 : message;
  const totalUsers = users.length;
  const responseMessage = `
${tradutor.texto2[0]}

${tradutor.texto2[1]}

${tradutor.texto2[2]}

${tradutor.texto2[3]} ${totalUsers || '0'}

${replyMessage.trim()}`.trim();

  // Fase 5 estilos: Android tabla AIRich de sub-bots; Web/iOS (y sin
  // sub-bots) el texto plano de siempre, con sus menciones.
  await sendRichOrText(_envio, m, {
    rich: () => rows.length ? sendAIRichCard(_envio, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto2[0]));
      rich.addText(cleanRichLabel(tradutor.texto2[1]));
      rich.addText(cleanRichLabel(tradutor.texto2[2]));
      rich.addText(`${cleanRichLabel(tradutor.texto2[3])} ${totalUsers || '0'}`);
      rich.addTable([['#', '👤', cleanRichLabel(tradutor.texto4[1]), cleanRichLabel(tradutor.texto4[2]), cleanRichLabel(tradutor.texto4[0])], ...rows]);
    }) : false,
    text: responseMessage,
    mentions: _envio.parseMention(responseMessage)
  });
}
handler.command = handler.help = ['listjadibot', 'bots', 'subsbots'];
handler.tags = ['jadibot'];
export default handler;
