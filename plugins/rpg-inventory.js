import { canonicalUserJid } from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

// Inventario y venta (Fase 2): muestra lo que el usuario tiene de caza
// (rpg-berburu_cazar.js), aventura (rpg-adventure.js) y minería
// (rpg-mine2.js), y lo vende por mysticcoins.
//
// Tabla de precios de venta (mysticcoins por unidad):
// - Animales de caza: 40-200 según rareza (ayam 40, babi/kambing 50,
//   monyet 60, babihutan 70, sapi 80, banteng/kerbau 100, buaya 120,
//   panda 150, harimau/gajah 200).
// - Ítems de aventura/minería: 5-200 según tipo (trash 5, string 8,
//   wood 10, umpan 10, rock 15, joincount 15, aqua 20, tiketcoin 25,
//   pancingan 30, common 30, eleksirb 40, iron 50, potion 50,
//   uncoommon 60, gold 80, emerald 100, diamond 150, mythic 120,
//   legendary 200).
// - Las mascotas (cat, dog, fox, horse, lion, wolf, dragon, griffin,
//   kyubi, phonix, centaur, rhinoceros, pet) NO se venden: potencian
//   la aventura y la curación.
const PRECIOS = {
  // Animales de caza (rpg-berburu_cazar.js)
  banteng: 100, harimau: 200, gajah: 200, kambing: 50, panda: 150,
  buaya: 120, kerbau: 100, sapi: 80, monyet: 60, babihutan: 70,
  babi: 50, ayam: 40,
  // Ítems de aventura (rpg-adventure.js) y minería (rpg-mine2.js)
  trash: 5, string: 8, wood: 10, umpan: 10, rock: 15, joincount: 15,
  aqua: 20, tiketcoin: 25, pancingan: 30, common: 30, eleksirb: 40,
  iron: 50, potion: 50, uncoommon: 60, gold: 80, emerald: 100,
  diamond: 150, mythic: 120, legendary: 200,
};

// Alias en español (y plural) hacia el nombre real del campo.
const ALIAS = {
  pocion: 'potion', pociones: 'potion', potions: 'potion',
  basura: 'trash', madera: 'wood', cuerda: 'string', piedra: 'rock',
  hierro: 'iron', oro: 'gold', esmeralda: 'emerald', diamante: 'diamond',
  diamantes: 'diamond', agua: 'aqua', comun: 'common', mitico: 'mythic',
  mitica: 'mythic', legendario: 'legendary', legendaria: 'legendary',
  toro: 'banteng', tigre: 'harimau', elefante: 'gajah', cabra: 'kambing',
  panda: 'panda', cocodrilo: 'buaya', bufalo: 'kerbau', vaca: 'sapi',
  mono: 'monyet', jabali: 'babihutan', cerdo: 'babi', pollo: 'ayam',
  gallina: 'ayam',
};

// Mascotas: existen como campos pero no se venden.
const MASCOTAS = ['cat', 'dog', 'fox', 'horse', 'lion', 'wolf', 'dragon', 'griffin', 'kyubi', 'phonix', 'centaur', 'rhinoceros', 'pet'];

const ANIMALES = ['banteng', 'harimau', 'gajah', 'kambing', 'panda', 'buaya', 'kerbau', 'sapi', 'monyet', 'babihutan', 'babi', 'ayam'];
const ITEMS = ['trash', 'wood', 'string', 'rock', 'aqua', 'pancingan', 'common', 'uncoommon', 'mythic', 'legendary', 'iron', 'gold', 'emerald', 'diamond', 'potion', 'tiketcoin', 'eleksirb', 'umpan', 'joincount'];

const handler = async (m, {conn, command, args}) => {
  const datas = global
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_inventory

  const cmd = String(command).toLowerCase();
  const listaPrecios = () => {
    const lineas = Object.keys(PRECIOS).map((k) => `▢ ${k}: ${PRECIOS[k]} mysticcoins`);
    return `${tradutor.texto6}\n${lineas.join('\n')}`;
  };
  // Fase 4 estilos: precios en tabla AIRich en Android; Web/iOS texto.
  const enviarPrecios = () => sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto6));
      rich.addTable([['🎒', 'mysticcoins'], ...Object.keys(PRECIOS).map((k) => [k, String(PRECIOS[k])])]);
    }),
    fallback: () => conn.reply(m.chat, listaPrecios(), m)
  });

  // `.inventario` / `.inv`: animales de caza + ítems de aventura/minería.
  if (cmd === 'inventario' || cmd === 'inv') {
    const animalesKeys = ANIMALES.filter((k) => (user[k] || 0) > 0);
    const itemsKeys = ITEMS.filter((k) => (user[k] || 0) > 0);
    const animales = animalesKeys.map((k) => `▢ ${k}: ${user[k]}`);
    const items = itemsKeys.map((k) => `▢ ${k}: ${user[k]}`);
    if (!animales.length && !items.length) return conn.reply(m.chat, tradutor.texto2, m);
    // Fase 4 estilos: Android tabla AIRich (criaturas y botín);
    // Web/iOS/unknown el texto plano de siempre.
    return sendRichOrText(conn, m, {
      rich: () => sendAIRichCard(conn, m, (rich) => {
        rich.setTitle(cleanRichLabel(tradutor.texto1[0]));
        if (animalesKeys.length) rich.addTable([[cleanRichLabel(tradutor.texto1[1]), '#'], ...animalesKeys.map((k) => [k, String(user[k])])]);
        if (itemsKeys.length) rich.addTable([[cleanRichLabel(tradutor.texto1[2]), '#'], ...itemsKeys.map((k) => [k, String(user[k])])]);
      }),
      fallback: () => conn.reply(m.chat, `${tradutor.texto1[0]}\n${tradutor.texto1[1]}\n${animales.join('\n') || '—'}\n${tradutor.texto1[2]}\n${items.join('\n') || '—'}\n${tradutor.texto1[3]}`, m)
    });
  }

  // `.vender <ítem> [cantidad]`: vende por mysticcoins.
  if (cmd === 'vender' || cmd === 'sell') {
    const pedido = String(args[0] || '').toLowerCase();
    if (!pedido) return enviarPrecios();
    const item = ALIAS[pedido] || pedido;
    if (MASCOTAS.includes(item)) return conn.reply(m.chat, tradutor.texto5, m);
    if (!(item in PRECIOS)) return enviarPrecios();
    let count = parseInt(args[1]) || 1;
    count = Math.max(1, count);
    const tiene = user[item] || 0;
    if (tiene < count) return conn.reply(m.chat, `${tradutor.texto4} ${tiene}.`, m);
    const total = PRECIOS[item] * count;
    user[item] -= count;
    user.money += total;
    return conn.reply(m.chat, `${tradutor.texto3} *${count}* ${item} (+${total} mysticcoins).`, m);
  }
};
handler.help = ['inventario', 'vender'];
handler.tags = ['xp'];
handler.command = ['inventario', 'inv', 'vender', 'sell'];

handler.disabled = false;

export default handler;
