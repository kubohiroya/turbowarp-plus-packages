"""Apply "Clean up blocks" positions and the opening screen to pinned demos. Never run as part of a release build.

The positions come from demos/clean-up-positions.mjs, which runs the editor's own clean up on every target.
Each demo opens with the Stage's code tab selected, showing the free layout (自由配置).
"""
import argparse
import hashlib
import io
import json
import sys
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / 'demos/lock.json'
SCREEN = 'tw-plus/workspace.json'
# Fixed so that regenerating a demo gives the same bytes. A layout this browser saved later still wins.
SAVED_AT = 1797811200000  # 2026-12-21T00:00:00Z
STAGE_VIEW = 'stage-code'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def signature(targets):
    # Same as projectSignature() in Plus Editor Workbench; only checked against layouts kept in the browser.
    def entry(t):
        costumes = t.get('costumes') or [{}]
        return json.dumps([t['isStage'], 'Stage' if t['isStage'] else t['name'], costumes[0].get('assetId', '')],
                          ensure_ascii=False, separators=(',', ':'))
    return json.dumps(sorted(entry(t) for t in targets), ensure_ascii=False, separators=(',', ':'))


def screen_state(targets):
    """One tab group: the Stage's code tab first and active, then every sprite in project order."""
    panels = {STAGE_VIEW: {'kind': 'sprite', 'name': 'Stage', 'stage': True, 'section': 0,
                           'pane': {'code': {'scale': 0.675, 'x': 0, 'y': 0, 'scriptView': 'free'}}}}
    for number, target in enumerate((t for t in targets if not t['isStage']), 1):
        panels[f'sprite-{number}'] = {'kind': 'sprite', 'name': target['name'], 'stage': False, 'section': 0}
    workspace = {
        'version': 1, 'project': signature(targets),
        'grid': {'root': {'type': 'branch', 'size': 700, 'data': [
            {'type': 'leaf', 'size': 1000, 'data': {'id': 'code', 'views': list(panels), 'activeView': STAGE_VIEW}}]},
            'width': 1000, 'height': 700, 'orientation': 'HORIZONTAL'},
        'activeGroup': 'code', 'editingView': STAGE_VIEW, 'panels': panels,
    }
    return {'version': 1, 'savedAt': SAVED_AT, 'slices': {'workspace': workspace}}


def apply(data, positions):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    project = json.loads(files['project.json'])
    targets = project['targets']
    if not targets or not targets[0]['isStage'] or len({t['name'] for t in targets}) != len(targets):
        raise ValueError('Expected the Stage first and unique target names')
    if set(positions) != {t['name'] for t in targets}:
        raise ValueError('Positions must cover every target')
    for target in targets:
        top = {key for key, block in target['blocks'].items() if isinstance(block, dict) and block.get('topLevel')}
        loose = {key for key, block in target['blocks'].items() if isinstance(block, list)}
        moved = positions[target['name']]
        if not top | loose <= set(moved) or target.get('comments'):
            raise ValueError(f'Positions do not match the scripts of {target["name"]}')
        # The editor reports a block the project keeps inside a script when it cannot connect it on load.
        # The demo keeps the scripts of its source, so only the stored top-level positions change.
        for key in sorted(set(moved) - top - loose):
            print(f'warning: {target["name"]}: {key} ({target["blocks"][key]["opcode"]}) is split off in the editor',
                  file=sys.stderr)
        for key in top | loose:
            x, y = moved[key]
            block = target['blocks'][key]
            if isinstance(block, list):
                block[3], block[4] = x, y
            else:
                block['x'], block['y'] = x, y
    files['project.json'] = json.dumps(project, ensure_ascii=False, separators=(',', ':')).encode()
    files[SCREEN] = json.dumps(screen_state(targets), ensure_ascii=False, separators=(',', ':')).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as archive:
        for name, content in sorted(files.items()):
            archive.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()


def loadable(data):
    """A copy a plain TurboWarp build can open: the pinned extensions are listed as ordinary extension URLs."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = {name: archive.read(name) for name in archive.namelist()}
    project = json.loads(files['project.json'])
    for spec in project.pop('turboWarpPlus', {}).get('extensions', []):
        project['extensionURLs'][spec['id']] = spec['source']['url']
    files['project.json'] = json.dumps(project, ensure_ascii=False).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return output.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('positions', type=Path, nargs='?', help='JSON from clean-up-positions.mjs')
    parser.add_argument('--prepare', type=Path, help='write loadable copies of every pinned demo to this folder')
    args = parser.parse_args()
    if args.prepare:
        args.prepare.mkdir(parents=True, exist_ok=True)
        for source in json.loads(LOCK.read_text()):
            (args.prepare / source.replace('/', '__')).write_bytes(loadable((ROOT / 'site/demos' / source).read_bytes()))
        raise SystemExit
    found = json.loads(args.positions.read_text())
    lock = json.loads(LOCK.read_text())
    outputs = {}
    for source, positions in sorted(found.items()):
        if source not in lock:
            raise ValueError(f'Not a pinned demo: {source}')
        outputs[source] = apply((ROOT / 'site/demos' / source).read_bytes(), positions)
    # Write nothing until every demo was converted.
    for source, output in outputs.items():
        (ROOT / 'site/demos' / source).write_bytes(output)
        lock[source]['sha256'] = sha(output)
    LOCK.write_text(json.dumps(lock, indent=2, sort_keys=True) + '\n')
