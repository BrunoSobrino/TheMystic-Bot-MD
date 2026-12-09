import { jidNormalizedUser, areJidsSameUser } from "baileys";
import { smsg } from './src/libraries/simple.js';
import { canonicalUserJid, phoneOf, sameUserJid, learnLidMappingFromMessage, ensureLidMapping, lidMap } from './src/libraries/lid.js';
import { canLevelUp, findLevel } from './src/libraries/levelling.js';
import { format } from 'util';
import { expMessageMultiplier, bumpMissionCounter } from './src/libraries/guild.js';
import { fileURLToPath } from 'url';
import path, { join } from 'path';
import { unwatchFile, watchFile } from 'fs';
import fs from 'fs';
import chalk from 'chalk';
import mddd5 from 'md5';
import ws from 'ws';
import { chats, setttings, dick, gameGalaxy, akiSettings } from "./constants.js";
// Fase 5: regen de salud e impulso de EXP (import aparte, lejos de
// la línea de Fase 4, para que el merge no solape los imports).
import { regenHealth, expBoostMultiplier } from './src/libraries/guild.js';
let mconn;

/**
 * @type {import("baileys")}
 */
const { proto } = await import("baileys");
const isNumber = (x) => typeof x === 'number' && !isNaN(x);
const delay = (ms) => isNumber(ms) && new Promise((resolve) => setTimeout(function () {
  clearTimeout(this);
  resolve();
}, ms));

/**
 * Handle messages upsert
 * @param {import("baileys").BaileysEventMap<unknown>['messages.upsert']} groupsUpdate
 */
// Baileys 7 / LID: un mismo usuario puede llegar como PN (...@s.whatsapp.net)
// o como LID (...@lid). Estas ayudas comparan ambas formas normalizadas.
const participantMatches = (u, jid, conn) => {
  // LID: comparar por número primero (areJidsSameUser iguala @lid con
  // @s.whatsapp.net por los dígitos, jidNormalizedUser no). Sin esto, un
  // admin que solo trae LID en el metadata (sin phoneNumber, caché fría)
  // no era reconocido como admin cuando el remitente llegaba como PN.
  if ([u?.id, u?.phoneNumber, u?.lid].filter(Boolean)
    .some((x) => areJidsSameUser(x, jid))) return true;
  const target = jidNormalizedUser(jid || '');
  if (!target) return false;
  const ids = [u?.id, u?.phoneNumber, u?.lid].filter(Boolean)
    .map((x) => jidNormalizedUser(x));
  if (ids.includes(target)) return true;
  // El metadata a veces trae solo el LID (sin phoneNumber) y el
  // remitente ya llega como PN (o al revés): resolver por el mapeo
  // LID<->PN de la conexión, que es lo único que une ambas formas.
  const resolved = conn?.resolveUser?.(target) || {};
  const alt = [resolved.jid, resolved.lid, resolved.id, resolved.pn]
    .filter(Boolean).map((x) => jidNormalizedUser(x));
  return alt.some((x) => ids.includes(x));
};
const botIdentities = (conn) => [conn?.user?.id, conn?.user?.lid, conn?.user?.jid]
  .filter(Boolean).map((j) => jidNormalizedUser(j));
const botIs = (conn, jid) => {
  const target = jidNormalizedUser(jid || '');
  if (botIdentities(conn).includes(target)) return true;
  // Comparar también por número: el primario se guarda con el JID LID de
  // la mención (5219833079450:5@lid) y el user.jid del bot puede ser el de
  // teléfono; jidNormalizedUser no los iguala porque el dominio difiere
  // (@lid vs @s.whatsapp.net). Si además conn.user.lid no está puesto y
  // resolveUser no tiene el mapeo, botIs devolvía false y el chequeo de
  // primario fallaba en abierto: ambos bots respondían tras reiniciar.
  if (botIdentities(conn).some((x) => areJidsSameUser(x, jid))) return true;
  const resolved = conn?.resolveUser?.(target) || {};
  return [resolved.jid, resolved.lid].filter(Boolean)
    .some((x) => botIdentities(conn).includes(jidNormalizedUser(x)));
};

// Valor efectivo de un ajuste para un bot: el propio del bot si está
// puesto en la base de datos, si no el global (opts, que pone .enable
// o --self). Así los ajustes son por bot y el global solo es el valor
// inicial. `conn` es el bot que recibe el mensaje.
const botSetting = (conn, key) => {
  const v = global.db.data?.settings?.[conn?.user?.id]?.[key];
  return v !== undefined ? v : opts?.[key];
};

