import { promises as fs } from 'fs';
import { join } from 'path';

const handler = async (m, { conn, usedPrefix, __dirname, isPrems }) => {
        const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje || 'es';
        let _translate;
        try {
            _translate = JSON.parse(await fs.readFile(`./src/languages/${idioma}/${m.plugin}.json`));
        } catch {
            // El menú por idioma no existe en todos los idiomas: usar el de español.
            _translate = JSON.parse(await fs.readFile(`./src/languages/es/${m.plugin}.json`));
        }
        const tradutor = _translate.plugins.menu;

    try {
        const username = '@' + m.sender.split('@')[0];
        if (usedPrefix == 'a' || usedPrefix == 'A') return;

        const more = String.fromCharCode(8206);
        const readMore = more.repeat(4001); 
            
        const d = new Date(new Date().getTime() + 3600000);
        
        const localeMap = {
            'es': 'es-ES',
            'en': 'en-US',
            'ar': 'ar-SA',
            'fr': 'fr-FR',
            'pt-br': 'pt-BR',
            'ru': 'ru-RU'
        };
        
        const locale = localeMap[idioma.toLowerCase()] || 'es-ES';
        
        let week, date;
        try {
            week = d.toLocaleDateString(locale, { weekday: 'long' });
            date = d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
        } catch (error) {
            week = d.toLocaleDateString('es-ES', { weekday: 'long' });
            date = d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
        }
        
        // El uptime es el de ESTA conexión, no el del proceso: el bot
        // principal y los sub-bots comparten proceso, así que con
        // process.uptime() todos mostraban lo mismo. Los sub-bots
        // guardan su inicio en conn.uptime; el principal usa el
        // uptime del proceso (que es el suyo).
        const _uptime = conn.uptime ? Date.now() - new Date(conn.uptime).getTime() : process.uptime() * 1000;
        const uptime = clockString(_uptime);

        // Principal o sub-bot: la etiqueta del menú, con el número
        // del sub-bot para distinguirlo del principal.
        const isSubBot = conn.user?.jid && global.conn?.user?.jid && conn.user.jid !== global.conn.user.jid;
        const botNumber = conn.user?.jid?.split('@')[0] || '';
        const botType = isSubBot
            ? (tradutor.bot_type_sub || 'Sub-bot') + (botNumber ? ' • +' + botNumber : '')
            : (tradutor.bot_type_main || 'Bot principal');

        // Personalización por sub-bot (Serbot Fase 3): nombre, texto e
        // imagen del menú propios, sin afectar al principal ni a los
        // demás sub-bots. La config vive en ./jadibts/<número>/.
        let subConfig = null;
        if (isSubBot) {
            try {
                const { getSubBotConfig } = await import('../src/libraries/subbotConfig.js');
                subConfig = getSubBotConfig(botNumber);
            } catch {}
        }
        const botName = subConfig?.name || '𝐓𝐡𝐞 𝐌𝐲𝐬𝐭𝐢𝐜 - 𝐁𝐨𝐭';
        const rtotalreg = Object.values(global.db.data.users).filter(user => user.registered == true).length;
        const rtotal = Object.keys(global.db.data.users).length || '0';

        const tags = tradutor.tags || {};
        
        const extrasCommands = {
            'info': [
                `${usedPrefix}menuaudios`,
                `${usedPrefix}menuanimes`,
                `${usedPrefix}labiblia`,
                `${usedPrefix}lang`,
                `${usedPrefix}infobot`,
                `${usedPrefix}script`,
                `${usedPrefix}estado`,
                `${usedPrefix}join <wagp_url>`,
                `${usedPrefix}fixmsgespera`,
                `bot (sin prefijo)`
            ],
            'jadibot': [
                `${usedPrefix}serbot --code`
            ],
            'xp': [
                `${usedPrefix}cofre`,
                `${usedPrefix}balance`,
                `${usedPrefix}claim`,
                `${usedPrefix}lb`,
                `${usedPrefix}myns`,
                `${usedPrefix}perfil`,
                `${usedPrefix}crime`
            ],
            'game': [
                `${usedPrefix}mates <noob/easy/medium/hard/extreme/impossible/impossible2>`,
                `${usedPrefix}ppt <papel/tijera/piedra>`,
                `${usedPrefix}suitpvp <@tag>`,
                `${usedPrefix}ttt`,
                `${usedPrefix}delttt`,
                `${usedPrefix}akinator`,
                `${usedPrefix}wordfind`,
                `${usedPrefix}cancion`,
                `${usedPrefix}pista`,
                `${usedPrefix}glx (RPG Mundo)`,
            ],
            'group': [
                `${usedPrefix}enable welcome`,
                `${usedPrefix}disable welcome`,
                `${usedPrefix}enable modohorny`,
                `${usedPrefix}disable modohorny`,
                `${usedPrefix}enable antilink`,
                `${usedPrefix}disable antilink`,
                `${usedPrefix}enable antilink2`,
                `${usedPrefix}disable antilink2`,
                `${usedPrefix}enable detect`,
                `${usedPrefix}disable detect`,
                `${usedPrefix}enable audios`,
                `${usedPrefix}disable audios`,
                `${usedPrefix}enable autosticker`,
                `${usedPrefix}disable autosticker`,
                `${usedPrefix}enable antiviewonce`,
                `${usedPrefix}disable antiviewonce`,
                `${usedPrefix}enable antitoxic`,
                `${usedPrefix}disable antitoxic`,
                `${usedPrefix}enable antitraba`,
                `${usedPrefix}disable antitraba`,
                `${usedPrefix}enable antiarabes`,
                `${usedPrefix}disable antiarabes`,
                `${usedPrefix}enable modoadmin`,
                `${usedPrefix}disable modoadmin`,
                `${usedPrefix}enable antidelete`,
                `${usedPrefix}disable antidelete`
            ],
            'downloader': [
                `${usedPrefix}spotify <txt>`,
                `${usedPrefix}facebook <url>`,
                `${usedPrefix}instagram <url>`,
                `${usedPrefix}tiktok <url>`,
                `${usedPrefix}tiktokimg <url>`,
                `${usedPrefix}pptiktok <usr>`,
                `${usedPrefix}mediafire <url>`,
                `${usedPrefix}gitclone <url>`,
                `${usedPrefix}gdrive <url>`,
                `${usedPrefix}twitter <url>`,
                `${usedPrefix}ringtone <txt>`,
                `${usedPrefix}soundcloud <txt>`,
                `${usedPrefix}stickerpack <url>`,
                `${usedPrefix}dapk2 <url>`
            ],
            'search': [
                `${usedPrefix}modapk <txt>`,
                `${usedPrefix}stickersearch <txt>`,
                `${usedPrefix}stickersearch2 <txt>`,
                `${usedPrefix}animeinfo <txt>`,
                `${usedPrefix}cuevana <text>`,
                `${usedPrefix}cuevanaInfo <link>`
            ],
            'effects': [
                `${usedPrefix}logos <efecto> <txt>`,
                `${usedPrefix}pixelar`
            ],
            'img': [
                `${usedPrefix}wpmontaña`,
                `${usedPrefix}pubg`,
                `${usedPrefix}wpgaming`,
                `${usedPrefix}wpaesthetic`,
                `${usedPrefix}wpaesthetic2`,
                `${usedPrefix}wprandom`,
                `${usedPrefix}wallhp`,
                `${usedPrefix}wpvehiculo`,
                `${usedPrefix}wpmoto`,
                `${usedPrefix}coffee`,
                `${usedPrefix}pentol`,
                `${usedPrefix}caricatura`,
                `${usedPrefix}ciberespacio`,
                `${usedPrefix}technology`,
                `${usedPrefix}doraemon`,
                `${usedPrefix}hacker`,
                `${usedPrefix}planeta`,
                `${usedPrefix}randomprofile`
            ],
            'tools': [
                `${usedPrefix}ocr`,
                `${usedPrefix}inspect <wagc_url>`,
                `${usedPrefix}chatgpt <txt>`,
                `${usedPrefix}exploit <txt>`,
                `${usedPrefix}dall-e <txt>`,
                `${usedPrefix}spamwa <num|txt|cant>`,
                `${usedPrefix}readviewonce <img/video>`,
                `${usedPrefix}clima <país> <ciudad>`,
                `${usedPrefix}encuesta <txt1|txt2>`,
                `${usedPrefix}whatmusic <audio>`,
                `${usedPrefix}readqr <img>`,
                `${usedPrefix}styletext <txt>`,
                `${usedPrefix}nowa <num>`,
                `${usedPrefix}horario`,
                `${usedPrefix}igstalk <usr>`,
                `${usedPrefix}del <msj>`
            ],
            'converter': [
                `${usedPrefix}toptt <video / audio>`
            ],
            'sticker': [
                `${usedPrefix}scircle <img>`,
                `${usedPrefix}sremovebg <img>`,
                `${usedPrefix}ttp2 <txt>`,
                `${usedPrefix}slap <@tag>`,
                `${usedPrefix}dado`,
                `${usedPrefix}stickermarker <efecto> <img>`,
                `${usedPrefix}stickerfilter <efecto> <img>`
            ],
            'owner': [
                `${usedPrefix}dsowner`,
                `${usedPrefix}autoadmin`,
                `${usedPrefix}leavegc`,
                `${usedPrefix}addowner <@tag / num>`,
                `${usedPrefix}delowner <@tag / num>`,
                `${usedPrefix}block <@tag / num>`,
                `${usedPrefix}unblock <@tag / num>`,
                `${usedPrefix}enable restrict`,
                `${usedPrefix}disable restrict`,
                `${usedPrefix}enable autoread`,
                `${usedPrefix}disable autoread`,
                `${usedPrefix}enable public`,
                `${usedPrefix}disable public`,
                `${usedPrefix}enable pconly`,
                `${usedPrefix}disable pconly`,
                `${usedPrefix}enable gconly`,
                `${usedPrefix}disable gconly`,
                `${usedPrefix}enable anticall`,
                `${usedPrefix}disable anticall`,
                `${usedPrefix}enable antiprivado`,
                `${usedPrefix}disable antiprivado`,
                `${usedPrefix}enable modejadibot`,
                `${usedPrefix}disable modejadibot`,
                `${usedPrefix}enable audios_bot`,
                `${usedPrefix}disable audios_bot`,
                `${usedPrefix}enable antispam`,
                `${usedPrefix}disable antispam`,
                `${usedPrefix}resetuser <@tag>`,
                `${usedPrefix}banuser <@tag>`,
                `${usedPrefix}dardiamantes <@tag> <cant>`,
                `${usedPrefix}añadirxp <@tag> <cant>`,
                `${usedPrefix}bcbot <txt>`,
                `${usedPrefix}banlist`,
                `${usedPrefix}addprem2 <@tag> <time>`,
                `${usedPrefix}addprem3 <@tag> <time>`,
                `${usedPrefix}addprem4 <@tag> <time>`,
                `${usedPrefix}listcmd`,
                `${usedPrefix}addcmd <txt>`,
                `${usedPrefix}delcmd`,
                `${usedPrefix}msg <txt>`,
                `${usedPrefix}setppbot <reply to img>`
            ]
        };

        let user = global.db.data.users[m.sender];
        let exp = user.exp ? user.exp : 0
        let limit = user.limit ? user.limit : 0;
        let level = user.level ? user.level : 0;
        let role = user.role ? user.role : 'Nuevo';
        let money = user.money ? user.money : 0;
        let joincount = user.joincount ? user.joincount : 0;

        const defaultMenu = {
            before: (subConfig?.menuText || tradutor.menu_header || '')
                .replace('@username', username)
                .replace('@author', global.author || 'Desconocido')
                .replace('@owner', global.owner?.[0]?.[0] || '000000000000')
                .replace('@week', week)
                .replace('@date', date)
                .replace('@uptime', uptime)
                .replace('@bottype', botType)
                .replace('@botname', botName)
                .replace('@rtotal', rtotal)
                .replace('@rtotalreg', rtotalreg),
            
            user_info: '\n' + (tradutor.user_info || '')
                .replace('@level', level)
                .replace('@exp', exp)
                .replace('@role', role || 'Nuevo')
                .replace('@limit', limit)
                .replace('@money', money)
                .replace('@joincount', joincount)
                .replace('@premium', user.premiumTime > 0 ? 
                    (tradutor.premium?.yes || '✅') : 
                    (isPrems ? (tradutor.premium?.yes || '✅') : (tradutor.premium?.no || '❌'))),
            
            header: (tradutor.section_header).replace('@category', '%category'),
            body: (tradutor.command_item).replace('@cmd', '%cmd').replace('@islimit', '%islimit'),
            footer: tradutor.section_footer,
            after: ''
        };

        // Comandos base que tienen variante con uso en extras (p. ej.
        // "enable welcome", "gdrive <url>"). Para esos, la entrada
        // simple del automático no se muestra: la variante con uso la
        // reemplaza, así el comando sale una sola vez y con su uso.
        // Las banderas (--code) y las notas entre paréntesis
        // ("bot (sin prefijo)") no cuentan como variante con uso:
        // se conservan junto al comando.
        const usageBases = new Set();
        for (const list of Object.values(extrasCommands)) {
            for (const extraCmd of list) {
                // Los extras traen el prefijo (".gdrive <url>"): quitarlo
                // para comparar con el help, que no lo trae ("gdrive").
                const firstToken = extraCmd.split(' ')[0];
                let baseCmd = firstToken;
                if (baseCmd.startsWith(usedPrefix)) baseCmd = baseCmd.slice(usedPrefix.length);
                const rest = extraCmd.slice(firstToken.length).trim();
                if (rest && !rest.startsWith('--') && !rest.startsWith('(')) {
                    usageBases.add(baseCmd);
                }
            }
        }

        let help = Object.values(global.plugins).filter(plugin => !plugin.disabled).map(plugin => {
            let pluginHelp = Array.isArray(plugin.help) ? plugin.help : [plugin.help];
            // Quitar la entrada simple si hay variante con uso en extras.
            pluginHelp = pluginHelp.filter(h => {
                if (!h || typeof h !== 'string') return false;
                // Si el help ya trae uso (<...> o espacio), se conserva.
                if (h.includes('<') || h.includes(' ')) return true;
                return !usageBases.has(h.split(' ')[0]);
            });
            return {
                help: pluginHelp,
                tags: Array.isArray(plugin.tags) ? plugin.tags : [plugin.tags],
                prefix: 'customPrefix' in plugin,
                limit: plugin.limit,
                enabled: !plugin.disabled,
            }
        }).filter(menu => menu.help && menu.help.length > 0);

        conn.menu = conn.menu || {};
        let before = conn.menu.before || defaultMenu.before + '\n' + defaultMenu.user_info;
        let header = conn.menu.header || defaultMenu.header;
        let body = conn.menu.body || defaultMenu.body;
        let footer = conn.menu.footer || defaultMenu.footer;
        let after = conn.menu.after || defaultMenu.after;

        let _text = [
            before + readMore,
            ...Object.keys(tags).map(tag => {
                let pluginCommands = help.filter(menu => menu.tags && menu.tags.includes(tag) && menu.help).map(menu => {
                    return menu.help.map(help => {
                        return body.replace(/%cmd/g, menu.prefix ? help : '%p' + help)
                            .replace(/%islimit/g, menu.limit ? '⭐' : '')
                            .trim()
                    }).join('\n')
                });

                let categoryCommands = [...pluginCommands];

                if (extrasCommands[tag]) {
                    let existingCommands = new Set();
                    let existingLines = new Set();
                    pluginCommands.forEach(cmdGroup => {
                        cmdGroup.split('\n').forEach(line => {
                            let match = line.match(/□\s+(.+)/);
                            if (match) {
                                let full = match[1].replace(/%p/g, usedPrefix).trim();
                                existingLines.add(full);
                                existingCommands.add(full.split(' ')[0]);
                            }
                        });
                    });

                    // Un extra se quita si es el comando simple
                    // (sin uso) y ya está en el automático, o si es
                    // idéntico a una línea del automático (mismo uso).
                    // Las variantes con uso, las banderas (--code) y las
                    // notas ("bot (sin prefijo)") se conservan siempre.
                    let filteredExtras = extrasCommands[tag].filter(extraCmd => {
                        let baseCmd = extraCmd.split(' ')[0];
                        let rest = extraCmd.slice(baseCmd.length).trim();
                        if (existingLines.has(extraCmd.trim())) return false;
                        if (rest) return true;
                        return !existingCommands.has(baseCmd);
                    });

                    if (filteredExtras.length > 0) {
                        categoryCommands.push(
                            ...filteredExtras.map(cmd =>
                                body.replace(/%cmd/g, cmd).replace(/%islimit/g, '').trim()
                            )
                        );
                    }
                }

                return categoryCommands.length > 0
                    ? header.replace(/%category/g, tags[tag] || tag.toUpperCase()) + '\n' + categoryCommands.join('\n') + '\n' + footer
                    : '';
            }).filter(section => section !== ''),
            after
        ].join('\n');

        let text = typeof conn.menu == 'string' ? conn.menu : typeof conn.menu == 'object' ? _text : '';
        let replace = {
            '%': '%',
            p: usedPrefix,
            taguser: '@' + m.sender.split("@s.whatsapp.net")[0],
            me: await conn.getName(conn.user.jid),
            name: await conn.getName(m.sender)
        };
        
        text = text.replace(new RegExp(`%(${Object.keys(replace).sort((a, b) => b.length - a.length).join`|`})`, 'g'), (_, name) => '' + replace[name]);

        let pp;
        const imageMap = {'es': global.imagen1, 'en': global.imagen4, 'ar': global.imagen5 };
        
        pp = imageMap[idioma.toLowerCase()] || global.imagen1;
        // Imagen propia del sub-bot (Serbot Fase 3): si tiene una,
        // el menú sale con esa foto en vez de la del bot principal.
        if (subConfig?.menuImage) {
            try {
                const { getSubBotMenuImage } = await import('../src/libraries/subbotConfig.js');
                const custom = getSubBotMenuImage(botNumber);
                if (custom) pp = custom;
            } catch {}
        }

        await conn.sendMessage(m.chat, { image: pp , caption: text.trim(), mentions: [m.sender] }, { quoted: m });
    } catch (e) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
        await m.reply(`${tradutor?.error_message} ${e.message}`);
    }
};

handler.help = ['menu'];
handler.tags = ['info'];
handler.command = /^(menu|help|comandos|commands|cmd|cmds)$/i;
export default handler;

function clockString(ms) {
    const h = isNaN(ms) ? '--' : Math.floor(ms / 3600000);
    const m = isNaN(ms) ? '--' : Math.floor(ms / 60000) % 60;
    const s = isNaN(ms) ? '--' : Math.floor(ms / 1000) % 60;
    return [h, m, s].map(v => v.toString().padStart(2, 0)).join(':');
}
