# Server API Routes

## What the server is for

No game needs the server for its cards. The browser talks to each game's
catalogue directly (`client/src/games`: Scryfall through
`client/src/data/scryfall`, TCGdex through `client/src/games/pokemon`):
list resolution, search, prints and sets, each with its own pacing, retries
and IndexedDB cache. Card pictures load straight from the catalogues' hosts,
and the built-in card backs are static files of the client
(`client/public/cardbacks`).

The server is optional. When it is reachable (Electron, the dev proxy, or a
configured `VITE_API_BASE`), the client also offers:

| Feature | Routes |
|---------|--------|
| MPC Autofill search and images | `/api/mpcfill/*`, `/api/cards/images/mpc` |
| Deck import from an Archidekt or Moxfield link | `/api/archidekt/*`, `/api/moxfield/*` |
| Share Project | `/api/share` |
| Images from hosts that block cross-origin reads | `/api/cards/images/proxy` |
| Pictures and card data of the sources that do not answer browsers, when no public relay is configured | `/api/relay` |

The client learns whether a server is there once at startup with
`GET /api/health` (see `client/src/store/serverStatus.ts`).

## Who can reach it

| Variable | Meaning |
|----------|---------|
| `HOST` | Address to listen on. Default `127.0.0.1`: this computer only. The docker image sets `0.0.0.0` |
| `PORT` | Default `3001` |
| `APP_ORIGINS` | Origins of other sites whose pages may read the answers, separated by commas. The dev client and the desktop app are always accepted |

---

## GET `/api/health`

Returns `{ ok: true, service: "deckcut" }`. The client checks the body, so a
static host that answers every path with `index.html` is not taken for a server.

---

## relayRouter (`/api/relay`)

### GET `/?url=<address, encoded>`

The same relay as the public one (`shared/relay/relay.ts`, see `relay/DEPLOY.md`),
standing in for it on a person's own computer. It fetches only addresses that a
rule of `shared/relay/rules.generated.ts` describes as a whole, and refuses
everything else before it asks anyone. The rules are declared by the games' own
modules and written there by `npm run relay:rules`; without such a game the
file is empty and every address is refused.

- Answers are kept in `server/data/relay`: for good where a source asks to be
  asked once, otherwise for as long as its rule says
- 600 requests a minute, 4 at a time to one host; a host that answers 403 or
  429 is left alone for an hour
- With `APP_ORIGINS` set, only pages of those sites may use it

The client asks here when `VITE_RELAY_URL` is not set
(`client/src/games/availability.ts`).

---

## imageRouter (`/api/cards/images/`)

### GET `/proxy`

Caches and serves images from hosts that do not allow cross-origin reads, so
canvas and WebGL can use them. Scryfall and TCGdex images never come here: the
client decides per URL in `client/src/helpers/imageUrl.ts`.

- Fetches only `http` and `https` addresses that resolve to public ones, on every
  redirect too, and never through an HTTP proxy
- Disk cache with LRU eviction (12 GB max)
- 10 concurrent outbound fetches, 2 attempts with backoff
- One-year browser cache headers

### GET `/mpc`

Downloads MPC Autofill images from Google Drive (several URL forms, then the
MPC Autofill CDN) and caches them. `size` is `small`, `large` or `full` (default). Used through `getMpcImageUrl()` in
`client/src/helpers/mpc.ts`.
