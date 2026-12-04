"""Detached local supervisor. Only commands started here are contained.

Windows: kill-on-close Job Object, so a deadline or supervisor exit closes the
entire task tree without targeting a PID that could have been reused.
POSIX (macOS): own session/process group, killed with SIGTERM then SIGKILL.
No global hooks or dependencies are installed.
"""
import argparse
import ctypes
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time
import uuid

WINDOWS = os.name == 'nt'
if WINDOWS:
    from ctypes import wintypes as w
    import msvcrt
    import _winapi

TERMINAL = {'SUCCEEDED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'UNKNOWN'}


def now():
    return datetime.now(timezone.utc).isoformat()


def write_json(path, value):
    temp = path.with_suffix('.tmp')
    retry_io(lambda: temp.write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8'))
    retry_io(lambda: os.replace(temp, path))


def retry_io(operation):
    # Windows scanners/readers can briefly deny file sharing during replacement.
    deadline = time.monotonic() + 1
    while True:
        try:
            return operation()
        except PermissionError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(.01)


def read_json(path):
    return json.loads(retry_io(lambda: path.read_text(encoding='utf-8')))


def task_path(store, task_id):
    if not re.fullmatch(r'[a-f0-9]{32}', task_id):
        raise ValueError('invalid task id')
    path = store / task_id
    if not path.is_dir():
        raise ValueError('unknown task id')
    return path


if WINDOWS:
    class BasicLimits(ctypes.Structure):
        _fields_ = [('process_time', ctypes.c_longlong), ('job_time', ctypes.c_longlong),
                    ('flags', w.DWORD), ('min_working_set', ctypes.c_size_t),
                    ('max_working_set', ctypes.c_size_t), ('active_limit', w.DWORD),
                    ('affinity', ctypes.c_size_t), ('priority', w.DWORD), ('scheduling', w.DWORD)]


    class IoCounters(ctypes.Structure):
        _fields_ = [(name, ctypes.c_ulonglong) for name in
                    ('reads', 'writes', 'other', 'read_bytes', 'write_bytes', 'other_bytes')]


    class ExtendedLimits(ctypes.Structure):
        _fields_ = [('basic', BasicLimits), ('io', IoCounters),
                    ('process_memory', ctypes.c_size_t), ('job_memory', ctypes.c_size_t),
                    ('peak_process_memory', ctypes.c_size_t), ('peak_job_memory', ctypes.c_size_t)]


    def kernel_api():
        api = ctypes.WinDLL('kernel32', use_last_error=True)
        signatures = {
            'CreateJobObjectW': ([ctypes.c_void_p, w.LPCWSTR], w.HANDLE),
            'SetInformationJobObject': ([w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD], w.BOOL),
            'AssignProcessToJobObject': ([w.HANDLE, w.HANDLE], w.BOOL),
            'TerminateJobObject': ([w.HANDLE, w.UINT], w.BOOL),
            'ResumeThread': ([w.HANDLE], w.DWORD),
            'CloseHandle': ([w.HANDLE], w.BOOL),
        }
        for name, (args, result) in signatures.items():
            getattr(api, name).argtypes = args
            getattr(api, name).restype = result
        return api


    def checked(result):
        if not result:
            raise ctypes.WinError(ctypes.get_last_error())
        return result


    def process_identity(pid):
        api = kernel_api()
        api.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
        api.OpenProcess.restype = w.HANDLE
        api.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
        api.GetExitCodeProcess.argtypes = [w.HANDLE, ctypes.POINTER(w.DWORD)]
        handle = api.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        try:
            times = [w.FILETIME() for _ in range(4)]
            code = w.DWORD()
            if not api.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
                return None
            if not api.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:
                return None
            return (times[0].dwHighDateTime << 32) | times[0].dwLowDateTime
        finally:
            api.CloseHandle(handle)

else:
    def process_identity(pid):
        # Start time identifies the process; a zombie or reused PID no longer matches.
        ps = lambda field: subprocess.run(['ps', '-o', field + '=', '-p', str(pid)],
                                          capture_output=True, text=True).stdout.strip()
        return None if ps('stat').startswith('Z') else ps('lstart') or None


def supervise_windows(folder):
    request = read_json(folder / 'request.json')
    state = read_json(folder / 'status.json')
    api = kernel_api()
    job = checked(api.CreateJobObjectW(None, None))
    process = thread = None
    assigned = False
    try:
        limits = ExtendedLimits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        checked(api.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)))
        if (folder / 'cancel').exists():
            state.update(state='CANCELLED', exit_code=None)
            return
        with (folder / 'output.log').open('wb', buffering=0) as output, open(os.devnull, 'rb') as stdin:
            output_handle = msvcrt.get_osfhandle(output.fileno())
            input_handle = msvcrt.get_osfhandle(stdin.fileno())
            os.set_handle_inheritable(output_handle, True)
            os.set_handle_inheritable(input_handle, True)
            startup = subprocess.STARTUPINFO()
            startup.dwFlags = subprocess.STARTF_USESTDHANDLES
            startup.hStdInput = input_handle
            startup.hStdOutput = startup.hStdError = output_handle
            startup.lpAttributeList = {'handle_list': [output_handle, input_handle]}
            executable = shutil.which(request['argv'][0])
            if not executable or Path(executable).suffix.lower() in ('.cmd', '.bat'):
                raise ValueError('use a native executable; invoke scripts through python, node or powershell')
            # Suspended creation prevents a child escaping before assignment.
            process, thread, pid, _ = _winapi.CreateProcess(
                executable, subprocess.list2cmdline(request['argv']), None, None, True,
                0x4 | subprocess.CREATE_NO_WINDOW, None, request['cwd'], startup)
            checked(api.AssignProcessToJobObject(job, process))
            assigned = True
            if api.ResumeThread(thread) == 0xFFFFFFFF:
                raise ctypes.WinError(ctypes.get_last_error())
            deadline = time.monotonic() + request['timeout']
            state.update(state='RUNNING', pid=pid, supervisor_pid=os.getpid(), started_at=now())
            write_json(folder / 'status.json', state)
            last_size = -1
            while True:
                size = (folder / 'output.log').stat().st_size
                if size != last_size:
                    state['last_progress_at'] = now()
                    state['log_bytes'] = size
                    last_size = size
                    write_json(folder / 'status.json', state)
                if _winapi.WaitForSingleObject(process, 100) == 0:
                    code = _winapi.GetExitCodeProcess(process)
                    state.update(state='SUCCEEDED' if code == 0 else 'FAILED', exit_code=code)
                    break
                if (folder / 'cancel').exists() or time.monotonic() >= deadline:
                    cancelled = (folder / 'cancel').exists()
                    checked(api.TerminateJobObject(job, 130 if cancelled else 124))
                    _winapi.WaitForSingleObject(process, 5000)
                    state.update(state='CANCELLED' if cancelled else 'TIMED_OUT',
                                 exit_code=_winapi.GetExitCodeProcess(process))
                    break
    except Exception as exc:
        # An unassigned process is still suspended and cannot have descendants.
        if process and not assigned:
            _winapi.TerminateProcess(process, 1)
        state.update(state='FAILED', exit_code=None, error=str(exc))
    finally:
        api.CloseHandle(job)  # Also kills any descendant left by a completed root.
        if thread:
            _winapi.CloseHandle(thread)
        if process:
            _winapi.CloseHandle(process)
        log = folder / 'output.log'
        final_bytes = log.stat().st_size if log.exists() else 0
        if final_bytes != state.get('log_bytes', 0):
            state['last_progress_at'] = now()
        state.update(ended_at=now(), log_bytes=final_bytes)
        write_json(folder / 'status.json', state)


