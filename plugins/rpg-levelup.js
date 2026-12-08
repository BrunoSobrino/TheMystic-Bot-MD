import { canLevelUp, xpRange } from '../src/libraries/levelling.js';
import { levelup } from '../src/libraries/canvas.js';
import { canonicalUserJid } from '../src/libraries/lid.js';

// Recompensa por nivel ganado (Fase 1): +5 💎 y +500 mysticcoins.
const LIMIT_PER_LEVEL = 5;
const MONEY_PER_LEVEL = 500;


const handler = async (m, { conn }) => {
  const datas = global
  // Idioma del registro canónico: con LID frío `users[m.sender]` no
  // existe y leer `.language` rompería el comando antes del lookup
  // canónico de abajo. `?.` cae al idioma por defecto si no hay registro.
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_levelup

  const name = await conn.getName(m.sender);
  const usertag = '@' + m.sender.split('@')[0];
  // Clave canónica (LID -> teléfono): antes `users[m.sender]` directo
  // no encontraba el registro real con LID y el nivel no subía.
  const user = global.db.data.users[canonicalUserJid(conn, m.sender)];
  if (!canLevelUp(user.level, user.exp, global.multiplier)) {
    const { min, xp, max } = xpRange(user.level, global.multiplier);
    const message = `
${tradutor.texto1[0]}
${tradutor.texto1[1]} ${usertag}!*

${tradutor.texto1[2]} ${user.level}
${tradutor.texto1[3]} ${user.role}
${tradutor.texto1[4]} ${user.exp - min}/${xp}

${tradutor.texto1[5]} ${max - user.exp} ${tradutor.texto1[6]}`.trim();
    return conn.sendMessage(m.chat, {text: message, mentions: [m.sender]}, {quoted: m});
  }
  const before = user.level * 1;
  while (canLevelUp(user.level, user.exp, global.multiplier)) user.level++;
  // Recompensa por subir (Fase 1): +5 💎 y +500 mysticcoins por nivel.
  const levelsGained = user.level - before;
  user.limit = (user.limit || 0) + LIMIT_PER_LEVEL * levelsGained;
  user.money = (user.money || 0) + MONEY_PER_LEVEL * levelsGained;
  if (before !== user.level) {
    const levelUpMessage = `${tradutor.texto2[0]} ${name}! ${tradutor.texto2[1]} ${user.level}`;
    const levelUpDetails = `
${tradutor.texto3[0]}

${tradutor.texto3[1]}* ${before}
${tradutor.texto3[2]} ${user.level}
${tradutor.texto3[3]} ${user.role}
${tradutor.texto3[5]} +${LIMIT_PER_LEVEL * levelsGained} 💎 · +${MONEY_PER_LEVEL * levelsGained} mysticcoins

${tradutor.texto3[4]}`.trim();
    try {
      const levelUpImage = await levelup(levelUpMessage, user.level);
      conn.sendFile(m.chat, levelUpImage, 'levelup.jpg', levelUpDetails, m);
    } catch (e) {
      conn.sendMessage(m.chat, {text: levelUpDetails, mentions: [m.sender]}, {quoted: m});
    }
  }
};
handler.help = ['levelup'];
handler.tags = ['xp'];
handler.command = ['nivel', 'lvl', 'levelup', 'level'];
export default handler;
