
import { phoneOf } from '../src/libraries/lid.js';

const handler = async (m, { conn, text, args, usedPrefix, command }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_add_del_owner

  const why = `${tradutor.texto1[0]} ${usedPrefix + command}* @${m.sender.split('@')[0]}\n*◉ ${usedPrefix + command}* ${m.sender.split('@')[0]}\n*◉ ${usedPrefix + command}* <responder>`;
  const who = (await m.mentionedJid)[0] || (m.quoted ? await m?.quoted?.sender : text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : false);
  if (!who) return conn.reply(m.chat, why, m, {mentions: [m.sender]});
  // global.owner guarda números pelados (config.js): normalizar el JID a
  // número antes de guardar/comparar. Se resuelve el LID a teléfono con la
  // caché (conn.resolveUser) y se quita el sufijo :N (decodeJid) y el dominio.
  // Sin esto se guardaba el JID completo y delowner nunca encontraba nada.
  const toOwnerNumber = (jid) => {
    const resolved = conn.resolveUser?.(jid)?.jid || conn.decodeJid?.(jid) || jid;
    return phoneOf(resolved);
  };
  switch (command) {
    case 'addowner':
      const nuevoNumero = toOwnerNumber(who);
      global.owner.push([nuevoNumero]);
      await conn.reply(m.chat, tradutor.texto2, m);
      break;
    case 'delowner':
      const numeroAEliminar = toOwnerNumber(who);
      // Comparar por número pelado (también normaliza entradas viejas
      // guardadas como JID completo por el bug anterior).
      const index = global.owner.findIndex(owner => phoneOf(owner[0]) === numeroAEliminar);
      if (index !== -1) {
        global.owner.splice(index, 1);
        await conn.reply(m.chat, tradutor.texto3, m);
      } else {
        await conn.reply(m.chat, tradutor.texto4, m);
      }
      break;
  }
};
handler.command = /^(addowner|delowner)$/i;
handler.rowner = true;
handler.help = ['addowner', 'delowner'];
handler.tags = ['owner'];
export default handler;