def kill_group(pgid, sig):
    try:
        os.killpg(pgid, sig)
    except (ProcessLookupError, PermissionError):
        # macOS returns EPERM when only zombies remain in the group: nothing left to kill.
        pass


def supervise_posix(folder):
    request = read_json(folder / 'request.json')
    state = read_json(folder / 'status.json')
    process = None
    try:
        if (folder / 'cancel').exists():
            state.update(state='CANCELLED', exit_code=None)
            return
        with (folder / 'output.log').open('wb', buffering=0) as output, open(os.devnull, 'rb') as stdin:
            process = subprocess.Popen(request['argv'], cwd=request['cwd'], stdin=stdin, stdout=output,
                                       stderr=subprocess.STDOUT, start_new_session=True)
            deadline = time.monotonic() + request['timeout']
            state.update(state='RUNNING', pid=process.pid, supervisor_pid=os.getpid(), started_at=now())
            write_json(folder / 'status.json', state)
            last_size = -1
            while True:
                size = (folder / 'output.log').stat().st_size
                if size != last_size:
                    state['last_progress_at'] = now()
                    state['log_bytes'] = size
                    last_size = size
                    write_json(folder / 'status.json', state)
                try:
                    code = process.wait(.1)
                    state.update(state='SUCCEEDED' if code == 0 else 'FAILED', exit_code=code)
                    break
                except subprocess.TimeoutExpired:
                    pass
                if (folder / 'cancel').exists() or time.monotonic() >= deadline:
                    cancelled = (folder / 'cancel').exists()
                    kill_group(process.pid, signal.SIGTERM)
                    try:
                        process.wait(2)
                    except subprocess.TimeoutExpired:
                        pass
                    kill_group(process.pid, signal.SIGKILL)
                    state.update(state='CANCELLED' if cancelled else 'TIMED_OUT', exit_code=process.wait())
                    break
    except Exception as exc:
        state.update(state='FAILED', exit_code=None, error=str(exc))
    finally:
        if process:
            kill_group(process.pid, signal.SIGKILL)  # Also kills descendants left by a completed root.
        log = folder / 'output.log'
        final_bytes = log.stat().st_size if log.exists() else 0
        if final_bytes != state.get('log_bytes', 0):
            state['last_progress_at'] = now()
        state.update(ended_at=now(), log_bytes=final_bytes)
        write_json(folder / 'status.json', state)


