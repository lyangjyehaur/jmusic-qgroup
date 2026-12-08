import copy
import errno
import fcntl
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deploy'))
import release_cleanup as cleanup
import native_release as native
import frontend_release as frontend


class ReleaseCleanupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.cleaner = cleanup.Cleaner(self.root, now=time.time() + 15 * 86400)
        for path in (self.cleaner.native / 'releases', self.cleaner.front / 'releases', self.cleaner.evidence, self.cleaner.policy.parent, self.cleaner.manifest.parent, self.cleaner.deploy_lock.parent):
            path.mkdir(parents=True, exist_ok=True)
        self.cleaner.deploy_lock.touch()
        (self.cleaner.front / '.release.lock').touch()
        self.current = dict(manager='systemd', schema={'after': 19}, services={'web': self.native('web', 'a'), 'bot': self.native('bot', 'b')}, frontend=self.front('c', 'a'))
        rollback = dict(schema=19, services={'web': self.native('web', 'd'), 'bot': self.native('bot', 'e')}, frontend=self.front('f', 'd'))
        old = dict(manager='systemd', schema={'after': 19}, services=rollback['services'], frontend=rollback['frontend'], preservationDirectory=str(self.cleaner.evidence / 'older'))
        middle = copy.deepcopy(self.current)
        middle['services']['bot'] = rollback['services']['bot']
        middle['preservationDirectory'] = str(self.cleaner.evidence / 'web')
        self.current['preservationDirectory'] = str(self.cleaner.evidence / 'bot')
        self.preserve('bot', middle, self.current)
        self.preserve('web', old, middle)
        native.atomic_json(self.cleaner.policy, dict(version=1, minimumAgeDays=14, rollback=rollback))
        native.atomic_json(self.cleaner.manifest, self.current)
        self.old_web = self.native('web', '1')
        self.old_front = self.front('2', '1')
        self.snapshot = patch.object(self.cleaner, 'snapshot', return_value={'services': 'unchanged'})
        self.snapshot.start()
        self.addCleanup(self.snapshot.stop)
        self.refs = patch.object(self.cleaner, 'references', return_value=set())
        self.refs.start()
        self.addCleanup(self.refs.stop)

    def native(self, service, char):
        folder = self.cleaner.native / 'releases' / ('fixture-' + service + char)
        for name in (native.ENTRY[service], 'runtime/bin/node', 'node_modules/better-sqlite3/package.json', 'node_modules/sharp/package.json'):
            p = folder / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text('fixture ' + char)
        (folder / 'runtime/bin/node').chmod(0o755)
        native.atomic_json(folder / 'release-source.json', dict(version=1, source='origin-main', commit=char * 40, tree='0' * 40), 0o644)
        sha = native.seal(folder, service, char * 40, '0' * 40, {'kind': 'native-build'})
        target = folder.parent / (service + '-' + char * 40 + '-' + sha[:16])
        folder.rename(target)
        return dict(release=str(target), sourceCommit=char * 40, manifestSha256=sha)

    def front(self, char, api):
        folder = self.cleaner.front / 'releases' / ('fixture-' + char)
        files = {name: b'fixture' for name in frontend.FIXED}
        build_id = '0' * 64
        files['index.html'] = f'<meta name="qgroup-build" content="{build_id}">'.encode()
        files['sw.js'] = build_id.encode()
        files['assets/page-12345678.js'] = b'export const fixture=1'
        files['assets/page-12345678.css'] = b'body{}'
        for name, data in files.items():
            p = folder / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        m = dict(version=1, source='origin-main', commit=char * 40, tree='0' * 40, apiCommit=api * 40, backendFingerprint='0' * 64, buildId=build_id, files={n: frontend.digest(b) for n, b in files.items()})
        raw = json.dumps(m).encode()
        (folder / 'frontend-release.json').write_bytes(raw)
        sha = frontend.digest(raw)
        target = folder.parent / (char * 40 + '-' + sha[:16])
        folder.rename(target)
        return dict(root=str(self.cleaner.front), release=target.name, commit=char * 40, apiCommit=api * 40, manifestSha256=sha)

    def preserve(self, name, before, after):
        p = self.cleaner.evidence / name
        p.mkdir()
        native.atomic_json(p / 'release-manifest.before.json', before)
        native.atomic_json(p / 'release-manifest.after.json', after)

    def test_apply_removes_only_obsolete_packages_and_keeps_data_and_shared_assets(self):
        protected = [self.root / 'var/lib/qgroup-unified/data/db.sqlite3', self.cleaner.front / 'assets/old-lazy.js', self.cleaner.evidence / 'transport.tar.gz', self.cleaner.evidence / 'preservation/private.env']
        for p in protected:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text('must retain')
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'completed', result)
        self.assertEqual(result['keptPackagesVerified'], 6)
        self.assertEqual(len(result['removed']), 2)
        self.assertFalse(Path(self.old_web['release']).exists())
        self.assertTrue(all(p.read_text() == 'must retain' for p in protected))
        self.assertTrue(all(p.exists() for p in self.cleaner.kept))
        self.assertEqual((self.cleaner.audit / 'latest.json').stat().st_mode & 0o777, 0o600)

    def test_dry_run_never_deletes(self):
        result = self.cleaner.execute()
        self.assertEqual(result['candidateCount'], 2)
        self.assertEqual(result['removed'], [])
        self.assertTrue(Path(self.old_web['release']).exists())

    def test_recent_installation_is_retained_even_with_old_manifest_date(self):
        self.cleaner.now = time.time() + 86400
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['candidateCount'], 0)
        self.assertTrue(Path(self.old_web['release']).exists())

    def test_mixed_web_bot_chain_preserves_each_predecessor(self):
        policy = json.loads(self.cleaner.policy.read_text())
        # Pin a different older approved combination; immediate predecessors
        # must still be found from both activations rather than only the pins.
        policy['rollback']['services']['web'] = self.native('web', '3')
        policy['rollback']['services']['bot'] = self.native('bot', '4')
        policy['rollback']['frontend'] = self.front('5', '3')
        native.atomic_json(self.cleaner.policy, policy)
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'completed', result)
        self.assertEqual(result['keptPackagesVerified'], 9)

    def test_corrupt_retained_package_refuses_all_deletion(self):
        p = Path(self.current['services']['web']['release']) / native.ENTRY['web']
        p.write_text('tampered')
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'refused')
        self.assertTrue(Path(self.old_web['release']).exists())

    def test_missing_preservation_or_schema_change_refuses_all_deletion(self):
        (self.cleaner.evidence / 'web/release-manifest.after.json').unlink()
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'refused')
        self.assertTrue(Path(self.old_web['release']).exists())
        self.current['schema']['after'] = 20
        native.atomic_json(self.cleaner.manifest, self.current)
        self.assertIn('schema', self.cleaner.execute(apply=True)['reason'])

    def test_both_publication_locks_prevent_deletion(self):
        for path in (self.cleaner.deploy_lock, self.cleaner.front / '.release.lock'):
            with path.open('a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                result = self.cleaner.execute(apply=True)
            self.assertEqual(result['status'], 'busy')
            self.assertTrue(Path(self.old_web['release']).exists())

    def test_symlink_and_unknown_or_mixed_data_directories_are_skipped(self):
        root = self.cleaner.native / 'releases'
        outside = self.root / 'private'
        outside.mkdir()
        (outside / 'data.sqlite3').write_text('retain')
        (root / 'escape').symlink_to(outside)
        unknown = root / 'unrecognized'
        unknown.mkdir()
        (unknown / 'data.sqlite3').write_text('retain')
        (Path(self.old_web['release']) / 'extra.sqlite3').write_text('retain')
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'completed', result)
        self.assertTrue((outside / 'data.sqlite3').exists())
        self.assertTrue((unknown / 'data.sqlite3').exists())
        self.assertTrue(Path(self.old_web['release']).exists())

    def test_candidate_with_new_process_or_mount_reference_is_retained(self):
        old = Path(self.old_web['release'])
        with patch.object(self.cleaner, 'references', side_effect=[set(), {old / 'runtime/bin/node'}]):
            result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'refused')
        self.assertTrue(old.exists())

    def test_runtime_manifest_change_after_plan_refuses_deletion(self):
        original = self.cleaner.candidates
        def changed(refs):
            plan = original(refs)
            self.current['unexpected'] = True
            native.atomic_json(self.cleaner.manifest, self.current)
            return plan
        with patch.object(self.cleaner, 'candidates', side_effect=changed):
            result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'refused')
        self.assertTrue(Path(self.old_web['release']).exists())

    def test_shared_hardlinks_are_removed_without_changing_kept_content_or_mode(self):
        old = Path(self.old_web['release']) / 'node_modules/sharp/package.json'
        kept = Path(self.current['services']['web']['release']) / 'node_modules/sharp/package.json'
        # Same bytes are needed for both manifests; reseal only the old package.
        old.unlink()
        os.link(kept, old)
        folder = old.parents[2]
        m = json.loads((folder / native.MANIFEST).read_text())
        m['files'] = native.inventory(folder)
        native.atomic_json(folder / native.MANIFEST, m, 0o644)
        sha = native.digest(folder / native.MANIFEST)
        new = folder.parent / ('web-' + m['commit'] + '-' + sha[:16])
        folder.rename(new)
        before = (kept.read_bytes(), kept.stat().st_mode)
        result = self.cleaner.execute(apply=True)
        self.assertEqual(result['status'], 'completed', result)
        self.assertFalse(new.exists())
        self.assertEqual((kept.read_bytes(), kept.stat().st_mode), before)

    def test_mount_and_container_reference_discovery_preserves_specific_packages(self):
        self.refs.stop()
        proc = self.root / 'proc/123'
        (proc / 'fd').mkdir(parents=True)
        old = Path(self.old_web['release'])
        (proc / 'cwd').symlink_to(old)
        (proc / 'exe').symlink_to(old / 'runtime/bin/node')
        (proc / 'fd/1').symlink_to(old / 'release-source.json')
        (proc / 'maps').write_text('1-2 r--p 0 00:00 1 ' + str(old / 'runtime/bin/node') + '\n')
        (proc / 'mountinfo').write_text('1 2 0:1 / ' + str(self.root / 'opt') + ' ro - tmpfs tmpfs ro\n2 3 0:1 ' + str(old) + ' /var/lib/runtime ro - tmpfs tmpfs ro\n')
        container = {'Mounts': [{'Source': str(self.cleaner.front)}], 'Config': {'Labels': {}}}
        with patch.object(cleanup, 'run', side_effect=['container', json.dumps([container])]):
            refs = self.cleaner.references()
        self.assertTrue(self.cleaner.referenced(old, refs))
        self.assertFalse(self.cleaner.referenced(self.cleaner.front / 'releases' / self.old_front['release'], refs))

    def test_exited_zombie_without_namespace_is_skipped_but_live_error_refuses(self):
        self.refs.stop()
        proc = self.root / 'proc/123'
        (proc / 'fd').mkdir(parents=True)
        (proc / 'status').write_text('State:\tZ (zombie)\n')
        (proc / 'maps').write_text('')
        original = Path.read_text
        def read(path, *args, **kwargs):
            if path == proc / 'mountinfo':
                raise OSError(errno.EINVAL, 'No namespace', str(path))
            return original(path, *args, **kwargs)
        with patch.object(Path, 'read_text', read), patch.object(cleanup, 'run', return_value=''):
            self.assertEqual(self.cleaner.references(), set())
            (proc / 'status').write_text('State:\tS (sleeping)\n')
            with self.assertRaisesRegex(cleanup.Refuse, 'references'):
                self.cleaner.references()

    def test_unreadable_live_process_is_never_ignored(self):
        self.refs.stop()
        proc = self.root / 'proc/123'
        (proc / 'fd').mkdir(parents=True)
        (proc / 'status').write_text('State:\tS (sleeping)\n')
        (proc / 'maps').write_text('')
        original = Path.read_text
        def read(path, *args, **kwargs):
            if path == proc / 'mountinfo':
                raise PermissionError(errno.EACCES, 'Access denied', str(path))
            return original(path, *args, **kwargs)
        with patch.object(Path, 'read_text', read):
            with self.assertRaisesRegex(cleanup.Refuse, 'references'):
                self.cleaner.references()


if __name__ == '__main__':
    unittest.main()
