import { canonicalUserJid } from '../src/libraries/lid.js';
import { missionStates, claimMission } from '../src/libraries/guild.js';

// Misiones diarias del gremio (Fase 4, "Gremio de Aventureros").
//
// Tablón diario con 3 misiones (`.misiones`); se reinician cada día
// (por fecha, ver src/libraries/guild.js). `.misiones reclamar`
// reclama todas las completadas; `.misiones reclamar <n>` reclama la
// número n. Los contadores los llevan el handler (mensajes y juegos)
// y rpg-work.js (.work); aquí solo se leen y se reclaman.

const handler = async (m, { conn, args }) => {
  const datas = global
  // Clave canónica (LID -> teléfono): el registro real puede estar
  // bajo el teléfono mientras m.sender llega como LID.
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_missions

  const states = missionStates(user);
  const names = tradutor.texto2; // [[nombre, descripción] x3]
  const rewardText = (s) => {
    const parts = [];
    if (s.exp) parts.push(`+${s.exp} EXP`);
    if (s.money) parts.push(`+${s.money} mysticcoins`);
    if (s.limit) parts.push(`+${s.limit} 💎`);
    return parts.join(' · ');
  };
  const stateText = (s) => s.claimed ? tradutor.texto3 : s.done ? tradutor.texto4 : tradutor.texto5;

  const sub = String(args[0] || '').toLowerCase();
  if (sub === 'reclamar' || sub === 'claim' || sub === 'reclama') {
    const n = parseInt(args[1]);
    // Reclamar una misión por número.
    if (!isNaN(n)) {
      const got = claimMission(user, n);
      if (!got) return conn.reply(m.chat, tradutor.texto8, m);
      const name = names[got.id - 1]?.[0] || '';
      return conn.reply(m.chat, `${tradutor.texto6}\n${name}: ${rewardText(got)}`, m);
    }
    // Reclamar todas las completadas que falten.
    const claimed = [];
    for (const s of states) {
      const got = claimMission(user, s.id);
      if (got) claimed.push(got);
    }
    if (!claimed.length) return conn.reply(m.chat, tradutor.texto7, m);
    const lines = claimed.map((g) => `• ${names[g.id - 1]?.[0] || ''}: ${rewardText(g)}`).join('\n');
    return conn.reply(m.chat, `${tradutor.texto6}\n${lines}`, m);
  }

  // Tablón: las 3 misiones con su progreso y su recompensa.
  const lines = states.map((s, i) => {
    const name = names[i]?.[0] || `Misión ${s.id}`;
    const desc = names[i]?.[1] || '';
    return `*${s.id}. ${name}* ${stateText(s)}\n${desc}\n${s.progress}/${s.target} — 🎁 ${rewardText(s)}`;
  }).join('\n\n');
  return conn.reply(m.chat, `${tradutor.texto1[0]}\n${tradutor.texto1[1]}\n\n${lines}\n\n${tradutor.texto1[2]}\n${tradutor.texto9}`, m);
};
handler.help = ['misiones'];
handler.tags = ['xp'];
handler.command = /^(misiones|mision|missions|mission)$/i;

export default handler;
