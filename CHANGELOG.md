# Changelog

## Since 0.1.0

- Project files: "Save to File" writes the open project, with its settings, cards, your own pictures and card backs, to one `.deckcut` file (a zip of up to 4 GB); "Open File…", or the file dropped on the page, adds it as a new project in any browser.
- An anonymous visit count without cookies (GoatCounter), a link for a donation and one to the author's other tools.
- The Deckcut card back is the default of new projects, and the "Rose" one is not included any more; a browser that has it stored keeps it.
- A second import waits for the one that is running instead of replacing it.
- "Apply to All" in the card editor, and a card's bleed settings, change the open project only; they used to reach the cards of every project.
- Undo of a deleted card brings its back with it; undo and redo of an import keep a two-faced card's second face.
- A picture still shown by another card is never deleted with a copy of it.
- Adjusted cards keep their darkening in the PDF, and sharpening in the picture archive matches the page.
- "Disable for Export" for the holo effect is honoured.
- Page cut guides have the same thickness on every shared edge.
- Picture archive in sheet order, with a shared card back saved once.
- One view at a time in a narrow desktop window; long tab names end with an ellipsis.
- Addresses that do not exist answer 404.
- The local server listens on this computer only and fetches public addresses only.
- From this version on, Deckcut is released under the GNU Affero General Public License v3.0 or later.

## [0.1.0] Deckcut, first release (2026-12-29)

What Deckcut adds to the revision of Proxxied it was forked from:

- Works in the browser alone: no server is needed for the games whose sources answer browsers; a small relay serves the others.
- Games chosen by project, each a module of its own: Altered, Disney Lorcana, Flesh and Blood, Magic: The Gathering, One Piece Card Game, Pokémon, Riftbound, Sorcery: Contested Realm, Star Wars: Unlimited, Yu-Gi-Oh!, and "My own game" for a person's own pictures. Interface text names no game where it is meant for all.
- Card size as a project setting, with presets and custom sizes.
- PDF export with one picture per card, a lossless option, no page-size limit on resolution, and a sharper resampling filter.
- Two-sided printing with a guided calibration and printer profiles.
- Bleed types: extend the edge, mirror, soft mirror, solid colour; per card and for the project.
- Transparent areas of uploaded pictures kept in print; cleaner corners and edges for pictures with see-through corners or soft edges.
- Clearer messages after an import: what was not found, what waits for a choice, which printing was replaced.

## Proxxied, before the fork

## [1.0.0] - 2026-02-22

### Changes

