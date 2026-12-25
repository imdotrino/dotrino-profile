// <dotrino-add-friend>: AÑADIR UN AMIGO desde cualquier app. Dos pestañas: «Por código» (teclear,
// pegar o escanear el QR del otro) y «Mi código» (el tuyo, con su QR). Con `.peer` (un enlace
// `#to=`) ya se sabe a quién y solo queda el apodo. La solicitud la manda `.friends`
// (`createFriends`); el componente no guarda nada. Shadow DOM, tokens del tema (`--dt-*`), es/en.
//
//   <dotrino-add-friend lang="es"></dotrino-add-friend>
//   el.friends = friends                    // createFriends({ identity, client, nickname })
//   el.addEventListener('dotrino-friend-requested', (e) => cerrar())   // detail: { pubkey }
//   el.addEventListener('dotrino-friend-cancel', () => cerrar())
//
// Atributos: `lang`, `tab` ('add' | 'mine'), `code` (un código que llegó con `#add=`),
// `link-base` (la página a la que lleva el QR; por defecto, esta).
import '@dotrino/qr'
import { TEXTS } from './i18n.js'
import { langOf, escapeHtml } from '../shared.js'
import { CODE_RE, normalizeCode, codeFromText } from './friends.js'

/**
 * @typedef {import('./types.js').Friends} Friends
 * @typedef {import('./types.js').ProfileCard} ProfileCard
 * @typedef {{ pubkey: string, nickname?: string, card?: ProfileCard | null }} PeerLink
 * @typedef {import('@dotrino/qr').DotrinoQr} DotrinoQr
 * @typedef {import('@dotrino/qr').DotrinoQrScan} DotrinoQrScan
 */

const STYLE = `
:host { display: block; font-family: var(--dt-font, inherit); color: var(--dt-text, inherit); }
* { box-sizing: border-box; }
.tabs { display: flex; gap: 4px; background: var(--dt-surface-2, rgba(0,0,0,.05)); padding: 4px; border-radius: 999px; margin-bottom: 18px; }
.tab { flex: 1; background: transparent; border: 0; padding: 9px 14px; font: inherit; font-size: 13.5px; font-weight: 500; color: var(--dt-muted, #666); cursor: pointer; border-radius: 999px; }
.tab[aria-selected="true"] { background: var(--dt-surface, #fff); color: var(--dt-text, inherit); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.pane { display: flex; flex-direction: column; gap: 14px; }
.info { margin: 0; font-size: 13px; line-height: 1.5; color: var(--dt-muted, #666); background: var(--dt-surface-2, rgba(0,0,0,.04)); border: 1px solid var(--dt-border, rgba(0,0,0,.1)); border-radius: var(--dt-radius, 12px); padding: 12px 14px; }
label { display: block; font-size: 13px; font-weight: 500; color: var(--dt-muted, #666); }
label span { display: block; margin-bottom: 6px; }
input { width: 100%; font: inherit; font-size: 15px; padding: 10px 12px; border-radius: var(--dt-radius-sm, 10px); border: 1px solid var(--dt-border, rgba(0,0,0,.2)); background: var(--dt-surface, #fff); color: var(--dt-text, inherit); }
.code { font-family: ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; }
.row { display: flex; gap: 8px; }
.row input { flex: 1; }
button.btn { font: inherit; font-size: 14px; font-weight: 600; padding: 10px 16px; border-radius: 999px; border: 0; cursor: pointer; background: var(--dt-accent, #00658c); color: var(--dt-on-accent, #fff); }
button.btn.secondary { background: var(--dt-surface-2, rgba(0,0,0,.06)); color: var(--dt-text, inherit); border: 1px solid var(--dt-border, rgba(0,0,0,.12)); }
button.btn:disabled { opacity: .55; cursor: default; }
.mine { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mine code { font-size: 26px; font-weight: 700; letter-spacing: .18em; }
.qr { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.hint { margin: 0; font-size: 12.5px; color: var(--dt-muted, #666); }
.error { margin: 0; font-size: 13px; color: var(--dt-danger, #b3261e); }
.foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
`

export class DotrinoAddFriend extends HTMLElement {
  static get observedAttributes () { return ['lang', 'tab', 'code'] }