export async function handler(chatUpdate) {
  this.msgqueque = this.msgqueque || [];
  this.uptime = this.uptime || Date.now();
  if (!chatUpdate) {
    return;
  }
  this.pushMessage(chatUpdate.messages).catch(console.error);
  let m = chatUpdate.messages[chatUpdate.messages.length - 1];
  if (!m) {
    return;
  }
  if (global.db.data == null) await global.loadDatabase();

  /* ------------------------------------------------*/
  // senderJid se declara aquí (ámbito de función) porque también se usa
  // en el bloque finally (XP); si se declarara con const dentro del try,
  // el finally no lo vería (ReferenceError). Se asigna tras smsg().
  let senderJid;
  // limitEnabled igual: el aviso de nivel del finally solo se manda si el
  // cobro de límite está activado (.limit on); con el límite desactivado
  // (default) el aviso no se envía. Se asigna dentro del try.
  let limitEnabled = false;
  try {
    m = smsg(this, m) || m;
    if (!m) {
      return;
    }
    // LID opaco: el registro real del usuario está bajo su teléfono,
    // pero m.sender es un getter que puede devolver el LID o el
    // teléfono según la caché, y si cambia entre la creación del
    // registro y la comprobación de nivel, `_user` llega undefined
    // y el handler se rompe al leer `.level` (error con `.play`).
    // Se aprende el mapeo LID -> teléfono de este mensaje (queda
    // persistido en la DB) y se calcula UNA clave canónica estable
    // (senderJid) para el registro del usuario en toda esta
    // ejecución, en vez de llamar a m.sender en cada punto.
    try { learnLidMappingFromMessage(this, m); } catch {}
    // LID opaco sin mapeo: buscar el teléfono en el servidor (USYNC,
    // fire-and-forget) y persistirlo. En privado los mensajes no traen
    // LID + teléfono juntos, así que el mapeo nunca se aprendía solo y
    // `canonicalUserJid` resolvía a una clave distinta por mensaje
    // (registro partido: `.work` acreditaba al teléfono y `.levelup`
    // leía un registro vacío bajo el LID).
    try { ensureLidMapping(this, m.sender); } catch {}
    senderJid = canonicalUserJid(this, m.sender) || m.sender;
    // Congelar el remitente para todo el despacho: `m.sender` es un getter
    // vivo (simple.js) que re-resuelve el LID en cada acceso; si el mapeo
    // se aprende entre medias (el getPNForLID del key store durante el
    // await de groupMetadata), el getter devuelve el teléfono y los
    // plugins leen users[teléfono] (undefined) aunque el registro se creó
    // bajo senderJid (TypeError al leer .language/.level/.banned).
    // Al fijarlo como propiedad propia, todo el despacho usa la misma
    // clave que el handler. No se puede asignar directo: el getter no
    // tiene setter.
    try { Object.defineProperty(m, 'sender', { value: senderJid, enumerable: true, configurable: true, writable: true }); } catch {}
    global.mconn = m
    mconn = m
    m.exp = 0;
    m.money = false;
    m.limit = false;
    try {
      // LID (Baileys 7): el mismo usuario llega como LID (...@lid) o como
      // teléfono (...@s.whatsapp.net) según el mapeo LID<->PN esté o no en
      // caché, y la DB se partía en dos registros por persona (XP, nivel,
      // idioma, premium y cooldowns partidos; .daily/.cofre/.work y el bono
      // de .verificar se podían cobrar dos veces).
      // La migración vieja nunca disparaba: buscaba users[rawSender] con
      // el JID CRUDO (521...:5@lid, con sufijo de dispositivo), pero las
      // claves se crean desde m.sender, que ya viene decodificado
      // (521...@lid, sin :N). Y cuando ya existían ambas entradas no las
      // fusionaba. Ahora se canoniza con decodeJid/canonicalUserJid y se
      // FUSIONAN todas las entradas del mismo usuario en la clave de
      // m.sender (la que usa el resto del handler; m.sender es un getter
      // sin setter en simple.js, así que no se puede reasignar).
      // Se benefician todos los plugins que leen users[m.sender] o
      // users[who] por clave exacta: banuser, warn/unwarn, transfer,
      // rob/crime, afk, balance, verificar/myns/unreg, antitoxic, etc.
      const usersDb = global.db.data.users;
      const rawSender = this.decodeJid?.(m.key?.participant || m.key?.remoteJid || '') || '';
      const senderForms = [rawSender, m.sender, senderJid].filter(Boolean);
      // Cualquier otra clave de la DB que sea el mismo usuario (otra forma
      // del JID) se fusiona en la entrada de m.sender y se borra.
      // Además de `sameUserJid` (dígitos), fusionar por el mapeo LID ->
      // teléfono persistido: un LID opaco nunca iguala a su teléfono por
      // dígitos, así que sin esto el registro vacío bajo el LID nunca se
      // fusionaba en el real (que está bajo el teléfono).
      const map = lidMap();
      const dupKeys = Object.keys(usersDb).filter((k) =>
        k !== senderJid && (senderForms.some((s) => sameUserJid(k, s)) ||
          map[k] === senderJid || map[senderJid] === k));
      if (dupKeys.length) {
        if (typeof usersDb[senderJid] !== 'object' || usersDb[senderJid] === null) usersDb[senderJid] = {};
        const target = usersDb[senderJid];
        for (const k of dupKeys) {
          const src = usersDb[k] || {};
          for (const f of ['exp', 'money', 'limit']) {
            if (typeof src[f] === 'number') target[f] = (typeof target[f] === 'number' ? target[f] : 0) + src[f];
          }
          // registered/premiumTime: conservar si alguno de los dos lo tiene.
          if (src.registered && !target.registered) target.registered = src.registered;
          if (src.premiumTime && !target.premiumTime) target.premiumTime = src.premiumTime;
          // Resto de campos: conservar los no vacíos del registro viejo.
          for (const key of Object.keys(src)) {
            const tv = target[key];
            const sv = src[key];
            if ((tv === undefined || tv === null || tv === '' || tv === false) && sv !== undefined && sv !== null && sv !== '' && sv !== false) target[key] = sv;
          }
          delete usersDb[k];
        }
      }
      // TODO: use loop to insert data instead of this
      // El registro se lee DESPUÉS de crearlo: antes `user` quedaba
      // undefined en el primer mensaje y el bucle de defaults no corría.
      if (typeof global.db.data.users[senderJid] !== 'object' || global.db.data.users[senderJid] === null) {
        global.db.data.users[senderJid] = {};
      }
      const user = global.db.data.users[senderJid];
      if (user) {
        // im gona cook this
        // why the fuck nobody put the code like this in 3 years??????
        // credit to mystic or skidy89
        
      for (const dicks in dick) {
          user.name = m.name
        if (user[dicks] === undefined || !user.hasOwnProperty(dicks)) {
          user[dicks] = dick[dicks] // god pls forgive me
        }
      }
      // Fase 1: `premiumTime` manda y `user.premium` se deriva de él
      // (timestamp en ms; 0 = nunca fue premium). Antes había dos
      // flags que podían contradecirse: `.daily`/`.mine2` leen
      // `user.premium` y el handler/`isPrems` leía `premiumTime`.
      user.premium = (user.premiumTime || 0) > Date.now();
      // Fase 5: regeneración pasiva de salud (+10/hora, tope 100).
      // Corre en cada mensaje, así `.heal` y `.adventure` ya leen la
      // salud regenerada sin tocar esos plugins. La primera vez solo
      // inicializa el reloj (sin regen retroactivo) para no curar de
      // golpe a usuarios viejos. A prueba de fallos: nunca rompe el
      // handler si el registro viene raro.
      try { regenHealth(user); } catch {}
      }
      if (typeof global.db.data.users[senderJid].akinator !== 'object' || global.db.data.users[senderJid].akinator === null) {
        global.db.data.users[senderJid].akinator = {};
      }
      const akinator = global.db.data.users[senderJid].akinator;
      if (akinator) {
                for (const aki in akiSettings) {
          if (akinator[aki] === undefined || !akinator.hasOwnProperty(aki)) {
            akinator[aki] = akiSettings[aki] ?? {};
          }
        }
      }
      if (typeof global.db.data.users[senderJid].gameglx !== 'object' || global.db.data.users[senderJid].gameglx === null) {
        global.db.data.users[senderJid].gameglx = {}
      }
      let gameglx = global.db.data.users[senderJid].gameglx
      if (gameglx) {
        
        for (const game in gameGalaxy) {
          if (gameglx[game] === undefined || !gameglx.hasOwnProperty(game)) {
            gameglx[game] = gameGalaxy[game] ?? {} // ctrl + v moment 
          }
        }
      }


      if (typeof global.db.data.chats[m.chat] !== 'object' || global.db.data.chats[m.chat] === null) {
        global.db.data.chats[m.chat] = {};
      }
      const chat = global.db.data.chats[m.chat];
      if (chat) {
        
      
        for (const chatss in chats) {
          if (chat[chatss] === undefined || !chat.hasOwnProperty(chatss)) {
            chat[chatss] = chats[chatss] ?? {}// ctrl + v moment
          }
        }
      }
      if (typeof global.db.data.settings[this.user?.id] !== 'object' || global.db.data.settings[this.user?.id] === null) global.db.data.settings[this.user?.id] = {};
      const settings = global.db.data.settings[this.user?.id];
      if (settings) {
       
        // Se itera sobre los defaults (setttings), no sobre el objeto del
        // usuario: antes se recorría `settings` (vacío al crear) y los
        // valores por defecto nunca se aplicaban.
        for (const setting in setttings) {
          if (settings[setting] === undefined || !settings.hasOwnProperty(setting)) {
            settings[setting] = setttings[setting] ?? {} // ctrl + v moment
          }
        }
      }
    } catch (e) {
      console.error(e);
    }

    const idioma = global.db.data.users[senderJid]?.language || global.defaultLenguaje; // is null? np the operator ?? fix that (i hope)
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
    const tradutor = _translate.handler.handler

    if (botSetting(this, 'nyimak')) {
      return;
    }
    // Modo self: el propio de este bot si está puesto, si no el global
    // (--self / .enable public). Igual para pconly, gconly y swonly:
    // cada bot tiene sus propios ajustes y el global solo es el valor
    // inicial.
    if (!m.fromMe && botSetting(this, 'self')) {
      return;
    }
    if (botSetting(this, 'pconly') && m.chat.endsWith('g.us')) {
      return;
    }
    if (botSetting(this, 'gconly') && !m.chat.endsWith('g.us')) {
      return;
    }
    if (botSetting(this, 'swonly') && m.chat !== 'status@broadcast') {
      return;
    }
    if (typeof m.text !== 'string') {
      m.text = '';
    }
    // LID: el remitente puede venir como PN o como LID; se comparan ambas
    // formas resueltas del número del owner/mod contra m.sender.
    // Además Baileys 7 trae el número real en la clave del mensaje
    // (participantAlt en grupos, remoteJidAlt en privado) cuando el remitente
    // viene enmascarado como LID: sin eso, un owner con el mapeo LID todavía
    // frío no es reconocido y el bot le contesta que no es owner.
    const resolvedIdentity = (number) => this.resolveUser(number + '@s.whatsapp.net') || {};
    const senderIds = new Set(
      [m.sender, m.key?.participantAlt, m.key?.remoteJidAlt]
        .filter(Boolean).map((j) => jidNormalizedUser(j)),
    );
    const senderResolved = this.resolveUser?.(m.sender) || {};
    if (senderResolved.jid) senderIds.add(jidNormalizedUser(senderResolved.jid));
    if (senderResolved.lid) senderIds.add(jidNormalizedUser(senderResolved.lid));
    const identityMatches = (resolved) =>
      [resolved.jid, resolved.lid].filter(Boolean)
        .some((x) => senderIds.has(jidNormalizedUser(x)));
    const isROwner = global.owner.map(([number]) => number)
      .some((num) => {
        const resolved = resolvedIdentity(num);
        return [num + '@s.whatsapp.net', resolved.jid, resolved.lid]
          .filter(Boolean).some((x) => senderIds.has(jidNormalizedUser(x)))
          // Fallback por número: con la caché LID fría y sin *Alt, el
          // remitente llega como LID (521...:5@lid) y ninguna de las
          // formas de arriba casa con el PN del owner. areJidsSameUser
          // iguala por los dígitos; phoneOf cubre el mismo caso aunque
          // el LID traiga sufijo. Con un LID opaco (p. ej. el de Bruno,
          // 1192804525580827@lid) los dígitos no son su teléfono, así
          // que no hay falso positivo.
          || areJidsSameUser(m.sender, num + '@s.whatsapp.net')
          || phoneOf(m.sender) === String(num).replace(/[^0-9]/g, '');
      }) || m.fromMe;
    const isOwner = isROwner || m.fromMe;
    const isMods = isOwner || global.mods
      .some((num) => identityMatches(resolvedIdentity(num))
        || areJidsSameUser(m.sender, num + '@s.whatsapp.net')
        || phoneOf(m.sender) === String(num).replace(/[^0-9]/g, ''));
    const isPrems = isROwner || isOwner || isMods || (global.db.data.users[senderJid]?.premiumTime || 0) > Date.now(); // || global.db.data.users[m.sender].premium = 'true'.replace(/[^0-9]/g, '').replace(/[^0-9]/g, '')

    if (opts['queque'] && m.text && !(isMods || isPrems)) {
      const queque = this.msgqueque; const time = 1000 * 5;
      const previousID = queque[queque.length - 1];
      queque.push(m.id || m.key.id);
      setInterval(async function () {
        if (queque.indexOf(previousID) === -1) clearInterval(this);
        await delay(time);
      }, time);
    }

    // LID: m.sender puede llegar como PN (...@s.whatsapp.net) mientras
    // this.user.lid es ...@lid; la igualdad con jidNormalizedUser nunca
    // casaba y un mensaje propio del bot se procesaba como ajeno.
    if (m.isBaileys || isBaileysFail && m?.sender && areJidsSameUser(m.sender, this.user?.lid || '')) {
      return;
    }

    // Fase 4: multiplicador de EXP por mensaje según el nivel (rango
    // del gremio; src/libraries/guild.js). Solo aplica al EXP por
    // mensaje, no al EXP por comando (+17) ni a recompensas de juegos.
    m.exp += Math.ceil(Math.random() * 10 * expMessageMultiplier(global.db.data.users[senderJid]?.level || 0));

    // Fase 4: misiones del gremio — contar el mensaje de hoy (misión 1).
    // Solo mensajes del usuario, no los del propio bot. El helper
    // reinicia los contadores si cambió el día.
    if (!m.fromMe) {
      try { bumpMissionCounter(global.db.data.users[senderJid], 'missionsMsg'); } catch {}
    }

    // Fase 3: interruptor GLOBAL del cobro de límite (.limit on/off, solo
    // owner; default false). Vive en settings[bot].limitEnabled (DB, se
    // rellena desde `setttings` en constants.js) y se lee con botSetting,
    // como el resto de ajustes del bot. Con el interruptor apagado nada
    // cobra (como hoy); encendido, los comandos con `handler.limit`
    // descuentan 1 💎 por uso. La única exención es owner/rowner
    // (isOwner ya incluye a isROwner): los premium SÍ pagan.
    // (Declarado en ámbito de función, junto a senderJid: el aviso de
    // nivel del finally también lo lee.)
    try { limitEnabled = botSetting(this, 'limitEnabled') === true; } catch {}

    let usedPrefix;
    const _user = global.db.data && global.db.data.users && global.db.data.users[senderJid];
    //const groupMetadata = m.isGroup ? { ...(conn.chats[m.chat]?.metadata || await this.groupMetadata(m.chat).catch(_ => null) || {}), ...(((conn.chats[m.chat]?.metadata || await this.groupMetadata(m.chat).catch(_ => null) || {}).participants) && { participants: ((conn.chats[m.chat]?.metadata || await this.groupMetadata(m.chat).catch(_ => null) || {}).participants || []).map(p => ({ ...p, id: p.jid, jid: p.jid, lid: p.lid })) }) } : {};
    const groupMetadata = (m.isGroup ? ((conn.chats[m.chat] || {}).metadata || await this.groupMetadata(m.chat).catch((_) => null)) : {}) || {};
    //const participants = ((m.isGroup ? groupMetadata.participants : []) || []).map(participant => ({ id: participant.jid, jid: participant.jid, lid: participant.lid, admin: participant.admin }));
    const participants = (m.isGroup ? groupMetadata.participants : []) || [];
    const user = (m.isGroup ? participants.find((u) => participantMatches(u, m.sender, this)) : {}) || {}; // User Data
    const bot = (m.isGroup ? participants.find((u) => participantMatches(u, this.user?.id || this.user?.lid || '', this)) : {}) || {}; // Your Data
    const isRAdmin = user?.admin == 'superadmin' || false;
    const isAdmin = isRAdmin || user?.admin == 'admin' || false; // Is User Admin?
    const isBotAdmin = bot?.admin || false; // Are you Admin?

    const ___dirname = path.join(path.dirname(fileURLToPath(import.meta.url)), './plugins');
    for (const name in global.plugins) {
      const plugin = global.plugins[name];
      if (!plugin) {
        continue;
      }
      if (plugin.disabled) {
        continue;
      }
      const __filename = join(___dirname, name);
      const properPluginsAll = {
            chatUpdate,
            __dirname: ___dirname,
            __filename,
          }
      if (typeof plugin.all === 'function') {
        try {
          await plugin.all.call(this, m, properPluginsAll);
        } catch (e) {
          // if (typeof e === 'string') continue
          console.error(e);
          /* for (const [jid] of global.reportes_solicitudes.filter(([number]) => number)) {
            const data = (await conn.onWhatsApp(jid))[0] || {};
            if (data.exists) {
              await m.reply(`*[ ⚠️ 𝚁𝙴𝙿𝙾𝚁𝚃𝙴 𝙳𝙴 𝙲𝙾𝙼𝙰𝙽𝙳𝙾 𝙲𝙾𝙽 𝙵𝙰𝙻𝙻𝙾𝚂 ⚠️ ]*\n\n*—◉ 𝙿𝙻𝚄𝙶𝙸𝙽:* ${name}\n*—◉ 𝚄𝚂𝚄𝙰𝚁𝙸𝙾:* ${m.sender}\n*—◉ 𝙲𝙾𝙼𝙰𝙽𝙳𝙾:* ${m.text}\n\n*—◉ 𝙴𝚁𝚁𝙾𝚁:*\n\`\`\`${format(e)}\`\`\`\n\n*[❗] 𝚁𝙴𝙿𝙾𝚁𝚃𝙴𝙻𝙾 𝙰𝙻 𝙲𝚁𝙴𝙰𝙳𝙾𝚁 𝙳𝙴𝙻 𝙱𝙾𝚃 𝙿𝙰𝚁𝙰 𝙳𝙰𝚁𝙻𝙴 𝚄𝙽𝙰 𝚂𝙾𝙻𝚄𝙲𝙸𝙾𝙽, 𝙿𝚄𝙴𝙳𝙴 𝚄𝚂𝙰𝚁 𝙴𝙻 𝙲𝙾𝙼𝙰𝙽𝙳𝙾 #reporte*`.trim(), data.jid);
            }
          }*/
          const md5c = m.plugin ? fs.readFileSync('./plugins/' + m.plugin) : null;
          // Reporte de errores al panel web (Fase 4): antes se mandaba a
          // themysticbot.cloud:2083 (servidor muerto); ahora queda en el
          // panel, sección Errores. Nunca rompe el bot si falla.
          try {
            const { reportError } = await import('./src/libraries/errorReport.js');
            reportError({ bot: conn.user?.id, plugin: m.plugin || name, command: m.text, user: m.sender, chat: m.chat, message: format(e), stack: e?.stack || null });
          } catch {}
          /*fetch('https://themysticbot.cloud:2083/error', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ number: conn.user.jid, plugin: m.plugin, command: `${m.text}`, reason: format(e), md5: mddd5(md5c) }),
          });*/
        }
      }
      if (!opts['restrict']) {
        if (plugin.tags && plugin.tags.includes('admin')) {
          // global.dfail('restrict', m, this)
          continue;
        }
      }
      const str2Regex = (str) => str.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&');
      const _prefix = plugin.customPrefix ? plugin.customPrefix : conn.prefix ? conn.prefix : global.prefix;
      const match = (_prefix instanceof RegExp ? // RegExp Mode?
        [[_prefix.exec(m.text), _prefix]] :
        Array.isArray(_prefix) ? // Array?
          _prefix.map((p) => {
            const re = p instanceof RegExp ? // RegExp in Array?
              p :
              new RegExp(str2Regex(p));
            return [re.exec(m.text), re];
          }) :
          typeof _prefix === 'string' ? // String?
            [[new RegExp(str2Regex(_prefix)).exec(m.text), new RegExp(str2Regex(_prefix))]] :
            [[[], new RegExp]]
      ).find((p) => p[0]) || [[], new RegExp];
      const properPluginsBefore = Object.assign(properPluginsAll, {
          match,
          conn: this,
          participants,
          groupMetadata,
          user,
          bot,
          isROwner,
          isOwner,
          isRAdmin,
          isAdmin,
          isBotAdmin,
          isPrems
        })
      if (typeof plugin.before === 'function') {
        try {
          if (await plugin.before.call(this, m, properPluginsBefore)) {
            continue;
          }
        } catch (e) {
          // Un `before` que tira no debe matar todo el despacho: antes,
          // una excepción aquí subía al catch general, abortaba el bucle
          // y ningún comando se ejecutaba (el print sí corría, por eso
          // parecía que el mensaje "no llegaba"). Se loguea y se reporta
          // al panel (Fase 4) y el despacho sigue con el siguiente plugin.
          console.error(e);
          try {
            const { reportError } = await import('./src/libraries/errorReport.js');
            reportError({ bot: conn.user?.id, plugin: name, command: m.text, user: m.sender, chat: m.chat, message: String(e?.message || e), stack: e?.stack || null });
          } catch {}
        }
      }
      if (typeof plugin !== 'function') {
        continue;
      }
      if ((usedPrefix = (match[0] || '')[0])) {
        const noPrefix = m.text.replace(usedPrefix, '');
        let [command, ...args] = noPrefix.trim().split` `.filter((v) => v);
        args = args || [];
        const _args = noPrefix.trim().split` `.slice(1);
        const text = _args.join` `;
        command = (command || '').toLowerCase();
        const fail = plugin.fail || global.dfail; // When failed
        const isAccept = plugin.command instanceof RegExp ? // RegExp Mode?
          plugin.command.test(command) :
          Array.isArray(plugin.command) ? // Array?
            plugin.command.some((cmd) => cmd instanceof RegExp ? // RegExp in Array?
              cmd.test(command) :
              cmd === command,
            ) :
            typeof plugin.command === 'string' ? // String?
              plugin.command === command :
              false;

        if (!isAccept) {
          continue;
        }

       if (m.id.startsWith('EVO') || m.id.startsWith('Lyru-') || (m.id.startsWith('BAE5') && m.id.length === 16) || m.id.startsWith('B24E') || (m.id.startsWith('8SCO') && m.id.length === 20) || m.id.startsWith('FizzxyTheGreat-')) return

        m.plugin = name;
        if (m.chat in global.db.data.chats || senderJid in global.db.data.users) {
          const chat = global.db.data.chats[m.chat];
          const user = global.db.data.users[senderJid];
          const botSpam = global.db.data.settings[this.user?.id] || {};

          if (!['owner-unbanchat.js', 'info-creator.js'].includes(name) && chat && chat?.isBanned && !isROwner) return; // Except this
          if (name != 'owner-unbanchat.js' && name != 'owner-exec.js' && name != 'owner-exec2.js' && chat?.isBanned && !isROwner) return; // Except this
          //if ((name != 'owner-unbanchat.js' || name != 'owner-exec.js' || name != 'owner-exec2.js') && chat?.isBanned && !isROwner) return; // Except this
                    
          if (m.text && user?.banned && !isROwner) {
            if (typeof user.bannedMessageCount === 'undefined') {
              user.bannedMessageCount = 0;
            }

            if (user.bannedMessageCount < 3) {
              const messageNumber = user.bannedMessageCount + 1;
              const messageText = `${tradutor.texto1[0]}
${tradutor.texto1[1]} ${messageNumber}/3
 ${user.bannedReason ? `${tradutor.texto1[2]} ${user.bannedReason}` : `${tradutor.texto1[3]}`}
 ${tradutor.texto1[4]}`.trim();
              m.reply(messageText);
              user.bannedMessageCount++;
            } else if (user.bannedMessageCount === 3) {
              user.bannedMessageSent = true;
            } else {
              return;
            }
            return;
          }

          if (botSpam.antispam && m.text && user && user.lastCommandTime && (Date.now() - user.lastCommandTime) < 5000 && !isROwner) {
            if (user.commandCount === 2) {
              const remainingTime = Math.ceil((user.lastCommandTime + 5000 - Date.now()) / 1000);
              if (remainingTime > 0) {
                const messageText = `${tradutor.texto5[0]}${remainingTime}${tradutor.texto5[1]}`;
                m.reply(messageText);
                return;
              } else {
                user.commandCount = 0;
              }
            } else {
              user.commandCount += 1;
            }
          } else {
            user.lastCommandTime = Date.now();
            user.commandCount = 1;
          }
        }
        const hl = _prefix;
        const adminMode = global.db.data.chats[m.chat].modoadmin;
        const mystica = `${plugin.botAdmin || plugin.admin || plugin.group || plugin || noPrefix || hl || m.text.slice(0, 1) == hl || plugin.command}`;
        if (adminMode && !isOwner && !isROwner && m.isGroup && !isAdmin && mystica) return;

        if (plugin.rowner && plugin.owner && !(isROwner || isOwner)) { // Both Owner
          fail('owner', m, this);
          continue;
        }
        if (plugin.rowner && !isROwner) { // Real Owner
          fail('rowner', m, this);
          continue;
        }
        if (plugin.owner && !isOwner) { // Number Owner
          fail('owner', m, this);
          continue;
        }
        if (plugin.mods && !isMods) { // Moderator
          fail('mods', m, this);
          continue;
        }
        if (plugin.premium && !isPrems) { // Premium
          fail('premium', m, this);
          continue;
        }
        if (plugin.group && !m.isGroup) { // Group Only
          fail('group', m, this);
          continue;
        } else if (plugin.botAdmin && !isBotAdmin) { // You Admin
          fail('botAdmin', m, this);
          continue;
        } else if (plugin.admin && !isAdmin) { // User Admin
          fail('admin', m, this);
          continue;
        }
        if (plugin.private && m.isGroup) { // Private Chat Only
          fail('private', m, this);
          continue;
        }
        if (plugin.register == true && _user.registered == false) { // Butuh daftar?
          fail('unreg', m, this);
          continue;
        }
        m.isCommand = true;
        const xp = 'exp' in plugin ? parseInt(plugin.exp) : 17; // XP Earning per command
        if (xp > 200) {
          m.reply(tradutor.texto6);
        } // Hehehe
        else {
          m.exp += xp;
        }
        // Fase 3: el gate de límite solo aplica con el interruptor global
        // activado. Antes decía `!isPrems`: los premium estaban exentos
        // y el cobro nunca se activaba porque ningún plugin declaraba
        // `handler.limit`. Ahora la única exención es owner/rowner
        // (isOwner ya incluye a isROwner); los premium SÍ pagan.
        if (limitEnabled && !isOwner && plugin.limit && (global.db.data.users[senderJid]?.limit ?? 0) < plugin.limit * 1) {
          m.reply(`${tradutor.texto2} _${usedPrefix}buyall_`);
          continue;
        }
        if (plugin.level > (_user?.level ?? 0)) {
          m.reply(`${tradutor.texto3[0]} ${plugin.level} ${tradutor.texto3[1]} ${_user?.level ?? 0}, ${tradutor.texto3[2]} ${usedPrefix}lvl ${tradutor.texto3[3]}`);
          continue;
        }
        const chatPrim = global.db.data.chats[m.chat] || {};
        // El bot primario se compara con botIs (que ya entiende LID)
        // usando el JID guardado tal cual. Antes se normalizaba
        // quitando todo lo que no fuera dígito y se pegaba el sufijo
        // LID al número (5219833079450:5@lid → 52198330794505), así que
        // botIs nunca reconocía al primario: en el primer mensaje lo
        // borraba ("no está activo") y el grupo quedaba sin primario.
        const isActiveBot = (jid) => botIs(global.conn, jid) ||
          (global.conns || []).some((bot) => botIs(bot, jid));
        if (chatPrim.setPrimaryBot) {
            if (!isActiveBot(chatPrim.setPrimaryBot)) {
              // No borrar el primario si no está activo: puede estar
              // reconectando tras un reinicio del servidor. Borrarlo aquí
              // hacía que el grupo perdiera su primario en el primer
              // mensaje tras reiniciar, antes de que el sub-bot volviera.
              // El mensaje lo atiende el bot que lo recibió.
              console.log(`⚠ Bot primario ${chatPrim.setPrimaryBot} no está activo - el mensaje lo atiende este bot (primario conservado)`);
            }
            else if (!botIs(this, chatPrim.setPrimaryBot)) {
            return;
          }
        }
        const properPluginsHandler = Object.assign(properPluginsBefore, {
          usedPrefix,
          noPrefix,
          _args,
          args,
          command,
          text
        });
        try {
          await plugin.call(this, m, properPluginsHandler);
          // Fase 3: el cobro solo existe con el interruptor global
          // activado; apagado, m.limit queda en false (como hoy) y el
          // `finally` no descuenta nada. Solo owners/rowners exentos
          // (isOwner ya incluye a isROwner); los premium sí pagan.
          if (limitEnabled && !isOwner) {
            m.limit = m.limit || plugin.limit || false;
          }
          // Fase 4: misiones del gremio — jugar cuenta para la misión 3
          // ("juega 3 juegos hoy"). Solo si el comando se ejecutó sin
          // error (estamos tras el await) y el plugin es un juego
          // (tag 'game'). No se toca ningún juego.
          if (plugin.tags && plugin.tags.includes('game')) {
            try { bumpMissionCounter(global.db.data.users[senderJid], 'missionsGames'); } catch {}
          }
        } catch (e) {
          m.error = e;
          console.error(e);
          if (e) {
            let text = format(e);
            for (const key of Object.values(global.APIKeys)) {
              text = text.replace(new RegExp(str2Regex(key), 'g'), '#HIDDEN#');
            }
            // Reporte de errores al panel web (Fase 4): antes se mandaba a
            // themysticbot.cloud:2083 (servidor muerto); ahora queda en el
            // panel, sección Errores. Nunca rompe el bot si falla.
            try {
              const { reportError } = await import('./src/libraries/errorReport.js');
              reportError({ bot: conn.user?.id, plugin: m.plugin, command: `${usedPrefix}${command} ${args.join(' ')}`.trim(), user: m.sender, chat: m.chat, message: text, stack: e?.stack || null });
            } catch {}
            if (e.name) {
              /* for (const [jid] of global.reportes_solicitudes.filter(([number]) => number)) {
                const data = (await conn.onWhatsApp(jid))[0] || {};
                if (data.exists) {
                  await m.reply(`*[ ⚠️ 𝚁𝙴𝙿𝙾𝚁𝚃𝙴 𝙳𝙴 𝙲𝙾𝙼𝙰𝙽𝙳𝙾 𝙲𝙾𝙽 𝙵𝙰𝙻𝙻𝙾𝚂 ⚠️ ]*\n\n*—◉ 𝙿𝙻𝚄𝙶𝙸𝙽:* ${m.plugin}\n*—◉ 𝚄𝚂𝚄𝙰𝚁𝙸𝙾:* ${m.sender}\n*—◉ 𝙲𝙾𝙼𝙰𝙽𝙳𝙾:* ${usedPrefix}${command} ${args.join(' ')}\n\n\`\`\`${text}\`\`\`\n\n*[❗] 𝚁𝙴𝙿𝙾𝚁𝚃𝙴𝙻𝙾 𝙰𝙻 𝙲𝚁𝙴𝙰𝙳𝙾𝚁 𝙳𝙴𝙻 𝙱𝙾𝚃 𝙿𝙰𝚁𝙰 𝙳𝙰𝚁𝙻𝙴 𝚄𝙽𝙰 𝚂𝙾𝙻𝚄𝙲𝙸𝙾𝙽, 𝙿𝚄𝙴𝙳𝙴 𝚄𝚂𝙰𝚁 𝙴𝙻 𝙲𝙾𝙼𝙰𝙽𝙳𝙾 #reporte*`.trim(), data.jid);
                }
              }*/
              const md5c = m.plugin ? fs.readFileSync('./plugins/' + m.plugin) : null;
              /*fetch('https://themysticbot.cloud:2083/error', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ number: conn.user.jid, plugin: m.plugin, command: `${usedPrefix}${command} ${args.join(' ')}`, reason: text, md5: mddd5(md5c) }),
              }).then((res) => res.json()).then((json) => {
                console.log(json);
              }).catch((err) => {
                console.error(err);
              });*/
            }
            await m.reply(text);
          }
        } finally {
          // m.reply(util.format(_user))
          if (typeof plugin.after === 'function') {
            try {
              await plugin.after.call(this, m, properPluginsHandler);
            } catch (e) {
              console.error(e);
            }
          }
          if (m.limit) {
            m.reply(`${tradutor.texto4[0]} ` + +m.limit + ` ${tradutor.texto4[1]}`);
          }
        }
        break;
      }
    }
  } catch (e) {
    console.error(e);
  } finally {
    if (opts['queque'] && m.text) {
      const quequeIndex = this.msgqueque.indexOf(m.id || m.key.id);
      if (quequeIndex !== -1) {
        this.msgqueque.splice(quequeIndex, 1);
      }
    }
    let user; const stats = global.db.data.stats;
    if (m) {
      if (senderJid && (user = global.db.data.users[senderJid])) {
        // Fase 5: impulso de EXP (comprado en la tienda, ×2 durante
        // 1 h). Se aplica al EXP total del mensaje (por mensaje + por
        // comando); sin impulso el multiplicador es 1 y nada cambia.
        user.exp += Math.round((m.exp || 0) * expBoostMultiplier(user));
        user.limit -= m.limit * 1;
        // Fase 1: aviso "ya puedes subir" (una sola vez por nivel
        // alcanzable). El nivel solo sube con `.levelup` manual; sin
        // aviso el usuario no se entera de que ya puede subir.
        // Solo si el cobro de límite está activado (.limit on): con el
        // límite desactivado (default) el aviso no se envía.
        // Se responde CITANDO el mensaje del usuario que ganó el EXP
        // (sendMessage con quoted: m, igual que `.levelup`): con
        // m.reply el aviso llegaba como mensaje suelto, sin responder a
        // nada. A prueba de fallos: nunca rompe el handler ni el `finally`.
        try {
          if (limitEnabled && !m.fromMe && canLevelUp(user.level, user.exp, global.multiplier)) {
            const reachableLevel = findLevel(user.exp, global.multiplier);
            if (reachableLevel > (user.lastLevelNotice || 0)) {
              user.lastLevelNotice = reachableLevel;
              await this.sendMessage(m.chat, { text: '¡Ya puedes subir de nivel! Usa `.levelup`' }, { quoted: m });
            }
          }
        } catch {}
      }

      let stat;
      if (m.plugin) {
        const now = +new Date;
        if (m.plugin in stats) {
          stat = stats[m.plugin];
          if (!isNumber(stat.total)) {
            stat.total = 1;
          }
          if (!isNumber(stat.success)) {
            stat.success = m.error != null ? 0 : 1;
          }
          if (!isNumber(stat.last)) {
            stat.last = now;
          }
          if (!isNumber(stat.lastSuccess)) {
            stat.lastSuccess = m.error != null ? 0 : now;
          }
        } else {
          stat = stats[m.plugin] = {
            total: 1,
            success: m.error != null ? 0 : 1,
            last: now,
            lastSuccess: m.error != null ? 0 : now,
          };
        }
        stat.total += 1;
        stat.last = now;
        if (m.error == null) {
          stat.success += 1;
          stat.lastSuccess = now;
        }
      }
    }

    try {
      if (!opts['noprint']) await (await import(`./src/libraries/print.js`)).default(m, this);
    } catch (e) {
      console.log(m, m.quoted, e);
    }
    const settingsREAD = global.db.data.settings[this.user?.id] || {};
    if (opts['autoread']) await this.readMessages([m.key]);
    if (settingsREAD.autoread2) await this.readMessages([m.key]);
  }
}

