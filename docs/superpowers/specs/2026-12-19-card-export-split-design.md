# Export a page as PDF, and split the cards by type

## Why

Designers want one PDF per card type (privates, shares, trains, player
numbers), for example to print them on different card stock or to send only
the trains to a printer. Until #740 the app's Export menu had "Export this
component as a pdf document": it saved the page on screen with its URL
parameters, so the Cards page with its filter (`?hidePrivates=true&...`) gave
one card type per PDF. #740 removed the entry; the Export options panel that
replaced it cannot apply the card filters, and the full export writes every
card type into one `cards` PDF.

## Goals

1. **Export this page as PDF (app only).** Bring back a menu entry that saves
   the page on screen, with its URL parameters, as one PDF under a name the
   user picks.
2. **Split cards by type (full export).** An export option, off by default,
   that writes one cards PDF per card type instead of one for all.

## Non-goals

- No PNG entry for the current page (the logic supports it; not asked for).
- No change to the single card images (`card-private-1.png` etc.), Board18
  boxes, SVG export or print output. Snapshots must not change.
- No web version of goal 1: on the web, Print then Save as PDF does the same.
- No per-type selection (say "only trains"); it is all types split or none.

## Anti-goals

- The split must not change an export when the option is off: same files,
  same names, same sizes.
- The page export must not export a page of a different game than the one on
  screen, or a page that has no print layout.

## Approaches considered (split option)

- **A. Export option `exports.cards.split` (chosen).** Next to
  `exports.cards.bleed`: settable in the game file, as a switch in the Export
  options panel and as a CLI flag, resolved by `resolveExportOptions` with the
  usual precedence (built-in default, then the game file, then the user's
  choice). The CLI and the app agree. Costs the full export option surface.
- **B. A config setting `export.splitCards`** (like `export.allLayouts` in
  `config.schema.json`). Simpler and per user, but a game file cannot turn it
  on for its designer and the CLI needs a flag anyway. Rejected.

## Design

### 1. Export this page as PDF

How it works today: `planSingle` (`src/util/exportPlan.js`) already plans a
one-file export of `location.pathname + location.search`, and the export
service (`src/export/service.js`, `single: true`) asks for a file name with the
save dialog and writes one PDF. #740 (commit `4bf15e99`) removed only the menu
entries, their strings, a docs paragraph and the Electron e2e test.

- Add a menu entry to `src/components/export/ExportHost.jsx`, below the
  separator next to "Export options": "Export this page as a pdf document",
  icon `FileText`, key `c` (`KeyLabel`, also in `handleMenuKeyDown`).
  Electron only (`capability.electron`).
- It runs `exportFiles(planSingle(game, layers, location, "pdf", assets))` and
  tracks `trackEvent("exportPage", location, { media: "pdf" })`.
- It shows only on a print page of the loaded game: the URL is
  `/games/<loaded slug>/<page>` where page is one of `DOCS`
  (`src/export/select.js`) or an item page (`cards/:type/:index`,
  `charters/:index`, the single tile and token pages, see `routePatterns` in
  `src/routes.jsx`). Not on info, changes, history, problems, b18 or non-game
  pages. ExportHost exports the loaded game, so the slug of the URL must be
  the loaded game's slug.
- The query passed on is the page's own; any app-chrome parameters in it
  (`edit`, `config`, `section`, ...) are harmless in render mode but the
  builder checks that and drops them if they change the output.
- Strings in `src/locales/{en,de,zh}.json` (`export.pagePdf`).

### 2. Split cards by type

- **Option:** `exports.cards.split`, boolean, default `false`, in
  `src/schemas/game.schema.json` (description key
  `schema.game.exports.cards.split`, text in `schema.{en,de,zh}.json`), then
  `make`.
- **Resolve:** `cleanOptions`/`DEFAULTS` in `src/export/options.js` take
  `cards.split` (a boolean, only `true`/`false` are kept), merged like
  `cards.bleed`.
- **Plan:** `documents(game, config, data, { cardBleed, cardSplit })`
  (`src/export/documents.js`). With `cardSplit`, the cards sheet becomes one
  document per type that has cards, in the order privates, shares, trains,
  numbers:
  - query: the sheet's query plus the `hide*` parameters of the other three
    types (`hidePrivates`, `hideShares`, `hideTrains`, `hideNumbers`, value
    `"true"`, as `CardsPage` reads them);
  - id `cards:<layout>:<type>`, kind `cards` (so `docs: ["cards"]` still
    selects them);
  - basename: the unsplit sheet's basename plus `-<type>` (`privates`,
    `shares`, `trains`, `numbers`). In the app (`plainSheetNames`) that is
    `cards-trains`, or `cards-<layout>-trains` with every layout; the CLI
    always names the sheet with its layout, so it is `cards-<layout>-trains`.
    (Builder-check call: each surface stays consistent with its own unsplit
    name.)
  - A type has cards when the Cards page would draw at least one card of it:
    privates in the game; shares of the (overridden) companies; trains with a
    `print` or `quantity` count, or company trains on cards
    (`cardCompanyTrains`); number cards for the players. A type with none gets
    no document.
  - Without `cardSplit` the list is unchanged.
- **Callers:** `planExport` (`src/util/exportPlan.js`) and the CLI
  (`src/cli/exportCommand.js`) pass `options.cards.split` on, as they pass
  `options.cards.bleed`.
- **CLI:** `--split-cards` and `--no-split-cards` (both, so the game file's
  value can be turned off).
- **Panel:** a switch "Split cards by type" in `ExportOptions.jsx`, shown when
  PDF is one of the formats and cards are one of the docs; starts as the
  resolved option, Reset brings it back. Strings in `en`, `de`, `zh`.
- **Docs:** `src/docs/games/exports.*.md`, `src/docs/output/pdf.*.md`,
  `src/cli/README.md`, `DEVELOPMENT.md` (all three languages for the docs).
- **Fixture:** `exports.cards.split` is not set in `18Test.json` (it would
  change the default export the e2e and export tests assert); the tests set
  it.

## Tests

- `src/export/options.test.js`: default false, game value, user wins, invalid
  values dropped.
- `src/export/documents.test.js`: off gives the same list as today; on gives
  the four documents with the right query, ids and names; all layouts; a game
  without privates gets no privates document.
- `src/util/exportPlan.test.js` and the CLI option tests: the option reaches
  `documents`.
- `src/cli/validate.test.js`: valid and invalid `exports.cards.split`.
- Component test: the "Export this page" entry shows on a print page of the
  loaded game, not on info or another game's page, and calls `window.api.export`
  with the single-page request (query kept).
- `e2e/electron.spec.js`: restore the removed "saves the page as a pdf under the
  chosen name" test, on `#/games/18Test/cards?hidePrivates=true&...`.
- CLI e2e: an export with `--split-cards` writes the per-type PDFs.
- Full CI run plus `E2E_ELECTRON=1 pnpm test:export` (electron and export code
  change).

## Left to the builder

- Exact strings and doc wording (repo's neutral voice, informal "du" in
  German).
- Where the "has cards" checks live (reuse what `documents.js` already
  computes for the single card images, moved above the sheet if needed).
- Whether the hidden types' parameters or the shown type's parameter go in the
  query, as long as the Cards page draws only that type.
