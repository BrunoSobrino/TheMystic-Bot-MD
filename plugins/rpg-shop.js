import { canonicalUserJid } from '../src/libraries/lid.js';
import { shopDiscountPct, shopPrice, activateExpBoost } from '../src/libraries/guild.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const xpperlimit = 350;
const potionPrice = 100; // mysticcoins por poción (precio base, sin descuento de rango)
// Fase 5: impulso de EXP ×2 durante 1 hora por compra (precio base,
// sin descuento de rango; cada compra suma otra hora si ya hay uno
// activo). 500 mysticcoins ≈ 2-3 aventuras: caro para regalar, barato
// para quien quiere subir de nivel rápido sin esperar.
const boostPrice = 500;
const handler = async (m, {conn, command, args}) => {
  // Fase 4: precio con descuento de rango; sombrea el precio base
  // para que mostrarTienda y la compra usen el descuento sin tocar
  // sus líneas (zona reescrita por Fase 2). Lookup directo porque
  // `user` aún no existe aquí; null-safe si no hay registro.
  const potionPrice = precioPocion(global.db.data.users[canonicalUserJid(conn, m.sender)] || {});
  const datas = global
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_shop

  // Lista de la tienda: sin argumentos o con un ítem que no existe.
  // Fase 5: descuento de rango en la tienda (src/libraries/guild.js):
  // el precio de la poción ya trae el descuento (sombra de Fase 4
  // arriba); el impulso se descuenta aquí. Solo afecta a lo que se
  // vende con mysticcoins (pociones e impulso); el cambio EXP -> 💎
  // no lleva descuento.
  const discount = shopDiscountPct(user.level || 0);
  const boostFinal = shopPrice(boostPrice, user.level || 0);
  const discountTag = discount > 0 ? ` (-${discount}%)` : '';

  // Fase 4 estilos: Android tabla AIRich de la tienda; Web/iOS texto.
  const mostrarTienda = () => sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto4[0]));
      rich.addTable([
        ['🛒', '💰'],
        [cleanRichLabel(tradutor.texto4[1]), `${potionPrice} mysticcoins${discountTag}`],
        [cleanRichLabel(tradutor.texto9), `${boostFinal} mysticcoins${discountTag}`],
        [cleanRichLabel(tradutor.texto4[2]), `${xpperlimit} XP`]
      ]);
      rich.addText(tradutor.texto4[4]);
    }),
    fallback: () => conn.reply(m.chat, `${tradutor.texto4[0]}\n${tradutor.texto4[1]}: ${potionPrice} mysticcoins${discountTag}\n${tradutor.texto9}: ${boostFinal} mysticcoins${discountTag}\n${tradutor.texto4[2]}: ${xpperlimit} XP\n${tradutor.texto4[3]}\n${tradutor.texto4[4]}`, m)
  });
  // `.shop` / `.tienda` no existían como comandos (solo .buy/.buyall):
  // alias nuevos que solo muestran la tienda, nunca compran.
  if (['shop', 'tienda'].includes(String(command).toLowerCase())) return mostrarTienda();

  // Compra de diamantes con EXP (comportamiento original, sin tocar):
  // `.buy <cantidad>`, `.buy limit <cantidad>`, `.buyall` y `.buy<N>`.
  const comprarLimit = (count) => {
    count = Math.max(1, count);
    if (user.exp >= xpperlimit * count) {
      user.exp -= xpperlimit * count;
      user.limit += count;
      conn.reply(m.chat, `
${tradutor.texto1[0]}
${tradutor.texto1[1]} : + ${count}💎 
${tradutor.texto1[2]} -${xpperlimit * count} XP${avisoSubida(user, count, tradutor)}
${tradutor.texto1[3]}`, m);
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
    const total = potionPrice * count;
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
handler.help = ['buy', 'buyall', 'shop', 'tienda'];
handler.tags = ['xp'];
handler.command = ['buy', 'buyall', 'shop', 'tienda'];

handler.disabled = false;

export default handler;

// Fase 3: aviso anti-abuso en .buyall (helper al final para no solapar
// con los cambios de Fase 2 al inicio del archivo). Si esta venta deja
// el EXP por debajo del umbral para subir de nivel, se avisa: el usuario
// ya podía subir con .levelup y perdería la subida.
import { canLevelUp } from '../src/libraries/levelling.js';
function avisoSubida(user, count, tradutor) {
  try {
    const cost = xpperlimit * count;
    if (canLevelUp(user.level, user.exp, global.multiplier) && !canLevelUp(user.level, user.exp - cost, global.multiplier)) {
      return `\n${tradutor.texto8}`;
    }
  } catch {}
  return '';
}

// Fase 4: descuento de rango en la tienda (src/libraries/guild.js).
// Solo afecta a las pociones (mysticcoins); el cambio EXP -> 💎 no
// lleva descuento. precioPocion es null-safe (user puede no existir).
function precioPocion(user) {
  return shopPrice(potionPrice, (user?.level || 0));
}
