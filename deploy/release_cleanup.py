#!/usr/bin/env python3
"""Remove only verified, unreferenced old software packages; never application data."""
import argparse
from contextlib import ExitStack
from datetime import datetime, timezone
import errno
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import time
import uuid

from native_release import atomic_json, verify as verify_native
from frontend_release import verify as verify_frontend


class Refuse(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise Refuse(message)


def run(args):
    return subprocess.check_output(args, text=True, stderr=subprocess.PIPE, timeout=30).strip()


class Cleaner:
    # Alternate roots are for isolated tests only; the CLI always uses the host root.
    def __init__(self, root=Path('/'), now=None):
        self.root = Path(root)
        self.native = self.root / 'opt/qgroup-native'
        self.front = self.root / 'opt/qgroup-frontend'
        self.evidence = self.root / 'opt/qgroup-releases'
        self.manifest = self.root / 'opt/qgroup/release-manifest.json'
        self.policy = self.root / 'etc/qgroup-release-cleanup.json'
        self.audit = self.root / 'var/lib/qgroup-release-cleanup'
        self.deploy_lock = self.root / 'run/lock/qgroup-deploy.lock'
        self.now = now if now is not None else time.time()
        self.inputs = {}
        self.kept = {}

    def regular(self, path, directory=False):
        path = Path(path)
        require(path.is_absolute() and path.resolve(strict=True) == path, 'Symlink or path boundary is not allowed: ' + str(path))
        mode = path.lstat().st_mode
        require(stat.S_ISDIR(mode) if directory else stat.S_ISREG(mode), 'Unexpected filesystem object: ' + str(path))
        return path

    def read_json(self, path):
        path = self.regular(path)
        require(path.stat().st_size <= 8 * 1024 * 1024, 'Metadata exceeds size limit')
        raw = path.read_bytes()
        self.inputs[path] = hashlib.sha256(raw).hexdigest()
        return json.loads(raw)

    def package(self, kind, record):
        if kind in ('web', 'bot'):
            base = self.native / 'releases'
            path = Path(record['release'])
            commit = record['sourceCommit']
            manifest = 'native-release.json'
            name = kind + '-' + commit + '-' + record['manifestSha256'][:16]
        else:
            base = self.front / 'releases'
            require(Path(record['root']) == self.front, 'Frontend root differs')
            path = base / record['release']
            commit = record['commit']
            manifest = 'frontend-release.json'
            name = commit + '-' + record['manifestSha256'][:16]
        require(re.fullmatch('[a-f0-9]{40}', commit) and re.fullmatch('[a-f0-9]{64}', record['manifestSha256']), 'Invalid package source or digest')
        self.regular(base, directory=True)
        require(path.parent == base and path.name == name, 'Package path is outside its managed release root')
        self.regular(path, directory=True)
        self.read_json(path / manifest)
        return path

    def keep(self, kind, record):
        path = self.package(kind, record)
        previous = self.kept.get(path)
        require(previous is None or previous[1]['manifestSha256'] == record['manifestSha256'], 'Conflicting retention records')
        self.kept[path] = (kind, record)

    def verify(self, kind, record, path=None):
        path = self.package(kind, record) if path is None else path
        if kind == 'frontend':
            m = verify_frontend(path, record['manifestSha256'], record['apiCommit'])
        else:
            m = verify_native(path, record['manifestSha256'], kind)
        require(m['commit'] == record.get('sourceCommit', record.get('commit')), 'Package source differs from reference')

    def retained(self):
        policy = self.read_json(self.policy)
        require(policy.get('version') == 1 and isinstance(policy.get('minimumAgeDays'), int) and policy['minimumAgeDays'] >= 14, 'Retention policy requires at least 14 days')
        self.age = policy['minimumAgeDays'] * 86400
        current = self.read_json(self.manifest)
        require(current.get('manager') == 'systemd' and set(current['services']) == {'web', 'bot'}, 'Unknown runtime manager or services')
        require(current['schema']['after'] == policy['rollback']['schema'], 'Approved rollback schema no longer matches')
        for record in (current, policy['rollback']):
            require(record['frontend']['apiCommit'] == record['services']['web']['sourceCommit'], 'Frontend/API combination differs')
            for kind in ('web', 'bot'):
                self.keep(kind, record['services'][kind])
            self.keep('frontend', record['frontend'])

        # Walk through mixed web/bot activations until each immediate predecessor
        # is found. Do not follow old frontend.previous pointers in old records.
        found, seen, record = set(), set(), current
        for _ in range(100):
            preserve = Path(record['preservationDirectory'])
            require(preserve.is_relative_to(self.evidence) and preserve != self.evidence and preserve not in seen, 'Invalid or cyclic preservation chain')
            self.regular(preserve, directory=True)
            seen.add(preserve)
            before = self.read_json(preserve / 'release-manifest.before.json')
            after = self.read_json(preserve / 'release-manifest.after.json')
            require(before.get('manager') == 'systemd' and before['schema']['after'] == current['schema']['after'], 'Predecessor is not a compatible native release')
            require(all(after['services'][s]['release'] == record['services'][s]['release'] for s in ('web', 'bot')), 'Preservation record does not describe this activation')
            for kind in ('web', 'bot'):
                if kind not in found and before['services'][kind]['release'] != current['services'][kind]['release']:
                    self.keep(kind, before['services'][kind])
                    found.add(kind)
            if 'frontend' not in found and before['frontend']['release'] != current['frontend']['release']:
                require(before['frontend']['apiCommit'] == before['services']['web']['sourceCommit'], 'Predecessor frontend/API differs')
                self.keep('frontend', before['frontend'])
                found.add('frontend')
            if found == {'web', 'bot', 'frontend'}:
                break
            record = before
        require(found == {'web', 'bot', 'frontend'}, 'Could not find complete predecessor combination')

        # A pure frontend activation can precede the latest API/bot preservation.
        previous = current['frontend'].get('previous')
        if previous:
            path = self.front / previous
            require(path.parent == self.front / 'releases', 'Invalid frontend predecessor path')
            if path.exists():
                m = self.read_json(path / 'frontend-release.json')
                self.keep('frontend', dict(root=str(self.front), release=path.name, commit=m['commit'], apiCommit=m['apiCommit'], manifestSha256=self.inputs[path / 'frontend-release.json']))
            else:
                require(path in self.kept, 'Current frontend predecessor is missing')
        for path, (kind, info) in self.kept.items():
            self.verify(kind, info, path)
        return current

    def snapshot(self, current):
        result = {}
        for service, info in current['services'].items():
            unit = 'qgroup-native@' + service + '.service'
            state = dict(line.split('=', 1) for line in run(['systemctl', 'show', unit, '--property=ActiveState,SubState,MainPID,ExecMainStartTimestampMonotonic']).splitlines())
            require(state['ActiveState'] == 'active' and state['SubState'] == 'running', 'Runtime is not healthy: ' + service)
            pid = int(state['MainPID'])
            require(pid > 0 and pid == info['mainPID'], 'Runtime PID differs from manifest')
            proc = self.root / 'proc' / str(pid)
            cwd, exe = (proc / 'cwd').resolve(strict=True), (proc / 'exe').resolve(strict=True)
            release = Path(info['release'])
            require(cwd == release and exe == release / 'runtime/bin/node', 'Runtime exe/cwd differs')
            pointer = self.native / service / 'current'
            require(pointer.is_symlink() and pointer.resolve(strict=True) == release, 'Native current differs from runtime')
            hpath = self.regular(self.root / 'var/lib/qgroup-native-health' / (service + '.json'))
            require(hpath.stat().st_size < 16384, 'Invalid health record')
            health = json.loads(hpath.read_text())
            elapsed = time.time() - datetime.fromisoformat(health['checkedAt']).timestamp()
            require(health['healthy'] is True and health['sourceCommit'] == info['sourceCommit'] and -5 <= elapsed < 120, 'Runtime health record is stale or differs')
            result[service] = dict(state=state, cwd=str(cwd), exe=str(exe), environmentSha256=hashlib.sha256((self.root / 'etc/qgroup-native' / (service + '.env')).read_bytes()).hexdigest())
        pointer = self.front / 'current'
        require(pointer.is_symlink() and pointer.resolve(strict=True) == self.front / 'releases' / current['frontend']['release'], 'Frontend current differs')
        result['frontend'] = os.readlink(pointer)
        for unit in ('qgroup-backup.timer', 'qgroup-native-health@web.timer', 'qgroup-native-health@bot.timer'):
            require(run(['systemctl', 'is-active', unit]) == 'active', 'Required timer is inactive: ' + unit)
        return result

    def references(self):
        refs = set()
        def add(value):
            # mountinfo and maps encode whitespace with octal escapes.
            value = re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), value)
            if value.endswith(' (deleted)'):
                value = value[:-10]
            if value.startswith('/'):
                refs.add(Path(value))
        def add_mount(value):
            # Protect mounts at/below a package, not generic systemd read-only
            # /opt mounts or the frontend parent intentionally shared for current.
            path = Path(re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), value))
            if any(path.is_relative_to(base) and path != base for base in (self.native / 'releases', self.front / 'releases')):
                add(value)
        for proc in (self.root / 'proc').iterdir():
            if not proc.name.isdigit():
                continue
            try:
                for name in ('cwd', 'exe'):
                    try:
                        add(os.readlink(proc / name))
                    except OSError as e:
                        if e.errno not in (errno.ENOENT, errno.ESRCH, errno.EINVAL):
                            raise
                for fd in (proc / 'fd').iterdir():
                    try:
                        add(os.readlink(fd))
                    except OSError as e:
                        if e.errno not in (errno.ENOENT, errno.ESRCH):
                            raise
                for line in (proc / 'maps').read_text().splitlines():
                    fields = line.split(maxsplit=5)
                    if len(fields) == 6:
                        add(fields[5])
                for line in (proc / 'mountinfo').read_text().splitlines():
                    fields = line.split()
                    add_mount(fields[3])
                    add_mount(fields[4])
            except OSError as e:
                if e.errno == errno.EINVAL and e.filename == str(proc / 'mountinfo'):
                    # Linux exposes exited, unreaped tasks in /proc, but their
                    # mount namespace is gone. Require a zombie state and no
                    # mappings/open descriptors; never ignore errors on live tasks.
                    status = dict(line.split(':', 1) for line in (proc / 'status').read_text().splitlines())
                    if status.get('State', '').strip().startswith('Z ') and not (proc / 'maps').read_text() and not list((proc / 'fd').iterdir()):
                        continue
                if e.errno not in (errno.ENOENT, errno.ESRCH):
                    raise Refuse('Cannot fully discover process references') from e
        ids = run(['docker', 'ps', '-aq']).split()
        if ids:
            for container in json.loads(run(['docker', 'inspect', *ids])):
                for mount in container.get('Mounts', []):
                    # Shared frontend parent is intentional; retain current,
                    # rollback shells and cumulative assets rather than all shells.
                    source = Path(mount['Source'])
                    if source not in (self.front, self.front / 'releases'):
                        add(mount['Source'])
                labels = container['Config'].get('Labels') or {}
                for label in ('com.docker.compose.project.config_files', 'com.docker.compose.project.working_dir'):
                    for path in labels.get(label, '').split(','):
                        add(path)
        return refs

    def referenced(self, path, refs):
        # An ancestor reference means the whole tree may be used. The host root
        # mount itself is excluded; all explicit release/storage references remain.
        return any(path == p or path in p.parents or (p != self.root and p in path.parents) for p in refs)

    def tree_state(self, path):
        self.regular(path, directory=True)
        result = {}
        for item in [path, *path.rglob('*')]:
            st = item.lstat()
            require(st.st_dev == path.stat().st_dev and (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode) or stat.S_ISLNK(st.st_mode)), 'Mounted or special object in package')
            result[str(item.relative_to(path))] = [st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_mode, st.st_nlink]
        return result

    def candidates(self, refs):
        result, skipped = [], []
        for base, kind in ((self.native / 'releases', 'native'), (self.front / 'releases', 'frontend')):
            for path in sorted(base.iterdir()):
                if path in self.kept:
                    continue
                try:
                    require(not self.referenced(path, refs), 'Package is referenced by a process, mount or container')
                    state = self.tree_state(path)
                    require(max(max(v[3], v[4]) for v in state.values()) / 1e9 < self.now - self.age, 'Package is within retention grace period')
                    name = 'native-release.json' if kind == 'native' else 'frontend-release.json'
                    m = self.read_json(path / name)
                    sha = self.inputs[path / name]
                    if kind == 'native':
                        service = m['service']
                        require(service in ('web', 'bot'), 'Unknown native service')
                        info = dict(release=str(path), sourceCommit=m['commit'], manifestSha256=sha)
                    else:
                        service = kind
                        info = dict(root=str(self.front), release=path.name, commit=m['commit'], apiCommit=m['apiCommit'], manifestSha256=sha)
                    self.verify(service, info)
                    result.append(dict(path=str(path), kind=service, record=info, state=state))
                except (Refuse, ValueError, KeyError, OSError) as error:
                    skipped.append(dict(path=str(path), reason=str(error)))
        return result[:10], skipped

    def unchanged(self, current, baseline):
        for path, sha in self.inputs.items():
            self.regular(path)
            require(hashlib.sha256(path.read_bytes()).hexdigest() == sha, 'Manifest or retention input changed')
        require(self.snapshot(current) == baseline, 'Runtime changed during cleanup')

    def execute(self, apply=False):
        os.umask(0o077)
        self.audit.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.regular(self.audit, directory=True)
        self.audit.chmod(0o700)
        folder = self.audit / (datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
        folder.mkdir(mode=0o700)
        result = dict(startedAt=datetime.now(timezone.utc).isoformat(), apply=apply, status='refused', removed=[], auditDirectory=str(folder))
        try:
            with ExitStack() as stack:
                for path in (self.deploy_lock, self.front / '.release.lock'):
                    self.regular(path)
                    lock = stack.enter_context(path.open('a'))
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                current = self.retained()
                baseline = self.snapshot(current)
                candidates, skipped = self.candidates(self.references())
                plan = dict(retained=[str(p) for p in self.kept], candidates=candidates, skipped=skipped)
                atomic_json(folder / 'plan.json', plan)
                result.update(candidateCount=len(candidates), skipped=skipped, beforeAvailableBytes=shutil.disk_usage(self.root).free, runtime=baseline)
                self.unchanged(current, baseline)
                if apply:
                    require(shutil.rmtree.avoids_symlink_attacks, 'Host does not support safe directory removal')
                    for item in candidates:
                        path = Path(item['path'])
                        self.unchanged(current, baseline)
                        require(path not in self.kept and not self.referenced(path, self.references()), 'Candidate acquired a reference')
                        require(self.tree_state(path) == item['state'], 'Candidate changed after planning')
                        self.verify(item['kind'], item['record'])
                        result['deleting'] = str(path)
                        atomic_json(folder / 'result.json', result)
                        # No chmod: native packages may share immutable hardlinks.
                        shutil.rmtree(path)
                        self.inputs.pop(path / ('frontend-release.json' if item['kind'] == 'frontend' else 'native-release.json'), None)
                        result['removed'].append(str(path))
                        result.pop('deleting', None)
                        atomic_json(folder / 'result.json', result)
                for path, (kind, info) in self.kept.items():
                    self.verify(kind, info, path)
                self.unchanged(current, baseline)
                result.update(status='completed' if apply else 'dry-run', keptPackagesVerified=len(self.kept), afterAvailableBytes=shutil.disk_usage(self.root).free)
        except BlockingIOError:
            result.update(status='busy', reason='Deployment or frontend release lock is held')
        except Exception as error:
            result['reason'] = str(error)
        result['finishedAt'] = datetime.now(timezone.utc).isoformat()
        atomic_json(folder / 'result.json', result)
        atomic_json(self.audit / 'latest.json', result)
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Delete eligible packages; default is dry-run')
    args = parser.parse_args()
    require(os.geteuid() == 0, 'Run as root to inspect all runtime references')
    result = Cleaner().execute(args.apply)
    summary = json.dumps({k: result[k] for k in ('status', 'auditDirectory', 'removed')})
    print(summary)
    subprocess.run(['logger', '-t', 'qgroup-release-cleanup', summary], check=False)
    return 0 if result['status'] in ('completed', 'dry-run', 'busy') else 1


if __name__ == '__main__':
    raise SystemExit(main())
