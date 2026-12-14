#!/usr/bin/env -S npx tsx
/**
 * README figures: one picture per package, in English and Japanese, meant to
 * sit at the top of the package's README.md and README.ja.md.
 *
 * Each package has a spec at readme-figures/specs/<repo>.yaml. A spec either
 * captures the package working (kind demo, editor or page) or draws the idea
 * of a package that has nothing to photograph (kind concept).
 *
 * Captures are cropped to the part that shows the feature — a stage, the
 * package's blocks, one panel — never the whole editor or screen. Two or more
 * crops are laid side by side with an arrow between them ("blocks -> result").
 *
 * Output: readme-figures/out/<repo>/figure.<lang>.png and an index.html that
 * shows every figure for review.
 *
 *   npm run readme-figures                 # every spec
 *   npm run readme-figures -- bubble kvs   # specs whose repo name contains a filter
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser, Locator, Page } from 'playwright';
import YAML from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SPECS = join(ROOT, 'readme-figures', 'specs');
const OUT = join(ROOT, 'readme-figures', 'out');
const CATALOG = join(ROOT, 'catalog.yaml');
const EDITOR = 'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html';
const LANGS = ['en', 'ja'] as const;
const CONCURRENCY = 3;

type Lang = (typeof LANGS)[number];
type Text = string | Record<Lang, string>;

/** Where to crop. Stage coordinates are Scratch's 480x360 stage, origin top-left. */
type Clip =
  | 'stage'
  | 'palette'
  | 'scripts'
  | { stage: [number, number, number, number] }
  | { selector: string; pad?: number; nth?: number }
  | { text: Text; pad?: number; up?: number }
  | { rect: [number, number, number, number] };

type Step =
  | { flag: true }
  | { category: Text }
  | { click: Text; exact?: boolean }
  | { clickSelector: string }
  | { press: string }
  | { type: string }
  | { wait: number }
  | { eval: string }
  /** Stack the code area's scripts top to bottom (or left to right) so none overlap. */
  | { arrange: 'column' | 'row' };

interface Concept {
  tagline: Text;
  /** Heading of the centre box; defaults to the figure title. */
  coreTitle?: Text;
  leftLabel?: Text;
  left?: Text[];
  core: Text[];
  rightLabel?: Text;
  right?: Text[];
  note?: Text;
}

interface Spec {
  repo: string;
  kind: 'demo' | 'editor' | 'page' | 'concept';
  alt: Record<Lang, string>;
  /** demo: an SB3 opened in the Plus Editor. */
  project?: string;
  /** page: the page to open; editor: defaults to the Plus Editor. */
  url?: Text;
  viewport?: [number, number];
  steps?: Step[];
  clip?: Clip | Clip[];
  /** Arrow labels between crops, one fewer than clips. */
  arrows?: Text[];
  /**
   * How crops are laid out. auto (default) puts them side by side, unless that
   * would make the figure wider than a README can show legibly; then it stacks them.
   */
  layout?: 'auto' | 'row' | 'column';
  /** Captions under each crop. */
  captions?: Text[];
  concept?: Concept;
  title?: Text;
}

const t = (text: Text | undefined, lang: Lang) =>
  text === undefined ? '' : typeof text === 'string' ? text : text[lang] ?? text.en;
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function loadSpecs(filters: string[]): Promise<Spec[]> {
  const files = (await readdir(SPECS)).filter((f) => f.endsWith('.yaml')).sort();
  const specs: Spec[] = [];
  for (const file of files) {
    const repo = file.replace(/\.yaml$/, '');
    if (filters.length && !filters.some((f) => repo.includes(f))) continue;
    const spec: Spec = { repo, ...YAML.parse(await readFile(join(SPECS, file), 'utf8')) };
    const problems = validate(spec);
    if (problems.length) throw new Error(`specs/${file}:\n  ${problems.join('\n  ')}`);
    specs.push(spec);
  }
  return specs;
}

