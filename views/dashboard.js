// Panel del bot — lógica de la página (vanilla JS + socket.io).
const $ = (id) => document.getElementById(id);
const SECTIONS = ['resumen', 'principal', 'subbots', 'avisos', 'actividad', 'errores', 'ajustes'];
const I18N = {
  es: {
    'app.title': 'Panel del bot',
    'lang.label': 'Idioma',
    'net.offline': 'Sin conexión con el panel. Reconectando...',
    'nav.resumen': 'Resumen',
    'nav.principal': 'Principal',
    'nav.subbots': 'Sub-bots',
    'nav.avisos': 'Avisos',
    'nav.actividad': 'Actividad',
    'nav.errores': 'Errores',
    'nav.ajustes': 'Ajustes',
    'nav.logout': 'Cerrar sesión',
    'main.loading': 'Cargando...',
    'main.active': 'Activo',
    'main.notConnected': 'Sin conectar',
    'main.bot': 'Bot principal',
    'main.uptime': 'Tiempo activo',
    'main.restart': 'Reiniciar bot',
    'main.settings': 'Ajustes del bot principal',
    'sub.title': 'Sub-bots',
    'sub.connect': 'Conectar',
    'sub.seeAll': 'Ver todos',
    'sub.online': 'En línea',
    'sub.connecting': 'Conectando',
    'sub.offline': 'Sin conexión',
    'sub.error': 'Con error',
    'sub.emptyTitle': 'Aún no hay sub-bots',
    'sub.emptyText': 'Conecta un número y aparecerá aquí.',
    'sub.emptyBtn': 'Conectar un sub-bot',
    'sub.active': 'activo',
    'sub.settings': 'Ajustes',
    'sub.reconnect': 'Reconectar',
    'sub.disconnect': 'Desconectar',
    'sub.delete': 'Eliminar',
    // Clave del panel del sub-usuario (v1: solo en español; en otros
    // idiomas t() cae al texto en español de aquí).
    'sub.regenKey': 'Regenerar clave del panel',
    'sub.regenKeyTitle': 'Se genera una clave nueva para entrar al panel de este sub-bot. La clave actual deja de funcionar.',
    'sub.regenKeyBtn': 'Regenerar clave',
    'sub.regenKeyNew': 'Clave nueva del panel',
    'sub.regenKeyOnce': 'Guárdala bien, solo se muestra una vez. También se le manda al dueño del sub-bot por WhatsApp.',
    'sub.regenKeyCopy': 'Copiar clave',
    'sub.regenKeyCopied': 'Clave copiada.',
    'sub.regenKeyCopyFail': 'No se pudo copiar.',
    'sub.regenKeyDone': 'Clave regenerada.',
    'sub.regenKeyClose': 'Cerrar',
    'notices.title': 'Avisos de inicio',
    'notices.note': 'Lo que antes salía en la consola al arrancar, como sub-bots y cookies de YouTube.',
    'notices.empty': 'Sin avisos.',
    'activity.title': 'Actividad reciente',
    'activity.emptyTitle': 'Sin actividad aún',
    'activity.emptyText': 'Aquí verás lo que hagan tus bots.',
    'errors.title': 'Errores de comandos',
    'errors.note': 'Cada vez que un comando falla, el error queda aquí. Toca uno para verlo completo.',
    'errors.clearAll': 'Limpiar todo',
    'errors.empty': 'Sin errores.',
    'errors.emptyText': 'Cuando un comando falle, el error aparecerá aquí.',
    'errors.detail': 'Detalle del error',
    'errors.message': 'Mensaje',
    'errors.stack': 'Detalle (stack)',
    'errors.copy': 'Copiar',
    'errors.delete': 'Eliminar',
    'errors.deleted': 'Error eliminado.',
    'errors.cleared': 'Errores limpiados.',
    'errors.copied': 'Error copiado.',
    'errors.copyFail': 'No se pudo copiar.',
    'errors.askClearTitle': '¿Limpiar todos los errores?',
    'errors.askClearText': 'Se borran todos los errores reportados. Esta acción no se puede deshacer.',
    'errors.askClearBtn': 'Limpiar',
    'errors.bot': 'Bot',
    'errors.plugin': 'Plugin',
    'errors.command': 'Comando',
    'errors.user': 'Usuario',
    'errors.chat': 'Chat',
    'errors.time': 'Hora',
    'errors.noStack': 'Sin detalle (stack).',
    'settings.title': 'Ajustes',
    'cookies.title': 'Cookies de YouTube',
    'cookies.loading': 'Cargando...',
    'cookies.loaded': 'Cargadas',
    'cookies.empty': 'Sin subir',
    'cookies.help': 'Sin cookies, YouTube puede marcar la IP como bot y las descargas de audio y video fallan. Sube el archivo de cookies (formato Netscape o cabecera) y se aplica sin reiniciar.',
    'cookies.choose': 'Elegir archivo .txt',
    'cookies.upload': 'Subir cookies',
    'cookies.remove': 'Quitar',
    'account.title': 'Cuenta',
    'account.changePass': 'Cambiar contraseña del panel',
    'account.newPassPh': 'Nueva contraseña (mínimo 4 caracteres)',
    'account.savePass': 'Guardar contraseña',
    'connect.title': 'Conectar un sub-bot',
    'connect.numberLabel': 'Número con código de país',
    'connect.qr': 'Código QR',
    'connect.code': 'Código de emparejamiento',
    'connect.btn': 'Conectar',
    'connect.cancel': 'Cancelar',
    'connect.copy': 'Copiar código',
    'connect.genCode': 'Generando el código de emparejamiento...',
    'connect.genQr': 'Generando el código QR...',
    'connect.scanQr': 'Escanea el código con WhatsApp, en Dispositivos vinculados.',
    'connect.enterCode': 'En WhatsApp ve a Dispositivos vinculados, toca Vincular con el número de teléfono y escribe este código.',
    'botSettings.title': 'Ajustes de {name}',
    'subbotConfig.title': 'Personalización',
    'subbotConfig.note': 'Nombre, texto y foto del menú solo para este sub-bot. La foto y el nombre de la cuenta de WhatsApp no se pueden cambiar.',
    'subbotConfig.nameLabel': 'Nombre en el menú',
    'subbotConfig.menuTextLabel': 'Texto del menú',
    'subbotConfig.varsHelp': 'Variables: @username, @botname, @bottype, @uptime, @week, @date, @rtotal, @rtotalreg. Si está vacío, se usa el texto de siempre.',
    'subbotConfig.imageLabel': 'Foto del menú',
    'subbotConfig.chooseImage': 'Elegir imagen (JPG, PNG o WebP)',
    'subbotConfig.save': 'Guardar personalización',
    'subbotConfig.removeImage': 'Quitar foto',
    'subbotConfig.saved': 'Personalización guardada.',
    'subbotConfig.imageSaved': 'Foto del menú guardada.',
    'subbotConfig.imageRemoved': 'Foto del menú quitada.',
    'subbotConfig.chooseImageFirst': 'Elige una imagen primero.',
    'confirm.cancel': 'Cancelar',
    'confirm.ok': 'Aceptar',
    'toast.reconnecting': 'Reconectando...',
    'toast.disconnected': 'Sub-bot desconectado',
    'toast.deleted': 'Sub-bot eliminado',
    'toast.saved': 'Cambio guardado',
    'toast.restarting': 'Reiniciando... el panel volverá solo en unos segundos.',
    'toast.copied': 'Código copiado',
    'toast.copyFail': 'No se pudo copiar',
    'toast.passChanged': 'Contraseña cambiada',
    'toast.chooseCookies': 'Elige primero el archivo de cookies.',
    'toast.cookiesUp': 'Cookies subidas. Se aplican sin reiniciar.',
    'toast.cookiesRemoved': 'Cookies quitadas',
    'toast.subConnected': 'Sub-bot +{number} conectado',
    'ask.disconnectTitle': '¿Desconectar este sub-bot?',
    'ask.disconnectText': 'Su sesión se guarda y se puede volver a conectar.',
    'ask.disconnectBtn': 'Desconectar',
    'ask.deleteTitle': '¿Eliminar este sub-bot?',
    'ask.deleteText': 'Se borra su sesión y hay que vincularlo de nuevo.',
    'ask.deleteBtn': 'Eliminar',
    'ask.restartTitle': '¿Reiniciar el bot principal?',
    'ask.restartText': 'Se desconectará unos segundos y volverá solo.',
    'ask.restartBtn': 'Reiniciar',
    'ask.cookiesTitle': '¿Quitar las cookies de YouTube?',
    'ask.cookiesText': 'Las descargas pueden fallar si YouTube marca la IP como bot.',
    'ask.cookiesBtn': 'Quitar',
    'api.sessionExpired': 'Sesión expirada',
    'setting.self.label': 'Solo yo (self)',
    'setting.self.desc': 'El bot solo responde a su dueño. Solo afecta a este bot.',
    'setting.autoread.label': 'Lectura automática',
    'setting.autoread.desc': 'Marca los mensajes como leídos al recibirlos.',
    'setting.audios_bot.label': 'Audios del bot',
    'setting.audios_bot.desc': 'El bot responde a los audios y notas de voz.',
    'setting.antispam.label': 'Anti-spam',
    'setting.antispam.desc': 'Bloquea comandos repetidos muy rápido.',
    'setting.anticall.label': 'Anti-llamadas',
    'setting.anticall.desc': 'Rechaza las llamadas y avisa al que llama.',
    'setting.antiprivado.label': 'Anti-privado',
    'setting.antiprivado.desc': 'Bloquea los mensajes en privado.',
    'setting.restrict.label': 'Restringir',
    'setting.restrict.desc': 'Restringe funciones de grupo.',
    'setting.modejadibot.label': 'Permitir sub-bots',
    'setting.modejadibot.desc': 'Si está apagado, el comando .serbot no funciona.',
    'setting.modoia.label': 'Modo IA',
    'setting.modoia.desc': 'Respuestas con inteligencia artificial.',
    'setting.nyimak.label': 'Modo nyimak',
    'setting.nyimak.desc': 'El bot solo observa y no responde nada. Solo afecta a este bot.',
    'setting.pconly.label': 'Solo privados',
    'setting.pconly.desc': 'El bot solo responde en chats privados. Solo afecta a este bot.',
    'setting.gconly.label': 'Solo grupos',
    'setting.gconly.desc': 'El bot solo responde en grupos. Solo afecta a este bot.',
    'setting.swonly.label': 'Solo estados',
    'setting.swonly.desc': 'El bot solo responde a estados. Solo afecta a este bot.',
  },
  en: {
    'app.title': 'Bot panel',
    'lang.label': 'Language',
    'net.offline': 'No connection to the panel. Reconnecting...',
    'nav.resumen': 'Overview',
    'nav.principal': 'Main',
    'nav.subbots': 'Sub-bots',
    'nav.avisos': 'Notices',
    'nav.actividad': 'Activity',
    'nav.errores': 'Errors',
    'nav.ajustes': 'Settings',
    'nav.logout': 'Log out',
    'main.loading': 'Loading...',
    'main.active': 'Active',
    'main.notConnected': 'Not connected',
    'main.bot': 'Main bot',
    'main.uptime': 'Uptime',
    'main.restart': 'Restart bot',
    'main.settings': 'Main bot settings',
    'sub.title': 'Sub-bots',
    'sub.connect': 'Connect',
    'sub.seeAll': 'See all',
    'sub.online': 'Online',
    'sub.connecting': 'Connecting',
    'sub.offline': 'Offline',
    'sub.error': 'Error',
    'sub.emptyTitle': 'No sub-bots yet',
    'sub.emptyText': 'Connect a number and it will show up here.',
    'sub.emptyBtn': 'Connect a sub-bot',
    'sub.active': 'active',
    'sub.settings': 'Settings',
    'sub.reconnect': 'Reconnect',
    'sub.disconnect': 'Disconnect',
    'sub.delete': 'Delete',
    'notices.title': 'Startup notices',
    'notices.note': 'What used to show in the console at startup, like sub-bots and YouTube cookies.',
    'notices.empty': 'No notices.',
    'activity.title': 'Recent activity',
    'activity.emptyTitle': 'No activity yet',
    'activity.emptyText': 'Here you will see what your bots do.',
    'errors.title': 'Command errors',
    'errors.note': 'Every time a command fails, the error is saved here. Tap one to see it in full.',
    'errors.clearAll': 'Clear all',
    'errors.empty': 'No errors.',
    'errors.emptyText': 'When a command fails, the error will show up here.',
    'errors.detail': 'Error detail',
    'errors.message': 'Message',
    'errors.stack': 'Detail (stack)',
    'errors.copy': 'Copy',
    'errors.delete': 'Delete',
    'errors.deleted': 'Error deleted.',
    'errors.cleared': 'Errors cleared.',
    'errors.copied': 'Error copied.',
    'errors.copyFail': 'Could not copy.',
    'errors.askClearTitle': 'Clear all errors?',
    'errors.askClearText': 'All reported errors will be deleted. This cannot be undone.',
    'errors.askClearBtn': 'Clear',
    'errors.bot': 'Bot',
    'errors.plugin': 'Plugin',
    'errors.command': 'Command',
    'errors.user': 'User',
    'errors.chat': 'Chat',
    'errors.time': 'Time',
    'errors.noStack': 'No detail (stack).',
    'settings.title': 'Settings',
    'cookies.title': 'YouTube cookies',
    'cookies.loading': 'Loading...',
    'cookies.loaded': 'Uploaded',
    'cookies.empty': 'Not uploaded',
    'cookies.help': 'Without cookies, YouTube may flag the IP as a bot and audio and video downloads fail. Upload the cookies file (Netscape or header format) and it applies without restarting.',
    'cookies.choose': 'Choose a .txt file',
    'cookies.upload': 'Upload cookies',
    'cookies.remove': 'Remove',
    'account.title': 'Account',
    'account.changePass': 'Change panel password',
    'account.newPassPh': 'New password (at least 4 characters)',
    'account.savePass': 'Save password',
    'connect.title': 'Connect a sub-bot',
    'connect.numberLabel': 'Number with country code',
    'connect.qr': 'QR code',
    'connect.code': 'Pairing code',
    'connect.btn': 'Connect',
    'connect.cancel': 'Cancel',
    'connect.copy': 'Copy code',
    'connect.genCode': 'Generating the pairing code...',
    'connect.genQr': 'Generating the QR code...',
    'connect.scanQr': 'Scan the code with WhatsApp, in Linked devices.',
    'connect.enterCode': 'In WhatsApp go to Linked devices, tap Link with phone number and type this code.',
    'botSettings.title': 'Settings for {name}',
    'subbotConfig.title': 'Customization',
    'subbotConfig.note': 'Menu name, text and photo only for this sub-bot. The WhatsApp account photo and name cannot be changed.',
    'subbotConfig.nameLabel': 'Name in the menu',
    'subbotConfig.menuTextLabel': 'Menu text',
    'subbotConfig.varsHelp': 'Variables: @username, @botname, @bottype, @uptime, @week, @date, @rtotal, @rtotalreg. If empty, the default text is used.',
    'subbotConfig.imageLabel': 'Menu photo',
    'subbotConfig.chooseImage': 'Choose image (JPG, PNG or WebP)',
    'subbotConfig.save': 'Save customization',
    'subbotConfig.removeImage': 'Remove photo',
    'subbotConfig.saved': 'Customization saved.',
    'subbotConfig.imageSaved': 'Menu photo saved.',
    'subbotConfig.imageRemoved': 'Menu photo removed.',
    'subbotConfig.chooseImageFirst': 'Choose an image first.',
    'confirm.cancel': 'Cancel',
    'confirm.ok': 'OK',
    'toast.reconnecting': 'Reconnecting...',
    'toast.disconnected': 'Sub-bot disconnected',
    'toast.deleted': 'Sub-bot deleted',
    'toast.saved': 'Change saved',
    'toast.restarting': 'Restarting... the panel will be back in a few seconds.',
    'toast.copied': 'Code copied',
    'toast.copyFail': 'Could not copy',
    'toast.passChanged': 'Password changed',
    'toast.chooseCookies': 'Choose the cookies file first.',
    'toast.cookiesUp': 'Cookies uploaded. They apply without restarting.',
    'toast.cookiesRemoved': 'Cookies removed',
    'toast.subConnected': 'Sub-bot +{number} connected',
    'ask.disconnectTitle': 'Disconnect this sub-bot?',
    'ask.disconnectText': 'Its session is saved and it can be reconnected.',
    'ask.disconnectBtn': 'Disconnect',
    'ask.deleteTitle': 'Delete this sub-bot?',
    'ask.deleteText': 'Its session is deleted and it has to be linked again.',
    'ask.deleteBtn': 'Delete',
    'ask.restartTitle': 'Restart the main bot?',
    'ask.restartText': 'It will disconnect for a few seconds and come back on its own.',
    'ask.restartBtn': 'Restart',
    'ask.cookiesTitle': 'Remove the YouTube cookies?',
    'ask.cookiesText': 'Downloads may fail if YouTube flags the IP as a bot.',
    'ask.cookiesBtn': 'Remove',
    'api.sessionExpired': 'Session expired',
    'setting.self.label': 'Only me (self)',
    'setting.self.desc': 'The bot only replies to its owner. Only affects this bot.',
    'setting.autoread.label': 'Auto-read',
    'setting.autoread.desc': 'Marks messages as read when they arrive.',
    'setting.audios_bot.label': 'Bot audios',
    'setting.audios_bot.desc': 'The bot replies to audios and voice notes.',
    'setting.antispam.label': 'Anti-spam',
    'setting.antispam.desc': 'Blocks commands repeated too fast.',
    'setting.anticall.label': 'Anti-call',
    'setting.anticall.desc': 'Rejects calls and notifies the caller.',
    'setting.antiprivado.label': 'Anti-private',
    'setting.antiprivado.desc': 'Blocks messages in private chat.',
    'setting.restrict.label': 'Restrict',
    'setting.restrict.desc': 'Restricts group features.',
    'setting.modejadibot.label': 'Allow sub-bots',
    'setting.modejadibot.desc': 'If off, the .serbot command does not work.',
    'setting.modoia.label': 'AI mode',
    'setting.modoia.desc': 'Replies with artificial intelligence.',
    'setting.nyimak.label': 'Nyimak mode',
    'setting.nyimak.desc': 'The bot only watches and replies to nothing. Only affects this bot.',
    'setting.pconly.label': 'Private only',
    'setting.pconly.desc': 'The bot only replies in private chats. Only affects this bot.',
    'setting.gconly.label': 'Groups only',
    'setting.gconly.desc': 'The bot only replies in groups. Only affects this bot.',
    'setting.swonly.label': 'Status only',
    'setting.swonly.desc': 'The bot only replies to statuses. Only affects this bot.',
  },
  ar: {
    'app.title': 'لوحة البوت',
    'lang.label': 'اللغة',
    'net.offline': 'لا يوجد اتصال باللوحة. جارٍ إعادة الاتصال...',
    'nav.resumen': 'الملخص',
    'nav.principal': 'الرئيسي',
    'nav.subbots': 'البوتات الفرعية',
    'nav.avisos': 'التنبيهات',
    'nav.actividad': 'النشاط',
    'nav.errores': 'الأخطاء',
    'nav.ajustes': 'الإعدادات',
    'nav.logout': 'تسجيل الخروج',
    'main.loading': 'جارٍ التحميل...',
    'main.active': 'نشط',
    'main.notConnected': 'غير متصل',
    'main.bot': 'البوت الرئيسي',
    'main.uptime': 'مدة التشغيل',
    'main.restart': 'إعادة تشغيل البوت',
    'main.settings': 'إعدادات البوت الرئيسي',
    'sub.title': 'البوتات الفرعية',
    'sub.connect': 'ربط',
    'sub.seeAll': 'عرض الكل',
    'sub.online': 'متصل',
    'sub.connecting': 'جارٍ الاتصال',
    'sub.offline': 'غير متصل',
    'sub.error': 'خطأ',
    'sub.emptyTitle': 'لا توجد بوتات فرعية بعد',
    'sub.emptyText': 'اربط رقماً وسيظهر هنا.',
    'sub.emptyBtn': 'ربط بوت فرعي',
    'sub.active': 'نشط',
    'sub.settings': 'الإعدادات',
    'sub.reconnect': 'إعادة الاتصال',
    'sub.disconnect': 'قطع الاتصال',
    'sub.delete': 'حذف',
    'notices.title': 'تنبيهات البدء',
    'notices.note': 'ما كان يظهر في وحدة التحكم عند التشغيل، مثل البوتات الفرعية وملفات تعريف ارتباط يوتيوب.',
    'notices.empty': 'لا توجد تنبيهات.',
    'activity.title': 'النشاط الأخير',
    'activity.emptyTitle': 'لا يوجد نشاط بعد',
    'activity.emptyText': 'هنا سترى ما تفعله بوتاتك.',
    'errors.title': 'أخطاء الأوامر',
    'errors.note': 'في كل مرة يفشل فيها أمر، يُحفظ الخطأ هنا. انقر على واحد لعرضه كاملًا.',
    'errors.clearAll': 'مسح الكل',
    'errors.empty': 'لا توجد أخطاء.',
    'errors.emptyText': 'عندما يفشل أمر ما، سيظهر الخطأ هنا.',
    'errors.detail': 'تفاصيل الخطأ',
    'errors.message': 'الرسالة',
    'errors.stack': 'التفاصيل (stack)',
    'errors.copy': 'نسخ',
    'errors.delete': 'حذف',
    'errors.deleted': 'تم حذف الخطأ.',
    'errors.cleared': 'تم مسح الأخطاء.',
    'errors.copied': 'تم نسخ الخطأ.',
    'errors.copyFail': 'تعذر النسخ.',
    'errors.askClearTitle': 'مسح كل الأخطاء؟',
    'errors.askClearText': 'سيتم حذف كل الأخطاء المُبلَّغ عنها. لا يمكن التراجع عن هذا.',
    'errors.askClearBtn': 'مسح',
    'errors.bot': 'البوت',
    'errors.plugin': 'الإضافة',
    'errors.command': 'الأمر',
    'errors.user': 'المستخدم',
    'errors.chat': 'المحادثة',
    'errors.time': 'الوقت',
    'errors.noStack': 'لا توجد تفاصيل (stack).',
    'settings.title': 'الإعدادات',
    'cookies.title': 'ملفات تعريف ارتباط يوتيوب',
    'cookies.loading': 'جارٍ التحميل...',
    'cookies.loaded': 'تم الرفع',
    'cookies.empty': 'لم يتم الرفع',
    'cookies.help': 'بدون ملفات تعريف الارتباط، قد يعتبر يوتيوب عنوان IP بوتاً وتفشل تنزيلات الصوت والفيديو. ارفع ملف ملفات تعريف الارتباط (بتنسيق Netscape أو الترويسة) وسيُطبق دون إعادة التشغيل.',
    'cookies.choose': 'اختر ملف .txt',
    'cookies.upload': 'رفع ملفات تعريف الارتباط',
    'cookies.remove': 'إزالة',
    'account.title': 'الحساب',
    'account.changePass': 'تغيير كلمة مرور اللوحة',
    'account.newPassPh': 'كلمة مرور جديدة (4 أحرف على الأقل)',
    'account.savePass': 'حفظ كلمة المرور',
    'connect.title': 'ربط بوت فرعي',
    'connect.numberLabel': 'الرقم مع رمز البلد',
    'connect.qr': 'رمز QR',
    'connect.code': 'رمز الاقتران',
    'connect.btn': 'ربط',
    'connect.cancel': 'إلغاء',
    'connect.copy': 'نسخ الرمز',
    'connect.genCode': 'جارٍ إنشاء رمز الاقتران...',
    'connect.genQr': 'جارٍ إنشاء رمز QR...',
    'connect.scanQr': 'امسح الرمز بتطبيق واتساب، في الأجهزة المرتبطة.',
    'connect.enterCode': 'في واتساب انتقل إلى الأجهزة المرتبطة، واضغط على الربط برقم الهاتف واكتب هذا الرمز.',
    'botSettings.title': 'إعدادات {name}',
    'subbotConfig.title': 'التخصيص',
    'subbotConfig.note': 'اسم القائمة ونصها وصورتها لهذا البوت الفرعي فقط. لا يمكن تغيير صورة حساب واتساب واسمه.',
    'subbotConfig.nameLabel': 'الاسم في القائمة',
    'subbotConfig.menuTextLabel': 'نص القائمة',
    'subbotConfig.varsHelp': 'المتغيرات: @username و@botname و@bottype و@uptime و@week و@date و@rtotal و@rtotalreg. إذا تُرك فارغًا، يُستخدم النص الافتراضي.',
    'subbotConfig.imageLabel': 'صورة القائمة',
    'subbotConfig.chooseImage': 'اختيار صورة (JPG أو PNG أو WebP)',
    'subbotConfig.save': 'حفظ التخصيص',
    'subbotConfig.removeImage': 'إزالة الصورة',
    'subbotConfig.saved': 'تم حفظ التخصيص.',
    'subbotConfig.imageSaved': 'تم حفظ صورة القائمة.',
    'subbotConfig.imageRemoved': 'تمت إزالة صورة القائمة.',
    'subbotConfig.chooseImageFirst': 'اختر صورة أولًا.',
    'confirm.cancel': 'إلغاء',
    'confirm.ok': 'موافق',
    'toast.reconnecting': 'جارٍ إعادة الاتصال...',
    'toast.disconnected': 'تم قطع اتصال البوت الفرعي',
    'toast.deleted': 'تم حذف البوت الفرعي',
    'toast.saved': 'تم حفظ التغيير',
    'toast.restarting': 'جارٍ إعادة التشغيل... ستعود اللوحة وحدها خلال ثوانٍ.',
    'toast.copied': 'تم نسخ الرمز',
    'toast.copyFail': 'تعذر النسخ',
    'toast.passChanged': 'تم تغيير كلمة المرور',
    'toast.chooseCookies': 'اختر ملف ملفات تعريف الارتباط أولاً.',
    'toast.cookiesUp': 'تم رفع ملفات تعريف الارتباط. تُطبق دون إعادة التشغيل.',
    'toast.cookiesRemoved': 'تمت إزالة ملفات تعريف الارتباط',
    'toast.subConnected': 'تم ربط البوت الفرعي +{number}',
    'ask.disconnectTitle': 'قطع اتصال هذا البوت الفرعي؟',
    'ask.disconnectText': 'جلسته محفوظة ويمكن إعادة ربطه.',
    'ask.disconnectBtn': 'قطع الاتصال',
    'ask.deleteTitle': 'حذف هذا البوت الفرعي؟',
    'ask.deleteText': 'سيتم حذف جلسته ويجب ربطه من جديد.',
    'ask.deleteBtn': 'حذف',
    'ask.restartTitle': 'إعادة تشغيل البوت الرئيسي؟',
    'ask.restartText': 'سينقطع لبضع ثوانٍ ويعود وحده.',
    'ask.restartBtn': 'إعادة التشغيل',
    'ask.cookiesTitle': 'إزالة ملفات تعريف ارتباط يوتيوب؟',
    'ask.cookiesText': 'قد تفشل التنزيلات إذا اعتبر يوتيوب عنوان IP بوتاً.',
    'ask.cookiesBtn': 'إزالة',
    'api.sessionExpired': 'انتهت الجلسة',
    'setting.self.label': 'أنا فقط (self)',
    'setting.self.desc': 'البوت يرد على مالكه فقط. يؤثر على هذا البوت فقط.',
    'setting.autoread.label': 'القراءة التلقائية',
    'setting.autoread.desc': 'يضع علامة مقروء على الرسائل عند وصولها.',
    'setting.audios_bot.label': 'صوتيات البوت',
    'setting.audios_bot.desc': 'البوت يرد على الصوتيات والرسائل الصوتية.',
    'setting.antispam.label': 'مكافحة البريد المزعج',
    'setting.antispam.desc': 'يحظر الأوامر المكررة بسرعة كبيرة.',
    'setting.anticall.label': 'مكافحة المكالمات',
    'setting.anticall.desc': 'يرفض المكالمات ويُعلم المتصل.',
    'setting.antiprivado.label': 'مكافحة الخاص',
    'setting.antiprivado.desc': 'يحظر الرسائل في المحادثات الخاصة.',
    'setting.restrict.label': 'تقييد',
    'setting.restrict.desc': 'يقيد وظائف المجموعة.',
    'setting.modejadibot.label': 'السماح بالبوتات الفرعية',
    'setting.modejadibot.desc': 'إذا كان مغلقاً، لا يعمل الأمر .serbot.',
    'setting.modoia.label': 'وضع الذكاء الاصطناعي',
    'setting.modoia.desc': 'ردود بالذكاء الاصطناعي.',
    'setting.nyimak.label': 'وضع nyimak',
    'setting.nyimak.desc': 'البوت يراقب فقط ولا يرد على شيء. يؤثر على هذا البوت فقط.',
    'setting.pconly.label': 'الخاص فقط',
    'setting.pconly.desc': 'البوت يرد في المحادثات الخاصة فقط. يؤثر على هذا البوت فقط.',
    'setting.gconly.label': 'المجموعات فقط',
    'setting.gconly.desc': 'البوت يرد في المجموعات فقط. يؤثر على هذا البوت فقط.',
    'setting.swonly.label': 'الحالات فقط',
    'setting.swonly.desc': 'البوت يرد على الحالات فقط. يؤثر على هذا البوت فقط.',
  },
  fr: {
    'app.title': 'Panneau du bot',
    'lang.label': 'Langue',
    'net.offline': 'Pas de connexion au panneau. Reconnexion...',
    'nav.resumen': 'Résumé',
    'nav.principal': 'Principal',
    'nav.subbots': 'Sous-bots',
    'nav.avisos': 'Avis',
    'nav.actividad': 'Activité',
    'nav.errores': 'Erreurs',
    'nav.ajustes': 'Réglages',
    'nav.logout': 'Se déconnecter',
    'main.loading': 'Chargement...',
    'main.active': 'Actif',
    'main.notConnected': 'Non connecté',
    'main.bot': 'Bot principal',
    'main.uptime': 'Temps actif',
    'main.restart': 'Redémarrer le bot',
    'main.settings': 'Réglages du bot principal',
    'sub.title': 'Sous-bots',
    'sub.connect': 'Connecter',
    'sub.seeAll': 'Tout voir',
    'sub.online': 'En ligne',
    'sub.connecting': 'Connexion',
    'sub.offline': 'Hors ligne',
    'sub.error': 'Erreur',
    'sub.emptyTitle': 'Aucun sous-bot pour le moment',
    'sub.emptyText': 'Connectez un numéro et il apparaîtra ici.',
    'sub.emptyBtn': 'Connecter un sous-bot',
    'sub.active': 'actif',
    'sub.settings': 'Réglages',
    'sub.reconnect': 'Reconnecter',
    'sub.disconnect': 'Déconnecter',
    'sub.delete': 'Supprimer',
    'notices.title': 'Avis de démarrage',
    'notices.note': 'Ce qui s’affichait dans la console au démarrage, comme les sous-bots et les cookies YouTube.',
    'notices.empty': 'Aucun avis.',
    'activity.title': 'Activité récente',
    'activity.emptyTitle': 'Aucune activité pour le moment',
    'activity.emptyText': 'Vous verrez ici ce que font vos bots.',
    'errors.title': 'Erreurs des commandes',
    'errors.note': 'Chaque fois qu’une commande échoue, l’erreur est enregistrée ici. Touchez-en une pour la voir en entier.',
    'errors.clearAll': 'Tout effacer',
    'errors.empty': 'Aucune erreur.',
    'errors.emptyText': 'Quand une commande échouera, l’erreur apparaîtra ici.',
    'errors.detail': 'Détail de l’erreur',
    'errors.message': 'Message',
    'errors.stack': 'Détail (stack)',
    'errors.copy': 'Copier',
    'errors.delete': 'Supprimer',
    'errors.deleted': 'Erreur supprimée.',
    'errors.cleared': 'Erreurs effacées.',
    'errors.copied': 'Erreur copiée.',
    'errors.copyFail': 'Impossible de copier.',
    'errors.askClearTitle': 'Tout effacer ?',
    'errors.askClearText': 'Toutes les erreurs signalées seront supprimées. Cette action est irréversible.',
    'errors.askClearBtn': 'Effacer',
    'errors.bot': 'Bot',
    'errors.plugin': 'Plugin',
    'errors.command': 'Commande',
    'errors.user': 'Utilisateur',
    'errors.chat': 'Chat',
    'errors.time': 'Heure',
    'errors.noStack': 'Aucun détail (stack).',
    'settings.title': 'Réglages',
    'cookies.title': 'Cookies YouTube',
    'cookies.loading': 'Chargement...',
    'cookies.loaded': 'Importés',
    'cookies.empty': 'Non importés',
    'cookies.help': 'Sans cookies, YouTube peut marquer l’IP comme bot et les téléchargements audio et vidéo échouent. Importez le fichier de cookies (format Netscape ou en-tête) et il s’applique sans redémarrer.',
    'cookies.choose': 'Choisir un fichier .txt',
    'cookies.upload': 'Importer les cookies',
    'cookies.remove': 'Retirer',
    'account.title': 'Compte',
    'account.changePass': 'Changer le mot de passe du panneau',
    'account.newPassPh': 'Nouveau mot de passe (4 caractères minimum)',
    'account.savePass': 'Enregistrer le mot de passe',
    'connect.title': 'Connecter un sous-bot',
    'connect.numberLabel': 'Numéro avec l’indicatif du pays',
    'connect.qr': 'Code QR',
    'connect.code': 'Code d’appairage',
    'connect.btn': 'Connecter',
    'connect.cancel': 'Annuler',
    'connect.copy': 'Copier le code',
    'connect.genCode': 'Génération du code d’appairage...',
    'connect.genQr': 'Génération du code QR...',
    'connect.scanQr': 'Scannez le code avec WhatsApp, dans Appareils connectés.',
    'connect.enterCode': 'Dans WhatsApp, allez dans Appareils connectés, touchez Associer avec le numéro de téléphone et saisissez ce code.',
    'botSettings.title': 'Réglages de {name}',
    'subbotConfig.title': 'Personnalisation',
    'subbotConfig.note': 'Nom, texte et photo du menu uniquement pour ce sous-bot. La photo et le nom du compte WhatsApp ne peuvent pas être changés.',
    'subbotConfig.nameLabel': 'Nom dans le menu',
    'subbotConfig.menuTextLabel': 'Texte du menu',
    'subbotConfig.varsHelp': 'Variables : @username, @botname, @bottype, @uptime, @week, @date, @rtotal, @rtotalreg. Si vide, le texte par défaut est utilisé.',
    'subbotConfig.imageLabel': 'Photo du menu',
    'subbotConfig.chooseImage': 'Choisir une image (JPG, PNG ou WebP)',
    'subbotConfig.save': 'Enregistrer la personnalisation',
    'subbotConfig.removeImage': 'Retirer la photo',
    'subbotConfig.saved': 'Personnalisation enregistrée.',
    'subbotConfig.imageSaved': 'Photo du menu enregistrée.',
    'subbotConfig.imageRemoved': 'Photo du menu retirée.',
    'subbotConfig.chooseImageFirst': 'Choisissez d’abord une image.',
    'confirm.cancel': 'Annuler',
    'confirm.ok': 'Accepter',
    'toast.reconnecting': 'Reconnexion...',
    'toast.disconnected': 'Sous-bot déconnecté',
    'toast.deleted': 'Sous-bot supprimé',
    'toast.saved': 'Changement enregistré',
    'toast.restarting': 'Redémarrage... le panneau reviendra seul dans quelques secondes.',
    'toast.copied': 'Code copié',
    'toast.copyFail': 'Impossible de copier',
    'toast.passChanged': 'Mot de passe changé',
    'toast.chooseCookies': 'Choisissez d’abord le fichier de cookies.',
    'toast.cookiesUp': 'Cookies importés. Ils s’appliquent sans redémarrer.',
    'toast.cookiesRemoved': 'Cookies retirés',
    'toast.subConnected': 'Sous-bot +{number} connecté',
    'ask.disconnectTitle': 'Déconnecter ce sous-bot ?',
    'ask.disconnectText': 'Sa session est enregistrée et il peut être reconnecté.',
    'ask.disconnectBtn': 'Déconnecter',
    'ask.deleteTitle': 'Supprimer ce sous-bot ?',
    'ask.deleteText': 'Sa session est supprimée et il faudra le lier à nouveau.',
    'ask.deleteBtn': 'Supprimer',
    'ask.restartTitle': 'Redémarrer le bot principal ?',
    'ask.restartText': 'Il se déconnectera quelques secondes puis reviendra seul.',
    'ask.restartBtn': 'Redémarrer',
    'ask.cookiesTitle': 'Retirer les cookies YouTube ?',
    'ask.cookiesText': 'Les téléchargements peuvent échouer si YouTube marque l’IP comme bot.',
    'ask.cookiesBtn': 'Retirer',
    'api.sessionExpired': 'Session expirée',
    'setting.self.label': 'Moi seul (self)',
    'setting.self.desc': 'Le bot ne répond qu’à son propriétaire. Ne concerne que ce bot.',
    'setting.autoread.label': 'Lecture automatique',
    'setting.autoread.desc': 'Marque les messages comme lus à leur réception.',
    'setting.audios_bot.label': 'Audios du bot',
    'setting.audios_bot.desc': 'Le bot répond aux audios et aux notes vocales.',
    'setting.antispam.label': 'Anti-spam',
    'setting.antispam.desc': 'Bloque les commandes répétées trop vite.',
    'setting.anticall.label': 'Anti-appels',
    'setting.anticall.desc': 'Rejette les appels et prévient l’appelant.',
    'setting.antiprivado.label': 'Anti-privé',
    'setting.antiprivado.desc': 'Bloque les messages en privé.',
    'setting.restrict.label': 'Restreindre',
    'setting.restrict.desc': 'Restreint les fonctions de groupe.',
    'setting.modejadibot.label': 'Autoriser les sous-bots',
    'setting.modejadibot.desc': 'Si c’est désactivé, la commande .serbot ne fonctionne pas.',
    'setting.modoia.label': 'Mode IA',
    'setting.modoia.desc': 'Réponses avec l’intelligence artificielle.',
    'setting.nyimak.label': 'Mode nyimak',
    'setting.nyimak.desc': 'Le bot observe seulement et ne répond à rien. Ne concerne que ce bot.',
    'setting.pconly.label': 'Privés seulement',
    'setting.pconly.desc': 'Le bot ne répond que dans les chats privés. Ne concerne que ce bot.',
    'setting.gconly.label': 'Groupes seulement',
    'setting.gconly.desc': 'Le bot ne répond que dans les groupes. Ne concerne que ce bot.',
    'setting.swonly.label': 'Statuts seulement',
    'setting.swonly.desc': 'Le bot ne répond qu’aux statuts. Ne concerne que ce bot.',
  },
  'pt-br': {
    'app.title': 'Painel do bot',
    'lang.label': 'Idioma',
    'net.offline': 'Sem conexão com o painel. Reconectando...',
    'nav.resumen': 'Resumo',
    'nav.principal': 'Principal',
    'nav.subbots': 'Sub-bots',
    'nav.avisos': 'Avisos',
    'nav.actividad': 'Atividade',
    'nav.errores': 'Erros',
    'nav.ajustes': 'Ajustes',
    'nav.logout': 'Sair',
    'main.loading': 'Carregando...',
    'main.active': 'Ativo',
    'main.notConnected': 'Sem conexão',
    'main.bot': 'Bot principal',
    'main.uptime': 'Tempo ativo',
    'main.restart': 'Reiniciar bot',
    'main.settings': 'Ajustes do bot principal',
    'sub.title': 'Sub-bots',
    'sub.connect': 'Conectar',
    'sub.seeAll': 'Ver todos',
    'sub.online': 'Online',
    'sub.connecting': 'Conectando',
    'sub.offline': 'Sem conexão',
    'sub.error': 'Erro',
    'sub.emptyTitle': 'Ainda não há sub-bots',
    'sub.emptyText': 'Conecte um número e ele aparecerá aqui.',
    'sub.emptyBtn': 'Conectar um sub-bot',
    'sub.active': 'ativo',
    'sub.settings': 'Ajustes',
    'sub.reconnect': 'Reconectar',
    'sub.disconnect': 'Desconectar',
    'sub.delete': 'Excluir',
    'notices.title': 'Avisos de início',
    'notices.note': 'O que antes aparecia no console ao iniciar, como sub-bots e cookies do YouTube.',
    'notices.empty': 'Sem avisos.',
    'activity.title': 'Atividade recente',
    'activity.emptyTitle': 'Sem atividade ainda',
    'activity.emptyText': 'Aqui você verá o que seus bots fazem.',
    'errors.title': 'Erros de comandos',
    'errors.note': 'Toda vez que um comando falha, o erro fica aqui. Toque em um para ver completo.',
    'errors.clearAll': 'Limpar tudo',
    'errors.empty': 'Sem erros.',
    'errors.emptyText': 'Quando um comando falhar, o erro aparecerá aqui.',
    'errors.detail': 'Detalhe do erro',
    'errors.message': 'Mensagem',
    'errors.stack': 'Detalhe (stack)',
    'errors.copy': 'Copiar',
    'errors.delete': 'Excluir',
    'errors.deleted': 'Erro excluído.',
    'errors.cleared': 'Erros limpos.',
    'errors.copied': 'Erro copiado.',
    'errors.copyFail': 'Não foi possível copiar.',
    'errors.askClearTitle': 'Limpar todos os erros?',
    'errors.askClearText': 'Todos os erros reportados serão apagados. Isso não pode ser desfeito.',
    'errors.askClearBtn': 'Limpar',
    'errors.bot': 'Bot',
    'errors.plugin': 'Plugin',
    'errors.command': 'Comando',
    'errors.user': 'Usuário',
    'errors.chat': 'Chat',
    'errors.time': 'Hora',
    'errors.noStack': 'Sem detalhe (stack).',
    'settings.title': 'Ajustes',
    'cookies.title': 'Cookies do YouTube',
    'cookies.loading': 'Carregando...',
    'cookies.loaded': 'Enviados',
    'cookies.empty': 'Sem enviar',
    'cookies.help': 'Sem cookies, o YouTube pode marcar o IP como bot e os downloads de áudio e vídeo falham. Envie o arquivo de cookies (formato Netscape ou cabeçalho) e ele é aplicado sem reiniciar.',
    'cookies.choose': 'Escolher arquivo .txt',
    'cookies.upload': 'Enviar cookies',
    'cookies.remove': 'Remover',
    'account.title': 'Conta',
    'account.changePass': 'Trocar senha do painel',
    'account.newPassPh': 'Nova senha (mínimo de 4 caracteres)',
    'account.savePass': 'Salvar senha',
    'connect.title': 'Conectar um sub-bot',
    'connect.numberLabel': 'Número com código do país',
    'connect.qr': 'Código QR',
    'connect.code': 'Código de emparelhamento',
    'connect.btn': 'Conectar',
    'connect.cancel': 'Cancelar',
    'connect.copy': 'Copiar código',
    'connect.genCode': 'Gerando o código de emparelhamento...',
    'connect.genQr': 'Gerando o código QR...',
    'connect.scanQr': 'Escaneie o código com o WhatsApp, em Aparelhos conectados.',
    'connect.enterCode': 'No WhatsApp vá em Aparelhos conectados, toque em Vincular com o número de telefone e digite este código.',
    'botSettings.title': 'Ajustes de {name}',
    'subbotConfig.title': 'Personalização',
    'subbotConfig.note': 'Nome, texto e foto do menu só para este sub-bot. A foto e o nome da conta do WhatsApp não podem ser alterados.',
    'subbotConfig.nameLabel': 'Nome no menu',
    'subbotConfig.menuTextLabel': 'Texto do menu',
    'subbotConfig.varsHelp': 'Variáveis: @username, @botname, @bottype, @uptime, @week, @date, @rtotal, @rtotalreg. Se vazio, usa o texto padrão.',
    'subbotConfig.imageLabel': 'Foto do menu',
    'subbotConfig.chooseImage': 'Escolher imagem (JPG, PNG ou WebP)',
    'subbotConfig.save': 'Salvar personalização',
    'subbotConfig.removeImage': 'Remover foto',
    'subbotConfig.saved': 'Personalização salva.',
    'subbotConfig.imageSaved': 'Foto do menu salva.',
    'subbotConfig.imageRemoved': 'Foto do menu removida.',
    'subbotConfig.chooseImageFirst': 'Escolha uma imagem primeiro.',
    'confirm.cancel': 'Cancelar',
    'confirm.ok': 'Aceitar',
    'toast.reconnecting': 'Reconectando...',
    'toast.disconnected': 'Sub-bot desconectado',
    'toast.deleted': 'Sub-bot excluído',
    'toast.saved': 'Alteração salva',
    'toast.restarting': 'Reiniciando... o painel voltará sozinho em alguns segundos.',
    'toast.copied': 'Código copiado',
    'toast.copyFail': 'Não foi possível copiar',
    'toast.passChanged': 'Senha alterada',
    'toast.chooseCookies': 'Escolha primeiro o arquivo de cookies.',
    'toast.cookiesUp': 'Cookies enviados. São aplicados sem reiniciar.',
    'toast.cookiesRemoved': 'Cookies removidos',
    'toast.subConnected': 'Sub-bot +{number} conectado',
    'ask.disconnectTitle': 'Desconectar este sub-bot?',
    'ask.disconnectText': 'A sessão é salva e pode ser reconectada.',
    'ask.disconnectBtn': 'Desconectar',
    'ask.deleteTitle': 'Excluir este sub-bot?',
    'ask.deleteText': 'A sessão é apagada e será preciso vinculá-lo de novo.',
    'ask.deleteBtn': 'Excluir',
    'ask.restartTitle': 'Reiniciar o bot principal?',
    'ask.restartText': 'Ele vai desconectar por alguns segundos e voltar sozinho.',
    'ask.restartBtn': 'Reiniciar',
    'ask.cookiesTitle': 'Remover os cookies do YouTube?',
    'ask.cookiesText': 'Os downloads podem falhar se o YouTube marcar o IP como bot.',
    'ask.cookiesBtn': 'Remover',
    'api.sessionExpired': 'Sessão expirada',
    'setting.self.label': 'Só eu (self)',
    'setting.self.desc': 'O bot só responde ao dono. Afeta só este bot.',
    'setting.autoread.label': 'Leitura automática',
    'setting.autoread.desc': 'Marca as mensagens como lidas ao recebê-las.',
    'setting.audios_bot.label': 'Áudios do bot',
    'setting.audios_bot.desc': 'O bot responde aos áudios e notas de voz.',
    'setting.antispam.label': 'Anti-spam',
    'setting.antispam.desc': 'Bloqueia comandos repetidos muito rápido.',
    'setting.anticall.label': 'Anti-ligação',
    'setting.anticall.desc': 'Rejeita as ligações e avisa quem ligou.',
    'setting.antiprivado.label': 'Anti-privado',
    'setting.antiprivado.desc': 'Bloqueia as mensagens no privado.',
    'setting.restrict.label': 'Restringir',
    'setting.restrict.desc': 'Restringe funções de grupo.',
    'setting.modejadibot.label': 'Permitir sub-bots',
    'setting.modejadibot.desc': 'Se estiver desligado, o comando .serbot não funciona.',
    'setting.modoia.label': 'Modo IA',
    'setting.modoia.desc': 'Respostas com inteligência artificial.',
    'setting.nyimak.label': 'Modo nyimak',
    'setting.nyimak.desc': 'O bot só observa e não responde nada. Afeta só este bot.',
    'setting.pconly.label': 'Só privados',
    'setting.pconly.desc': 'O bot só responde em chats privados. Afeta só este bot.',
    'setting.gconly.label': 'Só grupos',
    'setting.gconly.desc': 'O bot só responde em grupos. Afeta só este bot.',
    'setting.swonly.label': 'Só status',
    'setting.swonly.desc': 'O bot só responde a status. Afeta só este bot.',
  },
  ru: {
    'app.title': 'Панель бота',
    'lang.label': 'Язык',
    'net.offline': 'Нет соединения с панелью. Переподключение...',
    'nav.resumen': 'Обзор',
    'nav.principal': 'Главный',
    'nav.subbots': 'Суб-боты',
    'nav.avisos': 'Уведомления',
    'nav.actividad': 'Активность',
    'nav.errores': 'Ошибки',
    'nav.ajustes': 'Настройки',
    'nav.logout': 'Выйти',
    'main.loading': 'Загрузка...',
    'main.active': 'Активен',
    'main.notConnected': 'Не подключён',
    'main.bot': 'Основной бот',
    'main.uptime': 'Время работы',
    'main.restart': 'Перезапустить бота',
    'main.settings': 'Настройки основного бота',
    'sub.title': 'Суб-боты',
    'sub.connect': 'Подключить',
    'sub.seeAll': 'Показать все',
    'sub.online': 'В сети',
    'sub.connecting': 'Подключение',
    'sub.offline': 'Не в сети',
    'sub.error': 'Ошибка',
    'sub.emptyTitle': 'Суб-ботов пока нет',
    'sub.emptyText': 'Подключите номер, и он появится здесь.',
    'sub.emptyBtn': 'Подключить суб-бота',
    'sub.active': 'активен',
    'sub.settings': 'Настройки',
    'sub.reconnect': 'Переподключить',
    'sub.disconnect': 'Отключить',
    'sub.delete': 'Удалить',
    'notices.title': 'Уведомления запуска',
    'notices.note': 'То, что раньше выводилось в консоль при запуске: суб-боты и куки YouTube.',
    'notices.empty': 'Нет уведомлений.',
    'activity.title': 'Недавняя активность',
    'activity.emptyTitle': 'Пока нет активности',
    'activity.emptyText': 'Здесь будет видно, что делают ваши боты.',
    'errors.title': 'Ошибки команд',
    'errors.note': 'Каждый раз, когда команда завершается ошибкой, она сохраняется здесь. Нажмите, чтобы увидеть полностью.',
    'errors.clearAll': 'Очистить всё',
    'errors.empty': 'Ошибок нет.',
    'errors.emptyText': 'Когда команда завершится ошибкой, она появится здесь.',
    'errors.detail': 'Подробности ошибки',
    'errors.message': 'Сообщение',
    'errors.stack': 'Подробности (stack)',
    'errors.copy': 'Копировать',
    'errors.delete': 'Удалить',
    'errors.deleted': 'Ошибка удалена.',
    'errors.cleared': 'Ошибки очищены.',
    'errors.copied': 'Ошибка скопирована.',
    'errors.copyFail': 'Не удалось скопировать.',
    'errors.askClearTitle': 'Очистить все ошибки?',
    'errors.askClearText': 'Все сообщённые ошибки будут удалены. Это действие нельзя отменить.',
    'errors.askClearBtn': 'Очистить',
    'errors.bot': 'Бот',
    'errors.plugin': 'Плагин',
    'errors.command': 'Команда',
    'errors.user': 'Пользователь',
    'errors.chat': 'Чат',
    'errors.time': 'Время',
    'errors.noStack': 'Нет подробностей (stack).',
    'settings.title': 'Настройки',
    'cookies.title': 'Куки YouTube',
    'cookies.loading': 'Загрузка...',
    'cookies.loaded': 'Загружены',
    'cookies.empty': 'Не загружены',
    'cookies.help': 'Без куки YouTube может пометить IP как бота, и загрузка аудио и видео не будет работать. Загрузите файл куки (формат Netscape или заголовок), он применится без перезапуска.',
    'cookies.choose': 'Выбрать файл .txt',
    'cookies.upload': 'Загрузить куки',
    'cookies.remove': 'Удалить',
    'account.title': 'Учётная запись',
    'account.changePass': 'Сменить пароль панели',
    'account.newPassPh': 'Новый пароль (минимум 4 символа)',
    'account.savePass': 'Сохранить пароль',
    'connect.title': 'Подключить суб-бота',
    'connect.numberLabel': 'Номер с кодом страны',
    'connect.qr': 'QR-код',
    'connect.code': 'Код сопряжения',
    'connect.btn': 'Подключить',
    'connect.cancel': 'Отмена',
    'connect.copy': 'Скопировать код',
    'connect.genCode': 'Создание кода сопряжения...',
    'connect.genQr': 'Создание QR-кода...',
    'connect.scanQr': 'Отсканируйте код в WhatsApp, в разделе «Связанные устройства».',
    'connect.enterCode': 'В WhatsApp откройте «Связанные устройства», нажмите «Связать по номеру телефона» и введите этот код.',
    'botSettings.title': 'Настройки: {name}',
    'subbotConfig.title': 'Настройка',
    'subbotConfig.note': 'Имя, текст и фото меню только для этого суб-бота. Фото и имя аккаунта WhatsApp изменить нельзя.',
    'subbotConfig.nameLabel': 'Имя в меню',
    'subbotConfig.menuTextLabel': 'Текст меню',
    'subbotConfig.varsHelp': 'Переменные: @username, @botname, @bottype, @uptime, @week, @date, @rtotal, @rtotalreg. Если пусто, используется стандартный текст.',
    'subbotConfig.imageLabel': 'Фото меню',
    'subbotConfig.chooseImage': 'Выбрать изображение (JPG, PNG или WebP)',
    'subbotConfig.save': 'Сохранить настройки',
    'subbotConfig.removeImage': 'Убрать фото',
    'subbotConfig.saved': 'Настройки сохранены.',
    'subbotConfig.imageSaved': 'Фото меню сохранено.',
    'subbotConfig.imageRemoved': 'Фото меню убрано.',
    'subbotConfig.chooseImageFirst': 'Сначала выберите изображение.',
    'confirm.cancel': 'Отмена',
    'confirm.ok': 'Принять',
    'toast.reconnecting': 'Переподключение...',
    'toast.disconnected': 'Суб-бот отключён',
    'toast.deleted': 'Суб-бот удалён',
    'toast.saved': 'Изменение сохранено',
    'toast.restarting': 'Перезапуск... панель вернётся сама через несколько секунд.',
    'toast.copied': 'Код скопирован',
    'toast.copyFail': 'Не удалось скопировать',
    'toast.passChanged': 'Пароль изменён',
    'toast.chooseCookies': 'Сначала выберите файл куки.',
    'toast.cookiesUp': 'Куки загружены. Применяются без перезапуска.',
    'toast.cookiesRemoved': 'Куки удалены',
    'toast.subConnected': 'Суб-бот +{number} подключён',
    'ask.disconnectTitle': 'Отключить этого суб-бота?',
    'ask.disconnectText': 'Его сессия сохранена, его можно подключить снова.',
    'ask.disconnectBtn': 'Отключить',
    'ask.deleteTitle': 'Удалить этого суб-бота?',
    'ask.deleteText': 'Его сессия будет удалена, и его придётся связать заново.',
    'ask.deleteBtn': 'Удалить',
    'ask.restartTitle': 'Перезапустить основного бота?',
    'ask.restartText': 'Он отключится на несколько секунд и вернётся сам.',
    'ask.restartBtn': 'Перезапустить',
    'ask.cookiesTitle': 'Удалить куки YouTube?',
    'ask.cookiesText': 'Загрузки могут не работать, если YouTube пометит IP как бота.',
    'ask.cookiesBtn': 'Удалить',
    'api.sessionExpired': 'Сессия истекла',
    'setting.self.label': 'Только я (self)',
    'setting.self.desc': 'Бот отвечает только владельцу. Влияет только на этого бота.',
    'setting.autoread.label': 'Авточтение',
    'setting.autoread.desc': 'Помечает сообщения прочитанными при получении.',
    'setting.audios_bot.label': 'Аудио бота',
    'setting.audios_bot.desc': 'Бот отвечает на аудио и голосовые сообщения.',
    'setting.antispam.label': 'Анти-спам',
    'setting.antispam.desc': 'Блокирует слишком частые повторяющиеся команды.',
    'setting.anticall.label': 'Анти-звонки',
    'setting.anticall.desc': 'Отклоняет звонки и уведомляет звонящего.',
    'setting.antiprivado.label': 'Анти-личка',
    'setting.antiprivado.desc': 'Блокирует сообщения в личных чатах.',
    'setting.restrict.label': 'Ограничить',
    'setting.restrict.desc': 'Ограничивает функции групп.',
    'setting.modejadibot.label': 'Разрешить суб-ботов',
    'setting.modejadibot.desc': 'Если выключено, команда .serbot не работает.',
    'setting.modoia.label': 'Режим ИИ',
    'setting.modoia.desc': 'Ответы с искусственным интеллектом.',
    'setting.nyimak.label': 'Режим nyimak',
    'setting.nyimak.desc': 'Бот только наблюдает и ни на что не отвечает. Влияет только на этого бота.',
    'setting.pconly.label': 'Только личка',
    'setting.pconly.desc': 'Бот отвечает только в личных чатах. Влияет только на этого бота.',
    'setting.gconly.label': 'Только группы',
    'setting.gconly.desc': 'Бот отвечает только в группах. Влияет только на этого бота.',
    'setting.swonly.label': 'Только статусы',
    'setting.swonly.desc': 'Бот отвечает только на статусы. Влияет только на этого бота.',
  },
};


