"""Prepare one reviewed Plus Editor demo. Never run as part of a release build."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCK = ROOT / 'demos/lock.json'
SOURCE = re.compile(r'turbowarp-[a-z0-9-]+/samples/[a-z0-9-]+\.sb3')
PACKAGE = re.compile(r'@kubohiroya/turbowarp-[a-z0-9-]+')
VERSION = re.compile(r'\d+\.\d+\.\d+')
GALLERY = 'https://extensions.turbowarp.org/Lily/TempVariables2.js'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def convert(data, catalog, ids):
    entries = {e['id']: e for e in catalog['extensions']}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if len(set(archive.namelist())) != len(archive.namelist()):
            raise ValueError('Duplicate ZIP member')
        files = {name: archive.read(name) for name in archive.namelist()}
    project = json.loads(files.pop('project.json'))
    if 'turboWarpPlus' in project or not ids:
        raise ValueError('Expected a legacy demo with explicit extension pins')
    urls = project['extensionURLs']
    if urls.get('lmsTempVars2') == GALLERY:
        ids_in_project = set(urls) - {'lmsTempVars2'}
    else:
        ids_in_project = set(urls)
    if ids_in_project != set(ids) or set(urls) != set(project['extensions']):
        raise ValueError('Review all extension IDs before pinning')
    specs = []
    for key in project['extensions']:
        if key not in ids:
            continue
        row = entries[key]
        package, version, url, digest = (row[k] for k in ('package', 'version', 'url', 'sha256'))
        prefix = f'https://cdn.jsdelivr.net/npm/{package}@{version}/'
        if (not PACKAGE.fullmatch(package) or not VERSION.fullmatch(version)
                or version != ids[key] or not url.startswith(prefix)
                or not re.fullmatch(r'(?:[\w.-]+/)*[\w.-]+\.js', url[len(prefix):])
                or '..' in url or not re.fullmatch('[0-9a-f]{64}', digest)
                or digest in catalog['revoked']):
            raise ValueError(f'Invalid or withdrawn release for {key}')
        # Match the execution mode of official catalog installs in Plus Editor.
        spec = {'id': key, 'execution': 'unsandboxed', 'sha256': digest,
                'source': {'type': 'remote-cacheable', 'url': url}}
        dependencies = [dep for dep in row['dependencies'] if dep in ids]
        if dependencies:
            spec['dependencies'] = dependencies
        specs.append(spec)
        del urls[key]
    project['turboWarpPlus'] = {'schemaVersion': 1, 'extensions': specs}
    files['project.json'] = json.dumps(project, ensure_ascii=False, separators=(',', ':')).encode()
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w') as archive:
        for name, content in sorted(files.items()):
            if name != 'project.json' and not re.fullmatch(r'[\w.-]+\.(svg|png|wav|mp3)', name):
                raise ValueError(f'Unexpected asset: {name}')
            archive.writestr(zipfile.ZipInfo(name), content, compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()


def pin(source, data, catalog, ids):
    if not SOURCE.fullmatch(source):
        raise ValueError('Expected repository/samples/name.sb3')
    output = convert(data, catalog, ids)
    lock = json.loads(LOCK.read_text()) if LOCK.exists() else {}
    lock[source] = {'sourceSHA256': sha(data), 'sha256': sha(output), 'extensions': ids}
    target = ROOT / 'site/demos' / source
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(output)
    LOCK.write_text(json.dumps(lock, indent=2, sort_keys=True) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', help='repository/samples/name.sb3')
    parser.add_argument('sb3', type=Path)
    parser.add_argument('catalog', type=Path)
    parser.add_argument('pins', nargs='+', help='extensionID=version')
    args = parser.parse_args()
    pin(args.source, args.sb3.read_bytes(), json.loads(args.catalog.read_text()),
        dict(pair.split('=', 1) for pair in args.pins))
