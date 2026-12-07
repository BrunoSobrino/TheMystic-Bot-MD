/* Codigo hecho por @Fabri115 y mejorado por BrunoSobrino */

import { readdirSync, unlinkSync, existsSync, promises as fs, rmSync, readFileSync } from 'fs';
import path from 'path';
import { sameUserJid } from '../src/libraries/lid.js';

const handler = async (m, { conn, usedPrefix }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fix_esperando_mensage

  // B14: los JIDs de conexión pueden venir en formas distintas (LID con
  // `:N` vs PN); comparar por usuario, no por igualdad cruda.
  if (!sameUserJid(global.conn.user.jid, conn.user.jid)) {
    return conn.sendMessage(m.chat, {text: tradutor.texto1}, {quoted: m});
  }
  const chatId = m.isGroup ? [m.chat, m.sender] : [m.sender];
  const sessionPath = './MysticSession/';
  try {
    const files = await fs.readdir(sessionPath);
    let filesDeleted = 0;
    for (const file of files) {
      for (const id of chatId) {
        // B14: el nombre de sesión es el número sin `:N`; quitar el
        // sufijo de dispositivo antes de buscar el archivo.
        if (file.includes(id.split('@')[0].split(':')[0])) {
          await fs.unlink(path.join(sessionPath, file));
          filesDeleted++;
          break;
        }
      }
    }
    if (filesDeleted === 0) {
      await conn.sendMessage(m.chat, {text: tradutor.texto2}, {quoted: m});
    } else {
      await conn.sendMessage(m.chat, {text: `${tradutor.texto3[0]} ${filesDeleted} ${tradutor.texto3[1]}`}, {quoted: m});
    }
  } catch (err) {
    console.error(tradutor.texto4, err);
    await conn.sendMessage(m.chat, {text: tradutor.texto5}, {quoted: m});
  }
  await conn.sendMessage(m.chat, {text: `${tradutor.texto6} \n${usedPrefix}s\n${usedPrefix}s\n${usedPrefix}s`}, {quoted: m});
};

handler.help = ['ds'];
handler.tags = ['group'];
handler.command = /^(fixmsgespera|ds)$/i;

export default handler;
