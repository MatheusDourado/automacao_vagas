"""Behavior checks for the local command supervisor (BOOT-11)."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
RUNNER = ROOT / 'scripts' / 'task_runner.py'


class TaskRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='av-task-test-')
        self.addCleanup(self.temp.cleanup)
        self.store = Path(self.temp.name)

    def call(self, *args):
        p = subprocess.run([sys.executable, str(RUNNER), '--store', str(self.store), *args],
                           capture_output=True, text=True, timeout=15)
        self.assertEqual(p.returncode, 0, p.stderr)
        return json.loads(p.stdout)

    def launch(self, source, timeout=5):
        return self.call('start', '--timeout', str(timeout), '--', sys.executable, '-u', '-c', source)

    def finish(self, task):
        for _ in range(120):
            result = self.call('status', task['id'])
            if result['state'] not in ('STARTING', 'RUNNING'):
                result['diagnostics'] = (self.store / task['id'] / 'supervisor.log').read_text(encoding='utf-8')
                return result
            time.sleep(.1)
        self.fail('supervisor did not finish')

    def test_success_failure_progress_and_silence(self):
        cases = [("print('short')", 'SUCCEEDED', 0),
                 ("raise SystemExit(7)", 'FAILED', 7),
                 ("import time; print('tick',flush=True); time.sleep(.4); print('done')", 'SUCCEEDED', 0),
                 ("import time; time.sleep(.4)", 'SUCCEEDED', 0)]
        for source, state, code in cases:
            with self.subTest(source=source):
                task = self.launch(source)
                result = self.finish(task)
                self.assertEqual((result['state'], result['exit_code']), (state, code), result)
                self.assertTrue(Path(result['log']).exists())
                self.assertIn('last_progress_at', result)
                self.assertEqual(result['log_bytes'], Path(result['log']).stat().st_size)
                if source == "print('short')":
                    self.assertEqual(Path(result['log']).read_text().strip(), 'short')

    def test_timeout_kills_child_and_allows_next_task(self):
        source = "import subprocess,sys,time; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(60)']); print(p.pid,flush=True); time.sleep(60)"
        result = self.finish(self.launch(source, timeout=2))
        self.assertEqual(result['state'], 'TIMED_OUT', result)
        child = int(Path(result['log']).read_text().strip())
        if os.name != 'nt':
            time.sleep(.2)
            with self.assertRaises(ProcessLookupError, msg='grandchild survived timeout'):
                os.kill(child, 0)
            handle = None
        else:
            import ctypes
            kernel = ctypes.WinDLL('kernel32', use_last_error=True)
            kernel.OpenProcess.restype = ctypes.c_void_p
            handle = kernel.OpenProcess(0x1000, False, child)
        if handle:
            code = ctypes.c_ulong()
            kernel.GetExitCodeProcess(ctypes.c_void_p(handle), ctypes.byref(code))
            kernel.CloseHandle(ctypes.c_void_p(handle))
            self.assertNotEqual(code.value, 259, 'child survived timeout')
        resumed = self.finish(self.launch("print('resumed')"))
        self.assertEqual(resumed['state'], 'SUCCEEDED', resumed)

    def test_explicit_cancel(self):
        task = self.launch('import time; time.sleep(60)', timeout=30)
        self.call('cancel', task['id'])
        self.assertEqual(self.finish(task)['state'], 'CANCELLED')

    def test_invalid_id_cannot_escape_store(self):
        p = subprocess.run([sys.executable, str(RUNNER), '--store', str(self.store),
                            'status', '../elsewhere'], capture_output=True, timeout=5)
        self.assertNotEqual(p.returncode, 0)

    def test_supervisor_disappearance_returns_unknown(self):
        task = self.launch('import time; time.sleep(60)', timeout=30)
        for _ in range(60):
            metadata = self.store / task['id'] / 'supervisor.json'
            result = self.call('status', task['id'])
            if metadata.exists() and result['state'] == 'RUNNING':
                break
            time.sleep(.1)
        supervisor = json.loads(metadata.read_text())
        if os.name == 'nt':
            import ctypes
            kernel = ctypes.WinDLL('kernel32', use_last_error=True)
            kernel.OpenProcess.restype = ctypes.c_void_p
            handle = kernel.OpenProcess(1, False, supervisor['pid'])
            self.assertTrue(handle)
            kernel.TerminateProcess(ctypes.c_void_p(handle), 99)
            kernel.CloseHandle(ctypes.c_void_p(handle))
        else:
            os.kill(supervisor['pid'], 9)
        time.sleep(.2)
        self.assertEqual(self.call('status', task['id'])['state'], 'UNKNOWN')


if __name__ == '__main__':
    unittest.main()
