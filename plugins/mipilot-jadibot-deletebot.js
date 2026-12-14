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
 * que se use en el principal. El número a borrar es el argumento de texto
 * (.deletebot <número>), la mención (.deletebot @<número>) o, sin ambos,
 * el remitente. El argumento manda sobre la mención.
 */

import fs from 'fs';
import { deleteSubBot, findSubBot, hasSubBotSession, normalizeMxNumber, sessionFile, sessionFolder } from '../src/libraries/subbot.js';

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

// Número tecleado como argumento (.deletebot <número>): se juntan los
// tokens (".deletebot +52 133 485 48117" llega como varios args) y se
// dejan solo dígitos. Un número usable tiene de 10 a 15 dígitos
// (E.164); si no, se devuelve null y el plugin usa la mención como
// antes (nunca se borra otra sesión por un argumento inválido).
// Mexicano sin el 1 (52 + 10 dígitos) o con solo los 10 dígitos
// nacionales: la sesión se guarda con el 521 completo.
function argToNumber(args) {
  if (!Array.isArray(args) || !args.length) return null;
  const digits = args.join('').replace(/[^0-9]/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  if (/^52\d{10}$/.test(digits)) return normalizeMxNumber(digits);
  if (/^\d{10}$/.test(digits)) return '521' + digits;
  return digits;
}

const handler = async (m, { conn, args }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.mipilot_deletebot;
  const mainJid = global.conn?.user?.jid;
  if (mainJid && conn?.user?.jid && mainJid !== conn.user.jid) {
    await conn.sendMessage(m.chat, { text: tradutor.texto1 }, { quoted: m });
    return;
  }

  // El argumento de texto manda sobre la mención; sin argumento usable,
  // se usa la mención y luego el remitente (como antes).
  const argNumber = argToNumber(args);
  const targetJid = argNumber || (m.mentionedJid && m.mentionedJid[0]) || (m.fromMe ? conn.user.jid : m.sender);
  const number = cleanNumber(targetJid);

  const connected = !!findSubBot(number);
  const hadSingleFile = exists(sessionFile(number));
  const hadLegacyFolder = exists(`${sessionFolder(number)}/creds.json`);
  if (!number || (!connected && !hadSingleFile && !hadLegacyFolder && !hasSubBotSession(number))) {
    await conn.sendMessage(m.chat, { text: tradutor.texto2.replace('{number}', number || tradutor.texto3) }, { quoted: m });
    return;
  }

  await conn.sendMessage(m.chat, { text: tradutor.texto4 }, { quoted: m });
  try {
    await deleteSubBot(number);
  } catch {
    await conn.sendMessage(m.chat, { text: tradutor.texto5 }, { quoted: m });
    return;
  }
  const formato = hadSingleFile && hadLegacyFolder ? tradutor.texto8 : hadSingleFile ? tradutor.texto9 : hadLegacyFolder ? tradutor.texto10 : tradutor.texto11;
  const detalle = argNumber ? ` · ${number}` : '';
  await conn.sendMessage(m.chat, { text: `${tradutor.texto6}\n_${tradutor.texto7.replace('{formato}', formato).replace('{detalle}', detalle)}_` }, { quoted: m });
};

handler.help = ['deletebot'];
handler.tags = ['jadibot'];
handler.command = /^(deletebot|aa2)$/i;
handler.private = true;
handler.fail = null;

export default handler;
