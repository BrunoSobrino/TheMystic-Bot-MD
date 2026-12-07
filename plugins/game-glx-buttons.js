// Companion de .glx: responde a los botones del juego.
// REESCRITURA SIN GRUPOS (2026-12-02): el perfil del jugador ya no vive
// en global.db, se lee desde su JSON en ./src/assets/glx/data/jugadores/.
import fs from 'fs';
import { generateWAMessageFromContent } from 'baileys';
import { supportsButtons } from '../src/libraries/device-detect.js';

const GLX_JUGADORES_DIR = './src/assets/glx/data/jugadores';

// Plantilla del jugador (igual que `gameGalaxy` en constants.js), por si
// el jugador todavía no tiene su JSON.
const JUGADOR_TEMPLATE = {
  status: false,
  notificacao: { recebidas: [] },
  perfil: {
    xp: 112,
    nivel: { nome: 'Iniciante', id: 0, proximoNivel: 1 },
    poder: 500,
    minerando: false,
    nome: null,
    username: null,
    id: null,
    idioma: 'pt-br',
    casa: {
      id: null,
      planeta: null,
      idpelonome: 'terra',
      colonia: { id: 1, nome: null, habitante: false, posicao: { x: 0, y: 0 } }
    },
    carteira: { currency: 'BRL', saldo: 1500 },
    localizacao: {
      status: false,
      nomeplaneta: null,
      id: null,
      idpelonome: null,
      viajando: false,
      posicao: { x: 0, y: 0 }
    },
    nave: { status: false, id: null, nome: null, velocidade: null, poder: null, valor: null },
    bolsa: {
      itens: { madeira: 1, ferro: 1, diamante: 1, esmeralda: 2, carvao: 1, ouro: 1, quartzo: 1 },
      naves: { status: false, compradas: [] }
    },
    ataque: {
      data: { hora: 0, contagem: 0 },
      sendoAtacado: { status: false, atacante: null },
      forcaAtaque: { ataque: 10 }
    },
    defesa: { forca: 200, ataque: 30 }
  }
};

function sanearNombreArchivo(id) {
  return String(id ?? '').replace(/[^A-Za-z0-9]/g, '_');
}

// Dígitos canónicos del jugador (igual que num() en game-glx.js).
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];

// JID canónico del jugador: el teléfono si se conoce el mapeo LID→PN,
// si no el JID decodificado (sin :N).
const canonJid = (conn, jid) => {
  try { return conn?.resolveUser?.(jid)?.jid || conn?.decodeJid?.(jid) || jid; } catch { return jid; }
};

// El archivo del jugador se llama con los dígitos canónicos: la misma
// persona es un solo archivo juegue como LID o como teléfono (M16).
function rutaJugador(sender) {
  return `${GLX_JUGADORES_DIR}/${sanearNombreArchivo(num(sender))}.json`;
}
// Rutas viejas (archivo llamado con el JID completo, PN o LID) que se
// siguen leyendo para no perder el progreso existente.
function rutasJugadorCandidatas(id) {
  const rutas = [rutaJugador(id)];
  const formas = [id];
  if (String(id ?? '').endsWith('@s.whatsapp.net')) formas.push(String(id).replace('@s.whatsapp.net', '@lid'));
  if (String(id ?? '').endsWith('@lid')) formas.push(String(id).replace('@lid', '@s.whatsapp.net'));
  for (const f of formas) {
    const legacy = `${GLX_JUGADORES_DIR}/${sanearNombreArchivo(f)}.json`;
    if (!rutas.includes(legacy)) rutas.push(legacy);
  }
  return rutas;
}

// Lee el JSON del jugador; si no existe, devuelve la plantilla.
function cargarJugador(sender) {
  for (const path of rutasJugadorCandidatas(sender)) {
    try {
      const data = JSON.parse(fs.readFileSync(path, 'utf8'));
      if (data && typeof data === 'object' && data.perfil) return data;
    } catch {}
  }
  return JSON.parse(JSON.stringify(JUGADOR_TEMPLATE));
}

export async function before(m, { conn }) {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_glx_buttons

    const usedPrefix = '.'
    // El toque llega como buttonsResponseMessage (botones viejos) o como
    // interactiveResponseMessage (botones quick_reply nuevos).
    let selectedId = m?.msg?.selectedButtonId
    if (!selectedId) {
        try {
            selectedId = JSON.parse(m?.msg?.nativeFlowResponseMessage?.paramsJson || '{}')?.id
        } catch {}
    }
    // Texto plano (iOS/Web): el usuario responde con el ID del botón
    // que se le mostró (glx_start_game, glx_help, glx_play, glx_status).
    if (!selectedId && typeof m?.text === 'string') {
        const t = m.text.trim();
        if (['glx_start_game', 'glx_help', 'glx_play', 'glx_status'].includes(t)) selectedId = t;
    }



    // El perfil se lee por la clave canónica del jugador (dígitos del JID
    // resuelto): con m.sender crudo, el mismo jugador tenía un JSON por
    // forma de JID y el progreso se partía (M16).
    let data = cargarJugador(canonJid(conn, m.sender))



    switch (selectedId) {
        case 'glx_start_game':
        case 'glx_help':
        case 'glx_play':
        case 'glx_status': {
            // Texto plano para iOS/Web/escritorio (los botones no se
            // ven): el mismo menú como texto, con la opción escrita.
            const menuText = `${tradutor.texto1[0]}${m.pushName}${tradutor.texto1[1]}${data.perfil.carteira.currency}${tradutor.texto1[2]}${usedPrefix}${tradutor.texto1[3]}${usedPrefix}${tradutor.texto1[4]}${usedPrefix}${tradutor.texto1[5]}${usedPrefix}${tradutor.texto1[6]}${usedPrefix}${tradutor.texto1[7]}${usedPrefix}${tradutor.texto1[8]}${usedPrefix}${tradutor.texto1[9]}${usedPrefix}${tradutor.texto1[10]}${usedPrefix}${tradutor.texto1[11]}${usedPrefix}${tradutor.texto1[12]}${usedPrefix}${tradutor.texto1[13]}${usedPrefix}${tradutor.texto1[14]}${usedPrefix}${tradutor.texto1[15]}`;
            if (!supportsButtons(m)) {
                await conn.sendMessage(m.sender, { text: `${menuText}\n\n${tradutor.texto3}\n\n\u2022 ${tradutor.texto2} \u2014 responde con glx_start_game` });
                break;
            }
            // buttonsMessage está descontinuado: se responde con
            // interactiveMessage (quick_reply), mismo patrón que search-yts.
            const msg = generateWAMessageFromContent(m.sender, {
                viewOnceMessage: {
                    message: {
                        interactiveMessage: {
                            body: { text: menuText },
                            footer: { text: tradutor.texto3 },
                            header: { hasMediaAttachment: false },
                            nativeFlowMessage: {
                                buttons: [
                                    { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: tradutor.texto2, id: 'glx_start_game' }) },
                                ],
                                messageParamsJson: '',
                            },
                        },
                    },
                },
            }, { userJid: conn.user.id });
            // Sin nodo `biz`: la nota de Meta va solo en la bienvenida de main.js.
            await conn.relayMessage(m.sender, msg.message, { messageId: msg.key.id });
            break
        }
    }


}
