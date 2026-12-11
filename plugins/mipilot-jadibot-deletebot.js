/*
 * .deletebot — elimina la sesión de un sub-bot (hay que vincularlo de nuevo).
 *
 * Autor original: ReyEndymion (https://github.com/ReyEndymion)
 * Reescrito en limpio el 2026-12-11 (Muse, por encargo de Bruno): el archivo
 * original estaba ofuscado y solo borraba la carpeta multi-archivo
 * ./jadibts/<número>/, así que con las sesiones nuevas de un solo archivo
 * (./jadibts/<número>.json) no borraba nada. Ahora usa deleteSubBot() de
 * src/libraries/subbot.js, que desconecta el sub-bot si está conectado y
 * borra ambos formatos (archivo único, carpeta multi-archivo y sidecar
 * .stopped). Las copias de diagnóstico en ./jadibts/backups/ NO se tocan.
 *
 * Solo funciona en el bot principal: si lo recibe un sub-bot, responde
 * que se use en el principal. El número a borrar es el mencionado
 * (.deletebot @<número>); sin mención, el remitente.
 */

import fs from 'fs';
import { deleteSubBot, findSubBot, hasSubBotSession, sessionFile, sessionFolder } from '../src/libraries/subbot.js';

function exists(path) {
  try {
    return fs.existsSync(path);
  } catch {
    return false;
  }
}

// Mismo criterio que normalizeNumber() en subbot.js: quita el sufijo
// del JID, el índice LID (":5") y todo lo que no sea dígito.
function cleanNumber(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

const handler = async (m, { conn }) => {
  const mainJid = global.conn?.user?.jid;
  if (mainJid && conn?.user?.jid && mainJid !== conn.user.jid) {
    await conn.sendMessage(m.chat, { text: '*[❗] Use este comando directamente en el numero del Bot principal*' }, { quoted: m });
    return;
  }

  const targetJid = (m.mentionedJid && m.mentionedJid[0]) || (m.fromMe ? conn.user.jid : m.sender);
  const number = cleanNumber(targetJid);

  const connected = !!findSubBot(number);
  const hadSingleFile = exists(sessionFile(number));
  const hadLegacyFolder = exists(`${sessionFolder(number)}/creds.json`);
  if (!number || (!connected && !hadSingleFile && !hadLegacyFolder && !hasSubBotSession(number))) {
    await conn.sendMessage(m.chat, { text: `*[❗] No hay sesión guardada para ${number || 'ese número'}*` }, { quoted: m });
    return;
  }

  await conn.sendMessage(m.chat, { text: '*[❗] Adiós Bot, haz dejado de ser un Bot*' }, { quoted: m });
  try {
    await deleteSubBot(number);
  } catch {
    await conn.sendMessage(m.chat, { text: '*[❗] No se pudo eliminar la sesión*' }, { quoted: m });
    return;
  }
  const formato = hadSingleFile && hadLegacyFolder ? 'archivo único + carpeta' : hadSingleFile ? 'archivo único' : hadLegacyFolder ? 'carpeta' : 'sesión en vivo';
  await conn.sendMessage(m.chat, { text: `*[❗] Todos los archivos de session fueron eliminados*\n_Sesión: ${formato}_` }, { quoted: m });
};

handler.help = ['deletebot'];
handler.tags = ['jadibot'];
handler.command = /^(deletebot|aa2)$/i;
handler.private = true;
handler.fail = null;

export default handler;
