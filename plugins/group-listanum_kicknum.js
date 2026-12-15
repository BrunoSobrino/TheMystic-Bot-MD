/*              Codigo Creado Por Bruno Sobrino
      (https://github.com/BrunoSobrino/TheMystic-Bot-MD)
*/

import {phoneJidFor, phoneOf, resolveDisplayUsers} from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {conn, args, groupMetadata, participants, usedPrefix, command, isBotAdmin, isSuperAdmin}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_listanum_kicknum

  if (!args[0]) return m.reply(`${tradutor.texto1} ${usedPrefix + command} 52*`);
  if (isNaN(args[0])) return m.reply(`${tradutor.texto2} ${usedPrefix + command} 52*`);
  const lol = args[0].replace(/[+]/g, '');
  // En grupos con LID la entrada del bot tiene id=@lid: se excluye por
  // todas las formas conocidas de su id, no solo por conn.user.jid.
  const botIds = [conn.user.id, conn.decodeJid(conn.user.id), conn.user.jid, conn.user.lid].filter(Boolean);
  const isBotId = (v) => botIds.includes(conn.decodeJid(v)) || botIds.includes(v);
  // LID: participants[].id es el LID opaco, no el teléfono: filtrar por
  // id.startsWith(prefijo) comparaba el prefijo contra dígitos del LID
  // (incluía/excluía mal y la tabla mostraba @LID crudo). Se filtra por
  // el teléfono resuelto (phoneNumber/caché/mapeo); sin teléfono
  // resuelto no se puede afirmar el prefijo y no entra en la lista.
  const withPhone = participants
    .map((u) => ({ participant: u, phoneJid: phoneJidFor(conn, u) }))
    .filter(({ participant, phoneJid }) => phoneJid && !isBotId(participant.id) && phoneOf(phoneJid).startsWith(lol));
  const ps = withPhone.map(({ participant }) => participant);
  // Los ajustes se guardan bajo la id cruda del bot: se fusionan
  // ambas claves (gana la cruda), si no restrict siempre se leía apagado.
  const bot = { ...(global.db.data.settings[conn.user.jid] || {}), ...(global.db.data.settings[conn.user.id] || {}) };
  if (ps.length === 0) return m.reply(`${tradutor.texto3} +${lol}*`);
  const rows = await resolveDisplayUsers(conn, ps, { generic: tradutor.texto10 });
  const numeros = rows.map((r) => '⭔ ' + r.label);
  const delay = (time) => new Promise((res)=>setTimeout(res, time));
  switch (command) {
    case 'listanum': case 'listnum':
      // Fase 5 estilos: Android tabla AIRich; Web/iOS el texto de
      // siempre con menciones. .kicknum no cambia.
      await sendRichOrText(conn, m, {
        rich: () => sendAIRichCard(conn, m, (rich) => {
          rich.setTitle(cleanRichLabel(`${tradutor.texto4[0]} +${lol} ${tradutor.texto4[1]}`));
          rich.addTable([['#', '👤'], ...rows.map((r, i) => [String(i + 1), r.label])]);
        }),
        text: `${tradutor.texto4[0]} +${lol} ${tradutor.texto4[1]}\n\n` + numeros.join`\n`,
        mentions: rows.map((r) => r.mentionJid).filter(Boolean)
      });
      break;
    case 'kicknum':
      if (!bot.restrict) return m.reply(`${tradutor.texto5[0]} (#𝚎𝚗𝚊𝚋𝚕𝚎 𝚛𝚎𝚜𝚝𝚛𝚒𝚌𝚝) ${tradutor.texto5[1]}`);
      if (!isBotAdmin) return m.reply(tradutor.texto6);
      conn.reply(m.chat, `${tradutor.texto7[0]} +${lol}, ${tradutor.texto7[1]}`, m);
      const ownerGroup = m.chat.split`-`[0] + '@s.whatsapp.net';
      const users = withPhone;
      const superAdmin = participants.find((u) => u.admin === 'superadmin');
      // A2 (LID): en grupo LID el owner llega como LID con sufijo de dispositivo
      // (o '@lid'), así que la igualdad exacta contra 'id@s.whatsapp.net'
      // nunca lo reconocía y .kicknum podía expulsarlo. Comparar por
      // número (phoneOf quita ':N' y el dominio en ambos lados).
      const isOwnerId = (jid) => global.owner.some(([id]) => phoneOf(jid) === String(id).replace(/[^0-9]/g, ''));
      for (const { participant: user, phoneJid } of users) {
        const error = `@${phoneOf(phoneJid)} ${tradutor.texto8}`;
        // A2: ownerGroup YA termina en '@s.whatsapp.net'; antes se le
        // concatenaba otra vez ('...@s.whatsapp.net@s.whatsapp.net',
        // código muerto) y la protección del creador nunca disparaba.
        // Se compara por número porque en grupo LID el creador llega
        // como LID con sufijo y ownerGroup es '@s.whatsapp.net'.
        if (phoneOf(phoneJid) !== phoneOf(ownerGroup) && !isBotId(user.id) && !isOwnerId(phoneJid) && user !== superAdmin && isBotAdmin && bot.restrict) {
          await delay(2000);
          const responseb = await conn.groupParticipantsUpdate(m.chat, [user.id], 'remove');
          if (responseb?.[0]?.status === '404') m.reply(error, m.chat, {mentions: conn.parseMention(error)});
          await delay(10000);
        }
        // Antes: un usuario no expulsable (dueño del grupo, owner del
        // bot o superadmin) abortaba todo el bucle con return; ahora
        // simplemente se salta y se sigue con el resto. La comparación
        // vieja `user !== isSuperAdmin` comparaba un JID con un
        // booleano y nunca protegía al creador del grupo.
      }
      break;
  }
};

handler.tags = ['group'];
handler.help = ['kicknum', 'listnum']
handler.command = /^(listanum|kicknum|listnum)$/i;
handler.group = handler.botAdmin = handler.admin = true;
handler.fail = null;
export default handler;
