<div align="center">

<img src="client/public/logo.svg" width="88" height="88" alt="">

# Deckcut

**Print-ready card sheets for any game.<br>Paste a list or drop your pictures. Print, cut, play.**

<a href="https://deckcut.app/"><img src="https://img.shields.io/badge/Open%20the%20app-f2542d?style=for-the-badge" alt="Open the app"></a>

<a href="https://github.com/R0adRunn3r/deckcut/actions/workflows/ci.yml"><img src="https://github.com/R0adRunn3r/deckcut/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-555" alt="License: AGPL-3.0"></a>
<img src="https://img.shields.io/badge/runs-in%20your%20browser-555" alt="Runs in your browser">
<img src="https://img.shields.io/badge/account-none-555" alt="No account">
<a href="https://ko-fi.com/r0adrunn3r"><img src="https://img.shields.io/badge/Tip-555?logo=kofi&logoColor=white" alt="Tip on Ko-fi"></a>

[Why Deckcut](#why-deckcut) | [New since the fork](#new-since-the-fork) | [Features](#features) | [Roadmap](#roadmap) | [Getting started](#getting-started) | [How it works](#how-it-works)

<sub>More tools at [punktomato.com](https://punktomato.com/)</sub>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark.webp">
  <img src="docs/images/editor-light.webp" alt="Deckcut with a sheet of nine cards of a prototype game: the game and card size on the left, the sheet with cut guides in the middle, paper and bleed settings on the right">
</picture>

Deckcut lays out game cards on sheets of paper and exports a PDF made for printing and cutting at home. Paste a card list and it finds the cards, with every printing to choose from. Or drop your own pictures, and each becomes a card. Size, bleed and cut guides are taken care of.

Everything runs in the browser. There is no account and nothing is uploaded: your projects and pictures stay on your computer.

Use it to playtest a deck before you buy it, to try cards you do not own yet, or to print the prototype of a game you are designing.

## Why Deckcut

Deckcut starts from [Proxxied](https://github.com/kclipsto/proxxied-issues), an open-source card printing tool by Kaiser Clipston and its contributors that many players came to rely on. In 2026 Proxxied continued as a closed-source service, and the open project stopped at its last MIT-licensed revision.

Deckcut picks up from that revision so that the community keeps a tool that is:

- **Free.** No account, no subscription, no feature held back.
- **Open, and staying open.** All of the source is here, for anyone to read, run and improve. The licence asks the same of every version made from it.
- **Local first.** Projects and pictures live in your browser. There is no service to sign up for and none that can be switched off.
- **Shaped by the people who use it.** What gets built next comes from what players and designers ask for. If something is missing, [say so](#contributing).

We are grateful to Proxxied's authors: without their work this project would not exist. Deckcut is an independent fork. It is not affiliated with proxxied.com or with the publisher of any game.

## New since the fork

What Deckcut has added to the revision of Proxxied it started from:

- **It works in the browser alone.** No server is needed. A small [relay](relay/DEPLOY.md) helps only with the few sources that do not answer browsers.
- **Games as modules.** Ten games, eight of them new, each behind one contract, plus "My own game". The interface names no game where it speaks to everyone.
- **Card size as a project setting**, with presets and custom sizes.
- **A new PDF export:** one picture per card, a lossless option, no limit from the page size on resolution, a sharper resizing filter.
- **Two-sided printing with a guided calibration** and printer profiles.
- **Bleed types:** extend, mirror, soft mirror and solid colour, per project and per card.
- **Transparency** of uploaded pictures kept in print, and cleaner corners and edges.
- **Project files:** a project and your own pictures saved to one `.deckcut` file, as a backup or to open on another computer.
- **Safer projects:** actions stay within the open project, undo brings back a card with its back, and a picture another card still shows is never deleted.
- **Clearer imports**, a picture archive in sheet order and a layout for narrow windows.
- **Cleanup and bug fixes** across the app: a tidier codebase, a hardened local server, and many defects fixed in card data, export and page guides. The full list is in the [changelog](CHANGELOG.md).

## Features

### Cards from a list

Paste a list, or a deck link where the game has one, and the cards are found for you.

| Game | Card data and pictures from |
|---|---|
| Altered | Equinox card archive; deck links from Altered-DB |
| Disney Lorcana | Lorcast; deck links from Dreamborn |
| Flesh and Blood | FaBrary and the community's `flesh-and-blood-cards` data |
| Magic: The Gathering | Scryfall |
| One Piece Card Game | OPTCG API |
| Pokémon | TCGdex |
| Riftbound | RiftCodex |
| Sorcery: Contested Realm | the official card API and Erik's Curiosa |
| Star Wars: Unlimited | SWUAPI and the publisher's card gallery |
| Yu-Gi-Oh! | YGOPRODeck, deck links included |

- **Every printing to choose from.** Click a card to see its printings and pick the one you want, for one card or for all its copies.
- **Lists are read as each game writes them:** set codes, collector numbers, languages, and the formats the deck sites export.
- **Clear answers after an import:** what was not found, which names were read with a typo corrected, what waits for you to choose.
- A project can mix cards of several games with your own pictures.

### Your own game

Upload, drop or paste your pictures and each one becomes a card. This is a first-class way to use Deckcut, not an afterthought: it is how you print the prototype of a game that does not exist yet.

- Any card size, with or without bleed in your files. Pictures that already have bleed are recognised.
- Transparent areas stay transparent in print, for tokens and shaped pieces.

### Sheets that cut cleanly

- **Card sizes** as a project setting: Standard (63 × 88 mm), Poker, Japanese (59 × 86 mm), Bridge, American, European, the mini sizes, Tarot, Square, or your own.
- **Bleed generated for you**, four ways: extend the edge, mirror, soft mirror or a solid colour. For the whole project or card by card.
- **Cut guides** at the corners of each card and across the page, with the colour, length and placement you choose. Registration marks for Silhouette cutting machines, and a cutting template to go with the sheet.
- **Paper** from A4 and Letter up to A1, or a custom size. Columns, rows and spacing are yours to set.

<div align="center">
<img src="docs/images/sheet.webp" width="420" alt="An exported A4 sheet: nine cards with bleed around each one, corner guides and cut lines across the page">
</div>

### Two-sided printing

Every printer shifts the second side a little. Deckcut measures yours once and corrects the backs in every export.

- **A guided set-up in seven steps**, about ten minutes: print a test sheet, hold it against the light and tell Deckcut where the marks land. No ruler and no maths.
- **Printer profiles** are saved, one for each printer and paper, and can be shared as files.
- The card back you choose for the project, or a different back for single cards. Two-faced cards get their second face.

<img src="docs/images/two-sided.webp" alt="The two-sided set-up at its third step: the test sheet to download and the three settings to choose in the print dialog">

### Export

- **PDF at exact size**, from 300 to 4400 DPI (900 by default), as high-quality JPEG or lossless. Each card is one picture in the file, so cut lines stay sharp and file size stays reasonable.
- Pictures are resized by the app's own filter: sharp, with no halos around text.
- **Card pictures** as a ZIP or as single files, in sheet order. The card list as text, to paste back later.

### Adjustments

Brightness, contrast, saturation, sharpness and noise reduction for each card, with a print-colour preview. Near-black pixels can be darkened so that borders and text print as black, for the whole project or for one card.

### Everyday use

- Several projects, kept in the browser. Undo and redo, with a history to go back through.
- **Project files:** save a project, with your own pictures and card backs, to one `.deckcut` file, and open it in another browser or on another computer. Pictures from a game's source are not in the file: they are fetched again.
- Drag cards to reorder them, sort and filter them, find one by name.
- Light and dark theme. A layout for phones and narrow windows.

## Roadmap

In rough order. It changes with what people ask for.

**Next**

- **More cutting machines**, Cricut first. This one needs people who own a machine and can try a sheet: [get in touch](#contributing).
- **Real print resolution, at a glance:** for each card, the DPI it will print at.
- **More control over the page:** separate horizontal and vertical spacing, empty slots, a page filled with copies, page labels, exporting a range of pages.

**Later**

- **AI upscaling in the browser**, on your own graphics card, for pictures too small to print well.
- **More than cards:** tokens, tiles and boards, with their own sizes and shapes, for board-game prototypes.
- **More languages**, and offline use as an installed app.
- **Built-in help** and a guide for the first visit.
- **More games**, as people ask for them.

**Not planned:** accounts, a deck builder, social features, ads.

## Getting started

### Online

Open **https://deckcut.app/** in a current Chrome, Edge or Firefox.

### On your computer

You need [Node.js](https://nodejs.org/) 26 (see `.nvmrc`) and npm.

```bash
npm install
npm install --prefix client
npm install --prefix server
```

```bash
npm run dev
```

Then open http://localhost:5173.

The browser keeps projects per address: those made on `localhost` do not show up on the website.

To build the site as static files, run `npm run build --prefix client`; the output is in `client/dist`. To publish your own copy, see [DEPLOY.md](DEPLOY.md).

## Printing tips

- In the print dialog choose **Actual size** or **100%**, never "Fit to page".
- Print with bleed and cut on the guides: a cut that is slightly off still leaves no white edge.
- Printing two-sided? Do the set-up once for each printer and paper. It is the difference between backs that are a few millimetres off and backs that line up.
- For playtesting, plain paper in a sleeve in front of a real card is enough. For cards that stand on their own, use 250 to 300 g/m² cardstock.

## How it works

A game is a module. Each one knows how to read a card list, where to find the cards and their printings, and what size its cards are. Everything else is shared: the project, the sheet, the bleed, the export.

```mermaid
flowchart LR
  L["Card list<br>or your pictures"] --> G["Game module<br>cards and printings"]
  S["Card sources"] --> G
  R["Relay<br>for sources that<br>block browsers"] -.-> G
  G --> P["Project<br>in the browser"]
  P --> V["Sheet preview<br>WebGL"]
  P --> X["Export worker<br>bleed, layout, PDF"]
```

Pictures are prepared and the PDF is written in Web Workers, so the page stays responsive. Bleed and adjustments are computed on the graphics card.

**Stack:** TypeScript, React 19, Vite, Tailwind CSS and Flowbite, PixiJS (sheet preview), WebGL 2 (bleed and adjustments), pdf-lib (PDF), Dexie (IndexedDB), Zustand, Vitest and Playwright.

```
client/            the web app
  src/games/       one module per game, behind one contract (types.ts)
  src/helpers/     picture preparation, bleed, page layout, PDF export
  src/components/  screens and panels
  src/store/       projects and settings
relay/             the relay, a Cloudflare Worker
shared/            types and the relay's rules, used by client, relay and server
server/            local helper for development and the desktop build
electron/          desktop app inherited from Proxxied, not released yet
```

Nothing outside `client/src/games` may know which game it is dealing with, and a test enforces it. That is what keeps adding a game a matter of writing one module.

```bash
npm run lint --prefix client        # ESLint
npm run test --prefix client        # unit tests (Vitest)
npm run test:e2e --prefix client    # end-to-end tests (Playwright), with the dev server running
```

## Card pictures and data

Deckcut hosts no card pictures. Each game's cards are read from a public source named in the app, beside the pictures and in the About window, with the notices each source and publisher asks for. Cards and their pictures belong to their publishers.

Deckcut is for personal playtesting and prototyping. Do not sell what you print, and do not use printed copies in sanctioned play.

## Privacy

Projects and pictures stay in your browser. The published site counts visits anonymously with [GoatCounter](https://www.goatcounter.com): no cookies, nothing that identifies a person.

## Credits

- **[Proxxied](https://github.com/kclipsto/proxxied-issues)** by Kaiser Clipston and its contributors: the project Deckcut is forked from, at commit `21c82939` of 28 February 2026.
- **[proxy-print](https://github.com/alex-taxiera/proxy-print)** by alex-taxiera, which inspired Proxxied.
- **Card data and pictures:** [Scryfall](https://scryfall.com/), [TCGdex](https://tcgdex.dev/), [Lorcast](https://lorcast.com/), [FaBrary](https://fabrary.net/) and [flesh-and-blood-cards](https://github.com/the-fab-cube/flesh-and-blood-cards), [OPTCG API](https://optcgapi.com/), RiftCodex, [YGOPRODeck](https://ygoprodeck.com/), [SWUAPI](https://swuapi.com/), the Equinox card archive and Altered-DB, the Sorcery card API and Erik's Curiosa. Thank you to the people who keep them.
- **Libraries:** React, PixiJS, pdf-lib, Dexie, Zustand, Flowbite, Tailwind CSS, JSZip and dnd kit.

## Contributing

Found a bug, miss a feature, or play a game that is not here yet? [Open an issue](https://github.com/R0adRunn3r/deckcut/issues/new/choose): there is a short form for each. Pull requests are welcome too. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the checks and how a game module is made. Security problems go through a [private report](SECURITY.md).

If Deckcut saved you time, you can [buy me a coffee](https://ko-fi.com/r0adrunn3r).

## License

Copyright © 2026 the Deckcut contributors. Deckcut is free software under the [GNU Affero General Public License v3.0](LICENSE) or later: you can use, study, change and share it. If you distribute it, or run a modified version as a website, you must offer its source code under the same licence. The licence does not cover the cards and sheets you make with it.

The part inherited from Proxxied keeps its original MIT licence.
