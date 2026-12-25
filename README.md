# TurboWarp Plus

Release guide: [family updates through dashboard publication (Japanese)](docs/release-executor.md).

Automation: [scripts and AI (Japanese)](docs/release-automation.ja.md).

Runnable samples: [distribution standard and demo plans for all extensions (Japanese)](docs/sample-projects/plan.ja.md).

Data & Documents: [projecting internal structure for iteration and document trees, a design proposal (Japanese)](docs/data-projection.ja.md).

Editor architecture: [structure, responsibilities and license split of TurboWarp-Plus-Editor (Japanese)](docs/editor-architecture.ja.md).

[**Entry page → kubohiroya.github.io/turbowarp-plus-packages**](https://kubohiroya.github.io/turbowarp-plus-packages/) · [Package dashboard](https://kubohiroya.github.io/turbowarp-plus-packages/dashboard.html)

An index of the TurboWarp Plus family: extensions, toolchains, applications and
documentation sites that add capabilities on top of
[TurboWarp](https://turbowarp.org/).

> **Unofficial.** Not affiliated with or endorsed by the TurboWarp project or the
> Scratch Foundation. These packages complement TurboWarp rather than replacing
> it.

English | [日本語](README.ja.md)

## What the dashboard shows

The category diagram at the top of the dashboard is collapsed initially. Click
**Show category dependencies**, or focus it and press Enter or Space, to open or
close the diagram and its controls. Choose a category to see
which categories use it on the left and which it uses on the right. Enable
development links when needed. Open the package graph from the center box, or
expand **All category pairs** for a matrix of counts, with users in rows and
dependencies in columns.

`site/index.html` is the hand-written entry page (Japanese and English) for creators, learners and
kamishibai performers. The dashboard is at `dashboard.html`; the entry page forwards bookmarks to the
dashboard's former address, such as `#category-…` and `#package-…`.

`extensions.html` lists the extensions by purpose for people choosing blocks, with descriptions, demos,
documentation and required permissions. Development status stays on the dashboard, which keeps listing the same
extensions; `#category-…` and `#package-…` work on both pages. Only `dashboard.html#group-heading-extensions`
moves to `extensions.html`.

`apps.html` (Apps) opens the editor, apps and browser tools. `develop.html` (Development) lists editor components,
the toolchain, development and runtime support, upstream forks, and extensions with no working blocks yet.
Every package is on exactly one page by purpose: Apps, Extensions, Kamishibai Works, Courses or Development, with
the curriculum at `curriculum/`. Each table of contents has only the sections of its own page. The dashboard is
separate from these and lists the whole family with its development status.

Use the top navigation to switch between Apps (`apps.html`), Extensions (`extensions.html`), Kamishibai Works (`kamishibai-works.html`),
Courses (`courses.html`), Development (`develop.html`) and the dashboard (`dashboard.html`). Search and filters apply to the current list.
Dashboard totals, lists and dependency diagrams include works, courses and the curriculum. Only bookmarks to a DSL edition of a work
(`#work-…`) move from the dashboard to Kamishibai Works.

Courses provides a directed graph of unit-scoped learning recommendations. [turbowarp-plus-curriculum](https://github.com/kubohiroya/turbowarp-plus-curriculum) is the reviewed source of stages, suggested prior skills, practice conditions and explicit unit-to-unit recommendations (`overview/unit-learning.json` and `overview/course-paths.json`). The course repositories own the lessons, practice and assessment themselves. The dashboard consumes the pinned schema-3 `site/curriculum/v1/course-paths.json`, validates it against the course catalogue and displays live course/unit links. It does not independently assign difficulty or prerequisites. Solid arrows recommend selected units, dashed optional paths can be enabled, and independent activities have no compulsory predecessors. Filters combine unit stage, prior skill and practice condition on the **same unit**; starting and highest stage are separate course filters and sort keys. Unit-level teaching paths, curriculum alignment and assessment remain in curriculum; the course map is not a prerequisite, mastery or coverage claim. Register both inventories when a course is published; review the pinned unit metadata when the source revision changes.

The dashboard's **Package list** and its table of contents separate
**Apps** (Editor, Kamishibai, Auxiliary Tools, Measurement & Spatial Apps, Communication & Pairing Apps, and Project Library),
**Kamishibai Works**, **Courses & Curriculum**, **TurboWarp-Plus Extensions**,
**Editor Components** (Editor Extensions and Editor Test Support),
**Toolchain** (Standalone Tools and Build Plugins & Tool Libraries),
**Development & Runtime Support**, and **Upstream Forks**. On wide screens, the table
of contents stays on the left while scrolling; category links jump to their
headings. On narrow screens it appears above the list. Categories with no
search or status-filter matches are also hidden from the table of contents.
Kamishibai holds the app, its guides and the story collection site; individual stories are under Kamishibai Works, and navigation shared by its sites
belongs to Development & Runtime Support with the other shared site UI.
Editor contains only the web and desktop distributions; editor-only libraries appear under Editor Extensions.
Standalone Tools contains the SB3 command-line tool and project starter. Build Plugins & Tool Libraries
contains the Vite plugin, SB3 source builder and local preview library.
TurboWarp-Plus Extensions contains only extensions loaded into projects, organized by purpose.
Shared data, expressions and UI integration appear under Shared Features & UI; title and menu
controls appear under App Controls. Development & Runtime Support separates Extension Development
Support (templates, manifest contracts, data editing APIs and document source contracts), App Runtime
Support (shells, loaders and runtime adapters), Support Libraries (scene graphs and linked QR codes), and Shared Site Infrastructure.
Upstream Forks contains the GUI, VM, renderer, audio, font and rubygana source forks.
The list includes summary cards, search,
status filters and the toggle for dependencies outside the family. There is no tab-style view
switch. A graph icon immediately to the right of each category heading opens that
category's package relationships in a modal dialog. List filters and scroll
position remain unchanged; the graph includes the entire category regardless of
list filters or display groups. For example, Camera & Codes includes both the camera extension and
the linked-QR library, even though they appear in different display groups.
Close with the visible button, Escape or a click on the backdrop to return to the invoking
icon. The dialog keeps keyboard focus inside it while open.

Arrows point from dependent to dependency. The diagram shows production, peer,
optional and verified fixed-GUI build relations as solid blue arrows, and development
dependencies as thin dashed arrows; clearing the checkbox hides the development
dependencies. The fixed-GUI adapter reads site/source.json,
checks the readPins/verifyHost/buildPages contract without executing source, and
verifies the pinned commit. Its pinned GUI SHA is kept separate from collected HEAD.
Missing or unsupported metadata is reported as an error and produces no guessed edge.
Arrows inside the category show actual internal edges. Translucent boxes on either side show only
the connected category names: categories that use central packages on the left and
categories they use on the right, so every arrow points left to right. Categories
must not depend on each other in a cycle; if collected data contains one anyway, the
categories involved appear on both sides and the list and their dialogs show a warning.
Arrows from and to these boxes connect each outside category to the
actual central package, with distinct-pair counts per category, central package and
direction, counting development-only pairs separately. Hovering a count lists the
package pairs it summarizes; hovering a box highlights it and its arrows in red.
In the Extension Contracts diagram, `turbowarp-extension-data-editor` is labelled
“Data editing contract / API” so extensions' contract dependencies are visible.
The dependencies between central packages are preserved.
Expand the details for every actual edge and kind.
The graph scrolls horizontally on narrow screens. Dependencies on family packages
missing from the catalog are listed explicitly in the details instead of assigning
them an invented category. The dialog puts its diagram first; exact relationships
and source information are optional sections below it. The acquisition time stays
visible, with a warning for old, incomplete or catalog-mismatched snapshots.

One row per package, grouped by category, with columns for the things that are
easy to lose track of across sixty-odd repositories.

| Column | What it tells you |
| --- | --- |
| **Package** | An extension's sandbox requirement appears below its name: 🔓 without sandbox required, ◐ optional, 🛡 not needed, ? unknown. |
| **Demo** | The compact **Demo** button with a play icon opens the package's published SB3 in a new tab. A dash means no downloadable demo was found. |
| **Issues** / **PRs** | Open issues and pull requests on GitHub. |
| **Revision** | Whether the tip of the default branch is tagged. `released` means the newest tag is the tip; `N ahead` means that many commits have landed since the newest tag. |
| **GitHub Pages** | Whether a Pages site is configured, whether it answered when we asked, and a screenshot of its home page in the same colour scheme as the dashboard. |
| **npm** | The published version, how long ago it went out, and `⚠️ tag ≠ npm` when the newest git tag and the npm version disagree. |
| **Upstream dependencies** | Every dependency the package declares on another npm package, with the declared range. 💀 marks a range that points at a local path (`file:`, `link:`, `workspace:` …); ⚠️ marks a range that no longer covers the newest published version. |

Sandbox requirements are collected from the default branch. An explicit
`unsandboxed` option in `vite.config.ts`'s `turboWarpExtension(...)` takes priority;
otherwise the collector reads `src/config.ts`'s `extensionConfig.unsandboxed`.
`required` / `true` means required, `optional` means optional, and
`not-needed` / `false` means not needed. Missing or dynamic declarations in an
identified extension are unknown. These are declarations, not runtime compatibility
test results. Applications and extensions show required if any direct or transitive
catalog dependency declares it, even if their own declaration is optional,
not needed or unknown. All family dependency kinds of apps, including development
dependencies, are traversed because apps can bundle those extensions into SB3s.
For intermediate packages outside the apps category, only production, peer and
optional dependencies are followed; their development dependencies are not shipped.
The declaring repositories appear in the badge's tooltip and the collected
`unsandboxedRequiredBy` field. The extension's own declaration stays unchanged;
absence of an inherited requirement does not imply that an app needs no permissions.
Packages without a declaration or inherited requirement and older JSON snapshots
without these fields have no badge. Changes appear on the next collection.
The collector parses TypeScript syntax without executing repository code.

Each package's summary follows the page language. English comes from the
GitHub repository description, falling back to the first paragraph of
`README.md`. Japanese comes from the first paragraph under the opening heading
of the repository's `README.ja.md` — badge rows and the `English | 日本語`
switcher above it are skipped, and a leading `@scope/name は、` is dropped
because the package name is already the row label. A repository with no
`README.ja.md` shows its English summary in both languages. The way to give a
package a Japanese summary is to write one in its own README, where it also
helps everyone reading the repository; `descriptionJa` in `catalog.yaml`
exists for the cases where that text does not suit a table cell.

The page is bilingual. It opens in Japanese for a browser that asks for
Japanese and in English otherwise, the switch in the top right changes it, and
the choice is remembered. Both languages are in the same HTML: switching sets
`<html lang>` and the stylesheet shows the matching phrases, so there is no
second page to keep in step and no reload. The Japanese strings for the
categories and the banner live in `catalog.yaml` beside the English ones.

Dependencies whose npm names appear in the catalog are within the family and always visible.
Each outdated count is the number of packages whose declared ranges exclude the latest release of at least one dependency in that group.
Dependencies outside the family are hidden unless outdated or local. Turn on **show all dependencies outside the family**
to see the rest. Only dev dependencies within the family are collected,
which is how the build tooling shows up as an upstream of every extension.

The compact demo button shows a play icon and **Demo**, with **Open demo in TurboWarp-Plus-Editor**
as its hover tooltip; the label and tooltip follow the selected language.
This action opens a sample project demonstrating the package.
It follows the page palette, including hover and keyboard focus.
The default theme follows the OS (auto); set `<html data-theme="light">` or
`dark` to pin it, and use `auto` or remove the attribute to follow the OS again.

Demo discovery reads each repository's `samples/manifest.json` (`samples` entries
with a `name` and optional `title`). For [pinned demos](demos/README.md), it checks
the SHA-256 of the SB3 shipped with this dashboard. For other samples it checks
`samples/<name>.sb3` on the repository's Pages site for public CORS access and a ZIP
signature. The **Demo** button opens the first available sample.
The Editor URL is `site.demoEditorUrl` in `catalog.yaml`, and `project_url` points
to the published SB3. The default destination is
[TurboWarp-Plus-Editor](https://kubohiroya.github.io/turbowarp-plus-editor/).
TurboWarp Plus Editor skips execution prompts for [official Plus catalog extensions](docs/editor-extension-catalog.md#公式機能拡張の権限確認). Other custom extensions may still require approval.

The Pura & Moko courses set `overrides.<repo>.demoUrl` in `catalog.yaml` to the
SB3 on each course's GitHub Pages site. Pages serves the course's latest main,
so after a course update the Demo button opens the new version without waiting
for the next collection. `demoPath` takes a repository-relative SB3 path and
opens it pinned to the collected default-branch commit; that URL keeps pointing
at the old version until the next collection, so do not use it for works that
should open their latest version.

Courses and Kamishibai Works use the same Work, Source, and Release table
and the same GitHub Pages thumbnails as the package list. Open Development info
to see repository issues, PRs, revision, Pages, npm status, and dependencies.
Each work repository appears in one row; independent short activities can have their own course directory entries. Urashima Taro's DSL 3.2 and DSL 4.0
editions each have an editor link in that row.

Each Kamishibai work shows the App version recorded for its published SB3 and Web build after verifying their hashes. Versions are shown per format if they differ, and unverified versions are labelled accordingly.

## Adding or moving a package

Everything hand-maintained lives in [`catalog.yaml`](catalog.yaml): the
categories and which repository belongs to which. Everything else is collected
from the APIs.

```yaml
categories:
  - id: sensing
    title: Sensing & Input
    packages:
      - turbowarp-your-new-package
```

Categories must not depend on each other in a cycle, counting development
dependencies too: if any package in category A uses category B, no package in B
may use A, directly or through other categories. Move the lower-level package, or
split it into a category of its own, instead. The criteria in `catalog.yaml`
explain the current split, and the dashboard warns when collected data contains a
cycle.

List and TOC display groups are independent of dependency categories. Set
`overrides.<repo>.dashboardGroup` to `extensions` or `infrastructure` for exceptions.

Set `overrides.<repo>.availability` for an extension that is of no use just by loading it: `setup` (no blocks until a
startup flag is set) is marked **setup needed** on `extensions.html`; `unimplemented` (only the template's sample block)
is listed on `develop.html` and the dashboard. Remove it when that changes.

`startupLink` on a `setup` extension adds a link that opens the Plus Editor with its published `*.startup-flags.js`
build. `with` lists the extensions to load first and `note` says what the link leaves off. URLs follow the versions
in `extensions-v1.json`; if any file is missing, the page points to the documentation instead.
App Shell and Extension Contracts default to infrastructure; the data, presentation,
spatial, camera, sensing, network and wrapper domains default to extensions.
Roles are explicit for mixed categories, independent of publication or Editor catalog holds.
This does not change dependency analysis or Editor catalog categories. Collect again before
rendering after a role change; older snapshots do not contain the new overrides.

The npm name defaults to `@kubohiroya/<repo>`. Override it with `npm:` when they
differ, or `npm: false` for a repository that is deliberately not an npm package
(a documentation site, a sample collection, a deployed application). A
repository left at the default shows as `unpublished` until it appears on npm,
which is intentional — that is a status worth seeing.

Set `practiceFor` to the parent repository to list practice files such as `my-urashima` under Urashima Taro while retaining their own source and release links.
Kamishibai Works lists each work in its own row, linking its title to the work page,
with the same **Open story** button as the courses. The button loads that work's
verified public SB3 in Plus Editor in a new tab. Declare SB3 paths for works with multiple editions in one repository
relative to their Pages site in `workspacePackages.works.<name>.projectPath`, and
use `overrides.<repo>.demoUrl` for standalone works. Collection checks HTTPS,
CORS and the ZIP signature; unavailable projects have no launch button.
The Source and Release columns use the work repository's source and published release
or release list. Search accepts English and Japanese titles and package names, including
the DSL editions. The collector discovers private per-work packages from nested manifests
using `workspacePackages.prefix`. Use `workspacePackages.works` for bilingual titles and
links relative to the shared Pages site. Set `workPageUrl` and
`workTitle.en` / `workTitle.ja` for the work repository. Package totals and
status filters use repository-level data.

## Running it locally

Use Node.js 22 or later. The update scripts are written in TypeScript and run
through the `tsx` loader in the npm commands; no JavaScript compilation step is
needed.

```bash
npm install
npx playwright install chromium   # only needed for thumbnails and icon PNGs

npm run typecheck                 # strict type checking for scripts and tests
npm test                          # dependency range and summary extraction tests
npm run icons                     # brand assets  -> site/assets/
npm run collect                   # GitHub + npm  -> data/dashboard.json
npm run editor:catalog            # published npm -> site/extensions-v1.json
npm run thumbnails                # screenshots   -> site/thumbs/
npm run render                    # dashboard and both work lists -> site/
npm run serve                     # http://localhost:4180/
```

Each site is shot twice, under `prefers-color-scheme: light` and dark, because
the dashboard follows that preference itself: a light screenshot on a dark page
reads as a hole in the table. A site that does not implement dark mode produces
two identical images, so the dark copy is dropped and `<picture>` falls back to
the light one — only the sites that actually change get a second file.

`npm run build` does collect, editor:catalog, thumbnails and render in order.

`editor:catalog` normally finds one extension per package by its `dist/*.js` header. A package that ships
several extensions, or one extension in several builds, names them in `package.json` instead:

```json
{"turbowarpExtension": {"catalog": [
  {"artifact": "dist/runtime.js", "variants": ["dist/runtime-playback.js"]},
  {"artifact": "dist/script.js", "dependencies": ["runtimeid"], "resourceDeclaration": {"schemaVersion": 1, "resources": []}}
]}}
```

Each item becomes one catalog entry read from the exact published version. Every variant must state the same
`ID` in its header and is listed as `variants: [{url, sha256}]`; identical bytes are listed once. `dependencies`
are extension IDs (none by default: a bundle's npm dependencies are what it carries), and an item's
`resourceDeclaration` replaces the package's. Such a package is collected without a `src/config.ts`.
The Editor catalog contains version-pinned extension URLs and extension-ID dependencies;
see the [JSON contract and generation rules](docs/editor-extension-catalog.md).
`npm run build:no-thumbnails` skips the slow part.

Thumbnails reuse snapshots in `site/thumbs/` until package versions, Git tags, or npm dist-tags change.
Pages that adopt the [illustrated overview](docs/pages-overview/README.ja.md) supply the thumbnail
from their opening section. Changes to the deployed HTML or repository revision refresh it.
A declared Japanese overview supplies the Japanese dashboard image and link.
Private packages, sites excluded from npm publication, and sites without version metadata also track HEAD,
so Docs changes are captured even without a version bump. New sites, changed URLs, or missing images are captured;
failed refreshes keep the previous image and retry next time. GitHub Actions caches the snapshots between runs.
A missing or legacy cache triggers a full capture.

The collector needs a GitHub token: it reads `GITHUB_TOKEN`, and otherwise falls
back to `gh auth token`. Unauthenticated access is capped at 60 requests an
hour, which is not enough for a single package.

## Planning recursive releases

Dependency updates, compatibility pins and non-npm distribution channels are explained in the [maintenance policy](docs/dependency-compatibility.ja.md) (Japanese).

See the [release guide](docs/release-executor.md) for the full workflow. This section describes the rules.

Preview the upstream processing order, dependency edits, version changes and publish
targets for one package using the existing analysis. The default input is
`data/dashboard.json`. If absent locally, use the JSON from the Pages workflow's
`dashboard-data` artifact, or select another snapshot with `--data`.

```bash
npm run bump -- @kubohiroya/turbowarp-title-menu
npm run bump -- turbowarp-title-menu --data /path/to/dashboard.json
npm run --silent bump -- turbowarp-title-menu --json > /tmp/release-plan.json
```

The command only prints a plan. It does not change the snapshot, repositories,
manifests or lockfiles, access the network, run Git, create tags/releases, or
publish to npm. There is no `--apply` option.

- Follow the snapshot's `family: true` prod, dev, peer and optional edges in DFS
  postorder. Visit shared upstreams once; reject cycles and missing upstreams.
- Propagate planned publications, falling back to recorded npm versions. A caret
  or tilde range that already includes the target is left alone, and propagation
  stops there; the plan lists it in `satisfiedDependencies`. Exact pins, and caret
  or tilde ranges that exclude the target, keep their style and get a raised
  minimum, never a downgrade. When a library publishes, its exact family pins
  (prod, dev and optional) become caret ranges in the same edit (`pinRelaxed:
  true`); this is never a reason to publish and does not change the increment.
  Apps (`application: true`, the `apps` and `foundation` categories), peers and
  prerelease pins stay exact. Preserve complex ranges that include the target;
  leave unsupported complex ranges, workspace references and aliases blocked.
- Treat the devDependencies named in package.json `turbowarpPlus.testOnlyDependencies`
  as test-only. They are updated like any other dependency, but a dependent planned
  only for such updates is not released: the executor merges the updates without
  changing its version or publishing, and its own dependents keep its published
  version. A test-only dependency that closes a cycle follows the newest stable
  published version (`test-only-cycle-baseline`). The
  same declaration can be made as `testOnlyDependencies` for the repository in
  catalog.yaml, which avoids a repository commit that would itself be a reason
  to publish. Collect reports a name that is not a devDependency, or that is
  also a regular or peer dependency.
- Declare family dependencies in the root package.json. Collect reports the ones in
  nested package.json files, because dependency releases never update them. A file that
  pins its versions on purpose, such as a template learners copy, is listed with the
  reason under `pinnedManifests` in catalog.yaml.
- Preserve compatible peer ranges. For excluded versions, preserve exact/caret/tilde
  styles, or replace a complex peer range with `^<target>` (appending `|| <target>`
  would hide which versions were verified). These are proposals;
  peer compatibility remains unverified. A Git URL identifying the recorded family
  GitHub repository can be replaced with an exact npm version when that package
  is already published. Git/npm content equivalence remains unverified. Both
  proposals carry `requiresReview: true` warnings. Private and non-npm projects
  never enter the publish list.
- Propose one minor increment for commits ahead. When dependency edits are the
  only reason and the source is unchanged from the publication (`sourceChanges:
  none`), propose a patch instead, unless a peer range changes, which asks users
  for a new peer and stays a minor. `--patch` makes every increment a patch.
  Start from the higher of manifest and npm versions and avoid occupied numbers.
  Reuse an already prepared unpublished version and use the current version for
  initial publication. RC/prerelease versions reuse a prepared version or increment
  within the same prerelease series, skipping occupied versions. They never
  implicitly become stable versions; the release channel needs review. Versioned
  private/non-npm projects can be `update-only`.
- Each step's `sourceChanges` is `none` (baseline tag equals HEAD), `ahead`
  (ahead of the tag matching the npm version), or `unknown`. Missing/mismatched
  tags and unknown ahead counts produce warnings without triggering a minor bump
  themselves. Recorded published versions remain usable for dependency edits;
  known edits and prepared versions can still justify publication plans.
  Unknown does not mean that source changes were ruled out.
- Missing data, collection errors, invalid versions, unsupported ranges and cycles
  still stop planning. `steps` includes tentative blocked changes; `publishTargets`
  includes unblocked publication proposals, including those needing review.
  `ready` means the plan has concrete decisions without blockers. `applyReady`
  additionally requires no `requiresReview` warnings. Peer, Git and prerelease
  proposals can complete planning while keeping local automatic apply disabled.
  A true `ready` value does not confirm compatibility or every repository's release
  needs: inspect warnings and `sourceChanges` as well.

Plans include the analysis timestamp, SHA-256 of the reserialized JSON, and each
repository's recorded HEAD SHA. They describe the snapshot, without checking
current GitHub/npm state or compatibility. Exit codes: `0` for a completed plan,
`1` for argument/input errors, `2` for unresolved items. Follow the
[release steps](docs/release-executor.md#作業手順) to execute.

## Bumping downstream dependents

See the [release guide](docs/release-executor.md) to proceed to publication.

Select an upstream package to plan updates for all its direct and transitive
dependents in dependency order, including development dependencies used to build
extensions.

```bash
# Preview using the existing data/dashboard.json
npm run bump:downstream -- vite-plugin-turbowarp-extension
npm run --silent bump:downstream -- @kubohiroya/vite-plugin-turbowarp-extension --json

# Apply to independent checkouts at <parent>/<repo>
npm run bump:downstream -- vite-plugin-turbowarp-extension \
  --data /path/to/dashboard.json --apply --repos-dir /path/to/checkouts
```

- Include the selected package and its consumers; process each once, upstream
  first. All potential consumers must be present in the snapshot, with dependency
  lists. Repositories absent from the snapshot cannot be discovered.
- Use the root's published version or reuse a prepared unpublished version.
  Dependency edits and version increments follow the same rules as `bump`.
  Already updated consumers do not get another bump; caret, tilde, peer and broad
  ranges that include the target remain unchanged.
- Other upstreams supply recorded publications and collection status only.
  Their unpublished changes, prepared versions and stale declarations outside
  the selected scope do not trigger bumps.
- `--apply` defaults to off and requires `--repos-dir`. Check every selected
  checkout's HEAD SHA, clean working tree, manifest name/version and dependency
  edit sources before writing. Stale SHAs, dirty/untracked files, missing checkouts
  and blocked or review-required plans prevent the entire application. Even an unchanged root needs
  a checkout.
- Only manifest dependency declarations and versions change. Update lockfiles,
  rebuild, validate, commit, push, tag and publish separately. An unpublished
  planned upstream version may need publishing before a downstream lockfile can
  be generated.
- A later write failure restores earlier writes when possible. Concurrent edits
  or recovery errors report the affected paths. To undo a successful application,
  inspect the reported files' diffs and restore those files from Git.

Plan JSON includes `direction: "downstream"`; successful application returns
`{ "mode": "apply", "plan": ..., "files": [...] }`. Exit codes are `0` for success,
`1` for argument/input/application errors and `2` for unresolved plan items or
review-required proposals when `--apply` is requested. Planning alone still
succeeds with exit code `0` when `ready: true` and `applyReady: false`.
Review snapshot warnings and actual compatibility before applying.

## Checking the low end of ranges

A shared workflow checks that a library still works at the lowest version each ranged family
dependency admits (policy: [docs/dependency-range-policy.ja.md](docs/dependency-range-policy.ja.md), 3.5).
Call it from the library's CI:

```yaml
jobs:
  lowest-dependencies:
    uses: kubohiroya/turbowarp-plus-packages/.github/workflows/lowest-dependencies.yml@main
    with:
      node-version: '26'        # defaults to .nvmrc, then 24
      test-command: npm test    # defaults to npm test / pnpm test
```

- `scripts/lowest-dependencies.mjs` pins every ranged `@kubohiroya/` dependency to the oldest
  published version in its range (`npm view <name>@<range> version`). Regular dependencies are
  rewritten in place; for a ranged peer, the library's own devDependency is set to the peer's
  lowest version.
- The lockfile is removed, dependencies are reinstalled and the tests run, with npm or with pnpm
  when `pnpm-lock.yaml` exists.
- A package with no ranged family dependency passes without installing anything. A range that no
  published version satisfies fails.
- Run `node scripts/lowest-dependencies.mjs --dry-run` in a library to list the lower bounds only.

## How it is published

See the [dashboard steps](docs/release-executor.md#6-ダッシュボードを更新する) after publishing packages.

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs the whole
pipeline on every push to `main`, once a day on a schedule, and on demand, then
deploys `site/` to GitHub Pages. Nothing generated is committed: `data/`,
`site/dashboard.html`, `site/apps.html`, `site/develop.html`, `site/extensions.html`, `site/demos-v1.json` (the demos behind the family header's "Try it in the editor"), `site/kamishibai-works.html`, `site/courses.html` and `site/thumbs/` are rebuilt each run.

## Brand assets

[`scripts/icons.ts`](scripts/icons.ts) is the single source for the mark, the
favicons and the social card. The mark is a hat block — the shape every
Scratch-family editor uses for the block that starts a script — carrying a plus.
It is drawn there, and takes no letterform, colour or artwork from the TurboWarp
logo or the Scratch Cat.

## License

GPL-3.0-only. See [LICENSE](LICENSE).
