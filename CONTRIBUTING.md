# Contributing to Deckcut

Thanks for taking the time. Bug reports, fixes and new games are all welcome.

## Before you start

- For a bug, open an issue with the steps to reproduce it, the browser, and the game.
- For a larger change, open an issue first so the approach can be agreed before you write it.
- Security problems go through a private report, not an issue: see [SECURITY.md](SECURITY.md).

## Setup

Node.js 26 (see `.nvmrc`) and npm.

```bash
npm install
npm install --prefix client
npm install --prefix server
npm run dev          # http://localhost:5173
```

## Checks

Run these before opening a pull request; CI runs the same.

```bash
npm run lint --prefix client
npx tsc -b                          # from client/
npm run test --prefix client        # unit tests
npm run test:e2e --prefix client    # end-to-end, needs the dev server running
```

## Code

- TypeScript, React function components, no new dependencies without a reason.
- Match the file you are in. Do not reformat or rename code you are not changing.
- Comments are rare: write one only for what the code cannot say, such as why something is done, an outside constraint, or an invariant that is easy to break. One line where possible.
- Interface text is in English and names no specific game outside the game modules.
- A fix comes with a test that fails without it.

## Adding a game

Each game is a module under `client/src/games/<id>/` that implements the contract in `client/src/games/types.ts` and is registered in `client/src/games/registry.ts`. Nothing outside `games/` may know which game it is dealing with; `games/guard.test.ts` enforces that.

1. Read `games/types.ts` and one existing module of a similar kind (a catalogue fetched in one file, or searched online).
2. Check the source's terms before using it, and record what it asks for in the module's description.
3. Write your own test fixtures; do not commit pages or data copied from a source.
4. Run the conformance tests in `games/conformance/` against the module.
5. If the source cannot be fetched from a browser, declare what the relay may fetch in the module, then run `npm run relay:rules` and commit the generated file.

## Commits and pull requests

Small commits with a short message that says what changed. One topic per pull request.

## Licence

By contributing you agree that your work is released under the [GNU Affero General Public License v3.0](LICENSE) or later, the licence of the project.
