/*
 * SerBot / JadiBot — convierte un número en un sub-bot del bot principal.
 *
 * Código original de Aiden_NotLogic (https://github.com/ferhacks),
 * creado para TheMystic-Bot-MD (https://github.com/BrunoSobrino/TheMystic-Bot-MD),
 * con parches de ReyEndymion (https://github.com/ReyEndymion)
 * y BrunoSobrino (https://github.com/BrunoSobrino).
 *
 * Versión limpia y actualizada para Baileys 7: sin obfuscar, sin
 * autoverificación remota, con los textos en src/languages/*.json
 * (clave plugins.mipilot_serbot) y las opciones de conexión iguales
 * a las del bot principal (main.js).
 */

import { DisconnectReason, fetchLatestBaileysVersion, jidNormalizedUser, makeCacheableSignalKeyStore, useMultiFileAuthState } from 'baileys';
import NodeCache from 'node-cache';
import P from 'pino';
import fs from 'fs';
import qrcode from 'qrcode';
import { makeWASocket } from '../src/libraries/simple.js';
import store from '../src/libraries/store.js';

if (!Array.isArray(global.conns)) global.conns = [];
if (!Array.isArray(global.dataconst)) global.dataconst = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let handler = async (m, { conn, args, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.mipilot_serbot;

  const settings = global.db.data.settings[conn.user.jid] || {};
  if (settings.modejadibot === false) throw tradutor.texto1;

  const parentw = conn;
  if (conn.user.jid !== global.conn.user.jid) {
    const phone = global.conn.user.jid.split('@')[0];
    return parentw.reply(m.chat, tradutor.texto2[0] + phone + tradutor.texto2[1] + usedPrefix + command + tradutor.texto2[2], m);
  }

  await startSubBot(m, parentw, { args, usedPrefix, command, tradutor });
};

async function startSubBot(m, parentw, { args, usedPrefix, command, tradutor }) {
  const who = m.mentionedJid?.[0] || (m.fromMe ? parentw.user.jid : m.sender);
  const uniqid = who.split('@')[0];

  // `.code` sin --code equivale a `.serbot --code`.
  if (command === 'code' && !args.some((a) => a?.includes('--code'))) args.unshift('--code');
  const useCode = args.some((a) => a?.includes('--code'));
  if (useCode) {
    args[0] = args[0]?.replace('--code', '').trim() || undefined;
    if (args[1]) args[1] = args[1].replace('--code', '').trim();
  }

  fs.mkdirSync(`./jadibts/${uniqid}`, { recursive: true });

  // Restaurar la sesión desde un token (.serbot <token base64>).
  if (args[0]) {
    try {
      const creds = JSON.parse(Buffer.from(args[0], 'base64').toString('utf-8'));
      fs.writeFileSync(`./jadibts/${uniqid}/creds.json`, JSON.stringify(creds, null, '\t'));
    } catch {
      return parentw.reply(m.chat, tradutor.texto7, m);
    }
  }

  // Baileys 7: sin la versión actual de WhatsApp Web la conexión falla
  // con 405/loggedOut (igual que en main.js).
  let version;
  for (let attempt = 1; attempt <= 2 && !version; attempt++) {
    try {
      version = (await fetchLatestBaileysVersion())?.version;
    } catch {
      if (attempt === 2) return parentw.reply(m.chat, tradutor.texto6, m);
      await sleep(2000);
    }
  }

  const { state, saveCreds } = await useMultiFileAuthState(`./jadibts/${uniqid}`);
  const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
  const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 });
  const connectionOptions = {
    printQRInTerminal: false,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, P({ level: 'silent' })),
    },
    logger: P({ level: 'silent' }),
    browser: useCode ? ['Ubuntu', 'Chrome', '20.0.04'] : ['TheMystic-Bot-MD', 'Safari', '2.0.0'],
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: true,
    syncFullHistory: false,
    getMessage: async (key) => {
      try {
        const jid = jidNormalizedUser(key.remoteJid);
        const msg = await store.loadMessage(jid, key.id);
        return msg?.message || '';
      } catch {
        return '';
      }
    },
    msgRetryCounterCache,
    msgRetryCounterMap: new Map(),
    userDevicesCache,
    defaultQueryTimeoutMs: undefined,
    keepAliveIntervalMs: 55000,
    maxIdleTimeMs: 60000,
    version,
  };

  let conn = makeWASocket(connectionOptions);
  conn.isInit = false;
  conn.uptime = Date.now();
  let isInit = true;
  let handlerModule = global.handler;

  const number = () => conn.user?.id?.split('@')[0];

  async function creloadHandler(restartConn) {
    try {
      const Handler = await import('../handler.js?update=' + Date.now()).catch(console.error);
      if (Handler && Object.keys(Handler).length) handlerModule = Handler;
    } catch (e) {
      console.error(e);
    }
    if (restartConn) {
      try { conn.ws.close(); } catch {}
      conn.ev.removeAllListeners();
      conn = makeWASocket(connectionOptions);
      conn.isInit = false;
      conn.uptime = Date.now();
      isInit = true;
      const n = number();
      if (n && global.dataconst[n]) global.dataconst[n]++;
    }
    if (!isInit) {
      store.bind(conn);
      conn.ev.off('messages.upsert', conn.handler);
      conn.ev.off('group-participants.update', conn.participantsUpdate);
      conn.ev.off('groups.update', conn.groupsUpdate);
      conn.ev.off('message.delete', conn.onDelete);
      conn.ev.off('call', conn.onCall);
      conn.ev.off('connection.update', conn.connectionUpdate);
      conn.ev.off('creds.update', conn.credsUpdate);
    }
    conn.handler = handlerModule.handler.bind(conn);
    conn.participantsUpdate = handlerModule.participantsUpdate.bind(conn);
    conn.groupsUpdate = handlerModule.groupsUpdate.bind(conn);
    conn.onDelete = handlerModule.deleteUpdate.bind(conn);
    conn.onCall = handlerModule.callUpdate.bind(conn);
    conn.connectionUpdate = connectionUpdate.bind(conn);
    conn.credsUpdate = saveCreds.bind(conn, true);
    conn.ev.on('messages.upsert', conn.handler);
    conn.ev.on('group-participants.update', conn.participantsUpdate);
    conn.ev.on('groups.update', conn.groupsUpdate);
    conn.ev.on('message.delete', conn.onDelete);
    conn.ev.on('call', conn.onCall);
    conn.ev.on('connection.update', conn.connectionUpdate);
    conn.ev.on('creds.update', conn.credsUpdate);
    conn.subreloadHandler = creloadHandler;
    isInit = false;
    return true;
  }

  async function connectionUpdate(update) {
    const { connection, lastDisconnect, isNewLogin, qr } = update;
    if (isNewLogin) conn.isInit = false;

    if (qr && !useCode) {
      await parentw.sendMessage(m.chat, {
        image: await qrcode.toBuffer(qr, { scale: 8 }),
        caption: tradutor.texto3 + tradutor.texto5,
      }, { quoted: m });
    }
    if (qr && useCode) {
      let senderNumber = m.sender.split('@')[0];
      // Los números de México necesitan el 1 después del 52 para el pairing.
      if (senderNumber.startsWith('52')) senderNumber = '52' + '1' + senderNumber.slice(2);
      const code = await conn.requestPairingCode(senderNumber);
      await parentw.sendMessage(m.chat, { text: tradutor.texto4 + tradutor.texto5 }, { quoted: m });
      await sleep(5000);
      await parentw.sendMessage(m.chat, { text: code }, { quoted: m });
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode;
      const retries = number() ? global.dataconst[number()] : undefined;
      if (conn.user && retries == 3) {
        return parentw.sendMessage(m.chat, { text: tradutor.texto8 }, { quoted: m });
      }
      if (statusCode == 405 || statusCode == 404) {
        try { fs.unlinkSync(`./jadibts/${uniqid}/creds.json`); } catch {}
        // Sin limpiar args[0] el reintento volvería a escribir el mismo
        // token inválido y caería en un bucle de 405.
        args[0] = undefined;
        return startSubBot(m, parentw, { args, usedPrefix, command, tradutor });
      }
      if (statusCode === DisconnectReason.badSession) {
        await parentw.sendMessage(m.chat, { text: tradutor.texto9 }, { quoted: m });
        fs.rmSync(`./jadibts/${uniqid}`, { recursive: true, force: true });
      } else if (statusCode === DisconnectReason.loggedOut) {
        await parentw.sendMessage(m.chat, { text: tradutor.texto14 }, { quoted: m });
        fs.rmSync(`./jadibts/${uniqid}`, { recursive: true, force: true });
      } else if (statusCode === DisconnectReason.connectionReplaced) {
        await parentw.sendMessage(m.chat, { text: tradutor.texto13 + usedPrefix + command }, { quoted: m });
      } else if (statusCode === DisconnectReason.restartRequired) {
        await creloadHandler(true).catch(console.error);
      } else if (statusCode === DisconnectReason.connectionClosed) {
        if (conn.fstop) {
          await parentw.sendMessage(m.chat, { text: tradutor.texto10 }, { quoted: m });
        } else {
          await parentw.sendMessage(m.chat, { text: tradutor.texto11[0] + (retries || 0) + tradutor.texto11[1] }, { quoted: m });
          await creloadHandler(true).catch(console.error);
        }
      } else if (statusCode === DisconnectReason.connectionLost || statusCode === DisconnectReason.timedOut) {
        const text = statusCode === DisconnectReason.timedOut ? tradutor.texto15 : tradutor.texto12;
        await parentw.sendMessage(m.chat, { text: text[0] + (retries || 0) + text[1] }, { quoted: m });
        await creloadHandler(true).catch(console.error);
      } else {
        await parentw.sendMessage(m.chat, { text: tradutor.texto16[0] + (statusCode || '') + tradutor.texto16[1] + (connection || '') + tradutor.texto16[2] }, { quoted: m });
      }
      const i = global.conns.indexOf(conn);
      if (i >= 0) global.conns.splice(i, 1);
      return;
    }

    if (global.db.data == null) loadDatabase();
    if (connection === 'open') {
      conn.isInit = true;
      global.conns.push(conn);
      await parentw.sendMessage(m.chat, { text: args[0] ? tradutor.texto17 : tradutor.texto18[0] + usedPrefix + command + tradutor.texto18[1] }, { quoted: m });
      if (number()) global.dataconst[number()] = 1;
      await parentw.sendMessage(m.chat, { text: tradutor.texto19 + usedPrefix + command }, { quoted: m });
      await creloadHandler(false).catch(console.error);
    }
  }

  // Limpia conexiones muertas cada minuto.
  setInterval(async () => {
    if (!conn.user) {
      try { conn.ws.close(); } catch {}
      conn.ev.removeAllListeners();
      const i = global.conns.indexOf(conn);
      if (i >= 0) global.conns.splice(i, 1);
    }
  }, 60000);

  await creloadHandler(false);
}

handler.help = ['jadibot', 'serbot', 'getcode', 'rentbot'];
handler.tags = ['jadibot'];
handler.command = /^(jadibot|serbot|getcode|rentbot|code)$/i;
handler.private = true;
export default handler;