  constructor () {
    super()
    /** El mismo que `this.shadowRoot`, que el tipo da por posiblemente nulo. */
    this._sr = this.attachShadow({ mode: 'open' })
    /** @type {Friends | null} */
    this._friends = null
    /** @type {PeerLink | null} */
    this._peer = null
    /** @type {'add' | 'mine'} */
    this._tab = 'add'
    this._code = ''
    this._alias = ''
    this._error = ''
    this._sending = false
    this._scan = false
    /** @type {(() => void) | null} */
    this._off = null
  }

  /** @param {Friends | null} f */
  set friends (f) {
    this._off?.()
    this._friends = f
    this._off = f?.onChange?.(() => this._renderMine()) || null
    if (f && !f.code) f.refreshCode?.()
    this._render()
  }
  get friends () { return this._friends }

  /**
   * `{ pubkey, nickname?, card? }`: a quién (un enlace `#to=`).
   * @param {PeerLink | null} p
   */
  set peer (p) { this._peer = p || null; if (p?.nickname && !this._alias) this._alias = p.nickname; this._render() }
  get peer () { return this._peer }

  connectedCallback () {
    this._tab = this.getAttribute('tab') === 'mine' ? 'mine' : 'add'
    const code = this.getAttribute('code')
    if (code) this._code = code
    this._render()
  }
  disconnectedCallback () { this._off?.(); this._off = null }
  /**
   * @param {string} name
   * @param {string | null} _o
   * @param {string | null} v
   */
  attributeChangedCallback (name, _o, v) {
    if (name === 'tab') this._tab = v === 'mine' ? 'mine' : 'add'
    if (name === 'code' && v) this._code = v
    if (this.isConnected) this._render()
  }

  get _t () { return TEXTS[langOf(this)] }

  _link () {
    const c = this._friends?.code
    if (!c) return ''
    try { return new URL('#add=' + c, this.getAttribute('link-base') || location.href).toString() } catch (_) { return '' }
  }

  _render () {
    const t = this._t
    const tabs = this._peer ? '' : `
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="add" aria-selected="${this._tab === 'add'}">${t.tabAdd}</button>
        <button class="tab" role="tab" data-tab="mine" data-testid="share-my-token-tab" aria-selected="${this._tab === 'mine'}">${t.tabMine}</button>
      </div>`
    let pane
    if (this._peer) {
      const nick = escapeHtml(this._peer.nickname || t.toNoNick)
      pane = `
        <p class="info" data-testid="to-info">${t.toInfo.replace('{nick}', nick)}</p>
        <label><span>${t.fieldAlias}</span><input id="alias" maxlength="40" placeholder="${escapeHtml(t.phAlias)}" value="${escapeHtml(this._alias)}"></label>`
    } else if (this._tab === 'add') {
      pane = `
        <p class="info">${t.info}</p>
        <label><span>${t.fieldCode}</span>
          <div class="row">
            <input id="code" class="code" data-testid="code-input" maxlength="8" autocomplete="off" placeholder="${escapeHtml(t.phCode)}" value="${escapeHtml(this._code)}">
            <button class="btn secondary" id="paste" title="${t.paste}">${t.paste}</button>
          </div>
        </label>
        <button class="btn secondary" id="scan" data-testid="scan-qr">${t.scan}</button>
        <label><span>${t.fieldAlias}</span><input id="alias" maxlength="40" placeholder="${escapeHtml(t.phAlias)}" value="${escapeHtml(this._alias)}"></label>`
    } else {
      pane = `
        <p class="info">${t.mineInfo}</p>
        <div class="mine"><code data-testid="my-pairing-code" id="mycode"></code><button class="btn secondary" id="copy">${t.copy}</button></div>
        <div class="qr" id="qr"></div>`
    }
    const adding = this._peer || this._tab === 'add'
    this._sr.innerHTML = `<style>${STYLE}</style>
      ${tabs}
      <div class="pane">${pane}
        ${this._error && adding ? `<p class="error" role="alert">${escapeHtml(this._error)}</p>` : ''}
        ${adding ? `<p class="hint">${t.hint}</p>` : ''}
      </div>
      <div class="foot">
        <button class="btn secondary" id="cancel">${t.cancel}</button>
        ${adding
          ? `<button class="btn" id="send" data-testid="send-hello" ${this._sending ? 'disabled' : ''}>${this._sending ? t.sending : t.send}</button>`
          : `<button class="btn" id="done">${t.done}</button>`}
      </div>
      <dotrino-qr-scan lang="${langOf(this)}"></dotrino-qr-scan>`
    this._wire()
    this._renderMine()
  }