/**
 * Handle groups participants update
 * @param {import("baileys").BaileysEventMap<unknown>['group-participants.update']} groupsUpdate
 */
export async function participantsUpdate({ id, participants, action }) {
  const idioma = global?.db?.data?.chats[id]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.handler.participantsUpdate

  // La conexión es `this` (se enlaza a global.conn en main.js); antes se
  // usaba el mensaje global `mconn`, que no existe antes del primer mensaje
  // y que además se comparte con los sub-bots.
  const conn = this || mconn?.conn || global.conn;
  // Baileys 7: en grupos con LID los participantes llegan como
  // objetos { id, phoneNumber, admin } y no como JIDs. Normalizar
  // a JID (se prefiere el número real para menciones y perfil). El id
  // crudo puede traer sufijo de dispositivo (521...:5@lid): se decodifica
  // aquí para que nada de lo que sigue vea el `:N`.
  const who = (participants || []).map((p) => (typeof p === 'string' ? conn?.decodeJid?.(p) || p : (p?.phoneNumber || conn?.decodeJid?.(p?.id) || p?.id || ''))).filter(Boolean);
  if (botSetting(conn, 'self')) return;
  if (global.db.data == null) await loadDatabase();
  const chat = global.db.data.chats[id] || {};
  const botTt = global.db.data.settings[conn?.user?.id] || {};
  let text = '';
  switch (action) {
    case 'add':
    case 'remove':
      if (chat.welcome && !chat?.isBanned) {
        if (action === 'remove' && who.some((p) => botIs(conn, p))) return;
        const groupMetadata = await conn?.groupMetadata(id) || (conn?.chats[id] || {}).metadata;
        for (const user of who) {
          try {
          // LID: user ya viene decodificado (sin :N) desde `who`, pero se
          // vuelve a normalizar por seguridad. userNum es solo dígitos
          // (phoneOf quita dominio y sufijo): antes `split('@')[0]` daba
          // "521...:5" y eso salía en el texto de bienvenida/despedida,
          // en el waid de la vCard y en la mención (que no resolvía).
          // A mentions va el JID decodificado, no el crudo.
          const userJid = conn?.decodeJid?.(user) || user;
          const userNum = phoneOf(userJid);
          let pp = await conn?.profilePictureUrl(userJid, 'image').catch(_ => 'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png?q=60');
           const apii = await conn?.getFile(pp);
           const antiArab = JSON.parse(fs.readFileSync('./src/antiArab.json'));
           const userPrefix = antiArab.some((prefix) => userNum.startsWith(prefix));
           const botTt2 = groupMetadata?.participants?.find((u) => participantMatches(u, conn?.user?.id || conn?.user?.lid || '', conn)) || {};
           const isBotAdminNn = botTt2?.admin === 'admin' || false;
           text = (action === 'add' ? (chat.sWelcome || tradutor.texto1 || conn.welcome || 'Welcome, @user!').replace('@subject', await conn?.getName(id)).replace('@desc', groupMetadata?.desc?.toString() || tradutor.texto10).replace('@user', '@' + userNum) :
            (chat.sBye || tradutor.texto2 || conn.bye || 'Bye, @user!')).replace('@user', '@' + userNum);
            if (userPrefix && chat.antiArab && botTt.restrict && isBotAdminNn && action === 'add') {
           const responseb = await conn.groupParticipantsUpdate(id, [userJid], 'remove');
            if (responseb[0].status === '404') return;
           const fkontak2 = { 'key': { 'participants': '0@s.whatsapp.net', 'remoteJid': 'status@broadcast', 'fromMe': false, 'id': 'Halo' }, 'message': { 'contactMessage': { 'vcard': `BEGIN:VCARD\nVERSION:3.0\nN:Sy;Bot;;;\nFN:y\nitem1.TEL;waid=${userNum}:${userNum}\nitem1.X-ABLabel:Ponsel\nEND:VCARD` } }, 'participant': '0@s.whatsapp.net' };
           await conn?.sendMessage(id, { text: `${tradutor.texto9[0]}${userNum}${tradutor.texto9[1]}`, mentions: [userJid] }, { quoted: fkontak2 });
           return;
            }
            await conn?.sendFile(id, apii.data, 'pp.jpg', text, null, false, { mentions: [userJid] });
          } catch (e) {
          console.log(e);
          }
        }
      }
      break;
    case 'promote':
    case 'daradmin':
    case 'darpoder':
      text = (chat.sPromote || tradutor.texto3 || conn?.spromote || '@user ```is now Admin```');
    case 'demote':
    case 'quitarpoder':
    case 'quitaradmin':
      if (!text) {
        text = (chat?.sDemote || tradutor.texto4 || conn?.sdemote || '@user ```is no longer Admin```');
      }
      // LID: who[0] ya viene decodificado, pero phoneOf quita también el
      // sufijo por si llega crudo; parseMention(text) resuelve la mención
      // desde el número limpio.
      text = text.replace('@user', '@' + phoneOf(who[0] || ''));
      if (chat.detect && !chat?.isBanned) {
        conn?.sendMessage(id, { text, mentions: conn?.parseMention(text) });
      }
      break;
  }
}