// ---- Idioma del panel ----
// El usuario elige en qué idioma se muestra el panel (se guarda en el
// navegador). Los textos del bot que llegan del servidor (actividad,
// avisos, motivo del estado) siguen en español: son datos, no interfaz.
const LANGS = ['es', 'en', 'ar', 'fr', 'pt-br', 'ru'];
const LOCALE = { es: 'es-MX', en: 'en-US', ar: 'ar-EG', fr: 'fr-FR', 'pt-br': 'pt-BR', ru: 'ru-RU' };
let currentLang = localStorage.getItem('mystic-panel-lang') || 'es';
if (!LANGS.includes(currentLang)) currentLang = 'es';

function t(key, fallback) {
  const lang = I18N[currentLang] || I18N.es;
  let s = lang[key];
  if (s == null) s = I18N.es[key];
  if (s == null) s = fallback != null ? fallback : key;
  return s;
}

function applyI18n() {
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('app.title') + ' | The Mystic Bot MD';
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  const sel = $('lang-select');
  if (sel) sel.value = currentLang;
  // Volver a dibujar lo dinámico (insignias, tarjetas, ajustes, errores) en el idioma nuevo.
  refreshStatus().catch(() => {});
  loadMainSettings().catch(() => {});
  loadErrors().catch(() => {});
}

