#!/usr/bin/env python3
"""Clean idle regenerable project caches; run a stage with automatic cleanup."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import retired_compile_caches
import retired_mixed_compile_caches
import owned_empty_fixture

from check_disk_usage import inspect, python_cache_roots
from compact_fixture_archives import pack
from owned_stage_temporary import (create as create_owned_temporary,
                                   transition as retire_owned_temporary, registered_roots)
from storage_budget import MIB, budget_violations, require_growth_space, validate_growth

CACHE_DIRS = {'.vitest-cache', '.vite', '.vite-temp', '__pycache__',
              '.cache', '_cacache', '.pytest_cache', '.mypy_cache',
              '.ruff_cache', '.turbo', '.parcel-cache'}


def allocated(path, additional_paths=()):
    total, seen = 0, set()
    for root in (path, *additional_paths):
        def walk_error(error):
            if error.errno != 2 and not owned_empty_fixture.accounts_for(error):
                raise ValueError('stage allocation inventory incomplete: ' + str(error))
        for base, dirs, names in os.walk(root, followlinks=False, onerror=walk_error):
            dirs[:] = [d for d in dirs if not Path(base, d).is_symlink()]
            for name in names:
                try:
                    info = Path(base, name).lstat()
                except FileNotFoundError:
                    # Test workers create and rename temporary files while sampled.
                    continue
                key = (info.st_dev, info.st_ino)
                if stat.S_ISREG(info.st_mode) and key not in seen:
                    seen.add(key)
                    total += info.st_blocks * 512
    return total


def runtime_cwds():
    """Identify other runtime processes, without logging their command arguments."""
    processes = {}
    for line in subprocess.check_output(['ps', '-axo', 'pid=,ppid=,comm='], text=True).splitlines():
        fields = line.strip().split(None, 2)
        if len(fields) == 3:
            processes[int(fields[0])] = (int(fields[1]), Path(fields[2]).name.lower())
    ancestors, current = set(), os.getpid()
    while current in processes and current not in ancestors:
        ancestors.add(current)
        current = processes[current][0]
    pids = [str(pid) for pid, (_, command) in processes.items()
            if pid not in ancestors and any(word in command for word in
                ['node', 'python', 'pytest', 'vitest', 'playwright', 'npm'])]
    if not pids:
        return []
    result = subprocess.run(['lsof', '-a', '-p', ','.join(pids), '-d', 'cwd', '-Fn'],
                            capture_output=True, text=True, timeout=20)
    if result.returncode not in (0, 1):
        raise RuntimeError('could not inspect active runtime directories')
    return [Path(line[1:]).resolve() for line in result.stdout.splitlines() if line.startswith('n/')]


def clean(root):
    listing = subprocess.check_output(['git', 'worktree', 'list', '--porcelain'], cwd=root, text=True)
    roots = [Path(line[9:]).resolve() for line in listing.splitlines() if line.startswith('worktree ')]
    report = {'removed': [], 'skipped': [], 'allocatedBytesRemoved': 0}
    try:
        busy = runtime_cwds()
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        report['skipped'].append({'reason': str(error)})
        return report
    for checkout in roots:
        if not checkout.is_dir():
            continue
        candidates = []
        for base, dirs, _ in os.walk(checkout, followlinks=False):
            for name in list(dirs):
                path = Path(base, name)
                if path.is_symlink() or name in {'.git', 'artifacts'}:
                    dirs.remove(name)
                elif name in CACHE_DIRS or (path.parent == checkout and name == '.rebuild-dist'):
                    candidates.append(path)
                    dirs.remove(name)
        for path in candidates:
            relative = path.relative_to(checkout).as_posix()
            if any(p == checkout or p.is_relative_to(checkout) for p in busy):
                report['skipped'].append({'path': str(path), 'reason': 'runtime active in checkout'})
                continue
            tracked = subprocess.check_output(['git', 'ls-files', '--', relative], cwd=checkout)
            ignored = subprocess.run(['git', 'check-ignore', '-q', '--', relative], cwd=checkout).returncode == 0
            if tracked or not ignored:
                report['skipped'].append({'path': str(path), 'reason': 'tracked or not ignored'})
                continue
            opened = subprocess.run(['lsof', '-t', '+D', str(path)], capture_output=True, timeout=20)
            if opened.returncode != 1 or opened.stdout:
                report['skipped'].append({'path': str(path), 'reason': 'open files or incomplete inspection'})
                continue
            size = allocated(path)
            shutil.rmtree(path)
            report['removed'].append({'path': str(path), 'allocatedBytes': size, 'regenerable': True})
            report['allocatedBytesRemoved'] += size
    for item in python_cache_roots(roots):
        checkout, path = item['checkout'], item['path']
        if any(p == checkout or p.is_relative_to(checkout) for p in busy):
            report['skipped'].append({'path': str(path), 'reason': 'runtime active in checkout'})
            continue
        opened = subprocess.run(['lsof', '-t', '+D', str(path)], capture_output=True, timeout=20)
        if opened.returncode != 1 or opened.stdout or opened.stderr:
            report['skipped'].append({'path': str(path), 'reason': 'open files or incomplete inspection'})
            continue
        for base, dirs, names in os.walk(path, followlinks=False):
            dirs[:] = [name for name in dirs if not Path(base, name).is_symlink()]
            for name in names:
                file = Path(base, name)
                info = file.lstat()
                if file.suffix != '.pyc' or not stat.S_ISREG(info.st_mode):
                    continue
                file.unlink()
                report['removed'].append({'path': str(file), 'allocatedBytes': info.st_blocks * 512,
                                          'regenerable': True, 'kind': 'external-python-cache'})
                # Other hard links still own the inode's blocks.
                if info.st_nlink == 1:
                    report['allocatedBytesRemoved'] += info.st_blocks * 512
    try:
        packed = retired_compile_caches.clean(roots, busy)
        report['removed'].extend(packed['removed'])
        report['skipped'].extend(packed['skipped'])
        report['allocatedBytesRemoved'] += packed['allocatedBytesRemoved']
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        report['skipped'].append({'kind': 'packed-compiler-cache', 'reason': str(error)})
    try:
        mixed = retired_mixed_compile_caches.clean(roots, busy)
        report['removed'].extend(mixed['removed'])
        report['skipped'].extend(mixed['skipped'])
        report['allocatedBytesRemoved'] += mixed['allocatedBytesRemoved']
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        report['skipped'].append({'kind': 'packed-mixed-compiler-cache', 'reason': str(error)})
    return report


def write_record(path, record):
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
    path.chmod(0o600)


def stop_process(process):
    # Include children still running after their parent has exited.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    except PermissionError:
        if process.poll() is not None:
            return
        process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        if process.poll() is None:
            process.kill()
    process.wait()


def run_stage(root, growth, command, timeout=None):
    validate_growth(growth)
    if not growth or not command:
        raise ValueError('run requires a positive growth budget and a command')
    before = clean(root)
    inventory = inspect(root)
    violations = budget_violations(inventory, growth)
    if violations:
        raise ValueError('; '.join(violations))
    private = root / 'artifacts' / 'private'
    private.mkdir(parents=True, exist_ok=True, mode=0o700)
    stage = Path(tempfile.mkdtemp(prefix='bounded-stage-', dir=private))
    temporary = create_owned_temporary(stage)
    empty_fixture = owned_empty_fixture.create(temporary)
    record = {'startedAt': datetime.now(timezone.utc).isoformat(),
              'expectedGrowthBytes': growth, 'cleanupBefore': before,
              'stage': str(stage), 'temporary': str(temporary),
              'temporaryRegistry': str(stage / 'temporary-location.json'), 'releaseScope': 'none',
              'passed': False, 'peakAllocatedBytes': 0}
    write_record(stage / 'result.json', record)
    env = {**os.environ, 'TMPDIR': str(temporary), 'TMP': str(temporary), 'TEMP': str(temporary),
           'QGROUP_UNREADABLE_FIXTURE_ROOT': str(empty_fixture),
           'QGROUP_STAGE_DIR': str(stage),
           'PYTHONDONTWRITEBYTECODE': '1', 'TSX_DISABLE_CACHE': '1', 'NODE_DISABLE_COMPILE_CACHE': '1'}
    process, reason, start = None, None, time.monotonic()
    try:
        with (stage / 'command.log').open('wb') as log:
            process = subprocess.Popen(command, cwd=root, env=env, stdout=log, stderr=subprocess.STDOUT,
                                       start_new_session=True)
            while True:
                nested, errors = registered_roots([], temporary_roots=[temporary])
                if errors:
                    reason = 'temporary-ownership-invalid'
                    record['temporaryAccountingErrors'] = errors
                    stop_process(process)
                    break
                size = allocated(stage, [temporary, *nested])
                record['peakAllocatedBytes'] = max(record['peakAllocatedBytes'], size)
                if size > growth:
                    reason = 'stage-growth-budget'
                elif timeout is not None and time.monotonic() - start > timeout:
                    reason = 'stage-timeout'
                else:
                    try:
                        require_growth_space(stage, max(0, growth - size))
                    except ValueError:
                        reason = 'insufficient-space-for-remaining-growth'
                if reason:
                    stop_process(process)
                    break
                if process.poll() is not None:
                    break
                time.sleep(0.5)
            record['exitCode'] = process.wait()
    except BaseException as error:
        if process is not None:
            stop_process(process)
        reason = type(error).__name__
        raise
    finally:
        if process is not None:
            stop_process(process)
        try:
            record['ownedEmptyFixtureFinalization'] = owned_empty_fixture.finish(empty_fixture)
        except (ValueError, OSError) as error:
            reason = 'owned-empty-fixture-invalid'
            record['ownedEmptyFixtureError'] = str(error)
        record['terminationReason'] = reason
        record['passed'] = reason is None and record.get('exitCode') == 0
        if record['passed']:
            try:
                retire_owned_temporary(stage, 'removed')
                record['temporaryCleanup'] = 'removed disposable successful-stage temp files'
            except (ValueError, OSError) as error:
                record['passed'] = False
                record['terminationReason'] = 'temporary-ownership-or-cleanup-failed'
                record['temporaryPreservation'] = {'expandedTreeRetained': str(temporary), 'reason': str(error)}
        else:
            try:
                temporary = retire_owned_temporary(stage, 'relocated')
                record['temporaryOriginalPath'] = record['temporary']
                record['temporary'] = str(temporary)
                retirement = pack(temporary, stage / 'content', True)
                record['temporaryPreservation'] = retirement
            except (ValueError, OSError) as error:
                record['temporaryPreservation'] = {'expandedTreeRetained': str(temporary), 'reason': str(error)}
        record['finishedAt'] = datetime.now(timezone.utc).isoformat()
        write_record(stage / 'result.json', record)
        record['cleanupAfter'] = clean(root)
        write_record(stage / 'result.json', record)
    print(json.dumps({'passed': record['passed'], 'result': str(stage / 'result.json'),
                      'peakAllocatedBytes': record['peakAllocatedBytes'],
                      'terminationReason': record['terminationReason']}))
    return 0 if record['passed'] else 1


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    subparsers = parser.add_subparsers(dest='mode', required=True)
    subparsers.add_parser('clean')
    running = subparsers.add_parser('run')
    running.add_argument('--growth-mib', type=int, required=True)
    running.add_argument('--timeout-seconds', type=int)
    running.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if args.mode == 'run' and args.timeout_seconds is not None and args.timeout_seconds <= 0:
        parser.error('timeout must be positive')
    root = args.root.resolve()
    try:
        if args.mode == 'run':
            command = args.command[1:] if args.command[:1] == ['--'] else args.command
            return run_stage(root, args.growth_mib * MIB, command, args.timeout_seconds)
        report = clean(root)
        private = root / 'artifacts' / 'private'
        private.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = private / ('cache-cleanup-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ') + '.json')
        write_record(path, report)
        print(json.dumps({'allocatedBytesRemoved': report['allocatedBytesRemoved'], 'record': str(path)}))
        return 0
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    raise SystemExit(main())
