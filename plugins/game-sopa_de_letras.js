//CREADO POR @gata_dios
// Mejora 2026-12-25: tablero tocable HTML (variante B verificada en vivo)
// como vista predeterminada, imagen fija sharp si el widget falla y texto
// con `.sopa texto`. El tablero de texto se rompía con el tamaño de letra
// del dispositivo. El widget reporta la victoria a brunosobrino.tech
// (sesión firmada por identidad número/JID/LID, tiempo del servidor) y
// el bot consulta y premia una sola vez; las coordenadas por chat
// quedan como fallback.
import fs from 'fs';
import {reportError} from '../src/libraries/errorReport.js';
import {generarSopa, sopaTexto, sopaHtml, enviarSopaWidget, sopaImagen} from '../src/libraries/sopa.js';
import {senderAliases, crearSesionSopa, estadoSesionSopa, reclamarSesionSopa, cerrarSesionSopa, buscarSesionSopa} from '../src/libraries/sopa-server.js';

// Una partida POR CHAT.
const sopas = new Map();
const estadoSopa = (chat) => {
  if (!sopas.has(chat)) sopas.set(chat, {intentos: 0, userSP: null, userForms: [], senderJid: null, partida: null, modo: 'widget', timer: null, poll: null, sesion: null, premiando: false});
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
  const instrucciones = `👆 *Cómo jugar:* toca el siguiente mensaje y *descarga/abre el archivo* aunque Meta lo marque como inseguro: es el juego de la sopa, no pasa nada. Ya abierto, *arrastra el dedo sobre la palabra*: al encontrarla se registra sola y el bot te premia aquí. Si no se registra, responde las coordenadas.

*Opciones:*
- \`\`\`${cmd} imagen\`\`\` — tablero como imagen
- \`\`\`${cmd} error imagen\`\`\` — si el widget da error, usa la imagen
- \`\`\`${cmd} texto\`\`\` — tablero en texto
- \`\`\`${cmd} estado\`\`\` — consultar si ya ganaste`;

  const enviarTablero = async (modo) => {
    const p = s.partida;
    if (modo === 'texto') return m.reply(sopaTexto(p));
    if (modo === 'imagen') {
      const img = await sopaImagen(p);
      return conn.sendMessage(m.chat, {image: img, caption: `🔠 *${p.palabra.split('').join(' ')}* 🔠`}, {quoted: m});
    }
    const seg = s.sesion?.expiresAt ? Math.max(0, Math.round((s.sesion.expiresAt - Date.now()) / 1000)) : 180;
    await enviarSopaWidget(conn, m.chat, sopaHtml(p, {sesion: s.sesion, segundos: seg}));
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

  const revelar = (t, p) => `${t[0]} _"${p.palabra}"_ ${t[1]} _${dirBonita(p.direccion)}_ ${t[2]} _${p.fila}_ ${t[3]} _${p.columna}_*`;
  const cerrar = () => {
    clearTimeout(s.timer);
    if (s.poll) clearInterval(s.poll);
    s.poll = null; s.partida = null; s.userSP = null; s.userForms = []; s.senderJid = null; s.intentos = 0; s.sesion = null; s.premiando = false;
  };
  const diamantes = (p) => p.palabra.length <= 4 ? 4 : p.palabra.length <= 8 ? 8 : p.palabra.length <= 11 ? 24 : 32;
  // Premio único: gana por widget (claim en servidor) o por coordenadas
  // (cierra la sesión para que no se pueda reclamar dos veces).
  const premiar = async (elapsedMs) => {
    if (!s.partida || s.premiando) return false;
    s.premiando = true;
    const p = s.partida;
    const diamante = diamantes(p);
    const user = global.db.data.users[s.senderJid] || global.db.data.users[m.sender];
    if (user) user.limit += diamante;
    const tiempo = elapsedMs != null ? `\n⏱️ Tiempo: *${Math.round(elapsedMs / 1000)}s* (servidor)` : '';
    await conn.reply(m.chat, `*@${s.userSP} \`\`\`${tradutor.texto7[0]} ${diamante} ${rpgshop.emoticon('limit')}!!\`\`\`${tiempo}\n\n${revelar(tradutor.texto7.slice(1), p)}`, m, {mentions: [s.senderJid || m.sender]}).catch(() => {});
    cerrar();
    return true;
  };
  // Consulta el servidor antes de avisar/fallar: si el widget ya
  // registró la victoria, premia y NO se envía el fallo falso. Busca
  // por id y, si eso no responde, por cualquier forma de identidad
  // (número/JID/LID). Con reintentos para el momento del timeout.
  const revisarServidor = async (reintentos = 1) => {
    const partida = s.partida;
    if (!partida || !s.sesion || s.premiando) return false;
    for (let i = 0; i < reintentos; i++) {
      if (s.partida !== partida || s.premiando) return false;
      let est = await estadoSesionSopa(s.sesion.id).catch(() => null);
      if (est?.status !== 'won') {
        for (const a of s.userForms) {
          const porAlias = await buscarSesionSopa(a).catch(() => null);
          if (porAlias?.ok && porAlias.id === s.sesion.id) { est = porAlias; break; }
        }
      }
      // Recuperación: si el servidor ya marcó claimed (claim anterior
      // sin premio local, p. ej. reinicio a mitad), premia igual: el
      // candado del servidor ya garantiza que no hay doble reclamo.
      if (est?.status === 'claimed') return premiar(est.elapsedMs);
      if (est?.status === 'won') {
        const claim = await reclamarSesionSopa(s.sesion.id).catch(() => null);
        if (claim?.claimed || claim?.alreadyClaimed) return premiar(claim.elapsedMs ?? est.elapsedMs);
      }
      if (!est?.ok && reintentos > 1 && i + 1 === reintentos) {
        // Sin identidad: solo el estado de la consulta, para Errores.
        try { reportError({plugin: 'game-sopa_de_letras.js', command, message: `[sopa estado] sin respuesta del servidor (status=${est?.status || 'null'})`}); } catch {}
      }
      if (i + 1 < reintentos) await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  };

  if (!s.partida) {
    if (modoPedido === null && arg && !/^\d/.test(arg)) {
      // Argumento desconocido sin partida: se trata como inicio normal.
    }
    s.userForms = senderAliases(conn, m);
    s.senderJid = m.sender;
    s.userSP = s.userForms.find((a) => a.endsWith('@s.whatsapp.net'))?.split('@')[0] || num(m.sender);
    s.intentos = 3;
    s.partida = generarSopa(tradutor.texto2);
    s.sesion = await crearSesionSopa(s.partida, s.userForms, 180).catch(() => null);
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
    if (s.sesion) {
      if (s.poll) clearInterval(s.poll);
      s.poll = setInterval(() => { revisarServidor().catch(() => {}); }, 3000);
    }
    // Revisión al minuto, antes del aviso de "queda un minuto" y
    // antes del fallo por tiempo: si ya ganó en el widget, se premia
    // y no sale ningún mensaje de fallo falso.
    const partidaActual = s.partida;
    clearTimeout(s.timer);
    s.timer = setTimeout(async () => {
      if (s.partida !== partidaActual) return;
      if (await revisarServidor()) return;
      s.timer = setTimeout(async () => {
        if (s.partida !== partidaActual) return;
        if (await revisarServidor(2)) return;
        await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto5}`, m, {mentions: [`${s.userSP}@s.whatsapp.net`]}).catch(() => {});
        s.timer = setTimeout(async () => {
          if (s.partida !== partidaActual) return;
          if (await revisarServidor(3)) return;
          if (s.partida !== partidaActual) return;
          const q = s.partida;
          await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto6[0]} _"${q.palabra}"_ ${tradutor.texto6[1]} _${dirBonita(q.direccion)}_ ${tradutor.texto6[2]} _${q.fila}_ ${tradutor.texto6[3]} _${q.columna}_*`, m, {mentions: [s.senderJid || `${s.userSP}@s.whatsapp.net`]}).catch(() => {});
          if (s.sesion) cerrarSesionSopa(s.sesion.id).catch(() => {});
          cerrar();
        }, 60 * 1000);
      }, 60 * 1000);
    }, 60 * 1000);
    return;
  }

  const formas = senderAliases(conn, m);
  const esDueno = formas.some((a) => s.userForms.includes(a));
  if (!esDueno) {
    await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto4}`, m, {mentions: [s.senderJid || `${s.userSP}@s.whatsapp.net`]});
    return;
  }

  // Consulta por cualquier forma (número/JID/LID): estado en servidor.
  if (/^(estado|verificar|check|status)$/.test(arg)) {
    if (await revisarServidor()) return;
    let est = s.sesion ? await estadoSesionSopa(s.sesion.id).catch(() => null) : null;
    if (!est?.ok) {
      for (const a of formas) {
        est = await buscarSesionSopa(a).catch(() => null);
        if (est?.ok) break;
      }
    }
    await m.reply(est?.ok
      ? `🔮 Estado de tu sopa: *${est.status}*${est.elapsedMs != null ? ` · ⏱️ ${Math.round(est.elapsedMs / 1000)}s` : ''}`
      : '🔮 Aún no hay victoria registrada. Encuentra la palabra en el widget o responde las coordenadas.');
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

  if (acierta) {
    if (s.sesion) cerrarSesionSopa(s.sesion.id).catch(() => {});
    await premiar(null);
    return;
  }

  s.intentos -= 1;
  if (s.intentos <= 0) {
    // Antes del fallo también: pudo haber ganado en el widget.
    if (await revisarServidor(2)) return;
    if (s.sesion) cerrarSesionSopa(s.sesion.id).catch(() => {});
    await m.reply(revelar(tradutor.texto8, p));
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
