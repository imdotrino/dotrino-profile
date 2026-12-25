# @dotrino/profile

> **Parte del ecosistema [Dotrino](https://dotrino.com).** Dotrino es un ecosistema de aplicaciones centradas en la privacidad de los datos: tu información es tuya, y las decisiones sobre ella también — qué compartes, con quién, cuándo y por qué. Sin anuncios, sin cookies, sin rastreo de datos, sin vender tu identidad a nadie.

Web Component (`<dotrino-profile>`) compartido del ecosistema **Dotrino**:
la tarjeta de **perfil + reputación** de un peer, idéntica en todas las
apps (messenger, eco, trueque, …). Autohosteado, Shadow DOM, **sin JS de
terceros ni cookies**. Bilingüe es/en. Temable solo por CSS custom properties.

Muestra:

- **Identidad** — foto o, si no hay, el identicon de la llave (el mismo del botón de perfil de
  `<dotrino-topbar>`), nombre, huella legible de la llave (`AB12-CD34`), "conocido desde" e
  indicadores derivados (p. ej. ELO por juego).
- **Mi calificación** (`mode="edit"`) — confianza + afinidad (estrellas) + notas privadas, y
  **bloquear** a la persona (privado: ni se firma ni se publica).
- **Lo que dice tu red** — endosos firmados (lista + promedio).
- **Reputación de la red** — `reputationOf` ponderada por mi web-of-trust (anti-sybil),
  confianza/afinidad en %.
- **Tu propio perfil** (`mode="self"`) — tus datos, redes y enlaces, y el cambio entre los perfiles
  del aparato. Es de solo lectura salvo con `manage` (la página `profile.dotrino.com`, el único
  sitio donde se edita) o `allow-edit`.

Trae también los **amigos** (`/friends` y `/friends-ui`, más abajo). Cómo se usa el perfil, para
quien lo usa: [wiki](https://wiki.dotrino.com/apps/perfil/).

## Filosofía / decisiones

- **UI compartida = Web Component** (el ecosistema es mixto Vue/vanilla), no un
  componente Vue. Mismo patrón que `@dotrino/support`.
- **Sin acoplar datos**: el componente no depende de identity ni reputation. La
  app inyecta un `provider` (adapter). Para los paquetes estándar hay un helper
  de 1 línea: `createVaultProfileProvider({ identity, reputation })`.
- **Tema por CSS vars `--ccp-*`** (defaults = paleta del messenger). Cada app
  cambia solo los colores; el layout/comportamiento es idéntico.

## Uso (Vue)

```js
import '@dotrino/profile'
import { createVaultProfileProvider } from '@dotrino/profile'
```

```html
<dotrino-profile
  modal
  :pubkey="pk"
  :name="nick"
  :since="firstSeen"
  :online="isOnline"
  @cc-profile-rate="onRated"
  @cc-profile-close="close"
  @cc-profile-refresh="askPeers" />
```

```js
// tras montar, setear la propiedad JS `provider` (objeto, no atributo):
el.provider = createVaultProfileProvider({ identity, reputation })
```

> En Vue 3, configura `isCustomElement: (tag) => tag.startsWith('dotrino-')`
> en `compilerOptions` del plugin de Vue.

En vanilla es igual: el mismo `import`, `<dotrino-profile pubkey="…" name="Ada">` y la propiedad
`provider`. Hace falta un empaquetador (Vite): el módulo importa `@dotrino/identity`, que es
`peerDependency`.

## Instalar

Los `@dotrino/*` se publican en el espejo de la forja, no en npm. En el `.npmrc` de la app:

```ini
@dotrino:registry=https://dotrino-deps.s3.amazonaws.com/npm/
```

```sh
npm install @dotrino/profile @dotrino/identity
```

## API

### Atributos

| Atributo  | Descripción |
|-----------|-------------|
| `pubkey`  | JWK string del sujeto (requerido) |
| `name`    | nombre/nick a mostrar |
| `since`   | timestamp ms del primer contacto ("conocido desde") |
| `online`  | booleano: muestra el punto de en-línea |
| `avatar`  | foto a mostrar (data-URI o URL); sin ella, el identicon de la llave |
| `mode`    | `edit` (default, calificar) \| `view` (solo lectura, sin editor ni footer) \| `self` (tu perfil) |
| `manage`  | booleano, con `self`: edición completa y borrar cuentas (`profile.dotrino.com`) |
| `allow-edit` | booleano, con `self`: permite editar fuera de esa página (p. ej. "ponte un apodo") |
| `no-reputation` | booleano: sin los dos paneles de reputación |
| `indicators` | indicadores derivados, `nombre[:scope]` separados por coma (p. ej. `elo:chess`) |
| `modal`   | booleano: envuelve en backdrop + header/footer |
| `heading` | título del header (override) |
| `lang`    | `es` \| `en` \| `auto` (default `auto`) |

### Propiedad JS

- `.provider: ProfileProvider` — adapter de datos. Métodos (todos opcionales):
  - reputación: `getMyRating`, `getEndorsements`, `getCloudReputation`, `getDerived`, `rate`
  - bloqueo: `getBlocked`, `setBlocked`
  - tu perfil: `setMyName`, `getMyProfile`, `setMyProfile`, `listProfiles`, `switchProfile`,
    `deleteProfile`

  Las firmas están en `src/types.d.ts`. Los ejes de la calificación se llaman `confianza` y
  `afinidad` en el provider y en los eventos: son los nombres que van en las atestaciones firmadas.

  **Un eje que no se conoce no es un 0.** `getMyRating` lo deja fuera, y entonces tampoco llega a
  `rate(pubkey, indicators, notes, { changed })`. `changed` dice qué tocó la persona (`confianza`,
  `afinidad`, `notes`). El provider estándar:
  - lee los dos ejes del registro; si no contesta, enseña la confianza guardada en este aparato;
  - publica solo los ejes de `changed`, y lanza un error si el registro no los acepta;
  - guarda la nota en la ficha (`getPeer` / `setPeerNotes`), nunca en la reputación, que es pública.

  **La nota privada.** Se lee de `getPeer(pubkey).notes`, no de `getRatingsForSubject`: eso es lo
  que se contesta a otros, y desde `@dotrino/identity` 0.146.5 sale sin ella. Con `setPeerNotes`
  (≥ 0.146.5) escribir solo la nota no califica y vaciarla la borra. Sin él va con `setRating`,
  como en 0.146.4 y anteriores. **Para poder borrarla, la app tiene que instalar
  `@dotrino/identity` ≥ 0.146.5**: con un cliente anterior y la bóveda nueva, vaciarla no la borra.

  `test/notes.test.mjs` lo prueba con el código de las dos identidades:
  `node test/notes.test.mjs <copia de dotrino-identity con setPeerNotes>`.

### Métodos

- `el.reload()` — recarga los datos del provider.

### Eventos (bubbles, composed)

- `cc-profile-rate` — `detail { pubkey, indicators, notes }` (tras guardar OK; `indicators` lleva
  solo los ejes que se conocen).
- `cc-profile-name` — `detail { pubkey, name }` (`self`, tras guardar tu nombre).
- `cc-profile-block` — `detail { pubkey, blocked }` (ya aplicado).
- `cc-profile-switch` — cambió el perfil activo; la página se recarga justo después.
- `cc-profile-close` — `detail { pubkey }`.
- `cc-profile-refresh` — `detail { pubkey }` (botón ↻ del Web of Trust; la app
  puede difundir un `RATING_QUERY` a sus contactos).

## Amigos (0.21.0+)

Añadir amigos desde **cualquier app**, y que aparezcan en todas: la libreta es la de
`@dotrino/identity`. Salió del messenger (dueño, 2026-10-23: *«que los amigos no sean exclusivos
de messenger»*). Como la tarjeta, no abre conexiones propias: la app le pasa la identidad y el
cliente del transporte (`@dotrino/proxy-client` ≥ 0.44.0, con `requireSealed`).

```js
import { createFriends } from '@dotrino/profile/friends'   // sin DOM: también en Node
import '@dotrino/profile/friends-ui'                        // <dotrino-add-friend>, <dotrino-friend-requests>

const friends = createFriends({ identity, client, nickname: () => miApodo, inboxKey: 'mi-app:requests' })
// Lo que llega por el transporte pasa primero por aquí: autentica, descarta bloqueados y
// atiende las solicitudes. Lo que no es del protocolo vuelve con quién lo mandó.
client.on('message', async (from, payload, meta) => {
  const r = await friends.receive(from, payload, meta)
  if (r && !r.handled && r.who.contact) miApp(r.who, payload)
})

addEl.friends = friends          // tu código y su QR; teclear, pegar o escanear el del otro
inboxEl.friends = friends        // las que llegan (aceptar / descartar) y las que mandaste
await friends.send(pubkey, { type: 'HOLA' })   // a TODOS los aparatos de su cuenta
```

| Pieza | Qué hace |
|---|---|
| libreta (`friends.book`) | por cuenta: qué tarjeta de perfil vale (`ownCard`, `cardOf`), de qué cuenta es un aparato (`accountFromCard`), a qué aparatos se escribe (`recipientsOf`), bloqueados, fijos |
| bandeja (`friends.inbox`) | solicitudes en los dos sentidos, 24 h, por la clave que le des (una por cuenta) |
| protocolo | `CONTACT_REQUEST` / `CONTACT_ACCEPT`, sellados; quién escribió lo dice la llave que selló el sobre. Aceptar es de los dos; sin incidente si llegan varias |
| tu código | `friends.code` (6 caracteres del proxio, se renueva solo y tras usarse), `requestByCode(code)` |
| `hooks` | lo que es de tu app: `onRequest` (avisar), `onFriend` (ya sois amigos), `onMoved` (un amigo pasó de aparato a cuenta), `onProfile` (su versión), `isVouched` |

La versión nativa (Kotlin y Swift, con «Cerca» por Bluetooth y red local) vive en `dotrino-native`.

### Mis otros aparatos (0.22.0+)

Un mensaje de **otro aparato de tu cuenta** (el agente de terminal de tu PC, tu otro navegador) no
es de un amigo: quién es lo dice el **acta**, no la libreta. `receive` lo devuelve con
`who.own = { pub, label, encPub }` (y `contact: null`) cuando el remitente es un miembro del acta
y selló con SU llave del acta; si selló con otra, se descarta.

```js
const r = await friends.receive(fromToken, payload, meta)
if (r?.who.own) { /* un hilo por aparato, con r.who.own.label */ }
await friends.sendOwn(r.who.own.pub, { type: 'DM_ACK', id }, { quiet: true })  // por pubkey, a su llave del acta
await friends.ownDevices()   // [{ pub, label, encPub }]: sin este aparato ni los servicios (`cn`)
```

Necesita `identity.profileActa()` (`@dotrino/identity`). El acta se guarda un minuto; un aparato que
no conoce la hace traer otra vez (como mucho cada 10 s).

### La marca del timbre

`createFriends` pone en su cliente `ringMark: friendsRingMark`, si no tenía ya uno: qué merece cada
mensaje que va al messenger (`app: 'messenger'`). Un `DM` y una solicitud timbran con su marca sellada;
lo demás (acuses, copias, leídos, aceptar) va callado. Con otra `app` no decide nada. Quien mande al
messenger sin la libreta pone el mismo `friendsRingMark` en su cliente.

```js
const r = await friends.readRing(payload.sealed)   // sin red; lo que trae el timbre
// { kind: 'message', from, chat, message, name } · { kind: 'request' } · { kind: 'seen', message }
// { kind: 'silent' }: no se enseña · { kind: 'unmarked', why }: no se sabe, el aviso genérico
```

El nombre sale de la libreta o del acta, nunca de la marca. Necesita un `@dotrino/proxy-client` con
`ringMark` y `openRing`; con uno anterior los mensajes salen igual, sin marca, y `readRing` da `unmarked`.

## Tema (CSS custom properties)

Todas con fallback a las vars del messenger (`--bg-1`, `--accent`, …) y luego a
un default. Override seteándolas en el elemento o un ancestro:

```css
dotrino-profile {
  --ccp-bg: #fff;
  --ccp-accent: #6c5ce7;
  --ccp-gold: #f1c40f;
  --ccp-affinity: #00b894;
  --ccp-radius: 12px;
}
```

`--ccp-bg`, `--ccp-bg-2..4`, `--ccp-border`, `--ccp-text`, `--ccp-muted`,
`--ccp-accent`, `--ccp-accent-2`, `--ccp-accent-text`, `--ccp-input-bg`, `--ccp-gold`, `--ccp-derived`, `--ccp-online`,
`--ccp-affinity`, `--ccp-radius`, `--ccp-font`, `--ccp-font-headline`,
`--ccp-font-mono`.

## Desarrollo

```sh
npm ci
npm run type-check   # JSDoc con tsc estricto (checkJs), y las declaraciones .d.ts
npm test             # node --test
npm run test:browser -- ../dotrino-support/package.json   # en Chromium, con el Playwright de ese paquete
```

No hay build: se publica `src/` tal cual.

## Licencia

MIT
