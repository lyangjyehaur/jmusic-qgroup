import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

DEPLOY = Path(__file__).resolve().parents[1] / 'deploy'
sys.path.insert(0, str(DEPLOY))
import native_release as release
import native_deploy as deploy


class NativeReleaseTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.artifact = self.root / 'artifact'
        for name in [release.ENTRY['web'], 'runtime/bin/node', 'node_modules/better-sqlite3/package.json', 'node_modules/sharp/package.json']:
            path = self.artifact / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('fixture')
        (self.artifact / 'runtime/bin/node').chmod(0o755)
        release.atomic_json(self.artifact / 'release-source.json', dict(version=1, source='origin-main', commit='a' * 40, tree='b' * 40), 0o644)
        self.sha = release.seal(self.artifact, 'web', 'a' * 40, 'b' * 40, {'kind': 'native-build'})

    def test_changed_executable_or_extra_file_cannot_be_installed(self):
        (self.artifact / release.ENTRY['web']).write_text('changed')
        with self.assertRaisesRegex(ValueError, 'inventory'):
            release.install(self.artifact, self.sha, 'web', self.root / 'managed')
        self.assertFalse((self.root / 'managed').exists())

    def test_wrong_service_and_manifest_pin_are_rejected(self):
        for service, sha in [('bot', self.sha), ('web', '0' * 64)]:
            with self.assertRaises(ValueError):
                release.verify(self.artifact, sha, service)

    def test_external_symlink_is_rejected_before_packaging(self):
        (self.artifact / 'node_modules/escape').symlink_to(self.root)
        with self.assertRaisesRegex(ValueError, 'escapes'):
            release.inventory(self.artifact)

    def test_mode_tampering_is_detected(self):
        (self.artifact / release.ENTRY['web']).chmod(0o666)
        with self.assertRaisesRegex(ValueError, 'inventory'):
            release.verify(self.artifact, self.sha, 'web')

    def test_install_keeps_old_release_and_detects_existing_tamper(self):
        managed = self.root / 'managed'
        result = release.install(self.artifact, self.sha, 'web', managed)
        self.assertFalse((managed / 'web/current').exists())
        (Path(result['release']) / release.ENTRY['web']).write_text('tampered')
        with self.assertRaisesRegex(ValueError, 'inventory'):
            release.install(self.artifact, self.sha, 'web', managed)

    def test_build_source_must_match_pinned_manifest(self):
        release.atomic_json(self.artifact / 'release-source.json', dict(version=1, source='origin-main', commit='c' * 40, tree='b' * 40), 0o644)
        m = json.loads((self.artifact / release.MANIFEST).read_text())
        m['files'] = release.inventory(self.artifact)
        release.atomic_json(self.artifact / release.MANIFEST, m, 0o644)
        with self.assertRaisesRegex(ValueError, 'build source'):
            release.verify(self.artifact, release.digest(self.artifact / release.MANIFEST), 'web')

    def test_environment_preserves_literal_shell_characters(self):
        raw = deploy.environment_bytes({'TOKEN': '$(touch /tmp/never) `x` $HOME "quoted" \\ end'})
        self.assertIn(b'$(touch /tmp/never) `x` $HOME', raw)
        self.assertIn(b'\\"quoted\\"', raw)
        self.assertIn(b'\\\\ end', raw)
        with self.assertRaises(ValueError):
            deploy.environment_bytes({'TOKEN': 'secret\nINJECT=1'})

    def test_changed_npm_policy_is_rejected_before_dependency_install(self):
        (self.artifact / 'runtime/bin/npm').write_text('fixture')
        with patch.object(release, 'approved', return_value='b' * 40), patch.object(release.platform, 'system', return_value='Linux'), patch.object(release.platform, 'machine', return_value='x86_64'), patch.object(release.shutil, 'which', return_value='/usr/bin/tool'), patch.object(release, 'run', side_effect=[release.NODE_VERSION, '11.19.0']):
            with self.assertRaisesRegex(ValueError, 'pinned npm'):
                release.build('a' * 40, 'web', self.artifact / 'runtime/bin/node', self.root / 'cache', self.root / 'new')
        self.assertFalse((self.root / 'cache').exists())
        self.assertFalse((self.root / 'new').exists())

    def test_stop_guard_blocks_another_runtime_while_pid_remains(self):
        with patch.object(deploy, 'state', return_value={'mainPID': 12, 'activeState': 'failed'}):
            with self.assertRaisesRegex(RuntimeError, 'second process'):
                deploy.stopped('bot')

    def test_database_proof_preserves_terminal_states_and_settings(self):
        path = self.root / 'fixture.sqlite3'
        with sqlite3.connect(path) as db:
            db.executescript("CREATE TABLE rebuild_schema(version INTEGER);INSERT INTO rebuild_schema VALUES(19);CREATE TABLE bot_settings(id INTEGER,config_json TEXT);INSERT INTO bot_settings VALUES(1,'{}');CREATE TABLE bot_settings_history(id INTEGER);CREATE TABLE site_settings(id INTEGER,value TEXT);CREATE TABLE bot_outbox(id INTEGER,status TEXT);INSERT INTO bot_outbox VALUES(1,'sent'),(2,'pending'),(3,'skipped');")
        proof = deploy.database_state(path)
        self.assertEqual(proof['schema'], 19)
        self.assertEqual(proof['terminalOutbox'], [(1, 'sent'), (3, 'skipped')])
        with sqlite3.connect(path) as db:
            db.execute("UPDATE bot_settings SET config_json='changed'")
        self.assertNotEqual(proof['settingsSha256'], deploy.database_state(path)['settingsSha256'])

    def test_failed_stop_never_starts_retained_docker_bot(self):
        old = {'schema': {'after': 19}, 'services': {s: {'imageId': 'image-' + s} for s in deploy.SERVICES}, 'frontend': {'release': 'same'}}
        current = dict(old, dataDirectory=str(self.root), backupDirectory=str(self.root))
        preserve = self.root / 'preserve'
        preserve.mkdir()
        release.atomic_json(preserve / 'release-manifest.before.json', old)
        release.atomic_json(preserve / 'retained-containers.json', {s: {'containerId': s} for s in deploy.SERVICES})
        manifest = self.root / 'runtime.json'
        release.atomic_json(manifest, current)
        calls = []
        def command(args, **kwargs):
            calls.append(args)
            if args[:2] == ['docker', 'inspect']:
                return json.dumps([{'Image': 'image-' + args[2], 'State': {'Running': False}}])
            return ''
        from types import SimpleNamespace
        with patch.object(deploy, 'MANIFEST', manifest), patch.object(deploy, 'database_state', return_value={'schema': 19}), patch.object(deploy, 'backup'), patch.object(deploy, 'command', side_effect=command), patch.object(deploy, 'stopped', side_effect=RuntimeError('still running')):
            with self.assertRaisesRegex(RuntimeError, 'still running'):
                deploy.rollback(SimpleNamespace(preservation_directory=str(preserve)))
        self.assertFalse(any(args[:2] == ['docker', 'start'] for args in calls))


if __name__ == '__main__':
    unittest.main()
