// Run the editor's own "Clean up blocks" on every target of each pinned demo and print the positions.
// Never run as part of a release build. See demos/README.md.
// Usage: node demos/clean-up-positions.mjs <editor build folder> <folder from initial-view.py --prepare> > positions.json
// Set CHROMIUM to use an installed browser instead of the one Playwright expects.
import { chromium } from 'playwright';
import http from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const [buildDir, prepared] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const file = path.join(buildDir, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(path.resolve(buildDir)) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const editor = `http://127.0.0.1:${server.address().port}/editor.html`;

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const results = {};
try {
  for (const name of readdirSync(prepared).filter(file => file.endsWith('.sb3')).sort()) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    // Some extensions register their blocks only behind these startup flags.
    await page.addInitScript(() => {
      for (const flag of ['BINARY_DATA_MVP', 'DOCUMENT_DATA_MVP', 'NAMED_DATA_REGISTRY_MVP', 'STRUCTURED_DATA_MVP']) {
        globalThis[flag] = true;
      }
      globalThis.__TW_NAMED_DATA_FEATURE_FLAGS__ = { NAMED_DATA_REGISTRY_MVP: true, NAMED_DATA_SCHEMA_REF: true };
      globalThis.__TWMP_FEATURE_FLAGS__ = { protocolV1Codec: true };
      globalThis.__TWQP_FEATURE_FLAGS__ = { qrCodePairing: true };
      globalThis.__TWTSS_FEATURE_FLAGS__ = { opticalTimeSyncV1: true, placementSolveV1: true };
    });
    await page.goto(editor);
    // The editor first loads its own empty project. Loading another one before that ends fails.
    await page.waitForFunction(() => window.vm && document.querySelector('.blocklyWorkspace') &&
      window.ReduxStore?.getState().scratchGui.projectState.loadingState.startsWith('SHOWING'), null, { timeout: 60000 });
    await page.evaluate(base64 => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer;
      window.loadState = 'pending';
      window.vm.loadProject(bytes).then(() => { window.loadState = 'ok'; }, e => { window.loadState = String(e); });
    }, readFileSync(path.join(prepared, name)).toString('base64'));
    // Only the block definitions are needed. Prefer the sandbox; some extensions require running without it.
    for (let i = 0; ; i++) {
      const state = await page.evaluate(() => window.loadState);
      if (state === 'ok') break;
      if (state !== 'pending' || i > 120) throw new Error(`${name}: ${state}`);
      const sandbox = page.getByRole('button', { name: 'With sandbox' });
      if (await sandbox.count()) {
        const ok = page.getByRole('button', { name: 'OK', exact: true });
        await sandbox.first().click();
        if (!await ok.isEnabled()) await page.getByRole('button', { name: 'Without sandbox' }).first().click();
        await ok.click();
      }
      await page.waitForTimeout(500);
    }
    results[name.replace(/__/g, '/')] = await page.evaluate(async () => {
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
      await sleep(1500);
      const host = document.querySelector('.injectionDiv').parentElement;
      let fiber = host[Object.keys(host).find(key => key.startsWith('__reactInternalInstance') || key.startsWith('__reactFiber'))];
      while (fiber && !(fiber.stateNode && fiber.stateNode.ScratchBlocks && fiber.stateNode.workspace)) fiber = fiber.return;
      if (!fiber) throw new Error('The block workspace was not found');
      const { workspace, ScratchBlocks } = fiber.stateNode;
      const found = {};
      for (const target of window.vm.runtime.targets.filter(item => item.isOriginal)) {
        window.vm.setEditingTarget(target.id);
        await sleep(800);
        const unknown = workspace.getAllBlocks().filter(block => !ScratchBlocks.Blocks[block.type]);
        if (unknown.length) throw new Error(`Unknown blocks in ${target.getName()}: ${[...new Set(unknown.map(block => block.type))]}`);
        workspace.cleanUp();
        await sleep(500);
        const moved = {};
        for (const block of workspace.getTopBlocks(false)) {
          const { x, y } = block.getRelativeToSurfaceXY();
          const saved = target.blocks.getBlock(block.id);
          if (!saved || saved.x !== x || saved.y !== y) throw new Error(`The project did not record ${block.id}`);
          moved[block.id] = [x, y];
        }
        found[target.isStage ? 'Stage' : target.getName()] = moved;
      }
      return found;
    });
    console.error(name, 'ok');
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(results, null, 1));
