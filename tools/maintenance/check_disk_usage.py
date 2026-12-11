#!/usr/bin/env python3
"""Read-only storage budget check for a repository and its local worktrees."""
import argparse
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess

GIB = 1024 ** 3
CACHE_NAMES = {'.vitest-cache', '.vite', '.vite-temp', '__pycache__',
               '.cache', '_cacache', '.npm', '.pytest_cache', '.mypy_cache',
               '.ruff_cache', '.turbo', '.parcel-cache', 'playwright-report'}
BUILD_OUTPUT_NAMES = {'.rebuild-dist'}
CACHE_ARCHIVE_NAMES = {'partial-npm-cache.tar'}


def inspect(root):
    listing = subprocess.check_output(
        ['git', 'worktree', 'list', '--porcelain'], cwd=root, text=True)
    roots = [Path(line[9:]) for line in listing.splitlines()
             if line.startswith('worktree ') and Path(line[9:]).is_dir()]
    common = Path(subprocess.check_output(
        ['git', 'rev-parse', '--git-common-dir'], cwd=root, text=True).strip())
    if not common.is_absolute():
        common = (root / common).resolve()
    if not any(common.is_relative_to(path) for path in roots):
        roots.append(common)
    seen = set()
    category_seen = {'artifactBytes': set(), 'cacheBytes': set()}
    errors = []
    totals = {'allocatedBytes': 0, 'artifactBytes': 0, 'cacheBytes': 0,
              'regularFiles': 0, 'sharedInodesSkipped': 0}
    per_root = []
    for path in roots:
        allocated = 0
        for base, dirs, names in os.walk(path, followlinks=False,
                                         onerror=lambda error: errors.append(str(error))):
            dirs[:] = [name for name in dirs if not Path(base, name).is_symlink()]
            for name in names:
                file = Path(base, name)
                try:
                    info = file.lstat()
                except OSError as error:
                    errors.append(str(error))
                    continue
                if not stat.S_ISREG(info.st_mode):
                    continue
                key = (info.st_dev, info.st_ino)
                size = info.st_blocks * 512
                parts = file.relative_to(path).parts
                # Classify each budget independently so a hard link visited
                # outside artifacts/cache first cannot hide that category.
                is_artifact = bool(parts and parts[0] == 'artifacts')
                # Fixed packages under artifacts are evidence, while builds
                # directly in a worktree can be regenerated.
                is_cache = (any(part in CACHE_NAMES for part in parts)
                            or bool(parts and parts[0] in BUILD_OUTPUT_NAMES)
                            or file.name in CACHE_ARCHIVE_NAMES)
                for category, matches in [('artifactBytes', is_artifact),
                                          ('cacheBytes', is_cache)]:
                    if matches and key not in category_seen[category]:
                        category_seen[category].add(key)
                        totals[category] += size
                if key in seen:
                    totals['sharedInodesSkipped'] += 1
                    continue
                seen.add(key)
                allocated += size
                totals['allocatedBytes'] += size
                totals['regularFiles'] += 1
        per_root.append({'path': str(path), 'allocatedBytes': allocated})
    totals['freeBytes'] = shutil.disk_usage(root).free
    return {**totals, 'roots': per_root, 'errors': errors,
            'measurement': 'allocated regular-file blocks; shared inodes counted once per budget; '
                           'APFS shared extents may be counted more than once'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    result = inspect(args.root.resolve())
    limits = {'allocatedBytes': 12 * GIB, 'artifactBytes': 8 * GIB,
              'cacheBytes': 256 * 1024 ** 2, 'minimumFreeBytes': 10 * GIB}
    violations = [f'{name} exceeds {limit}' for name, limit in limits.items()
                  if name != 'minimumFreeBytes' and result[name] > limit]
    if result['freeBytes'] < limits['minimumFreeBytes']:
        violations.append('less than 10 GiB free')
    if result['errors']:
        violations.append('inventory incomplete')
    result.update({'limits': limits, 'violations': violations, 'passed': not violations})
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        for name in ['allocatedBytes', 'artifactBytes', 'cacheBytes', 'freeBytes']:
            print(f'{name}: {result[name] / GIB:.2f} GiB')
        print('PASS' if result['passed'] else 'FAIL: ' + '; '.join(violations))
    return 1 if args.check and violations else 0


if __name__ == '__main__':
    raise SystemExit(main())
