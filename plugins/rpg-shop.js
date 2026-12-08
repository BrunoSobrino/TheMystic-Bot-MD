import { canonicalUserJid } from '../src/libraries/lid.js';
import { canLevelUp } from '../src/libraries/levelling.js';
import { shopDiscountPct, shopPrice, activateExpBoost } from '../src/libraries/guild.js';

const xpperlimit = 350;
const potionPrice = 100; // mysticcoins por poción (precio base, sin descuento de rango)
// Fase 5: impulso de EXP ×2 durante 1 hora por compra (precio base,
// sin descuento de rango; cada compra suma otra hora si ya hay uno
// activo). 500 mysticcoins ≈ 2-3 aventuras: caro para regalar, barato
// para quien quiere subir de nivel rápido sin esperar.
const boostPrice = 500;
const handler = async (m, {conn, command, args}) => {
  const datas = global
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_shop

  // Fase 4: descuento de rango en la tienda (src/libraries/guild.js):
  // a mayor nivel, más barato. Solo afecta a lo que se vende con
  // mysticcoins (pociones e impulso); el cambio EXP -> 💎 no lleva
  // descuento.
  const discount = shopDiscountPct(user.level || 0);
  const price = shopPrice(potionPrice, user.level || 0);
  const boostFinal = shopPrice(boostPrice, user.level || 0);
  const discountTag = discount > 0 ? ` (-${discount}%)` : '';

  // Lista de la tienda: sin argumentos o con un ítem que no existe.
  const mostrarTienda = () => conn.reply(m.chat, `${tradutor.texto4[0]}\n${tradutor.texto4[1]}: ${price} mysticcoins${discountTag}\n${tradutor.texto9}: ${boostFinal} mysticcoins${discountTag}\n${tradutor.texto4[2]}: ${xpperlimit} XP\n${tradutor.texto4[3]}\n${tradutor.texto4[4]}`, m);

  // Compra de diamantes con EXP (comportamiento original, sin tocar):
  // `.buy <cantidad>`, `.buy limit <cantidad>`, `.buyall` y `.buy<N>`.
  const comprarLimit = (count) => {
    count = Math.max(1, count);
    if (user.exp >= xpperlimit * count) {
      // Fase 3: aviso anti-abuso (no bloquea) — si esta venta deja el
      // EXP por debajo del umbral para subir de nivel, se avisa: el
      // usuario ya podía subir con .levelup y perdería la subida.
      const cost = xpperlimit * count;
      let aviso = '';
      try {
        if (canLevelUp(user.level, user.exp, global.multiplier) && !canLevelUp(user.level, user.exp - cost, global.multiplier)) {
          aviso = `\n${tradutor.texto8}`;
        }
      } catch {}
      user.exp -= cost;
      user.limit += count;
      conn.reply(m.chat, `
${tradutor.texto1[0]}
${tradutor.texto1[1]} : + ${count}💎 
${tradutor.texto1[2]} -${cost} XP
${tradutor.texto1[3]}${aviso}`, m);
    } else conn.reply(m.chat, `${tradutor.texto2} *${count}* ${tradutor.texto3}`, m);
  };

  // `.buyall` convierte todo el EXP en diamantes.
  let suffix = command.replace(/^buy/i, '');
  if (/all/i.test(suffix)) return comprarLimit(Math.floor(user.exp / xpperlimit));
  // `.buy<N>` (cantidad pegada al comando) sigue siendo diamantes con EXP.
  if (suffix && !isNaN(parseInt(suffix))) return comprarLimit(parseInt(suffix));

  const item = String(args[0] || '').toLowerCase();
  if (!item) return mostrarTienda();

  // Pociones con mysticcoins: `.buy potion [cantidad]`. Se cobra el
  // precio con descuento de rango (Fase 4), no el precio base.
  if (['potion', 'pocion', 'poción', 'pociones', 'potions'].includes(item)) {
    let count = parseInt(args[1]) || 1;
    count = Math.max(1, count);
    const total = price * count;
    if (user.money >= total) {
      user.money -= total;
      user.potion += count;
      conn.reply(m.chat, `
${tradutor.texto1[0]}
${tradutor.texto1[1]} : + ${count} ${tradutor.texto5}
${tradutor.texto1[2]} -${total} mysticcoins
${tradutor.texto1[3]}`, m);
    } else conn.reply(m.chat, `${tradutor.texto6} *${count}* ${tradutor.texto5}. ${tradutor.texto7} *${total - user.money}* mysticcoins.`, m);
    return;
  }

  // Impulso de EXP con mysticcoins: `.buy boost [cantidad]`. Cada
  // compra suma 1 hora de EXP ×2 (Fase 5, src/libraries/guild.js).
  // Se cobra el precio con descuento de rango, como las pociones.
  if (['boost', 'impulso', 'expboost', 'boostexp', 'boostxp'].includes(item)) {
    let count = parseInt(args[1]) || 1;
    count = Math.max(1, count);
    const total = boostFinal * count;
    if (user.money >= total) {
      user.money -= total;
      for (let i = 0; i < count; i++) activateExpBoost(user);
      conn.reply(m.chat, `
${tradutor.texto1[0]}
${tradutor.texto1[1]} : + ${count} ${tradutor.texto10}
${tradutor.texto1[2]} -${total} mysticcoins
${tradutor.texto1[3]}`, m);
    } else conn.reply(m.chat, `${tradutor.texto6} *${count}* ${tradutor.texto10}. ${tradutor.texto7} *${total - user.money}* mysticcoins.`, m);
    return;
  }

  // Diamantes con EXP por nombre: `.buy limit [cantidad]`.
  if (['limit', 'limite', 'limites', 'diamante', 'diamantes'].includes(item)) {
    return comprarLimit(parseInt(args[1]) || 1);
  }

  // Cantidad suelta: `.buy <cantidad>` sigue siendo diamantes con EXP.
  if (!isNaN(parseInt(item))) return comprarLimit(parseInt(item));

  // Ítem que no existe: se muestra la tienda.
  return mostrarTienda();
};
handler.help = ['buy', 'buyall'];
handler.tags = ['xp'];
handler.command = ['buy', 'buyall'];

handler.disabled = false;

export default handler;
