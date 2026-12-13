/*
 * This code is adapted and modified from the original source provided by the user.
 * The code integrates functionalities from the Baileys WhatsApp Web API library, 
 * specifically the @whiskeysockets/baileys version, to handle events, manage chats, 
 * groups, contacts, and presence updates for WhatsApp clients. 
 * 
 * Credits:
 * Original code provided by @Skidy89 on GitHub (Baileys WhatsApp API).
 * See: https://github.com/Skidy89/baileys
 *
 * Fix:
 * chats.set, contacts.set does exist in newer versions of Baileys
 * see more https://github.com/Skidy89/baileys?tab=readme-ov-
 *
 * Contribution:
 * Ciphertext error fix and additional improvements by @BrunoSobrino
 * See: https://github.com/BrunoSobrino
 */
import { attach as attachChatViewer } from './chatViewer.js';
const { BufferJSON, proto, isJidBroadcast, isJidGroup, WAMessageStubType, updateMessageWithReceipt, updateMessageWithReaction, jidNormalizedUser } = await import('baileys');

const TIME_TO_DATA_STALE = 5 * 60 * 1000;

// Límites anti-fuga de memoria (idea de Elaina commit 227ea0b, "feat(memory):
// batasi store dan cache", adaptada al store propio del bot: objetos y arrays,
// no Maps). Sin límites, `messages` y `chats` crecen sin fin mientras el bot
// corre y la RAM del panel se agota. Se expulsa lo más viejo (FIFO, orden de
// inserción). Valores iguales a los de Elaina.
const MAX_MESSAGES_PER_CHAT = 5000;
const MAX_CHATS = 10000;
const MAX_PRESENCES_PER_CHAT = 5000;
// Alias PDO (Elaina 1.5.0 fase 4, Baileys2027 PR #20): con
// viewOnce.placeholderResend el teléfono puede reenviar el view-once
// con un id nuevo (3EB0... en messageStubParameters). El alias
// bidireccional correlaciona id original <-> id del reenvío para que
// .rvo/getMessage encuentren el contenido por cualquiera de los dos.
// Mismo tope FIFO que la librería: 1000 pares.
const MAX_PDO_ALIASES = 1000;

// Recorta un objeto a `max` claves, borrando las más viejas primero.
function trimObjectToLimit(obj, max) {
    const keys = Object.keys(obj);
    if (keys.length <= max) return;
    for (const k of keys.slice(0, keys.length - max)) delete obj[k];
}

