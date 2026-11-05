// Textos de las piezas de amigos, es/en (tuteo, sin voseo; lenguaje llano, CONVENCIONES §9).
export const TEXTS = {
  es: {
    tabAdd: 'Por código',
    tabMine: 'Mi código',
    info: 'Escribe el código de 6 caracteres que te dio tu amigo, o escanea su QR.',
    fieldCode: 'Código de tu amigo',
    phCode: 'ej. K7M2Q9',
    paste: 'Pegar',
    scan: 'Escanear su QR',
    fieldAlias: 'Apodo (opcional)',
    phAlias: 'ej. Bob del ajedrez',
    hint: 'Le enviaremos una solicitud cifrada. Cuando la acepte, aparecerá en tus contactos.',
    mineInfo: 'Dile este código a tu amigo, o deja que escanee el QR. Son 6 caracteres, valen para una sola persona y caducan a los pocos minutos: se renueva solo.',
    qrHint: 'Que apunte la cámara de su teléfono a este código.',
    copy: 'Copiar',
    cancel: 'Cancelar',
    send: 'Enviar solicitud',
    sending: 'Enviando…',
    done: 'Listo',
    toInfo: 'Vas a enviarle una solicitud de amistad a {nick}. Cuando la acepte, podrás escribirle.',
    toNoNick: 'esta persona',
    errInvalid: 'Ese código no vale. Son 6 caracteres y caducan a los pocos minutos: pídele uno nuevo.',
    errOwn: 'Ese es tu propio código.',
    errOffline: 'Todavía no hay conexión. Espera un momento y vuelve a intentarlo.',
    errNoCode: 'Ese QR no lleva ningún código de amigo.',
    errSend: 'No se pudo enviar la solicitud.',
    reqTitle: 'Solicitudes de amistad',
    reqEmpty: 'No tienes solicitudes pendientes.',
    vouched: 'avalado por tu red',
    vouchedTitle: 'Avalado por tu red de confianza',
    stranger: 'desconocido',
    strangerTitle: 'Desconocido: nadie de tu red lo avala',
    wants: 'Quiere añadirte como amigo',
    waiting: 'Esperando a que acepte tu solicitud',
    accept: 'Aceptar y añadir a contactos',
    dismiss: 'Descartar',
    cancelReq: 'Cancelar solicitud',
  },
  en: {
    tabAdd: 'By code',
    tabMine: 'My code',
    info: 'Type the 6-character code your friend gave you, or scan their QR.',
    fieldCode: "Your friend's code",
    phCode: 'e.g. K7M2Q9',
    paste: 'Paste',
    scan: 'Scan their QR',
    fieldAlias: 'Nickname (optional)',
    phAlias: 'e.g. Bob from chess',
    hint: 'We will send them an encrypted request. Once they accept, they show up in your contacts.',
    mineInfo: 'Tell your friend this code, or let them scan the QR. It is 6 characters, works for one person only and expires after a few minutes: it renews itself.',
    qrHint: 'Have them point their phone camera at this code.',
    copy: 'Copy',
    cancel: 'Cancel',
    send: 'Send request',
    sending: 'Sending…',
    done: 'Done',
    toInfo: 'You are about to send a friend request to {nick}. Once they accept, you can write to them.',
    toNoNick: 'this person',
    errInvalid: 'That code is not valid. Codes are 6 characters and expire after a few minutes — ask for a new one.',
    errOwn: 'That is your own code.',
    errOffline: 'There is no connection yet. Wait a moment and try again.',
    errNoCode: 'That QR does not carry a friend code.',
    errSend: 'The request could not be sent.',
    reqTitle: 'Friend requests',
    reqEmpty: 'No pending requests.',
    vouched: 'vouched by your network',
    vouchedTitle: 'Vouched by your trust network',
    stranger: 'stranger',
    strangerTitle: 'Stranger: nobody in your network vouches for them',
    wants: 'Wants to add you as a friend',
    waiting: 'Waiting for them to accept your request',
    accept: 'Accept and add to contacts',
    dismiss: 'Dismiss',
    cancelReq: 'Cancel request',
  },
}

/**
 * El idioma del atributo `lang`, o el de la página; español si no es inglés.
 * @param {Element} el
 * @returns {'es' | 'en'}
 */
export const langOf = (el) => {
  const l = (el.getAttribute('lang') || document.documentElement.lang || navigator.language || 'es').slice(0, 2)
  return l === 'en' ? 'en' : 'es'
}

/** @type {Record<string, string>} */
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/**
 * Texto listo para meter en HTML.
 * @param {unknown} s
 * @returns {string}
 */
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c])
