/**
 * @dotrino/profile
 *
 * Web Component (custom element) `<dotrino-profile>` reutilizable por
 * CUALQUIER app del ecosistema Dotrino (Vue o vanilla). Muestra la tarjeta
 * de PERFIL + REPUTACIÓN de un peer, unificada para todas las apps:
 *   - Identidad: avatar (iniciales + color determinista por pubkey), nombre,
 *     pubkey corta, "conocido desde".
 *   - Mi calificación (modo edit): confianza + afinidad (estrellas) + notas.
 *   - Web of Trust: endosos firmados de mi red (lista + promedio).
 *   - Reputación de la red: `reputationOf` ponderada por mi web-of-trust
 *     (anti-sybil), con confianza/afinidad en %.
 *
 * Filosofía Dotrino: NO carga JS de terceros ni cookies. 100% autohosteado
 * (Shadow DOM). Los DATOS no se acoplan: la app inyecta un `provider` (adapter)
 * — usa `createVaultProfileProvider({ identity, reputation })` para cablearlo en
 * una línea a los paquetes estándar del ecosistema.
 *
 * TEMA: todo el color sale de CSS custom properties `--ccp-*` seteables en el
 * elemento (o heredadas). Defaults = paleta del messenger. Así cada app cambia
 * SOLO los colores; el layout/comportamiento es idéntico.
 *
 * Uso (Vue):
 *   import '@dotrino/profile'
 *   import { createVaultProfileProvider } from '@dotrino/profile'
 *   <dotrino-profile modal :pubkey="pk" :name="nick"
 *     @cc-profile-rate="onRated" @cc-profile-close="close" />
 *   // en mounted: el.provider = createVaultProfileProvider({ identity, reputation })
 *
 * API:
 *   Atributos:
 *     pubkey    JWK string del sujeto (requerido)
 *     name      nombre/nick a mostrar
 *     since     timestamp ms del primer contacto ("conocido desde")
 *     online    booleano: muestra el punto de en-línea
 *     mode      'edit' (default, calificar a un peer) | 'view' (solo lectura)
 *               | 'self' (TU perfil: nombre editable que se guarda en el vault,
 *                 sin calificación; conserva los paneles de reputación)
 *     modal     booleano: envuelve la tarjeta en backdrop + header/footer
 *     allow-edit booleano: en mode="self", permite EDITAR aunque sea modal (por defecto el
 *               modal self es solo-lectura fuera de profile.dotrino.com). Úsalo p. ej. en el
 *               onboarding "ponte un apodo". La edición plena vive en la página (`manage`).
 *     no-reputation booleano: oculta los dos paneles de reputación (web of trust y red).
 *               Para apps que enseñan el perfil y no califican a nadie —el gestor de
 *               contraseñas, p. ej.—, donde salían vacíos y con un botón que no hace nada.
 *     heading   título del header (override)
 *     lang      'es' | 'en' | 'auto' (default 'auto')
 *   Propiedad JS:
 *     .provider  adapter de datos (ver createVaultProfileProvider)
 *   Métodos:    el.reload()
 *   Eventos (bubbles, composed):
 *     'cc-profile-rate'    detail { pubkey, indicators, notes }  (tras guardar)
 *     'cc-profile-name'    detail { pubkey, name }  (mode="self", tras guardar tu nombre)
 *     'cc-profile-close'
 *     'cc-profile-refresh' detail { pubkey }  (botón ↻ del web-of-trust)
 *     'cc-profile-block'   detail { pubkey, blocked }  (bloquear/desbloquear: privado, ya aplicado)
 */

// Avatar por defecto UNIFICADO del ecosistema: el identicon determinista del
// pubkey (el MISMO que muestra el botón de perfil del topbar). Se importa del
// pilar de identidad para no reimplementarlo y que sea idéntico en navbar, modal
// y página. `@dotrino/identity` es peerDependency: toda app que muestra un perfil
// ya lo tiene instalado (es lo que crea el provider).
import { avatarDataUri } from '@dotrino/identity/capabilities'
// La huella legible de una llave (`AB12-CD34`). Módulo aparte y sin dependencias.
import { keyLabel } from '@dotrino/identity/keyid'
import { langOf, escapeHtml, savePeerNote } from './shared.js'

/**
 * @typedef {import('./types.js').ProfileProvider} ProfileProvider
 * @typedef {import('./types.js').MyProfile} MyProfile
 * @typedef {import('./types.js').ProfileEntry} ProfileEntry
 * @typedef {import('./types.js').Endorsement} Endorsement
 * @typedef {import('./types.js').CloudReputation} CloudReputation
 * @typedef {import('./types.js').StdKey} StdKey
 * @typedef {import('./types.js').VaultIdentityLike} VaultIdentityLike
 * @typedef {import('./types.js').ReputationLike} ReputationLike
 * @typedef {import('./types.js').SignedRatingLike} SignedRatingLike
 * @typedef {{ name: string, scope?: string, value: number | null | undefined, count?: number | null }} Indicator
 */

const I18N = {
  es: {
    headingEdit: 'Calificar contacto',
    headingView: 'Perfil',
    contact: 'Contacto',
    knownSince: 'Conocido desde',
    trust: 'Confianza',
    trustHint: '(¿qué tan confiable/íntegro es?)',
    affinity: 'Afinidad',
    affinityHint: '(me interesa / sigo / conozco)',
    of5: '/ 5',
    remove: 'Quitar',
    notes: 'Notas privadas (solo para ti)',
    notesPh: 'ej. Lo conocí jugando ajedrez. Cumple con su palabra.',
    wot: 'Lo que dice tu red de confianza',
    wotEmpty: 'Sin endosos firmados todavía.',
    endorsements: 'endosos',
    cloud: 'Reputación de la red',
    cloudAsking: 'Consultando…',
    cloudUnavailable: 'Registro no disponible.',
    cloudEmpty: 'Sin reputación en el registro todavía.',
    ofYourNet: 'de tu red',
    withReceipt: 'con recibo',
    weak1: 'reseña(s),',
    weak2: 'ninguna de tu red',
    weak3: '— señal débil.',
    privacy: '⌬ Tu calificación lleva tu firma: la verán tus contactos de confianza y contará en la reputación pública de esta persona.',
    cancel: 'Cancelar',
    save: 'Guardar calificación',
    saving: 'Guardando…',
    close: 'Cerrar',
    saveError: 'Error al guardar',
    headingSelf: 'Mi perfil',
    editName: 'Tu nombre visible',
    nickPh: 'Tu nombre',
    saveName: 'Guardar',
    nameSaved: '✓ Guardado',
    profiles: 'Tus perfiles',
    activeProfile: 'activo',
    useProfile: 'Usar',
    newProfile: '+ Crear perfil',
    adoptProfile: '↧ Adoptar un perfil',
    unnamedProfile: 'Perfil sin nombre',
    switchHint: 'Puedes tener varios perfiles en este dispositivo, cada uno con su propia bóveda. Cambiar recarga la app.',
    delProfile: 'Borrar',
    delAsk: '¿Borrar esta cuenta de este aparato?',
    delWhat: 'Se va con todo lo suyo y no se puede deshacer. Lo que otras personas guardaron o dijeron de ella no se borra: eso vive en sus aparatos.',
    delYes: 'Sí, borrarla',
    delNo: 'Mejor no',
    delAskCurrent: '¿Borrar la cuenta que estás usando?',
    delWhatCurrent: 'Se va con todo lo suyo y no se puede deshacer. La app pasará a otro de tus perfiles.',
    delWhatOnly: 'Es tu única cuenta en este aparato: se va con todo lo suyo, no se puede deshacer y se creará una nueva y vacía.',
    block: 'Bloquear', unblock: 'Desbloquear', blockedBadge: 'Bloqueado',
    blockLabel: 'Bloqueo',
    blockHint: 'No recibirás sus mensajes ni sus solicitudes. No se le avisa y no se publica: es solo tuyo.',
    blockedHint: 'No recibes sus mensajes ni sus solicitudes. Solo tú lo sabes.',
    openMyProfile: 'Abrir mi perfil', viewOnlyHint: 'Para editar tu perfil, ábrelo en tu página.',
    photo: 'Foto', photoHint: '250×250, se recorta al centro', addPhoto: '+ Agregar foto', changePhoto: 'Cambiar foto',
    personal: 'Datos personales', personalHint: 'nombre real y contacto',
    firstName: 'Nombres', firstNamePh: 'Tus nombres',
    lastName: 'Apellidos', lastNamePh: 'Tus apellidos',
    email: 'Correo electrónico', emailPh: 'tucorreo@ejemplo.com',
    phone: 'Teléfono', phonePh: '+593 …',
    address: 'Dirección', addressPh: 'Calle, ciudad, país',
    social: 'Redes sociales', socialHint: 'cada una con mostrar/ocultar',
    otherLinks: 'Otros enlaces', otherLinksHint: 'sitios o enlaces sueltos',
    addLink: '+ Agregar enlace', linkPh: 'usuario o URL',
    links: 'Redes y enlaces', linksHint: 'agrégalos uno a uno; elige el tipo',
    typeOther: 'Otro enlace', addNetwork: '+ Agregar red o enlace',
    fields: 'Datos', fieldsHint: 'lo que quieras mostrar', addField: '+ Agregar dato', fieldLabelPh: 'Etiqueta (p. ej. Ciudad)', fieldValuePh: 'Valor',
    shown: 'Visible — clic para ocultar', hidden: 'Oculto — clic para mostrar',
    labels: ['Sin calificar', 'Sospechoso', 'Dudoso', 'Confiable', 'Muy confiable', 'De total confianza'],
  },
  en: {
    headingEdit: 'Rate contact',
    headingView: 'Profile',
    contact: 'Contact',
    knownSince: 'Known since',
    trust: 'Trust',
    trustHint: '(how trustworthy/honest are they?)',
    affinity: 'Affinity',
    affinityHint: '(I follow / know / care)',
    of5: '/ 5',
    remove: 'Remove',
    notes: 'Private notes (for you only)',
    notesPh: 'e.g. Met them playing chess. Keeps their word.',
    wot: 'What your circle of trust says',
    wotEmpty: 'No signed endorsements yet.',
    endorsements: 'endorsements',
    cloud: 'Network reputation',
    cloudAsking: 'Querying…',
    cloudUnavailable: 'Registry unavailable.',
    cloudEmpty: 'No reputation in the registry yet.',
    ofYourNet: 'from your network',
    withReceipt: 'with receipt',
    weak1: 'review(s),',
    weak2: 'none from your network',
    weak3: '— weak signal.',
    privacy: '⌬ Your rating carries your signature: your trusted contacts will see it, and it will count toward this person\'s public reputation.',
    cancel: 'Cancel',
    save: 'Save rating',
    saving: 'Saving…',
    close: 'Close',
    saveError: 'Save error',
    headingSelf: 'My profile',
    editName: 'Your display name',
    nickPh: 'Your name',
    saveName: 'Save',
    nameSaved: '✓ Saved',
    profiles: 'Your profiles',
    activeProfile: 'active',
    useProfile: 'Use',
    newProfile: '+ Create profile',
    adoptProfile: '↧ Adopt a profile',
    unnamedProfile: 'Unnamed profile',
    switchHint: 'You can have several profiles on this device, each with its own vault. Switching reloads the app.',
    delProfile: 'Delete',
    delAsk: 'Delete this account from this device?',
    delWhat: 'It goes with everything in it and cannot be undone. What other people saved or said about it is not deleted: that lives on their devices.',
    delYes: 'Yes, delete it',
    delNo: 'Never mind',
    delAskCurrent: 'Delete the account you are using?',
    delWhatCurrent: 'It goes with everything in it and cannot be undone. The app will switch to another of your profiles.',
    delWhatOnly: 'It is your only account on this device: it goes with everything in it, cannot be undone, and a new empty one will be created.',
    block: 'Block', unblock: 'Unblock', blockedBadge: 'Blocked',
    blockLabel: 'Block',
    blockHint: 'You will not get their messages or requests. They are not told and it is not published: it is only yours.',
    blockedHint: 'You do not get their messages or requests. Only you know.',
    openMyProfile: 'Open my profile', viewOnlyHint: 'To edit your profile, open your page.',
    photo: 'Photo', photoHint: '250×250, center-cropped', addPhoto: '+ Add photo', changePhoto: 'Change photo',
    personal: 'Personal info', personalHint: 'real name and contact',
    firstName: 'First name', firstNamePh: 'Your first name',
    lastName: 'Last name', lastNamePh: 'Your last name',
    email: 'Email', emailPh: 'you@example.com',
    phone: 'Phone', phonePh: '+1 …',
    address: 'Address', addressPh: 'Street, city, country',
    social: 'Social networks', socialHint: 'each with show/hide',
    otherLinks: 'Other links', otherLinksHint: 'sites or loose links',
    addLink: '+ Add link', linkPh: 'handle or URL',
    links: 'Networks & links', linksHint: 'add them one by one; pick the type',
    typeOther: 'Other link', addNetwork: '+ Add network or link',
    fields: 'Details', fieldsHint: 'anything you want to show', addField: '+ Add detail', fieldLabelPh: 'Label (e.g. City)', fieldValuePh: 'Value',
    shown: 'Shown — click to hide', hidden: 'Hidden — click to show',
    labels: ['Unrated', 'Suspicious', 'Doubtful', 'Trustworthy', 'Very trustworthy', 'Fully trusted'],
  },
}