  /** El código propio y su QR, que cambian solos (se renueva) sin rehacer la pestaña. */
  _renderMine () {
    const box = this._sr.getElementById('mycode')
    if (!box) return
    box.textContent = this._friends?.code || '…'
    // `#copy` y `#qr` van en la misma pestaña que `#mycode`: si está uno, están los tres.
    const copy = /** @type {HTMLButtonElement} */ (this._sr.getElementById('copy'))
    copy.disabled = !this._friends?.code
    const qr = /** @type {HTMLElement} */ (this._sr.getElementById('qr'))
    const link = this._link()
    if (!link) { qr.innerHTML = ''; return }
    /** @type {DotrinoQr | null} */
    let el = qr.querySelector('dotrino-qr')
    if (!el) {
      qr.innerHTML = `<dotrino-qr size="190" data-testid="my-qr"></dotrino-qr><p class="hint">${this._t.qrHint}</p>`
      el = /** @type {DotrinoQr} */ (qr.querySelector('dotrino-qr'))
    }
    el.value = link
  }

  _wire () {
    /** @param {string} id */
    const $ = (id) => this._sr.getElementById(id)
    /** @param {Event} e */
    const valueOf = (e) => /** @type {HTMLInputElement} */ (e.target).value
    this._sr.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
      this._tab = /** @type {'add' | 'mine'} */ (/** @type {HTMLElement} */ (b).dataset.tab); this._error = ''; this._render()
    }))
    $('code')?.addEventListener('input', (e) => { this._code = valueOf(e) })
    $('code')?.addEventListener('keyup', (e) => { if (/** @type {KeyboardEvent} */ (e).key === 'Enter') this._submit() })
    $('alias')?.addEventListener('input', (e) => { this._alias = valueOf(e) })
    $('paste')?.addEventListener('click', async () => {
      try { const v = await navigator.clipboard.readText(); if (v) { this._code = v; this._render() } } catch (_) {}
    })
    $('copy')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(this._friends?.code || '') } catch (_) {}
    })
    // `#cancel` y el escáner van siempre en lo que pinta `_render`.
    const cancel = /** @type {HTMLElement} */ ($('cancel'))
    cancel.addEventListener('click', () => this.dispatchEvent(new CustomEvent('dotrino-friend-cancel', { bubbles: true, composed: true })))
    $('done')?.addEventListener('click', () => this.dispatchEvent(new CustomEvent('dotrino-friend-cancel', { bubbles: true, composed: true })))
    $('send')?.addEventListener('click', () => this._submit())
    const scanner = /** @type {DotrinoQrScan} */ (this._sr.querySelector('dotrino-qr-scan'))
    $('scan')?.addEventListener('click', () => { scanner.open = true })
    scanner.addEventListener('dotrino-qr-cancelled', () => { scanner.open = false })
    scanner.addEventListener('dotrino-qr-scanned', (e) => {
      scanner.open = false
      const c = codeFromText(/** @type {CustomEvent<{ text?: string } | undefined>} */ (e).detail?.text)
      if (!CODE_RE.test(c)) { this._error = this._t.errNoCode; this._render(); return }
      this._code = c
      this._submit()
    })
  }

  async _submit () {
    const f = this._friends
    if (!f || this._sending) return
    const t = this._t
    this._error = ''
    const alias = (this._alias || '').trim()
    if (!this._peer && !CODE_RE.test(normalizeCode(this._code))) { this._error = t.errInvalid; this._render(); return }
    this._sending = true
    this._render()
    let pubkey = null
    try {
      if (this._peer) { pubkey = this._peer.pubkey; await f.request({ pubkey, alias, card: this._peer.card || null }) } else {
        await f.requestByCode(this._code, alias)
      }
      this._sending = false
      this._render()
      this.dispatchEvent(new CustomEvent('dotrino-friend-requested', { bubbles: true, composed: true, detail: { pubkey } }))
    } catch (thrown) {
      const e = /** @type {import('./types.js').Thrown | undefined} */ (thrown)
      console.warn('[dotrino-add-friend] request failed', e?.code || '', e?.message)
      /** @type {Record<string, string>} */
      const byCode = { invalid: t.errInvalid, own: t.errOwn, offline: t.errOffline }
      this._error = byCode[e?.code || ''] || t.errSend
      this._sending = false
      this._render()
    }
  }
}

if (!customElements.get('dotrino-add-friend')) customElements.define('dotrino-add-friend', DotrinoAddFriend)