/**
 * Catch what YAML lets through silently: an unquoted comma in a flow map such as
 * `{ en: a, b, ja: c }` adds a key `b` and cuts the English text short.
 */
export function validate(spec: Spec): string[] {
  const problems: string[] = [];
  if (!['demo', 'editor', 'page', 'concept'].includes(spec.kind)) problems.push(`unknown kind: ${spec.kind}`);
  if (!spec.alt?.en?.trim() || !spec.alt?.ja?.trim()) problems.push('alt needs en and ja');
  if (spec.kind === 'demo' && !spec.project) problems.push('demo needs project');
  if (spec.kind === 'page' && !spec.url) problems.push('page needs url');
  if (spec.kind === 'concept' && (!spec.concept?.tagline || !spec.concept.core?.length)) {
    problems.push('concept needs tagline and core');
  }
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${path}[${i}]`));
    else if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.includes('en') || keys.includes('ja')) {
        const extra = keys.filter((k) => k !== 'en' && k !== 'ja');
        if (extra.length) problems.push(`${path}: unexpected keys ${extra.join(', ')} (quote text containing commas)`);
        for (const lang of LANGS) {
          const text = (value as Record<string, unknown>)[lang];
          if (typeof text !== 'string' || !text.trim()) problems.push(`${path}.${lang}: missing text`);
        }
      } else {
        for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
      }
    }
  };
  walk({ alt: spec.alt, title: spec.title, url: spec.url, concept: spec.concept, arrows: spec.arrows, captions: spec.captions }, '');
  return problems;
}

interface CatalogInfo {
  label: string;
  category: Record<Lang, string>;
}

async function loadCatalog(): Promise<Map<string, CatalogInfo>> {
  const catalog = YAML.parse(await readFile(CATALOG, 'utf8'));
  const map = new Map<string, CatalogInfo>();
  for (const cat of catalog.categories) {
    for (const repo of cat.packages) {
      const o = catalog.overrides?.[repo] ?? {};
      map.set(repo, {
        label: o.workTitle?.en ?? repo,
        category: { en: cat.title, ja: cat.titleJa ?? cat.title },
      });
    }
  }
  return map;
}

// ---------------------------------------------------------------- capture

async function openForLang(browser: Browser, spec: Spec, lang: Lang): Promise<Page> {
  const [width, height] = spec.viewport ?? [1440, 900];
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    locale: lang === 'ja' ? 'ja-JP' : 'en-US',
    reducedMotion: 'reduce',
    permissions: ['camera', 'microphone'],
  });
  const page = await context.newPage();
  page.on('dialog', (dialog) => dialog.accept().catch(() => {}));
  let url: string;
  if (spec.kind === 'demo') {
    url = `${EDITOR}?locale=${lang}&project_url=${encodeURIComponent(spec.project!)}`;
  } else if (spec.kind === 'editor') {
    url = spec.url ? t(spec.url, lang) : `${EDITOR}?locale=${lang}`;
  } else {
    url = t(spec.url, lang);
  }
  await page.goto(url, { waitUntil: 'networkidle', timeout: 90_000 }).catch(() => {});
  if (spec.kind === 'demo' || spec.kind === 'editor') await settleEditor(page);
  return page;
}

/** Let the project load, accept the extension review and leave the editor idle. */
async function settleEditor(page: Page) {
  await page.waitForSelector('.blocklyWorkspace', { timeout: 60_000 }).catch(() => {});
  // A large project shows its extension review late; isVisible() would not wait for it.
  const allow = page.getByRole('button', { name: /すべて有効にして実行|Enable all|Allow all/i }).last();
  const shown = await allow.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true, () => false);
  if (shown) await allow.click().catch(() => {});
  await page.waitForTimeout(2500);
}

async function runSteps(page: Page, steps: Step[], lang: Lang) {
  for (const step of steps) {
    if ('flag' in step) {
      await page.locator('[class*="green-flag"]').first().click({ timeout: 10_000 });
    } else if ('category' in step) {
      const name = t(step.category, lang);
      await page.locator('.scratchCategoryMenuItem', { hasText: name }).last().click({ timeout: 10_000 });
      await page.waitForTimeout(800);
    } else if ('click' in step) {
      await page.getByText(t(step.click, lang), { exact: step.exact ?? false }).first().click({ timeout: 10_000 });
    } else if ('clickSelector' in step) {
      await page.locator(step.clickSelector).first().click({ timeout: 10_000 });
    } else if ('press' in step) {
      await page.keyboard.press(step.press);
    } else if ('type' in step) {
      await page.keyboard.type(step.type);
    } else if ('wait' in step) {
      await page.waitForTimeout(step.wait);
    } else if ('eval' in step) {
      await page.evaluate(step.eval);
    } else if ('arrange' in step) {
      await page.evaluate((direction) => {
        // @ts-expect-error ScratchBlocks is the editor's global.
        const workspace = ScratchBlocks.getMainWorkspace();
        const blocks = workspace.getTopBlocks(true);
        if (!blocks.length) return;
        const origin = blocks[0].getRelativeToSurfaceXY();
        let offset = 0;
        for (const block of blocks) {
          const at = block.getRelativeToSurfaceXY();
          const size = block.getHeightWidth();
          if (direction === 'column') block.moveBy(origin.x - at.x, origin.y + offset - at.y);
          else block.moveBy(origin.x + offset - at.x, origin.y - at.y);
          offset += (direction === 'column' ? size.height : size.width) + 32;
        }
      }, step.arrange);
      await page.waitForTimeout(300);
    }
  }
  await page.waitForTimeout(600);
}

type Box = { x: number; y: number; width: number; height: number };

const STAGE = '[class*="stage_stage_"]';

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox({ timeout: 10_000 });
  if (!box) throw new Error('element has no box');
  return box;
}

function padded(box: Box, pad: number): Box {
  return { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad };
}

async function resolveClip(page: Page, clip: Clip, lang: Lang): Promise<Box> {
  if (clip === 'stage') return boxOf(page.locator(STAGE).first());
  if (clip === 'palette') {
    // The flyout scrolled to the selected category, trimmed to its visible blocks.
    const flyout = await boxOf(page.locator('.blocklyFlyout').first());
    const blocks = await page.evaluate(({ fx, fy, fw, fh }) => {
      const rects = Array.from(document.querySelectorAll('.blocklyFlyout .blocklyBlockCanvas > g, .blocklyFlyout .blocklyFlyoutLabel'))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.bottom > fy && r.top < fy + fh && r.left < fx + fw);
      if (!rects.length) return null;
      const bottom = Math.min(fy + fh, Math.max(...rects.map((r) => r.bottom)));
      const right = Math.min(fx + fw, Math.max(...rects.map((r) => r.right)));
      return { bottom, right };
    }, { fx: flyout.x, fy: flyout.y, fw: flyout.width, fh: flyout.height });
    if (!blocks) return flyout;
    return { x: flyout.x, y: flyout.y, width: blocks.right - flyout.x + 8, height: blocks.bottom - flyout.y + 8 };
  }
  if (clip === 'scripts') {
    const area = await boxOf(page.locator('.blocklyMainBackground').first());
    const canvas = await boxOf(page.locator('.blocklyWorkspace > .blocklyBlockCanvas').first());
    const x = Math.max(area.x, canvas.x - 12);
    const y = Math.max(area.y, canvas.y - 12);
    const right = Math.min(area.x + area.width, canvas.x + canvas.width + 12);
    const bottom = Math.min(area.y + area.height, canvas.y + canvas.height + 12);
    return { x, y, width: right - x, height: bottom - y };
  }
  if ('stage' in clip) {
    const stage = await boxOf(page.locator(STAGE).first());
    const k = stage.width / 480;
    const [x, y, w, h] = clip.stage;
    return { x: stage.x + x * k, y: stage.y + y * k, width: w * k, height: h * k };
  }
  if ('selector' in clip) {
    return padded(await boxOf(page.locator(clip.selector).nth(clip.nth ?? 0)), clip.pad ?? 0);
  }
  if ('text' in clip) {
    let locator = page.getByText(t(clip.text, lang)).first();
    for (let i = 0; i < (clip.up ?? 0); i++) locator = locator.locator('xpath=..');
    return padded(await boxOf(locator), clip.pad ?? 8);
  }
  const [x, y, width, height] = clip.rect;
  return { x, y, width, height };
}

async function captureFigure(browser: Browser, spec: Spec, lang: Lang): Promise<Buffer> {
  const page = await openForLang(browser, spec, lang);
  try {
    await runSteps(page, spec.steps ?? (spec.kind === 'demo' ? [{ flag: true }, { wait: 3000 }] : []), lang);
    const clips: Clip[] = spec.clip === undefined
      ? (spec.kind === 'demo' ? ['scripts', 'stage'] : [{ rect: [0, 0, ...(spec.viewport ?? [1440, 900])] as [number, number, number, number] }])
      : Array.isArray(spec.clip) ? spec.clip : [spec.clip];
    const arrows = spec.arrows ?? (spec.kind === 'demo' && spec.clip === undefined ? [{ en: 'run', ja: '実行' }] : undefined);
    spec = { ...spec, arrows };
    const crops: Buffer[] = [];
    for (const clip of clips) {
      const box = await resolveClip(page, clip, lang);
      crops.push(await page.screenshot({ clip: box, animations: 'disabled' }));
    }
    if (crops.length === 1 && !spec.captions) return crops[0];
    return compose(browser, crops, spec, lang);
  } finally {
    await page.context().close();
  }
}

/** Crops side by side, with labelled arrows between them. */
/** Widest figure, in CSS pixels, that still reads well at a README's width. */
const MAX_ROW_WIDTH = 1100;

/** Crops side by side (or stacked when too wide), with labelled arrows between them. */
async function compose(browser: Browser, crops: Buffer[], spec: Spec, lang: Lang): Promise<Buffer> {
  // Crops are taken at device scale 2; the PNG header holds the width at offset 16.
  const widths = crops.map((png) => png.readUInt32BE(16) / 2);
  const rowWidth = widths.reduce((sum, w) => sum + w, 0) + (crops.length - 1) * 100 + 48;
  const layout = spec.layout && spec.layout !== 'auto'
    ? spec.layout
    : rowWidth > MAX_ROW_WIDTH ? 'column' : 'row';
  const path = layout === 'row' ? 'M2 12h40M32 3l10 9-10 9' : 'M12 2v40M3 32l9 10 9-10';
  const box = layout === 'row' ? 'viewBox="0 0 48 24" width="48" height="24"' : 'viewBox="0 0 24 48" width="24" height="40"';
  const cells = crops.map((png, i) => {
    const caption = spec.captions?.[i] ? `<figcaption>${esc(t(spec.captions[i], lang))}</figcaption>` : '';
    const arrow = i < crops.length - 1
      ? `<div class="arrow"><svg ${box}><path d="${path}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(t(spec.arrows?.[i], lang))}</span></div>`
      : '';
    return `<figure><img src="data:image/png;base64,${png.toString('base64')}">${caption}</figure>${arrow}`;
  }).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:transparent;font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif}
    #f{display:inline-flex;flex-direction:${layout === 'row' ? 'row' : 'column'};align-items:center;gap:${layout === 'row' ? 20 : 10}px;padding:24px;background:#f4f6fb;border-radius:16px}
    figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:10px}
    img{display:block;border-radius:10px;box-shadow:0 1px 4px #0002;background:#fff;zoom:.5}
    figcaption{font-size:15px;color:#3b4252;font-weight:600}
    .arrow{display:flex;flex-direction:${layout === 'row' ? 'column-reverse' : 'row'};align-items:center;color:#5b6ee1;font-size:13px;font-weight:600;gap:6px;max-width:${layout === 'row' ? '120px' : 'none'};text-align:center}
  </style><div id="f">${cells}</div>`;
  return renderHtml(browser, html);
}

async function renderHtml(browser: Browser, html: string): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: 3200, height: 1000 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    return await page.locator('#f').screenshot({ omitBackground: true });
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- concept

async function iconFor(repo: string): Promise<string | null> {
  for (const file of [
    join(process.env.HOME ?? '', 'Dev', repo, 'assets', 'block-icon.svg'),
    join(ROOT, 'site', 'assets', 'extension-icons', `${repo}.svg`),
  ]) {
    if (existsSync(file)) return `data:image/svg+xml;base64,${(await readFile(file)).toString('base64')}`;
  }
  return null;
}

async function drawConcept(browser: Browser, spec: Spec, lang: Lang, info: CatalogInfo | undefined): Promise<Buffer> {
  const c = spec.concept!;
  const icon = await iconFor(spec.repo);
  const list = (items: Text[] | undefined) =>
    (items ?? []).map((item) => `<li>${esc(t(item, lang))}</li>`).join('');
  const side = (label: Text | undefined, items: Text[] | undefined, cls: string) =>
    items?.length
      ? `<section class="side ${cls}"><h3>${esc(t(label, lang))}</h3><ul>${list(items)}</ul></section>`
      : '';
  const arrow = `<svg class="arr" viewBox="0 0 56 24"><path d="M2 12h46M38 3l10 9-10 9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const title = t(spec.title, lang) || info?.label || spec.repo;
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    body{margin:0;font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif;color:#1f2533}
    #f{width:1200px;padding:36px 44px 40px;background:linear-gradient(180deg,#f6f7fc,#eef1fa);border-radius:20px}
    header{display:flex;align-items:center;gap:16px;margin-bottom:6px}
    header img{width:44px;height:44px}
    .mark{width:44px;height:44px;border-radius:12px;background:#5b6ee1;color:#fff;display:grid;place-items:center;font-weight:800;font-size:24px}
    h1{margin:0;font-size:30px;letter-spacing:-.01em}
    .chip{margin-left:auto;font-size:14px;color:#5b6ee1;background:#e3e7fb;border-radius:999px;padding:5px 12px;font-weight:600;white-space:nowrap}
    .tag{margin:4px 0 26px 60px;font-size:18px;color:#4a5263;line-height:1.5}
    .flow{display:flex;align-items:center;gap:16px}
    .side{flex:1;background:#fff;border:1.5px solid #d6dbec;border-radius:14px;padding:16px 18px;align-self:stretch}
    .core{flex:1.35;background:#fff;border:2.5px solid #5b6ee1;border-radius:16px;padding:18px 22px;box-shadow:0 6px 18px #5b6ee122;align-self:stretch}
    h3{margin:0 0 10px;font-size:14px;color:#6b7386;font-weight:700;letter-spacing:.04em}
    .core h3{color:#5b6ee1;font-size:17px}
    ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
    li{font-size:16.5px;line-height:1.45;padding:8px 12px;background:#f3f5fb;border-radius:9px}
    .core li{background:#eef0fd}
    .arr{width:56px;height:24px;flex:none;color:#5b6ee1}
    .note{margin:22px 0 0;font-size:15px;color:#5a6274;text-align:center}
  </style><div id="f">
    <header>${icon ? `<img src="${icon}" alt="">` : `<div class="mark">+</div>`}<h1>${esc(title)}</h1>
      <span class="chip">TurboWarp Plus · ${esc(info ? info.category[lang] : '')}</span></header>
    <p class="tag">${esc(t(c.tagline, lang))}</p>
    <div class="flow">
      ${side(c.leftLabel, c.left, 'in')}${c.left?.length ? arrow : ''}
      <section class="core"><h3>${esc(t(c.coreTitle, lang) || title)}</h3><ul>${list(c.core)}</ul></section>
      ${c.right?.length ? arrow : ''}${side(c.rightLabel, c.right, 'out')}
    </div>
    ${c.note ? `<p class="note">${esc(t(c.note, lang))}</p>` : ''}
  </div>`;
  return renderHtml(browser, html);
}

// ---------------------------------------------------------------- gallery

interface Result { repo: string; kind: Spec['kind']; ok: boolean; error?: string; alt: Spec['alt'] }

async function writeGallery(results: Result[]) {
  const all = new Map<string, Result>();
  try {
    for (const r of JSON.parse(await readFile(join(OUT, 'index.json'), 'utf8')) as Result[]) all.set(r.repo, r);
  } catch { /* first run */ }
  for (const r of results) all.set(r.repo, r);
  const list = [...all.values()].sort((a, b) => a.repo.localeCompare(b.repo));
  await writeFile(join(OUT, 'index.json'), `${JSON.stringify(list, null, 2)}\n`);
  const rows = list.map((r) => `<section id="${r.repo}"><h2>${r.repo} <small>${r.kind}${r.ok ? '' : ` · <b>failed: ${esc(r.error ?? '')}</b>`}</small></h2>
    <div class="pair">${LANGS.map((lang) => `<figure><img loading="lazy" src="${r.repo}/figure.${lang}.png" alt="${esc(r.alt[lang])}"><figcaption>${lang}: ${esc(r.alt[lang])}</figcaption></figure>`).join('')}</div></section>`).join('\n');
  await writeFile(join(OUT, 'index.html'), `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>README Figures</title><style>
    :root{--bg:#fff;--fg:#1f2533;--muted:#667}
    @media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#15171c;--fg:#e8eaf0;--muted:#9aa}}
    :root[data-theme="dark"]{--bg:#15171c;--fg:#e8eaf0;--muted:#9aa}
    body{margin:0 auto;max-width:1400px;padding:16px;font-family:system-ui,sans-serif;background:var(--bg);color:var(--fg)}
    h2{font-size:18px;margin:32px 0 8px} small{color:var(--muted);font-weight:400}
    .pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}
    figure{margin:0} img{max-width:100%;height:auto;border:1px solid #8883;border-radius:8px}
    figcaption{font-size:13px;color:var(--muted);margin-top:4px}
  </style><h1>README Figures</h1><p>${list.length} packages</p>${rows}</html>\n`);
}

// ---------------------------------------------------------------- main

async function main() {
  const specs = await loadSpecs(process.argv.slice(2));
  const catalog = await loadCatalog();
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chromium' }),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const results: Result[] = [];
  let next = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, specs.length) }, async () => {
      while (next < specs.length) {
        const spec = specs[next++];
        const dir = join(OUT, spec.repo);
        await mkdir(dir, { recursive: true });
        try {
          for (const lang of LANGS) {
            const png = spec.kind === 'concept'
              ? await drawConcept(browser, spec, lang, catalog.get(spec.repo))
              : await captureFigure(browser, spec, lang);
            await writeFile(join(dir, `figure.${lang}.png`), png);
          }
          results.push({ repo: spec.repo, kind: spec.kind, ok: true, alt: spec.alt });
          console.log(`ok   ${spec.repo}`);
        } catch (error) {
          const message = (error as Error).message.split('\n')[0];
          results.push({ repo: spec.repo, kind: spec.kind, ok: false, error: message, alt: spec.alt });
          console.warn(`FAIL ${spec.repo}: ${message}`);
        }
      }
    }));
  } finally {
    await browser.close();
  }
  await writeGallery(results);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} figures written to ${OUT}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