// Paleta determinista para el avatar (independiente del tema).
/** @typedef {typeof I18N.es} Texts */

/**
 * La clave de visibilidad de un campo fijo: `nombres` → `nombresVisible`.
 * @param {StdKey} k
 * @returns {`${StdKey}Visible`}
 */
const visibleKey = (k) => /** @type {`${StdKey}Visible`} */ (k + 'Visible')

/**
 * Los dos ejes de la calificación, con el nombre que llevan FUERA de aquí: en las atestaciones
 * firmadas de `@dotrino/reputation`, en el provider (`MyRating`) y en el detalle de
 * `cc-profile-rate`. Es contrato publicado y por eso sigue en español; dentro son `trust` y
 * `affinity`.
 * @type {{ trust: 'confianza', affinity: 'afinidad' }}
 */
const AXIS = { trust: 'confianza', affinity: 'afinidad' }

/**
 * El `?return=` de los enlaces a páginas del ecosistema: a qué página volver. Solo origen y ruta:
 * el #fragment y la query pueden llevar la sala o la invitación abierta, y esto llega al servidor.
 */
const returnQuery = () => typeof location === 'undefined' ? '' : '?return=' + encodeURIComponent(location.origin + location.pathname)

const AVATAR_PALETTE = [
  '#9c7a8c', '#c89738', '#5a8a3a', '#a37a45',
  '#6b8a9c', '#c0392b', '#7a6b5d', '#b8773d',
]

const STYLE = `
  :host {
    /* ----- Tema -----
     * API pública = --ccp-* (la app las setea por :root, selector o inline).
     * Tokens internos = --_* (los usa el componente). Cada uno resuelve:
     *   override --ccp-*  →  var de tema del messenger  →  literal.
     * NO declaramos --ccp-* acá (eso ganaría por especificidad al override de la
     * app); así un simple selector de la app (o en :root) funciona. */
    --_bg:        var(--ccp-bg, var(--bg-1, #faf3e7));
    --_bg-2:      var(--ccp-bg-2, var(--bg-2, #f5ede0));
    --_bg-3:      var(--ccp-bg-3, var(--bg-3, #ede2cf));
    --_bg-4:      var(--ccp-bg-4, var(--bg-4, #e0d3ba));
    --_border:    var(--ccp-border, var(--border, #d4c4a8));
    --_text:      var(--ccp-text, var(--text, #2b211a));
    --_muted:     var(--ccp-muted, var(--muted, #8a7a66));
    --_accent:    var(--ccp-accent, var(--accent, #c0392b));
    --_accent-2:  var(--ccp-accent-2, var(--accent-2, #a93226));
    /* Texto sobre el acento (botón primario). Default blanco; las apps con un
       acento claro (p. ej. lima) lo ponen oscuro vía --ccp-accent-text. */
    --_accent-text: var(--ccp-accent-text, #fff);
    --_gold:      var(--ccp-gold, var(--gold, #d4a72c));
    --_derived:   var(--ccp-derived, var(--derived, #a37a45));
    --_online:    var(--ccp-online, var(--online, #5a8a3a));
    --_affinity:  var(--ccp-affinity, var(--affinity, #2dd4bf));
    --_input-bg:  var(--ccp-input-bg, var(--input-bg, #fff));
    --_radius:    var(--ccp-radius, 16px);
    --_font:      var(--ccp-font, var(--font-body, 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif));
    --_font-headline: var(--ccp-font-headline, var(--font-headline, var(--_font)));
    --_font-mono: var(--ccp-font-mono, var(--font-mono, ui-monospace, Menlo, Consolas, monospace));

    font-family: var(--_font);
    color: var(--_text);
  }
  * { box-sizing: border-box; }

  /* ----- Modal chrome (atributo "modal") ----- */
  .backdrop {
    position: fixed; inset: 0;
    background: rgba(0, 0, 0, 0.45);
    display: flex; align-items: center; justify-content: center;
    padding: 16px;
    z-index: 2147483000;
  }
  .modal {
    background: var(--_bg);
    border: 1px solid var(--_border);
    border-radius: var(--_radius);
    width: 100%; max-width: 460px;
    max-height: 92vh;
    display: flex; flex-direction: column;
    overflow: hidden;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
  }
  .head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 18px 24px;
    border-bottom: 1px solid var(--_border);
  }
  .head h2 {
    margin: 0; font-family: var(--_font-headline);
    font-size: 18px; font-weight: 600; color: var(--_text);
  }
  .x {
    background: transparent; border: 0;
    font-size: 24px; cursor: pointer; color: var(--_muted);
    width: 32px; height: 32px; border-radius: 8px; line-height: 1;
  }
  .x:hover { background: var(--_bg-3); color: var(--_text); }

  .body { padding: 20px 24px; display: flex; flex-direction: column; gap: 20px; overflow-y: auto; }
  :host([modal]) .body { max-height: 70vh; }

  /* ----- Identity ----- */
  .identity {
    display: flex; gap: 14px; align-items: center;
    background: var(--_bg-2);
    border: 1px solid var(--_border);
    border-radius: 12px; padding: 14px;
  }
  .avatar-wrap { position: relative; flex-shrink: 0; }
  .avatar {
    width: 56px; height: 56px; border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    color: #fff; font-family: var(--_font-headline);
    font-weight: 600; font-size: 18px;
  }
  .online-dot {
    position: absolute; right: 0; bottom: 0;
    width: 14px; height: 14px; border-radius: 50%;
    background: var(--_online); border: 2px solid var(--_bg-2);
  }
  .identity-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .name { font-family: var(--_font-headline); font-weight: 600; font-size: 17px; color: var(--_text); }
  /* ----- Editor de tu propio nombre (mode="self") ----- */
  .nick-edit { display: flex; flex-direction: column; gap: 6px; }
  .nick-label { font-size: 12px; color: var(--_muted); }
  .nick-row { display: flex; gap: 8px; align-items: center; }
  .nick-input {
    flex: 1; min-width: 0; font: inherit; font-size: 15px; color: var(--_text);
    background: var(--ccp-input-bg, #fff); border: 1px solid var(--_border); border-radius: 8px;
    padding: 8px 10px;
  }
  .nick-input:focus { outline: none; border-color: var(--_accent); }
  .nick-save { white-space: nowrap; }
  .nick-saved { font-size: 12px; color: var(--_online); }
  .pubkey {
    background: var(--_bg-3); padding: 2px 8px; border-radius: 6px;
    font-family: var(--_font-mono); font-size: 11.5px; color: var(--_muted);
    width: fit-content;
  }
  .since { font-size: 12px; color: var(--_muted); }
  .ind-badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .ind-badge { font-size: 12px; font-weight: 700; color: var(--_accent); border: 1px solid var(--_accent); border-radius: 8px; padding: 2px 8px; white-space: nowrap; }

  /* ----- Sections ----- */
  .section { display: flex; flex-direction: column; gap: 6px; position: relative; }
  .section-label { font-size: 13px; font-weight: 500; color: var(--_muted); }
  .section-label small { font-weight: 400; }
  /* Switcher de perfiles (mode="self") */
  .section.profiles { gap: 8px; }
  .prof-list { display: flex; flex-direction: column; gap: 6px; }
  .prof-row { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border: 1px solid var(--_border); border-radius: 10px; }
  .prof-row.current { border-color: var(--_accent); background: var(--_bg-3); }
  .prof-av { width: 32px; height: 32px; border-radius: 8px; flex: 0 0 auto; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 13px; }
  .prof-av img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .prof-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .prof-badge { flex: 0 0 auto; font-size: 11px; font-weight: 700; color: var(--_accent); border: 1px solid var(--_accent); border-radius: 999px; padding: 2px 8px; }
  .prof-switch { flex: 0 0 auto; padding: 5px 12px; font-size: 13px; }
  .prof-del { flex: 0 0 auto; padding: 5px 10px; font-size: 13px; opacity: .75; }
  .section.block .block-hint { display: block; color: var(--_muted, #8a8a8a); margin: 4px 0 8px; line-height: 1.35; }
  .section.block .block-btn { align-self: flex-start; }
  .btn.danger { background: var(--_danger, #e5484d); border-color: var(--_danger, #e5484d); color: #fff; }
  .prof-badge.blocked { margin-left: 6px; color: var(--_danger, #e5484d); border-color: var(--_danger, #e5484d); }
  .prof-del:hover { opacity: 1; color: var(--_danger, #e5484d); border-color: var(--_danger, #e5484d); }
  .prof-hint { font-size: 12px; color: var(--_muted); margin: 0; }
  /* Confirmar borrado: ocupa la fila entera, para que decir «sí» sea un acto aparte y
     no un clic al lado del de cambiar de cuenta. */
  .prof-row.asking { border-color: var(--_danger, #e5484d); }
  .prof-del-ask { display: flex; flex-direction: column; gap: 6px; width: 100%; }
  .prof-del-ask span { font-size: 12px; color: var(--_muted); }
  .prof-del-btns { display: flex; gap: 8px; flex-wrap: wrap; }
  .prof-del-btns .btn { padding: 5px 12px; font-size: 13px; }
  .prof-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .prof-new, .prof-adopt { padding: 7px 14px; font-size: 13px; }
  /* Editor de perfil (mode="self"): foto / redes / datos */
  .avatar-wrap[data-photo] { cursor: pointer; }
  .avatar-img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
  .avatar-edit { position: absolute; right: -2px; bottom: -2px; width: 22px; height: 22px; border-radius: 50%; background: var(--_accent); color: var(--_accent-text); font-size: 11px; display: flex; align-items: center; justify-content: center; border: 2px solid var(--_bg); }
  .pe-list { display: flex; flex-direction: column; gap: 8px; }
  .pe-row { display: flex; align-items: center; gap: 6px; }
  .pe-row .pe-type { flex: 0 0 auto; max-width: 38%; }
  .pe-row .pe-val, .pe-row .pe-label { flex: 1 1 auto; min-width: 0; }
  .pe-row select, .pe-row input { font: inherit; padding: 7px 9px; border: 1px solid var(--_border); border-radius: 8px; background: var(--_input-bg); color: var(--_text); }
  /* Fila de enlace/red en móvil: el selector de tipo (con ícono, ojo y borrar) arriba, el valor
     a lo ancho debajo — así no se aprieta el input en pantallas angostas. */
  @media (max-width: 460px) {
    .pe-row.link-row { flex-wrap: wrap; }
    .pe-row.link-row .social-ico { order: 1; }
    .pe-row.link-row .pe-type { order: 2; flex: 1 1 auto; max-width: none; }
    .pe-row.link-row .eye { order: 3; }
    .pe-row.link-row .pe-del { order: 4; }
    .pe-row.link-row .pe-val { order: 5; flex: 1 1 100%; }
  }
  .pe-photo { display: flex; align-items: center; gap: 8px; }
  .eye { background: transparent; border: 1px solid var(--_border); border-radius: 8px; width: 34px; height: 34px; flex: 0 0 auto; cursor: pointer; font-size: 14px; line-height: 1; }
  .eye.off { opacity: .5; }
  .pe-del { background: transparent; border: none; color: var(--_muted); cursor: pointer; font-size: 15px; flex: 0 0 auto; width: 26px; }
  .pe-del:hover { color: var(--_accent); }
  .std-field { display: flex; flex-direction: column; gap: 4px; }
  .std-field > label { font-size: 12px; color: var(--_muted); }
  .std-input-row { display: flex; align-items: center; gap: 6px; }
  .std-input-row input { flex: 1 1 auto; min-width: 0; font: inherit; padding: 7px 9px; border: 1px solid var(--_border); border-radius: 8px; background: var(--_input-bg); color: var(--_text); }
  .social-ico { flex: 0 0 auto; width: 26px; height: 26px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; color: #fff; font-size: 12px; font-weight: 700; line-height: 1; }
  /* Perfil propio en SOLO LECTURA (modal en otras apps): filas etiqueta/valor sin inputs. */
  .ro-list { display: flex; flex-direction: column; gap: 2px; }
  .ro-row { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--_border); font-size: 14px; }
  .ro-row:last-child { border-bottom: 0; }
  .ro-label { flex: 0 0 auto; min-width: 88px; color: var(--_muted); }
  .ro-val { flex: 1 1 auto; min-width: 0; color: var(--_text); word-break: break-word; overflow-wrap: anywhere; }
  .ro-hint { margin: 4px 0 0; font-size: 12px; color: var(--_muted); text-align: center; }
  .stars-row { display: flex; gap: 6px; align-items: center; }
  .star-btn {
    background: transparent; border: 0; font-size: 36px;
    color: var(--_bg-4); cursor: pointer; padding: 0; line-height: 1;
    transition: color 100ms ease-out, transform 100ms ease-out;
  }
  .star-btn[disabled] { cursor: default; }
  .star-btn:not([disabled]):hover { transform: scale(1.1); }
  .star-btn.filled { color: var(--_gold); text-shadow: 0 1px 2px rgba(212, 167, 44, 0.35); }
  .star-btn.affinity.filled { color: var(--_affinity); text-shadow: none; }

  .rating-meta { display: flex; gap: 8px; align-items: center; font-size: 14px; color: var(--_text); margin-top: 4px; }
  .rating-num { font-weight: 600; }
  .rating-label { color: var(--_muted); }
  .clear {
    background: transparent; border: 0; color: var(--_muted); cursor: pointer;
    font-size: 12px; margin-left: auto; text-decoration: underline;
  }
  .clear:hover { color: var(--_accent); }

  textarea {
    width: 100%; resize: vertical; font: inherit; color: var(--_text);
    background: var(--ccp-input-bg, #fff); border: 1px solid var(--_border); border-radius: 8px;
    padding: 8px 10px;
  }
  textarea:focus { outline: none; border-color: var(--_accent); }
  .counter { position: absolute; right: 8px; bottom: 8px; font-size: 11px; color: var(--_muted); background: var(--ccp-input-bg, #fff); padding: 0 4px; }

  /* ----- Web of Trust + Cloud ----- */
  .panel { background: var(--_bg-3); border-radius: 12px; padding: 14px; }
  .panel + .panel { margin-top: 12px; }
  .panel-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .panel-title { font-size: 12px; font-weight: 600; color: var(--_text); text-transform: uppercase; letter-spacing: 0.05em; }
  .refresh { background: transparent; border: 0; color: var(--_muted); cursor: pointer; font-size: 16px; width: 24px; height: 24px; border-radius: 6px; }
  .refresh:hover { background: var(--_bg-4); color: var(--_text); }
  .empty { font-size: 13px; color: var(--_muted); font-style: italic; }
  .weak { font-size: 13px; color: var(--_muted); }
  .summary { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .summary:last-child { margin-bottom: 0; }
  .stars { font-size: 16px; letter-spacing: 1px; }
  .stars.derived { color: var(--_derived); }
  .stars.affinity { color: var(--_affinity); }
  .num { font-family: var(--_font-headline); font-weight: 600; font-size: 14px; color: var(--_text); }
  .count { font-size: 12px; color: var(--_muted); }
  .ind { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--_muted); min-width: 64px; }

  .endorsements { list-style: none; padding: 0; margin: 0; max-height: 130px; overflow-y: auto; }
  .endorsements li {
    display: flex; gap: 8px; align-items: center; font-size: 12.5px;
    padding: 6px 0; border-bottom: 1px solid var(--_border);
  }
  .endorsements li:last-child { border-bottom: 0; }
  .endorsements .key { background: var(--_bg-2); padding: 1px 6px; border-radius: 4px; font-family: var(--_font-mono); font-size: 11px; color: var(--_muted); }
  .endorsements .r { color: var(--_derived); }
  .endorsements .when { color: var(--_muted); margin-left: auto; font-size: 11px; }

  .privacy { margin: 0; font-size: 12px; color: var(--_muted); text-align: center; line-height: 1.5; }
  .error { margin: 0; font-size: 13px; color: var(--_accent); font-weight: 500; }

  /* ----- Footer ----- */
  .foot { display: flex; gap: 10px; justify-content: flex-end; padding: 14px 24px; background: var(--_bg-2); border-top: 1px solid var(--_border); }
  .btn { font: inherit; font-weight: 600; padding: 9px 16px; border-radius: 10px; border: 1px solid transparent; cursor: pointer; }
  .btn.primary { background: var(--_accent); color: var(--_accent-text); }
  .btn.primary:hover:not(:disabled) { background: var(--_accent-2); }
  .btn.primary:disabled { opacity: 0.6; cursor: default; }
  .btn.secondary { background: transparent; color: var(--_text); border-color: var(--_border); }
  .btn.secondary:hover { background: var(--_bg-3); }
`

