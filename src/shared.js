// Lo que usan por igual la tarjeta (`index.js`) y los amigos (`friends/`). Sin DOM al cargar.

/**
 * Guarda la nota privada sin calificar (`''` la borra). `false`: esta identidad no sabe, y la nota
 * va con `setRating`.
 * @param {{ setPeerNotes?(pubkey: string, notes: string): Promise<unknown> } | null | undefined} identity
 * @param {string} pubkey
 * @param {string} note
 * @returns {Promise<boolean>}
 */
export const savePeerNote = async (identity, pubkey, note) => {
  if (!identity || typeof identity.setPeerNotes !== 'function') return false
  try {
    await identity.setPeerNotes(pubkey, note)
    return true
  } catch (e) {
    // MIGRACIÓN, quitar el 2027-03-31: el cliente ya tiene el método y la bóveda servida
    // (≤ 0.146.4) todavía no. Cualquier otro fallo se lanza.
    if (/** @type {Error} */ (e)?.message === 'Unknown method: setPeerNotes') return false
    throw e
  }
}

/**
 * El idioma de un componente: su atributo `lang` si es `es` o `en`; si no (`auto`, ausente u
 * otro), el de la página y, si la página no lo dice, el del navegador. Español si no es inglés.
 * @param {Element} el
 * @returns {'es' | 'en'}
 */
export const langOf = (el) => {
  const attr = (el.getAttribute('lang') || '').slice(0, 2).toLowerCase()
  if (attr === 'es' || attr === 'en') return attr
  const page = document.documentElement.lang || navigator.language || ''
  return page.toLowerCase().startsWith('en') ? 'en' : 'es'
}

/** @type {Record<string, string>} */
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/**
 * Texto listo para meter en HTML.
 * @param {unknown} s
 * @returns {string}
 */
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c])
