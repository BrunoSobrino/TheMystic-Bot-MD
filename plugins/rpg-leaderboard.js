import { sameUserJid, phoneOf, canonicalUserJid, phoneForLid } from '../src/libraries/lid.js';
import fs from 'fs';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, { conn, args, participants }) => {
 const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
 const tradutor = _translate.plugins.rpg_leaderboard;

 // Fusionar registros duplicados del mismo usuario (PN + LID): antes el
 // mismo usuario aparecía dos veces con el XP partido y distorsionaba el
 // ranking. La clave de fusión son los dígitos del JID canónico (el
 // teléfono resuelto cuando se conoce el mapeo).
 const merged = new Map();
 for (const [key, value] of Object.entries(global.db.data.users)) {
   if (!key || !(key.endsWith('@s.whatsapp.net') || key.endsWith('@lid'))) continue;
   const canonJid = canonicalUserJid(conn, key) || key;
   const groupKey = phoneOf(canonJid);
   const row = {
     ...value,
     jid: canonJid,
     exp: Number(value.exp) || 0,
     limit: Number(value.limit) || 0,
     level: Number(value.level) || 0
   };
   const prev = merged.get(groupKey);
   if (prev) {
     prev.exp += row.exp;
     prev.limit += row.limit;
     // El nivel NO se suma: dos registros del mismo usuario (PN + LID)
     // son el mismo nivel visto dos veces; se toma el máximo.
     prev.level = Math.max(prev.level, row.level);
     // Preferir la forma teléfono para mostrar/mencionar.
     if (prev.jid.endsWith('@lid') && row.jid.endsWith('@s.whatsapp.net')) prev.jid = row.jid;
   } else {
     merged.set(groupKey, row);
   }
 }
 const users = [...merged.values()];

 const sortedExp = [...users].sort((a, b) => b.exp - a.exp); // Usar copia para no mutar 'users'
 const sortedLim = [...users].sort((a, b) => b.limit - a.limit);
 const sortedLevel = [...users].sort((a, b) => b.level - a.level);

 const len = Math.min(args[0] && !isNaN(args[0]) ? Math.max(parseInt(args[0]), 10) : 10, 100);

 const adventurePhrases = tradutor.texto1;
 const randomPhrase = adventurePhrases[Math.floor(Math.random() * adventurePhrases.length)];

 // Para la posición del propio usuario: un registro @lid y m.sender (PN)
 // son el mismo usuario aunque la clave difiera (areJidsSameUser iguala
 // por número, sin importar dominio ni sufijo :N).
 const isMe = (u) => sameUserJid(u.jid, m.sender);


 // Etiqueta visible: teléfono resuelto (caché + mapeo persistido) o nombre;
 // nunca el LID crudo.
 const displayOf = async (jid) => {
   const phoneJid = jid?.endsWith('@lid') ? phoneForLid(conn, jid) : jid;
   if (phoneJid && !phoneJid.endsWith('@lid')) return `@${phoneJid.split('@')[0]}`;
   try { const n = await conn.getName(jid); if (n && !String(n).includes('@')) return String(n); } catch {}
   return 'Usuario';
 };
 const labels = new Map();
 for (const list of [sortedExp, sortedLim, sortedLevel])
   for (const u of list.slice(0, len)) if (!labels.has(u.jid)) labels.set(u.jid, await displayOf(u.jid));

 const getText = (list, prop, unit) =>
   list.slice(0, len)
     .map(({ jid, [prop]: val }, i) => {
      const label = labels.get(jid) || 'Usuario';
      const phoneNumber = label.startsWith('@') ? label.slice(1) : null;
      return `□ ${i + 1}. ${label}${phoneNumber ? `\n□ wa.me/${phoneNumber}` : ''}\n□ *${val} ${unit}`;
     })
     .join('\n\n');

 const body = `${tradutor.texto2[0]}\n□ ⚔️ ${randomPhrase} ⚔️\n\n` +
   `${tradutor.texto2[1]} ${len} ${tradutor.texto2[7]}\n` +
   `${tradutor.texto2[2]} ${sortedExp.findIndex(isMe) + 1} ${tradutor.texto2[3]} ${users.length}\n\n` +
   `${getText(sortedExp, 'exp', tradutor.texto2[4])}\n\n` +

   `${tradutor.texto2[1]} ${len} ${tradutor.texto2[8]}\n` +
   `${tradutor.texto2[2]} ${sortedLim.findIndex(isMe) + 1} ${tradutor.texto2[3]} ${users.length}\n\n` +
   `${getText(sortedLim, 'limit', tradutor.texto2[5])}\n\n` +

   `${tradutor.texto2[1]} ${len} ${tradutor.texto2[9]}\n` +
   `${tradutor.texto2[2]} ${sortedLevel.findIndex(isMe) + 1} ${tradutor.texto2[3]} ${users.length}\n\n` +
   `${getText(sortedLevel, 'level', tradutor.texto2[6])}`.trim();

 // Fase 4 estilos: Android tabla AIRich (tres rankings en columnas,
 // forma confirmada includesUnifiedResponse:false + reenvío Meta AI);
 // Web/iOS/unknown el texto plano de siempre, con sus menciones.
 // Dos columnas: puesto fusionado con usuario para que la primera no
 // salga ancha y el número no se parta en dos renglones.
 const richRows = (list, prop) => list.slice(0, len).map(({ jid, [prop]: val }, i) =>
   [`${i + 1}. ${labels.get(jid) || 'Usuario'}`, String(val)]);
 const puesto = (list) => `${cleanRichLabel(tradutor.texto2[2])} ${list.findIndex(isMe) + 1} ${tradutor.texto2[3]} ${users.length}`;
 await sendRichOrText(conn, m, {
   rich: () => sendAIRichCard(conn, m, (rich) => {
     rich.setTitle(cleanRichLabel(tradutor.texto2[0]));
     rich.addText(`⚔️ ${randomPhrase} ⚔️`);
     rich.addText(puesto(sortedExp));
     rich.addTable([['👤', cleanRichLabel(tradutor.texto2[7])], ...richRows(sortedExp, 'exp')]);
     rich.addText(puesto(sortedLim));
     rich.addTable([['👤', cleanRichLabel(tradutor.texto2[8])], ...richRows(sortedLim, 'limit')]);
     rich.addText(puesto(sortedLevel));
     rich.addTable([['👤', cleanRichLabel(tradutor.texto2[9])], ...richRows(sortedLevel, 'level')]);
   }),
   text: body,
   mentions: conn.parseMention(body)
 });
};

handler.help = ['leaderboard'];
handler.tags = ['xp'];
handler.command = ['leaderboard', 'lb'];

export default handler;