// Redes sociales con FILA FIJA en el editor (mode="self"). Se respaldan en `me.links` por
// `type` (reusa el modelo tipado del vault). `c` = color de marca, `g` = glifo del ícono.
// Los enlaces sin tipo de red conocido caen en "Otros enlaces" (type 'other'/'web' libre).
/** @typedef {{ id: string, label: string, c: string, g: string, ph?: string }} LinkType */
/** @type {LinkType[]} */
const SOCIAL_NETWORKS = [
  { id: 'x', label: 'X', c: '#000000', g: 'X', ph: '@usuario o URL' },
  { id: 'instagram', label: 'Instagram', c: '#e1306c', g: 'Ig', ph: '@usuario o URL' },
  { id: 'facebook', label: 'Facebook', c: '#1877f2', g: 'f', ph: 'usuario o URL' },
  { id: 'tiktok', label: 'TikTok', c: '#111111', g: '♪', ph: '@usuario o URL' },
  { id: 'linkedin', label: 'LinkedIn', c: '#0a66c2', g: 'in', ph: 'usuario o URL' },
  { id: 'github', label: 'GitHub', c: '#24292f', g: 'gh', ph: 'usuario o URL' },
  { id: 'youtube', label: 'YouTube', c: '#ff0000', g: '▶', ph: 'canal o URL' },
  { id: 'telegram', label: 'Telegram', c: '#229ed9', g: '✈', ph: '@usuario o URL' },
  { id: 'whatsapp', label: 'WhatsApp', c: '#25d366', g: '✆', ph: 'número o enlace' },
  { id: 'mastodon', label: 'Mastodon', c: '#6364ff', g: 'm', ph: '@usuario@instancia' },
  { id: 'web', label: 'Sitio web', c: '#6b7280', g: '🌐', ph: 'https://…' }
]
/**
 * El tipo de un enlace; uno sin tipo o con uno que no está en la lista es el último, «Otro enlace».
 * @param {LinkType[]} types  los de `_linkTypes()`
 * @param {string | undefined} id
 */
const linkTypeOf = (types, id) => types.find((x) => x.id === id) || types[types.length - 1]

// Campos personales estándar (fijos). `sens` = sensible (oculto por defecto al compartir).
//
// `ac` es el token de `autocomplete` del estándar HTML, y no es decoración: sin él lo
// único que identifica a un campo es su **placeholder, que está traducido**, así que el
// mismo campo cambiaba de identidad al cambiar de idioma. Peor: dos campos podían acabar
// reclamando la misma clase — en español la etiqueta del nombre visible contiene la
// palabra «nombre», chocaba con «Nombres» y el gestor de contraseñas dejaba a Nombres sin
// marcador (dueño, 2026-09-11: «ya asoma en Nombres pero no en Dirección»). El token va en
// inglés y no depende del idioma, que es justo lo que hace falta para emparejar.
//
// `k` es el nombre con el que el dato está GUARDADO en `@dotrino/identity` (contrato, por eso
// sigue en español); `text` es la clave de su etiqueta en `I18N` (`…Ph`, su ejemplo).
/** @type {Array<{ k: StdKey, text: 'firstName' | 'lastName' | 'email' | 'phone' | 'address', max: number, ac: string, type?: string, sens?: boolean }>} */
const STD_FIELDS = [
  { k: 'nombres', text: 'firstName', max: 60, ac: 'given-name' }, { k: 'apellidos', text: 'lastName', max: 60, ac: 'family-name' },
  { k: 'email', text: 'email', max: 120, type: 'email', ac: 'email' },
  { k: 'telefono', text: 'phone', max: 40, type: 'tel', sens: true, ac: 'tel' },
  { k: 'direccion', text: 'address', max: 200, sens: true, ac: 'street-address' }
]

class DotrinoProfile extends HTMLElement {
  static get observedAttributes() {
    return ['pubkey', 'name', 'since', 'online', 'mode', 'modal', 'heading', 'lang', 'indicators', 'manage', 'allow-edit', 'no-reputation']
  }

  constructor() {
    super()
    /** El mismo que `this.shadowRoot`, que el tipo da por posiblemente nulo. */
    this._sr = this.attachShadow({ mode: 'open' })
    /** @type {ProfileProvider | null} */
    this._provider = null
    /** @type {ProfileEntry[]} */
    this._profiles = [] // multi-perfil: lista para el switcher (mode="self")
    /** @type {MyProfile | null} */
    this._profile = null // mi perfil completo (avatar/links/fields) para el editor (mode="self")
    /**
     * Mi calificación. `null` en un eje = no se sabe que yo lo haya puesto (se pinta como 0).
     * @type {{ trust: number | null, affinity: number | null, notes: string }}
     */
    this._my = { trust: null, affinity: null, notes: '' }
    /**
     * Lo que la persona tocó desde la última vez que se guardó: es lo único que se publica.
     * @type {Set<"confianza" | "afinidad" | "notes">}
     */
    this._changed = new Set()
    /** @type {Endorsement[]} */
    this._endorsements = []
    this._keyLabel = ''      // huella legible de la llave mostrada (AB12-CD34)
    /** @type {string | null} */
    this._keyLabelFor = null
    /** @type {Record<string, string>} */
    this._keyLabels = {}     // pubkey → huella legible, para las listas (quién te calificó)
    /** @type {number | null} */
    this._derived = null
    /** @type {Indicator[]} */
    this._indicators = [] // indicadores derivados a mostrar (p. ej. ELO por juego)
    /** @type {CloudReputation | null} */
    this._cloud = null
    this._cloudLoading = true
    this._hover = 0
    this._hoverAffinity = 0
    this._saving = false
    this._error = ''
    this._savingName = false
    this._nameSaved = false
    this._nameErr = ''
    this._loadToken = 0
    this._onKeydown = this._onKeydown.bind(this)
  }

