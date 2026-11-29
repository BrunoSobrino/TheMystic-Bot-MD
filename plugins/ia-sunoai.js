import fs from 'fs';
import { join } from 'path';
import { writeFileSync, existsSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import axios from 'axios';
import fetch from 'node-fetch';
import NodeID3 from 'node-id3';
import { randomUUID } from 'crypto';
const uuidv4 = () => randomUUID();
// Baileys 7 es ESM y no tiene export default: `(await
// import("baileys")).default` era undefined y reventaba al cargar
// el plugin. Se desestructura del namespace directamente.
const { generateWAMessageFromContent, prepareWAMessageMedia } = await import("baileys");

let tradutorGlobal = null;

const handler = async (m, { conn, args }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.ia_sunoai
        tradutorGlobal = tradutor;
    try {
        if (!args[0]) throw tradutor.texto1;
        
        const input = args.join(' ');
        const [prompt, customTags] = input.split('|').map(part => part.trim());
        
        if (!prompt) throw tradutor.texto2;
        
        m.reply(tradutor.texto3);
        
        // Generar la canción con la API Sonu
        const song = await generateMusicWithSonu(prompt, customTags || 'pop, romántico');
        
        if (!song) throw tradutor.texto4;
        
        const [audioBuffer, thumbnailBuffer] = await Promise.all([
            fetch(song.audio_url).then(res => res.arrayBuffer()).then(ab => Buffer.from(ab)),
            fetch(song.image_url).then(res => res.arrayBuffer()).then(ab => Buffer.from(ab))
        ]);
               
        const tags = {
            title: song.title,
            artist: 'IA Musical',
            album: tradutor.texto8,
            APIC: {
                mime: 'image/png',
                type: {
                    id: 3,
                    name: 'front cover'
                },
                description: 'Cover Art',
                imageBuffer: thumbnailBuffer
            },
            year: new Date().getFullYear().toString(),
            genre: song.tags,
            comment: {
                language: 'spa',
                text: `${tradutor.texto6[0]}${song.tags}${tradutor.texto6[1]}${song.duration}${tradutor.texto6[2]}`
            }
        };
        
        if (song.lyrics) {
            tags.unsynchronisedLyrics = {
                language: 'spa',
                text: `${tradutor.texto7[0]}${song.title}${tradutor.texto7[1]}${song.lyrics}`.substring(0, 5000)
            };
        }
        
        const taggedBuffer = NodeID3.write(tags, audioBuffer);
                
        const tmpDir = tmpdir();
        const audioPath = join(tmpDir, `${song.title.replace(/[^a-z0-9]/gi, '_')}.mp3`);
        writeFileSync(audioPath, taggedBuffer);
        
        const thumbnailMessage = await prepareWAMessageMedia({ image: { url: song.image_url } }, { upload: conn.waUploadToServer });
        const documentMessage = await prepareWAMessageMedia({ 
            document: {
                url: audioPath,
                mimetype: 'audio/mpeg',
                fileName: `${sanitizeFileName(song.title.substring(0, 64))}.mp3`, 
                fileLength: taggedBuffer.length,
                title: song.title.substring(0, 64), 
                ptt: false 
            }
        }, { upload: conn.waUploadToServer, mediaType: 'document' });

        const mesg = generateWAMessageFromContent(m.chat, {
            documentMessage: {
                ...documentMessage.documentMessage,
                mimetype: 'audio/mpeg',
                title: song.title.substring(0, 64),
                fileName: `${sanitizeFileName(song.title.substring(0, 64))}.mp3`, 
                jpegThumbnail: thumbnailMessage.imageMessage.jpegThumbnail,
                mediaKeyTimestamp: Math.floor(Date.now() / 1000),
            }
        }, { userJid: conn.user.jid, quoted: m });
                
        await conn.relayMessage(m.chat, mesg.message, { messageId: mesg.key.id });
        
        setTimeout(() => {
            if (existsSync(audioPath)) unlinkSync(audioPath);
        }, 5000);
        
    } catch (error) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, error)).catch(() => {});
        console.error('Error en el handler:', error);
        m.reply(`${tradutor.texto5}${error.message || error}`);
    }
};

handler.help = ['sunoai <descripción> | [tags opcionales]'];
handler.tags = ['ai'];
handler.command = /^(musicaia|musicaai|aimusic|genmusic|sunoai|sunoia)$/i;
handler.help = ['musicaia', 'musicaai', 'aimusic', 'genmusic', 'sunoai', 'sunoia'];
export default handler;

/* Credits to @NB_SCRIPT ~ en WhatsApp: https://whatsapp.com/channel/0029Vb5EZCjIiRotHCI1213L */

