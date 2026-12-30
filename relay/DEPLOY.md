# Putting the relay online

The relay is one small program that fetches card pictures and card data for the app from the few sources that do not answer browsers. It runs on Cloudflare's free plan. The addresses it may fetch are in `shared/relay/rules.generated.ts`, written from the games' own declarations; it refuses everything else.

What needs it: One Piece, Disney Lorcana, Riftbound, Sorcery: Contested Realm and Yu-Gi-Oh! pictures, and deck links from two sites (Altered, Yu-Gi-Oh!). The other games never use it. The rules of a game are in the file only once the game is part of the app: publish the relay again after a game is added.

## Try it on this computer first (no account)

```
npm run relay:local
```

It answers at `http://localhost:5275/?url=<the address of a picture, encoded>`. It is the same program with its storage in memory. It reads the rules when it starts: after `npm run relay:rules`, stop it and start it again. (The development server, which stands in for the relay at `/api/relay`, starts again by itself when the rules change.)

## Once: the account

1. Use the Cloudflare account that holds the site's domain (`deckcut.app`). The relay is published at `relay.deckcut.app`, an address of that domain: the account's `workers.dev` name is not used and stays out of sight.
2. In the dashboard, open **R2** and turn it on. It may ask for a payment method; the free amounts below stay free. Without R2 the relay cannot serve Yu-Gi-Oh! pictures at all (their terms ask that each is fetched once and kept) and keeps nothing for the others.
3. Sign in from the project's folder: `npx wrangler login`. (Wrangler is Cloudflare's own tool; it opens a page of your browser that asks you to allow it.)
4. Make the storage: `npx wrangler r2 bucket create deckcut-relay`

## Publish, and publish again after a change

1. `relay/wrangler.toml` already names the site in `APP_ORIGINS` (`https://deckcut.app`, without a slash at the end) and the relay's own address (`relay.deckcut.app`). Pages of other sites are refused. Change both there if the site moves.
2. From the project's folder: `npm run deploy:relay`. It writes the games' addresses (`npm run relay:rules`; usually nothing changes) and publishes the relay with its own settings file. Do not run a bare `wrangler deploy` in `relay/`: from there the tool picks up the site's settings instead.
3. The site learns the relay's address when it is built, from `client/.env.production` (`VITE_RELAY_URL=https://relay.deckcut.app/?url=`). Change it there if the relay moves, and publish the site again.

To check: open `<the relay's address>/?url=https%3A%2F%2Fexample.org%2Fa.png`. It must answer `host-not-allowed`. Then open the same with a card picture's address from a source in the rules: the picture must appear, and a second time its answer has the header `X-Relay-Cache: HIT`.

To stop it: `npx wrangler delete --config relay/wrangler.toml` from the project's folder.

## What it costs

Nothing, within the free plan (figures from Cloudflare's documentation, December 2026; check them before you publish):

| | Free | The relay |
|---|---|---|
| Requests | 100,000 a day | one for each picture or file a browser does not have yet |
| Working time | 10 ms of processor time a request | measured on a desktop computer with Node: about 1.5 ms for a new 300 KB picture, about 5 ms for the largest data file (2.7 MB), less for what is kept already; not measured at Cloudflare |
| R2 storage | 10 GB | about 6 GB if every picture of One Piece, Disney Lorcana and Yu-Gi-Oh! were ever asked for, in every size, and about 4 GB more for Sorcery: Contested Realm |
| R2 writes | 1 million a month | one for each new picture, one more a month where the source allows only a month |
| R2 reads | 10 million a month | about three a request at most, so within the free amount even at 100,000 requests a day |

A deck of 60 cards has 15 to 45 different cards, so opening it for the first time takes about:

| Game | Requests |
|---|---|
| One Piece | 15 to 25 pictures, and 4 data files once a day |
| Disney Lorcana | 15 to 20 pictures, and as many small ones when the picture window is opened |
| Sorcery: Contested Realm | about 45 pictures, a small one for each printing shown in the picture window, and the card list once a week |
| Yu-Gi-Oh! | about 35 pictures and 35 small ones |

Opened again, it takes none: the browser has them. At 70 requests a deck, 100,000 requests are about 1,400 decks opened for the first time each day. When the day's requests are used up, Cloudflare answers with an error until midnight UTC; it does not charge. If you gave a payment method, R2 is the only part that could be, and only above its free amounts: set a billing notification in the dashboard.

## What limits misuse

- Only addresses that match a rule as a whole; the address fetched is put together again from the checked parts. A redirect is followed only to an address that also matches.
- Where a host has anybody's files (Sorcery: Contested Realm's pictures are in a public Google folder), the rule also lists the files it may fetch, one by one: every other file there is refused.
- Only pages of the sites in `APP_ORIGINS`. A program that is not a browser can pretend to be one; the points below hold for it too.
- 300 requests a minute from one address, in each of Cloudflare's locations (`limit` in `wrangler.toml`). If Cloudflare does not offer this on the free plan, `wrangler deploy` says so: delete the `[[ratelimits]]` part, and each running copy of the relay counts for itself, which is weaker.
- One copy of each picture is kept, and only of pictures that exist, so the storage cannot be filled with anything else.
- A source that answers 403 or 429 is not asked again for an hour.
- Someone with many addresses can still use up a day's 100,000 requests. The app then goes without these pictures until midnight UTC.

A `workers.dev` address has no use of Cloudflare's short-time cache. That only means that deck links and missing pictures are asked for again each time. A domain of your own removes this; nothing in the program changes.