  /** @param {ProfileProvider | null} p */
  set provider(p) { this._provider = p; if (this.isConnected) this.reload() }
  get provider() { return this._provider }

  connectedCallback() {
    document.addEventListener('keydown', this._onKeydown)
    this._render()
    this.reload()
  }

  disconnectedCallback() {
    document.removeEventListener('keydown', this._onKeydown)
  }

  /**
   * @param {string} name
   * @param {string | null} oldV
   * @param {string | null} newV
   */
  attributeChangedCallback(name, oldV, newV) {
    if (oldV === newV) return
    if (name === 'pubkey') { this._resetState(); this.reload(); return }
    if (name === 'indicators') { this._indicators = []; this.reload(); return }
    if (this._sr.childElementCount) this._render()
  }

  // Indicadores derivados a mostrar (atributo `indicators`), p. ej.
  // "elo:cuarenta" o "elo:chess,elo:cuarenta". Formato: nombre[:scope], coma.
  get _indicatorSpecs() {
    return (this.getAttribute('indicators') || '').split(',').map(s => s.trim()).filter(Boolean)
      .map(s => { const [iName, scope] = s.split(':'); return { name: iName, scope: scope || undefined } })
  }

  /** @param {KeyboardEvent} e */
  _onKeydown(e) {
    // `keyCode` 229: Safari manda así el Escape que cancela la composición, ya sin isComposing.
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229 || !this.hasAttribute('modal')) return
    e.preventDefault() // la tecla ya se usó: @dotrino/nav no cierra además la capa de abajo
    this._close()
  }

  /* ---- idioma ---- */
  get _lang() { return langOf(this) }
  /** @returns {Texts} */
  get _t() { return I18N[this._lang] }
  get _pubkey() { return this.getAttribute('pubkey') || '' }
  get _mode() { return (this.getAttribute('mode') || 'edit').toLowerCase() }
  // Editor de calificación (confianza/afinidad/notas): solo en 'edit'.
  get _editable() { return this._mode === 'edit' }
  // 'self' = tu propio perfil: nombre editable (se escribe al vault), sin
  // calificación (no te calificas a ti mismo).
  get _self() { return this._mode === 'self' }
  get _manage() { return this.hasAttribute('manage') }
  // Editar el perfil propio (nombre/foto/redes/datos) vive SOLO en la página profile.dotrino.com
  // (atributo `manage`) o cuando un app lo pide explícitamente con el flag `allow-edit` (p. ej. el
  // onboarding "ponte un apodo": abre el modal editable). El modal `mode="self"` SIN esos flags es
  // SOLO LECTURA: ver info, cambiar de perfil y abrir la página. `_editSelf` = perfil propio editable.
  get _editSelf() { return this._self && (this._manage || this.hasAttribute('allow-edit')) }
  /**
   * SIN REPUTACIÓN: la tarjeta es solo el perfil.
   *
   * Hay apps que enseñan tu perfil y no tienen nada que ver con la reputación — el gestor
   * de contraseñas, por ejemplo, donde no hay a quién calificar. Ahí los paneles de
   * «lo que dicen otros» y «reputación de la red» salían vacíos y con un botón de recargar
   * que no recarga nada: ruido que además promete algo que esa app no hace.
   */
  get _noRep() { return this.hasAttribute('no-reputation') }

  _resetState() {
    this._my = { trust: null, affinity: null, notes: '' }
    this._changed.clear()
    this._endorsements = []
    this._keyLabel = ''      // huella legible de la llave mostrada (AB12-CD34)
    this._keyLabelFor = null
    this._keyLabels = {}     // pubkey → huella legible, para las listas (quién te calificó)
    this._derived = null
    this._indicators = []
    this._cloud = null
    this._cloudLoading = true
    this._hover = 0
    this._hoverAffinity = 0
    this._error = ''
    this._nameSaved = false
    this._nameErr = ''
  }

  /* ---- carga de datos vía provider ---- */
  async reload() {
    const pk = this._pubkey
    this._refreshKeyLabel(pk)
    const p = this._provider
    if (!pk || !p) { this._render(); return }
    const token = ++this._loadToken
    this._cloudLoading = true
    this._render()

    // Multi-perfil (mode="self"): lista de perfiles para el switcher GLOBAL (acción disponible
    // en CUALQUIER app que muestre <dotrino-profile mode="self">, no solo en profile.dotrino.com).
    if (this._self && typeof p.listProfiles === 'function') {
      Promise.resolve(p.listProfiles()).then(list => { this._profiles = Array.isArray(list) ? list : []; this._render() }).catch(() => {})
    }
    if (this._self && typeof p.getMyProfile === 'function') {
      Promise.resolve(p.getMyProfile()).then(m => { this._profile = m || {}; this._render() }).catch(() => {})
    }

    // ¿Lo tengo bloqueado? (privado, de mi libro de contactos)
    this._blockable = !this._self && typeof p.getBlocked === 'function' && typeof p.setBlocked === 'function'
    if (this._blockable) {
      try {
        // `_blockable` ya comprobó que el provider tiene `getBlocked`.
        const b = await /** @type {Required<ProfileProvider>} */ (p).getBlocked(pk)
        if (token !== this._loadToken) return
        this._blocked = b === true
      } catch (_) { this._blockable = false }
    }
    // Mi calificación + endosos locales (rápido) en paralelo con la nube (lento).
    try {
      if (typeof p.getMyRating === 'function') {
        const my = await p.getMyRating(pk)
        if (token !== this._loadToken) return
        // Lo que ya se tocó mientras cargaba se queda como está.
        if (my) {
          if (!this._changed.has(AXIS.trust)) this._my.trust = my[AXIS.trust] ?? null
          if (!this._changed.has(AXIS.affinity)) this._my.affinity = my[AXIS.affinity] ?? null
          if (!this._changed.has('notes')) this._my.notes = my.notes || ''
        }
      }
    } catch (_) { /* best-effort */ }
    try {
      if (typeof p.getEndorsements === 'function') {
        const e = await p.getEndorsements(pk)
        if (token !== this._loadToken) return
        this._endorsements = (e && e.endorsements) || []
        this._derived = e ? e.derived : null
      }
    } catch (_) { /* best-effort */ }
    // Indicadores derivados (p. ej. ELO por juego), vía provider.getDerived.
    try {
      const specs = this._indicatorSpecs
      if (specs.length && typeof p.getDerived === 'function') {
        const vals = await Promise.all(specs.map(async s => {
          try { const d = await /** @type {Required<ProfileProvider>} */ (p).getDerived(pk, s.name, s.scope); return d ? { ...s, value: (d.value != null ? d.value : d.elo), count: (d.count != null ? d.count : d.games) } : null } catch (_) { return null }
        }))
        if (token !== this._loadToken) return
        this._indicators = /** @type {Indicator[]} */ (vals.filter(v => v && v.value != null))
      }
    } catch (_) { /* best-effort */ }
    if (token === this._loadToken) this._render()

    try {
      const cloud = typeof p.getCloudReputation === 'function' ? await p.getCloudReputation(pk) : null
      if (token !== this._loadToken) return
      this._cloud = cloud
    } catch (_) { this._cloud = null } finally {
      if (token === this._loadToken) { this._cloudLoading = false; this._render() }
    }
  }

  /**
   * Bloquear o desbloquear: se aplica ya y avisa con `cc-profile-block` { pubkey, blocked }.
   * Solo se pinta el botón con `_blockable`, que comprobó `setBlocked`.
   * @param {boolean} blocked
   */
  async _setBlocked(blocked) {
    const p = this._provider
    const pk = this._pubkey
    if (!p || !pk || this._blocking) return
    this._blocking = true; this._error = ''; this._render()
    try {
      await /** @type {Required<ProfileProvider>} */ (p).setBlocked(pk, blocked)
      this._blocked = blocked
      this._emit('cc-profile-block', { pubkey: pk, blocked })
    } catch (e) {
      console.error('[dotrino-profile] save failed:', e); this._error = this._t.saveError
    } finally { this._blocking = false; this._render() }
  }

  /**
   * La persona pone un eje (estrella o «Quitar»).
   * @param {'trust' | 'affinity'} kind
   * @param {number} n
   */
  _setAxis(kind, n) {
    this._my[kind] = n
    this._changed.add(AXIS[kind])
    this._render()
  }

  /**
   * El ratón entra en una estrella (`n`) o sale de la fila (0). Solo repinta si cambia: repintar
   * pone una estrella nueva bajo el ratón, que vuelve a avisar, y en ese bucle el botón cambiaba
   * entre pulsar y soltar y el clic se perdía.
   * @param {string | null} kind
   * @param {number} n
   */
  _setHover(kind, n) {
    const key = kind === 'trust' ? '_hover' : '_hoverAffinity'
    if (this[key] === n) return
    this[key] = n
    this._render()
  }

  async _save() {
    if (!this._editable || this._saving) return
    const p = this._provider
    const pk = this._pubkey
    if (!p || typeof p.rate !== 'function' || !pk) return
    this._error = ''
    this._saving = true
    this._render()
    // CERO ES CERO: no existe "sin calificar". Un 0 es una calificación como
    // cualquier otra y se manda igual. Antes la afinidad solo se enviaba si era
    // > 0, así que bajarla a 0 NO la borraba: la atestación vieja sobrevivía en
    // el registro, la tarjeta la volvía a leer y el usuario no tenía forma de
    // quitar una afinidad que ya no opinaba. (Para retirar el eje entero, y no
    // calificarlo con 0, está `removeChannel`.)
    // Pero un eje que NO se sabe (nadie lo puso, o el registro no contestó) no va: mandarlo como
    // 0 borraba la confianza ya publicada desde otro aparato.
    /** @type {Record<string, number>} */
    const indicators = {}
    const { trust, affinity, notes } = this._my
    if (trust !== null) indicators[AXIS.trust] = trust
    if (affinity !== null) indicators[AXIS.affinity] = affinity
    const changed = [...this._changed]
    this._changed.clear()
    try {
      await p.rate(pk, indicators, notes, { changed })
      this._saving = false
      this._emit('cc-profile-rate', { pubkey: pk, indicators, notes })
      if (this.hasAttribute('modal')) this._close()
      else this._render()
    } catch (e) {
      this._saving = false
      if (pk === this._pubkey) for (const c of changed) this._changed.add(c) // sigue pendiente de guardar
      console.error('[dotrino-profile] save failed:', e); this._error = this._t.saveError
      this._render()
    }
  }

  // Guarda tu nombre visible (mode="self") en el vault vía provider.setMyName.
  async _saveName() {
    if (this._savingName) return
    const p = this._provider
    const input = /** @type {HTMLInputElement | null} */ (this._sr.querySelector('.nick-input'))
    if (!input || !p || typeof p.setMyName !== 'function') return
    const name = (input.value || '').trim()
    if (!name) return
    if (name === (this.getAttribute('name') || '')) { this._nameSaved = true; this._render(); return }
    this._savingName = true
    this._nameErr = ''
    this._render()
    try {
      await p.setMyName(name)
      this._savingName = false
      this._nameSaved = true
      this._emit('cc-profile-name', { pubkey: this._pubkey, name })
      this.setAttribute('name', name) // refleja el nombre nuevo (re-render por attributeChangedCallback)
      // El switcher de perfiles de abajo muestra el nombre del perfil ACTIVO: hay
      // que actualizarlo también, no solo el nombre de arriba. Parche inmediato en
      // la lista ya cargada (feedback instantáneo) + refresco desde el vault (que
      // ya persistió el nick antes de resolver setMyName → listProfiles lo trae).
      if (Array.isArray(this._profiles)) {
        const cur = this._profiles.find((pr) => pr && pr.current)
        if (cur) cur.name = name
      }
      this._render()
      if (typeof p.listProfiles === 'function') {
        Promise.resolve(p.listProfiles())
          .then((list) => { this._profiles = Array.isArray(list) ? list : this._profiles; this._render() })
          .catch(() => {})
      }
    } catch (e) {
      this._savingName = false
      console.error('[dotrino-profile] name save failed:', e); this._nameErr = this._t.saveError
      this._render()
    }
  }

  _close() { this._emit('cc-profile-close', { pubkey: this._pubkey }) }
  _refresh() { this._emit('cc-profile-refresh', { pubkey: this._pubkey }); this.reload() }
  /**
   * @param {string} type
   * @param {unknown} detail
   */
  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })) }

  /* ---- helpers de presentación ---- */
  /**
   * Los tipos de enlace: las redes conocidas y, al final, «Otro enlace».
   * @returns {LinkType[]}
   */
  _linkTypes() { return [...SOCIAL_NETWORKS, { id: 'other', label: this._t.typeOther, c: '#6b7280', g: '🔗', ph: this._t.linkPh }] }
  /** @param {string | null | undefined} s */
  _initials(s) {
    return (s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?'
  }
  /** @param {string | null | undefined} key */
  _avatarBg(key) {
    const s = key || ''
    let h = 0
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
    return AVATAR_PALETTE[h % AVATAR_PALETTE.length]
  }
  /** @param {number | null | undefined} n */
  _stars(n) {
    const v = Math.max(0, Math.min(5, Math.round(n || 0)))
    return '★'.repeat(v) + '☆'.repeat(5 - v)
  }
  /** @param {string | number | null | undefined} ts */
  _fmtDate(ts) {
    if (!ts) return ''
    try { return new Date(Number(ts)).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) }
    catch { return '' }
  }
  /**
   * Lo que se muestra de una llave. NUNCA el JWK: recortarlo (`{"crv":"P-25…`) no es un
   * identificador, es un error de programa a la vista del usuario. Se enseña su huella
   * `AB12-CD34`, la misma que ya se usa al emparejar y en el acta del perfil.
   * Se calcula aparte (es asíncrona) y se guarda en `_keyLabel`; mientras llega, nada.
   */
  /** @param {string} k  la llave (no se usa: la huella ya está en `_keyLabel`) */
  _shortKey(k) {
    return this._keyLabel || ''
  }

  /**
   * Huellas legibles de una lista de llaves (quién te ha calificado). Sin esto, la lista
   * mostraría trozos de JWK, que no le dicen nada a nadie.
   */
  /** @param {Array<string | null | undefined>} pubs */
  _refreshLabels(pubs) {
    const missing = /** @type {string[]} */ ([...new Set(pubs.filter((k) => k && !this._keyLabels[k]))])
    if (!missing.length) return
    Promise.all(missing.map(async (k) => [k, await keyLabel(k)]))
      .then((pairs) => {
        for (const [k, l] of pairs) this._keyLabels[k] = l
        this._render()
      }).catch(() => {})
  }

  /**
   * Dónde se crea un perfil: una PÁGINA propia, común a todo el ecosistema. Antes este
   * botón creaba un perfil vacío al vuelo desde cualquier app —un «Perfil sin nombre»
   * aparecido de la nada—; ahora lleva a `profile.dotrino.com/create`, donde le pones
   * nombre y solo existe cuando le das a guardar. Se vuelve a donde estabas.
   */
  _createUrl() { return 'https://profile.dotrino.com/create' + returnQuery() }

  /**
   * ADOPTAR UN PERFIL: leer una invitación y traer aquí una cuenta que ya existe.
   *
   * Va junto a «crear perfil» porque es la otra mitad de la misma pregunta —de dónde sale
   * la cuenta que vas a usar—, y porque este conmutador es lo ÚNICO que está en todas las
   * apps: se abre desde el botón de perfil del topbar. La pantalla de emparejar tiene sus
   * propias condiciones y estados, y llegar a ella dependía de estar en la página correcta
   * de la bóveda; en la app de Dotrino, que no tiene barra de direcciones, no se llegaba.
   *
   * `/d` es la pantalla dedicada y no tiene ninguna condición: atiende cualquier
   * invitación —entrar en una bóveda, entregarle esta cuenta o estrenar una— porque el
   * modo lo trae el propio QR.
   */
  _adoptUrl() { return 'https://vault.dotrino.com/d' + returnQuery() }

  /**
   * Recalcula la huella legible cuando cambia la llave que se está mostrando.
   * @param {string} pk
   */
  _refreshKeyLabel(pk) {
    if (!pk || pk === this._keyLabelFor) return
    this._keyLabelFor = pk
    keyLabel(pk).then((l) => { this._keyLabel = l; this._render() }).catch(() => {})
  }
  /**
   * Texto listo para meter en HTML.
   * @param {unknown} s
   */
  _esc(s) { return escapeHtml(s) }

  /**
   * @param {'trust' | 'affinity'} kind
   * @param {number} filled
   * @param {number} hover
   */
  _starsRow(kind, filled, hover) {
    const active = hover || filled
    const cls = kind === 'affinity' ? 'star-btn affinity' : 'star-btn'
    const dis = this._editable ? '' : 'disabled'
    let out = `<div class="stars-row" data-row="${kind}">`
    for (let n = 1; n <= 5; n++) {
      out += `<button type="button" class="${cls}${n <= active ? ' filled' : ''}" data-star="${kind}" data-n="${n}" ${dis}>★</button>`
    }
    return out + '</div>'
  }

  // Cambiar/crear perfil = acción global; recarga la app para tomar el nuevo perfil activo
  // (no reactivo, por diseño). Emite 'cc-profile-switch' por si la app quiere reaccionar primero.
  _afterProfileChange() {
    try { this.dispatchEvent(new CustomEvent('cc-profile-switch', { bubbles: true, composed: true })) } catch (_) {}
    try { if (typeof location !== 'undefined' && location.reload) location.reload() } catch (_) {}
  }

  _genId () { try { return crypto.randomUUID().slice(0, 8) } catch (_) { return 'id' + Date.now().toString(36) } }

  // Botón de visibilidad (ojo) para un ítem del perfil: avatar / link[i] / field[i].
  /**
   * @param {string} kind
   * @param {boolean} visible
   * @param {string | number} [i]
   */
  _eyeBtn (kind, visible, i = '') {
    const t = this._t
    return `<button type="button" class="eye${visible ? '' : ' off'}" data-eye="${kind}" data-eyei="${i}" title="${this._esc(visible ? t.shown : t.hidden)}">${visible ? '👁' : '🔒'}</button>`
  }

  // Reescala/recorta (cover, centrado) una imagen a size×size y devuelve un data-URI JPEG.
  /**
   * @param {Blob} file
   * @param {number} [size]
   * @returns {Promise<string>}
   */
  _resizeImage (file, size = 250) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = size; c.height = size
          // Sin 2D (no pasa en un navegador) `drawImage` lanza y se rechaza, como siempre.
          const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
          const sc = Math.max(size / img.width, size / img.height)
          const w = img.width * sc; const h = img.height * sc
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
          resolve(c.toDataURL('image/jpeg', 0.85))
        } catch (e) { reject(e) } finally { URL.revokeObjectURL(url) }
      }
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('invalid image')) }
      img.src = url
    })
  }

  // Persiste un patch del perfil (no toca `this._profile`, que es la fuente local del editor).
  /** @param {Partial<MyProfile>} patch */
  async _saveProfile (patch) {
    const p = this._provider
    if (!p || typeof p.setMyProfile !== 'function') return
    try { await p.setMyProfile(patch) } catch (_) { /* best-effort */ }
  }

  _render() {
    const t = this._t
    const sr = this._sr
    const isModal = this.hasAttribute('modal')
    const editable = this._editable
    const pk = this._pubkey
    const name = this.getAttribute('name') || t.contact
    const since = this.getAttribute('since')
    const online = this.hasAttribute('online') && this.getAttribute('online') !== 'false'
    const heading = this.getAttribute('heading') || (this._self ? t.headingSelf : editable ? t.headingEdit : t.headingView)

    // Avatar: foto subida (self = mi perfil; otros = atributo `avatar`). Si no hay
    // foto, el fallback es el IDENTICON del pubkey (mismo que el botón de perfil del
    // topbar), no un círculo con iniciales — así el avatar es idéntico en navbar,
    // modal y página. Solo cuando no hay ni foto ni pubkey se cae a las iniciales.
    const uploaded = this._self ? (this._profile && this._profile.avatar) : this.getAttribute('avatar')
    const avatarUrl = uploaded || (pk ? avatarDataUri(pk, { size: 160 }) : '')
    const trustLabel = t.labels[this._hover || this._my.trust || 0] || t.labels[0]

    // ----- Identidad -----
    let body = `
      <div class="identity">
        <div class="avatar-wrap"${this._editSelf ? ` data-photo title="${this._esc(t.changePhoto)}"` : ''}>
          ${avatarUrl
            ? `<img class="avatar avatar-img" src="${this._esc(avatarUrl)}" alt="" />`
            : `<div class="avatar" style="background:${this._avatarBg(pk)}">${this._esc(this._initials(name))}</div>`}
          ${this._editSelf ? '<span class="avatar-edit">✎</span>' : ''}
          ${online ? '<span class="online-dot"></span>' : ''}
        </div>
        <div class="identity-text">
          ${this._editSelf ? `
          <div class="nick-edit">
            <label class="nick-label" for="pe-nick">${this._esc(t.editName)}</label>
            <div class="nick-row">
              <input id="pe-nick" class="nick-input" type="text" maxlength="40" autocomplete="nickname" value="${this._esc(name === t.contact ? '' : name)}" placeholder="${this._esc(t.nickPh)}" />
              <button type="button" class="btn primary nick-save" data-savename ${this._savingName ? 'disabled' : ''}>${this._esc(this._savingName ? t.saving : t.saveName)}</button>
            </div>
            ${this._nameSaved ? `<span class="nick-saved">${this._esc(t.nameSaved)}</span>` : ''}
            ${this._nameErr ? `<span class="error">${this._esc(this._nameErr)}</span>` : ''}
          </div>` : `<div class="name">${this._esc(name)}</div>`}
          <code class="pubkey">${this._esc(this._shortKey(pk))}</code>
          ${since ? `<div class="since">${this._esc(t.knownSince)} ${this._esc(this._fmtDate(since))}</div>` : ''}
          ${this._indicators.length ? `<div class="ind-badges">${this._indicators.map(i => {
            const label = this._esc((i.name || '').toUpperCase())
            const tip = label + (i.scope ? ' · ' + this._esc(i.scope) : '') + (i.count != null ? ' · ' + i.count : '')
            return `<span class="ind-badge" title="${tip}">${label} ${this._esc(String(i.value))}</span>`
          }).join('')}</div>` : ''}
        </div>
      </div>`

    // ----- Editor de perfil (mode="self" EDITABLE = página profile.dotrino.com): foto, redes/enlaces, datos -----
    if (this._editSelf) {
      const prof = this._profile || {}
      const links = Array.isArray(prof.links) ? prof.links : []
      const fields = Array.isArray(prof.fields) ? prof.fields : []
      // Datos importados/legados pueden traer links sin id o con ids repetidos: aseguramos ids únicos
      // (las filas y handlers se referencian por id; sin esto, dos links colisionarían).
      const seenIds = new Set()
      for (const l of links) { if (!l.id || seenIds.has(l.id)) l.id = this._genId(); seenIds.add(l.id) }
      // Tipos disponibles: las redes conocidas + "Otro enlace" (genérico). Agregar una red y agregar
      // un enlace es LO MISMO: se agregan uno a uno y cada fila elige su tipo (con ícono/placeholder).
      const linkTypes = this._linkTypes()
      body += `
      <input type="file" accept="image/*" data-photoinput style="display:none" />
      ${prof.avatar ? `
      <div class="section profile-editor">
        <span class="section-label">${this._esc(t.photo)} <small>${this._esc(t.photoHint)}</small></span>
        <div class="pe-photo">${this._eyeBtn('avatar', prof.avatarVisible !== false)}
          <button type="button" class="btn secondary" data-photoclear>${this._esc(t.remove)}</button></div>
      </div>` : ''}
      <div class="section profile-editor">
        <span class="section-label">${this._esc(t.personal)} <small>${this._esc(t.personalHint)}</small></span>
        <div class="pe-list">
          ${STD_FIELDS.map((f) => {
            const shown = f.sens ? (prof[visibleKey(f.k)] === true) : (prof[visibleKey(f.k)] !== false)
            return `
          <div class="std-field">
            <label for="pe-${f.k}">${this._esc(t[f.text])}</label>
            <div class="std-input-row">
              <input id="pe-${f.k}" class="pe-val" data-std="${f.k}" type="${f.type || 'text'}" autocomplete="${f.ac}" value="${this._esc(prof[f.k] || '')}" placeholder="${this._esc(t[/** @type {const} */ (`${f.text}Ph`)])}" maxlength="${f.max}" />
              ${this._eyeBtn('std', shown, f.k)}
            </div>
          </div>`
          }).join('')}
        </div>
      </div>
      <div class="section profile-editor">
        <span class="section-label">${this._esc(t.links)} <small>${this._esc(t.linksHint)}</small></span>
        <div class="pe-list">
          ${links.map((l) => {
            const nt = linkTypeOf(linkTypes, l.type)
            return `
          <div class="pe-row link-row">
            <span class="social-ico" style="background:${nt.c}" title="${this._esc(nt.label)}">${this._esc(nt.g)}</span>
            <select class="pe-type" data-litype="${this._esc(l.id)}" aria-label="${this._esc(nt.label)}">
              ${linkTypes.map((n) => `<option value="${this._esc(n.id)}"${n.id === nt.id ? ' selected' : ''}>${this._esc(n.label)}</option>`).join('')}
            </select>
            <input class="pe-val" data-lival="${this._esc(l.id)}" value="${this._esc(l.value || '')}" placeholder="${this._esc(nt.ph)}" maxlength="200" />
            ${this._eyeBtn('link', l.visible !== false, l.id)}
            <button type="button" class="pe-del" data-lidel="${this._esc(l.id)}" title="${this._esc(t.remove)}">✕</button>
          </div>`
          }).join('')}
        </div>
        <button type="button" class="btn secondary" data-addlink>${this._esc(t.addNetwork)}</button>
      </div>
      <div class="section profile-editor">
        <span class="section-label">${this._esc(t.fields)} <small>${this._esc(t.fieldsHint)}</small></span>
        <div class="pe-list">
          ${fields.map((f, i) => `
          <div class="pe-row">
            <input class="pe-label" data-flabel="${i}" value="${this._esc(f.label || '')}" placeholder="${this._esc(t.fieldLabelPh)}" maxlength="40" />
            <input class="pe-val" data-fval="${i}" value="${this._esc(f.value || '')}" placeholder="${this._esc(t.fieldValuePh)}" maxlength="280" />
            ${this._eyeBtn('field', f.visible !== false, i)}
            <button type="button" class="pe-del" data-fdel="${i}" title="${this._esc(t.remove)}">✕</button>
          </div>`).join('')}
        </div>
        <button type="button" class="btn secondary" data-addfield>${this._esc(t.addField)}</button>
      </div>`
    } else if (this._self) {
      // ----- Perfil propio SOLO LECTURA (modal `mode="self"` en otras apps): ver la info, sin editar.
      //       Editar (nombre/foto/redes/datos) es exclusivo de la página profile.dotrino.com. -----
      const prof = this._profile || {}
      const linkTypes = this._linkTypes()
      const personal = STD_FIELDS.map((f) => ({ label: t[f.text], value: prof[f.k] })).filter((r) => r.value)
      const roLinks = (Array.isArray(prof.links) ? prof.links : []).filter((l) => l && l.value)
      const roFields = (Array.isArray(prof.fields) ? prof.fields : []).filter((f) => f && (f.label || f.value))
      if (personal.length) {
        body += `
      <div class="section"><span class="section-label">${this._esc(t.personal)}</span>
        <div class="ro-list">${personal.map((r) => `<div class="ro-row"><span class="ro-label">${this._esc(r.label)}</span><span class="ro-val">${this._esc(r.value)}</span></div>`).join('')}</div>
      </div>`
      }
      if (roLinks.length) {
        body += `
      <div class="section"><span class="section-label">${this._esc(t.links)}</span>
        <div class="ro-list">${roLinks.map((l) => { const nt = linkTypeOf(linkTypes, l.type); return `<div class="ro-row"><span class="social-ico" style="background:${nt.c}" title="${this._esc(nt.label)}">${this._esc(nt.g)}</span><span class="ro-val">${this._esc(l.value)}</span></div>` }).join('')}</div>
      </div>`
      }
      if (roFields.length) {
        body += `
      <div class="section"><span class="section-label">${this._esc(t.fields)}</span>
        <div class="ro-list">${roFields.map((f) => `<div class="ro-row"><span class="ro-label">${this._esc(f.label || '')}</span><span class="ro-val">${this._esc(f.value || '')}</span></div>`).join('')}</div>
      </div>`
      }
      body += `<p class="ro-hint">${this._esc(t.viewOnlyHint)}</p>`
    }

    // ----- Switcher de perfiles (mode="self") — acción GLOBAL (cualquier app) -----
    if (this._self && Array.isArray(this._profiles) && this._profiles.length) {
      body += `
      <div class="section profiles">
        <span class="section-label">${this._esc(t.profiles)} <small>${this._esc(t.switchHint)}</small></span>
        <div class="prof-list">
          ${this._profiles.map(pr => this._delAsk === pr.id ? `
          <div class="prof-row asking">
            <div class="prof-del-ask">
              <strong>${this._esc(pr.current ? t.delAskCurrent : t.delAsk)}</strong>
              <span>${this._esc(!pr.current ? t.delWhat : this._profiles.length > 1 ? t.delWhatCurrent : t.delWhatOnly)}</span>
              <div class="prof-del-btns">
                <button type="button" class="btn danger" data-del-yes="${this._esc(pr.id)}">${this._esc(t.delYes)}</button>
                <button type="button" class="btn secondary" data-del-no="1">${this._esc(t.delNo)}</button>
              </div>
            </div>
          </div>` : `
          <div class="prof-row${pr.current ? ' current' : ''}">
            <div class="prof-av"><img src="${this._esc(pr.avatar || avatarDataUri(pr.pubkey || pr.id || '', { size: 64 }))}" alt="" /></div>
            <span class="prof-name">${this._esc(pr.name || t.unnamedProfile)}</span>
            ${pr.current
              ? `<span class="prof-badge">${this._esc(t.activeProfile)}</span>`
              : `<button type="button" class="btn secondary prof-switch" data-switch="${this._esc(pr.id)}">${this._esc(t.useProfile)}</button>`}
            ${/* Borrar solo en la PÁGINA del perfil (manage), y TAMBIÉN la que estás usando y
                  la única (dueño, 2026-10-05: borrar tu cuenta es un derecho, y la App Store
                  lo exige). La alerta de dos pasos de arriba dice qué pasa en cada caso. */''}
            ${this._manage
              ? `<button type="button" class="btn ghost prof-del" data-del="${this._esc(pr.id)}" title="${this._esc(t.delProfile)}">${this._esc(t.delProfile)}</button>`
              : ''}
          </div>`).join('')}
        </div>
        <div class="prof-actions">
          <a class="btn secondary prof-new" href="${this._esc(this._createUrl())}">${this._esc(t.newProfile)}</a>
          <a class="btn secondary prof-adopt" href="${this._esc(this._adoptUrl())}">${this._esc(t.adoptProfile)}</a>
        </div>
      </div>`
    }

    // ----- Editor (confianza / afinidad / notas) -----
    if (editable) {
      body += `
      <div class="section">
        <span class="section-label">${this._esc(t.trust)} <small>${this._esc(t.trustHint)}</small></span>
        ${this._starsRow('trust', this._my.trust || 0, this._hover)}
        <div class="rating-meta">
          <span class="rating-num">${this._hover || this._my.trust || 0} ${t.of5}</span>
          <span class="rating-label">— ${this._esc(trustLabel)}</span>
          ${this._my.trust ? `<button class="clear" data-clear="trust">${this._esc(t.remove)}</button>` : ''}
        </div>
      </div>
      <div class="section">
        <span class="section-label">${this._esc(t.affinity)} <small>${this._esc(t.affinityHint)}</small></span>
        ${this._starsRow('affinity', this._my.affinity || 0, this._hoverAffinity)}
        <div class="rating-meta">
          <span class="rating-num">${this._hoverAffinity || this._my.affinity || 0} ${t.of5}</span>
          ${this._my.affinity ? `<button class="clear" data-clear="affinity">${this._esc(t.remove)}</button>` : ''}
        </div>
      </div>
      <label class="section">
        <span class="section-label">${this._esc(t.notes)}</span>
        <textarea rows="3" maxlength="500" placeholder="${this._esc(t.notesPh)}">${this._esc(this._my.notes)}</textarea>
        <span class="counter">${(this._my.notes || '').length} / 500</span>
      </label>`
      // BLOQUEO: un indicador aparte de las estrellas (dueño, 2026-10-05: «no mezclar las
      // cosas»). Privado: no se firma ni se publica, viaja con tus contactos. Se aplica al
      // pulsar, sin esperar a «Guardar», porque no es parte de la calificación.
      if (this._blockable) {
        body += `
      <div class="section block${this._blocked ? ' on' : ''}" data-testid="profile-block">
        <span class="section-label">${this._esc(t.blockLabel)}
          ${this._blocked ? `<span class="prof-badge blocked">${this._esc(t.blockedBadge)}</span>` : ''}</span>
        <small class="block-hint">${this._esc(this._blocked ? t.blockedHint : t.blockHint)}</small>
        <button type="button" class="btn ${this._blocked ? 'secondary' : 'danger'} block-btn" data-block="${this._blocked ? '0' : '1'}"
          ${this._blocking ? 'disabled' : ''} data-testid="profile-block-toggle">${this._esc(this._blocked ? t.unblock : t.block)}</button>
      </div>`
      }
    }

    // ----- Web of Trust (endosos locales) -----
    if (!this._noRep) {
    let wot = ''
    this._refreshLabels(this._endorsements.map((e) => e.ratedBy))
    if (this._endorsements.length === 0) {
      wot = `<div class="empty">${this._esc(t.wotEmpty)}</div>`
    } else {
      const rows = this._endorsements.slice(0, 5).map(e => `
        <li>
          <code class="key">${this._esc((e.ratedBy && this._keyLabels[e.ratedBy]) || '')}</code>
          <span class="r">${this._stars(e.rating)}</span>
          <span class="when">${this._esc(this._fmtDate(e.issuedAt))}</span>
        </li>`).join('')
      wot = `
        <div class="summary">
          <span class="stars derived">${this._stars(this._derived)}</span>
          <span class="num">${this._derived != null ? this._derived.toFixed(1) : '—'}</span>
          <span class="count">(${this._endorsements.length} ${this._esc(t.endorsements)})</span>
        </div>
        <ul class="endorsements">${rows}</ul>`
    }
    body += `
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">${this._esc(t.wot)}</span>
          <button class="refresh" data-refresh title="↻">↻</button>
        </div>
        ${wot}
      </div>`

    // ----- Reputación de la red -----
    let cloud
    if (this._cloudLoading) {
      cloud = `<div class="empty">${this._esc(t.cloudAsking)}</div>`
    } else if (this._cloud) {
      const c = this._cloud
      const affinity = c.indicators && c.indicators[AXIS.affinity]
      let parts = ''
      if (c.score != null) {
        const pct = Math.round(c.score * 100)
        const receipt = c.txBoundCount ? ` · ${c.txBoundCount} ${this._esc(t.withReceipt)}` : ''
        parts += `
          <div class="summary">
            <span class="ind">${this._esc(t.trust)}</span>
            <span class="stars derived">${this._stars(c.score * 5)}</span>
            <span class="num">${pct}%</span>
            <span class="count">${c.trustedCount} ${this._esc(t.ofYourNet)}${receipt}</span>
          </div>`
      }
      if (affinity && affinity.score != null) {
        parts += `
          <div class="summary">
            <span class="ind">${this._esc(t.affinity)}</span>
            <span class="stars affinity">${this._stars(affinity.score * 5)}</span>
            <span class="num">${Math.round(affinity.score * 100)}%</span>
            <span class="count">${affinity.trustedCount} ${this._esc(t.ofYourNet)}</span>
          </div>`
      }
      if (c.score == null && c.rawCount > 0) {
        parts = `<div class="weak">${c.rawCount} ${this._esc(t.weak1)} <strong>${this._esc(t.weak2)}</strong> ${this._esc(t.weak3)}</div>`
      } else if (c.score == null && (!c.rawCount)) {
        parts = `<div class="empty">${this._esc(t.cloudEmpty)}</div>`
      }
      cloud = parts
    } else {
      cloud = `<div class="empty">${this._esc(t.cloudUnavailable)}</div>`
    }
    body += `
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">${this._esc(t.cloud)}</span>
          <button class="refresh" data-reload title="↻">↻</button>
        </div>
        ${cloud}
      </div>`
    }   // fin de `if (!this._noRep)`: los dos paneles de reputación van juntos

    if (editable) body += `<p class="privacy">${this._esc(t.privacy)}</p>`
    if (this._error) body += `<p class="error">${this._esc(this._error)}</p>`

    // ----- Ensamblado (modal o inline) -----
    const footer = editable ? `
      <footer class="foot">
        ${isModal ? `<button class="btn secondary" data-cancel>${this._esc(t.cancel)}</button>` : ''}
        <button class="btn primary" data-save ${this._saving ? 'disabled' : ''}>${this._esc(this._saving ? t.saving : t.save)}</button>
      </footer>`
      // Perfil propio SOLO LECTURA (modal en otras apps, sin edición): la única acción es abrir MI
      // página de perfil (profile.dotrino.com). Si el modal ES editable (allow-edit/manage) no va este
      // botón: ya se edita inline (Save del nombre) y la X cierra. Cambiar de perfil va en el switcher.
      : (this._self && !this._editSelf) ? `
      <footer class="foot">
        <a class="btn primary" href="https://profile.dotrino.com/" target="_blank" rel="noopener">${this._esc(t.openMyProfile)}</a>
      </footer>` : ''

    let html = `<style>${STYLE}</style>`
    if (isModal) {
      html += `
        <div class="backdrop" data-backdrop>
          <div class="modal" role="dialog" aria-modal="true">
            <header class="head">
              <h2>${this._esc(heading)}</h2>
              <button class="x" data-cancel aria-label="${this._esc(t.close)}">×</button>
            </header>
            <div class="body">${body}</div>
            ${footer}
          </div>
        </div>`
    } else {
      html += `<div class="body">${body}</div>${footer}`
    }
    sr.innerHTML = html
    this._wire()
  }

  _wire() {
    const sr = this._sr
    /** @param {string} s */
    const q = (s) => sr.querySelector(s)
    /**
     * Los elementos que pinta `_render`: botones, inputs y selects (de ahí el tipo).
     * @param {string} s
     */
    const qa = (s) => /** @type {NodeListOf<HTMLButtonElement & HTMLInputElement>} */ (sr.querySelectorAll(s))

    const backdrop = q('[data-backdrop]')
    if (backdrop) backdrop.addEventListener('click', (/** @type {Event} */ e) => { if (e.target === backdrop) this._close() })
    qa('[data-cancel]').forEach(b => b.addEventListener('click', () => this._close()))
    const save = q('[data-save]'); if (save) save.addEventListener('click', () => this._save())
    const blk = q('[data-block]'); if (blk) blk.addEventListener('click', () => this._setBlocked(blk.getAttribute('data-block') === '1'))
    const refresh = q('[data-refresh]'); if (refresh) refresh.addEventListener('click', () => this._refresh())
    const reload = q('[data-reload]'); if (reload) reload.addEventListener('click', () => this.reload())

    if (this._self) {
      const savename = q('[data-savename]'); if (savename) savename.addEventListener('click', () => this._saveName())
      const nickInput = q('.nick-input')
      if (nickInput) {
        nickInput.addEventListener('keydown', (/** @type {Event} */ e) => { if (/** @type {KeyboardEvent} */ (e).key === 'Enter') { e.preventDefault(); this._saveName() } })
        nickInput.addEventListener('input', () => { this._nameSaved = false; this._nameErr = '' })
      }
      // Switcher de perfiles (global): cambiar a otro perfil o crear uno nuevo.
      qa('[data-switch]').forEach(b => b.addEventListener('click', async () => {
        b.disabled = true
        // Sin provider o sin `switchProfile` lanza, y el catch devuelve el botón (como siempre).
        try { await /** @type {Required<ProfileProvider>} */ (this._provider).switchProfile(/** @type {string} */ (b.getAttribute('data-switch'))); this._afterProfileChange() } catch (_) { b.disabled = false }
      }))
      // Borrar una cuenta: dos pasos, y el segundo ocupa la fila entera. Es irreversible,
      // así que no puede quedar a un clic de distancia del botón de al lado.
      qa('[data-del]').forEach(b => b.addEventListener('click', () => { this._delAsk = b.getAttribute('data-del'); this._render() }))
      qa('[data-del-no]').forEach(b => b.addEventListener('click', () => { this._delAsk = null; this._render() }))
      qa('[data-del-yes]').forEach(b => b.addEventListener('click', async () => {
        b.disabled = true
        const id = /** @type {string} */ (b.getAttribute('data-del-yes'))
        try {
          const deletedProfile = (this._profiles || []).find(p => p.id === id)
          await /** @type {Required<ProfileProvider>} */ (this._provider).deleteProfile(id)
          // Era la que estás usando: la app entera corría con ella, así que se recarga, igual
          // que al cambiar de cuenta (si no queda ninguna, el arranque estrena una nueva).
          if (deletedProfile && deletedProfile.current) { this._afterProfileChange(); return }
          this._profiles = (this._profiles || []).filter(p => p.id !== id)
          this._delAsk = null
          this._render()
        } catch (_) { b.disabled = false }
      }))
      // ----- Editor de perfil: foto / redes / datos (this._profile = fuente local) -----
      /** @returns {MyProfile & { links: import('./types.js').ProfileLink[], fields: import('./types.js').ProfileField[] }} */
      const ensure = () => { const p = (this._profile = this._profile || {}); if (!Array.isArray(p.links)) p.links = []; if (!Array.isArray(p.fields)) p.fields = []; return /** @type {MyProfile & { links: import('./types.js').ProfileLink[], fields: import('./types.js').ProfileField[] }} */ (p) }
      const photoInput = q('[data-photoinput]')
      qa('[data-photo]').forEach(el => el.addEventListener('click', () => photoInput && /** @type {HTMLInputElement} */ (photoInput).click()))
      if (photoInput) photoInput.addEventListener('change', async (/** @type {Event} */ e) => {
        const input = /** @type {HTMLInputElement} */ (e.target)
        const file = input.files && input.files[0]; if (!file) return
        try { const avatar = await this._resizeImage(file, 250); ensure().avatar = avatar; await this._saveProfile({ avatar }); this._render() } catch (_) { /* imagen inválida */ }
      })
      const pc = q('[data-photoclear]'); if (pc) pc.addEventListener('click', async () => { delete ensure().avatar; await this._saveProfile({ avatar: null }); this._render() })

      // Toggle de visibilidad (ojo): avatar / link(id) / field[i] / std(campo).
      qa('[data-eye]').forEach(b => b.addEventListener('click', async () => {
        const kind = b.getAttribute('data-eye'); const key = b.getAttribute('data-eyei'); const p = ensure()
        if (kind === 'avatar') { p.avatarVisible = !(p.avatarVisible !== false); await this._saveProfile({ avatarVisible: p.avatarVisible }) }
        else if (kind === 'link') { const l = p.links.find(x => x.id === key); if (l) { l.visible = !(l.visible !== false); await this._saveProfile({ links: p.links }) } }
        else if (kind === 'field') { const l = p.fields[Number(key)]; if (l) { l.visible = !(l.visible !== false); await this._saveProfile({ fields: p.fields }) } }
        else if (kind === 'std') { const f = STD_FIELDS.find(x => x.k === key); const vk = visibleKey(/** @type {StdKey} */ (key)); const cur = f && f.sens ? (p[vk] === true) : (p[vk] !== false); p[vk] = !cur; await this._saveProfile({ [vk]: p[vk] }) }
        this._render()
      }))

      // Datos personales (escalares fijos): nombres / apellidos / correo / teléfono / dirección.
      qa('[data-std]').forEach(inp => {
        const k = /** @type {StdKey} */ (inp.getAttribute('data-std'))
        inp.addEventListener('input', () => { ensure()[k] = inp.value })
        inp.addEventListener('change', () => this._saveProfile({ [k]: inp.value }))
      })

      // Tipo de cada enlace (red conocida u "Otro"): actualiza el modelo, persiste y re-render
      // (para refrescar ícono + placeholder). Agregar una red y agregar un enlace es LO MISMO.
      qa('[data-litype]').forEach(sel => sel.addEventListener('change', async () => {
        const l = ensure().links.find(x => x.id === sel.getAttribute('data-litype'))
        if (l) { l.type = sel.value; await this._saveProfile({ links: ensure().links }); this._render() }
      }))

      // Agregar enlace/red (uno a uno): nace como "Otro" y el usuario elige el tipo en la fila.
      const al = q('[data-addlink]'); if (al) al.addEventListener('click', () => { ensure().links.push({ id: this._genId(), type: 'other', value: '', visible: true }); this._render() })
      qa('[data-lival]').forEach(inp => {
        inp.addEventListener('input', () => { const l = ensure().links.find(x => x.id === inp.getAttribute('data-lival')); if (l) l.value = inp.value })
        inp.addEventListener('change', () => this._saveProfile({ links: ensure().links }))
      })
      qa('[data-lidel]').forEach(b => b.addEventListener('click', async () => { const id = b.getAttribute('data-lidel'); const p = ensure(); p.links = p.links.filter(x => x.id !== id); await this._saveProfile({ links: p.links }); this._render() }))

      // Datos: agregar / etiqueta / valor / quitar. Un dato nuevo nace PRIVADO (oculto): el usuario
      // lo hace visible con el ojo si quiere compartirlo.
      const af = q('[data-addfield]'); if (af) af.addEventListener('click', () => { ensure().fields.push({ id: this._genId(), label: '', value: '', visible: false }); this._render() })
      qa('[data-flabel]').forEach(inp => {
        inp.addEventListener('input', () => { const f = ensure().fields[Number(inp.getAttribute('data-flabel'))]; if (f) f.label = inp.value })
        inp.addEventListener('change', () => this._saveProfile({ fields: ensure().fields }))
      })
      qa('[data-fval]').forEach(inp => {
        inp.addEventListener('input', () => { const f = ensure().fields[Number(inp.getAttribute('data-fval'))]; if (f) f.value = inp.value })
        inp.addEventListener('change', () => this._saveProfile({ fields: ensure().fields }))
      })
      qa('[data-fdel]').forEach(b => b.addEventListener('click', async () => { const p = ensure(); p.fields.splice(Number(b.getAttribute('data-fdel')), 1); await this._saveProfile({ fields: p.fields }); this._render() }))
    }

    if (this._editable) {
      qa('[data-star]').forEach(btn => {
        const kind = btn.getAttribute('data-star')
        const n = Number(btn.getAttribute('data-n'))
        btn.addEventListener('click', () => {
          this._setAxis(kind === 'trust' ? 'trust' : 'affinity', n)
        })
        btn.addEventListener('mouseenter', () => {
          this._setHover(kind, n)
        })
      })
      qa('[data-row]').forEach(row => {
        const kind = row.getAttribute('data-row')
        row.addEventListener('mouseleave', () => {
          this._setHover(kind, 0)
        })
      })
      qa('[data-clear]').forEach(btn => {
        const kind = btn.getAttribute('data-clear')
        btn.addEventListener('click', () => {
          this._setAxis(kind === 'trust' ? 'trust' : 'affinity', 0)
        })
      })
      const ta = q('textarea')
      if (ta) {
        // Mantener foco/cursor entre re-renders: actualizamos estado sin re-render.
        ta.addEventListener('input', (/** @type {Event} */ e) => {
          this._my.notes = /** @type {HTMLTextAreaElement} */ (e.target).value
          this._changed.add('notes')
          const counter = q('.counter')
          if (counter) counter.textContent = `${this._my.notes.length} / 500`
        })
      }
    }
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('dotrino-profile')) {
  customElements.define('dotrino-profile', DotrinoProfile)
}