function makeInMemoryStore() {
    let chats = {};
    let messages = {};
    let state = { connection: 'close' };

    // Conns vinculadas (principal + sub-bots). Sus cachés LID→PN sirven para
    // canonizar las claves del store (M19, auditoría LID): `decodeJid` solo
    // quita el `:N` y conserva `@lid`, así que el mismo chat privado quedaba
    // en dos cubetas (`...@lid` y `...@s.whatsapp.net`) y `loadMessage` no
    // encontraba el mensaje en la otra. Se guarda la lista porque `bind` se
    // llama una vez por conn (principal y cada sub-bot) sobre este mismo
    // store singleton.
    const boundConns = [];

    // Alias PDO id original <-> id del reenvío (ver MAX_PDO_ALIASES).
    const pdoAliases = new Map();

    function registerPdoAlias(originalId, resendId) {
        if (!originalId || !resendId || originalId === resendId) return;
        for (const [from, to] of [[originalId, resendId], [resendId, originalId]]) {
            pdoAliases.delete(from);
            pdoAliases.set(from, to);
        }
        while (pdoAliases.size > MAX_PDO_ALIASES * 2) {
            pdoAliases.delete(pdoAliases.keys().next().value);
        }
    }

    // Aprende el alias de un mensaje: el reenvío PDO trae el id nuevo
    // en messageStubParameters (3EB0...); se registra contra key.id.
    function learnPdoAlias(message) {
        const id = message?.key?.id;
        const params = message?.messageStubParameters;
        if (!id || !Array.isArray(params)) return;
        for (const param of params) {
            if (typeof param === 'string' && param.startsWith('3EB0')) {
                registerPdoAlias(id, param);
            }
        }
    }

    // Clave canónica de un chat en el store: el teléfono si alguna conn
    // conoce el mapeo LID→PN, si no el JID decodificado (sin `:N`). Los
    // grupos (@g.us) y `status@broadcast` no se tocan.
    function canonicalStoreJid(jid) {
        if (!jid || typeof jid !== 'string') return jid;
        const decoded = jidNormalizedUser(jid) || jid;
        if (!decoded.endsWith('@lid')) return decoded;
        for (const c of boundConns) {
            try {
                const resolved = c?.resolveUser?.(decoded)?.jid;
                if (resolved) return resolved;
            } catch {}
        }
        return decoded;
    }

    // Formas bajo las que puede estar guardado un chat: canónica y
    // decodificada. Se buscan ambas al leer para no perder mensajes
    // guardados antes de que se aprendiera el mapeo. Si la entrada es PN,
    // se añade también su LID: el chat puede estar guardado bajo el LID
    // (mensaje de antes de aprender el mapeo) y el PN solo no lo encontraría.
    function storeJidCandidates(jid) {
        if (!jid || typeof jid !== 'string') return [];
        const decoded = jidNormalizedUser(jid) || jid;
        const canonical = canonicalStoreJid(jid);
        const candidates = [canonical, decoded];
        if (decoded.endsWith('@s.whatsapp.net')) {
            for (const c of boundConns) {
                try {
                    const lid = c?.resolveUser?.(decoded)?.lid;
                    if (lid) candidates.push(lid);
                } catch {}
            }
        }
        return [...new Set(candidates.filter(Boolean))];
    }

    // Crea el chat si no existe (expulsando el más viejo si se llegó al límite)
    // y mezcla `data` en él. Va dentro de makeInMemoryStore porque usa `chats`.
    function setChat(jid, data) {
        jid = canonicalStoreJid(jid);
        if (!jid) return;
        if (!(jid in chats)) {
            trimObjectToLimit(chats, MAX_CHATS - 1);
            chats[jid] = { id: jid };
        }
        Object.assign(chats[jid], data);
    }

    function loadMessage(jid, id = null) {
        let message = null;
        if (jid && !id) {
            id = jid;
            const filter = m => m.key?.id == id;
            const messageFind = Object.entries(messages).find(([, msgs]) => msgs.find(filter));
            message = messageFind?.[1]?.find(filter);
        } else {
            // M19: buscar en ambas formas (canónica y decodificada) por si el
            // mensaje se guardó antes de que se aprendiera el mapeo LID→PN.
            for (const key of storeJidCandidates(jid)) {
                message = messages[key]?.find(m => m.key.id == id);
                if (message) break;
            }
        }
        // Fase 4: si no apareció por su id, probar el alias PDO (el
        // reenvío del placeholder llega con id nuevo).
        if (!message && id) {
            const alias = pdoAliases.get(id);
            if (alias && alias !== id) {
                const filter = m => m.key?.id == alias;
                const messageFind = Object.entries(messages).find(([, msgs]) => msgs.find(filter));
                message = messageFind?.[1]?.find(filter);
            }
        }
        return message || null;
    }

    // Busca en todos los chats por id, resolviendo el alias PDO en
    // ambas direcciones (equivalente al loadMessageById de la librería).
    function loadMessageById(id) {
        return id ? loadMessage(id) : null;
    }

    async function fetchGroupMetadata(jid, groupMetadata) {
        jid = canonicalStoreJid(jid);
        if (!isJidGroup(jid)) return;
        if (!(jid in chats)) { setChat(jid, {}); return chats[jid]; }
        const isRequiredToUpdate = !chats[jid].metadata || Date.now() - (chats[jid].lastfetch || 0) > TIME_TO_DATA_STALE;
        if (isRequiredToUpdate) {
            const metadata = await groupMetadata?.(jid);
            if (metadata) Object.assign(chats[jid], { subject: metadata.subject, lastfetch: Date.now(), metadata });
        }
        return chats[jid].metadata;
    }

    function upsertMessage(jid, message, type = 'append') {
        // M19: escribir en la cubeta canónica; si ya existe una cubeta bajo
        // la otra forma (mensaje guardado antes de aprender el mapeo), seguir
        // ahí para no partir el historial en dos.
        const candidates = storeJidCandidates(jid);
        jid = candidates.find(k => k in messages) || candidates[0];
        if (!jid) return;
        learnPdoAlias(message);
        if (!(jid in messages)) messages[jid] = [];
        delete message.message?.messageContextInfo;
        delete message.message?.senderKeyDistributionMessage;
        const msg = loadMessage(jid, message.key.id);
        if (msg) Object.assign(msg, message);
        else if (type === 'append') {
            messages[jid].push(message);
            // Los más viejos están al inicio: recortar por ahí.
            if (messages[jid].length > MAX_MESSAGES_PER_CHAT) messages[jid].splice(0, messages[jid].length - MAX_MESSAGES_PER_CHAT);
        } else {
            messages[jid].unshift(message);
            // Los más viejos están al final: recortar por ahí.
            if (messages[jid].length > MAX_MESSAGES_PER_CHAT) messages[jid].length = MAX_MESSAGES_PER_CHAT;
        }
    }

    function bind(conn) {
        // M19: registrar la conn para canonizar claves con su caché LID→PN.
        attachChatViewer(conn);
        if (conn && !boundConns.includes(conn)) boundConns.push(conn);
        if (!conn.chats) conn.chats = {};

        conn.ev.on('messages.upsert', ({ messages: newMessages, type }) => {
            if (['append', 'notify'].includes(type)) {
                for (const msg of newMessages) {
                    const jid = msg.key.remoteJid?.decodeJid?.();
                    if (!jid || isJidBroadcast(jid)) continue;
                    upsertMessage(jid, proto.WebMessageInfo.fromObject(msg), type);
                }
            }
        });

        conn.ev.on('messages.update', updates => {
            for (const { key, update } of updates) {
                const jid = key.remoteJid?.decodeJid?.();
                learnPdoAlias({ key, messageStubParameters: update?.messageStubParameters });
                const message = loadMessage(jid, key.id);
                if (message) Object.assign(message, update);
            }
        });

        conn.ev.on('message-receipt.update', updates => {
            for (const { key, receipt } of updates) {
                const jid = key.remoteJid?.decodeJid?.();
                const message = loadMessage(jid, key.id);
                if (message) updateMessageWithReceipt(message, receipt);
            }
        });

        conn.ev.on('messages.reaction', updates => {
            for (const { key, reaction } of updates) {
                const jid = key.remoteJid?.decodeJid?.();
                const message = loadMessage(jid, key.id);
                if (message) updateMessageWithReaction(message, reaction);
            }
        });

        conn.ev.on('chats.set', ({ chats: newChats }) => {
            for (const chat of newChats) {
                const jid = chat.id.decodeJid();
                setChat(jid, chat);
            }
        });

        conn.ev.on('contacts.set', ({ contacts: newContacts }) => {
            for (const contact of newContacts) {
                const jid = contact.id.decodeJid();
                setChat(jid, contact);
            }
        });

        conn.ev.on('chats.upsert', newChats => {
            for (const chat of newChats) {
                const jid = chat.id.decodeJid();
                setChat(jid, chat);
            }
        });

        conn.ev.on('chats.update', updates => {
            for (const update of updates) {
                const jid = update.id.decodeJid();
                setChat(jid, update);
            }
        });

        conn.ev.on('presence.update', ({ id, presences: updates }) => {
            // M19: usar la clave canónica también aquí, porque setChat
            // remapa el jid y `chats[jid]` debe leerse con la misma clave.
            const jid = canonicalStoreJid(id.decodeJid());
            setChat(jid, {});
            const merged = { ...chats[jid].presences, ...updates };
            trimObjectToLimit(merged, MAX_PRESENCES_PER_CHAT);
            Object.assign(chats[jid], { presences: merged });
        });

        conn.ev.on('message-reaction.update', updates => {
            for (const update of updates) {
                const message = loadMessage(update.key.remoteJid, update.key.id);
                if (message) {
                    message.reactions = message.reactions || [];
                    message.reactions.push(update.reaction);
                }
            }
        });
    }

    function toJSON() {
        return { chats, messages };
    }

    function fromJSON(json) {
        Object.assign(chats, json.chats);
        trimObjectToLimit(chats, MAX_CHATS);
        for (const jid in json.messages) {
            const arr = json.messages[jid].map(m => m && proto.WebMessageInfo.fromObject(m));
            // M19: fusionar en la clave canónica las cubetas del mismo chat
            // guardadas en las dos formas (LID / teléfono).
            const key = canonicalStoreJid(jid);
            const merged = (messages[key] || []).concat(arr);
            // Conservar solo los más recientes (orden cronológico, append).
            messages[key] = merged.length > MAX_MESSAGES_PER_CHAT ? merged.slice(-MAX_MESSAGES_PER_CHAT) : merged;
        }
    }

    return { bind, loadMessage, loadMessageById, registerPdoAlias, toJSON, fromJSON, upsertMessage, fetchGroupMetadata };
}

