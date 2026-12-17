import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const cwd = process.cwd();
const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
const run = (command, directory = cwd) => execFileSync(command[0], command.slice(1), {cwd: directory, stdio: 'inherit'});
const read = async file => {
  try { return await readFile(join(cwd, file), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};

// These hooks only operate inside an executor-owned checkout.
const marker = JSON.parse(await readFile(join(cwd, '.git/family-execution.json'), 'utf8'));
assert(marker.digest === process.env.RELEASE_PLAN_SHA && marker.repository, 'Executor ownership does not match.');
const manifest = JSON.parse(await read('package.json'));
assert.equal(manifest.version, process.env.RELEASE_VERSION);
const [mode, argument] = process.argv.slice(2);

if (mode === 'guard') {
  assert(manifest.private || manifest.name.startsWith('@kubohiroya/'), 'Unscoped third-party package publication requires a separate policy.');
  assert(marker.repository !== 'kubohiroya/turbowarp-3d-scene-dsl', 'Retired package: use turbowarp-scene-graph.');
} else if (mode === 'metadata') {
  const previous = JSON.parse(git('show', 'HEAD:package.json'));
  const replacements = [[previous.name, previous.version, manifest.version]];
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const [name, value] of Object.entries(manifest[field] ?? {})) {
      const old = previous[field]?.[name];
      if (old && old !== value) replacements.push([name, old.replace(/^[~^]/u, ''), value.replace(/^[~^]/u, '')]);
    }
  }
  for (const file of ['README.md', 'README.ja.md', 'docs/index.html', 'docs/ja/index.html']) {
    const before = await read(file);
    if (before === null) continue;
    let after = before;
    for (const [name, old, next] of replacements) {
      if (/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(old)) after = after.replaceAll(`${name}@${old}`, `${name}@${next}`);
    }
    if (after !== before) await writeFile(join(cwd, file), after);
  }
  // Only update known version declarations; do not rewrite arbitrary tests or historical releases.
  const repo = marker.repository.split('/')[1];
  if (['sb3-toolchain', 'turbowarp-camera-source', 'turbowarp-zxing', 'turbowarp-qr-display'].includes(repo)) {
    const file = 'scripts/check-repo.ts';
    const before = await read(file);
    assert(before, `Missing ${file}`);
    let after = before.replaceAll(`'${previous.version}'`, `'${manifest.version}'`)
      .replaceAll(`"${previous.version}"`, `"${manifest.version}"`)
      .replaceAll(`version must be ${previous.version}`, `version must be ${manifest.version}`);
    if (repo === 'sb3-toolchain') {
      const date = new Date().toISOString().slice(0, 10);
      after = after.replace(/## \$\{version\} - \d{4}-\d{2}-\d{2}/gu, `## ${'${version}'} - ${date}`);
      const changelog = await read('CHANGELOG.md');
      if (changelog && !changelog.includes(`## ${manifest.version} - `)) {
        const entry = `## ${manifest.version} - ${date}\n\n- Refresh family dependencies and release registration.\n\n`;
        await writeFile(join(cwd, 'CHANGELOG.md'), changelog.replace(/^## /mu, `${entry}## `));
      }
    }
    if (after !== before) await writeFile(join(cwd, file), after);
  }
} else if (mode === 'kamishibai') {
  await prepareKamishibai();
} else if (mode === 'verify') {
  const {install, commands, files = [], npm = ['npm']} = JSON.parse(argument);
  assert(Array.isArray(install) && Array.isArray(commands) && commands.length);
  const temporary = await mkdtemp(join(tmpdir(), 'family-release-verify-'));
  const checkout = join(temporary, 'checkout');
  try {
    // The original HEAD/index remain untouched, including when verification fails.
    execFileSync('git', ['clone', '--shared', '--quiet', '--no-hardlinks', cwd, checkout], {stdio: 'inherit'});
    const patch = execFileSync('git', ['diff', '--binary', 'HEAD'], {cwd, maxBuffer: 128 * 1024 * 1024});
    if (patch.length) execFileSync('git', ['apply', '--binary', '-'], {cwd: checkout, input: patch});
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {cwd, encoding: 'utf8'});
    for (const file of untracked.split('\0').filter(Boolean)) {
      const destination = resolve(checkout, file);
      assert(destination.startsWith(checkout + '/'));
      await mkdir(dirname(destination), {recursive: true});
      await copyFile(join(cwd, file), destination);
    }
    // Frozen SB3 candidates are ignored by Git but required by release checks.
    for (const template of files) {
      const file = template.replaceAll('{version}', manifest.version);
      const destination = resolve(checkout, file);
      assert(destination.startsWith(checkout + '/'));
      await mkdir(dirname(destination), {recursive: true});
      await copyFile(join(cwd, file), destination);
    }
    execFileSync('git', ['add', '--all'], {cwd: checkout});
    execFileSync('git', ['-c', 'user.name=Release verification', '-c', 'user.email=release-verification@localhost', 'commit', '--quiet', '--allow-empty', '-m', 'Local release verification snapshot'], {cwd: checkout});
    for (const command of [...install, ...commands]) run(command, checkout);
    const changes = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {cwd: checkout, encoding: 'utf8'});
    assert.equal(changes, '', 'Verification changed candidate sources or tracked generated files.');
    if (!manifest.private) {
      const packs = [];
      for (const directory of [cwd, checkout]) {
        const destination = await mkdtemp(join(temporary, 'pack-'));
        const result = JSON.parse(execFileSync(npm[0], [...npm.slice(1), 'pack', '--ignore-scripts', '--json', '--pack-destination', destination], {cwd: directory, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024}));
        packs.push(Array.isArray(result) ? result[0] : Object.values(result)[0]);
      }
      assert(packs.every(pack => pack.name === manifest.name && pack.version === manifest.version));
      assert.equal(packs[0].shasum, packs[1].shasum, 'Verified and prepared npm tarballs differ.');
    }
  } finally {
    await rm(temporary, {recursive: true, force: true});
  }
} else {
  throw new Error(`Unknown release config hook: ${mode}`);
}

async function prepareKamishibai() {
  const {name, version} = manifest;
  assert.equal(marker.repository, 'kubohiroya/turbowarp-kamishibai-app');
  assert.equal(name, '@kubohiroya/turbowarp-kamishibai-app');
  assert.equal(manifest.publishConfig?.tag, 'latest');
  assert.match(version, /^4\.0\.(0|[1-9]\d*)$/u);
  const pnpm = script => run(['corepack', 'pnpm', 'run', script]);
  const json = async file => JSON.parse(await readFile(join(cwd, file), 'utf8'));
  const save = (file, value) => writeFile(join(cwd, file), JSON.stringify(value, null, 2) + '\n');
  const pinsPath = 'test/fixtures/dsl4/release-pins.json';
  const pins = await json(pinsPath);
  assert.equal(pins.release.package, name);
  assert.equal(pins.release.series, '4.0');
  assert.equal(pins.release.channel, 'latest');
  const notes = `docs/releases/v${version}.md`;
  const snapshot = await read(`release-metadata/${version}.json`);
  if (snapshot !== null) {
    const frozen = JSON.parse(snapshot);
    assert.equal(frozen.version, version);
    assert.equal(frozen.state, 'frozen');
    assert.equal(pins.release.version, version);
    assert(await read(notes), 'Missing frozen release notes.');
    pnpm('release:dsl4:check');
    return;
  }

  const previous = JSON.parse(git('show', 'HEAD:package.json'));
  assert.equal(previous.name, name);
  const base = JSON.parse(git('show', `HEAD:${pinsPath}`)).release.version;
  assert.match(base, /^4\.0\.\d+$/u);
  assert(Number(version.split('.')[2]) > Number(base.split('.')[2]), 'Expected a newer patch.');
  assert([base, version].includes(previous.version));
  assert([base, version].includes(pins.release.version));
  const installed = new Map([['turbowarp-kamishibai-app', version]]);
  const changes = [];
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [pkg, range] of Object.entries(manifest[field])) {
      if (previous[field][pkg] !== range) changes.push(`- ${pkg}　${previous[field][pkg]} → ${range}`);
      if (pkg.startsWith('@kubohiroya/') || Object.hasOwn(pins.supportDependencies, pkg)) {
        const dependency = await json(`node_modules/${pkg}/package.json`);
        assert.equal(dependency.name, pkg);
        installed.set(pkg, dependency.version);
      }
    }
  }
  for (const field of ['extensions', 'devDependencies', 'supportDependencies']) {
    for (const pkg of Object.keys(pins[field])) {
      assert(installed.has(pkg), `Missing dependency ${pkg}`);
      pins[field][pkg] = installed.get(pkg);
      if (field !== 'supportDependencies') {
        const range = manifest[field === 'extensions' ? 'dependencies' : field][pkg];
        assert.equal(range, `^${installed.get(pkg)}`, `Lockfile differs from release pin for ${pkg}`);
      }
    }
  }
  pins.release.version = version;
  await save(pinsPath, pins);
  const contractPath = 'test/fixtures/dsl4/capability-bundle-release-contract.json';
  const contract = await json(contractPath);
  contract.standardArtifact.version = contract.releaseLifecycle.recommendedStableVersion = version;
  for (const item of contract.supportPackages) {
    assert(installed.has(item.package));
    item.version = installed.get(item.package);
  }
  await save(contractPath, contract);
  run(['corepack', 'pnpm', 'exec', 'prettier', '--write', contractPath]);
  const matrixPath = 'test/fixtures/dsl4/artifact-fingerprint-matrix.json';
  const matrix = await json(matrixPath);
  matrix.input.builder.version = matrix.input.appShell.templateVersion = version;
  await save(matrixPath, matrix);

  const edit = async (file, transform) => {
    const before = await readFile(join(cwd, file), 'utf8');
    const after = transform(before);
    if (before !== after) await writeFile(join(cwd, file), after);
  };
  await edit('scripts/sb3/dsl4-release-policy.ts', source => source
    .replace(/dsl4NextReleaseVersion = '[^']+'/u, `dsl4NextReleaseVersion = '4.0.${Number(version.split('.')[2]) + 1}'`)
    .replace(/dsl4ReleaseBuildDate = '[^']+'/u, `dsl4ReleaseBuildDate = '${new Date().toISOString().slice(0, 10)}'`));
  await edit('src/builder/constants.ts', source => source.replace(/packageVersion = '[^']+'/u, `packageVersion = '${version}'`));
  for (const file of ['src/dsl4/runtime-provenance.ts', 'scripts/sb3/dsl4-downloadable-release.ts']) {
    await edit(file, source => source.replace(/((?:source|package): '([^']+)',\s+version: ')([^']+)'/gu,
      (line, prefix, pkg) => installed.has(pkg) ? `${prefix}${installed.get(pkg)}'` : line));
  }
  await edit('LICENSES.md', source => source.replace(/^(\| (\S+) +\| )(\d+\.\d+\.\d+ +)\|/gmu,
    (line, prefix, pkg, cell) => installed.has(pkg) ? `${prefix}${installed.get(pkg).padEnd(cell.length)}|` : line));
  for (const file of ['README.md', 'README.ja.md']) {
    // Keep the introduction version of each feature in the historical summary.
    const pattern = new RegExp('(?<![0-9.])' + base.replaceAll('.', '\\.') + '(?![0-9+-]|\\.\\d)', 'gu');
    await edit(file, source => source.split('\n').map(line =>
      line.includes('][stable4]') ? line.replace(`[${base}`, `[${version}`) : line.replace(pattern, version)
    ).join('\n'));
  }
  if (await read(notes) === null) {
    await writeFile(join(cwd, notes), `# ${version} 紙芝居 App\n\nDSL 4.0 系のパッチです。3.2 系の作品は従来の版を維持します。\n\n` +
      (changes.length ? `## 依存の更新\n\n${changes.join('\n')}\n\n` : '') +
      `切り戻す場合は、利用側の固定版を ${base} に戻してください。\n`, {flag: 'wx'});
  }

  pnpm('dsl4:playback-runtime:generate');
  pnpm('build:lib');
  const {createDsl4ArtifactFingerprint} = await import(pathToFileURL(join(cwd, 'dist/builder/index.js')).href);
  pins.artifactFingerprint.expected = (await createDsl4ArtifactFingerprint(matrix.input)).integrity;
  await save(pinsPath, pins);
  pnpm('release:dsl4:cut');
}
