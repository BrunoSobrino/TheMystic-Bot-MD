/*
 * Activación en el bot de los ports Elaina 1.5.0 de Baileys2027
 * (PR #20, fases 0-5).
 *
 * La librería trae todo apagado por defecto. Este módulo concentra lo
 * que el bot sí tiene que encender o conectar:
 * - viewOnce.placeholderResend + viewOnce.spoofAndroid en cada socket
 *   (principal y sub-bots). En una librería vieja la opción se ignora,
 *   así que pasarla no rompe nada antes de actualizar Baileys.
 * - Metadata de media saliente (seconds/dimensiones) cuando el helper
 *   nuevo existe; si no, el contenido sale tal cual, como antes.
 * - Diagnóstico de disponibilidad para `.probar viewonce`, sin llamar
 *   a la red: newsletter/catálogo se reportan por presencia de métodos
 *   en el socket, no se ejecutan desde la prueba.
 *
 * Lo demás de las fases 0-3 ya actúa dentro de la librería al
 * actualizarla (tema stock 2027/trim, AiRich edit=1 y GenAI sin
 * unifiedResponse en la primera stanza, metadata en
 * prepareWAMessageMedia, newsletter/catálogo por MEX GraphQL): el bot
 * no necesita encenderlo aparte, solo ejercitarlo con `.probar`.
 */

export const ELAINA150_VIEW_ONCE_OPTIONS = Object.freeze({
  placeholderResend: true,
  spoofAndroid: true,
});

/** Copia fresca para cada socket (la librería puede mutar su config). */
export function elaina150ViewOnceOptions() {
  return { ...ELAINA150_VIEW_ONCE_OPTIONS };
}

/**
 * Flip Web->Android de la tupla browser: CANCELADO mientras
 * spoofAndroid esté activo (instrucción de Bruno, 2026-12-13, para
 * probar el spoof de verdad). Con el spoof, el login ya va como
 * Android aunque la tupla de pareo/reconexión siga Web, así que
 * pickBrowser()/pickSubBrowser() ya no cambian a ['Android', ...]
 * al registrarse la sesión, tampoco en modo --web.
 *
 * Para reactivar el flip si el spoof falla: poner spoofAndroid en
 * false arriba (una línea) y reiniciar; el flip vuelve solo, con
 * sus guardas H3 de siempre. O revertir este commit.
 */
export function elaina150ShouldFlipToAndroid() {
  return !ELAINA150_VIEW_ONCE_OPTIONS.spoofAndroid;
}

const isFn = (value) => typeof value === 'function';

/**
 * Completa seconds/width/height de un envío de audio/video en Buffer
 * usando los parsers puros nuevos (fase 1), solo si existen y solo en
 * los campos que faltan. Cualquier fallo deja el contenido intacto:
 * la metadata es una mejora, nunca debe tumbar un envío.
 */
export async function enrichElaina150Media(content, baileys = {}) {
  if (!content || typeof content !== 'object') return content;
  try {
    if (Buffer.isBuffer(content.video) && isFn(baileys.getVideoMetadata)
      && (content.seconds === undefined || !content.width || !content.height)) {
      const meta = await baileys.getVideoMetadata(content.video);
      if (meta) {
        const next = { ...content };
        if (next.seconds === undefined && meta.seconds) next.seconds = meta.seconds;
        if (!next.width && meta.width && meta.height) {
          next.width = meta.width;
          next.height = meta.height;
        }
        return next;
      }
    }
    if (Buffer.isBuffer(content.audio) && isFn(baileys.getAudioDuration)
      && content.seconds === undefined) {
      const seconds = await baileys.getAudioDuration(content.audio);
      if (seconds) return { ...content, seconds };
    }
  } catch {}
  return content;
}

/**
 * Estado de cada fase según lo que trae el Baileys instalado y el
 * socket actual. Solo presencia de funciones/métodos: no hace red ni
 * envía nada, para que `.probar viewonce` sea seguro de correr.
 */