supervise = supervise_windows if WINDOWS else supervise_posix


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--store', type=Path, default=Path.cwd() / '.local/tasks')
    commands = parser.add_subparsers(dest='action', required=True)
    start = commands.add_parser('start')
    start.add_argument('--timeout', type=float, default=60)
    start.add_argument('argv', nargs=argparse.REMAINDER)
    for name in ('status', 'cancel', '_supervise'):
        commands.add_parser(name).add_argument('id')
    args = parser.parse_args()
    store = args.store.resolve()
    if args.action == 'start':
        argv = args.argv[1:] if args.argv[:1] == ['--'] else args.argv
        if not argv or not math.isfinite(args.timeout) or args.timeout <= 0:
            parser.error('a command and positive finite timeout are required')
        task_id = uuid.uuid4().hex
        folder = store / task_id
        folder.mkdir(parents=True)
        state = {'id': task_id, 'state': 'STARTING', 'created_at': now(),
                 'last_progress_at': now(), 'log': str(folder / 'output.log'), 'exit_code': None}
        write_json(folder / 'request.json', {'argv': argv, 'cwd': str(Path.cwd()), 'timeout': args.timeout})
        write_json(folder / 'status.json', state)
        detach = ({'creationflags': subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
                  if WINDOWS else {'start_new_session': True})
        with (folder / 'supervisor.log').open('wb') as log:
            supervisor = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), '--store', str(store),
                                          '_supervise', task_id], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                          close_fds=True, **detach)
            write_json(folder / 'supervisor.json', {'pid': supervisor.pid,
                                                   'created': process_identity(supervisor.pid)})
        print(json.dumps(state))
    else:
        folder = task_path(store, args.id)
        if args.action == '_supervise':
            supervise(folder)
            return
        state = read_json(folder / 'status.json')
        metadata = folder / 'supervisor.json'
        if state['state'] not in TERMINAL and metadata.exists():
            identity = read_json(metadata)
            if identity['created'] is None or process_identity(identity['pid']) != identity['created']:
                # Re-read: a normal exit may have just published its final state.
                state = read_json(folder / 'status.json')
                if state['state'] not in TERMINAL:
                    state.update(state='UNKNOWN', error='supervisor is no longer alive with the recorded identity')
        if args.action == 'cancel' and state['state'] not in TERMINAL:
            (folder / 'cancel').touch()
        print(json.dumps(state))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(2)
