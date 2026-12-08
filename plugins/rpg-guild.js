import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';

// Gremio del grupo (Fase 4, "Gremio de Aventureros"): ranking por grupo
// y cofre común del grupo.
//
// `.topgremio` (alias `.topguild`): top 10 del grupo actual por EXP,
// con nivel y rango. Solo en grupos.
// `.cofregrupal` (alias `.cofregrupo`, `.guildchest`): muestra el saldo
// del cofre común del grupo y los mayores aportantes; `.cofregrupal
// aportar <n>` aporta n mysticcoins del usuario al fondo del grupo
// (guardado en `global.db.data.chats[chatId].guildChest`; los
// aportantes, en `chat.guildChestDonors`, creado bajo demanda).

const handler = async (m, { conn, args, command, participants }) => {
  const datas = global
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_guild

  // Ambos comandos son del grupo: en privado no hay gremio que rankear
  // ni cofre común.
  if (!m.isGroup) return conn.reply(m.chat, tradutor.texto3, m);

  const cmd = String(command || '').toLowerCase();

  // ---------- Ranking del gremio por grupo ----------
  if (cmd === 'topgremio' || cmd === 'topguild') {
    // Participantes del grupo -> registro canónico (LID -> teléfono)
    // -> EXP/nivel/rango. Solo entran los que tienen algo de EXP o
    // nivel; un participante sin registro no aparece.
    const rows = (participants || []).map((p) => {
      const jid = canonicalUserJid(conn, p?.phoneNumber || p?.id || p?.lid) || p?.id || '';
      const u = datas.db.data.users[jid] || {};
      return { jid, exp: Number(u.exp) || 0, level: Number(u.level) || 0, role: u.role || '' };
    }).filter((r) => r.exp > 0 || r.level > 0)
      .sort((a, b) => b.exp - a.exp);
    if (!rows.length) return conn.reply(m.chat, tradutor.texto4, m);
    const top = rows.slice(0, 10);
    const lines = top.map((r, i) => {
      const num = phoneOf(r.jid);
      return `${i + 1}. @${num} — *${r.exp} EXP* · ${tradutor.texto5} ${r.level}${r.role ? ` · ${tradutor.texto6}: ${r.role}` : ''}`;
    }).join('\n');
    // Posición del que pregunta si no está en el top 10.
    let extra = '';
    const myPos = rows.findIndex((r) => r.jid === who || phoneOf(r.jid) === phoneOf(who));
    if (myPos >= 10) extra = `\n\n${tradutor.texto5} ${rows[myPos].level} · #${myPos + 1} · *${rows[myPos].exp} EXP*`;
    const body = `${tradutor.texto1}\n\n${lines}${extra}\n${tradutor.texto2}`;
    return conn.sendMessage(m.chat, { text: body, mentions: conn.parseMention(body) }, { quoted: m });
  }

  // ---------- Cofre común del grupo ----------
  const chat = datas.db.data.chats[m.chat] || {};
  if (typeof chat.guildChest !== 'number') chat.guildChest = 0;
  if (!chat.guildChestDonors || typeof chat.guildChestDonors !== 'object') chat.guildChestDonors = {};

  const sub = String(args[0] || '').toLowerCase();
  if (sub === 'aportar' || sub === 'donar' || sub === 'donate') {
    const n = parseInt(args[1]);
    if (!n || n <= 0) return conn.reply(m.chat, tradutor.texto14, m);
    if ((user?.money || 0) < n) return conn.reply(m.chat, `${tradutor.texto12} ${user?.money || 0} mysticcoins.`, m);
    user.money -= n;
    chat.guildChest += n;
    chat.guildChestDonors[who] = (chat.guildChestDonors[who] || 0) + n;
    return conn.reply(m.chat, `${tradutor.texto11} ${n} mysticcoins. ${tradutor.texto8} ${chat.guildChest} mysticcoins.`, m);
  }

  const donors = Object.entries(chat.guildChestDonors)
    .sort((a, b) => b[1] - a[1]).slice(0, 5);
  const donorLines = donors.length
    ? donors.map(([jid, amount], i) => `${i + 1}. @${phoneOf(jid)} — ${amount} mysticcoins`).join('\n')
    : tradutor.texto10;
  const body = `${tradutor.texto7}\n\n${tradutor.texto8} *${chat.guildChest} mysticcoins*\n\n${tradutor.texto9}\n${donorLines}\n\n${tradutor.texto2}\n${tradutor.texto13}`;
  return conn.sendMessage(m.chat, { text: body, mentions: conn.parseMention(body) }, { quoted: m });
};
handler.help = ['topgremio', 'cofregrupal'];
handler.tags = ['xp'];
handler.command = /^(topgremio|topguild|cofregrupal|cofregrupo|guildchest)$/i;

export default handler;