export function elaina150Status(baileys = {}, conn = null) {
  const examples = isFn(baileys.getChatThemeExamples)
    ? baileys.getChatThemeExamples()
    : null;
  const stock2027 = !!examples?.themes?.wallpaper_happy_new_year_2027
    && !!examples?.themes?.wallpaper_midnight_2027;
  return {
    viewOnceOptions: elaina150ViewOnceOptions(),
    flipWebToAndroid: elaina150ShouldFlipToAndroid(),
    fase0: {
      temaStock2027: stock2027,
      normalizeChatThemeWallpaper: isFn(baileys.normalizeChatThemeWallpaper),
      airich: isFn(baileys.AIRich),
    },
    fase1: {
      getMediaVariants: isFn(baileys.getMediaVariants),
      getMediaVariant: isFn(baileys.getMediaVariant),
      getVideoMetadata: isFn(baileys.getVideoMetadata),
      getAudioDuration: isFn(baileys.getAudioDuration),
      isAnimatedWebp: isFn(baileys.isAnimatedWebp),
    },
    fase2: {
      prepareAudioStickerMessage: isFn(baileys.prepareAudioStickerMessage),
      buildAudioStickerMessage: isFn(baileys.buildAudioStickerMessage),
    },
    fase3: {
      newsletterMetadata: isFn(conn?.newsletterMetadata),
      newsletterUpdateAdminProfileSetting: isFn(conn?.newsletterUpdateAdminProfileSetting),
      getCatalog: isFn(conn?.getCatalog),
      getCollections: isFn(conn?.getCollections),
    },
    fase4: {
      placeholderResend: ELAINA150_VIEW_ONCE_OPTIONS.placeholderResend,
      storeAliasPdo: isFn(baileys.makeInMemoryStore),
      readViewOnce: isFn(baileys.readViewOnce),
    },
    fase5: {
      spoofAndroid: ELAINA150_VIEW_ONCE_OPTIONS.spoofAndroid,
    },
  };
}


// ── .probar variantes / newsletter / catalogo / viewonce citado ─────────
// Helpers puros (sin red por sí mismos) para que el plugin solo orqueste
// y las pruebas con stubs puedan ejercitarlos sin socket real.

