import { WAMessageStubType, isPnUser, isLidUser, areJidsSameUser } from "baileys";
import { canonicalUserJid } from './lid.js';
import PhoneNumber from 'awesome-phonenumber';
import chalk from 'chalk';
import { watchFile } from 'fs';

const terminalImage = global.opts['img'] ? (await import('terminal-image')).default : '';
const urlRegex = (await import('url-regex-safe')).default({ strict: false });

// Define una longitud máxima para el mensaje
const MAX_MESSAGE_LENGTH = 400;

export default async function(m, conn = { user: {} }) {
  const _name = await conn.getName(m.sender);
  const sender = isPnUser(m.sender) ? PhoneNumber('+' + m.sender.replace('@s.whatsapp.net', '')).getNumber('international') + (_name ? ' ~' + _name : '') : m.sender + (_name ? ' ~' + _name : '');
  const chat = await conn.getName(m.chat);
  let img;
  try {
    if (global.opts['img']) {
      img = /sticker|image/gi.test(m.mtype) ? await terminalImage.buffer(await m.download()) : false;
    }
  } catch (e) {
    console.error(e);
  }
  const filesize = (m.msg ?
    m.msg.vcard ?
    m.msg.vcard.length :
    m.msg.fileLength ?
    m.msg.fileLength.low || m.msg.fileLength :
    m.msg.axolotlSenderKeyDistributionMessage ?
    m.msg.axolotlSenderKeyDistributionMessage.length :
    m.text ?
    m.text.length :
    0 :
    m.text ? m.text.length : 0) || 0;
  // LID opaco: buscar el registro con la clave canónica (teléfono si se
  // puede resolver, con el mapeo persistido) para no leer un registro
  // vacío ni romper al mostrar el nivel.
  const user = global.db.data.users[canonicalUserJid(conn, m.sender) || m.sender];
  // B2: conn.user.jid puede ser un LID (tras decodeJid): el replace de
  // '@s.whatsapp.net' no haría nada y PhoneNumber('+521...@lid') es
  // inválido. Solo se formatea como teléfono si es PN; si no, se
  // muestra el JID tal cual. El ?. evita el TypeError si jid es undefined.
  const me = isPnUser(conn.user?.jid) ? PhoneNumber('+' + String(conn.user.jid).replace('@s.whatsapp.net', '')).getNumber('international') : (conn.user?.jid || '');

  // Etiqueta del stub (p. ej. cambio de grupo, mensaje revocado): solo
  // vale si el enum la conoce. Un mensaje normal no tiene stubType (o
  // trae uno que el enum no conoce) y antes la línea '│📑' se imprimía
  // VACÍA en el panel por cada mensaje: si no hay etiqueta, la línea no
  // se imprime.
  const stubLabel = m.messageStubType ? (WAMessageStubType[m.messageStubType] || '') : '';
  const headerLines = [
    '▣────────────···',
    `│ ${chalk.redBright('%s')}`,
    `│⏰ㅤ${chalk.black(chalk.bgYellow('%s'))}`,
    ...(stubLabel ? [`│📑ㅤ${chalk.black(chalk.bgGreen('%s'))}`] : []),
    `│📊ㅤ${chalk.magenta('%s [%s %sB]')}`,
    `│📤ㅤ${chalk.green('%s')}`,
    `│📃ㅤ${chalk.yellow('%s%s')}`,
    `│📥ㅤ${chalk.green('%s')}`,
    `│💬ㅤ${chalk.black(chalk.bgYellow('%s'))}`,
    '▣────────────···',
  ];
  console.log(
    headerLines.join('\n').trim(),
    me + ' ~' + conn.user.name + `${areJidsSameUser(conn.user?.jid, global.conn?.user?.jid) ? '' : ' (Sub Bot)'}`,
    (m.messageTimestamp ? new Date(1000 * (m.messageTimestamp.low || m.messageTimestamp)) : new Date).toTimeString(),
    ...(stubLabel ? [stubLabel] : []),
    filesize,
    filesize === 0 ? 0 : (filesize / 1009 ** Math.floor(Math.log(filesize) / Math.log(1000))).toFixed(1),
    ['', ...'KMGTP'][Math.floor(Math.log(filesize) / Math.log(1000))] || '',
    sender,
    m ? m.exp : '?',
    user ? '|' + user.exp + '|' + user.limit : '',
    m.chat + (chat ? ' ~' + chat : ''),
    m.mtype ? m.mtype.replace(/message$/i, '').replace('audio', m.msg.ptt ? 'PTT' : 'audio').replace(/^./, (v) => v.toUpperCase()) : ''
  );

  if (img) console.log(img.trimEnd());

  if (typeof m.text === 'string' && m.text) {
    // Solo los comandos REALES se muestran en amarillo. Antes bastaba
    // con que el texto empezara con el prefijo (.dkjsjs salía amarillo
    // aunque dkjsjs no sea un comando). Ahora se comprueba que la
    // primera palabra tras el prefijo sea un comando registrado, con
    // la misma lógica que handler.js (prefijo + handler.command).
    const isCommand = isRealCommand(m.text.trim());

    // ¿La primera palabra tras el prefijo es un comando registrado?
    function isRealCommand(text) {
      const plugins = global.plugins || {};
      const defaultPrefix = global.prefix;
      // Un regex con 'g' guarda lastIndex y el siguiente test falla:
      // se usa una copia fresca sin 'g'.
      const freshRe = (re) => new RegExp(re.source, (re.flags || '').replace('g', ''));
      // ¿El comando (palabra) lo acepta el plugin? Igual que handler.js.
      const accepts = (plugin, command) => {
        const cmd = plugin.command;
        if (cmd instanceof RegExp) return freshRe(cmd).test(command);
        if (Array.isArray(cmd)) {
          return cmd.some((c) => c instanceof RegExp ? freshRe(c).test(command) : c === command);
        }
        if (typeof cmd === 'string') return cmd === command;
        return false;
      };
      // Prefijo de un plugin: RegExp, string o array (igual que handler.js).
      // Devuelve el prefijo usado, o null si no coincide al inicio.
      const prefixMatches = (prefix, text) => {
        if (prefix instanceof RegExp) {
          const match = freshRe(prefix).exec(text);
          // El prefijo debe empezar en el índice 0 y dejar texto detrás
          // (un customPrefix que se come todo el mensaje, como el número
          // de la respuesta de matemáticas, no es un comando).
          return match && match.index === 0 && match[0].length > 0 && match[0].length < text.length
            ? match[0]
            : null;
        }
        if (Array.isArray(prefix)) {
          for (const p of prefix) {
            const hit = prefixMatches(p, text);
            if (hit) return hit;
          }
          return null;
        }
        if (typeof prefix === 'string') {
          return text.startsWith(prefix) && prefix.length > 0 && prefix.length < text.length
            ? prefix
            : null;
        }
        return null;
      };
      for (const name in plugins) {
        const plugin = plugins[name];
        if (!plugin || plugin.disabled || !plugin.command) continue;
        const prefix = plugin.customPrefix ? plugin.customPrefix : defaultPrefix;
        if (!prefix) continue;
        const used = prefixMatches(prefix, text);
        if (!used) continue;
        const command = (text.slice(used.length).trim().split(' ').filter(Boolean)[0] || '').toLowerCase();
        if (accepts(plugin, command)) return true;
      }
      return false;
    }
    let log = m.text.replace(/\u200e+/g, '');
    
    let mdRegex = /(?<=(?:^|[\s\n])\S?)(?:([*_~`])(?!`)(.+?)\1|```((?:.|[\n\r])+?)```|`([^`]+?)`)(?=\S?(?:[\s\n]|$))/g;
    let mdFormat = (depth = 4) => (_, type, text, monospace) => {
      let types = {
        '_': 'italic',
        '*': 'bold',
        '~': 'strikethrough',
        '`': 'bgGray'
      };
      text = text || monospace;
      let formatted = !types[type] || depth < 1 ? text : chalk[types[type]](text.replace(/`/g, '').replace(mdRegex, mdFormat(depth - 1)));
      return formatted;
    };
    
    log = log.replace(mdRegex, mdFormat(4));
 
    if (log.length > MAX_MESSAGE_LENGTH) {
      log = log.substring(0, MAX_MESSAGE_LENGTH) + '\n' + chalk.blue('Character Limit Exceeded...');
    }  
    
    log = log.split('\n').map(line => {
      if (line.trim().startsWith('>')) {
        return chalk.bgGray.dim(line.replace(/^>/, '┃'));
      } else if (/^([1-9]|[1-9][0-9])\./.test(line.trim())) {
        return line.replace(/^(\d+)\./, (match, number) => {
          const padding = number.length === 1 ? '  ' : ' ';
          return padding + number + '.';
        });
      } else if (/^[-*]\s/.test(line.trim())) {
        return line.replace(/^[*-]/, '  •');
      }
      return line;
    }).join('\n');
    
    log = log.replace(urlRegex, (url, i, text) => {
      const end = url.length + i;
      return i === 0 || end === text.length || (/^\s$/.test(text[end]) && /^\s$/.test(text[i - 1])) ? chalk.blueBright(url) : url;
    });
    
    log = log.replace(mdRegex, mdFormat(4));

    const testi = await m.mentionedJid
    if (testi) {
      for (const user of testi) {
        const userString = typeof user === 'string' ? user : (user.jid || user.lid || user.id || '');
        if (userString) {
          const username = await conn.getName(userString);
          log = log.replace('@' + userString.split('@')[0], chalk.blueBright('@' + username));
        }
      }
    }

    console.log(isCommand ? chalk.yellow(log) : log);
  }

  if (m.messageStubParameters) {
    console.log(
      (await Promise.all(
        m.messageStubParameters.map(async (jid) => {
          try {
            if (!jid || typeof jid !== 'string') return '';
            const decodedJid = conn.decodeJid(jid);
            if (!decodedJid) return '';
            // getName es asíncrono: sin await imprimía [object Promise].
            const name = (await conn.getName(decodedJid)) || '';
            const phoneNumber = decodedJid.replace('@s.whatsapp.net', '');
            let formattedNumber = '';
            try {
              formattedNumber = PhoneNumber('+' + phoneNumber).getNumber('international') || phoneNumber;
            } catch {
              formattedNumber = phoneNumber;
            }
            return chalk.gray(formattedNumber + (name ? ' ~' + name : ''));
          } catch (error) {
            console.error('Error processing messageStubParameter:', error);
            return '';
          }
        })
      ))
        .filter(Boolean)
        .join(', ')
    );
  }

  if (/document/i.test(m.mtype)) console.log(`🗂️ ${m.msg.fileName || m.msg.displayName || 'Document'}`);
  else if (/ContactsArray/i.test(m.mtype)) console.log(`👨‍👩‍👧‍👦 ${' ' || ''}`);
  else if (/contact/i.test(m.mtype)) console.log(`👨 ${m.msg.displayName || ''}`);
  else if (/audio/i.test(m.mtype)) {
    // Sticker con sonido (audioStickerMessage, campo 134 del proto):
    // llega como FutureProofMessage y su audio vive anidado en
    // msg.message.stickerMessage.audioMessage — m.msg.seconds NO
    // existe y antes imprimía '🎵(AUDIO) NaN:NaN'. Un sticker con
    // sonido es un sticker (imagen) con audio: el emoji correcto es
    // 🖼️🎵, no solo 🎵. Y sin duración (audio normal sin seconds),
    // se muestra --:-- en vez de NaN:NaN.
    const isStickerAudio = /sticker/i.test(m.mtype);
    const nestedSeconds = m.msg?.message?.stickerMessage?.audioMessage?.seconds;
    const rawSeconds = isStickerAudio ? (nestedSeconds ?? m.msg?.seconds) : m.msg?.seconds;
    const seconds = Number(rawSeconds);
    const duration = Number.isFinite(seconds) && seconds >= 0
      ? `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
      : '--:--';
    const label = isStickerAudio ? '🖼️🎵ㅤ(STICKER+AUDIO)' : `${m.msg?.ptt ? '🎤ㅤ(PTT ' : '🎵ㅤ('}AUDIO)`;
    console.log(`${label} ${duration}`);
  }
}

const file = global.__filename(import.meta.url);
watchFile(file, () => {
  console.log(chalk.redBright('Update \'lib/print.js\''));
});