/**
 * Handle groups update
 * @param {import("baileys").BaileysEventMap<unknown>['groups.update']} groupsUpdate
 */

export async function groupsUpdate(groupsUpdate) {
  // Como en participantsUpdate: `this` es la conexión (enlazada en main.js).
  const conn = this || mconn?.conn || global.conn;
  const idioma = global.db.data.chats[groupsUpdate?.[0]?.id]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.handler.participantsUpdate

  if (botSetting(conn, 'self')) {
    return;
  }
  for (const groupUpdate of groupsUpdate) {
    const id = groupUpdate.id;
    if (!id) continue;
    if (groupUpdate.size == NaN) continue;
    if (groupUpdate.subjectTime) continue;
    const chats = global.db.data.chats[id]; 
    let text = '';
    if (!chats?.detect) continue;
    if (groupUpdate?.desc) text = (chats?.sDesc || tradutor.texto5 || conn?.sDesc || '```Description has been changed to```\n@desc').replace('@desc', groupUpdate.desc);
    if (groupUpdate?.subject) text = (chats?.sSubject || tradutor.texto6 || conn?.sSubject || '```Subject has been changed to```\n@subject').replace('@subject', groupUpdate.subject);
    if (groupUpdate?.icon) text = (chats?.sIcon || tradutor.texto7 || conn?.sIcon || '```Icon has been changed to```').replace('@icon', groupUpdate.icon);
    if (groupUpdate?.revoke) text = (chats?.sRevoke || tradutor.texto8 || conn?.sRevoke || '```Group link has been changed to```\n@revoke').replace('@revoke', groupUpdate.revoke);
    if (!text) continue;
    await conn?.sendMessage(id, { text, mentions: conn?.parseMention(text) });
  }
}