export default makeInMemoryStore();

/* ---------------------------------------------------------- */

// Version Skid, backup
/*import {readFileSync, writeFileSync, existsSync} from 'fs';
const {initAuthCreds, BufferJSON, proto, jidNormalizedUser} = (await import('baileys')).default;
function bind(conn) {
  if (!conn.chats) conn.chats = {};
  function updateNameToDb(contacts) {
    if (!contacts) return;
    try {
      contacts = contacts.contacts || contacts;
      for (const contact of contacts) {
        const id = conn.decodeJid(contact.id);
        if (!id || id === 'status@broadcast') continue;
        let chats = conn.chats[id];
        if (!chats) chats = conn.chats[id] = {...contact, id};
        conn.chats[id] = {
          ...chats,
          ...({
            ...contact, id, ...(id.endsWith('@g.us') ?
                            {subject: contact.subject || contact.name || chats.subject || ''} :
                            {name: contact.notify || contact.name || chats.name || chats.notify || ''}),
          } || {}),
        };
      }
    } catch (e) {
      console.error(e);
    }
  }
  conn.ev.on('contacts.upsert', updateNameToDb);
  conn.ev.on('groups.update', updateNameToDb);
  conn.ev.on('contacts.update', updateNameToDb);
  conn.ev.on('chats.update', updateNameToDb);
  conn.ev.on('group-participants.update', async function updateParticipantsToDb({id, participants, action}) {
    // TODO: Handle group metadata and save them to cache
    if (!id) return;
    id = conn.decodeJid(id);
    if (id === 'status@broadcast') return;
    if (!(id in conn.chats)) conn.chats[id] = {id};
    const chats = conn.chats[id];
    chats.isChats = true;
    const groupMetadata = await conn.groupMetadata(id).catch((_) => null);
    if (!groupMetadata) return;
    chats.subject = groupMetadata.subject;
    chats.metadata = groupMetadata;
  });

  conn.ev.on('groups.update', async function groupUpdatePushToDb(groupsUpdates) {
    try {
      // TODO: Handle group metadata and save them to cache
      for (const update of groupsUpdates) {
        const id = conn.decodeJid(update.id);
        if (!id || id === 'status@broadcast') continue;
        const isGroup = id.endsWith('@g.us');
        if (!isGroup) continue;
        let chats = conn.chats[id];
        if (!chats) chats = conn.chats[id] = {id};
        chats.isChats = true;
        const metadata = await conn.groupMetadata(id).catch((_) => null);
        if (metadata) chats.metadata = metadata;
        if (update.subject || metadata?.subject) chats.subject = update.subject || metadata.subject;
      }
    } catch (e) {
      console.error(e);
    }
  });
}

const KEY_MAP = {
  'pre-key': 'preKeys',
  'session': 'sessions',
  'sender-key': 'senderKeys',
  'app-state-sync-key': 'appStateSyncKeys',
  'app-state-sync-version': 'appStateVersions',
  'sender-key-memory': 'senderKeyMemory',
};
function useSingleFileAuthState(filename, logger) {
  let creds; let keys = {}; let saveCount = 0;
  const saveState = (forceSave) => {
    logger?.trace('saving auth state');
    saveCount++;
    if (forceSave || saveCount > 5) {
      writeFileSync(
          filename,
          JSON.stringify({creds, keys}, BufferJSON.replacer, 2),
      );
      saveCount = 0;
    }
  };
  if (existsSync(filename)) {
    const result = JSON.parse(
        readFileSync(filename, {encoding: 'utf-8'}),
        BufferJSON.reviver,
    );
    creds = result.creds;
    keys = result.keys;
  } else {
    creds = initAuthCreds();
    keys = {};
  }

  return {
    state: {
      creds,
      keys: {
        get: (type, ids) => {
          const key = KEY_MAP[type];
          return ids.reduce(
              (dict, id) => {
                let value = keys[key]?.[id];
                if (value) {
                  if (type === 'app-state-sync-key') {
                    value = proto.AppStateSyncKeyData.fromObject(value);
                  }
                  dict[id] = value;
                }
                return dict;
              }, {},
          );
        },
        set: (data) => {
          for (const _key in data) {
            const key = KEY_MAP[_key];
            keys[key] = keys[key] || {};
            Object.assign(keys[key], data[_key]);
          }
          saveState();
        },
      },
    },
    saveState,
  };
}
function loadMessage(jid, id = null) {
  let message = null;
  if (jid && !id) {
    id = jid;
    const filter = (m) => m.key?.id == id;
    const messages = {};
    const messageFind = Object.entries(messages)
        .find(([, msgs]) => {
          return msgs.find(filter);
        });
    message = messageFind?.[1]?.find(filter);
  } else {
    jid = jid?.decodeJid?.();
    const messages = {};
    if (!(jid in messages)) return null;
    message = messages[jid].find((m) => m.key.id == id);
  }
  return message ? message : null;
}
export default {
  bind,
  loadMessage,
};*/
