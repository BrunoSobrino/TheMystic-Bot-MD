// Objetivo de comandos de grupo (promote/demote): se resuelve UNA
// vez, en este orden: mención real > mensaje citado > número
// escrito. La validación de longitud (11-13 dígitos) es SOLO para el
// número escrito a mano: una mención LID trae 14-16 dígitos en el
// texto ("@1192...") y el parser viejo la validaba como teléfono,
// avisaba "número incorrecto" y no llegaba a la mención válida.
// Devuelve { user, source } o { error: 'usage' | 'invalid-number' }.
export async function resolveGroupTarget(m, text) {
  const mentioned = await m?.mentionedJid;
  if (Array.isArray(mentioned) && mentioned[0]) {
    return { user: mentioned[0], source: 'mention' };
  }
  const quotedSender = m?.quoted ? await m.quoted.sender : null;
  if (quotedSender) return { user: quotedSender, source: 'quoted' };

  const written = String(text || '').trim();
  if (!written) return { error: 'usage' };
  // Número escrito: solo dígitos con +, espacios, guiones o
  // paréntesis de adorno; cualquier otra cosa no es un objetivo.
  if (!/^\+?[\d\s()-]+$/.test(written)) return { error: 'invalid-number' };
  const digits = written.replace(/\D/g, '');
  if (digits.length < 11 || digits.length > 13) return { error: 'invalid-number' };
  return { user: `${digits}@s.whatsapp.net`, source: 'number' };
}