/**
 * Cablea un `provider` para `<dotrino-profile>` a los paquetes estándar del
 * ecosistema (duck-typing, sin dependencia dura). Integración de 1 línea.
 *
 * @param {object} [cfg]
 * @param {VaultIdentityLike | null} [cfg.identity]  instancia conectada de dotrino-identity
 *                                 (usa `me.publickey`, `getRatingsForSubject(pk)`, `setRating`; la
 *                                 nota, `getPeer` y `setPeerNotes`, que es ≥ 0.146.5: sin él no se
 *                                 puede borrar en las identidades que separan la nota).
 * @param {ReputationLike | null} [cfg.reputation]  instancia de createVaultReputation(identity)
 *                                 (usa `myIndicatorsFor`, `reputationOf`, `rate`;
 *                                 cae a `getRatings` con @dotrino/reputation < 0.7). Sin ella, lanza.
 * @returns {ProfileProvider}
 *
 * Los métodos que llaman al pilar sin mirarlo antes (`rate`, `reputationOf`, crear o cambiar de
 * perfil…) lanzan si el pilar no los tiene, igual que siempre: los `Required<…>` de abajo solo
 * le dicen eso al tipo.
 */
export function createVaultProfileProvider({ identity, reputation } = {}) {
  if (!reputation) throw new Error('dotrino-profile: `reputation` is required (createVaultReputation)')
  /** El pilar, para las llamadas que no miran si el método existe (si no está, lanzan). */
  const id = /** @type {Required<VaultIdentityLike>} */ (identity)
  const rep = /** @type {Required<ReputationLike>} */ (reputation)
  const myPubkey = () => (identity && identity.me && identity.me.publickey) || null

  /** @param {string} pubkey  mi calificación guardada en la identidad */
  const myRating = async (pubkey) => identity && typeof identity.getRatingsForSubject === 'function'
    ? (await identity.getRatingsForSubject(pubkey))?.mine || null
    : null
  /**
   * La nota privada está en la FICHA. No se lee de `getRatingsForSubject`: es lo que se le
   * contesta a otros, y desde `@dotrino/identity` 0.146.5 sale sin ella.
   * @param {string} pubkey
   * @param {SignedRatingLike | null} mine  de donde se lee si la identidad no tiene `getPeer`
   */
  const myNote = async (pubkey, mine) => identity && typeof identity.getPeer === 'function'
    ? (await identity.getPeer(pubkey))?.notes || ''
    : mine?.notes || ''

  return {
    /** @param {string} pubkey */
    async getMyRating(pubkey) {
      // Los dos ejes salen del REGISTRO, que es el mismo en todos tus aparatos; un eje que no
      // está queda sin valor, que no es lo mismo que un 0. De este aparato salen la nota (es
      // privada) y la confianza que el registro no dé: porque no contesta o no la tiene. Un 0 de
      // aquí no cuenta: con la identidad ≤ 0.146.4 es también lo que se guarda al escribir una
      // nota sin calificar.
      /** @type {number | undefined} */ let trust
      /** @type {number | undefined} */ let affinity
      let notes = ''
      /** @type {SignedRatingLike | null} */ let mine = null
      try {
        mine = await myRating(pubkey)
        if (mine?.rating) trust = mine.rating
      } catch (_) { /* best-effort */ }
      try { notes = await myNote(pubkey, mine) } catch (_) { /* best-effort */ }
      try {
        // El registro guarda UNA atestación por eje, así que hay que fusionarlas
        // TODAS: quedarse con la primera (`find`) devuelve un solo eje y la
        // afinidad se perdía (aparecía en 0 al reabrir la tarjeta).
        /** @type {Record<string, number> | null} */
        let ind = null
        if (typeof reputation.myIndicatorsFor === 'function') {
          ind = await reputation.myIndicatorsFor(pubkey)          // @dotrino/reputation ≥ 0.7
        } else if (typeof reputation.getRatings === 'function') {
          const { attestations } = await reputation.getRatings(pubkey)  // < 0.7: fusión a mano
          const me = myPubkey()
          ind = Object.assign({}, ...(attestations || [])
            .filter(a => a && a.issuer === me)
            .map(a => (a && a.indicators) || {}))
        }
        if (ind && typeof ind[AXIS.trust] === 'number') trust = ind[AXIS.trust]
        if (ind && typeof ind[AXIS.affinity] === 'number') affinity = ind[AXIS.affinity]
      } catch (_) { /* best-effort */ }
      return { [AXIS.trust]: trust, [AXIS.affinity]: affinity, notes }
    },

    /** @param {string} pubkey */
    async getEndorsements(pubkey) {
      try {
        if (identity && typeof identity.getRatingsForSubject === 'function') {
          const r = await identity.getRatingsForSubject(pubkey)
          const endorsements = (r && r.endorsements) || []
          const vals = endorsements.map(e => e && e.rating).filter(n => typeof n === 'number')
          const derived = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
          return { endorsements, derived }
        }
      } catch (_) { /* best-effort */ }
      return { endorsements: [], derived: null }
    },

    /** @param {string} pubkey */
    async getCloudReputation(pubkey) {
      try { return await rep.reputationOf(pubkey) } catch (_) { return null }
    },

    // Indicador derivado (p. ej. ELO por juego) para el atributo `indicators`.
    // Devuelve { value, count } o null. Usa eloOf si el indicador es 'elo'.
    /**
     * @param {string} pubkey
     * @param {string} name
     * @param {string} [scope]
     */
    async getDerived(pubkey, name, scope) {
      try {
        if (name === 'elo' && typeof reputation.eloOf === 'function') {
          const e = await reputation.eloOf(pubkey, scope)
          return e ? { value: e.elo, count: e.games } : null
        }
        if (reputation.client && typeof reputation.client.getDerived === 'function') {
          return await reputation.client.getDerived(pubkey, name, scope)
        }
      } catch (_) {}
      return null
    },

    /**
     * @param {string} pubkey
     * @param {Record<string, number>} indicators
     * @param {string} notes
     * @param {{ changed?: string[] }} [opts]  lo que tocó la persona; sin él, todo lo que viene
     */
    async rate(pubkey, indicators, notes, { changed } = {}) {
      /** @param {string} k */
      const touched = (k) => !changed || changed.includes(k)
      // Se lee antes de publicar: `reputation.rate` reescribe este registro, y sin nota (la
      // identidad ≤ 0.146.4 la borra al hacerlo, así que abajo se vuelve a poner).
      const mine = await myRating(pubkey)
      const note = touched('notes') ? notes : await myNote(pubkey, mine)

      const toPublish = Object.fromEntries(Object.entries(indicators).filter(([k]) => touched(k)))
      // La nota NO se le pasa a la reputación: el registro es público.
      const result = Object.keys(toPublish).length ? await rep.rate(pubkey, toPublish) : { ok: true }

      // La nota va a la ficha. `setRating` la recibe también: la identidad ≤ 0.146.4 borra la
      // que no le manden.
      const stored = touched('notes') && await savePeerNote(identity, pubkey, note)
      const onlyNote = stored && !!changed && changed.every((c) => c === 'notes')
      const trust = indicators[AXIS.trust] ?? mine?.rating
      if (!onlyNote && identity && typeof identity.setRating === 'function' && (trust !== undefined || (note && !stored))) {
        await identity.setRating(pubkey, trust ?? 0, note)
      }
      // `reputation.rate` no lanza si el registro la rechaza o no contesta: lo dice en `ok`.
      if (result && /** @type {{ ok?: boolean }} */ (result).ok === false) throw new Error('dotrino-profile: the registry did not accept the rating')
      return result
    },

    // --- Bloqueo (privado, en tu libro de contactos; @dotrino/identity ≥ 0.108) ---
    ...(identity && typeof identity.setBlocked === 'function' ? {
      /** @param {string} pubkey */
      async getBlocked(pubkey) { const peer = await id.getPeer(pubkey); return !!(peer && peer.blocked === true) },
      /**
       * @param {string} pubkey
       * @param {boolean} blocked
       */
      async setBlocked(pubkey, blocked) { return id.setBlocked(pubkey, blocked) },
    } : {}),

    // --- Tu propia identidad (para mode="self") ---
    myPubkey,
    getMyName() { return (identity && identity.me && identity.me.nickname) || null },
    /** @param {string} name */
    async setMyName(name) {
      if (!identity || typeof identity.setMyNickname !== 'function') {
        throw new Error('dotrino-profile: identity.setMyNickname not available')
      }
      return identity.setMyNickname(name)
    },

    // --- Perfil completo (foto/redes/datos, cada ítem con visible) para mode="self" ---
    async getMyProfile() { return (identity && identity.getMe) ? identity.getMe() : null },
    /** @param {Partial<MyProfile>} patch */
    async setMyProfile(patch) {
      if (!identity || typeof identity.updateMe !== 'function') throw new Error('dotrino-profile: identity.updateMe not available')
      const r = await identity.updateMe(patch)
      return (r && r.me) || null
    },

    // --- Multi-perfil (acción GLOBAL: cualquier app que muestre <dotrino-profile mode="self">
    //     permite ver/crear/cambiar de perfil; no es exclusivo de profile.dotrino.com). ---
    profilesSupported() { return !!(identity && typeof identity.listProfiles === 'function') },
    async listProfiles() { return (identity && identity.listProfiles) ? identity.listProfiles() : [] },
    async currentProfile() { return (identity && identity.currentProfile) ? identity.currentProfile() : null },
    /** @param {string} name */
    async createProfile(name) { return id.createProfile(name) },
    /** @param {string} profileId */
    async switchProfile(profileId) { return id.switchProfile(profileId) },
    /**
     * @param {string} profileId
     * @param {string} name
     */
    async renameProfile(profileId, name) { return id.renameProfile(profileId, name) },
    /** @param {string} profileId */
    async deleteProfile(profileId) { return id.deleteProfile(profileId) },
  }
}

export default DotrinoProfile