- 22844974 fix: align guides (#182)
- 4e2661c1 feat: upload library, release:major
- 0a755a11 fix: export enhancement effect to pdf (#178)
- abcb1eb1 fix: colorpicker going null on some cases
- 3412c7c6 added tips for silouhette registration marks
- a68cb900 fix: resolve failing unit tests (#166)
- 99b722ee fix: replace back art and update release to tagged only (#164)
- 44bdd528 feat: set filter and adjust card back preview  (#162)
- 5c6e74a8 chore: bump version to 0.0.2 (#160)
- 6638f326 fix: have release automation just run on serate branch, will need manual PRs/merge (#159)
- 4ae0eace feat: add Silhouette Cameo print & cut support (#153)
- 94d3a619 fix: cards with built in bleed had double trim applied (#156)
- 4d1ecb8c fix: improve import language settings (#154)
- 42f3f02f feat: auto detect built in bleed (#152)
- f54384c1 feat: export displayed (#150)
- 06ac5a11 fix: print population, dfc linking, search reliability (#149)
- 86e1f1cc fix: mixed content (#146)
- c8c0e9ac fix: correctly trim bleed for cards with built in bleed on export (#145)
- 7f91c137 fix: bleed generation uses built in bleed for pdf (#141)
- 58313a3e fix: cut guide and darken pixels settings for PDF export (#139)
- a471af59 fix: dfc card back replaces correctly after replacing error card (#135)
- d00b5364 fix: make blank cardback load correctly (#134)
- c41014a5 fix: update prerender to not include localhost in output (#133)
- c6390163 feat: add SEO improvements for better Google indexing (#131)
- 323ca7cb fix: make sure editor sliders are visible (#130)
- 13da1923 table migrations
- 620a20f5 minor fix to create cardback folder if it does not exist
- 14e645c6 Fix/cleanup bundle (#127)
- e1dd1c35 feat: add project switch/sharing, unifiy import infra, plus more (#126)
- 4804a92c feat: back face specific offset (#122)## [0.1.0] - 2026-02-08

### Changes

- 44bdd528 feat: set filter and adjust card back preview  (#162)
- 5c6e74a8 chore: bump version to 0.0.2 (#160)
- 6638f326 fix: have release automation just run on serate branch, will need manual PRs/merge (#159)
- 4ae0eace feat: add Silhouette Cameo print & cut support (#153)
- 94d3a619 fix: cards with built in bleed had double trim applied (#156)
- 4d1ecb8c fix: improve import language settings (#154)
- 42f3f02f feat: auto detect built in bleed (#152)
- f54384c1 feat: export displayed (#150)
- 06ac5a11 fix: print population, dfc linking, search reliability (#149)
- 86e1f1cc fix: mixed content (#146)
- c8c0e9ac fix: correctly trim bleed for cards with built in bleed on export (#145)
- 7f91c137 fix: bleed generation uses built in bleed for pdf (#141)
- 58313a3e fix: cut guide and darken pixels settings for PDF export (#139)
- a471af59 fix: dfc card back replaces correctly after replacing error card (#135)
- d00b5364 fix: make blank cardback load correctly (#134)
- c41014a5 fix: update prerender to not include localhost in output (#133)
- c6390163 feat: add SEO improvements for better Google indexing (#131)
- 323ca7cb fix: make sure editor sliders are visible (#130)
- 13da1923 table migrations
- 620a20f5 minor fix to create cardback folder if it does not exist
- 14e645c6 Fix/cleanup bundle (#127)
- e1dd1c35 feat: add project switch/sharing, unifiy import infra, plus more (#126)
- 4804a92c feat: back face specific offset (#122)
- a88fb73d fix: Correct brightness scaling (#120)
- ea75dafb fix: artwork modal fixes and UI/UX improvments
- 8475351d fix: improve DFC handling with custom cards
- 9180484c feat: improve token support to enable token import, search, and replace
- abbf9b7e feat: Add automatic token import linked from cards
- e484b31c fix: add back source grouping
- 95bb7971 fix: filter bar settings stay the same when navigating between cards# Changelog

## [0.0.2] - 2026-02-07

### Changes

- 6638f326 fix: have release automation just run on serate branch, will need manual PRs/merge (#159)
- 4ae0eace feat: add Silhouette Cameo print & cut support (#153)
- 94d3a619 fix: cards with built in bleed had double trim applied (#156)
- 4d1ecb8c fix: improve import language settings (#154)
- 42f3f02f feat: auto detect built in bleed (#152)
- f54384c1 feat: export displayed (#150)
- 06ac5a11 fix: print population, dfc linking, search reliability (#149)
- 86e1f1cc fix: mixed content (#146)
- c8c0e9ac fix: correctly trim bleed for cards with built in bleed on export (#145)
- 7f91c137 fix: bleed generation uses built in bleed for pdf (#141)
- 58313a3e fix: cut guide and darken pixels settings for PDF export (#139)
- a471af59 fix: dfc card back replaces correctly after replacing error card (#135)
- d00b5364 fix: make blank cardback load correctly (#134)
- c41014a5 fix: update prerender to not include localhost in output (#133)
- c6390163 feat: add SEO improvements for better Google indexing (#131)
- 323ca7cb fix: make sure editor sliders are visible (#130)
- 13da1923 table migrations
- 620a20f5 minor fix to create cardback folder if it does not exist
- 14e645c6 Fix/cleanup bundle (#127)
- e1dd1c35 feat: add project switch/sharing, unifiy import infra, plus more (#126)
- 4804a92c feat: back face specific offset (#122)
- a88fb73d fix: Correct brightness scaling (#120)
- ea75dafb fix: artwork modal fixes and UI/UX improvments
- 8475351d fix: improve DFC handling with custom cards
- 9180484c feat: improve token support to enable token import, search, and replace
- abbf9b7e feat: Add automatic token import linked from cards
- e484b31c fix: add back source grouping
- 95bb7971 fix: filter bar settings stay the same when navigating between cards
- e37454d3 fix: make sure search uses selected art source
- 7bab0b99 fix: have release automation make a separate branch and pr instead of direct to main