export async function callUpdate(callUpdate) {
  const conn = this || mconn?.conn || global.conn;
  if (!conn) return;
  const isAnticall = global?.db?.data?.settings[conn?.user?.id]?.antiCall;
  if (!isAnticall) return;
  for (const nk of callUpdate) {
    if (nk.isGroup == false) {
      if (nk.status == 'offer') {
        // LID: nk.from puede ser el LID crudo (521...:5@lid). Se decodifica
        // para el texto y las menciones, y el idioma se busca por la clave
        // canónica (si el registro está bajo el PN, el lookup crudo fallaba).
        const callerJid = conn?.decodeJid?.(nk.from) || nk.from;
        const callerNum = phoneOf(callerJid);
        const idiomaCall = global?.db?.data?.users[canonicalUserJid(conn, nk.from)]?.language || global.db?.data?.users[callerJid]?.language || global.defaultLenguaje;
        const _translateCall = JSON.parse(fs.readFileSync(`./src/languages/${idiomaCall}.json`));
        const tradutorCall = _translateCall.handler.callUpdate;
        const callmsg = await conn?.reply(callerJid, `${tradutorCall.texto1[0]}${callerNum}${tradutorCall.texto1[1]}${nk.isVideo ? tradutorCall.texto2 : tradutorCall.texto3}${tradutorCall.texto1[2]}`, false, { mentions: [callerJid] });
        // let data = global.owner.filter(([id, isCreator]) => id && isCreator)
        // await this.sendContact(nk.from, data.map(([id, name]) => [id, name]), false, { quoted: callmsg })
        const vcard = `BEGIN:VCARD\nVERSION:3.0\nN:;𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑;;;\nFN:𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑\nORG:𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑\nTITLE:\nitem1.TEL;waid=5219996125657:+521 999 612 5657\nitem1.X-ABLabel:𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑\nX-WA-BIZ-DESCRIPTION:${tradutorCall.texto4}\nX-WA-BIZ-NAME:𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑\nEND:VCARD`;
        await conn.sendMessage(callerJid, { contacts: { displayName: '𝐁𝐫𝐮𝐧𝐨 𝐒𝐨𝐛𝐫𝐢𝐧𝐨 👑', contacts: [{ vcard }] } }, { quoted: callmsg });
        await conn.updateBlockStatus(callerJid, 'block');
      }
    }
  }
}

