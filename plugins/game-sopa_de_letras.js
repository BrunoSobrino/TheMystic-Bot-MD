//CREADO POR @gata_dios
// Mejora 2026-12-25: tablero tocable HTML (variante B verificada en vivo)
// como vista predeterminada, imagen fija sharp si el widget falla y texto
// con `.sopa texto`. El tablero de texto se rompía con el tamaño de letra
// del dispositivo. Los diamantes se acreditan solo al responder las
// coordenadas por chat (anti-trampa: el HTML no avisa al bot).
import fs from 'fs';
import {reportError} from '../src/libraries/errorReport.js';
import {generarSopa, sopaTexto, sopaHtml, enviarSopaWidget, sopaImagen} from '../src/libraries/sopa.js';

// Una partida POR CHAT.
const sopas = new Map();
const estadoSopa = (chat) => {
  if (!sopas.has(chat)) sopas.set(chat, {intentos: 0, userSP: null, partida: null, modo: 'widget', timer: null});
  return sopas.get(chat);
};
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];
const dirBonita = (d) => d.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

let handler = async (m, {conn, text, usedPrefix, command}) => {
  const idioma = global.db.data.users[m.sender].language || global.defaultLenguaje;
  const tradutor = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`)).plugins.game_sopa_de_letras;
  const s = estadoSopa(m.chat);
  const arg = String(text || '').trim().toLowerCase();
  // `.sopa error imagen` (o solo `error`) = fallback a imagen si el widget falla.
  const modoPedido = /^(texto|text)$/.test(arg) ? 'texto' : /^(imagen|image|img|error( imagen| image| img)?)$/.test(arg) ? 'imagen' : /^(app|widget|html)$/.test(arg) ? 'widget' : null;
  const cmd = usedPrefix + command;
  const instrucciones = `👆 *Cómo jugar:* toca el siguiente mensaje y *descarga/abre el archivo* aunque Meta lo marque como inseguro: es el juego de la sopa, no pasa nada. Ya abierto, *arrastra el dedo sobre la palabra* para seleccionarla.

*Opciones:*
- \`\`\`${cmd} imagen\`\`\` — tablero como imagen
- \`\`\`${cmd} error imagen\`\`\` — si el widget da error, usa la imagen
- \`\`\`${cmd} texto\`\`\` — tablero en texto`;

  const enviarTablero = async (modo) => {
    const p = s.partida;
    if (modo === 'texto') return m.reply(sopaTexto(p));
    if (modo === 'imagen') {
      const img = await sopaImagen(p);
      return conn.sendMessage(m.chat, {image: img, caption: `🔠 *${p.palabra.split('').join(' ')}* 🔠`}, {quoted: m});
    }
    await enviarSopaWidget(conn, m.chat, sopaHtml(p, {responde: `${usedPrefix + command}`}));
  };
  // Widget -> imagen -> texto, sin perder la partida si una vista falla.
  const enviarConFallback = async (modo) => {
    const orden = modo === 'widget' ? ['widget', 'imagen', 'texto'] : modo === 'imagen' ? ['imagen', 'texto'] : ['texto'];
    for (const vista of orden) {
      try {
        await enviarTablero(vista);
        s.modo = vista;
        return;
      } catch (e) {
        try { reportError({plugin: 'game-sopa_de_letras.js', command, user: m.sender, chat: m.chat, message: `[sopa ${vista}] ${e.message}`}); } catch {}
      }
    }
  };

  if (!s.partida) {
    if (modoPedido === null && arg && !/^\d/.test(arg)) {
      // Argumento desconocido sin partida: se trata como inicio normal.
    }
    s.userSP = num(m.sender);
    s.intentos = 3;
    s.partida = generarSopa(tradutor.texto2);
    const p = s.partida;
    await conn.reply(m.chat, `*@${num(m.sender)} ${tradutor.texto1}`, m, {mentions: [m.sender]});
    await m.reply(`${tradutor.texto3[0]}
${tradutor.texto3[1]} \`\`\`"${p.palabra}"\`\`\`
${tradutor.texto3[2]}

${tradutor.texto3[3]} _"${p.palabra.charAt(0)}"_ ${tradutor.texto3[4]} _"${p.palabra}"_ ${tradutor.texto3[5]} _${s.intentos}_ ${tradutor.texto3[6]}

${tradutor.texto3[7]}
❇️ \`\`\`${usedPrefix + command} 2 8\`\`\`
➡️ \`\`\`${tradutor.texto3[8]}\`\`\`    ⬇️ \`\`\`${tradutor.texto3[9]}\`\`\`

${instrucciones}`.trim());
    await enviarConFallback(modoPedido || 'widget');
    clearTimeout(s.timer);
    s.timer = setTimeout(async () => {
      if (!s.partida) return;
      await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto5}`, m, {mentions: [`${s.userSP}@s.whatsapp.net`]}).catch(() => {});
      s.timer = setTimeout(async () => {
        if (!s.partida) return;
        const q = s.partida;
        await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto6[0]} _"${q.palabra}"_ ${tradutor.texto6[1]} _${dirBonita(q.direccion)}_ ${tradutor.texto6[2]} _${q.fila}_ ${tradutor.texto6[3]} _${q.columna}_*`, m, {mentions: [`${s.userSP}@s.whatsapp.net`]}).catch(() => {});
        s.partida = null; s.userSP = null; s.intentos = 0;
      }, 60 * 1000);
    }, 2 * 60 * 1000);
    return;
  }

  if (s.userSP != num(m.sender)) {
    await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto4}`, m, {mentions: [`${s.userSP}@s.whatsapp.net`]});
    return;
  }

  // Cambiar de vista a mitad de partida no gasta intento.
  if (modoPedido) {
    await enviarConFallback(modoPedido);
    return;
  }

  const p = s.partida;
  const nums = arg.match(/\d+/g)?.map(Number) || [];
  const acierta = (nums.length >= 2 && nums[0] === p.fila && nums[1] === p.columna) ||
    (nums.length === 1 && String(nums[0]) === `${p.fila}${p.columna}`);
  const revelar = (t) => `${t[0]} _"${p.palabra}"_ ${t[1]} _${dirBonita(p.direccion)}_ ${t[2]} _${p.fila}_ ${t[3]} _${p.columna}_*`;
  const cerrar = () => { clearTimeout(s.timer); s.partida = null; s.userSP = null; s.intentos = 0; };

  if (acierta) {
    const diamante = p.palabra.length <= 4 ? 4 : p.palabra.length <= 8 ? 8 : p.palabra.length <= 11 ? 24 : 32;
    global.db.data.users[m.sender].limit += diamante;
    await m.reply(`\`\`\`${tradutor.texto7[0]} ${diamante} ${rpgshop.emoticon('limit')}!!\`\`\`\n\n${revelar(tradutor.texto7.slice(1))}`);
    cerrar();
    return;
  }

  s.intentos -= 1;
  if (s.intentos <= 0) {
    await m.reply(revelar(tradutor.texto8));
    cerrar();
    return;
  }
  await m.reply(`${tradutor.texto9[0]} _${s.intentos}_ ${tradutor.texto9[1]}${s.intentos === 1 ? `\n\n\`\`\`${tradutor.texto9[3]}\`\`\`\n${tradutor.texto9[4]} _${p.palabra}_ ${tradutor.texto9[5]} _"${dirBonita(p.direccion)}"_*` : `\n${tradutor.texto9[2]} \`\`\`${p.palabra}\`\`\``}`);
  await enviarConFallback(s.modo);
};

handler.command = /^(buscarpalabra|sopa|soup|wordsearch|wordfind|spdeletras|spletras|sppalabras|spalabras|spdepalabras)$/i;
handler.help = ['buscarpalabra', 'sopa', 'soup', 'wordsearch', 'wordfind', 'spdeletras', 'spletras', 'sppalabras', 'spalabras', 'spdepalabras'];
handler.tags = ['game'];
export default handler;
