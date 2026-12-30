# Putting the site online

The site is static files: the build of `client/`. It is published at **https://deckcut.app** on Cloudflare's free plan, as a Worker that only serves those files (`wrangler.jsonc`). Nothing else is needed for the games whose sources answer browsers. For the others there is the relay, a second small program at `https://relay.deckcut.app`, with its own page: [relay/DEPLOY.md](relay/DEPLOY.md).

Both use the Cloudflare account that holds the domain `deckcut.app`. Neither is reachable at the account's `workers.dev` name.

## Once

1. Sign in from the project's folder: `npx wrangler login`. Wrangler is Cloudflare's own tool; it opens a page of your browser that asks you to allow it.
2. For the relay: turn on **R2** in the dashboard and make its storage, as [relay/DEPLOY.md](relay/DEPLOY.md) says.

## Publish

From the project's folder:

```
npm run deploy:relay      # the relay, at relay.deckcut.app
npm run deploy:site       # builds the site and publishes it at deckcut.app
```

The first time, Cloudflare adds the two addresses to the domain by itself (a DNS record and a certificate for each); the site answers a minute or two later.

Each command names its own settings file. Do not run a bare `wrangler deploy` inside `relay/`: from there the tool picks up the site's settings.

The site learns the relay's address when it is built, from `client/.env.production`.

### Published again at every push, from GitHub (optional, later)

In the Cloudflare dashboard, open the Worker `deckcut`, connect it to this repository under its build settings, and set (the labels may differ a little):

- Build command: `npm ci --prefix client && npm run build --prefix client`
- Deploy command: `npx wrangler deploy --config wrangler.jsonc`
- Branch: `main`

A private repository works: Cloudflare asks GitHub for access to that repository only. The file `.nvmrc` asks for Node 26; if the build picks another version, add a build variable `NODE_VERSION` with the value `26`.

### The relay from the dashboard too (no commands)

1. In the dashboard open **R2**, turn it on, and create a bucket named `deckcut-relay`.
2. Create a second Worker from the same repository, with:
   - Project name: `deckcut-relay`
   - Root directory: `relay`
   - Build command: empty (the relay needs no packages)
   - Deploy command: `npx wrangler deploy --config wrangler.toml`
   - Branch: `main`

It is published at `relay.deckcut.app` and again at every push. The games' addresses it may fetch are in a file of the repository (`shared/relay/rules.generated.ts`): after adding a game, run `npm run relay:rules` and commit the result.

## Check after publishing

1. Open https://deckcut.app in a private window. The About window shows the version that is on line.
2. Choose a game that needs no relay (for example Magic: The Gathering), paste two lines, wait for the pictures, export a PDF.
3. Choose a game that needs the relay (for example Disney Lorcana) and do the same.
4. Open `https://relay.deckcut.app/?url=https%3A%2F%2Fexample.org%2Fa.png`: it must answer `host-not-allowed`.
5. Open `https://deckcut.app/robots.txt`, `/sitemap.xml` and `/LICENSE.txt`: each must show its own text, not the app.
6. Open `https://deckcut.app/no-such-page`: it must show the "This page does not exist" page, with status 404.

## For search engines and shared links

The page's head (`client/index.html`) carries the title, the description, the site's address, the picture shown when a link is shared (`client/public/og-image.png`, drawn by `node scripts/generate-brand-assets.mjs`) and a short description of the app for search engines. `robots.txt` and `sitemap.xml` are in `client/public/`. To see how the site does in Google's search, add the domain to Google Search Console (it is confirmed through the domain's DNS at Cloudflare) and hand it the sitemap's address.

Two settings of the domain live at Cloudflare, not in this repository: **Always Use HTTPS** is on, and a redirect rule sends `www.deckcut.app` to `https://deckcut.app` (with a placeholder DNS record for `www`, proxied, so that the rule can answer).

## A new version

Publish the site again. A tab that was open before may ask to reload: the app says so when it meets a part of itself that is no longer there. Projects are in each visitor's browser and are not touched by a new version.

After adding a game or changing a game's sources, publish the relay again too.

## What it costs

Nothing within Cloudflare's free plan: static files are served without a request limit of their own; the relay's limits are in [relay/DEPLOY.md](relay/DEPLOY.md). Check Cloudflare's current figures before publishing.

## To take it down

`npx wrangler delete --config wrangler.jsonc` removes the site; `npx wrangler delete --config relay/wrangler.toml` removes the relay.
