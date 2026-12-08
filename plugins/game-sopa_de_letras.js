//CREADO POR @gata_dios
import fs from 'fs';

// Una partida POR CHAT: el estado vivía en variables de módulo y era una
// sola sopa para todo el bot, así que dos chats se pisaban (el segundo
// chat veía la partida del primero y no podía jugar). La clave es el JID
// del chat; cada entrada guarda lo que antes eran las variables sueltas.
const sopas = new Map();
const estadoSopa = (chat) => {
  if (!sopas.has(chat)) {
    sopas.set(chat, {fila: null, columna: null, sopaNube: null, sopaPalabra: null, sopaDir: null, userSP: null, cambioLetra: null, diamante: null, intentos: 0});
  }
  return sopas.get(chat);
};
// Número limpio para mostrar: quita el dominio y el sufijo LID (:5).
// Sin esto, un JID LID (5219833079450:5@lid) se muestra como @5219833079450:5.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];

let handler = async (m, { conn, text, usedPrefix, command }) => {
    const datas = global
    const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
    const tradutor = _translate.plugins.game_sopa_de_letras

    // Estado de la partida de ESTE chat (no del bot entero).
    const s = estadoSopa(m.chat);

    if (!s.userSP) {
        s.userSP = num(m.sender)
        await conn.reply(m.chat, `*@${num(m.sender)} ${tradutor.texto1}`, m, { mentions: [m.sender] })
    }

    async function generarSopaDeLetras() {
        const LADO = 16 // Si es alto o bajo, puede dar error, deja como esta
        let sopaDeLetras = new Array(LADO);

        for (let i = 0; i < LADO; i++) {
            sopaDeLetras[i] = new Array(LADO)
        }

        const PALABRAS = tradutor.texto2
        const PALABRA = PALABRAS[Math.floor(Math.random() * PALABRAS.length)]

        let filaInicial = Math.floor(Math.random() * LADO)
        let columnaInicial = Math.floor(Math.random() * LADO)
        const DIRECCIONES = ["horizontal", "vertical", "diagonalDerecha", "diagonalIzquierda"]
        const DIRECCION = DIRECCIONES[Math.floor(Math.random() * DIRECCIONES.length)]

        let palabraAgregada = false
        while (!palabraAgregada) {
            filaInicial = Math.floor(Math.random() * LADO)
            columnaInicial = Math.floor(Math.random() * LADO)

            // Algoritmo para garantizar la palabra 
            let palabraEntra = true;
            for (let i = 0; i < PALABRA.length; i++) {
                if (DIRECCION === "horizontal" && (columnaInicial + i >= LADO)) {
                    palabraEntra = false
                    break;
                } else if (DIRECCION === "vertical" && (filaInicial + i >= LADO)) {
                    palabraEntra = false
                    break;
                } else if (DIRECCION === "diagonalDerecha" && (filaInicial + i >= LADO || columnaInicial + i >= LADO)) {
                    palabraEntra = false
                    break;
                } else if (DIRECCION === "diagonalIzquierda" && (filaInicial + i >= LADO || columnaInicial - i < 0)) {
                    palabraEntra = false
                    break;
                }
            }

            // Si la palabra entra, agregar a la sopa de letras
            if (palabraEntra) {
                for (let i = 0; i < PALABRA.length; i++) {
                    if (DIRECCION === "horizontal") {
                        sopaDeLetras[filaInicial][columnaInicial + i] = PALABRA.charAt(i)
                    } else if (DIRECCION === "vertical") {
                        sopaDeLetras[filaInicial + i][columnaInicial] = PALABRA.charAt(i)
                    } else if (DIRECCION === "diagonalDerecha") {
                        sopaDeLetras[filaInicial + i][columnaInicial + i] = PALABRA.charAt(i)
                    } else {
                        sopaDeLetras[filaInicial + i][columnaInicial - i] = PALABRA.charAt(i)
                    }
                }
                palabraAgregada = true;
            }
        }

        // Diseño 
        const LETRAS_POSIBLES = "ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿⓀⓁⓜⓃⓄⓅⓆⓇⓈⓉⓊⓋⓌⓍⓎⓏ"
        const numerosUni = ["⓿", "❶", "❷", "❸", "❹", "❺", "❻", "❼", "❽", "❾", "❿", "⓫", "⓬", "⓭", "⓮", "⓯", "⓰", "⓱", "⓲", "⓳", "⓴"]
        let sopaDeLetrasConBordes = ""
        sopaDeLetrasConBordes += "     " + [...Array(LADO).keys()].map(num => numerosUni[num]).join(" ") + "\n"
        //sopaDeLetrasConBordes += "   *╭" + "┄".repeat(LADO) + '┄┄' + "╮*\n"

        for (let i = 0; i < LADO; i++) {
            let fila = numerosUni[i] + " "

            for (let j = 0; j < LADO; j++) {
                if (sopaDeLetras[i][j]) {
                    fila += sopaDeLetras[i][j] + " "
                } else {
                    let letraAleatoria = LETRAS_POSIBLES.charAt(Math.floor(Math.random() * LETRAS_POSIBLES.length))
                    fila += letraAleatoria + " "
                }
            }
            fila += ""
            sopaDeLetrasConBordes += fila + "\n"
        }
        //sopaDeLetrasConBordes += "   *╰" + "┄".repeat(LADO) + '┄┄' + "╮*"
        sopaDeLetrasConBordes = sopaDeLetrasConBordes.replace(/[a-zA-Z]/g, letra => LETRAS_POSIBLES[letra.charCodeAt() - 65] || letra)

        await m.reply(`${tradutor.texto3[0]}
${tradutor.texto3[1]} \`\`\`"${PALABRA}"\`\`\`
${tradutor.texto3[2]}

${tradutor.texto3[3]} _"${PALABRA.charAt(0)}"_ ${tradutor.texto3[4]} _"${PALABRA}"_ ${tradutor.texto3[5]} _${s.intentos}_ ${tradutor.texto3[6]}

${tradutor.texto3[7]}
❇️ \`\`\`${usedPrefix + command} 28\`\`\`
➡️ \`\`\`${tradutor.texto3[8]}\`\`\`    ⬇️ \`\`\`${tradutor.texto3[9]}\`\`\``.trim())
        await m.reply(`🔠 *${PALABRA.split("").join(" ")}* 🔠\n\n` + sopaDeLetrasConBordes.trimEnd())
        s.fila = filaInicial
        s.columna = columnaInicial
        s.sopaNube = sopaDeLetrasConBordes
        s.sopaPalabra = PALABRA
        s.sopaDir = DIRECCION.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, str => str.toUpperCase())
    }

    // Condiciones del juego
    s.cambioLetra = s.sopaDir
    let tagUser = s.userSP + '@s.whatsapp.net'
    if (s.userSP != num(m.sender)) {
        await conn.reply(m.chat, `*@${s.userSP} ${tradutor.texto4}`, m, { mentions: [tagUser] })
        return
    }
    if (s.intentos === 0) {
        s.intentos = 3
        generarSopaDeLetras()
        resetUserSP()

        async function resetUserSP() {
            await new Promise((resolve) => setTimeout(resolve, 2 * 60 * 1000)) // 2 min
            if (s.intentos !== 0) {
                await conn.reply(m.chat, `*@${num(m.sender)} ${tradutor.texto5}`, m, { mentions: [m.sender] })
            }
            await new Promise((resolve) => setTimeout(resolve, 3 * 60 * 1000)) // 3 min
            if (s.intentos !== 0) {
                await conn.reply(m.chat, `*@${num(m.sender)} ${tradutor.texto6[0]} _"${s.sopaPalabra}"_ ${tradutor.texto6[1]} _${s.sopaDir}_ ${tradutor.texto6[2]} _${s.fila}_ ${tradutor.texto6[2]} _${s.columna}_*`, m, { mentions: [m.sender] })
                s.fila = null, s.columna = null, s.sopaNube = null, s.sopaPalabra = null, s.sopaDir = null, s.userSP = null, s.cambioLetra = null
                s.intentos = 0
            }
        }
    } else {
        if (`${s.fila}${s.columna}` == text) {
            if (s.sopaPalabra.length <= 4) {
                s.diamante = 4
            } else if (s.sopaPalabra.length <= 8) {
                s.diamante = 8
            } else if (s.sopaPalabra.length <= 11) {
                s.diamante = 24
            } else {
                s.diamante = 32
            }
            global.db.data.users[m.sender].limit += s.diamante

            await m.reply(`\`\`\`${tradutor.texto7[0]} ${s.diamante} ${rpgshop.emoticon('limit')}!!\`\`\`\n\n${tradutor.texto7[1]} _"${s.sopaPalabra}"_ ${tradutor.texto7[2]} _${s.cambioLetra}_ ${tradutor.texto7[3]} _${s.fila}_ ${tradutor.texto7} _${s.columna}_*`)
            s.fila = null, s.columna = null, s.sopaNube = null, s.sopaPalabra = null, s.sopaDir = null, s.userSP = null, s.cambioLetra = null
            s.intentos = 0
            return
        } else {
            if (s.intentos === 1) {
                s.fila = null, s.columna = null, s.sopaNube = null, s.sopaPalabra = null, s.sopaDir = null, s.userSP = null, s.cambioLetra = null
                s.intentos = 0
                await m.reply(`${tradutor.texto8[0]} _"${s.sopaPalabra}"_ ${tradutor.texto8[1]} _${s.cambioLetra}_ ${tradutor.texto8[2]} _${s.fila}_ ${tradutor.texto8[2]} _${s.columna}_*`)
                return
            } else {
                s.intentos -= 1
                await m.reply(`${tradutor.texto9[0]} _${s.intentos}_ ${tradutor.texto9[1]}${s.intentos === 1 ? '' : `\n${tradutor.texto9[2]} \`\`\`${s.sopaPalabra}\`\`\``}\n\n${s.intentos === 1 ? `\`\`\`${tradutor.texto9[3]}\`\`\`\n${tradutor.texto9[4]} _${s.sopaPalabra}_ ${tradutor.texto9[5]} _"${s.cambioLetra}"_*\n\n` : ''}${s.sopaNube}`)
                return
            }
        }
    }
}

handler.command = /^(buscarpalabra|sopa|soup|wordsearch|wordfind|spdeletras|spletras|sppalabras|spalabras|spdepalabras)$/i
handler.help = ['buscarpalabra', 'sopa', 'soup', 'wordsearch', 'wordfind', 'spdeletras', 'spletras', 'sppalabras', 'spalabras', 'spdepalabras'];
handler.tags = ['game'];
export default handler