export async function deleteUpdate(message) {
  // Como en el resto de eventos: `this` es la conexión (enlazada en main.js).
  const conn = this || mconn?.conn || global.conn;
  if (!conn) return;
  const datas = global
  // LID: message.participant puede ser el LID crudo (521...:5@lid) y las
  // claves de users son m.sender (decodificado/resuelto). Se busca el
  // idioma por la clave canónica para no caer siempre al default.
  const id = canonicalUserJid(conn, message?.participant) || message?.participant
  const idioma = datas.db.data.users[id]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.handler.deleteUpdate

  let d = new Date(Date.now() + 3600000)
  let date = d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
  let time = d.toLocaleString('en-US', { hour: 'numeric', minute: 'numeric', second: 'numeric', hour12: true })
  try {
    const { fromMe, id, participant } = message
    if (fromMe) return
    let msg = conn.serializeM(conn.loadMessage(id))
    let chat = global.db.data.chats[msg?.chat] || {}
    if (!chat?.antidelete) return
    if (!msg) return
    if (!msg?.isGroup) return
    // LID: participant puede traer `:N`; se decodifica para el texto y
    // las menciones (antes `@521...:5` no resolvía como mención).
    const participantJid = conn?.decodeJid?.(participant) || participant;
    const participantNum = phoneOf(participantJid);
    const antideleteMessage = `${tradutor.texto1[0]}
${tradutor.texto1[1]} @${participantNum}
${tradutor.texto1[2]} ${time}
${tradutor.texto1[3]} ${date}\n
${tradutor.texto1[4]}
${tradutor.texto1[5]}`.trim();
    await conn.sendMessage(msg.chat, { text: antideleteMessage, mentions: [participantJid] }, { quoted: msg })
    conn.copyNForward(msg.chat, msg).catch(e => console.log(e, msg))
  } catch (e) {
    console.error(e)
  }
}

