const {
  proto,
  generateWAMessage,
  areJidsSameUser,
} = await import('baileys');

export async function all(m, chatUpdate) {
  if (m.isBaileys) return;
  if (!m.message) return;
  if (!m.message || !m.msg || !m.msg.fileSha256) return;
  if (!(Buffer.from(m.msg.fileSha256).toString('base64') in global.db.data.sticker)) return;

  const hash = global.db.data.sticker[Buffer.from(m.msg.fileSha256).toString('base64')];
  const {text, mentionedJid} = hash;
  const messages = await generateWAMessage(m.chat, {text: text, mentions: mentionedJid}, {
    userJid: this.user.id,
    quoted: m.quoted && m.quoted.fakeObj,
  });
  // M8: === fallaba cuando m.sender es el PN resuelto y conn.user.id
  // es la forma LID del bot (o viceversa): un mensaje propio quedaba
  // con fromMe=false y se reprocesaba. areJidsSameUser ya se importaba
  // arriba y no se usaba.
  messages.key.fromMe = m.isBaileys || areJidsSameUser(m.sender, m.conn?.user?.id)
  messages.key.id = m.key.id; 
  messages.pushName = m.pushName;
  if (m.isGroup) messages.participant = m.sender;
  const msg = {
    ...chatUpdate,
    messages: [proto.WebMessageInfo.fromObject(messages)],
    type: 'append',
  };
  this.ev.emit('messages.upsert', msg);
}
 
