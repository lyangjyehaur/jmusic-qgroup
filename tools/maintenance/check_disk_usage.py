#!/usr/bin/env python3
"""Read-only storage budget check for a repository and its local worktrees."""
import argparse
import errno
import json
import os
import re
import retired_compile_caches
import retired_mixed_compile_caches
import owned_empty_fixture
from pathlib import Path
import shutil
import stat
import subprocess
import sys

from storage_budget import MIB, PROJECT_LIMITS, budget_violations, budget_warnings
from owned_stage_temporary import registered_roots

GIB = 1024 ** 3
CACHE_NAMES = {'.vitest-cache', '.vite', '.vite-temp', '__pycache__',
               '.cache', '_cacache', '.npm', '.pytest_cache', '.mypy_cache',
               '.ruff_cache', '.turbo', '.parcel-cache', 'playwright-report'}
BUILD_OUTPUT_NAMES = {'.rebuild-dist'}
CACHE_ARCHIVE_NAMES = {'partial-npm-cache.tar'}


def packed_fixture_cache_objects(roots):
    """Retired test compile caches still consume their cache budget."""
    objects, errors = set(), []
    private_roots = [root / 'artifacts/private' for root in roots]
    for private in private_roots:
        try:
            private.lstat()
        except FileNotFoundError:
            # Worktrees without private artifacts are valid empty inventories.
            continue
        except OSError as error:
            errors.append(str(error))
            continue
        for base, directories, names in os.walk(private, followlinks=False,
                                                onerror=lambda error: errors.append(str(error))):
            directories[:] = [name for name in directories if not Path(base, name).is_symlink()]
            for name in names:
                if not name.endswith('.packed.json'):
                    continue
                reference = Path(base, name)
                try:
                    marker = Path(str(reference) + '.retired.json')
                    cache_retired = bool(marker.exists() and json.loads(marker.read_text()).get('kind') == retired_compile_caches.KIND and retired_compile_caches.retired(reference))
                    mixed_retired = retired_mixed_compile_caches.retired_members(reference)
                    record = json.loads(reference.read_text())
                    if record.get('kind') != 'content-addressed-test-fixtures-v1':
                        continue
                    for row in record['files']:
                        parts = Path(row['path']).parts
                        vitest_transform = bool(re.fullmatch(r'[A-Za-z0-9_-]{21}/ssr/[a-f0-9]{40}', row['path']))
                        if not vitest_transform and not any(part in CACHE_NAMES | BUILD_OUTPUT_NAMES or re.fullmatch(r'tsx-[0-9]+', part)
                                                           for part in parts):
                            continue
                        content = row['content']['object']
                        if not re.fullmatch(r'[a-f0-9]{64}\.(gz|raw)', content):
                            raise ValueError('invalid packed cache content name')
                        path = Path(record['store']) / content
                        if not path.is_absolute() or not any(path.is_relative_to(root) for root in private_roots):
                            raise ValueError('packed cache object is outside project private storage')
                        if not path.is_file() or path.is_symlink():
                            if (cache_retired or row['path'] in mixed_retired) and not path.exists() and not path.is_symlink():
                                continue
                            raise ValueError('packed cache object is missing or aliased')
                        objects.add(path)
                except (OSError, ValueError, KeyError, TypeError) as error:
                    errors.append(str(reference) + ': ' + str(error))
    return objects, errors


def python_cache_roots(checkouts):
    """Only the configured Python cache paths mirroring these checkouts."""
    if not sys.pycache_prefix:
        return []
    prefix = Path(sys.pycache_prefix).absolute()
    if prefix.resolve() != prefix:
        return []  # Never follow a cache alias into another application's data.
    result = []
    for checkout in checkouts:
        checkout = checkout.resolve()
        path = prefix / checkout.as_posix().lstrip('/')
        if path.is_dir() and path.resolve() == path:
            result.append({'checkout': checkout, 'path': path})
    return result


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
    external_caches = python_cache_roots(roots)
    packed_cache_objects, packed_cache_errors = packed_fixture_cache_objects(roots)
    errors.extend(packed_cache_errors)
    owned_temporaries, temporary_errors = registered_roots(roots)
    errors.extend(temporary_errors)
    scans = [(path, False, False) for path in roots]
    scans.extend((item['path'], True, False) for item in external_caches)
    scans.extend((path, False, True) for path in owned_temporaries)
    for path, external_cache, external_artifact in scans:
        allocated = 0
        def walk_error(error):
            # Owned test temporaries change during sampling. A directory that
            # has already been removed consumes no remaining capacity; other
            # roots and all non-ENOENT errors still make inventory incomplete.
            if external_artifact and owned_empty_fixture.accounts_for(error):
                totals['verifiedEmptyOwnedFixtureDirectories'] = totals.get('verifiedEmptyOwnedFixtureDirectories', 0) + 1
                return
            if external_artifact and error.errno == errno.ENOENT:
                totals['transientTemporaryDirectoriesSkipped'] = totals.get('transientTemporaryDirectoriesSkipped', 0) + 1
                return
            errors.append(str(error))
        for base, dirs, names in os.walk(path, followlinks=False,
                                         onerror=walk_error):
            dirs[:] = [name for name in dirs if not Path(base, name).is_symlink()]
            for name in names:
                file = Path(base, name)
                try:
                    info = file.lstat()
                except FileNotFoundError as error:
                    if external_artifact:
                        totals['transientTemporaryFilesSkipped'] = totals.get('transientTemporaryFilesSkipped', 0) + 1
                        continue
                    errors.append(str(error))
                    continue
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
                is_artifact = external_artifact or (not external_cache and bool(parts and parts[0] == 'artifacts'))
                # Fixed packages under artifacts are evidence, while builds
                # directly in a worktree can be regenerated.
                is_cache = (external_cache or any(part in CACHE_NAMES for part in parts)
                            or bool(parts and parts[0] in BUILD_OUTPUT_NAMES)
                            or file.name in CACHE_ARCHIVE_NAMES or file in packed_cache_objects)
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
        per_root.append({'path': str(path), 'allocatedBytes': allocated,
                         **({'kind': 'external-python-cache'} if external_cache else
                            {'kind': 'owned-stage-temporary', 'artifactBudget': True} if external_artifact else {})})
    totals['freeBytes'] = shutil.disk_usage(root).free
    return {**totals, 'roots': per_root, 'errors': errors,
            'measurement': 'allocated regular-file blocks; shared inodes counted once per budget; '
                           'APFS shared extents may be counted more than once'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--json', action='store_true')
    parser.add_argument('--expected-growth-mib', type=int, default=0,
                        help='Worst-case new allocation for this task, including temporary outputs (0–512 MiB)')
    args = parser.parse_args()
    result = inspect(args.root.resolve())
    growth = args.expected_growth_mib * MIB
    try:
        violations = budget_violations(result, growth)
    except ValueError as error:
        parser.error(str(error))
    limits = {**PROJECT_LIMITS, 'expectedGrowthBytes': growth}
    warnings = budget_warnings(result, growth)
    result.update({'limits': limits, 'limitPolicy': 'cleanup references, not cumulative hard caps',
                   'warnings': warnings, 'violations': violations, 'passed': not violations})
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        for name in ['allocatedBytes', 'artifactBytes', 'cacheBytes', 'freeBytes']:
            print(f'{name}: {result[name] / GIB:.2f} GiB')
        for warning in warnings:
            print('CLEANUP: ' + warning)
        print('PASS' if result['passed'] else 'FAIL: ' + '; '.join(violations))
    return 1 if args.check and violations else 0


if __name__ == '__main__':
    raise SystemExit(main())
