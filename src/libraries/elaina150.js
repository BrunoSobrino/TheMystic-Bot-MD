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
    },
    fase5: {
      spoofAndroid: ELAINA150_VIEW_ONCE_OPTIONS.spoofAndroid,
    },
  };
}