const sonu = {
  api: {
    base: 'https://musicai.apihub.today/api/v1',
    endpoints: {
      register: '/users',
      create: '/song/create',
      checkStatus: '/song/user'
    }
  },

  headers: {
    'user-agent': 'NB Android/1.0.0',
    'content-type': 'application/json',
    'accept': 'application/json',
    'x-platform': 'android',
    'x-app-version': '1.0.0',
    'x-country': 'ID',
    'accept-language': 'id-ID',
    'x-client-timezone': 'Asia/Jakarta'
  },

  deviceId: uuidv4(),
  userId: null,
  fcmToken: 'eqnTqlxMTSKQL5NQz6r5aP:APA91bHa3CvL5Nlcqx2yzqTDAeqxm_L_vIYxXqehkgmTsCXrV29eAak6_jqXv5v1mQrdw4BGMLXl_BFNrJ67Em0vmdr3hQPVAYF8kR7RDtTRHQ08F3jLRRI',

  register: async function() {
    const msgId = uuidv4();
    const time = Date.now().toString();
    const header = {
      ...this.headers,
      'x-device-id': this.deviceId,
      'x-request-id': msgId,
      'x-message-id': msgId,
      'x-request-time': time
    };

    try {
      const response = await axios.put(
        `${this.api.base}${this.api.endpoints.register}`,
        {
          deviceId: this.deviceId,
          fcmToken: this.fcmToken
        },
        { headers: header }
      );
      this.userId = response.data.id;
      return {
        success: true,
        code: 200,
        result: { userId: this.userId }
      };
    } catch (err) {
      return {
        success: false,
        code: err.response?.status || 500,
        result: { error: err.message }
      };
    }
  },

  create: async function({ title, mood, genre, lyrics, gender }) {
    if (!title || title.trim() === '') {
      return {
        success: false,
        code: 400,
        result: { error: tradutorGlobal?.texto9 || "El título no puede estar vacío" }
      };
    }
    if (!lyrics || lyrics.trim() === '') {
      return {
        success: false,
        code: 400,
        result: { error: tradutorGlobal?.texto10 || "Se requieren letras para generar la canción" }
      };
    }
    if (lyrics.length > 1500) {
      return {
        success: false,
        code: 400,
        result: { error: tradutorGlobal?.texto11 || "Las letras no pueden exceder los 1500 caracteres"}
      };
    }

    const msgId = uuidv4();
    const time = Date.now().toString();
    const header = {
      ...this.headers,
      'x-device-id': this.deviceId,
      'x-client-id': this.userId,
      'x-request-id': msgId,
      'x-message-id': msgId,
      'x-request-time': time
    };

    const body = {
      type: 'lyrics',
      name: title,
      lyrics: lyrics
    };
    if (mood && mood.trim() !== '') body.mood = mood;
    if (genre && genre.trim() !== '') body.genre = genre;
    if (gender && gender.trim() !== '') body.gender = gender;

    try {
      const response = await axios.post(
        `${this.api.base}${this.api.endpoints.create}`,
        body,
        { headers: header }
      );

      return {
        success: true,
        code: 200,
        result: { songId: response.data.id }
      };
    } catch (err) {
      return {
        success: false,
        code: err.response?.status || 500,
        result: { error: err.message }
      };
    }
  },

  task: async function(songId) {
    const header = {
      ...this.headers,
      'x-client-id': this.userId
    };

    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const statusUpdater = createStatusUpdater();

    try {
      let attempt = 0;
      let found = null;

      while (true) {
        const response = await axios.get(
          `${this.api.base}${this.api.endpoints.checkStatus}`,
          {
            params: {
              userId: this.userId,
              isFavorite: false,
              page: 1,
              searchText: ''
            },
            headers: header
          }
        );

        found = response.data.datas.find(song => song.id === songId);
        if (!found) {
          statusUpdater.clear();
          return {
            success: false,
            code: 404,
            result: { error: tradutorGlobal?.texto12 || "No se encontró la canción generada" }
          };
        }

        statusUpdater.update(`🔄 [${++attempt}] Status: ${found.status} | Progreso: ${found.url ? '✅ Completado' : '⏳ En proceso...'}`);

        if (found.url) {
          statusUpdater.clear();
          return {
            success: true,
            code: 200,
            result: {
              status: found.status,
              songId: found.id,
              title: found.name,
              username: found.username,
              url: found.url,
              thumbnail: found.thumbnail_url
            }
          };
        }

        await delay(3000);
      }
    } catch (err) {
      statusUpdater.clear();
      return {
        success: false,
        code: err.response?.status || 500,
        result: { error: err.message }
      };
    }
  }
};

async function generateMusicWithSonu(prompt, tags = 'pop, romántico') {
    try {
        if (!sonu.userId) {
            const registration = await sonu.register();
            if (!registration.success) {
                throw new Error(tradutorGlobal?.texto13 || 'No se pudo registrar en el servicio de música');
            }
        }

        const basicLyrics = `Canción generada sobre: ${prompt}`;

        const creation = await sonu.create({
            title: prompt.substring(0, 64) || 'Cancion_IA',
            genre: tags,
            lyrics: basicLyrics,
            mood: 'happy',
            gender: 'male'
        });

        if (!creation.success) {
            throw new Error(creation.result.error || tradutorGlobal?.texto15 || 'Error al crear la canción');
        }

        const taskResult = await sonu.task(creation.result.songId);
        if (!taskResult.success) {
            throw new Error(taskResult.result.error || tradutorGlobal?.texto14 || 'Error al generar la canción');
        }

        return {
            audio_url: taskResult.result.url,
            image_url: taskResult.result.thumbnail || 'https://images.wondershare.es/dc/AI/Inteligencia_Artificial_Musical.png',
            title: prompt.substring(0, 64) || 'Cancion_IA',
            tags: tags,
            lyrics: basicLyrics,
            duration: 180
        };
    } catch (error) {
        console.error('Error en generateMusicWithSonu:', error);
        throw new Error(error.message || tradutorGlobal?.texto14 || 'Error al generar la canción');
    }
}

function sanitizeFileName(str) {
    return str.replace(/[\/\\|:*?"<>]/g, '').trim();
}

const createStatusUpdater = () => {
  let lastMessage = '';
  return {
    update: (message) => {
      process.stdout.write('\r' + ' '.repeat(lastMessage.length));
      process.stdout.write('\r' + message);
      lastMessage = message;
    },
    clear: () => {
      process.stdout.write('\r' + ' '.repeat(lastMessage.length) + '\r');
      lastMessage = '';
    }
  };
};
