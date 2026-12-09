import { canLevelUp, xpRange } from '../src/libraries/levelling.js';
import { levelup } from '../src/libraries/canvas.js';
import { userRecordKeys } from '../src/libraries/lid.js';

// Recompensa por nivel ganado (Fase 1): +5 💎 y +500 mysticcoins.
const LIMIT_PER_LEVEL = 5;
const MONEY_PER_LEVEL = 500;


const handler = async (m, { conn }) => {
  const datas = global
  // Registro del usuario: el aviso de nivel del handler lee
  // users[senderJid] y `.levelup` debe leer el MISMO registro.
  // m.sender ya está congelado por el handler a senderJid (PR #598),
  // así que es la primera clave que se prueba. NO se vuelve a llamar a
  // canonicalUserJid a secas: re-resuelve con la caché viva de Baileys
  // (que se calienta durante el despacho con groupMetadata) y puede
  // devolver el teléfono cuando senderJid es el LID (o al revés),
  // leyendo OTRO registro que el aviso: el aviso decía "ya puedes
  // subir" y `.levelup` decía "faltan 37 de EXP".
  // Si el EXP está partido en dos registros (LID y teléfono) porque el
  // mapeo aún no se aprendió, se usa el que tenga más EXP, que es el
  // que vio el aviso. Sin registro no hay nada que subir.
  const usersDb = datas.db.data.users;
  const keys = userRecordKeys(conn, m.sender);
  let user = null;
  for (const k of keys) {
    const rec = usersDb[k];
    if (rec && (!user || (rec.exp || 0) > (user.exp || 0))) user = rec;
  }
  if (!user) return;
  // Idioma del mismo registro que se va a usar.
  const idioma = user.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_levelup

  const name = await conn.getName(m.sender);
  const usertag = '@' + m.sender.split('@')[0];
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
