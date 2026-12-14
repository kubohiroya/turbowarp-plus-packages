# README figures

One figure per package of the TurboWarp Plus family, in English and Japanese, to be
placed at the top of the package's `README.md` and `README.ja.md`. Upstream forks
(`scratch-*`) are excluded.

```bash
npm run readme-figures                  # every spec
npm run readme-figures -- bubble kvs    # only specs whose repo name contains a filter
```

Set `CHROME=<path to chrome-headless-shell>` when Playwright's own browser is not installed.
Output goes to `readme-figures/out/<repo>/figure.{en,ja}.png` (not committed), with
`readme-figures/out/index.html` showing all of them for review.

## Choosing the kind

Each package has `specs/<repo>.yaml`. Pick the first that applies:

1. **demo** — the package has a demo SB3 (an extension, a course, a work). The SB3 is
   opened in the Plus Editor, the green flag is clicked, and the figure shows the
   project's script next to the Stage result.
2. **editor** — the package adds something visible to the Plus Editor (a panel, a menu,
   a dialog, a pane). Open the editor, take the steps that make it appear, crop to it.
3. **page** — the package is an app, a site or a work published on GitHub Pages.
   Crop to the part of the page that shows what it does.
4. **concept** — nothing to photograph (libraries, contracts, build tools, test runtimes).
   Draw inputs → package → outputs.

## Cropping rule

Never the whole screen, the whole editor or the whole Stage when a part of it is enough.
Crop to the smallest area that still shows the feature: the script that uses the package,
the Stage region where its effect appears, the panel it adds. Two or three crops can be
placed side by side with a labelled arrow ("blocks → result", "menu → dialog").
A figure wider than about 1100 CSS pixels becomes unreadable when a README shrinks it,
so crops that would not fit side by side are stacked top to bottom instead.

## Spec reference

```yaml
kind: demo | editor | page | concept
alt:                       # required; used as the README image alt text
  en: One sentence saying what the figure shows
  ja: 図が示すものを一文で
title: { en: ..., ja: ... }  # optional, concept only; defaults to the repo name

# demo
project: https://.../sample.sb3

# page / editor
url: https://...            # or { en: ..., ja: ... }; editor defaults to the Plus Editor
viewport: [1440, 900]       # optional

steps:                      # optional; demo default is [flag, wait 3000]
  - flag: true              # click the green flag
  - category: Bubble        # select a block category (text or {en, ja})
  - click: { en: File, ja: ファイル }   # click visible text; exact: true to match exactly
  - clickSelector: "css selector"
  - press: Space            # keyboard key
  - type: "text"
  - wait: 1500
  - eval: "javascript in the page"
  - arrange: column         # stack the code area's scripts so none overlap (or row)

clip:                       # one or a list; demo default is [scripts, stage]
  - scripts                 # the scripts in the code area, trimmed to the blocks
  - stage                   # the whole Stage
  - stage: [x, y, w, h]     # part of the Stage, in 480x360 stage coordinates
  - palette                 # the block palette scrolled to the selected category
  - selector: "css"         # an element; pad: 8; nth: 0
  - text: { en: ..., ja: ... }   # the element containing this text; up: n parents; pad
  - rect: [x, y, w, h]      # viewport CSS pixels
arrows: [{ en: run, ja: 実行 }]  # labels between crops
captions: [{ en: ..., ja: ... }] # optional labels under each crop
layout: auto                # auto (default) | row | column; auto stacks the crops
                            # when side by side would exceed 1100 CSS px

# concept
concept:
  tagline: { en: ..., ja: ... }      # one sentence: what the package is for
  leftLabel: { en: INPUT, ja: 入力 }  # e.g. USED BY / 利用側, SOURCES / 入力元
  left: [{ en: ..., ja: ... }]       # 1-4 short items
  core: [{ en: ..., ja: ... }]       # 2-4 short items: what it does
  rightLabel: { en: OUTPUT, ja: 出力 }
  right: [{ en: ..., ja: ... }]      # 1-4 short items
  note: { en: ..., ja: ... }         # optional one line under the diagram
```

Quote any text that contains a comma: in a YAML flow map `{ en: a, b, ja: c }` the comma
starts a new key and cuts the text short. `npm test` rejects such specs.

Write the Japanese as natural Japanese, not a word-for-word translation; keep each item
to about 30 Japanese characters or 45 English characters.

## Placing the figures

`npm run readme-figures:rollout -- prepare [filter...]` places the generated figures in each
repository and opens one pull request per repository on the branch `docs/readme-figure`;
`status` lists those pull requests with their checks, and `merge` squash-merges the ones whose
checks passed. Run `npm run readme-figures` first: it writes the figures the rollout copies.

- The images go to `.github/readme/figure.en.png` and `figure.ja.png` in the repository.
  Many packages publish `assets/` and `docs/` to npm; `.github/` keeps the images out of the
  package. npm shows them anyway, because it resolves relative images against the GitHub
  repository.
- In `README.md` and `README.ja.md` the figure comes right after the `# ` title, the block icon
  and the language links, before the first paragraph. It is drawn at its CSS size (half the
  PNG's width), so it stays sharp and never wider than the figure was laid out.
- `README.ja.md` gets the Japanese figure. `README.md` gets the English one, unless its first
  paragraph is in Japanese (a repository with a Japanese README only).
- The figure sits between `<!-- readme-figure: ... -->` and `<!-- /readme-figure -->`. Running
  the rollout again replaces that block instead of adding another, so do not edit it by hand.
- A README change needs no release: GitHub shows the default branch, and npm picks the figure
  up with the next release of the package.
