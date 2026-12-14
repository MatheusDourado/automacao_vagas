"""Local, allowlisted knowledge synchronization; never captures conversations."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.DEVNULL).decode('utf-8').strip()


def project_id(root):
    config = root / 'docs/knowledge/project.json'
    if config.exists():
        return json.loads(config.read_text(encoding='utf-8'))['project_id']
    return 'local:' + hashlib.sha256(str(root.resolve()).encode()).hexdigest()[:24]


def scope(root):
    return project_id(root), git(root, 'branch', '--show-current') or git(root, 'rev-parse', 'HEAD')


def permitted(name):
    p = Path(name)
    if any(part.startswith('.') for part in p.parts) and name != '.gitignore':
        return False
    if name in ('.gitignore', 'AGENTS.md', 'CLAUDE.md', 'README.md'):
        return True
    if name in ('docs/knowledge/source-manifest.json', 'docs/knowledge/sync-log.md'):
        return False
    return ((p.parts[0] == 'docs' and p.suffix == '.md') or
            (p.parts[0] in ('scripts', 'tests') and p.suffix == '.py') or
            (p.parts[0] in ('packages', 'apps', 'scripts') and p.suffix == '.ts') or
            name in ('docs/knowledge/memory.json', 'docs/knowledge/project.json'))


def sources(root):
    raw = subprocess.check_output(['git', '-C', str(root), 'ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    result = []
    for name in sorted(set(raw.decode('utf-8').strip('\0').split('\0'))):
        if not name or not permitted(name):
            continue
        p = root / name
        # Reject links/junctions escaping the checkout and dangling/deleted files.
        if not safe_source(root, name):
            continue
        result.append({'path': name, 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()})
    return result


def safe_source(root, name):
    p = root / name
    if not permitted(name) or not p.is_file() or not p.resolve().is_relative_to(root.resolve()):
        return False
    if not permitted(p.resolve().relative_to(root.resolve()).as_posix()):
        return False
    return not any(part.is_symlink() or part.is_junction()
                   for part in [p, *p.parents] if part != root and part.is_relative_to(root))


def sync(root, graph=True):
    root = root.resolve()
    project, branch = scope(root)
    namespace = hashlib.sha256(f'{project}:{branch}'.encode()).hexdigest()[:24]
    work = root / '.local/knowledge' / namespace
    staging = work / 'input'
    graph_dir = work / 'graph'
    staging.mkdir(parents=True, exist_ok=True)
    entries = sources(root)
    wanted = {entry['path'] for entry in entries}
    for p in staging.rglob('*'):
        if p.is_file() and p.relative_to(staging).as_posix() not in wanted:
            p.unlink()  # Only our generated, namespaced staging files.
    for entry in entries:
        source = root / entry['path']
        dest = staging / entry['path']
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists() or dest.read_bytes() != source.read_bytes():
            shutil.copyfile(source, dest)
    try:
        base = git(root, 'rev-parse', '--verify', 'HEAD')
    except subprocess.CalledProcessError:
        base = 'unborn'
    manifest = {'project_id': project, 'branch': branch, 'target_ref': 'working-tree',
                'base_ref': base, 'confidence': 'verified', 'sources': entries}
    manifest_path = root / 'docs/knowledge/source-manifest.json'
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    if graph:
        env = os.environ.copy()
        env.update(GRAPHIFY_OUT=str(graph_dir), GRAPHIFY_NO_TIPS='1', GRAPHIFY_NO_CTA='1')
        # AST/Markdown structure only; no semantic extractor or external model.
        with (work / 'graphify.log').open('wb') as log:
            p = subprocess.run(['graphify', 'update', str(staging), '--no-cluster'],
                               cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=120)
        if p.returncode:
            raise RuntimeError(f'Graphify exit {p.returncode}; inspect {work / "graphify.log"}')
        if not (graph_dir / 'graph.json').exists():
            raise RuntimeError('Graphify did not produce graph.json')
    result = {**manifest, 'input_dir': str(staging), 'graph': str(graph_dir / 'graph.json')}
    (root / '.local/knowledge/current.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    return result


def recall(root, term):
    project = project_id(root)
    p = root / 'docs/knowledge/memory.json'
    memory = json.loads(p.read_text(encoding='utf-8'))
    # Shared across branches: only the project is scoped; per-fact hashes guard freshness.
    if memory['project_id'] != project:
        raise ValueError('memory belongs to a different project')
    matches = []
    for fact in memory['facts']:
        if term.casefold() not in json.dumps(fact, ensure_ascii=False).casefold():
            continue
        source = root / fact['source']
        if not safe_source(root, fact['source']):
            raise ValueError('memory source outside allowlist')
        actual_hash = hashlib.sha256(source.read_bytes()).hexdigest()
        if actual_hash != fact['source_sha256']:
            raise ValueError(f'stale fact: {fact["id"]}; verify source before updating memory')
        matches.append(fact)
    return {'project_id': project, 'facts': matches}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('action', choices=('sync', 'recall'))
    parser.add_argument('term', nargs='?', default='contract')
    args = parser.parse_args()
    result = sync(args.root) if args.action == 'sync' else recall(args.root, args.term)
    if args.action == 'sync':
        result = {'project_id': result['project_id'], 'branch': result['branch'],
                  'source_count': len(result['sources']), 'graph': result['graph']}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
