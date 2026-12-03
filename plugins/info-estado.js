import os from "os";
import util from "util";
import sizeFormatter from "human-readable";
import fs from "fs";
import { performance } from "perf_hooks";

const handler = async (m, { conn, usedPrefix }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.info_estado

  const _uptime = process.uptime() * 1000;
  const uptime = clockString(_uptime);
  const totalusrReg = Object.values(global.db.data.users).filter((user) => user.registered == true).length;
  const totalusr = Object.keys(global.db.data.users).length;
  const chats = Object.entries(conn.chats).filter(
    ([id, data]) => id && data.isChats,
  );
  const groupsIn = chats.filter(([id]) => id.endsWith("@g.us"));
  const groups = chats.filter(([id]) => id.endsWith("@g.us"));
  const used = process.memoryUsage();
  // Los ajustes se guardan bajo la id cruda del bot (#420): se fusionan
  // ambas claves (gana la cruda) y se lee `antiPrivate` (así se llama la
  // clave en constants.js; `antiprivado` no existía y siempre salía off).
  const { restrict, antiCall, antiPrivate, modejadibot } = {
    ...(global.db.data.settings[conn.user.jid] || {}),
    ...(global.db.data.settings[conn.user.id] || {}),
  };
  const { autoread, gconly, pconly, self } = global.opts || {};
  const wm = 'The Mystic Bot';
  // El ping se mide cronometrando el envío real a WhatsApp: `sendMessage`
  // resuelve cuando el servidor confirma la recepción, así que el tiempo
  // que tarda es la latencia real (ida y vuelta). Antes se medía con dos
  // `performance.now()` seguidos, que solo daban microsegundos.
  const buildInfo = (ping) => ` ${tradutor.texto1[0]}

  ${tradutor.texto1[1]} Bruno Sobrino
  ${tradutor.texto1[2]} +5219996125657
  ${tradutor.texto1[3]} paypal.me/BrunoSob

  ${tradutor.texto1[4]} ${ping}
  ${tradutor.texto1[5]} ${uptime}
  ${tradutor.texto1[6]} ${usedPrefix}
  ${tradutor.texto1[7]} ${self ? "privado" : "público"}
  ${tradutor.texto1[8]} ${totalusrReg}
  ${tradutor.texto1[9]} ${totalusr}
  ${tradutor.texto1[10]} ${(conn.user.jid == global.conn.user.jid ? '' : `Sub-bot de:\n ▢ +${global.conn.user.jid.split`@`[0]}`) || 'No es sub-bot'}
 
  ${tradutor.texto1[11]} ${chats.length - groups.length}
  ${tradutor.texto1[12]} ${groups.length}
  ${tradutor.texto1[13]} ${chats.length}
 
  ${tradutor.texto1[14]} ${autoread ? "activo" : "desactivado"}
  ${tradutor.texto1[15]} ${restrict ? "activo" : "desactivado"}
  ${tradutor.texto1[16]} ${pconly ? "activado" : "desactivado"}
  ${tradutor.texto1[17]} ${gconly ? "activado" : "desactivado"}
  ${tradutor.texto1[18]} ${antiPrivate ? "activado" : "desactivado"}
  ${tradutor.texto1[19]} ${antiCall ? "activado" : "desactivado"}
  ${tradutor.texto1[20]} ${modejadibot ? "activado" : "desactivado"}`.trim();
  // La tarjeta externalAdReply hacía que el mensaje no se viera en el
  // lado del receptor (el bot sí lo veía enviado): primero por la
  // miniatura imagen1 (menu.png, 1.5 MB en PNG) y después por la propia
  // tarjeta. Se manda texto plano con el enlace al final, que sí se ve
  // en todos los dispositivos.
  const repoLink = 'https://github.com/BrunoSobrino/TheMystic-Bot-MD';
  const start = performance.now();
  let sent;
  try {
    sent = await conn.sendMessage(m.chat, { text: `${buildInfo('…')}\n\n${repoLink}` }, { quoted: m });
  } catch (e) {
    console.error('[estado] no se pudo enviar:', e?.message || e);
    return;
  }
  const pingMs = performance.now() - start;
  const finalText = `${buildInfo(`${pingMs.toFixed(2)} ms`)}\n\n${repoLink}`;
  try {
    await conn.sendMessage(m.chat, { text: finalText, edit: sent.key });
  } catch (e) {
    // Si no se puede editar, se manda de nuevo con el ping real.
    await conn.sendMessage(m.chat, { text: finalText }, { quoted: m }).catch((e2) => console.error('[estado] no se pudo reenviar:', e2?.message || e2));
  }
};

handler.command = /^(ping|info|status|estado|infobot)$/i;
handler.help = ['ping', 'info', 'status', 'estado', 'infobot'];
handler.tags = ['info'];
export default handler;

function clockString(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  console.log({ ms, h, m, s });
  return [h, m, s].map((v) => v.toString().padStart(2, 0)).join(":");
}
