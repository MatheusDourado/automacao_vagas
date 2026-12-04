"""Knowledge must stay scoped and remove stale sources."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import hashlib

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/knowledge.py'


class KnowledgeTests(unittest.TestCase):
    def load(self):
        spec = importlib.util.spec_from_file_location('knowledge', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_exclusions_idempotence_and_deletion(self):
        k = self.load()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            (root / 'AGENTS.md').write_text('allowed')
            (root / '.env').write_text('PRIVATE_SENTINEL')
            (root / '.local').mkdir()
            (root / '.local/private.md').write_text('PRIVATE_SENTINEL')
            first = k.sync(root, graph=False)
            second = k.sync(root, graph=False)
            self.assertEqual(first['sources'], second['sources'])
            self.assertEqual([s['path'] for s in first['sources']], ['AGENTS.md'])
            (root / 'AGENTS.md').rename(root / 'README.md')
            updated = k.sync(root, graph=False)
            self.assertEqual([s['path'] for s in updated['sources']], ['README.md'])
            self.assertFalse((Path(updated['input_dir']) / 'AGENTS.md').exists())
            self.assertNotIn('PRIVATE_SENTINEL', json.dumps(updated))

    def test_project_and_branch_isolation(self):
        k = self.load()
        with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
            for folder, marker in [(a, 'PROJECT_A'), (b, 'PROJECT_B')]:
                root = Path(folder)
                subprocess.run(['git', 'init', '-q', str(root)], check=True)
                (root / 'AGENTS.md').write_text(marker)
                result = k.sync(root, graph=False)
            self.assertNotIn('PROJECT_A', (Path(result['input_dir']) / 'AGENTS.md').read_text())
            self.assertNotEqual(k.project_id(Path(a)), k.project_id(Path(b)))

    def test_memory_shared_across_branches_and_freshness(self):
        k = self.load()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            source = root / 'AGENTS.md'
            source.write_text('contract')
            project = k.project_id(root)
            memory = root / 'docs/knowledge/memory.json'
            memory.parent.mkdir(parents=True)
            memory.write_text(json.dumps({'project_id': project, 'facts': [
                {'id': 'contract', 'source': 'AGENTS.md',
                 'source_sha256': hashlib.sha256(source.read_bytes()).hexdigest()}]}))
            self.assertEqual(len(k.recall(root, 'contract')['facts']), 1)
            subprocess.run(['git', '-C', str(root), 'symbolic-ref', 'HEAD', 'refs/heads/another'], check=True)
            self.assertEqual(len(k.recall(root, 'contract')['facts']), 1)
            memory.write_text(memory.read_text().replace(project, 'other:project'))
            with self.assertRaisesRegex(ValueError, 'different project'):
                k.recall(root, 'contract')
            memory.write_text(memory.read_text().replace('other:project', project))
            source.write_text('changed')
            with self.assertRaisesRegex(ValueError, 'stale fact'):
                k.recall(root, 'contract')

    def test_directory_junction_cannot_index_private_content(self):
        k = self.load()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            (root / '.local').mkdir()
            private = root / '.local/private.md'
            private.write_text('EXCLUDED_SENTINEL')
            (root / 'docs').mkdir()
            alias = root / 'docs/alias'
            if os.name == 'nt':
                subprocess.run(['cmd', '/c', 'mklink', '/J', str(alias), str(root / '.local')],
                               capture_output=True, check=True)
            else:
                os.symlink(root / '.local', alias, target_is_directory=True)
            try:
                self.assertFalse(k.safe_source(root, 'docs/alias/private.md'))
                self.assertEqual(k.sources(root), [])
            finally:
                alias.rmdir() if os.name == 'nt' else alias.unlink()

    def test_graph_updates_removed_symbols_and_renamed_files(self):
        k = self.load()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            scripts = root / 'scripts'
            scripts.mkdir()
            original = scripts / 'old.py'
            original.write_text('def removed_symbol():\n    pass\n\ndef kept_symbol():\n    pass\n')
            result = k.sync(root)
            self.assertIn('removed_symbol', Path(result['graph']).read_text(encoding='utf-8'))
            original.unlink()
            (scripts / 'renamed.py').write_text('def kept_symbol():\n    pass\n')
            result = k.sync(root)
            graph = Path(result['graph']).read_text(encoding='utf-8')
            self.assertNotIn('removed_symbol', graph)
            self.assertNotIn('scripts/old.py', graph)
            self.assertIn('kept_symbol', graph)


if __name__ == '__main__':
    unittest.main()
