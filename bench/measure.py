"""Run one command and report wall time, CPU time and peak memory of every process it starts (Windows).

A Windows job object counts the whole process tree, including processes that have already exited.
Memory is peak committed memory; GPU memory is not included.
"""
import ctypes
import ctypes.wintypes as w
import json
import subprocess
import sys
import time

k32 = ctypes.WinDLL("kernel32", use_last_error=True)


class IoCounters(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ulonglong) for n in ("r", "w", "o", "rt", "wt", "ot")]


class BasicLimit(ctypes.Structure):
    _fields_ = [("a", w.LARGE_INTEGER), ("b", w.LARGE_INTEGER), ("flags", w.DWORD), ("c", ctypes.c_size_t),
                ("d", ctypes.c_size_t), ("e", w.DWORD), ("f", ctypes.c_size_t), ("g", w.DWORD), ("h", w.DWORD)]


class Extended(ctypes.Structure):
    _fields_ = [("basic", BasicLimit), ("io", IoCounters), ("process_limit", ctypes.c_size_t),
                ("job_limit", ctypes.c_size_t), ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]


class Accounting(ctypes.Structure):
    _fields_ = [("user", w.LARGE_INTEGER), ("kernel", w.LARGE_INTEGER), ("pu", w.LARGE_INTEGER), ("pk", w.LARGE_INTEGER),
                ("faults", w.DWORD), ("processes", w.DWORD), ("active", w.DWORD), ("terminated", w.DWORD)]


k32.CreateJobObjectW.restype = w.HANDLE
k32.GetCurrentProcess.restype = w.HANDLE
k32.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
k32.QueryInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.c_void_p]


def main():
    spec = json.loads(sys.argv[1])
    job = k32.CreateJobObjectW(None, None)
    if not k32.AssignProcessToJobObject(job, k32.GetCurrentProcess()):
        raise ctypes.WinError(ctypes.get_last_error())
    started = time.perf_counter()
    done = subprocess.run(spec["cmd"], cwd=spec["cwd"], capture_output=True, timeout=900)
    wall = time.perf_counter() - started
    memory, cpu = Extended(), Accounting()
    k32.QueryInformationJobObject(job, 9, ctypes.byref(memory), ctypes.sizeof(memory), None)
    k32.QueryInformationJobObject(job, 1, ctypes.byref(cpu), ctypes.sizeof(cpu), None)
    log = (done.stdout + done.stderr).decode("utf-8", "replace")
    print(json.dumps({
        "exit": done.returncode, "wall": round(wall, 2), "cpu": round((cpu.user + cpu.kernel) / 1e7, 1),
        "peak_mb": round(memory.peak_job / 2 ** 20), "processes": cpu.processes, "log": log[-1500:],
    }))


main()