function setLang(lang) {
  if (!LANGS.includes(lang)) lang = 'es';
  currentLang = lang;
  try { localStorage.setItem('mystic-panel-lang', lang); } catch {}
  applyI18n();
}


let connectSessionId = null;

const ic = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const dotClass = (s) => (s === 'online' ? 'on' : s === 'connecting' ? 'warn' : s === 'error' ? 'off' : '');

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtUptime(ms) {
  if (ms == null) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const hms = [h, m, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
  return d ? `${d} d ${hms}` : hms;
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString(LOCALE[currentLang] || 'es-MX', { hour: '2-digit', minute: '2-digit' });
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (res.redirected && /\/login/.test(res.url)) {
    window.location.href = '/login';
    throw new Error(t('api.sessionExpired'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

// ---- Avisos y confirmaciones (reemplazan alert y confirm) ----
function toast(text, bad) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function ask(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    const dlg = $('cdlg');
    $('c-title').textContent = title;
    $('c-text').textContent = text;
    const ok = $('c-ok');
    ok.textContent = okLabel || t('confirm.ok');
    ok.className = 'btn primary' + (danger ? ' danger' : '');
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

// Cerrar una hoja al tocar fuera de ella.
document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
});

// ---- Secciones con URL (#resumen, #subbots...) ----
function renderSection() {
  const id = SECTIONS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'resumen';
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + id));
  document.querySelectorAll('#sidebar [data-section]').forEach((a) => {
    if (a.dataset.section === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (id === 'errores') loadErrors().catch(() => {});
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', renderSection);
renderSection();

// ---- Uptime en tiempo real ----
// El servidor manda el uptime (ms) y el cliente lo hace avanzar cada segundo
// sin volver a dibujar la lista. El estado que llega por socket lo reancla.
setInterval(() => {
  document.querySelectorAll('[data-uptime]').forEach((el) => {
    const base = Number(el.dataset.uptime);
    const at = Number(el.dataset.uptimeAt);
    if (Number.isNaN(base) || Number.isNaN(at)) return;
    el.textContent = fmtUptime(base + (Date.now() - at));
  });
}, 1000);

function uptimeSpan(ms) {
  if (ms == null) return '<span class="uptime">—</span>';
  return `<span class="uptime" data-uptime="${ms}" data-uptime-at="${Date.now()}">${fmtUptime(ms)}</span>`;
}

// ---- Dibujo del estado ----
function renderStatus(status) {
  const main = status.main;
  const mainState = main.status || (main.connected ? 'online' : 'offline');
  $('main-dot').className = 'dot ' + (main.connected ? 'on live' : 'off');
  $('main-name').textContent = main.name || t('main.bot');
  $('main-badge').className = 'badge ' + mainState;
  $('main-badge').textContent = t('sub.' + mainState);
  $('main-number').textContent = main.number ? '+' + main.number : t('main.notConnected');
  const mainUp = $('main-uptime');
  mainUp.dataset.uptime = main.uptime;
  mainUp.dataset.uptimeAt = Date.now();
  mainUp.textContent = fmtUptime(main.uptime);
  $('rs-dot').className = 'dot ' + (main.connected ? 'on live' : 'off');
  $('rs-name').textContent = main.name || t('main.bot');
  $('rs-badge').className = 'badge ' + mainState;
  $('rs-badge').textContent = t('sub.' + mainState);
  const rsUp = $('rs-uptime');
  rsUp.dataset.uptime = main.uptime;
  rsUp.dataset.uptimeAt = Date.now();
  rsUp.textContent = fmtUptime(main.uptime);

  const subs = status.subbots || [];
  $('sub-count').textContent = `(${subs.length})`;
  $('sub-count-2').textContent = `(${subs.length})`;
  $('nav-sub-count').textContent = subs.length;
  $('nav-sub-count').hidden = !subs.length;
  const counts = { online: 0, connecting: 0, offline: 0, error: 0 };
  subs.forEach((b) => { counts[b.status] = (counts[b.status] || 0) + 1; });
  ['online', 'connecting', 'offline', 'error'].forEach((k) => { $('t-' + k).textContent = counts[k]; });

  $('sub-list').innerHTML = subs.length
    ? subs.map((b) => `
      <div class="card sub-card"><div class="sub">
        <span class="avatar">${escapeHtml((b.name || '?').trim().charAt(0).toUpperCase())}<span class="dot ${dotClass(b.status)}"></span></span>
        <div class="info">
          <div class="name">${escapeHtml(b.name)}</div>
          <div class="num">+${escapeHtml(b.number)}</div>
          <div class="stat">${t('sub.active')} ${uptimeSpan(b.uptime)}${b.reason ? `<span class="reason">${escapeHtml(b.reason)}</span>` : ''}</div>
        </div>
        <div class="actions">
          ${b.status === 'online' ? `<button class="btn small ghost" data-settings="${escapeHtml(b.jid)}" data-name="${escapeHtml(b.name)}" aria-label="${t('sub.settings')}" title="${t('sub.settings')}">${ic('sliders')}</button>` : ''}
          ${b.status === 'offline' || b.status === 'error' ? `<button class="btn small ghost" data-reconnect="${escapeHtml(b.jid)}" aria-label="${t('sub.reconnect')}" title="${t('sub.reconnect')}">${ic('refresh')}</button>` : ''}
          ${b.status === 'online' ? `<button class="btn small ghost" data-disconnect="${escapeHtml(b.jid)}" aria-label="${t('sub.disconnect')}" title="${t('sub.disconnect')}">${ic('power')}</button>` : ''}
          <button class="btn small ghost" data-regen-key="${escapeHtml(b.jid)}" aria-label="${t('sub.regenKey')}" title="${t('sub.regenKey')}">🔑</button>
          <a class="btn small ghost" href="/admin/subbots/${encodeURIComponent(b.jid)}">Administrar</a>
          <button class="btn small ghost danger" data-delete="${escapeHtml(b.jid)}" aria-label="${t('sub.delete')}" title="${t('sub.delete')}">${ic('trash')}</button>
        </div>
      </div></div>`).join('')
    : `<div class="card"><div class="empty"><b>${t('sub.emptyTitle')}</b>${t('sub.emptyText')}<br><button class="btn primary" data-open-connect type="button">${ic('plus')}${t('sub.emptyBtn')}</button></div></div>`;

  const notices = status.notices || [];
  $('notices').innerHTML = notices.length
    ? notices.map((n) => `<li><span class="time">${fmtTime(n.time)}</span><span>${escapeHtml(n.text)}</span></li>`).join('')
    : '<li class="empty">' + t('notices.empty') + '</li>';

  const cookies = status.cookies || {};
  $('cookies-status').textContent = cookies.loaded
    ? `${t('cookies.loaded')} (${Math.round(((cookies.size || 0) / 1024) * 10) / 10} KB${cookies.updatedAt ? ', ' + new Date(cookies.updatedAt).toLocaleDateString(LOCALE[currentLang] || 'es-MX') : ''})`
    : t('cookies.empty');

  const errCount = status.errorCount || 0;
  $('nav-err-count').textContent = errCount;
  $('nav-err-count').hidden = !errCount;
  $('err-count').textContent = errCount ? `(${errCount})` : '';

  renderActivity(status.activity || []);
}

function renderActivity(items) {
  $('activity').innerHTML = items.length
    ? items.map((a) => `<li><span class="time">${fmtTime(a.time)}</span><span>${escapeHtml(a.text)}</span></li>`).join('')
    : '<li class="empty"><b>' + t('activity.emptyTitle') + '</b>' + t('activity.emptyText') + '</li>';
}

// ---- Errores de comandos (Fase 4) ----
// La lista muestra el resumen (hora, bot, plugin, comando y primera
// línea del error) para que no sea larga; el detalle completo (con el
// stack) se ve al tocar un error.
let errorsCache = [];
let currentErrorId = null;

function renderErrors(items) {
  errorsCache = items;
  $('errors-list').innerHTML = items.length
    ? items.map((e) => `
      <button class="err-row" data-error="${escapeHtml(e.id)}" type="button">
        <span class="err-ic">${ic('warn')}</span>
        <span class="err-main">
          <span class="err-cmd">${escapeHtml(e.command || e.plugin || '—')}</span>
          <span class="err-msg">${escapeHtml(e.message)}</span>
          <span class="err-sub">${escapeHtml(e.plugin || '')}${e.bot ? ' · +' + escapeHtml(e.bot.split('@')[0].split(':')[0]) : ''}</span>
        </span>
        <span class="err-time">${fmtTime(e.time)}</span>
      </button>`).join('')
    : '<div class="empty"><b>' + t('errors.empty') + '</b>' + t('errors.emptyText') + '</div>';
}

async function loadErrors() {
  try {
    const data = await api('/api/errors');
    renderErrors(data.errors || []);
  } catch (e) {
    renderErrors([]);
  }
}

async function openError(id) {
  try {
    const { error: e } = await api('/api/errors/' + encodeURIComponent(id));
    currentErrorId = e.id;
    const rows = [
      [t('errors.time'), new Date(e.time).toLocaleString(LOCALE[currentLang] || 'es-MX')],
      [t('errors.bot'), e.bot ? '+' + e.bot.split('@')[0].split(':')[0] : '—'],
      [t('errors.plugin'), e.plugin || '—'],
      [t('errors.command'), e.command || '—'],
      [t('errors.user'), e.user ? '+' + e.user.split('@')[0].split(':')[0] : '—'],
      [t('errors.chat'), e.chat || '—'],
    ];
    $('error-meta').innerHTML = rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('');
    $('error-message').textContent = e.message || '';
    $('error-stack').textContent = e.stack || t('errors.noStack');
    $('error-sheet').showModal();
  } catch (err) {
    toast(err.message, true);
  }
}

$('errors-list').addEventListener('click', (e) => {
  const row = e.target.closest('[data-error]');
  if (row) openError(row.dataset.error);
});

$('errors-clear').addEventListener('click', async () => {
  if (!errorsCache.length) return;
  if (!(await ask(t('errors.askClearTitle'), t('errors.askClearText'), t('errors.askClearBtn'), true))) return;
  try {
    await api('/api/errors', { method: 'DELETE' });
    toast(t('errors.cleared'));
    loadErrors().catch(() => {});
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('error-close').addEventListener('click', () => $('error-sheet').close());

$('error-copy').addEventListener('click', () => {
  const text = $('error-message').textContent + '\n\n' + $('error-stack').textContent;
  navigator.clipboard.writeText(text)
    .then(() => toast(t('errors.copied')), () => toast(t('errors.copyFail'), true));
});

$('error-delete').addEventListener('click', async () => {
  if (!currentErrorId) return;
  try {
    await api('/api/errors/' + encodeURIComponent(currentErrorId), { method: 'DELETE' });
    $('error-sheet').close();
    currentErrorId = null;
    toast(t('errors.deleted'));
    loadErrors().catch(() => {});
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

// Acciones de la lista de sub-bots (un solo escucha, sin importar cuántas veces se redibuje).
$('sub-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const d = btn.dataset;
  try {
    if (d.openConnect !== undefined) return openConnect();
    if (d.settings) return openBotSettings(d.settings, d.name);
    if (d.reconnect) {
      btn.disabled = true;
      await api('/api/subbots/' + encodeURIComponent(d.reconnect) + '/reconnect', { method: 'POST' });
      toast(t('toast.reconnecting'));
    } else if (d.disconnect) {
      if (!(await ask(t('ask.disconnectTitle'), t('ask.disconnectText'), t('ask.disconnectBtn')))) return;
      await api('/api/subbots/' + encodeURIComponent(d.disconnect) + '/disconnect', { method: 'POST' });
      toast(t('toast.disconnected'));
    } else if (d.regenKey) {
      if (!(await ask(t('sub.regenKey'), t('sub.regenKeyTitle'), t('sub.regenKeyBtn')))) return;
      btn.disabled = true;
      const { password } = await api('/api/subbots/' + encodeURIComponent(d.regenKey) + '/panel-password', { method: 'POST' });
      showPanelPassword(password);
      toast(t('sub.regenKeyDone'));
    } else if (d.delete) {
      if (!(await ask(t('ask.deleteTitle'), t('ask.deleteText'), t('ask.deleteBtn'), true))) return;
      await api('/api/subbots/' + encodeURIComponent(d.delete), { method: 'DELETE' });
      toast(t('toast.deleted'));
    }
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
});

// Muestra la clave nueva del panel una sola vez (con botón para
// copiarla). El diálogo se crea en el momento y se borra al cerrarse:
// la clave no queda guardada en la página.
function showPanelPassword(password) {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `
    <div class="sheet-body">
      <h3>${escapeHtml(t('sub.regenKeyNew'))}</h3>
      <p class="muted">${escapeHtml(t('sub.regenKeyOnce'))}</p>
      <div class="code">${escapeHtml(password)}</div>
      <div class="row">
        <button class="btn primary" type="button" id="pp-copy">${escapeHtml(t('sub.regenKeyCopy'))}</button>
        <button class="btn ghost" type="button" id="pp-close">${escapeHtml(t('sub.regenKeyClose'))}</button>
      </div>
    </div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.querySelector('#pp-copy').addEventListener('click', () => {
    navigator.clipboard.writeText(password)
      .then(() => toast(t('sub.regenKeyCopied')), () => toast(t('sub.regenKeyCopyFail'), true));
  });
  dlg.querySelector('#pp-close').addEventListener('click', () => dlg.close());
  dlg.showModal();
}

// ---- Ajustes ----
// El bot principal tiene sus ajustes en su propia página, y cada sub-bot
// en su propia hoja (botón de ajustes en su tarjeta). Todos los ajustes
// son por bot: ya no hay globales.
async function loadMainSettings() {
  const data = await api('/api/settings?bot=main');
  renderToggles($('bot-settings'), data.botMeta, data.botSettings, 'main');
}

let currentConfigJid = null;

async function openBotSettings(jid, name) {
  $('bs-title').textContent = t('botSettings.title').replace('{name}', name);
  $('sub-settings').innerHTML = '<div class="skel-row"></div>';
  $('bot-sheet').showModal();
  try {
    const data = await api('/api/settings?bot=' + encodeURIComponent(jid));
    renderToggles($('sub-settings'), data.botMeta, data.botSettings, jid);
    loadSubBotConfig(jid).catch(() => {});
  } catch (e) {
    $('bot-sheet').close();
    toast(e.message, true);
  }
}
$('bot-close').addEventListener('click', () => $('bot-sheet').close());

// ---- Personalización por sub-bot (Serbot Fase 3) ----
// Nombre, texto y foto del menú propios de cada sub-bot.
async function loadSubBotConfig(jid) {
  currentConfigJid = jid;
  $('cfg-name').value = '';
  $('cfg-menutext').value = '';
  $('cfg-image').value = '';
  $('cfg-image-name').textContent = t('subbotConfig.chooseImage');
  $('cfg-image-preview').hidden = true;
  $('cfg-image-preview').removeAttribute('src');
  const { config } = await api('/api/subbots/' + encodeURIComponent(jid) + '/config');
  $('cfg-name').value = config.name || '';
  $('cfg-menutext').value = config.menuText || '';
  if (config.hasImage) {
    $('cfg-image-preview').src = '/api/subbots/' + encodeURIComponent(jid) + '/config/image';
    $('cfg-image-preview').hidden = false;
  }
}

$('cfg-save').addEventListener('click', async () => {
  if (!currentConfigJid) return;
  try {
    await api('/api/subbots/' + encodeURIComponent(currentConfigJid) + '/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('cfg-name').value, menuText: $('cfg-menutext').value }),
    });
    // La foto se sube aparte, solo si se eligió una nueva.
    const file = $('cfg-image').files[0];
    if (file) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
      });
      await api('/api/subbots/' + encodeURIComponent(currentConfigJid) + '/config/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: dataUrl }),
      });
      $('cfg-image').value = '';
      $('cfg-image-name').textContent = t('subbotConfig.chooseImage');
    }
    toast(t('subbotConfig.saved'));
    loadSubBotConfig(currentConfigJid).catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('cfg-image').addEventListener('change', () => {
  const f = $('cfg-image').files[0];
  $('cfg-image-name').textContent = f ? f.name : t('subbotConfig.chooseImage');
  if (f) {
    const reader = new FileReader();
    reader.onload = () => {
      $('cfg-image-preview').src = reader.result;
      $('cfg-image-preview').hidden = false;
    };
    reader.readAsDataURL(f);
  }
});

$('cfg-remove-image').addEventListener('click', async () => {
  if (!currentConfigJid) return;
  try {
    await api('/api/subbots/' + encodeURIComponent(currentConfigJid) + '/config/image', { method: 'DELETE' });
    toast(t('subbotConfig.imageRemoved'));
    loadSubBotConfig(currentConfigJid).catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

function renderToggles(container, meta, values, bot) {
  container.innerHTML = meta.map((s) => `
    <label class="toggle">
      <span><span class="label">${escapeHtml(t('setting.' + s.key + '.label', s.label))}</span><span class="desc">${escapeHtml(t('setting.' + s.key + '.desc', s.desc))}</span></span>
      <span class="switch"><input type="checkbox" data-key="${escapeHtml(s.key)}" ${values[s.key] ? 'checked' : ''}><span class="slider"></span></span>
    </label>`).join('');
  container.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.onchange = async () => {
      input.disabled = true;
      try {
        await api('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bot, key: input.dataset.key, value: input.checked }),
        });
        toast(t('toast.saved'));
      } catch (e) {
        toast(e.message, true);
        input.checked = !input.checked;
      }
      input.disabled = false;
    };
  });
}

async function refreshStatus() {
  renderStatus(await api('/api/status'));
}

// ---- Reiniciar el bot principal ----
$('restart-btn').addEventListener('click', async () => {
  if (!(await ask(t('ask.restartTitle'), t('ask.restartText'), t('ask.restartBtn')))) return;
  try {
    await api('/api/restart', { method: 'POST' });
    toast(t('toast.restarting'));
  } catch (e) {
    toast(e.message, true);
  }
});

// ---- Conectar sub-bot (hoja inferior) ----
const sheet = $('connect-sheet');

function resetConnect() {
  $('connect-form').hidden = false;
  $('connect-area').hidden = true;
  $('connect-qr').hidden = true;
  $('connect-code').hidden = true;
  $('connect-copy').hidden = true;
}

function openConnect() {
  resetConnect();
  sheet.showModal();
}

$('open-connect').addEventListener('click', openConnect);
$('connect-close').addEventListener('click', () => sheet.close());
$('connect-cancel').addEventListener('click', () => sheet.close());

// Al cerrar la hoja con una vinculación a medias, se cancela la sesión.
sheet.addEventListener('close', async () => {
  const id = connectSessionId;
  connectSessionId = null;
  if (id) await api('/api/connect/' + id, { method: 'DELETE' }).catch(() => {});
});

$('connect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const number = $('connect-number').value.replace(/[^0-9]/g, '');
  const method = document.querySelector('input[name="method"]:checked').value;
  $('connect-btn').disabled = true;
  try {
    const { sessionId } = await api('/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number, method }),
    });
    connectSessionId = sessionId;
    $('connect-form').hidden = true;
    $('connect-area').hidden = false;
    $('connect-status').textContent = method === 'code'
      ? t('connect.genCode')
      : t('connect.genQr');
  } catch (err) {
    toast(err.message, true);
  }
  $('connect-btn').disabled = false;
});

$('connect-copy').addEventListener('click', () => {
  navigator.clipboard.writeText($('connect-code').textContent.trim())
    .then(() => toast(t('toast.copied')), () => toast(t('toast.copyFail'), true));
});

// ---- Contraseña ----
$('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: $('new-password').value }),
    });
    $('new-password').value = '';
    toast(t('toast.passChanged'));
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Cookies de YouTube ----
// El archivo se lee en el navegador y se manda como texto en JSON.
$('cookies-file').addEventListener('change', () => {
  const f = $('cookies-file').files[0];
  $('cookies-name').textContent = f ? f.name : t('cookies.choose');
  $('cookies-name').closest('.filepick').classList.toggle('has', !!f);
});

$('cookies-upload').addEventListener('click', async () => {
  const file = $('cookies-file').files[0];
  if (!file) return toast(t('toast.chooseCookies'), true);
  try {
    await api('/api/cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: await file.text() }),
    });
    toast(t('toast.cookiesUp'));
    $('cookies-file').value = '';
    $('cookies-file').dispatchEvent(new Event('change'));
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('cookies-remove').addEventListener('click', async () => {
  if (!(await ask(t('ask.cookiesTitle'), t('ask.cookiesText'), t('ask.cookiesBtn'), true))) return;
  try {
    await api('/api/cookies', { method: 'DELETE' });
    toast(t('toast.cookiesRemoved'));
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Tiempo real ----
const socket = io();
socket.on('status', renderStatus);
socket.on('activity', renderActivity);
socket.on('disconnect', () => { $('net').hidden = false; });
socket.on('connect', () => {
  if (!$('net').hidden) { $('net').hidden = true; refreshStatus().catch(() => {}); }
});
socket.on('subbot-qr', ({ sessionId, dataUrl }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-qr').src = dataUrl;
  $('connect-qr').hidden = false;
  $('connect-status').textContent = t('connect.scanQr');
});
socket.on('subbot-code-requested', ({ sessionId }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = t('connect.genCode');
});
socket.on('subbot-code', ({ sessionId, code }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-code').textContent = code;
  $('connect-code').hidden = false;
  $('connect-copy').hidden = false;
  $('connect-status').textContent = t('connect.enterCode');
});
socket.on('subbot-connected', async ({ sessionId, number }) => {
  if (sessionId !== connectSessionId) return;
  connectSessionId = null; // evita que al cerrar la hoja se cancele una sesión ya conectada
  sheet.close();
  $('connect-number').value = '';
  await refreshStatus().catch(() => {});
  toast(t('toast.subConnected').replace('{number}', number));
});
socket.on('subbot-error', ({ sessionId, message }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = message;
  connectSessionId = null;
});

// Un error nuevo llega en vivo: si la sección de errores está abierta
// se añade arriba de la lista; el contador lo actualiza el estado.
socket.on('error-reported', (err) => {
  if (location.hash.slice(1) === 'errores') {
    renderErrors([err, ...errorsCache]);
  }
});

// ---- Selector de idioma ----
$('lang-select').addEventListener('change', (e) => setLang(e.target.value));

// ---- Inicio ----
// applyI18n pone los textos estáticos en el idioma elegido y vuelve a
// dibujar lo dinámico (estado y ajustes) en ese idioma.
applyI18n();