const trunc = (value, max = 200) => {
  const text = String(value ?? '').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

/** ¿El contenido trae envoltorio view-once o flag viewOnce en el medio? */
export function isViewOnceContent(content, depth = 0) {
  if (!content || typeof content !== 'object' || depth > 8) return false;
  for (const [key, value] of Object.entries(content)) {
    if (key.startsWith('viewOnceMessage')) return true;
    if (key === 'viewOnce' && value === true) return true;
    if (value && typeof value === 'object' && isViewOnceContent(value, depth + 1)) return true;
  }
  return false;
}

/**
 * Reporte de variantes del mensaje citado: agrupa el pool del store con
 * getMediaVariants y elige calidad con getMediaVariant (best/hd/sd).
 * Devuelve líneas listas para responder; no descarga nada.
 */
export function mediaVariantsReport(baileys = {}, quotedMessage = null, pool = []) {
  const messages = Array.isArray(pool) ? pool.filter(Boolean) : [];
  if (quotedMessage && !messages.some((m) => m?.key?.id && m.key.id === quotedMessage?.key?.id)) {
    messages.push(quotedMessage);
  }
  const groups = isFn(baileys.getMediaVariants) ? (baileys.getMediaVariants(messages) || []) : [];
  const lines = [`• Mensajes en el pool del store: ${messages.length}`, `• Grupos de variantes: ${groups.length}`];
  for (const group of groups.slice(0, 5)) {
    const variants = Array.isArray(group?.variants) ? group.variants : [];
    lines.push(`  - ${variants.map((v) => `${v.kind || 'media'}/${v.quality || '?'}`).join(' · ') || 'sin variantes'} → mejor: ${group?.best?.quality || '—'}`);
  }
  let chosen = null;
  if (isFn(baileys.getMediaVariant) && quotedMessage) {
    const best = baileys.getMediaVariant(quotedMessage, messages);
    const hd = baileys.getMediaVariant(quotedMessage, messages, { quality: 'hd' });
    const sd = baileys.getMediaVariant(quotedMessage, messages, { quality: 'sd' });
    const group = groups.find((g) => (g?.variants || []).some((v) => v?.message?.key?.id === best?.key?.id)
      || g?.parent?.key?.id === best?.key?.id);
    const qualityOf = (msg) => (group?.variants || []).find((v) => v?.message?.key?.id === msg?.key?.id)?.quality
      || (msg?.key?.id === quotedMessage?.key?.id ? 'citado (sin grupo)' : '—');
    chosen = { best, hd, sd, bestQuality: qualityOf(best) };
    lines.push(`• Calidad elegida (best): ${chosen.bestQuality}`);
    lines.push(`• hd → ${qualityOf(hd)} · sd → ${qualityOf(sd)}`);
  }
  if (!groups.length) lines.push('Sin variantes HD/HEVC/motion asociadas al citado en el store (puede ser media normal o el hijo HD aún no llegó).');
  return { groups, chosen, lines };
}

/** Argumento newsletter: JID @newsletter, código invite o enlace de canal. */
export function parseNewsletterArg(arg = '') {
  const raw = String(arg || '').trim();
  if (!raw) return null;
  const link = raw.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  if (link) return { type: 'invite', key: link[1] };
  if (/^\d+@newsletter$/i.test(raw)) return { type: 'jid', key: raw.toLowerCase() };
  if (/^[A-Za-z0-9_-]{8,64}$/.test(raw)) return { type: 'invite', key: raw };
  return null;
}

/** Argumento catálogo: JID de usuario/@lid o número pelado (7-15 dígitos). */
export function parseCatalogArg(arg = '') {
  const raw = String(arg || '').trim();
  if (/^\d{7,15}@(s\.whatsapp\.net|lid)$/i.test(raw)) return raw.toLowerCase();
  if (/^\d{7,15}$/.test(raw)) return `${raw}@s.whatsapp.net`;
  return null;
}

/** Resumen corto y seguro de newsletterMetadata (sin owner/invite/foto). */
export function summarizeNewsletter(meta) {
  if (!meta || typeof meta !== 'object') return ['Sin metadata (respuesta vacía).'];
  const lines = [];
  if (meta.name) lines.push(`• Nombre: ${trunc(meta.name, 120)}`);
  if (meta.id) lines.push(`• JID: ${trunc(meta.id, 80)}`);
  if (meta.subscribers !== undefined && meta.subscribers !== null) lines.push(`• Suscriptores: ${meta.subscribers}`);
  if (meta.verification) lines.push(`• Verificación: ${trunc(meta.verification, 40)}`);
  if (meta.description) lines.push(`• Descripción: ${trunc(meta.description)}`);
  return lines.length ? lines : ['Metadata recibida sin campos resumibles.'];
}

/** Resumen corto de getCatalog + getCollections (sin ids ni URLs). */
export function summarizeCatalog(catalog, collections) {
  const lines = [];
  if (catalog) {
    const products = Array.isArray(catalog.products) ? catalog.products : [];
    lines.push(`• Productos: ${products.length}${catalog.nextPageCursor ? ' (hay más páginas)' : ''}`);
    for (const product of products.slice(0, 5)) {
      const price = product?.price !== undefined && product?.price !== null && product?.price !== ''
        ? ` — ${product.price} ${product.currency || ''}`.trimEnd() : '';
      lines.push(`  - ${trunc(product?.name || '(sin nombre)', 80)}${price}`);
    }
  }
  if (collections) {
    const cols = Array.isArray(collections.collections) ? collections.collections : [];
    lines.push(`• Colecciones: ${cols.length}`);
    for (const col of cols.slice(0, 5)) {
      lines.push(`  - ${trunc(col?.name || '(sin nombre)', 80)} (${Array.isArray(col?.products) ? col.products.length : 0} productos)`);
    }
  }
  return lines.length ? lines : ['Sin datos de catálogo.'];
}

/**
 * Payload de reenvío para el resultado de readViewOnce: imagen/video
 * según mediaType/mimetype y documento para el resto.
 */
export function viewOnceSendPayload(result = {}) {
  const buffer = result?.buffer;
  if (!buffer?.length) return null;
  const mediaType = String(result.mediaType || '').toLowerCase();
  const mimetype = String(result.mimetype || '').toLowerCase();
  const caption = trunc(result.caption || '', 500) || '👁️ View-once revelado (.probar viewonce)';
  if (mediaType.includes('image') || mimetype.startsWith('image/')) {
    return { image: buffer, caption };
  }
  if (mediaType.includes('video') || mimetype.startsWith('video/')) {
    return { video: buffer, caption, mimetype: result.mimetype || 'video/mp4' };
  }
  const ext = mimetype.includes('/') ? mimetype.split('/')[1].split(';')[0] : 'bin';
  return {
    document: buffer,
    mimetype: result.mimetype || 'application/octet-stream',
    fileName: `viewonce.${ext || 'bin'}`,
    caption,
  };
}
