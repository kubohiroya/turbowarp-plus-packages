#!/usr/bin/env -S npx tsx
/**
 * Renders the package dashboard and the pages split by purpose from data/dashboard.json.
 *
 * The page is plain HTML with one inline stylesheet and one small inline
 * script: no framework, no build step, nothing to go stale. Everything that
 * changes lives in the JSON.
 *
 * It carries both languages at once. Every translated string is emitted twice,
 * tagged with its own `lang`, and the stylesheet hides whichever does not match
 * `<html lang>`. Switching is then one attribute write: no re-render, no second
 * page to keep in step, and the page still reads correctly with scripting off.
 */
import { access, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DashboardPackage, DashboardReport, DemoProject, GitHubSummary, NpmStatus } from './lib/types.ts';
import type {DisplayCatalog} from './lib/extension-display.ts';
import type { EditorExtension } from './lib/extension-catalog.ts';
import { categoryCycles, categoryNetwork, categoryRelationships } from './lib/relationships.ts';

interface Thumbnail {
  light: string | null;
  dark: string | null;
  englishUrl?: string;
  japanese?: {url: string; light: string; dark: string | null};
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data', 'dashboard.json');
const SITE = join(ROOT, 'site');
// Read the generated public catalog, whose declarations describe its exact npm artifacts.
let published: DisplayCatalog | undefined;
let resourceDisplays = new Map<string, {version: string; html: string}>();
let publishedBuilds = new Map<string, {url: string; startup?: string}>();
try {
  const catalog = JSON.parse(await readFile(join(SITE, 'extensions-v1.json'), 'utf8'));
  const {catalogResourceDisplays} = await import('./lib/resource-display.ts');
  if (catalog.display) published = catalog;
  resourceDisplays = catalogResourceDisplays(catalog);
  publishedBuilds = new Map((catalog.extensions as EditorExtension[]).map(({package: name, url, variants}) =>
    [name, {url, startup: variants?.find((variant) => variant.url.endsWith('.startup-flags.js'))?.url}]));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

/**
 * The shared header every documentation site in this family loads. Served from
 * its own repository so that a change there reaches every site, this one
 * included, without editing any of them.
 */
const DEFAULT_HEADER_SCRIPT =
  'https://cdn.jsdelivr.net/npm/@kubohiroya/turbowarp-plus-site-header@0.4.0/dist/auto.js';
const DEFAULT_DEMO_EDITOR = 'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html';

const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** One phrase in both languages; the stylesheet shows the active one. */
const t = (en: string, ja: string) => `<span lang="en">${en}</span><span lang="ja">${ja}</span>`;

const exists = (path: string) =>
  access(path, constants.R_OK).then(
    () => true,
    () => false,
  );

function relativeDate(iso: string | null | undefined) {
  if (!iso) return '';
  const days = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return t('today', '今日');
  if (days === 1) return t('yesterday', '昨日');
  if (days < 30) return t(`${days}d ago`, `${days}日前`);
  if (days < 365) {
    const months = Math.round(days / 30);
    return t(`${months}mo ago`, `${months}か月前`);
  }
  const years = Math.round(days / 365);
  return t(`${years}y ago`, `${years}年前`);
}

const DARK_PALETTE = `
  color-scheme: dark;
  --bg: #0e1016;
  --panel: #171a22;
  --border: #272c38;
  --text: #e7eaf2;
  --muted: #949db8;
  --accent: #7f93ff;
  --runtime-edge: #4da3ff;
  --highlight: #ff6b6b;
  --ok-bg: #11301f; --ok-fg: #6fd79b;
  --warn-bg: #352713; --warn-fg: #f0bb63;
  --bad-bg: #38191b; --bad-fg: #f49a9a;
  --idle-bg: #20242e; --idle-fg: #99a2bb;
  --shadow: none;
  --demo-bg: #173d54; --demo-fg: #f2f2f2;
  --demo-border: #497f9e; --demo-hover: #20516f;
`;

const STYLE = `
:root {
  color-scheme: light;
  --bg: #f6f7fb;
  --panel: #ffffff;
  --border: #dfe3ec;
  --text: #1a1d26;
  --muted: #68718a;
  --accent: #3b55e0;
  --runtime-edge: #0b6bcb;
  --highlight: #d92d20;
  --demo-bg: #ddf4ff; --demo-fg: #132e42;
  --demo-border: #83bfd9; --demo-hover: #c8edff;
  --ok-bg: #e4f6ec; --ok-fg: #16633a;
  --warn-bg: #fdf0da; --warn-fg: #8a5a09;
  --bad-bg: #fde8e8; --bad-fg: #a02121;
  --idle-bg: #eceff6; --idle-fg: #5b6480;
  --shadow: 0 1px 2px rgba(20, 25, 50, .06), 0 8px 24px rgba(20, 25, 50, .05);
}
:root[data-theme="dark"] { ${DARK_PALETTE} }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]):not([data-theme="dark"]) { ${DARK_PALETTE} }
}

/* Only the phrases matching <html lang> are shown. */
html[lang="en"] [lang="ja"],
html[lang="ja"] [lang="en"] { display: none; }

* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 15px/1.55 system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1720px; margin: 0 auto; padding: 0 24px 80px; }
.catalog-layout { display: grid; grid-template-columns: 232px minmax(0, 1fr); gap: 32px; align-items: start; }
.work-page { max-width: 1160px; }
.page-nav { display: flex; flex-wrap: wrap; gap: 2px; margin-bottom: 24px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.page-nav a {
  display: inline-flex; align-items: center; gap: 6px; border-radius: 8px; padding: 9px 8px; font-size: 14px;
  color: var(--text); font-weight: 600;
}
.page-nav a:hover, .page-nav a[aria-current="page"] { background: var(--idle-bg); color: var(--accent); }
.page-nav a[aria-current="page"] { box-shadow: inset 0 -3px var(--accent); }
.page-nav-all { display: inline-flex; margin-inline-start: auto; padding-inline-start: 6px; border-inline-start: 1px solid var(--border); }
.page-nav small { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--muted); }
.main-content { min-width: 0; }
.meta-extension { padding: 12px 16px; margin-bottom: 10px; background: var(--idle-bg); }
.meta-extension summary { cursor: pointer; }
.meta-extension p { margin: 8px 0 0; }
.category-toc {
  position: sticky; top: 16px; max-height: calc(100dvh - 32px); overflow-y: auto;
  padding: 18px 14px; background: var(--panel); border: 1px solid var(--border);
  border-radius: 14px; font-size: 13px;
}
.category-toc h2 { margin: 0 8px 16px; font-size: 17px; }
.toc-group + .toc-group { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--border); }
.toc-group h3 {
  margin: 0 0 10px; padding: 9px 10px; border-left: 4px solid var(--accent);
  border-radius: 0 7px 7px 0; background: var(--idle-bg); color: var(--text);
  font-size: 15px; font-weight: 700; line-height: 1.4;
}
.category-toc ul { list-style: none; padding: 0 0 0 8px; margin: 0 0 0 10px; border-left: 1px solid var(--border); }
.category-toc a { display: flex; align-items: flex-start; gap: 7px; padding: 7px 8px; border-radius: 7px; color: var(--text); overflow-wrap: anywhere; }
.category-toc a > .category-icon { margin-top: 2px; }
.category-toc a:hover { background: var(--idle-bg); text-decoration: none; }
.category-toc a[aria-current="location"] { background: var(--idle-bg); color: var(--accent); font-weight: 600; }
.package-group { margin: 32px 0 40px; }
.package-group > header { margin-bottom: 20px; padding: 18px 20px; border-left: 4px solid var(--accent); background: var(--idle-bg); border-radius: 0 10px 10px 0; }
.package-group > header :is(h2, h3) { margin: 0 0 4px; font-size: 23px; }
.package-group > header p { margin: 0; color: var(--muted); font-size: 13px; }
.nowrap { white-space: nowrap; }
#package-list section[data-category] { scroll-margin-top: calc(var(--toolbar-height, 160px) + 16px); }
#package-list tr[id], #package-list .work-editions li[id], #package-list .practice-file[id] { scroll-margin-top: calc(var(--toolbar-height, 160px) + 16px); }
#package-list tr:focus { outline: 2px solid var(--accent); outline-offset: -2px; }
.graph-jump { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 28px; height: 28px; border: 1px solid var(--border); border-radius: 5px; color: var(--accent); background: var(--panel); vertical-align: middle; }
.graph-jump:hover, .graph-jump:focus-visible { border-color: var(--accent); outline: 2px solid var(--accent); outline-offset: 1px; }
.graph-jump svg { width: 16px; height: 16px; }
.graph-name { display: inline-flex; align-items: center; gap: 6px; }

header.hero { padding: 40px 0 24px; display: flex; gap: 20px; align-items: flex-start; }
.hero .mark { width: 66px; height: 66px; flex: none; }
header.hero h1 { margin: 0; font-size: 30px; letter-spacing: -.4px; }
header.hero p { margin: 6px 0 0; color: var(--muted); max-width: 70ch; }
.disclaimer {
  margin-top: 12px; padding: 10px 14px; border-radius: 10px;
  background: var(--idle-bg); color: var(--idle-fg); font-size: 13px; max-width: 80ch;
}

.stats { display: flex; flex-wrap: wrap; gap: 10px; margin: 18px 0 8px; }
.stat {
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  padding: 10px 16px; box-shadow: var(--shadow); min-width: 118px;
}
.stat b { display: block; font-size: 24px; line-height: 1.2; }
.stat span.label { color: var(--muted); font-size: 12px; }

.toolbar {
  position: sticky; top: 0; z-index: 5; margin: 16px 0 24px; padding: 12px 0;
  background: var(--bg); border-bottom: 1px solid var(--border);
  display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center;
}
.toolbar input[type=search] {
  flex: 1 1 240px; min-width: 200px; padding: 8px 12px; font: inherit;
  border: 1px solid var(--border); border-radius: 9px;
  background: var(--panel); color: var(--text);
}
.toolbar label { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; color: var(--muted); cursor: pointer; }
.legend { font-size: 12px; color: var(--muted); margin-left: auto; }

section { margin-bottom: 36px; }
section > h2 { margin: 0 0 2px; font-size: 19px; }
section > p.lead { margin: 0 0 12px; color: var(--muted); font-size: 13px; }

.panel {
  position: relative; /* keeps screen-reader text in wide tables from widening the page */
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 14px; box-shadow: var(--shadow); overflow-x: auto;
}
table { border-collapse: collapse; width: 100%; min-width: 1080px; }
th, td { padding: 10px 12px; text-align: left; vertical-align: top; border-top: 1px solid var(--border); }
thead th {
  border-top: 0; font-size: 11px; text-transform: uppercase; letter-spacing: .6px;
  color: var(--muted); font-weight: 600; white-space: nowrap;
}
html[lang="ja"] thead th { text-transform: none; letter-spacing: 0; font-size: 12px; }
tbody tr:hover { background: color-mix(in srgb, var(--accent) 5%, transparent); }
td.name { min-width: 230px; }
td.name .pkg { font-weight: 600; display: flex; align-items: center; gap: 7px; }
.resource-status, .resource-disclosure { margin: 6px 0 0; font-size: .85em; overflow-wrap: anywhere; }
.resource-disclosure summary { cursor: pointer; }
.resource-disclosure:not([open]) .resource-heading,
.resource-disclosure:not([open]) .resource-label {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); clip-path: inset(50%); white-space: nowrap; border: 0;
}
.resource-disclosure:not([open]) .resource-chip { padding: 4px; }
.resource-disclosure:not([open]) + .resource-origin { display: none; }
.resource-chips { display: inline-flex; flex-wrap: wrap; gap: 4px 10px; margin: 2px 0 0 6px; vertical-align: middle; }
.resource-chip { display: inline-flex; align-items: center; gap: 4px; }
.resource-chip svg { width: 18px; height: 18px; flex: 0 0 18px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.resource-disclosure dl { margin: 8px 0; }
.resource-disclosure dl > div { margin: 8px 0; }
.resource-disclosure dt { font-weight: bold; }
.resource-disclosure dd { margin: 3px 0 0 10px; }
.resource-disclosure p { margin: 4px 0 0; }
.resource-origin { display: block; font-size: .75em; color: var(--muted); overflow-wrap: anywhere; }
.resource-disclosure summary:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
/* Show the app's favicon or the extension's palette icon at the same size. */
td.name .pkg .icon { flex: 0 0 auto; width: 20px; height: 20px; }
td.name .pkg img.icon { object-fit: contain; }
td.name .pkg .icon svg { width: 100%; height: 100%; display: block; }
.sandbox-status { margin: 5px 0 0 27px; }
.work-page-link { display: inline-block; font-size: .85em; margin-top: .4em; }
.work-table { min-width: 0; table-layout: fixed; }
.work-table .work-name { width: 65%; }
.work-table th, .work-table td { overflow-wrap: anywhere; }
.work-table th { white-space: normal; text-transform: none; letter-spacing: normal; }
.work-table td.work-name { font-weight: 600; }
.work-table .work-page-link { font-size: inherit; margin: 0; }
.work-table .page-thumbnail { display: inline-block; max-width: 100%; margin-bottom: 6px; }
.work-table .thumb { max-width: 100%; height: auto; aspect-ratio: 8 / 5; }
.work-description { color: var(--muted); font-size: 12.5px; font-weight: 400; margin-top: 4px; }
.practice-file { margin-top: 12px; padding: 10px 0 0 12px; border-top: 1px solid var(--border); }
.work-editions { display: flex; flex-wrap: wrap; gap: 8px 20px; list-style: none; margin: 8px 0 0; padding: 0; }
.work-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font-weight: 400; }
.work-table .demo-play { white-space: normal; }
.extension-name { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
.extension-name .icon { flex: 0 0 auto; width: 20px; height: 20px; }
.extension-name .icon svg { width: 100%; height: 100%; display: block; }
.extension-needs { font-weight: 400; }
.extension-needs .sandbox-status { margin-left: 0; }
.extension-links { list-style: none; margin: 0; padding: 0; }
.extension-links li + li { margin-top: 6px; }
.work-editions li { min-width: 0; }
/* Course-level recommendations are independent of the catalogue filter. */
.course-paths { margin: 0 0 24px; padding: 22px; border: 1px solid var(--border); border-radius: 14px; background: var(--panel); box-shadow: var(--shadow); scroll-margin-top: 16px; }
.course-paths .path-header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.course-paths h2 { font-size: 23px; margin: 0; }
.course-paths details > summary { cursor: pointer; font-size: 14px; font-weight: 600; margin-top: 10px; }
.course-paths details > p { color: var(--muted); margin: 8px 0 16px; font-size: 14px; }
 .course-graph-scroll { overflow: auto; max-width: 100%; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); margin-top: 12px; }
.course-graph { display:block; width:100%; min-width:700px; height:auto; margin:0 auto; }
.course-graph-tools { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-top:8px; }
.course-graph-tools button { font:inherit; color:var(--text); background:var(--panel); border:1px solid var(--border); border-radius:6px; padding:6px 10px; cursor:pointer; }
.course-node rect { fill:var(--panel); stroke:var(--border); stroke-width:1.5; }
.course-node[data-kind="activity"] rect { stroke-dasharray:5 3; }
.course-node[data-tone] rect { stroke:var(--tone); stroke-width:2; }
.course-node-label { height:100%; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; font:600 13px/1.25 system-ui,sans-serif; overflow-wrap:anywhere; }
.course-node-label small { display:flex; align-items:center; justify-content:center; gap:5px; color:var(--muted); font-size:10.5px; font-weight:400; margin-top:2px; white-space:nowrap; letter-spacing:-.01em; }
[data-course-select] { font:inherit; font-size:11px; color:var(--accent); background:none; border:1px solid var(--border); border-radius:5px; padding:1px 6px; cursor:pointer; white-space:nowrap; }
[data-course-select][aria-pressed="true"] { color:var(--panel); background:var(--accent); border-color:var(--accent); }
.course-node.is-related rect { stroke-width:3; }
.has-selection .course-node:not(.is-related) { opacity:.45; }
.course-graph-step { fill:var(--muted); font:600 13px system-ui,sans-serif; }
.course-graph-rule { stroke:var(--border); }
.course-steps { display:none; }
.course-steps h3 { font-size:14px; margin:16px 0 6px; }
.course-steps ul { list-style:none; margin:0; padding:0; border:1px solid var(--border); border-radius:8px; }
.course-steps li { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:4px 10px; padding:10px 12px; font-size:15px; }
.course-steps li + li { border-top:1px solid var(--border); }
.course-steps li > div:first-child { flex:1 1 0; min-width:0; overflow-wrap:anywhere; }
.course-steps small { display:block; color:var(--muted); font-size:12.5px; line-height:1.5; }
.course-steps [data-course-select] { font-size:13px; padding:7px 10px; }
.course-selection { margin-top:12px; padding:10px 14px; border-left:3px solid var(--accent); background:var(--bg); font-size:14px; }
.course-selection > a { font-weight:600; }
.course-selection small { display:block; color:var(--muted); }
.course-selection p { margin:0; }
.course-selection .course-next { margin-top:8px; }
.course-steps .course-selection { flex:1 0 100%; box-sizing:border-box; }
.course-node.is-unmatched { opacity:.4; }
.course-edge[data-relation="optional"] .course-edge-line { stroke-dasharray:5 4; stroke-width:1.4; }
.course-edge:is([data-relation="optional"],[data-implied]):not(.is-related) { display:none; }
.course-graph-legend { display:flex; align-items:center; flex-wrap:wrap; gap:8px 16px; font-size:12px; }
.course-graph-legend .line { display:inline-block; width:22px; border-top:2px solid var(--muted); margin-right:5px; vertical-align:middle; }
.course-graph-legend .line.optional { border-top-style:dashed; }
.course-unit-details { font-size:13px; font-weight:400; margin-top:10px; }
.course-unit-details summary { cursor:pointer; font-weight:600; }
.course-unit-details ol { padding-left:1.4rem; margin:8px 0; }
.course-unit-details ol.sub-units { padding-left:3.4rem; }
.course-unit-details li { margin:0 0 10px; overflow-wrap:anywhere; }
.course-unit-details li small { display:block; color:var(--muted); line-height:1.5; }
.course-unit-details li[hidden] { display:none; }
.course-unit-details .unit-stage { font-weight:500; color:var(--muted); }
.course-unit-details .unit-evidence { font-size:12px; }
.course-relationships li { margin-bottom:8px; }
.course-relation { margin:8px 0; padding-left:9px; border-left:2px solid var(--muted); }
.course-relation[data-relation="optional"] { border-left-style:dashed; }
.course-relation small { margin-top:3px; }
[data-tone="0"] { --tone:#5468d4; } [data-tone="1"] { --tone:#c2571a; } [data-tone="2"] { --tone:#1f8a5b; }
[data-tone="3"] { --tone:#a8479c; } [data-tone="4"] { --tone:#1b86a8; } [data-tone="5"] { --tone:#8a6d1c; }
.course-edge-line { fill:none; stroke:var(--tone,var(--muted)); stroke-width:2; }
.course-edge-head { fill:var(--tone,var(--muted)); }
.course-graph:has([data-course-select][aria-pressed="true"]) .course-node:has([aria-pressed="true"]) rect { fill:var(--idle-bg); }
.course-edge.is-related .course-edge-line { stroke-width:3; }
.has-selection .course-edge:not(.is-related) { opacity:.18; }
.course-graph-caption { color:var(--muted); font-size:13px; }
.course-relationships { font-size:14px; padding-left:1.5rem; }
.course-relationships small { display:block; color:var(--muted); }
.path-footer { border-top: 1px solid var(--border); margin-top: 18px; padding-top: 12px; }
.toolbar:has(.course-controls) { position:static; }
.course-controls { display:flex; flex:1 1 100%; min-width:0; max-width:100%; flex-wrap:wrap; gap:8px 12px; align-items:end; }
.course-controls label { display:flex; flex-direction:column; align-items:stretch; min-width:0; max-width:100%; gap:3px; font-size:12px; }
.course-controls select,.course-controls button { font:inherit; color:var(--text); background:var(--panel); border:1px solid var(--border); border-radius:6px; padding:7px 8px; min-width:0; max-width:100%; }
.course-more { flex:1 1 100%; }
.course-more summary { cursor:pointer; font-size:13px; color:var(--muted); }
.course-more > div { display:flex; flex-wrap:wrap; align-items:end; gap:8px 12px; margin-top:8px; }
.course-more .course-graph-caption { flex-basis:100%; }
.course-metadata { display:flex; flex-wrap:wrap; gap:4px; margin:8px 0; font-size:12px; font-weight:400; }
.course-metadata span { border:1px solid var(--border); padding:2px 6px; border-radius:5px; }
.course-metadata span[lang] { border:0; padding:0; }
.course-resources { font-size:13px; font-weight:400; padding-left:20px; margin:8px 0; }
.course-controls button { cursor:pointer; }
@media (max-width:700px) {
  .course-paths { padding:14px; }
  .course-paths h2 { font-size:20px; }
  .course-graph-scroll, .course-graph-tools { display:none; }
  .course-steps { display:block; }
  .course-controls label { flex:1 1 140px; }
  .course-controls label:has(#course-skill), .course-controls label:has(#course-environment) { flex:1 1 100%; }
  .course-controls select { width:100%; }
  .course-controls .course-graph-caption { flex-basis:100%; overflow-wrap:anywhere; }
}


.work-filters summary { cursor: pointer; font-size: 13px; color: var(--muted); }
.work-filters[open] { flex-basis: 100%; }
.work-filters > div { margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; }
.work-details { margin-top: 8px; font-size: 12px; font-weight: 400; }
.work-details summary { cursor: pointer; color: var(--muted); }
.work-details dl { margin: 8px 0 0; }
.work-details dl > div { margin-top: 8px; }
.work-details dt { font-weight: 600; }
.work-details dd { margin: 2px 0 0; }
.work-details .chip, .work-details .tag { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .work-table th, .work-table td { padding: 10px 6px; }
  .work-table .work-name { width: 52%; }
  .work-table th:last-child { width: 27%; }
  .work-table td:not(.work-name) { font-size: 13px; }
  .extension-list .demo-play { flex-direction: column; gap: 0; padding: 4px 8px; white-space: nowrap; }
}
td.name .desc {
  color: var(--muted); font-size: 12.5px; margin-top: 2px; max-width: 42ch;
  /* Indented to clear the icon, so the summary lines up with the name. */
  padding-left: 27px;
  /* Summaries come from READMEs and vary in length; bound the row without
     cutting the text out of the document. */
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4;
  overflow: hidden;
}
td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
td.demo { text-align: center; }
.demo-play {
  position: relative;
  display: inline-flex; align-items: center; justify-content: center;
  gap: 6px; min-height: 36px; padding: 5px 9px; border: 1px solid var(--demo-border); border-radius: 8px;
  background: var(--demo-bg); color: var(--demo-fg); font-size: 14px; font-weight: 400;
  text-align: left; line-height: 1.4; white-space: nowrap;
}
.demo-play svg { width: 24px; height: 24px; flex: none; }
.demo-play:hover { background: var(--demo-hover); color: var(--demo-fg); text-decoration: none; }
.demo-play:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
td.deps { min-width: 280px; }
td.npm { min-width: 150px; }

.tag {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
  border-radius: 999px; font-size: 12px; white-space: nowrap;
  background: var(--idle-bg); color: var(--idle-fg);
}
.tag.ok { background: var(--ok-bg); color: var(--ok-fg); }
.tag.warn { background: var(--warn-bg); color: var(--warn-fg); }
.tag.bad { background: var(--bad-bg); color: var(--bad-fg); }
.muted { color: var(--muted); }
.sub { display: block; font-size: 11.5px; color: var(--muted); margin-top: 3px; }

picture { display: block; }
.thumb {
  display: block; width: 136px; height: 85px; border-radius: 7px;
  border: 1px solid var(--border); object-fit: cover; object-position: top center;
  background: var(--idle-bg);
}

.chips { display: flex; flex-wrap: wrap; gap: 5px; }
.chip {
  font: 11.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  padding: 2px 7px; border-radius: 6px;
  background: var(--idle-bg); color: var(--idle-fg); white-space: nowrap;
}
.chip.family { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.chip.stale { background: var(--warn-bg); color: var(--warn-fg); }
.chip.local { background: var(--bad-bg); color: var(--bad-fg); }
.chip.external[hidden] { display: none; }


.category-overview-toggle { grid-column: 1 / -1; min-width: 0; }
.category-overview-toggle > summary { width: fit-content; padding: 6px 0; color: var(--accent); font-size: 13px; cursor: pointer; }
.category-overview-toggle[open] > summary { margin-bottom: 12px; }
.category-overview { min-width: 0; margin: 0; padding: 18px 22px; }
.category-overview figcaption h2 { margin: 0; font-size: 21px; }
.category-overview figcaption p { margin: 3px 0 0; color: var(--muted); font-size: 13px; }
.overview-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 12px 0; font-size: 13px; }
.overview-controls label { display: inline-flex; align-items: center; gap: 7px; }
.overview-controls select {
  max-width: 100%; padding: 6px 9px; border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); background: var(--panel); font: inherit;
}
.overview-legend { display: flex; flex-wrap: wrap; gap: 7px 16px; margin: 8px 0 0; color: var(--muted); font-size: 12px; }
.overview-legend > span { display: inline-flex; align-items: center; gap: 6px; }
.overview-line { display: inline-block; width: 20px; border-top: 2px solid var(--runtime-edge); }
.overview-line.development { border-top-style: dashed; border-top-color: var(--muted); }
.overview-scroll, .overview-matrix-scroll {
  overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg);
}
.overview-flow {
  display: grid; grid-template-columns: minmax(158px, 1fr) 88px minmax(166px, .88fr) 88px minmax(158px, 1fr);
  align-items: center; min-width: 682px; max-width: 1110px; margin-inline: auto; padding: 12px;
}
.overview-flow[hidden] { display: none; }
.overview-column-label {
  grid-row: 1; margin: 0 0 8px; padding-bottom: 5px; border-bottom: 1px solid var(--border);
  font-size: 12px; font-weight: 700; color: var(--muted); text-align: center;
}
.overview-incoming { grid-column: 1; }
.overview-selected { grid-column: 3; }
.overview-outgoing { grid-column: 5; }
.overview-fan, .overview-column, .overview-center { grid-row: 2; }
.overview-column { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.overview-node, .overview-center {
  display: flex; align-items: center; gap: 7px; width: 100%; padding: 5px 9px; text-align: left;
  border: 1px solid var(--border); border-radius: 7px; box-sizing: border-box;
  background: var(--panel); color: var(--text); font: inherit; font-size: 12px;
  font-weight: 600; line-height: 1.2; overflow-wrap: anywhere;
}
.overview-node { min-height: 44px; }
.overview-select { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.overview-node:hover, .overview-node:focus-visible { border-color: var(--accent); color: var(--accent); }
.overview-center { min-height: 82px; border-color: var(--accent); }
.overview-center strong { display: block; margin-bottom: 5px; font-size: 14px; }
.overview-center button {
  padding: 0; border: 0; background: none; color: var(--accent);
  font: inherit; text-align: left; text-decoration: underline; cursor: pointer;
}
.overview-count { margin-left: auto; flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; }
.overview-fan { display: block; width: 88px; color: var(--runtime-edge); }
.overview-fan.incoming { grid-column: 2; }
.overview-fan.outgoing { grid-column: 4; }
.overview-arrow { fill: none; stroke: var(--runtime-edge); stroke-width: 1.65; }
.overview-arrow.development { stroke: var(--muted); stroke-dasharray: 4 3; stroke-width: 1.25; }
.overview-empty { grid-row: 2; margin: 0; color: var(--muted); text-align: center; font-size: 12px; }
.overview-scroll-hint { margin: 6px 0 0; color: var(--muted); font-size: 12px; }
.category-icon { flex: 0 0 auto; width: 18px; height: 18px; color: var(--accent); }
.overview-node .category-icon, .overview-center .category-icon {
  width: 23px; height: 23px; padding: 3px; border-radius: 5px;
  background: color-mix(in srgb, var(--accent) 12%, var(--panel));
}
.overview-details { margin: 12px 0 0; }
.overview-details > p { margin: 6px 0; color: var(--muted); font-size: 12px; }
.overview-matrix { min-width: 0; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-size: 12px; }
.overview-matrix th, .overview-matrix td { padding: 5px 4px; vertical-align: middle; text-align: center; }
.overview-matrix thead th { white-space: normal; overflow-wrap: anywhere; text-transform: none; letter-spacing: 0; line-height: 1.17; }
.overview-matrix th:first-child {
  position: sticky; left: 0; z-index: 1; width: 156px; padding-left: 9px;
  background: var(--panel); text-align: left; box-shadow: 1px 0 var(--border);
}
.overview-matrix .category-icon { width: 16px; height: 16px; vertical-align: middle; }
.overview-matrix thead th > .category-icon { display: block; margin: 0 auto 4px; }
.overview-matrix tbody th { font-size: 11px; }
.overview-matrix tbody th > .category-icon { margin-right: 4px; }
.overview-matrix td { color: var(--muted); font-variant-numeric: tabular-nums; }
.overview-matrix td[data-matrix-primary] {
  color: var(--text); font-weight: 700; background: color-mix(in srgb, var(--runtime-edge) 14%, var(--panel));
}
.overview-matrix td[data-matrix-primary="0"] { color: var(--muted); font-weight: 400; background: transparent; }
.overview-matrix td[data-matrix-same] { background: var(--idle-bg); }
.overview-matrix td[data-matrix-dev-only] { background: color-mix(in srgb, var(--runtime-edge) 8%, var(--panel)); }
.category-overview:not([data-overview-development]) .overview-matrix td[data-matrix-dev-only] { background: transparent; }
.category-overview[data-overview-development] [data-count-kind="primary"],
.category-overview:not([data-overview-development]) [data-count-kind="all"] { display: none; }
.overview-mobile-arrow { display: none; }
@media (max-width: 720px) {
  .category-overview { padding: 13px 10px; }
  .overview-flow { grid-template-columns: minmax(0, 1fr); min-width: 0; row-gap: 4px; }
  .overview-column-label { margin: 0; padding-bottom: 4px; text-align: left; }
  .overview-incoming, .overview-selected, .overview-outgoing { grid-column: 1; }
  .overview-column.overview-incoming, .overview-empty.overview-incoming { grid-row: 2; }
  .overview-mobile-arrow {
    display: block; grid-column: 1; justify-self: center;
    color: var(--runtime-edge); font-size: 19px; line-height: 1.1;
  }
  .overview-mobile-arrow.incoming { grid-row: 3; }
  .overview-column-label.overview-selected { grid-row: 4; }
  .overview-center { grid-row: 5; min-height: 56px; }
  .overview-mobile-arrow.outgoing { grid-row: 6; }
  .overview-column-label.overview-outgoing { grid-row: 7; }
  .overview-column.overview-outgoing, .overview-empty.overview-outgoing { grid-row: 8; }
  .overview-fan { display: none; }
  .overview-column { gap: 4px; }
  .overview-node { height: 38px; }
  .overview-node.development { border-inline-start: 2px dashed var(--muted); }
}

.graph-panel { padding: 12px; }
.relationship-svg { display: block; width: 100%; min-width: 1000px; color: var(--text); }
.category-boundary { fill: var(--idle-bg); stroke: var(--border); stroke-width: 2; }
.graph-node rect { fill: var(--panel); stroke: var(--accent); stroke-width: 1.5; }
.graph-node.external { opacity: .7; }
.graph-node.external rect { stroke-dasharray: 5 4; }
.graph-node.external .node-label { height: 60px; box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: 9px; text-align: center; }
.node-label.package-graph-label { height: 60px; display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: center; gap: 9px; }
.package-graph-label .icon { width: 20px; height: 20px; object-fit: contain; }
.node-label { font: 12px/1.3 system-ui, sans-serif; overflow-wrap: anywhere; padding: 9px 12px; color: var(--text); }
.node-label strong { display: block; font-size: 12px; }
.node-label strong.graph-name { display: flex; }
.node-label .graph-name > a:first-child { min-width: 0; }
.node-label small { display: block; margin-top: 5px; font-size: 10px; }
.graph-node:has(a:hover) rect, .graph-node:has(a:focus-visible) rect { stroke-width: 3; }
.graph-edge { fill: none; stroke: var(--runtime-edge); stroke-width: 1.5; }
.graph-edge.aggregate { stroke-width: 2; }
.graph-edge.development { stroke: var(--muted); stroke-width: .75; stroke-dasharray: 6 4; }
.graph-edge.aggregate.development { stroke-width: 1; }
.development-toggle { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
.graph-text { fill: var(--text); font: 12px system-ui, sans-serif; }
.edge-count { fill: var(--panel); stroke: var(--runtime-edge); }
.edge-count.development { stroke: var(--border); }
.edge-count-label { cursor: help; }
/* Hovering a box copies its arrows into this layer, above the other arrows. */
.edge-highlight-layer { pointer-events: none; }
.edge-highlight-layer .graph-edge, .edge-highlight-layer .edge-count { stroke: var(--highlight); }
.graph-node.highlight rect { stroke: var(--highlight); stroke-width: 3; }
.edge-tooltip {
  position: fixed; z-index: 20; max-width: min(440px, calc(100vw - 16px)); padding: 8px 12px;
  border: 1px solid var(--border); border-radius: 8px; background: var(--panel); color: var(--text);
  box-shadow: 0 6px 20px rgba(10, 15, 30, .25); font-size: 12px; overflow-wrap: anywhere; pointer-events: none;
}
.edge-tooltip ul { margin: 6px 0 0; padding-left: 18px; }
.edge-tooltip li { margin: 3px 0; }
.relationship-details { margin: 14px 0; font-size: 13px; }
.relationship-details summary { cursor: pointer; color: var(--accent); }
.relationship-details ul { padding-left: 22px; overflow-wrap: anywhere; }
.relationship-details li { margin: 5px 0; }
.relation-note { font-size: 12px; color: var(--muted); }
dialog.relationship-dialog {
  width: min(1200px, 94vw); max-height: 92dvh; padding: 0;
  overflow: auto; overscroll-behavior: contain;
  border: 1px solid var(--border); border-radius: 16px;
  background: var(--bg); color: var(--text); box-shadow: var(--shadow);
}
dialog::backdrop { background: rgba(10, 15, 30, .58); }
html.modal-open { overflow: hidden; scrollbar-gutter: stable; }
.dialog-toolbar {
  position: sticky; top: 0; z-index: 10; display: flex; align-items: center;
  justify-content: space-between; gap: 12px; padding: 12px 18px;
  background: var(--panel); border-bottom: 1px solid var(--border);
}
.dialog-category { display: inline-block; max-width: 100%; }
.dialog-toolbar h2 { margin: 0; font-size: 17px; line-height: 1.4; overflow-wrap: anywhere; }
.dialog-close { flex: none; white-space: nowrap; font: inherit; padding: 7px 14px; border: 1px solid var(--border); border-radius: 8px; background: var(--panel); color: var(--text); cursor: pointer; }
.dialog-body { padding: 18px; }
.dialog-body section { margin-bottom: 0; }
.dialog-body h3 { margin: 0 0 4px; font-size: 21px; }
.graph-secondary { margin-top: 18px; border-top: 1px solid var(--border); padding-top: 14px; }
.graph-secondary > p { font-size: 13px; margin: 6px 0; }
.graph-help { font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.category-heading { display: flex; gap: 10px; align-items: center; margin-bottom: 4px; }
.category-heading h4 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 19px; }
.category-graph {
  display: inline-flex; justify-content: center; align-items: center; flex: none;
  width: 36px; height: 36px; padding: 7px; cursor: pointer; color: var(--accent);
  background: var(--panel); border: 1px solid var(--border); border-radius: 9px;
}
.category-graph:hover { background: var(--idle-bg); border-color: var(--accent); }
.category-graph svg { width: 20px; height: 20px; }

footer { color: var(--muted); font-size: 13px; border-top: 1px solid var(--border); padding-top: 18px; }
tr[hidden], section[hidden] { display: none; }

a:focus-visible, button:focus-visible, select:focus-visible, summary:focus-visible {
  outline: 3px solid var(--accent); outline-offset: 3px;
}
.main-content > h2 { font-size: 25px; margin: 0 0 8px; }
.view-status { color: var(--muted); font-size: 13px; }
.data-as-of { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
.data-warning { padding: 10px 12px; border: 1px solid var(--warn-fg); border-radius: 8px; color: var(--warn-fg); background: var(--warn-bg); }
[hidden] { display: none !important; }
@media (max-width: 960px) {
  .catalog-layout { grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .category-toc { position: static; max-height: none; }
  .category-toc ul { display: flex; flex-wrap: wrap; gap: 4px 8px; }
  .category-toc a { border: 1px solid var(--border); }
}
@media (max-width: 600px) {
  .wrap { padding-left: 12px; padding-right: 12px; }
  header.hero { padding-top: 24px; gap: 12px; }
  header.hero h1 { font-size: 24px; }
  .hero .mark { width: 42px; height: 42px; }
  .page-nav { gap: 4px; font-size: 13px; }
  .page-nav a { padding: 8px; gap: 4px; }
  .page-nav .category-icon { display: none; }
  .page-nav-all { margin-inline-start: 0; }
  .toolbar { position: static; }
  #package-list section[data-category], #package-list tr[id], #package-list .work-editions li[id], #package-list .practice-file[id] { scroll-margin-top: 16px; }
  .package-group > header { padding: 14px; }
  .package-group > header :is(h2, h3) { font-size: 21px; }
  .dialog-body { padding: 12px; }
  .dialog-toolbar { padding: 10px 12px; }
  .toolbar input[type=search] { min-width: 0; width: 100%; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stat { min-width: 0; padding: 8px; }
  .stat b { font-size: 20px; }
  .stat span.label { font-size: 11px; }
}
`;

/** Chooses the language before first paint, so the page never flashes. */
const EARLY_SCRIPT = `
try {
  var saved = localStorage.getItem('lang');
  document.documentElement.lang =
    saved || ((navigator.language || 'en').toLowerCase().startsWith('ja') ? 'ja' : 'en');
} catch (e) {}
`;

const SCRIPT = `
const search = document.getElementById('q');
const filters = [...document.querySelectorAll('[data-filter]')];
const showExternal = document.getElementById('external');
// The language switch lives in the shared header, which reports presses.
const header = document.querySelector('turbowarp-plus-header');
const categorySections = [...document.querySelectorAll('#package-list section[data-category]')];
const tocLinks = [...document.querySelectorAll('.category-toc a[data-category-link]')];
const toolbar = document.querySelector('.toolbar');

function updateCurrentCategory() {
  const visible = categorySections.filter((section) => !section.hidden);
  const top = getComputedStyle(toolbar).position === 'sticky' ? toolbar.getBoundingClientRect().height + 24 : 24;
  let current = visible[0];
  for (const section of visible) {
    if (section.getBoundingClientRect().top <= top) current = section;
    else break;
  }
  for (const link of tocLinks) {
    if (link.dataset.categoryLink === current?.dataset.category) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

let scrollPending = false;
window.addEventListener('scroll', () => {
  if (scrollPending) return;
  scrollPending = true;
  requestAnimationFrame(() => { updateCurrentCategory(); scrollPending = false; });
}, { passive: true });
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--toolbar-height', toolbar.getBoundingClientRect().height + 'px');
  updateCurrentCategory();
}).observe(toolbar);

const PLACEHOLDER = {
  en: 'Filter by name or description…',
  ja: '名前や説明で絞り込み…',
};

function setLang(lang) {
  document.documentElement.lang = lang;
  search.placeholder = PLACEHOLDER[lang];
  const pageTitle = document.querySelector('h1[data-site-title] [lang="' + lang + '"]');
  if (pageTitle) document.title = pageTitle.textContent + ' · ' + pageTitle.parentElement.dataset.siteTitle;
  for (const button of document.querySelectorAll('.demo-play')) {
    button.title = button.hasAttribute('data-course-story')
      ? (lang === 'ja' ? 'TurboWarp-Plus-Editorで紙芝居を開く' : 'Open story in TurboWarp-Plus-Editor')
      : (lang === 'ja' ? 'TurboWarp-Plus-Editorでデモを開く' : 'Open demo in TurboWarp-Plus-Editor');
  }
  for (const option of document.querySelectorAll('.course-controls option')) option.textContent = option.dataset[lang];
  if (header) header.setAttribute('site-lang', lang);
  try { localStorage.setItem('lang', lang); } catch (e) {}
}

function apply() {
  const needle = search.value.trim().toLowerCase();
  const active = filters.filter((f) => f.checked).map((f) => f.dataset.filter);

  let matching = 0;
  const selected=(id)=>document.getElementById(id)?.value || '';
  const courseRows=[...document.querySelectorAll('tr[data-course-id]')];
  const matchedCourses=new Set();
  if(courseRows.length){
    const order=selected('course-sort');
    const locale=document.documentElement.lang;
    const collator=new Intl.Collator(locale,{numeric:true});
    const suggested=(a,b)=>Number(a.dataset.courseRank)-Number(b.dataset.courseRank)||Number(a.dataset.courseOrder)-Number(b.dataset.courseOrder);
    courseRows.sort((a,b)=>{
      if(order==='title') return collator.compare(a.dataset[locale==='ja'?'courseTitleJa':'courseTitleEn'],b.dataset[locale==='ja'?'courseTitleJa':'courseTitleEn'])||suggested(a,b);
      if(order==='entry'||order==='exit') return Number(a.dataset[order==='entry'?'courseEntryRank':'courseExitRank'])-Number(b.dataset[order==='entry'?'courseEntryRank':'courseExitRank'])||suggested(a,b);
      if(order==='units-asc'||order==='units-desc'){
        if(!a.dataset.courseUnits||!b.dataset.courseUnits) return Number(!a.dataset.courseUnits)-Number(!b.dataset.courseUnits)||suggested(a,b);
        return (Number(a.dataset.courseUnits)-Number(b.dataset.courseUnits))*(order==='units-asc'?1:-1)||suggested(a,b);
      }
      return suggested(a,b);
    });
    for(const row of courseRows)row.parentElement.append(row);
  }
  for (const section of categorySections) {
    let shown = 0;
    for (const row of section.querySelectorAll('tbody tr')) {
      let metadataMatch = true;
      if(row.dataset.courseId){
        const units=JSON.parse(row.dataset.courseLearning);
        const matches=units.filter(u=>(!selected('course-level')||u.stage===selected('course-level')) &&
          (!selected('course-skill')||u.priorSkills.includes(selected('course-skill'))) &&
          (!selected('course-environment')||u.environments.includes(selected('course-environment'))));
        const matchedIds=new Set(matches.map(u=>u.id));
        for(const li of row.querySelectorAll('[data-learning-unit]'))li.hidden=!matchedIds.has(li.dataset.learningUnit);
        const count=row.querySelector('[data-course-match-count]');
        if(count)count.textContent=document.documentElement.lang==='ja'?'（該当 '+matches.length+' / '+units.length+' 単元）':' ('+matches.length+' / '+units.length+' units match)';
        metadataMatch=['Group','Kind','Entry','Exit'].every(key=>!selected('course-'+key.toLowerCase())||row.dataset['course'+key]===selected('course-'+key.toLowerCase())) &&
          (!selected('course-tag')||JSON.parse(row.dataset.courseTags).includes(selected('course-tag'))) && matches.length>0;
      }
      const visible = metadataMatch && [row, ...row.querySelectorAll('.practice-file')].some((item) =>
        (!needle || item.dataset.search.includes(needle)) &&
        active.every((flag) => item.dataset.flags.split(' ').includes(flag)));
      row.hidden = !visible;
      if (visible) { shown++; if(row.dataset.courseId)matchedCourses.add(row.dataset.courseId); }
    }
    let matchedSet = false;
    for (const item of section.querySelectorAll('[data-meta-search]')) {
      item.hidden = active.length > 0 || Boolean(needle && !item.dataset.metaSearch.includes(needle));
      if (!item.hidden) { matchedSet = true; matching++; }
    }
    section.hidden = shown === 0 && !matchedSet;
    matching += shown;
  }
  for (const link of tocLinks) {
    link.parentElement.hidden = document.getElementById('category-' + link.dataset.categoryLink).hidden;
  }
  for (const group of document.querySelectorAll('.package-group')) {
    group.hidden = ![...group.querySelectorAll('section[data-category]')].some((section) => !section.hidden);
  }
  for (const group of document.querySelectorAll('.toc-group')) {
    group.hidden = ![...group.querySelectorAll('li')].some((item) => !item.hidden);
  }
  for(const node of document.querySelectorAll('[data-course-node]')) node.classList.toggle('is-unmatched', !matchedCourses.has(node.dataset.courseNode));
  updateCurrentCategory();
  document.getElementById('view-status').textContent = document.documentElement.lang === 'ja'
    ? matching + ' 件が一致' : matching + (document.querySelector('[data-work]') ? ' items match' : ' packages match');
}


const overview = document.querySelector('.category-overview');
if (overview) {
  const views = [...overview.querySelectorAll('[data-overview-category]')];
  const selectors = [...overview.querySelectorAll('[data-overview-picker]')];
  const development = overview.querySelector('[data-overview-show-dev]');
  const scroll = overview.querySelector('.overview-scroll');
  const scrollHint = overview.querySelector('.overview-scroll-hint');
  let selected = selectors[0].value;
  function updateScrollHint() {
    const overflow = scroll.scrollWidth > scroll.clientWidth;
    scrollHint.hidden = !overflow;
    scroll.tabIndex = overflow ? 0 : -1;
  }
  function showOverview() {
    const mode = development.checked ? 'all' : 'primary';
    overview.toggleAttribute('data-overview-development', development.checked);
    for (const view of views) view.hidden = view.dataset.overviewCategory !== selected || view.dataset.overviewMode !== mode;
    for (const dropdown of selectors) dropdown.value = selected;
    updateScrollHint();
  }
  for (const dropdown of selectors) dropdown.addEventListener('change', () => {
    selected = dropdown.value;
    showOverview();
  });
  development.addEventListener('change', showOverview);
  overview.addEventListener('click', (event) => {
    const node = event.target.closest('[data-overview-select]');
    if (!node) return;
    selected = node.dataset.overviewSelect;
    showOverview();
    selectors.find((dropdown) => dropdown.lang === document.documentElement.lang)?.focus();
  });
  new ResizeObserver(updateScrollHint).observe(scroll);
  showOverview();
}

// Keep bookmarks to the former combined list working, including individual DSL editions.
const workDestinations = new Map();
for (const link of document.querySelectorAll('.page-nav a[data-anchors]')) {
  for (const id of link.dataset.anchors.split(' ')) workDestinations.set(id, link.href);
}
function followWorkBookmark() {
  if(location.hash==='#category-in-development' && document.getElementById('category-measurement-apps')){location.replace('#category-measurement-apps');return;}
  const page = workDestinations.get(location.hash.slice(1));
  if (page) location.replace(page + location.hash);
}
window.addEventListener('hashchange', followWorkBookmark);
followWorkBookmark();

const dialogState = new WeakMap();
function listDestination(link) {
  if (link.dataset.listPackage) return document.getElementById('package-' + link.dataset.listPackage);
  const sections = categorySections.filter((section) => section.dataset.sourceCategory?.split(' ').includes(link.dataset.listCategory));
  return sections.find((section) => !section.hidden) || sections[0];
}
function revealListDestination(target) {
  if (target.hidden || target.closest('[hidden]')) {
    search.value = '';
    for (const filter of filters) filter.checked = false;
    apply();
  }
  history.replaceState(null, '', '#' + target.id);
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
for (const link of document.querySelectorAll('.meta-extension a[href^="#"], a[href^="#set-"]')) {
  link.addEventListener('click', event => {
    const target = document.getElementById(link.hash.slice(1));
    if (!target) return;
    event.preventDefault();
    if (target.tagName === 'DETAILS') target.open = true;
    revealListDestination(target);
  });
}
for (const link of document.querySelectorAll('[data-list-category], [data-list-package]')) {
  const destination = listDestination(link);
  if (!destination) {
    const id = link.dataset.listPackage ? 'package-' + link.dataset.listPackage : 'category-' + link.dataset.listCategory;
    const page = workDestinations.get(id);
    if (page) link.href = page + '#' + id;
    continue;
  }
  link.href = '#' + destination.id;
  link.addEventListener('click', (event) => {
    const target = listDestination(link);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const dialog = link.closest('dialog[open]');
    if (dialog) {
      dialogState.set(dialog, { ...dialogState.get(dialog), destination: target });
      dialog.close();
    } else revealListDestination(target);
  });
}
window.addEventListener('resize', () => {
  const panel = document.querySelector('.relationship-dialog[open] .graph-variant:not([hidden]) .graph-panel');
  if (panel) panel.scrollLeft = (panel.scrollWidth - panel.clientWidth) / 2;
});
for (const button of document.querySelectorAll('[data-graph-open]')) {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const dialog = document.getElementById(button.dataset.graphOpen);
    dialogState.set(dialog, { opener: button, x: scrollX, y: scrollY });
    dialog.showModal();
    dialog.scrollTop = 0;
    document.documentElement.classList.add('modal-open');
    const panel = dialog.querySelector('.graph-variant:not([hidden]) .graph-panel');
    if (!panel.dataset.positioned) {
      panel.scrollLeft = (panel.scrollWidth - panel.clientWidth) / 2;
      panel.dataset.positioned = 'true';
    }
  });
}
for (const dialog of document.querySelectorAll('.relationship-dialog')) {
  dialog.querySelector('[data-show-dev]').addEventListener('change', (event) => {
    const mode = event.target.checked ? 'all' : 'primary';
    for (const variant of dialog.querySelectorAll('.graph-variant')) variant.hidden = variant.dataset.graphMode !== mode;
    const panel = dialog.querySelector('.graph-variant:not([hidden]) .graph-panel');
    if (!panel.dataset.positioned) {
      panel.scrollLeft = (panel.scrollWidth - panel.clientWidth) / 2;
      panel.dataset.positioned = 'true';
    }
  });
  dialog.querySelector('[data-graph-close]').addEventListener('click', () => dialog.close());
  // A count shows its package pairs while the pointer is on it. A touch has no
  // hover, so its tooltip stays until the next press elsewhere.
  let tooltip = null;
  const hideTooltip = () => { if (tooltip) tooltip.hidden = true; tooltip = null; };
  for (const label of dialog.querySelectorAll('.edge-count-label')) {
    label.addEventListener('pointerenter', () => {
      hideTooltip();
      tooltip = document.getElementById(label.dataset.tooltip);
      tooltip.style.left = tooltip.style.top = '0';
      tooltip.hidden = false;
      const box = label.getBoundingClientRect();
      const left = box.left + box.width / 2 - tooltip.offsetWidth / 2;
      const above = box.top - tooltip.offsetHeight - 8;
      tooltip.style.left = Math.max(8, Math.min(left, innerWidth - tooltip.offsetWidth - 8)) + 'px';
      tooltip.style.top = (above < 8 ? box.bottom + 8 : above) + 'px';
    });
    label.addEventListener('pointerleave', (event) => { if (event.pointerType !== 'touch') hideTooltip(); });
  }
  dialog.addEventListener('pointerdown', (event) => { if (!event.target.closest('.edge-count-label')) hideTooltip(); });
  dialog.addEventListener('scroll', hideTooltip, true);
  dialog.addEventListener('close', hideTooltip);
  // Pointing at a box, or focusing a package link, paints the box and every
  // arrow that touches it in the highlight colour, on top of the other arrows.
  for (const svg of dialog.querySelectorAll('.relationship-svg')) {
    const layer = svg.querySelector('.edge-highlight-layer');
    for (const node of svg.querySelectorAll('.graph-node')) {
      const repo = node.dataset.repo && CSS.escape(node.dataset.repo);
      const selector = repo
        ? '[data-edge-source="' + repo + '"], [data-edge-target="' + repo + '"], [data-central-repo="' + repo + '"]'
        : '[data-external-category="' + CSS.escape(node.dataset.category) + '"][data-direction="' + node.dataset.direction + '"]';
      const on = () => {
        node.classList.add('highlight');
        layer.replaceChildren(...[...svg.querySelectorAll(selector)].filter((element) => !layer.contains(element))
          .map((element) => element.cloneNode(true)));
      };
      const off = () => { node.classList.remove('highlight'); layer.replaceChildren(); };
      node.addEventListener('pointerenter', on);
      node.addEventListener('pointerleave', off);
      node.addEventListener('focusin', on);
      node.addEventListener('focusout', off);
    }
  }
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll('a[href], button, summary, [tabindex]')]
      .filter((element) => element.tabIndex >= 0 && !element.disabled && element.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first?.focus();
    }
  });
  // Native showModal supplies background inertness and Escape. A click that
  // both starts and ends on the backdrop also closes the graph; a drag that
  // leaves the dialog, or a click on its scrollbar, does not.
  const onBackdrop = (event) => {
    const box = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < box.left || event.clientX > box.right
      || event.clientY < box.top || event.clientY > box.bottom);
  };
  let pressedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => { pressedOnBackdrop = onBackdrop(event); });
  dialog.addEventListener('click', (event) => {
    if (pressedOnBackdrop && onBackdrop(event)) dialog.close();
    pressedOnBackdrop = false;
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('modal-open');
    const state = dialogState.get(dialog);
    if (state?.destination) {
      revealListDestination(state.destination);
      return;
    }
    state?.opener.focus({ preventScroll: true });
    if (state) window.scrollTo(state.x, state.y);
  });
}

for (const chip of document.querySelectorAll('.chip.external')) {
  chip.hidden = true;
}
showExternal?.addEventListener('change', () => {
  for (const chip of document.querySelectorAll('.chip.external')) {
    chip.hidden = !showExternal.checked;
  }
});
search.addEventListener('input', apply);
for(const control of document.querySelectorAll('.course-controls select')) control.addEventListener('change',apply);
document.getElementById('course-reset')?.addEventListener('click',()=>{
  search.value=''; for(const f of filters)f.checked=false; for(const select of document.querySelectorAll('.course-controls select'))select.selectedIndex=0; apply();
});
const courseGraph=document.querySelector('.course-graph');
if(courseGraph){
  const panel=document.getElementById('course-selection'), hint=panel.innerHTML;
  let selected;
  const highlight=(id)=>{
    const related=new Set(id?[id]:[]);
    for(const edge of courseGraph.querySelectorAll('.course-edge')){
      const active=Boolean(id && [edge.dataset.courseFrom,edge.dataset.courseTo].includes(id));
      edge.classList.toggle('is-related',active);
      if(active){related.add(edge.dataset.courseFrom);related.add(edge.dataset.courseTo);}
    }
    courseGraph.classList.toggle('has-selection',Boolean(id));
    for(const node of courseGraph.querySelectorAll('[data-course-node]')) node.classList.toggle('is-related',related.has(node.dataset.courseNode));
  };
  const relations=(id)=>document.querySelector('[data-course-relations="'+id+'"]');
  const select=(id)=>{
    selected=selected===id?undefined:id;
    for(const button of document.querySelectorAll('[data-course-select]')) button.setAttribute('aria-pressed',String(button.dataset.courseSelect===selected));
    highlight(selected);
    if(!selected){panel.innerHTML=hint;return;}
    const source=relations(selected), next=source.dataset.courseNext.split(' ').filter(Boolean);
    panel.innerHTML=source.innerHTML;
    if(next.length){
      const row=document.createElement('p'); row.className='course-next';
      row.innerHTML='<strong><span lang="en">Leads to: </span><span lang="ja">次に進める講座：</span></strong>'+next.map(n=>relations(n).querySelector('a').outerHTML).join(' · ');
      panel.append(row);
    }
  };
  document.querySelector('.course-paths').addEventListener('click',e=>{
    const button=e.target.closest('[data-course-select]'); if(!button)return;
    select(button.dataset.courseSelect);
    // On phones the list is longer than the screen, so show the answer under the chosen course.
    const item=button.closest('[data-course-step]');
    if(item&&selected)item.append(panel); else courseGraph.closest('details').append(panel);
  });
  const at=e=>e.target.closest?.('[data-course-node]')?.dataset.courseNode;
  // A chosen course stays highlighted, so the graph and the explanation always describe the same one.
  courseGraph.addEventListener('mouseover',e=>highlight(selected??at(e)));
  courseGraph.addEventListener('mouseleave',()=>highlight(selected));
  courseGraph.addEventListener('focusin',e=>highlight(selected??at(e)));
  courseGraph.addEventListener('focusout',()=>highlight(selected));
}
for (const f of filters) f.addEventListener('change', apply);
document.addEventListener('turbowarp-plus:language', (event) => {
  setLang(event.detail.lang);
  apply();
});

setLang(document.documentElement.lang === 'ja' ? 'ja' : 'en');
apply();
`;

function demoCell(pkg: Pick<DashboardPackage, 'demo' | 'label' | 'category'>, editorUrl: string, story = pkg.category === 'courses') {
  const empty = '<span class="muted">—</span>';
  if (!pkg.demo) return empty;
  let editor: URL;
  try {
    const project = new URL(pkg.demo.projectUrl);
    editor = new URL(editorUrl);
    if (project.protocol !== 'https:' || project.username || project.password ||
        editor.protocol !== 'https:' || editor.username || editor.password) return empty;
    editor.searchParams.set('project_url', project.href);
    editor.searchParams.set('project_title', pkg.demo.title);
  } catch {
    return empty;
  }
  const label = esc(`${pkg.label}: ${pkg.demo.title}`);
  return `<a class="demo-play twpe-edit-button twpe-edit-button--small" href="${esc(editor.href)}" target="_blank" rel="noopener noreferrer" title="Open ${story ? 'story' : 'demo'} in TurboWarp-Plus-Editor"${story ? ' data-course-story' : ''}>
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>
    <span>${story ? t('Open story', '紙芝居を開く') : t('Demo', 'デモ')}</span>
    <span class="sr-only">${t(`: ${label}; open in TurboWarp-Plus-Editor (new tab)`, `：${label}、TurboWarp-Plus-Editorで開く（新しいタブ）`)}</span>
  </a>`;
}

function issuesCell(pkg: DashboardPackage) {
  const count = pkg.github?.openIssues ?? 0;
  const repo = publicHttps(pkg.github?.url)?.replace(/\/$/, '');
  if (!count || !repo) return `<span class="muted">${count}</span>`;
  return `<a class="tag warn" href="${esc(`${repo}/issues`)}">${count}</a>`;
}

function pullsCell(pkg: DashboardPackage) {
  const count = pkg.github?.openPullRequests ?? 0;
  const repo = publicHttps(pkg.github?.url)?.replace(/\/$/, '');
  if (!count || !repo) return `<span class="muted">${count}</span>`;
  return `<a class="tag warn" href="${esc(`${repo}/pulls`)}">${count}</a>`;
}

function revisionCell(pkg: DashboardPackage) {
  const rev = pkg.revision;
  if (!rev || rev.state === 'empty') return '<span class="muted">—</span>';

  const tag = rev.tag?.name ? esc(rev.tag.name) : '';
  const when = relativeDate(rev.head?.committedDate);

  if (rev.state === 'fork') {
    const upstream = rev.upstream;
    if (!upstream || upstream.aheadBy == null || upstream.behindBy == null) {
      return `<span class="tag warn">${t('fork comparison unavailable', '上流との比較は未取得')}</span><span class="sub">${when}</span>`;
    }
    const same = upstream.aheadBy === 0 && upstream.behindBy === 0;
    const label = same ? t('matches upstream', '上流と同一') :
      t(`${upstream.aheadBy} ahead / ${upstream.behindBy} behind upstream`, `上流比 ${upstream.aheadBy} 先行 / ${upstream.behindBy} 遅れ`);
    const url = `https://github.com/${upstream.repository}`;
    return `<span class="tag ${same ? 'ok' : 'warn'}">${label}</span><span class="sub"><a href="${esc(url)}">${esc(upstream.repository)}</a> · ${esc(upstream.branch)}</span>`;
  }
  if (rev.state === 'untagged') {
    return `<span class="tag">${t('untagged', 'タグなし')}</span><span class="sub">${when}</span>`;
  }
  if (rev.state === 'released') {
    return `<span class="tag ok">${tag}</span><span class="sub">${t('tip is tagged', '先頭にタグあり')}</span>`;
  }

  const ahead =
    rev.aheadBy == null
      ? t('ahead', '先行')
      : t(`${rev.aheadBy} ahead`, `${rev.aheadBy} コミット先行`);
  return `<span class="tag warn">${ahead}</span><span class="sub">${t(`since ${tag}`, `${tag} 以降`)} · ${when}</span>`;
}

const PAGES_LABEL: Record<string, [string, string]> = {
  live: ['live', '公開中'],
  built: ['built', 'ビルド済'],
  building: ['building', 'ビルド中'],
  errored: ['errored', 'エラー'],
  down: ['down', '応答なし'],
  unknown: ['unknown', '不明'],
};

function pageThumbnail(url: string, thumb: Thumbnail | undefined, label: string): string {
  if (!thumb?.light) return '';
  const link = (href: string, light: string, dark: string | null, lang?: string) => {
    const source = dark ? `<source media="(prefers-color-scheme: dark)" srcset="${esc(dark)}">` : '';
    return `<a class="page-thumbnail"${lang ? ` lang="${lang}"` : ''} href="${esc(href)}"><picture>${source}<img class="thumb" loading="lazy" src="${esc(light)}" alt="${esc(label)}"></picture></a>`;
  };
  if (!thumb.japanese) return link(url, thumb.light, thumb.dark);
  const ja = thumb.japanese;
  return link(thumb.englishUrl ?? url, thumb.light, thumb.dark, 'en') + link(ja.url, ja.light, ja.dark, 'ja');
}

function pagesCell(pkg: DashboardPackage, thumb: Thumbnail | undefined) {
  const pages = pkg.pages;
  if (!pages?.enabled) return '<span class="muted">—</span>';

  const url = pages.url ?? pkg.github?.homepageUrl;
  // GitHub only reports `status` for legacy builds; for workflow-deployed
  // sites we go by whether the site actually answered when we asked.
  const status =
    pages.status ?? (pages.live === true ? 'live' : pages.live === false ? 'down' : 'unknown');
  const badgeClass =
    status === 'built' || status === 'live'
      ? 'ok'
      : status === 'errored' || status === 'down'
        ? 'bad'
        : 'warn';
  const [en, ja] = PAGES_LABEL[status] ?? [status, status];
  const label = t(esc(en), esc(ja));

  const course = pkg.category === 'courses';
  if (!url || (course && pages.live !== true)) return `<span class="tag ${badgeClass}">${label}</span>`;

  const linkLabel = course
    ? `${t('Read guide', '解説を読む')}<span class="sr-only">${t(`: ${esc(pkg.label)}`, `：${esc(pkg.label)}`)}</span>`
    : label;
  const badge = `<a class="tag ${badgeClass}" href="${esc(url)}">${linkLabel}</a>`;
  return pageThumbnail(url, thumb, `${pkg.label} home page`) + badge;
}

function npmCell(pkg: DashboardPackage) {
  const npm: Partial<NpmStatus> = pkg.npm ?? {};
  if (npm.notAPackage) {
    const reason = npm.reason ? t(esc(npm.reason.en), esc(npm.reason.ja)) :
      t('distribution reason not recorded', '配布方式の理由が未記録');
    return `<span class="muted">—<span class="sub">${t('not an npm package', 'npm 対象外')}</span></span><span class="sub${npm.reason ? '' : ' tag warn'}">${reason}</span>`;
  }
  if (!npm.published) {
    return `<span class="tag bad">${t('unpublished', '未公開')}</span>`;
  }

  const href = `https://www.npmjs.com/package/${npm.name}`;
  const parts = [`<a class="tag ok" href="${esc(href)}">${esc(npm.latest ?? '?')}</a>`];
  if (npm.deprecated) parts.push(`<span class="tag bad">${t('deprecated', '非推奨')}</span>`);

  if (npm.matchesTag === false) {
    const tag = esc(pkg.revision?.tag?.name ?? '');
    parts.push(
      `<span class="sub">⚠️ ${t(`tag ${tag} ≠ npm`, `タグ ${tag} ≠ npm`)}</span>`,
    );
  } else {
    parts.push(`<span class="sub">${relativeDate(npm.lastPublishedAt)}</span>`);
  }
  return parts.join(' ');
}

function depsCell(pkg: DashboardPackage) {
  const deps = pkg.dependencies ?? [];
  if (!deps.length) return '<span class="muted">—</span>';

  const order = { prod: 0, peer: 1, optional: 2, dev: 3 };
  const chips = [...deps]
    .sort(
      (a, b) =>
        Number(b.family) - Number(a.family) ||
        order[a.kind] - order[b.kind] ||
        a.name.localeCompare(b.name),
    )
    .map((dep) => {
      const classes = ['chip'];
      if (dep.local) classes.push('local');
      else if (dep.stale) classes.push('stale');
      else if (dep.family) classes.push('family');
      else classes.push('external');

      const short = dep.name.startsWith('@') ? dep.name.split('/')[1] : dep.name;
      const mark = dep.local ? '💀' : dep.stale ? '⚠️' : '';
      // A tooltip cannot hold two languages, so this one is built from the
      // names and numbers themselves rather than from sentences.
      const title = [
        dep.name,
        dep.range,
        dep.latest && dep.latest !== dep.wanted ? `→ ${dep.latest}` : null,
        `(${dep.kind})`,
        dep.local ? '💀' : null,
        dep.stale ? '⚠️' : null,
        dep.missing ? '404' : null,
      ]
        .filter(Boolean)
        .join(' ');

      const href = `https://www.npmjs.com/package/${dep.name}`;
      return `<a class="${classes.join(' ')}" href="${esc(href)}" title="${esc(title)}">${esc(short)}@${esc(dep.range)}${mark}</a>`;
    });

  return `<div class="chips">${chips.join('')}</div>`;
}

function flagsFor(pkg: DashboardPackage) {
  const flags = [];
  if ((pkg.github?.openIssues ?? 0) > 0) flags.push('issues');
  if ((pkg.github?.openPullRequests ?? 0) > 0) flags.push('prs');
  if (pkg.revision?.state === 'unreleased') flags.push('unreleased');
  if (pkg.npm && !pkg.npm.published && !pkg.npm.notAPackage) flags.push('unpublished');
  if (pkg.pages?.enabled) flags.push('pages');
  if (pkg.dependencies?.some((d) => d.stale && d.family)) flags.push('stale-family');
  if (pkg.dependencies?.some((d) => d.stale && !d.family)) flags.push('stale-external');
  if (pkg.dependencies?.some((d) => d.local)) flags.push('local');
  return flags;
}

function sandboxBadge(pkg: DashboardPackage) {
  const inherited = pkg.unsandboxedRequiredBy?.length
    ? pkg.unsandboxedRequiredBy : undefined;
  const requirement = inherited ? 'required' : pkg.unsandboxed;
  if (!requirement) return '';
  const labels = {
    required: ['warn', '🔓', 'Without sandbox: required', 'サンドボックスなし：必須'],
    optional: ['idle', '◐', 'Without sandbox: optional', 'サンドボックスなし：任意'],
    'not-needed': ['ok', '🛡', 'Without sandbox: not needed', 'サンドボックスなし：不要'],
    unknown: ['idle', '?', 'Without sandbox: unknown', 'サンドボックスなし：不明'],
  } as const;
  const [style, icon, en, ja] = labels[requirement] ?? labels.unknown;
  const title = inherited ? ` title="${esc(inherited.join(', '))}"` : '';
  return `<div class="sandbox-status"><span class="tag ${style}"${title}><span aria-hidden="true">${icon}</span>${t(en, ja)}</span></div>`;
}

/** Which HTML exporter runs a project with this extension; nothing for a catalog without the classification. */
function packagingBadge(id: string | undefined) {
  const kinds = published?.display.packaging;
  if (!id || !kinds) return '';
  if (kinds.plusOnly.includes(id)) return `<a class="tag warn" href="#packaging-guide" data-packaging="plus-only">${
    t('Standard Packager: does not start', '標準Packager：起動しない')}</a>`;
  return kinds.standard.includes(id) ? `<a class="tag ok" href="#packaging-guide" data-packaging="standard">${
    t('Standard Packager: loads', '標準Packager：読み込める')}</a>` : '';
}

/** The rule behind the badges, by the kind of extension and by how the project stores it. */
function packagingGuide() {
  if (!published?.display.packaging) return '';
  const rows: [string, string, string, string, string, string][] = [
    ['Scratch and TurboWarp built-in blocks', 'ScratchとTurboWarpの標準ブロック', 'Starts', '起動する', 'Starts', '起動する'],
    ['Catalog extension, stored as “Data in the project JSON”', 'カタログの拡張（「作品 JSON 内のデータ」で保存）', 'Starts', '起動する', 'Starts', '起動する'],
    ['Catalog extension, stored in any other form', 'カタログの拡張（ほかの格納方式で保存）', 'Does not start', '起動しない', 'Starts', '起動する'],
    ['Included with Plus Editor', 'Plus Editor 同梱の拡張', 'Does not start', '起動しない', 'Starts', '起動する'],
  ];
  return `<details class="panel meta-extension"><summary><strong>${t('Which HTML export can I use?', 'どのHTML書き出しを使えるか')}</strong></summary>
    <table class="work-table" id="packaging-guide"><thead><tr><th>${t('Kind of extension', '拡張の種類')}</th><th>${t('Standard TurboWarp Packager', '標準のTurboWarp Packager')}</th><th>${t('Plus Editor HTML', 'Plus EditorのHTML')}</th></tr></thead><tbody>${
    rows.map(([en, ja, a, aJa, b, bJa]) => `<tr><td>${t(en, ja)}</td><td>${t(a, aJa)}</td><td>${t(b, bJa)}</td></tr>`).join('')}</tbody></table>
    <p>${t('One block of an extension that does not start stops the whole project. Starting does not promise that every block works: devices, networks and permissions depend on where the HTML is opened, so see the resource use of each extension.',
    '起動しない拡張のブロックが1つでもあると、作品全体が起動しません。起動しても、すべてのブロックが動くとは限りません。機器、通信、許可が必要なブロックはHTMLを開く環境によるので、各拡張の「リソースの利用」を確認してください。')}</p>
    <p>${t('The Plus Editor chooses its own HTML export for a project with an extension from the TurboWarp Plus list, or with included extensions only. If a project mixes blocks of included extensions with a custom extension added by address, and has none from the list, neither HTML works.',
    'Plus Editorは、TurboWarp Plusの一覧から追加した拡張がある作品と、同梱の拡張だけを使う作品を、自身のHTML書き出しに渡します。一覧の拡張がなく、同梱の拡張のブロックとURLで追加したカスタム拡張を併用した作品は、どちらのHTMLでも使えません。')}</p></details>`;
}

const categoryIconPaths: Record<string, string> = {
  toolchain: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
  'toolchain-components': 'm12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  'auxiliary-tools': 'M14 6l4 4M5 19l3-1 12-12-3-3L5 15z',
  'project-formats': 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6v6H9z',
  'host-ui': 'M3 4h14v12H3zM3 8h14M8 16v4h13V9h-4',
  foundation: 'M3 4h18v13H3zM8 21h8m-4-4v4M3 8h18',
  'editor-extensions': 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm11 3h5m-2.5-2.5v5',
  'editor-testing': 'M9 4h6m-5 0v6L5 18a1.2 1.2 0 0 0 1 2h12a1.2 1.2 0 0 0 1-2l-5-8V4M8 15h8',
  forks: 'M7 6a2 2 0 1 0 0 .01M7 18a2 2 0 1 0 0 .01M19 6a2 2 0 1 0 0 .01M7 8v8m12-8a5 5 0 0 1-5 5H7',
  shell: 'M3 5h18v14H3zM7 10l2 2-2 2m5 1h5',
  contracts: 'M8 5H5v14h3m8-14h3v14h-3m-5-4 2-6',
  data: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
  media: 'M3 5h18v14H3zM10 9l5 3-5 3z',
  spatial: 'm12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9',
  camera: 'M4 7h4l2-3h4l2 3h4v12H4zM15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  sensing: 'M4 16a8 8 0 0 1 16 0M7 16a5 5 0 0 1 10 0m-7 0a2 2 0 0 1 4 0m-2 4h.01',
  network: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z',
  wraps: 'M5 6h14v12H5zM9 10H3v11h11v-3M13 14h8V3H10v3',
  courses: 'm2 9 10-5 10 5-10 5L2 9Zm4 2v6q6 4 12 0v-6m4-2v7',
  kamishibai: 'M3 4h7a2 2 0 0 1 2 2v14a3 3 0 0 0-3-2H3zm18 0h-7a2 2 0 0 0-2 2v14a3 3 0 0 1 3-2h6z',
  'measurement-apps': 'M4 5h16v14H4zM8 9h8v6H8zM2 12h2m16 0h2',
  'communication-apps': 'M4 6h6v6H4zM14 12h6v6h-6zM10 9h5v3M9 12v3h5',
  'project-library': 'M4 4h16v16H4zM7 8h10M7 12h10M7 16h6',
  'site-infrastructure': 'M3 5h18v14H3zM3 9h18M7 7h.01M10 7h.01',
  'in-development': 'M4 19h16l-5-9h-6zm3-6h10M10 10l1-3h2l1 3M4 22h16',
  package: 'm12 3 8 4v10l-8 4-8-4V7zm-8 4 8 4 8-4m-8 4v10m-4-16 8 4',
};

function categoryIcon(id: string) {
  const d = Object.hasOwn(categoryIconPaths, id) ? categoryIconPaths[id] : categoryIconPaths.package;
  return `<svg class="category-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

function listJump(kind: 'category' | 'package', id: string, label: string) {
  const title = `Go to ${label} / ${label}へ移動`;
  return `<a class="graph-jump" href="#package-list" data-list-${kind}="${esc(id)}" title="${esc(title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7"/></svg><span class="sr-only">${t(`Go to ${esc(label)}`, `${esc(label)}へ移動`)}</span></a>`;
}

function packageIcon(pkg: DashboardPackage, asImage = false) {
  // Favicons stay in an image context; only vetted palette drawings can be inlined.
  const favicon = pkg.application || pkg.category === 'apps' ? pkg.pages?.svgFaviconUrl ?? pkg.pages?.faviconUrl : null;
  // The same icon appears in both graph variants. An image keeps its SVG IDs private.
  const source = favicon || (asImage && pkg.icon ? `data:image/svg+xml,${encodeURIComponent(pkg.icon)}` : null);
  return source
    ? `<img class="icon" src="${esc(source)}" alt="" width="20" height="20">`
    : pkg.icon ? `<span class="icon" aria-hidden="true">${pkg.icon}</span>` : '';
}

function publicHttps(value?: string | null): string | undefined {
  const url = value ? URL.parse(value) : null;
  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
}

function isKamishibaiWork(pkg: DashboardPackage): boolean {
  return pkg.category === 'kamishibai' && Boolean(pkg.workPageUrl || pkg.workspacePackages?.length);
}

function workRuntime(demo?: DemoProject | null): string {
  const runtime = demo?.workRuntime;
  const unknown = t('Version unverified', '版未確認');
  const version = runtime?.sb3 && runtime.sb3 === runtime.web
    ? esc(runtime.sb3)
    : runtime?.sb3 || runtime?.web
      ? `SB3 ${runtime.sb3 ? esc(runtime.sb3) : unknown} / Web ${runtime.web ? esc(runtime.web) : unknown}`
      : unknown;
  return `<div class="work-description">${t('Published Kamishibai App', '配布版の紙芝居 App')} ${version}</div>`;
}

type CoursePathText = {en: string; ja: string};
type CourseLevel = 'beginner' | 'foundation' | 'intermediate' | 'advanced';
type CoursePathLink = {title: CoursePathText; path: string; units?: number};
type CourseUnit = {id:string; number:number; label?:string; title:string; path:string; source:string; stage:CourseLevel; priorSkills:string[]; environments:string[]; recommendedUnits:string[]; outcomeSkills?:string[]; learningNote?:{ja:string;en:string}};
type ActivityLearning = Pick<CourseUnit,'stage'|'priorSkills'|'environments'>;
type CourseRelation = {from:string; kind:'recommended'|'optional'; fromUnits:string[]; toUnits:string[]; reason:CoursePathText};
type CourseVocabulary = Record<string, CoursePathText>;
type CoursePathNode = {
  id: string; titleEn: string; titleJa?: string; recommendations: CourseRelation[]; note?: CoursePathText;
  kind: 'course' | 'activity'; entryLevel: CourseLevel; exitLevel:CourseLevel; levels:CourseLevel[]; tags: CoursePathText[];
  unitLearning?:CourseUnit[]; learning?:ActivityLearning; sourceSha?:string;
  links?: CoursePathLink[]; units?: number; repoId?: string; path?: string;
  description?: CoursePathText; minutes?: number; activities?: number; sourceRepo?: string;
};
type CoursePathGroup = {id: string; title: CoursePathText; note?: CoursePathText; courses: CoursePathNode[]};
type CoursePathData = {schema: number; groups: CoursePathGroup[]; skills:CourseVocabulary; environments:CourseVocabulary};
type DirectoryEntry = {node: CoursePathNode; group: CoursePathGroup; pkg: DashboardPackage; title: CoursePathText; url: string | undefined; rank: number; layoutRank:number; order: number; skills:CourseVocabulary; environments:CourseVocabulary};
const courseLevels: Record<CourseLevel, CoursePathText> = {
  beginner: {en:'Introduction', ja:'入門'},
  foundation: {en:'Foundation', ja:'基礎'},
  intermediate: {en:'Practice', ja:'実践'},
  advanced: {en:'Specialized', ja:'専門'},
};
const courseKinds: Record<CoursePathNode['kind'], CoursePathText> = {
  course: {en:'Course', ja:'講座'},
  activity: {en:'Short activity', ja:'短時間体験'},
};
const localText = (value: CoursePathText) => t(esc(value.en), esc(value.ja));
const courseBase = (pkg: DashboardPackage) => pkg.pages?.enabled && pkg.pages.live === true
  ? publicHttps(pkg.pages.url ?? pkg.github?.homepageUrl) : undefined;
function courseLink(pkg: DashboardPackage, path: string): string | undefined {
  const base = publicHttps(pkg.workPageUrl) ?? courseBase(pkg);
  if (!base || !path || /(^\/|[:\\\s]|(?:^|\/)\.\.(?:\/|$))/.test(path)) return undefined;
  return new URL(path, base.replace(/\/?$/, '/')).href;
}
// Curriculum and progress records retain their original keys.
function courseId(repo: string) {
  return repo === 'turbowarp-plus-guides-editor' ? 'intro' : repo.replace(/^turbowarp-plus-guides-/, '');
}
function courseDirectory(data: CoursePathData, packages: DashboardPackage[], sources: DashboardPackage[] = packages) {
  const order = ['entry', 'foundation', 'science', 'development', 'creative', 'evaluate', 'publish'];
  if (data.schema !== 3 || !Array.isArray(data.groups) || data.groups.map(g => g.id).join('/') !== order.join('/'))
    throw new Error('Unsupported curriculum course-paths schema or group order');
  const catalog = new Map(packages.map(pkg => [courseId(pkg.repo), pkg]));
  const entries = new Map<string, DirectoryEntry>();
  const validText = (v: CoursePathText | undefined) => Boolean(v && typeof v.en === 'string' && v.en.trim() && typeof v.ja === 'string' && v.ja.trim());
  const validVocab=(v:CourseVocabulary)=>v&&Object.keys(v).length>0&&Object.entries(v).every(([k,label])=>/^[a-z0-9-]+$/.test(k)&&validText(label));
  if(!validVocab(data.skills)||!validVocab(data.environments))throw new Error('Invalid learning vocabulary');
  const refs=(a:string[],valid:Set<string>)=>Array.isArray(a)&&new Set(a).size===a.length&&a.every(k=>valid.has(k));
  const skillKeys=new Set(Object.keys(data.skills)),environmentKeys=new Set(Object.keys(data.environments));
  const levelKeys=Object.keys(courseLevels) as CourseLevel[];
  const learningValid=(u:ActivityLearning)=>u&&Object.hasOwn(courseLevels,u.stage)&&refs(u.priorSkills,skillKeys)&&refs(u.environments,environmentKeys)&&u.environments.length>0;
  for (const group of data.groups) {
    if (!validText(group.title) || !group.courses?.length) throw new Error('Invalid course group: ' + group.id);
    for (const node of group.courses) {
      if (!/^[a-z0-9-]+$/.test(node.id) || entries.has(node.id) || !node.titleEn?.trim() ||
          !Array.isArray(node.recommendations) || new Set(node.recommendations.map(e=>e.from)).size !== node.recommendations.length ||
          !Object.hasOwn(courseLevels, node.entryLevel) || !Object.hasOwn(courseLevels,node.exitLevel) || !Object.hasOwn(courseKinds,node.kind) ||
          !node.tags?.length || !node.tags.every(validText))
        throw new Error('Invalid or duplicate course-path node: ' + node.id);
      const pkg = node.kind==='activity' && node.sourceRepo ? sources.find(p=>p.repo===node.sourceRepo) : catalog.get(node.kind === 'activity' ? node.repoId ?? '' : node.id);
      if (!pkg) throw new Error('Course-path/catalog mismatch: ' + node.id);
      const title = {en: node.titleEn, ja: node.titleJa ?? pkg.workTitle?.ja ?? pkg.label};
      if (node.kind === 'activity' ? !node.path || !validText(node.description) || !node.minutes || !node.activities : !Number.isInteger(node.units) || node.units! < 1)
        throw new Error('Invalid course size: ' + node.id);
      const url = node.kind === 'activity' ? courseLink(pkg,node.path!) : publicHttps(pkg.workPageUrl) ?? courseBase(pkg);
      const earlier = new Set<string>();
      if(node.kind==='course'){
        if(!/^[a-f0-9]{40}$/.test(node.sourceSha??'')||!Array.isArray(node.unitLearning)||node.unitLearning.length!==node.units)throw new Error('Invalid unit learning inventory: '+node.id);
        for(const [i,u] of node.unitLearning.entries()){
          if(!learningValid(u)||(u.outcomeSkills!==undefined&&(!u.outcomeSkills.length||!refs(u.outcomeSkills,skillKeys)))||(u.learningNote!==undefined&&!validText(u.learningNote))||!u.title?.trim()||!u.id||earlier.has(u.id)||u.number!==i+1||(u.label!==undefined&&!/^\d+(-\d+)?$/.test(u.label))||!u.path||/(^\/|[:\\\s]|(?:^|\/)\.\.(?:\/|$))/.test(u.path)||!publicHttps(u.source)||!refs(u.recommendedUnits,earlier))throw new Error('Invalid unit learning: '+node.id+'/'+u.id);
          earlier.add(u.id);
        }
      }else if(!node.learning||!learningValid(node.learning))throw new Error('Invalid activity learning: '+node.id);
      const stages=(node.unitLearning??[node.learning!]).map(u=>u.stage);
      const levels=levelKeys.filter(l=>stages.includes(l));
      if(node.entryLevel!==stages[0]||node.exitLevel!==levels.at(-1)||node.levels?.join()!==levels.join())throw new Error('Invalid derived learning stages: '+node.id);
      entries.set(node.id, {node, group, pkg, title, url, rank:-1,layoutRank:-1, order:entries.size,skills:data.skills,environments:data.environments});
    }
  }
  const missing = [...catalog.keys()].filter(id => entries.get(id)?.node.kind !== 'course');
  if (missing.length) throw new Error('Course-path/catalog mismatch: missing ' + missing.join(', '));
  const unitRefs=(n:CoursePathNode,ids:string[])=>n.kind==='activity'?Array.isArray(ids)&&ids.length===0:ids?.length>0&&refs(ids,new Set(n.unitLearning!.map(u=>u.id)));
  for(const e of entries.values())for(const rel of e.node.recommendations){
    const prior=entries.get(rel.from);
    if(!prior||!['recommended','optional'].includes(rel.kind)||!validText(rel.reason)||!unitRefs(prior.node,rel.fromUnits)||!unitRefs(e.node,rel.toUnits))throw new Error('Invalid unit-scoped course recommendation: '+e.node.id);
  }
  const visiting = new Set<string>();
  const rank = (id: string, all:boolean): number => {
    const entry = entries.get(id)!;
    const field=all?'layoutRank':'rank';
    if (visiting.has(id)) throw new Error('Cyclic course-path recommendation: ' + id);
    if (entry[field] >= 0) return entry[field];
    visiting.add(id);
    const prior=entry.node.recommendations.filter(e=>all||e.kind==='recommended');
    entry[field]=prior.length?1+Math.max(...prior.map(e=>rank(e.from,all))):0;
    visiting.delete(id);
    return entry[field];
  };
  for (const id of entries.keys()) {rank(id,true);rank(id,false);}
  const sorted = [...entries.values()].sort((a,b)=>a.rank-b.rank || a.order-b.order);
  const graphOrder=[...entries.values()].sort((a,b)=>a.layoutRank-b.layoutRank||a.order-b.order);
  const href = (entry:DirectoryEntry) => entry.url ?? '#package-' + (entry.node.kind === 'activity' ? 'activity-' + entry.node.id : entry.pkg.repo);
  // Draw only what decides the order. Courses joined by a recommended path form columns; the rest
  // can be started any time and sit on a shelf below, so they add no lines. An arrow that a longer
  // recommended path already implies stays hidden until its course is selected.
  type Point = [number, number];
  type Slot = {entry?:DirectoryEntry; col:number; x:number; y:number; h:number};
  type Edge = {from:string; to:string; relation:CourseRelation; implied:boolean};
  const allEdges:Edge[]=graphOrder.flatMap(e=>e.node.recommendations.map(relation=>({from:relation.from,to:e.node.id,relation,implied:false})));
  const main=allEdges.filter(e=>e.relation.kind==='recommended');
  const leadsTo=(from:string,to:string,skip?:Edge):boolean=>main.some(e=>e!==skip&&e.from===from&&(e.to===to||leadsTo(e.to,to,skip)));
  for(const e of main)e.implied=leadsTo(e.from,e.to,e);
  const drawn=main.filter(e=>!e.implied);
  const core=graphOrder.filter(e=>main.some(r=>r.from===e.node.id||r.to===e.node.id));
  const shelf=graphOrder.filter(e=>!core.includes(e)).sort((a,b)=>Number(a.node.kind==='course')-Number(b.node.kind==='course')||a.order-b.order);
  const column=new Map(core.map(e=>[e.node.id,e.rank]));
  // A starting course belongs next to the course it leads to, not at the far left.
  for(const e of core)if(!main.some(r=>r.to===e.node.id))column.set(e.node.id,Math.max(0,Math.min(...drawn.filter(r=>r.from===e.node.id).map(r=>column.get(r.to)!))-1));
  const cardW=238,cardH=72,vgap=18,gapW=134,pad=20,head=34;
  const layers:Slot[][]=Array.from({length:Math.max(0,...column.values())+(core.length?1:0)},()=>[]);
  const slots=new Map<string,Slot>();
  const addSlot=(col:number,h:number,entry?:DirectoryEntry)=>{const s:Slot={entry,col,x:pad+col*(cardW+gapW),y:0,h};layers[col]!.push(s);return s;};
  for(const e of core)slots.set(e.node.id,addSlot(column.get(e.node.id)!,cardH,e));
  const routes=drawn.map(edge=>{
    const start=slots.get(edge.from)!,end=slots.get(edge.to)!;
    const route=[start];
    for(let c=start.col+1;c<end.col;c++)route.push(addSlot(c,12));
    return {edge,route:[...route,end]};
  });
  const hops=routes.flatMap(({edge,route})=>route.slice(1).map((to,i)=>({edge,from:route[i]!,to})));
  const place=()=>{
    const heights=layers.map(l=>l.reduce((h,s)=>h+s.h+vgap,-vgap)); const tallest=Math.max(0,...heights);
    layers.forEach((l,i)=>{let y=head+(tallest-heights[i]!)/2;for(const s of l){s.y=y+s.h/2;y+=s.h+vgap;}});
    return tallest;
  };
  const tangle=()=>{
    place(); let cost=hops.reduce((n,h)=>n+Math.abs(h.from.y-h.to.y),0);
    hops.forEach((a,i)=>{for(const b of hops.slice(i+1))if(a.from.col===b.from.col&&(a.from.y-b.from.y)*(a.to.y-b.to.y)<0)cost+=1000;});
    return cost;
  };
  for(let best=tangle(),improved=true;improved;){
    improved=false;
    for(const l of layers)for(let i=0;i<l.length;i++)for(let j=i+1;j<l.length;j++){
      [l[i],l[j]]=[l[j]!,l[i]!]; const next=tangle();
      if(next<best-.01){best=next;improved=true;}else [l[i],l[j]]=[l[j]!,l[i]!];
    }
  }
  const coreH=place();
  const width=Math.max(3,layers.length)*(cardW+gapW)-gapW+2*pad+50; // room for links between courses in the last column
  const perRow=Math.floor((width-2*pad+vgap)/(cardW+vgap)),shelfTop=head+coreH+66;
  shelf.forEach((e,i)=>slots.set(e.node.id,{entry:e,col:-1,x:pad+i%perRow*(cardW+vgap),y:shelfTop+Math.floor(i/perRow)*(cardH+14)+cardH/2,h:cardH}));
  const height=shelf.length?shelfTop+Math.ceil(shelf.length/perRow)*(cardH+14)+4:head+coreH+pad;
  // Each course has one vertical trunk per gap. Try trunk orders and keep the one with the fewest crossings.
  const inY=(h:typeof hops[number])=>{
    if(!h.to.entry)return h.to.y;
    const arriving=hops.filter(o=>o.to===h.to).sort((a,b)=>a.from.y-b.from.y);
    return h.to.y+(arriving.indexOf(h)-(arriving.length-1)/2)*Math.min(14,44/arriving.length);
  };
  const trunk=new Map<Slot,number>(), tone=new Map<string,number>();
  layers.forEach((_,col)=>{
    const here=hops.filter(h=>h.from.col===col),sources=[...new Set(here.map(h=>h.from))].sort((a,b)=>a.y-b.y);
    const x1=pad+col*(cardW+gapW)+cardW;
    const at=(order:Slot[],s:Slot)=>x1+18+(order.indexOf(s)+.5)*(gapW-44)/order.length;
    const clashes=(order:Slot[])=>{
      let n=0;
      for(const a of here)for(const b of here)if(a.from!==b.from){
        const xa=at(order,a.from),xb=at(order,b.from),lo=Math.min(a.from.y,inY(a)),hi=Math.max(a.from.y,inY(a));
        if(xa<xb&&b.from.y>=lo-3&&b.from.y<=hi+3)n++;
        if(xa>xb&&inY(b)>=lo-3&&inY(b)<=hi+3)n++;
      }
      return n;
    };
    let order=sources;
    for(let changed=true;changed;){
      changed=false;
      for(let i=0;i<order.length;i++)for(let j=i+1;j<order.length;j++){
        const next=[...order];[next[i],next[j]]=[next[j]!,next[i]!];
        if(clashes(next)<clashes(order)){order=next;changed=true;}
      }
    }
    for(const s of order)trunk.set(s,at(order,s));
    sources.forEach((s,i)=>{if(s.entry)tone.set(s.entry.node.id,(i+(col?1:0))%6);});
  });
  const elbow=(points:Point[])=>points.map(([x,y],i)=>{
    if(!i)return `M${x} ${y}`;
    const next=points[i+1]; if(!next)return `L${x} ${y}`;
    const [px,py]=points[i-1]!; const before=Math.hypot(x-px,y-py),after=Math.hypot(next[0]-x,next[1]-y),r=Math.min(9,before/2,after/2);
    if(r<.5)return '';
    return `L${x-(x-px)/before*r} ${y-(y-py)/before*r}Q${x} ${y} ${x+(next[0]-x)/after*r} ${y+(next[1]-y)/after*r}`;
  }).join('');
  const tip=(x:number,y:number,dx:number,dy:number)=>`<path class="course-edge-head" d="M${x} ${y}L${x-dx*9+dy*5} ${y-dy*9+dx*5}L${x-dx*9-dy*5} ${y-dy*9-dx*5}Z"/>`;
  const edgeSvg=(edge:Edge,line:string,arrow:string)=>`<g class="course-edge" data-course-from="${esc(edge.from)}" data-course-to="${esc(edge.to)}" data-relation="${edge.relation.kind}"${edge.implied?' data-implied':''}${tone.has(edge.from)?` data-tone="${tone.get(edge.from)}"`:''}><title>${esc(entries.get(edge.from)!.title.ja)} → ${esc(entries.get(edge.to)!.title.ja)} · ${esc(edge.relation.reason.ja)} / ${esc(edge.relation.reason.en)}</title><path class="course-edge-line" d="${line}"/>${arrow}</g>`;
  const drawnPaths=routes.map(({edge,route})=>{
    const points:Point[]=[];
    route.slice(1).forEach((to,i)=>{
      const from=route[i]!,hop=hops.find(h=>h.edge===edge&&h.from===from)!,y=inY(hop),x=trunk.get(from)!;
      points.push([from.entry?from.x+cardW:from.x,from.y],[x,from.y],[x,y],[to.entry?to.x-(i===route.length-2?3:0):to.x+cardW,y]);
    });
    const [x,y]=points.at(-1)!; points[points.length-1]=[x-6,y];
    return edgeSvg(edge,elbow(points),tip(x,y,1,0));
  });
  const otherPaths=allEdges.filter(e=>e.relation.kind==='optional'||e.implied).map(edge=>{
    const a=slots.get(edge.from)!,b=slots.get(edge.to)!;
    if(a.col>=0&&b.col===a.col+1){
      const x1=a.x+cardW,x2=b.x-3,mid=(x1+x2)/2;
      return edgeSvg(edge,`M${x1} ${a.y+9}C${mid} ${a.y+9} ${mid} ${b.y+9} ${x2-6} ${b.y+9}`,tip(x2,b.y+9,1,0));
    }
    if(a.col>=0&&a.col===b.col){
      const x=a.x+cardW,bend=x+34+Math.abs(a.y-b.y)/12;
      return edgeSvg(edge,`M${x} ${a.y+16}C${bend} ${a.y+16} ${bend} ${b.y-16} ${x+9} ${b.y-16}`,tip(x+3,b.y-16,-1,0));
    }
    // Anything farther apart would run behind other cards. Highlighting both cards says enough.
    return edgeSvg(edge,'','');
  });
  // Keep the DOM order of the snapshot so generated pages stay easy to compare.
  const pathOf=new Map([...drawnPaths.map((svg,i)=>[routes[i]!.edge,svg] as const),...allEdges.filter(e=>e.relation.kind==='optional'||e.implied).map((e,i)=>[e,otherPaths[i]!] as const)]);
  const paths=allEdges.map(e=>pathOf.get(e)!).join('');
  const shortTitle=(e:DirectoryEntry):CoursePathText=>({en:e.title.en,ja:e.title.ja.replace(/^プラとモコの/,'').replace(/(.)講座$/,'$1')});
  const courseSize=(e:DirectoryEntry)=>`${localText(e.node.kind==='activity'?{en:e.node.minutes+' min · activity',ja:e.node.minutes+'分・体験'}:courseStageRange(e.node))}${e.node.kind==='course'?' · '+t(e.node.units+' units',e.node.units+'単元'):''}`;
  const connections=(e:DirectoryEntry)=>`<button type="button" data-course-select="${esc(e.node.id)}" aria-pressed="false">${t('Links','つながり')}</button>`;
  const cards=[...core,...shelf].sort((a,b)=>graphOrder.indexOf(a)-graphOrder.indexOf(b)).map(e=>{
    const s=slots.get(e.node.id)!;
    return `<g class="course-node" data-course-node="${esc(e.node.id)}" data-group="${esc(e.group.id)}" data-kind="${e.node.kind}"${tone.has(e.node.id)?` data-tone="${tone.get(e.node.id)}"`:''} id="learning-course-${esc(e.node.id)}">
      <rect x="${s.x}" y="${s.y-s.h/2}" width="${cardW}" height="${s.h}" rx="9"/>
      <foreignObject x="${s.x+4}" y="${s.y-s.h/2+3}" width="${cardW-8}" height="${s.h-6}"><div xmlns="http://www.w3.org/1999/xhtml" class="course-node-label">
      <a data-path-course="${esc(e.node.id)}" href="${esc(href(e))}">${localText(shortTitle(e))}</a>
      <small><span>${courseSize(e)}</span>${connections(e)}</small></div></foreignObject></g>`;
  }).join('');
  const steps=layers.map((_,i)=>`<text class="course-graph-step" x="${pad+i*(cardW+gapW)}" y="20"><tspan lang="en">Step ${i+1}</tspan><tspan lang="ja">ステップ ${i+1}</tspan></text>`).join('')
    +(shelf.length?`<line class="course-graph-rule" x1="${pad}" x2="${width-pad}" y1="${shelfTop-46}" y2="${shelfTop-46}"/><text class="course-graph-step" x="${pad}" y="${shelfTop-18}"><tspan lang="en">Start any time (no recommended course beforehand)</tspan><tspan lang="ja">いつでも始められる（先に学ぶ講座の推奨なし）</tspan></text>`:'');
  // Phones show the same order as a list. Names replace the lines, so nothing has to be scrolled sideways.
  const stepItem=(e:DirectoryEntry)=>{
    const prior=e.node.recommendations.filter(r=>r.kind==='recommended').map(r=>entries.get(r.from)!);
    return `<li data-course-step="${esc(e.node.id)}"><div><a href="${esc(href(e))}">${localText(shortTitle(e))}</a><small>${courseSize(e)}</small>${prior.length?`<small>${t('First: ','先に：')}${prior.map(p=>localText(shortTitle(p))).join(t(', ','、'))}</small>`:''}</div>${connections(e)}</li>`;
  };
  const stepList=`<div class="course-steps">${layers.map((l,i)=>`<h3>${t('Step '+(i+1),'ステップ '+(i+1))}</h3><ul>${l.filter(s=>s.entry).map(s=>stepItem(s.entry!)).join('')}</ul>`).join('')}${shelf.length?`<h3>${t('Start any time','いつでも始められる')}</h3><ul>${shelf.map(stepItem).join('')}</ul>`:''}</div>`;
  const count=sorted.filter(e=>e.node.kind==='course').length, activities=sorted.length-count;
  const graph=`<section class="course-paths" id="recommended-learning-paths" aria-labelledby="course-path-heading">
  <header class="path-header"><h2 id="course-path-heading">${t('Recommended learning paths', '推奨学習経路')}</h2><a href="#category-courses">${t('Go to course list', '講座一覧へ')}</a></header>
  <p class="course-graph-caption">${t(count+' courses and '+activities+' short activities. Arrows recommend selected units, not entire-course completion. Start with the editor operations or creative activity you need. Select a title to open the material.','全'+count+'講座・'+activities+'体験教材。矢印は該当単元の先行学習を推奨するもので、講座全体の修了は必要ありません。必要なエディター操作や制作から開始できます。講座名を選ぶと教材へ進めます。')}</p>
  <details class="path-details" open><summary>${t('Learning order graph','学習順序の有向グラフ')}</summary>
  <div class="course-graph-tools"><div class="course-graph-legend"><span><i class="line"></i>${t('Recommended first','先に学ぶとよい')}</span><span><i class="line optional"></i>${t('Optional (shown for the chosen course)','任意・補完（選んだ講座だけ表示）')}</span></div></div>
  <div class="course-graph-scroll" tabindex="0" role="region" aria-label="Learning paths / 推奨学習経路"><svg class="course-graph" viewBox="0 0 ${width} ${height}" style="max-width:${width}px" xmlns="http://www.w3.org/2000/svg">${steps}${paths}${cards}</svg></div>
  ${stepList}
  <div class="course-selection" id="course-selection" aria-live="polite"><p>${t('Choose "Links" on a course to see which units to study first and where it leads.','講座の「つながり」を選ぶと、先に学ぶ単元と次に進める講座を表示します。')}</p></div>
  </details>
  <details><summary>${t('Unit-level learning relationships and reasons','推奨関係の根拠と該当単元')}</summary><ul class="course-relationships">${sorted.map(e=>`<li data-course-relations="${esc(e.node.id)}" data-course-next="${esc(allEdges.filter(r=>r.from===e.node.id).map(r=>r.to).join(' '))}"><a href="${esc(href(e))}">${localText(e.title)}</a>${e.node.note?`<small>${localText(e.node.note)}</small>`:''}
      ${e.node.recommendations.length?e.node.recommendations.map(rel=>{const prior=entries.get(rel.from)!;return `<div class="course-relation" data-relation="${rel.kind}">${rel.kind==='recommended'?t('Recommended','推奨'):t('Optional / contextual','任意・補完')}：<a href="${esc(href(prior))}">${localText(prior.title)}</a>
      <small>${localText(rel.reason)}</small><small>${t('Earlier: ','先行単元：')}${unitLinks(prior,rel.fromUnits)} → ${t('Target: ','対象単元：')}${unitLinks(e,rel.toUnits)}</small></div>`}).join(''):`<small>${t('Independent entry; check the skills for the unit you choose.','独立して開始可能。選択した単元の前提知識を確認してください。')}</small>`}</li>`).join('')}</ul></details>
  <footer class="path-footer"><a href="curriculum/index.html#paths">${t('Unit-level paths, teaching plans and curriculum alignment (JA)','単元別の学習経路・授業設計・教育課程との対応')}</a></footer></section>`;
  const option=(value:string,label:CoursePathText)=>`<option value="${esc(value)}" data-en="${esc(label.en)}" data-ja="${esc(label.ja)}">${esc(label.en)}</option>`;
  const select=(id:string,label:CoursePathText,options:string)=>`<label>${localText(label)}<select id="${id}">${options}</select></label>`;
  const all = option('',{en:'All',ja:'すべて'});
  const tags = new Map(sorted.flatMap(e=>e.node.tags.map(tag=>[tag.en,tag] as const)));
  const controls=`<div class="course-controls">
  ${select('course-group',{en:'Topic',ja:'分野'},all+data.groups.map(g=>option(g.id,g.title)).join(''))}
  ${select('course-entry',{en:'Starting stage',ja:'開始段階'},all+Object.entries(courseLevels).map(([k,v])=>option(k,v)).join(''))}
  ${select('course-sort',{en:'Sort by',ja:'並べ替え'},option('recommended',{en:'Main recommended order',ja:'主要な推奨順'})+option('entry',{en:'Starting stage',ja:'開始段階順'})+option('exit',{en:'Highest stage',ja:'最高到達段階順'})+option('title',{en:'Title',ja:'講座名'})+option('units-asc',{en:'Fewest units first',ja:'単元数が少ない順'})+option('units-desc',{en:'Most units first',ja:'単元数が多い順'}))}
  <button type="button" id="course-reset">${t('Reset','リセット')}</button>
  <details class="course-more"><summary>${t('More filters','詳しい条件で絞り込む')}</summary><div>
  ${select('course-exit',{en:'Highest stage',ja:'最高到達段階'},all+Object.entries(courseLevels).map(([k,v])=>option(k,v)).join(''))}
  ${select('course-level',{en:'Unit stage',ja:'単元の学習段階'},all+Object.entries(courseLevels).map(([k,v])=>option(k,v)).join(''))}
  ${select('course-skill',{en:'Prior skill (suggested)',ja:'前提知識（推奨）'},all+Object.entries(data.skills).map(([k,v])=>option(k,v)).join(''))}
  ${select('course-environment',{en:'Practice condition (if used)',ja:'実習環境・条件'},all+Object.entries(data.environments).map(([k,v])=>option(k,v)).join(''))}
  ${select('course-tag',{en:'Keyword',ja:'キーワード'},all+[...tags].sort(([a],[b])=>a.localeCompare(b)).map(([key,tag])=>option(key,tag)).join(''))}
  ${select('course-kind',{en:'Format',ja:'教材の種類'},all+Object.entries(courseKinds).map(([k,v])=>option(k,v)).join(''))}
  <small class="course-graph-caption">${t('Unit stage, skill and practice condition must match the same unit. Conditions may apply only to live practice; check unit guidance.','単元段階・前提知識・実習条件は同じ単元で一致するものを表示します。実操作時のみ必要な条件もあります。')}</small>
  </div></details>
  </div>`;
  return {entries,sorted,graph,controls};
}
function courseStageRange(n:CoursePathNode):CoursePathText {
  const a=courseLevels[n.entryLevel], b=courseLevels[n.exitLevel];
  return {en:a.en+(a===b?'':' – '+b.en),ja:a.ja+(a===b?'':'〜'+b.ja)};
}
/** Drop what the page already shows beside the title: the course name or the unit number. */
function unitTitle(entry:DirectoryEntry,u:CourseUnit){
  const numbered=u.title.match(/^第(\d+)単元[\s　]+(.+)$/);
  if(numbered&&Number(numbered[1])===u.number)return numbered[2]!;
  const prefix=u.title.match(/^[^：]+：/)?.[0];
  const shared=prefix?entry.node.unitLearning!.filter(o=>o.title.startsWith(prefix)&&o.title.length>prefix.length).length:0;
  return prefix&&shared>=3?u.title.slice(prefix.length):u.title;
}
// The number printed in the course (11-2), which can differ from the position in it.
function unitLabel(u:CourseUnit){return u.label??String(u.number);}
function unitLink(entry:DirectoryEntry,u:CourseUnit, short=false){
  const url=courseLink(entry.pkg,u.path);
  const title=short?t('Unit '+unitLabel(u),'第'+unitLabel(u)+'単元'):esc(unitTitle(entry,u));
  return url?`<a data-unit-link="${esc(entry.node.id+'/'+u.id)}" href="${esc(url)}">${title}</a>`:title;
}
function unitLinks(entry:DirectoryEntry,ids:string[]){
  return ids.length?ids.map(id=>unitLink(entry,entry.node.unitLearning!.find(u=>u.id===id)!,true)).join(' · '):t('Activity','体験教材');
}
function courseMetadata(entry:DirectoryEntry) {
  const n=entry.node;
  const vocabulary=(ids:string[],values:CourseVocabulary)=>ids.length?ids.map(id=>localText(values[id]!)).join(' · '):t('None specified','特になし');
  return `<div class="course-metadata">${[entry.group.title,courseStageRange(n),courseKinds[n.kind],n.kind==='activity'?{en:n.minutes+' min · '+n.activities+' activities',ja:n.minutes+'分・'+n.activities+'活動'}:{en:n.units+' units',ja:n.units+'単元'}].map(label=>`<span>${localText(label)}</span>`).join('')}</div>
  <div class="work-description">${n.tags.map(localText).join(' · ')}</div>
  ${n.note?`<p class="work-description">${localText(n.note)}</p>`:''}
  ${n.links?.length?`<ul class="course-resources">${n.links.map(link=>{const url=courseLink(entry.pkg,link.path);return `<li>${url?`<a href="${esc(url)}">${localText(link.title)}</a>`:localText(link.title)}${link.units?` <small>(${t(link.units+' units',link.units+'単元')})</small>`:''}</li>`;}).join('')}</ul>`:''}
  ${n.kind==='activity'?`<p class="work-description">${t('Practice conditions: ','実習環境・条件：')}${vocabulary(n.learning!.environments,entry.environments)}</p>`:`<details class="course-unit-details"><summary>${t('Unit stages, prior skills and practice conditions','単元別の学習段階・前提知識・実習条件')} <span data-course-match-count></span></summary><ol${n.unitLearning!.some(u=>u.label?.includes('-'))?' class="sub-units"':''}>
    ${n.unitLearning!.map(u=>`<li data-learning-unit="${esc(u.id)}" value="${u.number}"${u.label?` style="list-style-type:'${u.label}. '"`:''}>${unitLink(entry,u)} <span class="unit-stage">(${localText(courseLevels[u.stage])})</span>
      <small>${t('Suggested prior skills: ','推奨する前提知識：')}${vocabulary(u.priorSkills,entry.skills)}</small>
      ${u.outcomeSkills?.length?`<small>${t('Skills developed in this unit: ','この単元で学ぶ技能：')}${vocabulary(u.outcomeSkills,entry.skills)}</small>`:''}
      ${u.learningNote?`<small>${localText(u.learningNote)}</small>`:''}
      <small>${t('Practice conditions: ','実習環境・条件：')}${vocabulary(u.environments,entry.environments)}</small>
      ${u.recommendedUnits.length?`<small>${t('Earlier units in this course: ','講座内の推奨先行単元：')}${unitLinks(entry,u.recommendedUnits)}</small>`:''}
      <a class="unit-evidence" href="${esc(publicHttps(u.source)!)}">${t('Reviewed source','確認した教材の根拠')}</a></li>`).join('')}
  </ol></details>`}`;
}
function directoryAttrs(e:DirectoryEntry) {
  const stageRanks=Object.keys(courseLevels);
  const learning=(e.node.unitLearning??[{id:e.node.id,...e.node.learning!}]).map(({id,stage,priorSkills,environments})=>({id,stage,priorSkills,environments}));
  return `data-course-id="${e.node.id}" data-course-group="${e.group.id}" data-course-entry="${e.node.entryLevel}" data-course-exit="${e.node.exitLevel}" data-course-entry-rank="${stageRanks.indexOf(e.node.entryLevel)}" data-course-exit-rank="${stageRanks.indexOf(e.node.exitLevel)}" data-course-learning="${esc(JSON.stringify(learning))}" data-course-kind="${e.node.kind}" data-course-tags="${esc(JSON.stringify(e.node.tags.map(tag=>tag.en)))}" data-course-rank="${e.rank}" data-course-order="${e.order}" data-course-units="${e.node.units??''}" data-course-title-en="${esc(e.title.en)}" data-course-title-ja="${esc(e.title.ja)}"`;
}
function directorySearch(e:DirectoryEntry) {
  const units=e.node.unitLearning??[];
  return [e.title.en,e.title.ja,e.group.title.en,e.group.title.ja,
    ...e.node.levels.flatMap(l=>[courseLevels[l].ja,courseLevels[l].en]),
    ...e.node.tags.flatMap(tag=>[tag.en,tag.ja]),...e.node.links?.flatMap(link=>[link.title.en,link.title.ja])??[],
    ...units.flatMap(u=>[u.title,...(u.outcomeSkills??[]).flatMap(id=>Object.values(e.skills[id]!)),...Object.values(u.learningNote??{})]),
    ...(e.node.unitLearning??[e.node.learning!]).flatMap(u=>[...u.priorSkills.flatMap(id=>Object.values(e.skills[id]!)),...u.environments.flatMap(id=>Object.values(e.environments[id]!))]),
    e.node.description?.en,e.node.description?.ja,e.node.note?.en,e.node.note?.ja].filter(Boolean).join(' ').toLowerCase();
}
function activityRow(e:DirectoryEntry) {
  const n=e.node;
  return `<tr data-work="activity-${n.id}" data-search="${esc(directorySearch(e))}" data-flags="" ${directoryAttrs(e)} id="package-activity-${n.id}" tabindex="-1">
  <td class="work-name">${e.url?`<a class="work-page-link" href="${esc(e.url)}">${localText(e.title)}</a>`:localText(e.title)}
  <div class="work-description">${localText(n.description!)}</div>${courseMetadata(e)}</td>
  <td>${e.pkg.github?.url?`<a href="${esc(e.pkg.github.url)}">${t('Source','ソース')}</a>`:'—'}</td><td>—</td></tr>`;
}

function workDevelopment(pkg: DashboardPackage): string {
  return `<details class="work-details"><summary>${t('Development info', '開発情報')}</summary><dl>
      <div><dt>${t('Issues', 'Issue')}</dt><dd>${issuesCell(pkg)}</dd></div>
      <div><dt>${t('PRs', 'PR')}</dt><dd>${pullsCell(pkg)}</dd></div>
      <div><dt>${t('Revision', 'リビジョン')}</dt><dd>${revisionCell(pkg)}</dd></div>
      <div><dt>GitHub Pages</dt><dd>${pagesCell(pkg, undefined)}</dd></div>
      <div><dt>npm</dt><dd>${npmCell(pkg)}</dd></div>
      <div><dt>${t('Upstream dependencies', '上流依存')}</dt><dd>${depsCell(pkg)}</dd></div>
    </dl></details>`;
}

function practiceFile(pkg: DashboardPackage, editorUrl: string): string {
  const title = esc(pkg.workTitle?.en ?? pkg.label);
  const href = publicHttps(pkg.workPageUrl);
  const source = publicHttps(pkg.github?.url);
  const release = publicHttps(pkg.revision?.release?.url) ?? (source ? source + '/releases' : undefined);
  const search = [pkg.repo, pkg.workTitle?.en, pkg.workTitle?.ja, pkg.descriptions?.en, pkg.descriptions?.ja].join(' ').toLowerCase();
  return `<div class="practice-file" id="package-${esc(pkg.repo)}" tabindex="-1" data-repo="${esc(pkg.repo)}"
      data-search="${esc(search)}" data-flags="${esc(flagsFor(pkg).join(' '))}">
    ${t('Practice file', '実習用ファイル')} · ${href ? `<a href="${esc(href)}">${title}</a>` : title}
    ${workRuntime(pkg.demo)}
    <div class="work-actions">
      ${pkg.demo ? demoCell(pkg, editorUrl, true) : ''}
      ${source ? `<a href="${esc(source)}">${t('Source', 'ソース')}</a>` : ''}
      ${release ? `<a href="${esc(release)}">${t('Release', 'リリース')}</a>` : ''}
    </div>${workDevelopment(pkg)}
  </div>`;
}

function workTable(packages: DashboardPackage[], editorUrl: string, thumbs: ReadonlyMap<string, Thumbnail>, directory?: ReturnType<typeof courseDirectory>): string {
  const repositories = new Set(packages.map(({repo}) => repo));
  const rows = packages.filter(pkg => !pkg.practiceFor).map((pkg) => {
    const practice = packages.filter(file => file.practiceFor === pkg.repo).map(file => practiceFile(file, editorUrl)).join('');
    const course = pkg.category === 'courses';
    const entry = directory?.entries.get(courseId(pkg.repo));
    const editions = (pkg.workspacePackages ?? []).filter(({name}) => !repositories.has(name));
    const title = entry?.title.en ?? pkg.workTitle?.en ?? pkg.label;
    const titleJa = entry?.title.ja ?? pkg.workTitle?.ja ?? pkg.label;
    const titleHtml = title === titleJa ? esc(title) : t(esc(title), esc(titleJa));
    const pagesUrl = pkg.pages?.enabled ? publicHttps(pkg.pages.url ?? pkg.github?.homepageUrl) : undefined;
    const workUrl = publicHttps(pkg.workPageUrl) ?? (course && pkg.pages?.live !== true ? undefined : pagesUrl);
    const sourceUrl = publicHttps(pkg.github?.url);
    const release = publicHttps(pkg.revision?.release?.url);
    const releasesUrl = sourceUrl ? new URL(sourceUrl) : undefined;
    if (releasesUrl) {
      releasesUrl.pathname = releasesUrl.pathname.replace(/\/+$/, '') + '/releases';
      releasesUrl.search = releasesUrl.hash = '';
    }
    const releaseUrl = release ?? releasesUrl?.href;
    const releaseLabel = release ? t('Release', 'リリース') : t('Releases', 'リリース一覧');
    const {en = '', ja = ''} = pkg.descriptions ?? {};
    const search = [pkg.repo, title, titleJa, en, ja, pkg.npm?.name, pkg.category, entry ? directorySearch(entry) : '',
      ...editions.flatMap(({name, title, titleJa}) => [name, title, titleJa])].filter(Boolean).join(' ').toLowerCase();
    const parts = !entry && pkg.pages?.live === true && ['turbowarp-plus-guides-parallel', 'turbowarp-plus-guides-algorithms'].includes(pkg.repo)
      ? '<div class="work-description">' + ['01–05', '06–10', '11–15'].map((range, i) =>
        `<a href="https://kubohiroya.github.io/${pkg.repo}/talk-lessons/index.html#p${i + 1}">${t('Part ' + (i + 1), ['前編','中編','後編'][i]!)} ${range}</a>`).join(' · ') + '</div>'
      : '';
    const description = en || ja ? `<div class="work-description">${ja && ja !== en ? t(esc(en), esc(ja)) : esc(en || ja)}</div>` : '';
    const editionList = editions.length ? `<ul class="work-editions">${editions.map((edition) => {
      const label = edition.title === edition.titleJa ? esc(edition.title) : t(esc(edition.title), esc(edition.titleJa));
      const href = publicHttps(edition.pageUrl);
      const source = publicHttps(edition.sourceUrl);
      return `<li id="work-${esc(edition.name)}">${href ? `<a href="${esc(href)}">${label}</a>` : label}${workRuntime(edition.demo)}
        ${edition.demo ? demoCell({demo: edition.demo, label: edition.title, category: pkg.category}, editorUrl, true) : ''}
        ${source ? `<a class="work-page-link" href="${esc(source)}">${t('Edition source', 'DSL版のソース')}</a>` : ''}</li>`;
    }).join('')}</ul>` : '';
    const demo = pkg.demo ? demoCell(pkg, editorUrl, true) : '';
    const guide = course ? pagesCell(pkg, undefined) : '';
    const thumbnail = pagesUrl ? pageThumbnail(pagesUrl, thumbs.get(pkg.repo), titleJa) : '';
    return `<tr data-work="${esc(pkg.repo)}" ${entry ? directoryAttrs(entry) : ''} data-search="${esc(search)}" data-repo="${esc(pkg.repo)}" data-npm-version="${esc(pkg.npm?.latest ?? '')}" data-flags="${esc(flagsFor(pkg).join(' '))}" id="package-${esc(pkg.repo)}" tabindex="-1">
      <td class="work-name">${thumbnail ? `<div>${thumbnail}</div>` : ''}${workUrl ? `<a class="work-page-link" href="${esc(workUrl)}">${titleHtml}</a>` : titleHtml}${description}${parts}${entry ? courseMetadata(entry) : ''}
        ${course || editions.length ? '' : workRuntime(pkg.demo)}${editionList}
        ${demo || guide ? `<div class="work-actions">${demo}${guide}</div>` : ''}${workDevelopment(pkg)}${practice}</td>
      <td>${sourceUrl ? `<a class="work-source-link" href="${esc(sourceUrl)}">${t('Source', 'ソース')}</a>` : '—'}</td>
      <td>${releaseUrl ? `<a class="work-release-link" href="${esc(releaseUrl)}">${releaseLabel}</a>` : '—'}</td>
    </tr>`;
  }).join('\n');
  return `<div class="panel"><table class="work-table">
    <thead><tr><th class="work-name">${directory ? t('Course / activity', '講座・体験教材') : t('Work', '作品')}</th><th>${t('Source', 'ソース')}</th><th>${t('Release', 'リリース')}</th></tr></thead>
    <tbody>${rows}${directory ? directory.sorted.filter(e=>e.node.kind==='activity').map(activityRow).join('') : ''}</tbody>
  </table></div>`;
}

const displayEntry = (repo: string) => published?.extensions.find(e => e.package.endsWith('/' + repo));
const metaMembers = (members: string[]) => {
  const all = new Set<string>();
  const visit = (id: string) => {
    if (all.has(id)) return;
    const set = published?.display.meta.find(e => e.id === id);
    if (set) {
      if (set.runtime) visit(set.runtime);
      set.members.forEach(visit);
    } else {
      all.add(id);
      published?.extensions.find(e => e.id === id)?.dependencies.forEach(visit);
    }
  };
  members.forEach(visit);
  return [...all];
};
function specialCategories() {
  if (!published) return '';
  const guide = packagingGuide();
  const names: Record<string, [string,string]> = {
    plusstage: ['Stage size','ステージサイズ'], twplusactorstate: ['Actor state','アクターの状態'],
    kubohiroyaeditorguide: ['Plus Editor Guide','Plusエディター案内']
  };
  const items = published.extensions;
  return guide + published.display.categories.filter(c => !c.palette && c.extensions.length).map(c =>
    '<details class="panel meta-extension" data-special="' + esc(c.id) + '"><summary>' +
    t(esc(c.title), esc(c.titleJa)) + ' (' + c.extensions.length + ')</summary><ul>' +
    c.extensions.map(id => {
      const item = items.find(e => e.id === id);
      const name = item ? esc(item.name) : names[id] ? t(...names[id]) : esc(id);
      return '<li>' + (item ? '<a href="dashboard.html#package-' + esc(item.package.split('/').pop()) + '">' + name + '</a>' : name) +
        ' <code>' + esc(id) + '</code> ' + packagingBadge(id) + '</li>';
    }).join('') + '</ul></details>').join('');
}
function memberOf(repo: string) {
  const id = displayEntry(repo)?.id;
  const sets = published?.display.meta.filter(set => id && metaMembers([set.id]).includes(id));
  if (!sets?.length) return '';
  return '<div class="sub">' + t('Included in ', '収録先　') + sets.map(set =>
    '<a href="#set-' + esc(set.id) + '">' + t(esc(set.name), esc(set.nameJa)) + '</a>').join(' / ') + '</div>';
}
function metaCards(category: string) {
  if (!published) return '';
  const items = published.extensions;
  const links = (ids: string[]) => ids.map(id => {
    const e = items.find(item => item.id === id);
    if (e) return '<a href="#package-' + esc(e.package.split('/').pop()) + '">' + esc(e.name.replace(/^TurboWarp-/, '')) + '</a>';
    const set = published?.display.meta.find(meta => meta.id === id);
    return set ? '<a href="#set-' + esc(id) + '">' + t(esc(set.name), esc(set.nameJa)) + '</a>' : esc(id);
  }).join(', ');
  return published.display.meta.filter(set => 'plus-' + set.category === category).map(set => {
    const members = [...new Set([...(set.runtime ? [set.runtime] : []), ...set.members])];
    const extra = metaMembers(members).filter(id => !members.includes(id));
    return '<details class="panel meta-extension" id="set-' + esc(set.id) + '" data-meta-search="' +
      esc([set.id, set.name, set.nameJa, set.description, set.descriptionJa].join(' ').toLowerCase()) + '">' +
      '<summary><strong>' + t(esc(set.name), esc(set.nameJa)) + '</strong>　' + t('Meta extension','メタ機能拡張') +
      '　v' + esc(set.version) + '　' + esc(set.author) + '　' + t(esc(set.description),esc(set.descriptionJa)) + '</summary>' +
      '<p>' + t('Members', '直接収録') + ' (' + members.length + ')　' + links(members) + '</p>' +
      (extra.length ? '<p>' + t('Dependencies','依存先') + ' (' + extra.length + ')　' + links(extra) + '</p>' : '') + '</details>';
  }).join('');
}

function row(pkg: DashboardPackage, thumb: Thumbnail | undefined, editorUrl: string) {
  const gh: Partial<GitHubSummary> = pkg.github ?? {};
  const { en = '', ja = '' } = pkg.descriptions ?? {};

  // Both languages are searchable whichever one is on screen.
  const haystack = [pkg.repo, pkg.label, pkg.npm?.name, en, ja, pkg.category, displayEntry(pkg.repo)?.id]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const archived = gh.isArchived ? ` <span class="tag">${t('archived', 'アーカイブ')}</span>` : '';
  const icon = packageIcon(pkg);
  const note = pkg.note ? `<span class="sub">${esc(pkg.note)}</span>` : '';
  // With no Japanese summary the English one stands in, untagged, so it shows
  // in both languages rather than leaving an empty cell.
  const summary = ja && ja !== en ? t(esc(en), esc(ja)) : esc(en);
  // Standalone works use the shared catalog for playback, not their own Pages site.
  const workPage = pkg.workPageUrl ? URL.parse(pkg.workPageUrl) : null;
  const workLink = workPage?.protocol === 'https:'
    ? `<a class="work-page-link" href="${esc(workPage.href)}">${t('Open work in Samples', '作品集で開く')}</a>`
    : '';
  const release = workLink && pkg.revision?.release?.url ? URL.parse(pkg.revision.release.url) : null;
  const releaseLink = release?.protocol === 'https:'
    ? ` · <a class="work-page-link" href="${esc(release.href)}">${t('Release', 'リリース')}</a>`
    : '';

  return `<tr data-search="${esc(haystack)}" data-repo="${esc(pkg.repo)}" data-npm-version="${esc(pkg.npm?.latest ?? '')}" data-flags="${esc(flagsFor(pkg).join(' '))}" id="package-${esc(pkg.repo)}" tabindex="-1">
  <td class="name">
    <div class="pkg">${icon}<a href="${esc(gh.url ?? '#')}">${esc(pkg.label)}</a>${archived}</div>
    <div class="desc">${summary}</div>
    ${workLink}${releaseLink}${memberOf(pkg.repo)}
    ${pkg.npm?.name && resourceDisplays.has(pkg.npm.name) ? resourceDisplays.get(pkg.npm.name)!.html : ''}
    ${sandboxBadge(pkg)}
    ${packagingBadge(displayEntry(pkg.repo)?.id)}
    ${note}
  </td>
  <td class="demo">${demoCell(pkg, editorUrl)}</td>
  <td class="num">${issuesCell(pkg)}</td>
  <td class="num">${pullsCell(pkg)}</td>
  <td>${revisionCell(pkg)}</td>
  <td>${pagesCell(pkg, thumb)}</td>
  <td class="npm">${npmCell(pkg)}</td>
  <td class="deps">${depsCell(pkg)}</td>
</tr>`;
}

/** The Plus Editor with the build that has the blocks turned on, or nothing if any part is not published. */
function startupUrl(pkg: DashboardPackage, editorUrl: string, npmNames: ReadonlyMap<string, string>): string | undefined {
  if (!pkg.startupLink || !pkg.npm?.name) return undefined;
  const builds = [
    ...(pkg.startupLink.with ?? []).map((repo) => publishedBuilds.get(npmNames.get(repo) ?? '')?.url),
    publishedBuilds.get(pkg.npm.name)?.startup,
  ];
  const editor = URL.parse(editorUrl);
  if (editor?.protocol !== 'https:') return undefined;
  for (const build of builds) {
    if (!publicHttps(build)) return undefined;
    editor.searchParams.append('extension', build!);
  }
  return editor.href;
}

/** An extension as someone choosing blocks sees it; its development state stays on the dashboard. */
function extensionRow(pkg: DashboardPackage, thumb: Thumbnail | undefined, editorUrl: string, npmNames: ReadonlyMap<string, string>) {
  const {en = '', ja = ''} = pkg.descriptions ?? {};
  const search = [pkg.repo, pkg.label, pkg.npm?.name, en, ja, pkg.category, displayEntry(pkg.repo)?.id].filter(Boolean).join(' ').toLowerCase();
  const pagesUrl = pkg.pages?.enabled && pkg.pages.live !== false
    ? publicHttps(pkg.pages.url ?? pkg.github?.homepageUrl) : undefined;
  const source = publicHttps(pkg.github?.url);
  const href = pagesUrl ?? source;
  const name = esc(pkg.label);
  const of = `<span class="sr-only">${t(`: ${name}`, `：${name}`)}</span>`;
  const description = en || ja ? `<div class="work-description">${ja && ja !== en ? t(esc(en), esc(ja)) : esc(en || ja)}</div>` : '';
  const unpublished = pkg.npm && !pkg.npm.notAPackage && !pkg.npm.published
    ? ` <span class="tag idle">${t('unpublished', '未公開')}</span>` : '';
  const setup = pkg.availability === 'setup' ? ` <span class="tag warn">${t('setup needed', '設定が必要')}</span>` : '';
  const startup = setup ? startupUrl(pkg, editorUrl, npmNames) : undefined;
  const limit = pkg.startupLink?.note;
  const setupNote = !setup ? '' : startup ? `<div class="work-description">${t(
    'Loading it the usual way shows no blocks.', '普通に読み込むとブロックが出ません。')}
      <a class="startup-link" href="${esc(startup)}" target="_blank" rel="noopener noreferrer">${t(
    'Open the Plus Editor with the blocks ready', 'ブロックが出る状態でPlus Editorを開く')}<span class="sr-only">${t(
    `: ${name} (new tab)`, `：${name}（新しいタブ）`)}</span></a>${limit ? ` ${t(esc(limit.en), esc(limit.ja))}` : ''}</div>`
    : `<div class="work-description">${t(
    'No blocks appear until you turn it on. See its documentation for the setting.',
    '読み込んだだけではブロックが出ません。使い方の説明を見て、機能を有効にしてください。')}</div>`;
  const links = [
    pagesUrl ? `<a href="${esc(pagesUrl)}">${t('How to use', '使い方')}${of}</a>` : '',
    source ? `<a href="${esc(source)}">${t('Source', 'ソース')}${of}</a>` : '',
    `<a href="dashboard.html#package-${esc(pkg.repo)}">${t('Development info', '開発情報')}${of}</a>`,
  ].filter(Boolean).map(link => `<li>${link}</li>`).join('');
  return `<tr data-search="${esc(search)}" data-repo="${esc(pkg.repo)}" data-flags="" id="package-${esc(pkg.repo)}" tabindex="-1">
  <td class="work-name">${pagesUrl ? pageThumbnail(pagesUrl, thumb, `${pkg.label} home page`) : ''}
    <div class="extension-name">${packageIcon(pkg)}${href ? `<a href="${esc(href)}">${name}</a>` : name}${unpublished}${setup}</div>
    ${description}${setupNote}${memberOf(pkg.repo)}
    <div class="extension-needs">${pkg.npm?.name ? resourceDisplays.get(pkg.npm.name)?.html ?? '' : ''}${sandboxBadge(pkg)}${packagingBadge(displayEntry(pkg.repo)?.id)}</div>
  </td>
  <td>${demoCell(pkg, editorUrl)}</td>
  <td><ul class="extension-links">${links}</ul></td>
</tr>`;
}

/** An app or a development package without its status, which stays on the dashboard. */
function purposeRow(pkg: DashboardPackage, thumb: Thumbnail | undefined, development: boolean) {
  const {en = '', ja = ''} = pkg.descriptions ?? {};
  const search = [pkg.repo, pkg.label, pkg.npm?.name, en, ja, pkg.category].filter(Boolean).join(' ').toLowerCase();
  const pagesUrl = pkg.pages?.enabled && pkg.pages.live !== false
    ? publicHttps(pkg.pages.url ?? pkg.github?.homepageUrl) : undefined;
  const source = publicHttps(pkg.github?.url);
  const href = pagesUrl ?? source;
  const name = esc(pkg.label);
  const of = `<span class="sr-only">${t(`: ${name}`, `：${name}`)}</span>`;
  const npm = pkg.npm?.published
    ? `<a href="https://www.npmjs.com/package/${esc(pkg.npm.name)}">${esc(pkg.npm.latest ?? pkg.npm.name)}${of}</a>`
    : `<span class="muted">${pkg.npm && !pkg.npm.notAPackage ? t('unpublished', '未公開') : '—'}</span>`;
  const links = [
    pagesUrl ? `<a href="${esc(pagesUrl)}">${development ? t('Site', 'サイト') : t('Open', '開く')}${of}</a>` : '',
    source ? `<a href="${esc(source)}">${t('Source', 'ソース')}${of}</a>` : '',
    `<a href="dashboard.html#package-${esc(pkg.repo)}">${t('Development info', '開発情報')}${of}</a>`,
  ].filter(Boolean).map(link => `<li>${link}</li>`).join('');
  return `<tr data-search="${esc(search)}" data-repo="${esc(pkg.repo)}" data-flags="" id="package-${esc(pkg.repo)}" tabindex="-1">
  <td class="work-name">${pagesUrl && !development ? pageThumbnail(pagesUrl, thumb, `${pkg.label} home page`) : ''}
    <div class="extension-name">${packageIcon(pkg)}${href ? `<a href="${esc(href)}">${name}</a>` : name}</div>
    ${en || ja ? `<div class="work-description">${ja && ja !== en ? t(esc(en), esc(ja)) : esc(en || ja)}</div>` : ''}
  </td>
  ${development ? `<td>${npm}</td>` : ''}
  <td><ul class="extension-links">${links}</ul></td>
</tr>`;
}

const HEADERS = [
  ['Package', 'パッケージ'],
  ['Demo', 'Demo'],
  ['Issues', 'Issue'],
  ['PRs', 'PR'],
  ['Revision', 'リビジョン'],
  ['GitHub&nbsp;Pages', 'GitHub&nbsp;Pages'],
  ['npm', 'npm'],
  ['Upstream dependencies', '上流依存'],
];

const STAT_LABELS = [
  ['packages', 'パッケージ'],
  ['published on npm', 'npm 公開済み'],
  ['with GitHub Pages', 'Pages あり'],
  ['open issues', '未クローズ issue'],
  ['open pull requests', '未クローズ PR'],
  ['unreleased commits', '未リリースあり'],
  ['outdated dependencies within the family', 'ファミリー内の依存に更新あり'],
  ['outdated dependencies outside the family', 'ファミリー外の依存に更新あり'],
  ['with local upstreams', 'ローカル参照あり'],
];

const FILTERS = [
  ['issues', 'open issues', 'issue あり'],
  ['unreleased', 'unreleased', '未リリース'],
  ['unpublished', 'not on npm', 'npm 未公開'],
  ['stale-family', 'outdated (within family)', '更新あり（ファミリー内）'],
  ['stale-external', 'outdated (outside family)', '更新あり（ファミリー外）'],
  ['local', 'local upstream', 'ローカル参照'],
];


function improveNodePositions<T>(positions: Map<string, T>, cost: () => number, canSwap = (_a: string, _b: string) => true) {
  const ids = [...positions.keys()];
  let best = cost();
  for (let pass = 0; pass < 2 && best > 0; pass++) {
    for (const [i, first] of ids.entries()) {
      for (const second of ids.slice(i + 1)) {
        if (!canSwap(first, second)) continue;
        const a = positions.get(first)!;
        const b = positions.get(second)!;
        positions.set(first, b);
        positions.set(second, a);
        const next = cost();
        if (next < best) {
          best = next;
        } else {
          positions.set(first, a);
          positions.set(second, b);
        }
      }
    }
  }
}

interface LayoutSpring {
  source: string;
  target: string;
  strength: number;
}

interface SpringPosition {
  y: number;
  home: number;
  force: number;
  weight: number;
}

function springOrder<T>(
  columns: { prefix: string; slots: Map<string, T> }[],
  springs: LayoutSpring[],
  rowOf: (slot: T) => number,
) {
  if (!springs.length) return columns.map(({ slots }) => [...slots]);
  // Move nodes vertically within their columns. Connected nodes attract,
  // nearby nodes repel, and a weak anchor limits drift from the original row.
  const states = new Map<string, SpringPosition>();
  const strips = columns.map(({ prefix, slots }) => {
    const ids = [...slots.keys()];
    const rows = [...slots.values()].sort((a, b) => rowOf(a) - rowOf(b));
    const nodes = ids.map((id) => {
      const home = rowOf(slots.get(id)!);
      const state = { y: home, home, force: 0, weight: 0 };
      states.set(prefix + id, state);
      return { id, state };
    });
    const gap = rows.length < 2 ? 0 : (rowOf(rows.at(-1)!) - rowOf(rows[0]!)) / (rows.length - 1) * .2;
    return { nodes, rows, gap };
  });
  const links = springs.map(({ source, target, strength }) => ({ a: states.get(source)!, b: states.get(target)!, strength }));
  const pull = (a: SpringPosition, b: SpringPosition, force: number, weight: number) => {
    a.force += force;
    b.force -= force;
    a.weight += weight;
    b.weight += weight;
  };
  for (let step = 0; step < 48; step++) {
    for (const state of states.values()) {
      state.force = (state.home - state.y) * .2;
      state.weight = 1.2;
    }
    for (const { a, b, strength } of links) pull(a, b, (b.y - a.y) * strength, strength);
    for (const { nodes, gap } of strips) {
      for (const [i, { state: a }] of nodes.entries()) {
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!.state;
          const delta = b.y - a.y;
          const compression = gap - Math.abs(delta);
          if (compression > 0) pull(a, b, (delta < 0 ? 1 : -1) * compression, 1);
        }
      }
    }
    for (const state of states.values()) state.y += .6 * state.force / state.weight;
  }
  // Snap the continuous ordering back onto the original rows to guarantee spacing.
  return strips.map(({ nodes, rows }) => nodes.sort((a, b) => a.state.y - b.state.y)
    .map(({ id }, index) => [id, rows[index]!] as const));
}

function categoryOverview(categories: DashboardReport['categories'], connections: ReturnType<typeof categoryNetwork>): string {
  if (!categories.length) return '';
  const byId = new Map(categories.map((category) => [category.id, category]));
  const edges = connections.filter(({ source, target }) => byId.has(source) && byId.has(target));
  const label = (id: string) => {
    const category = byId.get(id)!;
    return t(esc(category.title), esc(category.titleJa ?? category.title));
  };
  const neighbors = categories.map(({ id }) => ({
    id, incoming: edges.filter(({ target }) => target === id), outgoing: edges.filter(({ source }) => source === id),
  }));
  // Open on an example with traffic on both sides, if the catalog has one.
  const prominence = ({ incoming, outgoing }: (typeof neighbors)[number]) => {
    const left = incoming.filter(({ primary }) => primary).length;
    const right = outgoing.filter(({ primary }) => primary).length;
    return Number(left > 0 && right > 0) * (edges.length + 1) + left + right;
  };
  const initial = neighbors.reduce((best, node) => prominence(node) > prominence(best) ? node : best).id;
  const picker = (lang: 'en' | 'ja') => {
    const options = categories.map(({ id, title, titleJa }) =>
      `<option value="${esc(id)}"${id === initial ? ' selected' : ''}>${esc(lang === 'ja' ? titleJa ?? title : title)}</option>`).join('');
    return `<label lang="${lang}">${lang === 'ja' ? '表示するカテゴリ' : 'Category'} <select lang="${lang}" data-overview-picker>${options}</select></label>`;
  };
  const card = (id: string, count: number, developmentOnly: boolean) =>
    `<li><div class="overview-node${developmentOnly ? ' development' : ''}"><button type="button" class="overview-select" data-overview-select="${esc(id)}">
      ${categoryIcon(id)}<span>${label(id)}</span></button>${listJump('category', id, categories.find(c => c.id === id)?.title ?? id)}<span class="overview-count">${count}</span></div></li>`;
  const lane = (edgesOnSide: typeof edges, side: 'incoming' | 'outgoing', height: number, includeDev: boolean) => {
    if (!edgesOnSide.length) return `<p class="overview-empty overview-${side}">${t('None', '該当なし')}</p>`;
    const incoming = side === 'incoming';
    const cards = edgesOnSide.map((edge) => card(incoming ? edge.source : edge.target,
      edge.primary + (includeDev ? edge.development : 0), !edge.primary));
    const arrows = edgesOnSide.map(({ source, target, primary, development }, i) => {
      // Match the vertical order at both ends. Shared control-point X coordinates
      // keep the paths from intersecting as they fan out at the center box.
      const offset = i - (edgesOnSide.length - 1) / 2;
      const outerY = height / 2 + offset * 52;
      const innerY = height / 2 + offset * Math.min(9, 48 / Math.max(1, edgesOnSide.length - 1));
      const [fromY, toY] = incoming ? [outerY, innerY] : [innerY, outerY];
      const kind = primary ? '' : ' development';
      return `<path class="overview-arrow${kind}" data-overview-source="${esc(source)}" data-overview-target="${esc(target)}"
        data-primary="${primary}" data-development="${development}" d="M 0 ${fromY} C 39 ${fromY} 49 ${toY} 86 ${toY}" marker-end="url(#overview-arrow${primary ? '' : '-dev'})"/>`;
    }).join('');
    return `<ul class="overview-column overview-${side}">${cards.join('')}</ul>
      <span class="overview-mobile-arrow ${side}" aria-hidden="true">↓</span>
      <svg class="overview-fan ${side}" viewBox="0 0 88 ${height}" height="${height}" aria-hidden="true">${arrows}</svg>`;
  };
  const views = neighbors.flatMap(({ id, incoming, outgoing }) => [false, true].map((includeDev) => {
    const left = includeDev ? incoming : incoming.filter(({ primary }) => primary);
    const right = includeDev ? outgoing : outgoing.filter(({ primary }) => primary);
    const height = Math.max(82, Math.max(left.length, right.length) * 52 - 8);
    return `<div class="overview-flow" data-overview-category="${esc(id)}" data-overview-mode="${includeDev ? 'all' : 'primary'}"${id !== initial || includeDev ? ' hidden' : ''}>
      <h3 class="overview-column-label overview-incoming">${t('Uses this category', 'このカテゴリを使う')}</h3>
      ${lane(left, 'incoming', height, includeDev)}
      <h3 class="overview-column-label overview-selected">${t('Selected category', '選択中のカテゴリ')}</h3>
      <div class="overview-center overview-selected">${categoryIcon(id)}<div><strong><span class="graph-name">${label(id)}${listJump('category', id, categories.find(c => c.id === id)?.title ?? id)}</span></strong>
        <button type="button" data-graph-open="relationships-${esc(id)}" aria-haspopup="dialog" aria-controls="relationships-${esc(id)}">${t('Package graph', 'パッケージ相関図')}</button>
      </div></div>
      <h3 class="overview-column-label overview-outgoing">${t('This category uses', 'このカテゴリが使う')}</h3>
      ${lane(right, 'outgoing', height, includeDev)}
    </div>`;
  })).join('');
  const headers = categories.map(({ id, title }) => `<th scope="col">${categoryIcon(id)}${label(id)}${listJump('category', id, title)}</th>`).join('');
  const matrix = neighbors.map(({ id, outgoing }) => {
    const counts = new Map(outgoing.map((edge) => [edge.target, edge]));
    const cells = categories.map(({ id: target }) => {
      const edge = counts.get(target);
      if (target === id) return '<td data-matrix-same>–</td>';
      if (!edge) return '<td>·</td>';
      const { primary, development } = edge;
      const value = development
        ? `<span data-count-kind="primary">${primary || '·'}</span><span data-count-kind="all">${primary + development}</span>`
        : String(primary);
      return `<td data-matrix-primary="${primary}" data-matrix-development="${development}"${primary ? '' : ' data-matrix-dev-only'}>${value}</td>`;
    }).join('');
    return `<tr><th scope="row">${categoryIcon(id)}${label(id)}${listJump('category', id, categories.find(c => c.id === id)?.title ?? id)}</th>${cells}</tr>`;
  }).join('');
  return `<details class="category-overview-toggle">
  <summary>${t('Show category dependencies', 'カテゴリ間の依存関係を表示')}</summary>
  <figure class="panel category-overview" id="category-dependency-overview" aria-labelledby="category-network-heading">
  <figcaption>
    <h2 id="category-network-heading">${t('Category dependencies', 'カテゴリ間の依存関係')}</h2>
    <p>${t('Arrows go from the category that uses a package to its dependency. Numbers count package pairs.', '矢印は利用側から依存先へ向かいます。数字は依存するパッケージの組数です。')}</p>
  </figcaption>
  <div class="overview-controls">
    ${picker('ja')}${picker('en')}
    <label class="development-toggle"><input type="checkbox" data-overview-show-dev> ${t('Include development dependencies', '開発時の依存も表示')}</label>
  </div>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <marker id="overview-arrow" viewBox="0 0 8 8" markerWidth="7" markerHeight="7" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 8 4 L 0 8 Z" fill="var(--runtime-edge)"/></marker>
    <marker id="overview-arrow-dev" viewBox="0 0 8 8" markerWidth="7" markerHeight="7" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 8 4 L 0 8 Z" fill="var(--muted)"/></marker>
  </defs></svg>
  <div class="overview-scroll" tabindex="0" role="region" aria-labelledby="category-network-heading">${views}</div>
  <p class="overview-scroll-hint" hidden>${t('Scroll sideways to see both sides of the diagram.', '図を横にスクロールすると左右の関係を確認できます。')}</p>
  <div class="overview-legend">
    <span><i class="overview-line" aria-hidden="true"></i>${t('Runtime, build and other', '実行・ビルドなど')}</span>
    <span data-count-kind="all"><i class="overview-line development" aria-hidden="true"></i>${t('Development only', '開発時のみ')}</span>
  </div>
  <details class="relationship-details overview-details">
    <summary id="overview-matrix-heading">${t('All category pairs', '全カテゴリの依存を一覧')}</summary>
    <p>${t('Read from the category using a package in the row to its dependency in the column.', '行が利用側、列が依存先です。')}</p>
    <div class="overview-matrix-scroll" tabindex="0" role="region" aria-labelledby="overview-matrix-heading">
      <table class="overview-matrix" style="min-width:${166 + categories.length * 62}px">
        <thead><tr><th scope="col">${t('Uses ↓ / Dependency →', '利用側 ↓ ／ 依存先 →')}</th>${headers}</tr></thead><tbody>${matrix}</tbody>
      </table>
    </div>
  </details>
</figure>
</details>`;
}

function relationshipDiagram(report: DashboardReport, categoryId: string, freshness = '', provenance = '', options: { includeDev?: boolean; diagramOnly?: boolean } = {}): string {
  const category = report.categories.find((entry) => entry.id === categoryId)!;
  const includeDev = options.includeDev !== false;
  const graph = categoryRelationships(report.packages, categoryId, { includeDev });
  if (!graph.primary.length) return '';
  const title = t(esc(category.title), esc(category.titleJa ?? category.title));
  // Dependents sit on the left and dependencies on the right, so every arrow
  // points left to right; a category related both ways appears on both sides.
  const layoutGraph = includeDev ? graph : categoryRelationships(report.packages, categoryId);
  const positions = new Map(graph.primary.map((pkg, i) => [pkg.repo, 64 + i * 76]));
  const sides = (['incoming', 'outgoing'] as const).map((direction) => {
    const incoming = direction === 'incoming';
    const groups = layoutGraph.external.filter((group) => group[direction].length);
    return {
      direction,
      rows: new Map(groups.map((group, i) => [group.category, 64 + i * 108])),
      links: groups.flatMap((group) => [...new Set(group[direction].map((edge) => incoming ? edge.target : edge.source))]
        .map((repo) => ({ category: group.category, repo }))),
    };
  });
  const height = Math.max(graph.primary.length * 76 + 90, ...sides.map(({ rows }) => rows.size * 108 + 90), 240);
  // Keep boxes stable across the development toggle and reduce crossings between columns.
  const cost = () => {
    let total = layoutGraph.internal.reduce((distance, edge) =>
      distance + Math.abs(positions.get(edge.source)! - positions.get(edge.target)!), 0);
    for (const { rows, links } of sides) {
      for (let i = 0; i < links.length; i++) {
        const link = links[i]!;
        const outside = rows.get(link.category)!;
        const inside = positions.get(link.repo)!;
        total += Math.abs(outside - inside) / 4;
        for (let j = i + 1; j < links.length; j++) {
          const other = links[j]!;
          if ((outside - rows.get(other.category)!) * (inside - positions.get(other.repo)!) < 0) total += height;
        }
      }
    }
    return total;
  };
  const polish = () => {
    for (const { rows } of sides) improveNodePositions(rows, cost);
    improveNodePositions(positions, cost);
    for (const { rows } of sides) improveNodePositions(rows, cost);
  };
  const columns = [{ prefix: 'package:', slots: positions },
    ...sides.map(({ rows, direction }) => ({ prefix: direction + ':', slots: rows }))];
  const snapshot = () => columns.map(({ prefix, slots }) => ({ prefix, slots: new Map(slots) }));
  const applyRows = (ordering: Iterable<readonly [string, number]>[]) => {
    for (const [index, rows] of ordering.entries()) {
      for (const [id, y] of rows) columns[index]!.slots.set(id, y);
    }
  };
  const initial = snapshot();
  const springs: LayoutSpring[] = [
    ...layoutGraph.internal.map(({ source, target, kinds }) => ({
      source: 'package:' + source, target: 'package:' + target, strength: kinds.every((kind) => kind === 'dev') ? .2 : 1,
    })),
    ...sides.flatMap(({ direction, links }) => links.map(({ category, repo }) =>
      ({ source: direction + ':' + category, target: 'package:' + repo, strength: 1 }))),
  ];
  polish();
  let best = snapshot();
  let bestCost = cost();
  for (const seed of [initial, best]) {
    applyRows(springOrder(seed, springs, (y) => y));
    polish();
    const score = cost();
    if (score < bestCost) {
      best = snapshot();
      bestCost = score;
    }
  }
  applyRows(best.map(({ slots }) => slots));
  const variantId = `${categoryId}-${includeDev ? 'all' : 'primary'}`;
  const marker = `arrow-${variantId}`;
  const byRepo = new Map(report.packages.map((pkg) => [pkg.repo, pkg]));
  const link = (repo: string) => {
    const pkg = byRepo.get(repo)!;
    return `<a href="${esc(pkg.github?.url ?? `https://github.com/${report.owner}/${repo}`)}">${esc(pkg.label)}</a>`;
  };
  const kindLabels = { build: ['fixed GUI build', '固定GUIのビルド'], prod: ['runtime', '実行時'], dev: ['development', '開発時'], peer: ['provided by host', 'ホスト側'], optional: ['optional', '任意'] } as const;
  const knownNames = new Set(report.packages.flatMap((pkg) => [pkg.manifest?.name, pkg.npm?.name].filter(Boolean)));
  const unlisted = graph.primary.flatMap((pkg) => (pkg.dependencies ?? [])
    .filter((dep) => dep.name.startsWith(report.scope + '/') && !knownNames.has(dep.name))
    .map((dep) => ({ repo: pkg.repo, ...dep })));
  const kindText = (edge: (typeof graph.edges)[number]) => edge.kinds.map((kind) => {
    const label = kindLabels[kind as keyof typeof kindLabels];
    return label ? t(label[0], label[1]) : esc(kind);
  }).join(', ');
  const edgeList = (edges: typeof graph.edges) => `<ul>${edges.map((edge) =>
    `<li>${link(edge.source)} → ${link(edge.target)} <span class="muted">(${kindText(edge)})</span>${edge.build ? `<br/><span class="muted">${t('Fixed GUI', '固定GUI')}: <a href="https://github.com/${esc(report.owner)}/${esc(edge.target)}/tree/${esc(edge.build.revision)}"><code>${esc(edge.build.revision)}</code></a><br/>${t('Collected HEAD', '収集時のHEAD')}: <code>${esc(byRepo.get(edge.target)?.revision?.head?.oid ?? '')}</code><br/>${t('Source', '根拠')}: <a href="https://github.com/${esc(report.owner)}/${esc(edge.source)}/blob/${esc(edge.build.sourceRevision)}/${edge.build.sourcePath}">site/source.json</a></span>` : ''}</li>`).join('')}</ul>`;
  const node = (pkg: DashboardPackage, x: number, y: number, caption = '') =>
    `<g class="graph-node primary" data-repo="${esc(pkg.repo)}">
      <rect x="${x}" y="${y}" width="250" height="60" rx="9"/>
      <foreignObject x="${x}" y="${y}" width="250" height="60"><div xmlns="http://www.w3.org/1999/xhtml" class="node-label package-graph-label">${packageIcon(pkg, true) || categoryIcon('package')}<div><strong class="graph-name"><a href="${esc(pkg.github?.url ?? `https://github.com/${report.owner}/${pkg.repo}`)}">${esc(pkg.label)}</a>${listJump('package', pkg.repo, pkg.label)}</strong>${caption}</div></div></foreignObject>
    </g>`;
  // Solid blue arrows are dependencies needed outside development;
  // development-only ones are thin and dashed, inside the category and toward
  // other categories alike.
  const developmentOnly = (edge: (typeof graph.edges)[number]) => edge.kinds.every((kind) => kind === 'dev');
  const orderedPackages = [...graph.primary].sort((a, b) => positions.get(a.repo)! - positions.get(b.repo)!);
  const primaryNodes = orderedPackages.map((pkg) => {
    const pin = graph.edges.find((edge) => edge.target === pkg.repo && edge.build)?.build;
    const caption = (pkg.repo === 'turbowarp-extension-data-editor'
      ? `<small>${t('Data editing contract / API', 'データ編集の契約・API')}</small>` : '')
      + (pin ? `<small>${t('Fixed GUI', '固定GUI')}: ${esc(pin.revision.slice(0, 7))}</small>` : '');
    return node(pkg, 390, positions.get(pkg.repo)!, caption);
  }).join('');
  const internalEdges = graph.internal.map((edge, i) => {
    const sy = positions.get(edge.source)! + 30;
    const ty = positions.get(edge.target)! + 30;
    const lane = 370 - i * 7;
    return `<path class="graph-edge${developmentOnly(edge) ? ' development' : ''}" data-edge-source="${esc(edge.source)}" data-edge-target="${esc(edge.target)}" data-edge-kinds="${esc(edge.kinds.join(' '))}" d="M390 ${sy} C${lane} ${sy},${lane} ${ty},390 ${ty}" marker-end="url(#${esc(marker)})"><title>${esc(edge.source)} → ${esc(edge.target)} (${esc(edge.kinds.join(', '))})</title></path>`;
  }).join('');
  const outsideNodes: string[] = [];
  const aggregateEdges: string[] = [];
  // Each count explains itself on hover with its rows of the exact list below,
  // without links, since the tooltip closes when the pointer leaves the count.
  const tooltips: string[] = [];
  for (const { rows, direction } of sides) {
    const incoming = direction === 'incoming';
    const x = incoming ? 14 : 756;
    const packageX = incoming ? 390 : 640;
    for (const group of graph.external) {
      const edges = group[direction];
      if (!edges.length) continue;
      const y = rows.get(group.category)!;
      const outsideY = y + 30;
      const outsideX = incoming ? x + 250 : x;
      const c = report.categories.find((entry) => entry.id === group.category);
      const categoryTitle = t(esc(c?.title ?? group.category), esc(c?.titleJa ?? c?.title ?? group.category));
      outsideNodes.push(`<g class="graph-node external" data-category="${esc(group.category)}" data-direction="${direction}">
        <rect x="${x}" y="${y}" width="250" height="60" rx="9"/>
        <foreignObject x="${x}" y="${y}" width="250" height="60"><div xmlns="http://www.w3.org/1999/xhtml" class="node-label">${categoryIcon(group.category)}<strong>${categoryTitle}</strong>${listJump('category', group.category, c?.title ?? group.category)}</div></foreignObject>
      </g>`);
      // Aggregate outside packages only; preserve the actual central endpoint.
      const endpoints = new Map<string, typeof group.incoming>();
      for (const edge of edges) {
        const repo = incoming ? edge.target : edge.source;
        const groupEdges = endpoints.get(repo) ?? [];
        groupEdges.push(edge);
        endpoints.set(repo, groupEdges);
      }
      for (const [repo, endpointEdges] of endpoints) {
        // Runtime and development-only pairs get separate arrows and counts;
        // when both exist, the runtime one runs just above the development one.
        const kinds = [endpointEdges.filter((edge) => !developmentOnly(edge)), endpointEdges.filter(developmentOnly)]
          .map((groupEdges, j) => ({ groupEdges, development: j === 1 }))
          .filter(({ groupEdges }) => groupEdges.length);
        for (const { groupEdges, development } of kinds) {
          const shift = kinds.length > 1 ? (development ? 1 : -1) : 0;
          const packageY = positions.get(repo)! + 30 + shift * 4;
          const startX = incoming ? outsideX : packageX;
          const endX = incoming ? packageX : outsideX;
          const startY = incoming ? outsideY + shift * 4 : packageY;
          const endY = incoming ? packageY : outsideY + shift * 4;
          const mid = (outsideX + packageX) / 2;
          const labelY = (startY + endY) / 2 + shift * 7;
          const source = incoming ? group.category : repo;
          const target = incoming ? repo : group.category;
          const kind = development ? ' development' : '';
          const ends = `data-external-category="${esc(group.category)}" data-central-repo="${esc(repo)}" data-direction="${direction}"`;
          const tooltip = `edge-tip-${esc(variantId)}-${tooltips.length}`;
          const central = esc(byRepo.get(repo)!.label);
          const n = groupEdges.length;
          tooltips.push(`<div class="edge-tooltip" id="${tooltip}" role="tooltip" hidden>
        <strong>${incoming ? `${categoryTitle} → ${central}` : `${central} → ${categoryTitle}`}</strong><br/>
        <span class="muted">${development ? t('Development only', '開発時のみ') : t('Runtime and other non-development', '実行時など開発時以外')} · ${t(`${n} package pair${n === 1 ? '' : 's'}`, `${n}組`)}</span>
        <ul>${groupEdges.map((edge) => `<li>${esc(byRepo.get(edge.source)!.label)} → ${esc(byRepo.get(edge.target)!.label)} <span class="muted">(${kindText(edge)})</span>${edge.build ? `<br/><span class="muted">${t('Fixed GUI', '固定GUI')}: <code>${esc(edge.build.revision.slice(0, 7))}</code></span>` : ''}</li>`).join('')}</ul>
      </div>`);
          aggregateEdges.push(`<path class="graph-edge aggregate${kind}" ${ends} d="M${startX} ${startY} C${mid} ${startY},${mid} ${endY},${endX} ${endY}" marker-end="url(#${esc(marker)})"><title>${esc(source)} → ${esc(target)} · ${n}</title></path>
          <g class="edge-count-label" ${ends} data-tooltip="${tooltip}" aria-describedby="${tooltip}">
            <rect class="edge-count${kind}" x="${mid - 14}" y="${labelY - 10}" width="28" height="20" rx="6"/>
            <text class="graph-text" x="${mid}" y="${labelY + 4}" text-anchor="middle">${n}</text>
          </g>`);
        }
      }
    }
  }
  const details = graph.external.map((group) => {
    const c = report.categories.find((entry) => entry.id === group.category);
    const heading = t(esc(c?.title ?? group.category), esc(c?.titleJa ?? c?.title ?? group.category));
    return `<h4>${heading}</h4>${edgeList([...group.incoming, ...group.outgoing])}`;
  }).join('');
  const picture = `    <div class="panel graph-panel" tabindex="0" role="region" aria-labelledby="graph-heading-${esc(categoryId)}">
      <svg class="relationship-svg" viewBox="0 0 1020 ${height}" role="group" aria-labelledby="graph-title-${esc(variantId)} graph-description-${esc(variantId)}">
        <title id="graph-title-${esc(variantId)}">${esc(category.title)} / ${esc(category.titleJa ?? category.title)}</title>
        <desc id="graph-description-${esc(variantId)}">Dependent → dependency. Solid blue: runtime and other non-development dependencies. Thin dashed: development-only dependencies. Arrows inside the category are actual internal edges; arrows to and from outside categories end at actual central packages, dependents on the left and dependencies on the right. 利用側 → 依存先。青の実線：実行時など開発時以外の依存。細い破線：開発時のみの依存。カテゴリ内の矢印は実際の依存、外部カテゴリとの矢印は中央の実際のパッケージに結びます（左が利用側、右が依存先）。Exact edges are listed below / 正確な関係は下の詳細一覧。</desc>
        <defs><marker id="${esc(marker)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="context-stroke"/></marker></defs>
        <rect class="category-boundary" x="342" y="14" width="346" height="${height - 28}" rx="16"/>
        <foreignObject x="360" y="20" width="310" height="36"><div xmlns="http://www.w3.org/1999/xhtml" class="node-label">${title}</div></foreignObject>
        ${internalEdges}${aggregateEdges.join('')}<g class="edge-highlight-layer" aria-hidden="true"></g>${primaryNodes}${outsideNodes.join('')}
      </svg>
      ${tooltips.join('\n      ')}
    </div>
`;
  if (options.diagramOnly) return picture;
  const primaryPicture = relationshipDiagram(report, categoryId, freshness, provenance, { includeDev: false, diagramOnly: true });
  return `<section data-graph-category="${esc(categoryId)}" aria-labelledby="graph-heading-${esc(categoryId)}">
    <div class="graph-variant" data-graph-mode="primary" hidden>${primaryPicture}</div>
    <div class="graph-variant" data-graph-mode="all">${picture}</div>
    <div class="graph-secondary">
    <label class="development-toggle"><input type="checkbox" data-show-dev checked> ${t('Include development dependencies', '開発時の依存も表示')}</label>
    <p>${t('Arrows point from the package that uses another package to the package it uses. Solid blue arrows are runtime and other non-development dependencies; thin dashed arrows are development-only dependencies. Clear the checkbox to hide development dependencies.', '矢印は「使うパッケージ → 使われるパッケージ」の向きです。青い実線の矢印は実行時など開発時以外の依存、細い破線の矢印は開発時のみの依存です。開発時の依存は、チェックを外すと非表示にできます。')}</p>
    <p>${t('Translucent boxes show category names only: categories that use central packages on the left, categories they use on the right, so every arrow points left to right. Categories must not depend on each other in a cycle; one that does appears on both sides with a warning. Their arrows end at the actual central packages, and the numbers summarize distinct package pairs for each category and central package, in each direction, counting development-only pairs separately.', '左右の半透明の枠はカテゴリ名のみを表示します。左は中央のパッケージを使うカテゴリ、右は中央のパッケージが使うカテゴリで、矢印はすべて左から右へ向かいます。カテゴリ間の依存は循環させず、循環している場合は該当カテゴリを左右の両方に表示して警告します。枠との矢印は中央の実際の依存元・依存先へ結び、数字はカテゴリと中央のパッケージごと・方向ごとの依存関係の組数です（開発時のみの組は別に数えます）。')}</p>
    ${graph.primary.some((pkg) => pkg.repo === 'turbowarp-extension-data-editor') ? `<p>${t('Extension arrows to turbowarp-extension-data-editor identify use of its data editing contract / API.', '機能拡張からturbowarp-extension-data-editorへの矢印は、同パッケージが提供するデータ編集の契約・APIの利用を示します。')}</p>` : ''}
    <details class="relationship-details"><summary>${t('Exact package relationships', 'パッケージ間の詳しい関係')}</summary>
    <p>${t('The graph shows catalog packages and their declared dependencies, including development dependencies, regardless of list filters. Dependencies not registered in the catalog are listed separately below.', '図はカタログ登録済みパッケージを対象とし、開発時の依存も含めています。一覧の絞り込みは反映しません。カタログ未登録の依存は下に分けて記載します。')}</p>
    ${graph.internal.length ? `<h4>${t('Within this category', 'このカテゴリ内')}</h4>${edgeList(graph.internal)}` : `<p class="relation-note">${t('No declared dependencies within this category.', 'カテゴリ内の依存宣言はありません。')}</p>`}
    ${details || `<p class="relation-note">${t('No declared relations with other catalog categories.', '他のカタログカテゴリとの依存関係はありません。')}</p>`}
    ${unlisted.length ? `<h4>${t('Not registered in the catalog', 'カタログ未登録の依存')}</h4><ul>${unlisted.map((dep) => `<li>${link(dep.repo)} → <code>${esc(dep.name)}</code> <span class="muted">(${t(kindLabels[dep.kind][0], kindLabels[dep.kind][1])})</span><br/><code>${esc(dep.range)}</code></li>`).join('')}</ul>` : ''}
    </details>
    ${freshness}
    <details class="graph-help"><summary>${t('Data sources', 'データの取得元')}</summary>
      <p>${t('Sources are package.json and verified build-source pins at the collected revision. A GUI pin and its collected HEAD are separate revisions. Outside relationships are grouped by category, central package, direction and whether they are development-only, using the visible dependency kinds.', '収集時点のpackage.jsonと、ビルド処理を照合した固定GUI情報を使用します。固定GUIと収集時のHEADは別のリビジョンです。カテゴリ外の関係は表示中の依存種別を使い、カテゴリ・中央のパッケージ・方向・開発時のみかどうかごとに集約します。')}</p>
      ${provenance}
      <ul>${graph.primary.map((pkg) => `<li><a href="https://github.com/${esc(report.owner)}/${esc(pkg.repo)}/blob/${esc(pkg.revision?.head?.oid ?? pkg.github?.defaultBranch ?? 'HEAD')}/package.json">${esc(pkg.label)}</a></li>`).join('')}</ul>
    </details>
    </div>
  </section>`;
}

async function main() {
  const report = JSON.parse(await readFile(DATA, 'utf8')) as DashboardReport;
  const catalogSource = await readFile(join(ROOT, 'catalog.yaml'), 'utf8').catch(() => null);
  const catalogHash = catalogSource === null ? null : createHash('sha256').update(catalogSource).digest('hex');
  const catalogMatches = Boolean(catalogHash && report.catalog?.sha256 === catalogHash);
  const snapshotTime = Date.parse(report.generatedAt);
  const recent = Number.isFinite(snapshotTime) && snapshotTime <= Date.now() + 60_000 && Date.now() - snapshotTime <= 86_400_000;
  // A dependency declared in the wrong place is not a failed collection: the data is current.
  const failedPackages = report.packages.filter((pkg) => pkg.errors.some((error) => !pkg.dependencyIssues?.includes(error)));
  const misdeclaredPackages = report.packages.filter((pkg) => pkg.dependencyIssues?.length);
  const verified = catalogMatches && recent && failedPackages.length === 0;
  const issues: [string, string][] = [];
  if (!catalogMatches) issues.push(report.catalog && catalogHash
    ? ['Category changes are not reflected in this snapshot.', 'カテゴリ定義の変更がデータに未反映です。']
    : ['The category definition used for this snapshot cannot be verified.', 'データに使用したカテゴリ定義を確認できません。']);
  if (!recent) issues.push(['The acquisition time is invalid or more than 24 hours old.', '取得日時が不明か、取得から24時間以上が経過しています。']);
  if (failedPackages.length) {
    // Name the packages, so a reader knows which rows may be out of date.
    const names = failedPackages.map((pkg) => esc(pkg.label));
    issues.push([
      `Collection failed for ${names.length} ${names.length === 1 ? 'package' : 'packages'}: ${names.join(', ')}.`,
      `${names.length}件のパッケージを取得できませんでした：${names.join('、')}。`,
    ]);
  }
  const timeLabel = Number.isFinite(snapshotTime) ? new Date(snapshotTime).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : report.generatedAt;
  const freshness = `<div class="data-as-of" data-freshness="${verified ? 'verified' : 'warning'}">
    <p>${t('Data acquired', 'データ取得')}: <time datetime="${esc(report.generatedAt)}">${esc(timeLabel)}</time></p>
    ${issues.length ? `<p class="data-warning" role="status">${issues.map(([en, ja]) => t(en, ja)).join(' ')} ${t('The view may differ from the current state.', '現在の状況と異なる可能性があります。')}</p>` : ''}
    ${misdeclaredPackages.length ? `<p class="data-warning" role="status" data-dependency-issues>${t(
      `Dependency declarations need attention: ${misdeclaredPackages.map((pkg) => esc(pkg.label)).join(', ')}. The data was collected; dependency releases do not update these declarations.`,
      `依存の書き方に確認が必要なパッケージがあります：${misdeclaredPackages.map((pkg) => esc(pkg.label)).join('、')}。データは取得済みですが、依存の自動更新の対象になりません。`)}</p>` : ''}
  </div>`;
  const provenance = `<p>${t('GitHub and npm data collected from', 'GitHub・npmの収集期間')}: ${esc(report.collectionStartedAt ?? report.generatedAt)} → ${esc(report.generatedAt)}</p>
    ${report.catalog ? `<p>catalog SHA-256: <code>${esc(report.catalog.sha256)}</code>${report.catalog.revision ? `<br/>${t('Catalog revision', 'カテゴリ定義のリビジョン')}: <code>${esc(report.catalog.revision)}</code>` : ''}</p>` : ''}`;
  // Keep collected metadata for planning, but omit deprecated rows and totals.
  report.packages = report.packages.filter((pkg) => !pkg.npm?.deprecated);

  // Category dependencies must form no cycle (see catalog.yaml). Dependencies
  // come from other repositories, so a new one can close a cycle at any time.
  const cycles = categoryCycles(report.packages);
  const cycleNames = (lang: 'title' | 'titleJa') => cycles.map((cycle) => cycle.map((id) => {
    const category = report.categories.find((entry) => entry.id === id);
    return esc(category?.[lang] ?? category?.title ?? id);
  }));
  const cycleWarning = cycles.length ? `<p class="data-warning" role="status" data-category-cycles>${t(
    `Categories depend on each other in a cycle: ${cycleNames('title').map((names) => `{${names.join(', ')}}`).join(' ')}. Move a package or split a category in catalog.yaml.`,
    `カテゴリ間の依存が循環しています：${cycleNames('titleJa').map((names) => `｛${names.join('、')}｝`).join('')}。catalog.yamlでパッケージを移動するか、カテゴリを分割してください。`)}</p>` : '';
  for (const cycle of cycles) console.warn(`warning: categories depend on each other in a cycle: ${cycle.join(', ')}`);

  // A site without dark mode produces two identical shots, so thumbnails.ts
  // keeps only the light one and `dark` stays null here.
  const thumbs = new Map(
    await Promise.all(
      report.packages.map(async (pkg): Promise<[string, Thumbnail]> => {
        const light = `thumbs/${pkg.repo}.light.png`;
        const dark = `thumbs/${pkg.repo}.dark.png`;
        const jaLight = `thumbs/${pkg.repo}.ja.light.png`;
        const jaDark = `thumbs/${pkg.repo}.ja.dark.png`;
        const japanese = pkg.pages?.overviewJaUrl && await exists(join(SITE, jaLight))
          ? {url: pkg.pages.overviewJaUrl, light: jaLight, dark: await exists(join(SITE, jaDark)) ? jaDark : null}
          : undefined;
        return [
          pkg.repo,
          {
            light: (await exists(join(SITE, light))) ? light : null,
            englishUrl: pkg.pages?.overviewEnUrl,
            japanese,
            dark: (await exists(join(SITE, dark))) ? dark : null,
          },
        ];
      }),
    ),
  );

  const byCategory = new Map<string, DashboardPackage[]>(report.categories.map((c) => [c.id, []]));
  for (const pkg of report.packages) {
    byCategory.get(pkg.category)?.push(pkg);
  }

  const head = HEADERS.map(([en, ja]) => `<th>${t(en, ja)}</th>`).join('');

  const visibleCategories = report.categories.filter((category) => byCategory.get(category.id)?.length);
  const courses = report.categories.find(category => category.id === 'courses');
  const workPages = [
    {
      id: 'kamishibai-works', icon: 'kamishibai', title: 'Kamishibai Works', titleJa: '紙芝居作品',
      description: 'Open a story in Plus Editor, browse its source or download a release.',
      descriptionJa: 'Plus Editor で紙芝居を開いたり、ソースやリリースを確認したりできます。',
      packages: report.packages.filter(isKamishibaiWork),
    },
    {
      id: 'courses', icon: 'courses', title: courses?.title ?? 'Courses', titleJa: courses?.titleJa ?? '講座一覧',
      description: courses?.description ?? '', descriptionJa: courses?.descriptionJa ?? courses?.description ?? '',
      packages: byCategory.get('courses') ?? [],
    },
  ].filter(page => page.packages.length);
  const overview = categoryOverview(visibleCategories, categoryNetwork(report.packages));
  // Every package gets exactly one group, and every group one page besides the
  // dashboard, which lists them all. An unknown category falls to development.
  const defaultGroup = (category: string) => {
    if (['foundation', 'kamishibai', 'measurement-apps', 'communication-apps', 'auxiliary-tools', 'project-library', 'in-development', 'apps', 'docs'].includes(category)) return 'use';
    if (['courses', 'education'].includes(category)) return 'learn';
    if (['editor-extensions', 'editor-testing'].includes(category)) return 'editor';
    if (['toolchain', 'toolchain-components'].includes(category)) return 'toolchain';
    if (category === 'forks') return 'forks';
    if (['data', 'media', 'spatial', 'camera', 'sensing', 'network', 'wraps'].includes(category)) return 'extensions';
    return 'infrastructure';
  };
  const packageGroup = (pkg: DashboardPackage) => pkg.dashboardGroup
    ?? (isKamishibaiWork(pkg) ? 'works' : defaultGroup(pkg.category));
  // A dependency domain can contain both extensions and libraries. Keep that
  // domain for graphs, with distinct anchors for its separate list sections.
  const sectionLabels: Record<string, [string, string, string, string]> = {
    'use:kamishibai': ['Kamishibai', '紙芝居',
      'The Kamishibai app, its guides and the story collection.', '紙芝居アプリ本体と、使い方のガイド・作品集。'],
    'works:kamishibai': ['Kamishibai Works', '紙芝居作品',
      'Picture stories to perform, read and remix.', '演じたり、読んだり、作り変えたりできる紙芝居の作品。'],
    'infrastructure:kamishibai': ['Kamishibai Site Support', '紙芝居サイトの共通部品',
      'Navigation shared by the Kamishibai app, guide and sample sites.', '紙芝居のアプリ・ガイド・作品集のサイトで共用するナビゲーション。'],
    'extensions:contracts': ['Shared Features & UI', '共通機能・UI',
      'Loadable extensions for shared data, expressions, framework integration and diagnostics.', '共通データ・式・フレームワーク連携・診断を作品で使うための機能拡張。'],
    'extensions:shell': ['App Controls', 'アプリ操作',
      'Loadable extensions for controlling the title and menus of a packaged app.', '作品からパッケージ化したアプリのタイトルやメニューを操作する機能拡張。'],
    'infrastructure:contracts': ['Extension Development Support', '拡張開発基盤',
      'Templates, manifest contracts and shared APIs used to develop extensions.', '拡張を開発するためのテンプレート・マニフェスト契約・共通API。'],
    'infrastructure:shell': ['App Runtime Support', 'アプリ実行基盤',
      'App shells, runtime adapters, extension loading and live reload.', 'アプリシェル・ランタイム接続・拡張読み込み・ライブリロード。'],
    'infrastructure:spatial': ['Support Libraries: 3D & Space', '補助ライブラリ（3D・空間）',
      'Libraries used by extensions and apps to process scene descriptions.', '機能拡張やアプリがシーン記述を処理するために利用するライブラリ。'],
    'infrastructure:camera': ['Support Libraries: QR Codes', '補助ライブラリ（QRコード）',
      'Libraries used by extensions and apps to encode and reconstruct linked QR codes.', '機能拡張やアプリが連結QRコードを生成・復元するために利用するライブラリ。'],
  };
  const groups = [
    {
      id: 'use', title: t('Apps', 'アプリ'),
      description: t('The editor, apps and browser tools you can open and use, with their guides and samples.', '開いてすぐ使えるエディター・アプリ・ブラウザ上のツールと、そのガイド・サンプル。'),
    },
    {
      id: 'works', title: t('Kamishibai Works', '紙芝居作品'),
      description: t('Stories made with the Kamishibai app.', '紙芝居アプリで作った作品。'),
    },
    {
      id: 'learn', title: t('Courses & Curriculum', '講座・教育課程'),
      description: t('Pura and Moko courses, learning paths and curriculum alignment.', 'プラとモコの講座と、学習経路・教育課程との対応。'),
    },
    {
      id: 'extensions', title: t('TurboWarp-Plus Extensions', 'TurboWarp-Plus<wbr><span class="nowrap">機能拡張</span>'),
      description: t('Extensions loaded into projects, organized by what they do.', '作品に読み込んで使う機能拡張を、用途別に探せます。'),
    },
    {
      id: 'editor', title: t('Editor Components', 'エディターの構成部品'),
      description: t('Libraries used only by the editor, and its test support.', 'エディター専用のライブラリと、テスト基盤。'),
    },
    {
      id: 'toolchain', title: t('Toolchain', 'ツールチェーン'),
      description: t('Standalone development commands and reusable build and preview tools.', '単独で使う開発コマンドと、他のプロジェクトに組み込むビルド・プレビュー用ツール。'),
    },
    {
      id: 'infrastructure', title: t('Development & Runtime Support', '開発・実行基盤'),
      description: t('Extension development APIs and templates, app runtime support and helper libraries.', '拡張開発用のAPI・テンプレート、アプリの実行基盤、補助ライブラリ。'),
    },
    {
      id: 'forks', title: t('Upstream Forks', '上流フォーク'),
      description: t('Upstream source forks used in the TurboWarp Plus family.', 'TurboWarp Plusで利用する上流プロジェクトのフォーク。'),
    },
  ].map((group) => ({...group, categories: visibleCategories.flatMap((category) => {
    const packages = byCategory.get(category.id)!.filter((pkg) => packageGroup(pkg) === group.id);
    if (!packages.length) return [];
    const labels = sectionLabels[`${group.id}:${category.id}`];
    return [{
      ...category,
      ...(labels ? {title: labels[0], titleJa: labels[1], description: labels[2], descriptionJa: labels[3]} : {}),
      id: group.id === 'works' ? `${category.id}-works`
        : defaultGroup(category.id) === group.id ? category.id : `${group.id}-${category.id}`,
      sourceCategory: category,
      packages,
    }];
  })})).filter((group) => group.categories.length);

  // Keep the app page independent of the primary extension rows in the dashboard.
  const appGroups = groups.filter(group => group.id === 'use').map(group => ({...group}));
  const extensionGroup = groups.find((group) => group.id === 'extensions');
  if (extensionGroup && published) {
    const catalog = published;
    const old = extensionGroup.categories;
    const mapped = new Set<string>();
    const ordered = catalog.display.categories.flatMap(group => {
      const packages = group.extensions.flatMap(id => {
        const entry = catalog.extensions.find(e => e.id === id);
        const pkg = entry && report.packages.find(p => entry.package.endsWith('/' + p.repo));
        if (!pkg || mapped.has(pkg.repo) || (!group.palette && group.id !== 'upcoming')) return [];
        mapped.add(pkg.repo);
        return [{...pkg, label: entry!.name}];
      });
      if (!packages.length) return [];
      const sourceCategory = visibleCategories.find(c => c.id === packages[0].category);
      if (!sourceCategory) throw new Error('Missing dependency category for ' + packages[0].repo);
      return [{...sourceCategory, id: 'plus-' + group.id, title: group.title, titleJa: group.titleJa,
        description: '', descriptionJa: '', packages, sourceCategory}];
    });
    // Keep packages outside the installable catalog accessible in their existing sections.
    extensionGroup.categories = [...ordered, ...old.map(c => ({...c, packages: c.packages.filter(p => !mapped.has(p.repo))}))
      .filter(c => c.packages.length)];
    for (const group of groups) {
      if (group.id !== 'extensions') group.categories = group.categories.map(c =>
        ({...c, packages: c.packages.filter(p => !mapped.has(p.repo))})).filter(c => c.packages.length);
    }
  }
  // An extension with no working blocks yet is listed under development instead.
  const extensions = extensionGroup && {...extensionGroup, categories: extensionGroup.categories
    .map((category) => ({...category, packages: category.packages.filter((pkg) => pkg.availability !== 'unimplemented')}))
    .filter((category) => category.packages.length)};
  // The same packages stay in the dashboard's list, where the development filters need them.
  const extensionsPage = extensions && {
    id: 'extensions', icon: 'wraps', title: 'Extensions', titleJa: '拡張',
    description: 'Blocks you load into a project. Choose by purpose, try a demo and see what each one needs.',
    descriptionJa: '作品に読み込んで使うブロックです。用途から選び、デモで試し、必要な権限を確認できます。',
    packages: extensions.categories.flatMap((category) => category.packages),
  };

  const upcoming = extensionGroup?.categories.flatMap((category) => category.packages)
    .filter((pkg) => pkg.availability === 'unimplemented') ?? [];
  const upcomingLabels = {
    title: 'Extensions in Preparation', titleJa: '準備中の拡張',
    description: 'Extensions with no working blocks yet.', descriptionJa: 'まだ使えるブロックがない機能拡張。',
  };
  // What people build with comes before the parts the family itself is made of.
  const developOrder = ['toolchain', 'infrastructure', 'editor', 'upcoming', 'forks'];
  const developGroups = groups.flatMap((group) => {
    if (['editor', 'toolchain', 'infrastructure', 'forks'].includes(group.id)) return [group];
    if (group.id !== 'extensions' || !upcoming.length) return [];
    return [{...group, id: 'upcoming', title: t(upcomingLabels.title, upcomingLabels.titleJa),
      description: t(upcomingLabels.description, upcomingLabels.descriptionJa),
      categories: [{...upcomingLabels, id: 'upcoming-extensions', packages: upcoming,
        sourceCategory: {id: 'in-development', title: upcomingLabels.title}}]}];
  }).sort((a, b) => developOrder.indexOf(a.id) - developOrder.indexOf(b.id));
  const groupPackages = (listed: typeof groups) => listed.flatMap((group) => group.categories.flatMap((category) => category.packages));
  const purposePages = [
    {
      id: 'apps', icon: 'measurement-apps', title: 'Apps', titleJa: 'アプリ', groups: appGroups,
      description: 'Open the editor, apps and browser tools, or read their guides.',
      descriptionJa: 'エディター・アプリ・ブラウザ上のツールを開いたり、ガイドを読んだりできます。',
      packages: groupPackages(appGroups),
    },
    {
      id: 'develop', icon: 'toolchain', title: 'Development', titleJa: '開発', groups: developGroups,
      description: 'Tools, templates and libraries for building extensions and apps, and the parts the family is made of.',
      descriptionJa: '拡張やアプリを作るためのツール・テンプレート・ライブラリと、ファミリーを構成する部品です。',
      packages: groupPackages(developGroups),
    },
  ].filter((page) => page.packages.length);

  const tableOfContents = (listed: typeof groups) => `<nav class="category-toc" aria-labelledby="toc-heading">
  <h2 id="toc-heading">${t('Contents', '目次')}</h2>
  ${listed.map((group) => `<div class="toc-group" data-toc-group="${group.id}">
    <h3>${group.title}</h3>
    <ul>${group.categories.map((category) => `<li><a href="#category-${esc(category.id)}" data-category-link="${esc(category.id)}">${categoryIcon(category.sourceCategory.id)}${t(esc(category.title), esc(category.titleJa ?? category.title))}</a></li>`).join('')}</ul>
  </div>`).join('\n')}
</nav>`;

  const sections = new Map(groups.flatMap((group) => group.categories)
    .map((category) => {
      const packages = category.packages;
      const source = category.sourceCategory;
      const sources = category.id.startsWith('plus-') ?
        visibleCategories.filter(c => packages.some(pkg => pkg.category === c.id)) : [source];

      const editorUrl = report.site?.demoEditorUrl ?? DEFAULT_DEMO_EDITOR;
      const heading = t(esc(category.title), esc(category.titleJa ?? category.title));
      const lead = category.description
        ? `<p class="lead">${t(esc(category.description), esc(category.descriptionJa ?? category.description))}</p>`
        : '';

      return [category.id, `<section data-category="${esc(category.id)}" data-source-category="${sources.map(c => esc(c.id)).join(' ')}" id="category-${esc(category.id)}" aria-labelledby="category-heading-${esc(category.id)}" tabindex="-1">
  <div class="category-heading"><h4 id="category-heading-${esc(category.id)}">${categoryIcon(source.id)}${heading}</h4>
    ${sources.map(source => `<button type="button" class="category-graph" data-graph-open="relationships-${esc(source.id)}" aria-haspopup="dialog" aria-controls="relationships-${esc(source.id)}" title="${esc(source.title)} / ${esc(source.titleJa ?? source.title)}: All packages in this dependency category / 依存カテゴリ全体のパッケージ相関図">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 7L16 7M7 9L11 17M17 9L13 17"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="12" cy="19" r="3"/></svg>
      <span class="sr-only">${t(`View all relationships: ${esc(source.title)}`, `依存カテゴリ全体のパッケージ相関図を表示：${esc(source.titleJa ?? source.title)}`)}</span>
    </button>`).join('')}
  </div>
  ${lead}
  ${metaCards(category.id)}
  <div class="panel"><table>
    <thead><tr>${head}</tr></thead>
    <tbody>
${packages.map(pkg => row(pkg, thumbs.get(pkg.repo), editorUrl)).join('\n')}
    </tbody>
  </table></div>
</section>`] as const;
    }));
  const groupedSections = groups.map((group) => `<div class="package-group" data-package-group="${group.id}" role="group" aria-labelledby="group-heading-${group.id}">
  <header><h3 id="group-heading-${group.id}">${group.title}</h3><p>${group.description}</p></header>
  ${group.categories.map((category) => sections.get(category.id)).join('\n')}
</div>`).join('\n');

  const counts = [
    report.packages.length,
    report.packages.filter((p) => p.npm?.published).length,
    report.packages.filter((p) => p.pages?.enabled).length,
    report.packages.reduce((sum, p) => sum + (p.github?.openIssues ?? 0), 0),
    report.packages.reduce((sum, p) => sum + (p.github?.openPullRequests ?? 0), 0),
    report.packages.filter((p) => p.revision?.state === 'unreleased').length,
    report.packages.filter((p) => p.dependencies?.some((d) => d.stale && d.family)).length,
    report.packages.filter((p) => p.dependencies?.some((d) => d.stale && !d.family)).length,
    report.packages.filter((p) => p.dependencies?.some((d) => d.local)).length,
  ];

  const stats = STAT_LABELS.map(
    ([en, ja], i) =>
      `  <div class="stat"><b>${counts[i]}</b><span class="label">${t(en, ja)}</span></div>`,
  ).join('\n');

  const filterBoxes = FILTERS.map(
    ([flag, en, ja]) =>
      `  <label><input type="checkbox" data-filter="${flag}"> ${t(en, ja)}</label>`,
  ).join('\n');

  const site = report.site ?? {};
  const generated = esc(report.generatedAt);
  const repoUrl = esc(site.repoUrl ?? '#');

  const navigation = (current: string) => {
    const link = (id: string, icon: string, label: string, packages?: DashboardPackage[], anchors: string[] = []) => {
      const active = id === current ? ' aria-current="page"' : '';
      const targets = current === 'dashboard' && anchors.length ? ` data-anchors="${esc(anchors.join(' '))}"` : '';
      const count = packages ? `<small>${packages.filter(pkg => !pkg.practiceFor).length}</small>` : '';
      return `<a href="${id}.html"${active}${targets}>${categoryIcon(icon)}${label}${count}</a>`;
    };
    const purpose = (id: string) => {
      const page = purposePages.find((entry) => entry.id === id);
      return page ? link(id, page.icon, t(page.title, page.titleJa), page.packages) : '';
    };
    // The dashboard has every package and category, so only anchors it lacks move:
    // DSL editions of a work, and the family header's former link to the extensions.
    const editions = (packages: DashboardPackage[]) =>
      packages.flatMap(pkg => (pkg.workspacePackages ?? []).map(edition => `work-${edition.name}`));
    return `<nav class="page-nav" aria-label="TurboWarp Plus">
  ${purpose('apps')}
  ${extensionsPage ? link('extensions', extensionsPage.icon, t(extensionsPage.title, extensionsPage.titleJa), extensionsPage.packages, ['group-heading-extensions']) : ''}
  ${workPages.map(page => link(page.id, page.icon, t(esc(page.title), esc(page.titleJa)), page.packages, editions(page.packages))).join('\n')}
  ${courses ? link('curriculum/index', 'courses', t('Unit-level paths & curriculum (JA)', '単元別学習経路・教育課程')) : ''}
  ${courses ? link('glossary', 'courses', t('Course glossary (JA)', '統合用語索引')) : ''}
  ${purpose('develop')}
  <span class="page-nav-all">${link('dashboard', 'package', t('Dashboard', 'ダッシュボード'))}</span>
</nav>`;
  };
  const pageHtml = (content: string, page?: typeof workPages[number]) => {
    const siteTitle = esc(site.title ?? 'Packages');
    const headerSection = page?.id === 'kamishibai-works' ? 'kamishibai'
      : page && ['apps', 'extensions', 'develop'].includes(page.id) ? page.id : '';
    const heading = page ?? { title: 'Package Dashboard', titleJa: 'パッケージのダッシュボード' };
    const title = `${esc(heading.title)} · ${siteTitle}`;
    const description = esc(page?.description ?? site.tagline ?? '');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<script>${EARLY_SCRIPT}</script>
<style>${STYLE}</style>
</head>
<body>
<!-- The family bar, the same one every package's documentation site carries.
     It is placed here rather than left to the script so that it does not
     become sticky: on this page the filter toolbar is what should stay in
     view. npm="none" because this repository is the index, not a package. -->
<turbowarp-plus-header repo="turbowarp-plus-packages" npm="none" lang-switch="buttons"${headerSection ? ` section="${headerSection}"` : ''}></turbowarp-plus-header>
<div class="wrap${page ? ' work-page' : ''}">
<header class="hero">
  <img class="mark" src="assets/icon.svg" alt="">
  <div>
    <h1 data-site-title="${siteTitle}">${t(esc(heading.title), esc(heading.titleJa))}</h1>
    <p>${t(description, esc(page?.descriptionJa ?? site.taglineJa ?? site.tagline ?? ''))}</p>
    ${
      !page && site.disclaimer
        ? `<div class="disclaimer">${t(esc(site.disclaimer), esc(site.disclaimerJa ?? site.disclaimer))}</div>`
        : ''
    }
  </div>
</header>

${navigation(page?.id ?? 'dashboard')}
${content}

<footer>
  ${t(`Generated ${generated}`, `生成 ${generated}`)} ·
  <a href="${repoUrl}">${t('source', 'ソース')}</a> ·
  <a href="${repoUrl}/blob/main/catalog.yaml">catalog.yaml</a> ·
  <a href="${repoUrl}/blob/main/docs/dependency-compatibility.ja.md">${t('dependency policy', '依存の固定方針')}</a>
</footer>
</div>
<script>${SCRIPT}</script>
<script type="module" src="${esc(site.headerScript ?? DEFAULT_HEADER_SCRIPT)}"></script>
</body>
</html>
`;
  };

  const filters = `${filterBoxes}
  <label><input type="checkbox" id="external"> ${t('show all dependencies outside the family', 'ファミリー外の依存もすべて表示')}</label>
  <span class="legend">${t('💀 local reference · ⚠️ outdated range', '💀 ローカル参照 ・ ⚠️ 更新あり')}</span>`;
  const toolbar = (controls: string) => `<div class="toolbar">
  <label class="sr-only" for="q">${t('Filter by name or description', '名前や説明で絞り込み')}</label>
  <input id="q" type="search" placeholder="Filter by name or description…" autocomplete="off" aria-describedby="view-status">
${controls}
</div>
<p id="view-status" class="view-status" role="status" aria-live="polite"></p>`;
  const dashboard = `<main class="catalog-layout">
${overview}
${tableOfContents(groups)}
<section id="package-list" class="main-content" aria-labelledby="list-heading">
<h2 id="list-heading">${t('Package list', 'パッケージ一覧')}</h2>
${freshness}
${cycleWarning}
<details class="graph-help"><summary>${t('Data sources', 'データの取得元')}</summary>${provenance}</details>
<p class="lead">${t('Every package in the family, with its development status. To find something by purpose, use the pages above.', 'ファミリーの全パッケージと開発状況をまとめた一覧です。用途から探すときは、上の各ページを使ってください。')}</p>
<div class="stats">
${stats}
</div>
${toolbar(filters)}
${groupedSections}
${specialCategories()}
</section>
</main>

${report.categories.filter((category) => byCategory.get(category.id)?.length).map((category) => `
<dialog class="relationship-dialog" id="relationships-${esc(category.id)}" aria-labelledby="graph-heading-${esc(category.id)}">
  <div class="dialog-toolbar"><h2 id="graph-heading-${esc(category.id)}">${t(`Package relationships: <span class="dialog-category">${esc(category.title)}</span>`, `パッケージ相関図: <span class="dialog-category">${esc(category.titleJa ?? category.title)}</span>`)}</h2><button type="button" class="dialog-close" data-graph-close autofocus>${t('Close', '閉じる')} <span aria-hidden="true">×</span></button></div>
  <div class="dialog-body">
    ${relationshipDiagram(report, category.id, cycles.some((cycle) => cycle.includes(category.id)) ? freshness + cycleWarning : freshness, provenance)}
  </div>
</dialog>`).join('\n')}`;
  // The family header reads this for its "Try it in the editor" button, so a site
  // gets one as soon as its demo is published. Only demos that the collection
  // could download are here; courses and works have their own ways in.
  const demos = Object.fromEntries(report.packages
    .filter(pkg => pkg.demo && URL.parse(pkg.demo.projectUrl)?.protocol === 'https:' && pkg.category !== 'courses' && pkg.category !== 'kamishibai')
    .map(pkg => [pkg.repo, { projectUrl: pkg.demo!.projectUrl, title: pkg.demo!.title }]));
  await writeFile(join(SITE, 'demos-v1.json'), JSON.stringify({ schemaVersion: 1, demos }) + '\n');
  // site/index.html is the hand-written entry page; it forwards the dashboard's old bookmarks here.
  await writeFile(join(SITE, 'dashboard.html'), pageHtml(dashboard));
  if (extensions && extensionsPage) {
    const npmNames = new Map(report.packages.flatMap((pkg) => pkg.npm?.name ? [[pkg.repo, pkg.npm.name] as const] : []));
    const editorUrl = report.site?.demoEditorUrl ?? DEFAULT_DEMO_EDITOR;
    await writeFile(join(SITE, 'extensions.html'), pageHtml(`<main class="catalog-layout">
${tableOfContents([extensions])}
<div id="package-list" class="main-content">
${toolbar('')}
${extensions.categories.map((category) => `<section data-category="${esc(category.id)}" id="category-${esc(category.id)}" aria-labelledby="category-heading-${esc(category.id)}" tabindex="-1">
  <h2 id="category-heading-${esc(category.id)}">${categoryIcon(category.sourceCategory.id)} ${t(esc(category.title), esc(category.titleJa ?? category.title))}</h2>
  ${category.description ? `<p class="lead">${t(esc(category.description), esc(category.descriptionJa ?? category.description))}</p>` : ''}
  ${metaCards(category.id)}
  <div class="panel"><table class="work-table extension-list">
    <thead><tr><th class="work-name">${t('Extension', '拡張')}</th><th>${t('Demo', 'デモ')}</th><th>${t('Links', 'リンク')}</th></tr></thead>
    <tbody>
${category.packages.map((pkg) => extensionRow(pkg, thumbs.get(pkg.repo), editorUrl, npmNames)).join('\n')}
    </tbody>
  </table></div>
</section>`).join('\n')}
${specialCategories()}
</div>
</main>`, extensionsPage));
  }
  for (const page of purposePages) {
    // One group needs no heading of its own: the page title already says it.
    const grouped = page.groups.length > 1;
    const heading = grouped ? 'h3' : 'h2';
    await writeFile(join(SITE, `${page.id}.html`), pageHtml(`<main class="catalog-layout">
${tableOfContents(page.groups)}
<div id="package-list" class="main-content">
${toolbar('')}
${page.groups.map((group) => `<div class="package-group" data-package-group="${group.id}">
${grouped ? `<header><h2 id="group-heading-${group.id}">${group.title}</h2><p>${group.description}</p></header>` : ''}
${group.categories.map((category) => `<section data-category="${esc(category.id)}" id="category-${esc(category.id)}" aria-labelledby="category-heading-${esc(category.id)}" tabindex="-1">
  <${heading} id="category-heading-${esc(category.id)}">${categoryIcon(category.sourceCategory.id)} ${t(esc(category.title), esc(category.titleJa ?? category.title))}</${heading}>
  ${category.description ? `<p class="lead">${t(esc(category.description), esc(category.descriptionJa ?? category.description))}</p>` : ''}
  <div class="panel"><table class="work-table purpose-list">
    <thead><tr><th class="work-name">${t('Name', '名前')}</th>${page.id === 'develop' ? '<th>npm</th>' : ''}<th>${t('Links', 'リンク')}</th></tr></thead>
    <tbody>
${category.packages.map((pkg) => purposeRow(pkg, thumbs.get(pkg.repo), page.id === 'develop')).join('\n')}
    </tbody>
  </table></div>
</section>`).join('\n')}
</div>`).join('\n')}
</div>
</main>`, page));
  }
  for (const page of workPages) {
    // Source is the curriculum snapshot built by the Pages workflow. Standalone local
    // render/test fixtures may omit it; publication explicitly requires the export.
    const overviewFile = join(SITE, 'curriculum', 'v1', 'course-paths.json');
    const directory = page.id === 'courses' && await exists(overviewFile)
      ? courseDirectory(JSON.parse(await readFile(overviewFile, 'utf8')) as CoursePathData, page.packages, report.packages) : undefined;
    const list = `<main id="package-list">
${freshness}
${toolbar(`${directory?.controls ?? ''}<details class="work-filters"><summary>${t('Development filters', '開発情報で絞り込む')}</summary><div>${filters}</div></details>`)}
${directory ? directory.graph : ''}
<section data-category="${page.id}" id="category-${page.id}" tabindex="-1">
  ${workTable(page.packages, report.site?.demoEditorUrl ?? DEFAULT_DEMO_EDITOR, thumbs, directory)}
</section>
</main>`;
    await writeFile(join(SITE, `${page.id}.html`), pageHtml(list, page));
  }
  console.log(`wrote ${SITE} (${1 + (extensionsPage ? 1 : 0) + purposePages.length + workPages.length} pages, ${report.packages.length} packages, en/ja)`);
}

await main();