global.dfail = (type, m, conn) => {
  const datas = global
  const _sid = canonicalUserJid(conn, m.sender) || m.sender;
  const idioma = datas.db.data.users[_sid]?.language || datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.handler.dfail

  const msg = {
    rowner: tradutor.texto1,
    owner: tradutor.texto2,
    mods: tradutor.texto3,
    premium: tradutor.texto4,
    group: tradutor.texto5,
    private: tradutor.texto6,
    admin: tradutor.texto7,
    botAdmin: tradutor.texto8,
    unreg: tradutor.texto9,
    restrict: tradutor.texto10,
  }[type];
  // Se envía como texto normal: el aviso armado a mano y reenviado con
  // tarjeta externa se veía como enviado en el chat del bot pero no
  // llegaba al destinatario.

  const chatPrim2 = global.db.data.chats[m.chat] || {};
  // Igual que arriba: el JID guardado se compara con botIs tal cual,
  // sin normalizar a dígitos (eso pegaba el sufijo LID al número).
  const isActiveBot2 = (jid) => botIs(global.conn, jid) ||
    (global.conns || []).some((bot) => botIs(bot, jid));
  if (chatPrim2.setPrimaryBot) {
    if (!isActiveBot2(chatPrim2.setPrimaryBot)) {
      // No borrar: el primario puede estar reconectando tras un reinicio.
      // (Mismo caso que en el handler principal: borrarlo perdía el
      // primario en el primer mensaje tras reiniciar.)
    }
    else if (!botIs(conn, chatPrim2.setPrimaryBot)) {
      return;
    }
  }
  if (msg) return conn.sendMessage(m.chat, { text: msg }, { quoted: m });
};

const file = global.__filename(import.meta.url, true);
watchFile(file, async () => {
  unwatchFile(file);
  console.log(chalk.redBright('Update \'handler.js\''));
  if (global.reloadHandler) await global.reloadHandler(true);//console.log()

});
/*

  if (global.conns && global.conns.length > 0) {
    const users = [...new Set([...global.conns.filter((conn) => conn.user && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED).map((conn) => conn)])];
    for (const userr of users) {
      userr.subreloadHandler(false)
    }
  }*/
