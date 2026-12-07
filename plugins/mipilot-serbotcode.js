import fs from "fs"


async function handler(m, {usedPrefix}) {
    const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.mipilot_serbotcode

    // B11: quitar el :N antes de sacar dígitos, como en
    // mipilot-serbot.js (patrón de mipilot-subbotconfig.js:34): si el
    // sub-bot se creó con el uniqid con :5, el token no se encontraba.
    const user = String(m.sender || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    if (fs.existsSync("./jadibts/" + user + "/creds.json")) {
        let token = Buffer.from(fs.readFileSync("./jadibts/" + user + "/creds.json"), "utf-8").toString("base64")
        await m.reply(tradutor.texto1)
        await m.reply(token)
    } else {
        await m.reply(`${tradutor.texto2[0]} ${usedPrefix}jadibot ${tradutor.texto2[1]}`)
    }
  }
  handler.command = handler.help = ['token', 'gettoken', 'serbottoken'];
  handler.tags = ['jadibot'];
  handler.private = true
  export default handler;
  