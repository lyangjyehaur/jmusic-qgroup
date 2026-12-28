import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import tarfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("frontend_release", Path(__file__).resolve().parents[1] / "deploy/frontend_release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


class FrontendSourceTests(unittest.TestCase):
    def test_public_parent_directories_remain_readable_with_restrictive_deployment_umask(self):
        with tempfile.TemporaryDirectory() as tmp:
            artifact, root = Path(tmp) / 'artifact', Path(tmp) / 'public'
            artifact.mkdir()
            files = {name: b'fixture' for name in release.FIXED}
            build_id = 'd' * 64
            files['index.html'] = f'<html><meta name="qgroup-build" content="{build_id}" /></html>'.encode()
            files['sw.js'] = build_id.encode()
            files['music/sw.js'] = b'/* legacy retirement worker has no version constant */'
            files['assets/page-12345678.js'] = b'export const version=1'
            files['assets/page-12345678.css'] = b'.fixture{}'
            for name, data in files.items():
                (artifact / name).parent.mkdir(parents=True, exist_ok=True)
                (artifact / name).write_bytes(data)
            manifest = dict(version=1, source='origin-main', commit='a' * 40, tree='b' * 40, apiCommit='c' * 40, backendFingerprint='e' * 64, buildId=build_id, files={name: release.digest(data) for name, data in files.items()})
            raw = json.dumps(manifest).encode()
            (artifact / 'frontend-release.json').write_bytes(raw)
            archive = Path(tmp) / 'frontend.tar.gz'
            archive_sha = release.pack(artifact, archive)
            self.assertEqual(archive_sha, release.digest(archive.read_bytes()))
            extracted = Path(tmp) / 'extracted'
            with tarfile.open(archive) as transport:
                self.assertFalse(any(Path(name).name.startswith('._') for name in transport.getnames()))
                transport.extractall(extracted)
            release.verify(extracted, release.digest(raw), 'c' * 40)
            with self.assertRaises(FileExistsError):
                release.pack(artifact, archive)
            previous = os.umask(0o077)
            try:
                release.activate(artifact, root, release.digest(raw), 'c' * 40)
            finally:
                os.umask(previous)
            for directory in [root, root / 'assets', root / 'releases', (root / 'current').resolve()]:
                self.assertEqual(directory.stat().st_mode & 0o777, 0o755)
            (root / 'private-config').write_text('fixture')
            with self.assertRaisesRegex(ValueError, 'unrelated'):
                release.activate(artifact, root, release.digest(raw), 'c' * 40)

    def test_frontend_changes_keep_backend_fingerprint_but_api_shared_and_lock_changes_do_not(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "ROOT", Path(tmp)):
            root = Path(tmp)
            def git(*args):
                return subprocess.check_output(["git", "-C", tmp, *args], stderr=subprocess.DEVNULL).decode().strip()
            git("init")
            test_files = ["apps/api/src/recovery.test.ts", "apps/api/testsupport/http.test.ts", "apps/bot/src/worker.test.ts", "packages/contracts/schema.test.ts"]
            runtime_files = ["apps/api/server.ts", "apps/api/testsupport/helper.ts", "packages/contracts/schema.ts", "package-lock.json", "tools/rebuild/build-api.mjs"]
            for name in ["apps/web/ui.tsx", *test_files, *runtime_files]:
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text("baseline")
            def commit():
                git("add", ".")
                git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture")
                return git("rev-parse", "HEAD")
            baseline = release.fingerprint(commit())
            (root / "apps/web/ui.tsx").write_text("new layout")
            self.assertEqual(release.fingerprint(commit()), baseline)
            for name in test_files:
                (root / name).write_text("corrected test")
                self.assertEqual(release.fingerprint(commit()), baseline)
            for name in runtime_files:
                (root / name).write_text("new contract")
                before = release.fingerprint(git("rev-parse", "HEAD"))
                self.assertNotEqual(release.fingerprint(commit()), before)

    def test_backend_difference_stops_before_install_or_build(self):
        with patch.object(release.subprocess, "check_output", return_value="a" * 40 + "\n"), patch.object(release, "fingerprint", side_effect=["changed-api", "candidate-bot", "running-api"]), patch.object(release.subprocess, "run") as run:
            with self.assertRaisesRegex(ValueError, "API inputs changed"):
                release.build("a" * 40, "b" * 40, "/unused/frontend", "c" * 40)
            run.assert_not_called()

    def test_bot_difference_stops_before_install_or_build(self):
        with patch.object(release.subprocess, "check_output", return_value="a" * 40 + "\n"), patch.object(release, "fingerprint", side_effect=["api", "changed-bot", "api", "running-bot"]), patch.object(release.subprocess, "run") as run:
            with self.assertRaisesRegex(ValueError, "Bot inputs changed"):
                release.build("a" * 40, "b" * 40, "/unused/frontend", "c" * 40)
            run.assert_not_called()

    def test_separate_versions_preserve_shared_inputs_and_cross_service_imports(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "ROOT", Path(tmp)):
            root = Path(tmp)
            def git(*args):
                return subprocess.check_output(["git", "-C", tmp, *args], stderr=subprocess.DEVNULL).decode().strip()
            def commit():
                git('add', '.')
                git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture')
                return git('rev-parse', 'HEAD')
            git('init')
            sources = {'apps/api/server.ts': "import type {Shared} from '../bot/shared';",
                       'apps/bot/shared.ts': "export {Shared} from './dependency.js';",
                       'apps/bot/dependency.ts': 'export type Shared = string;',
                       'apps/bot/live.ts': 'original bot', 'packages/contracts/schema.ts': 'shared contract',
                       'package-lock.json': 'lock', 'tsconfig.rebuild.json': 'compiler',
                       'tools/rebuild/build-bot-dispatch.mjs': 'builder'}
            for name, content in sources.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(content)
            api = commit()
            (root / 'apps/bot/live.ts').write_text('independent bot update')
            bot = commit()
            (root / 'apps/web').mkdir()
            (root / 'apps/web/ui.tsx').write_text('new frontend')
            candidate = commit()
            self.assertNotEqual(release.fingerprint(candidate), release.fingerprint(api))
            self.assertEqual(release.fingerprint(candidate, 'api'), release.fingerprint(api, 'api'))
            self.assertEqual(release.fingerprint(candidate, 'bot'), release.fingerprint(bot, 'bot'))
            baseline = {service: release.fingerprint(candidate, service) for service in ('api', 'bot')}
            for name in ['apps/bot/dependency.ts', 'packages/contracts/schema.ts', 'package-lock.json', 'tsconfig.rebuild.json', 'tools/rebuild/build-bot-dispatch.mjs']:
                (root / name).write_text(sources[name] + '\nchanged')
                changed = commit()
                for service in ('api', 'bot'):
                    self.assertNotEqual(release.fingerprint(changed, service), baseline[service], (service, name))
                (root / name).write_text(sources[name])
                commit()

    def test_service_metadata_and_activation_reject_a_different_running_bot(self):
        with tempfile.TemporaryDirectory() as tmp:
            artifact, root = Path(tmp) / 'artifact', Path(tmp) / 'public'
            artifact.mkdir()
            files = {name: b'fixture' for name in release.FIXED}
            build_id = 'd' * 64
            files.update({'index.html': f'<meta name="qgroup-build" content="{build_id}" />'.encode(),
                          'sw.js': build_id.encode(), 'assets/page-12345678.js': b'js', 'assets/page-12345678.css': b'css'})
            for name, data in files.items():
                (artifact / name).parent.mkdir(parents=True, exist_ok=True)
                (artifact / name).write_bytes(data)
            manifest = dict(version=1, source='origin-main', commit='a' * 40, tree='b' * 40,
                            apiCommit='c' * 40, botCommit='f' * 40, apiFingerprint='1' * 64,
                            botFingerprint='2' * 64, backendFingerprint='e' * 64, buildId=build_id,
                            files={name: release.digest(data) for name, data in files.items()})
            raw = json.dumps(manifest).encode()
            (artifact / 'frontend-release.json').write_bytes(raw)
            release.verify(artifact, release.digest(raw), 'c' * 40, 'f' * 40)
            review = dict(source='docs/releases/review.json', sha256='1' * 64,
                          evidenceSHA256='2' * 64, apiCommit='c' * 40, botCommit='f' * 40)
            for key, invalid in [('botCommit', '0' * 40), ('sha256', 'invalid'),
                                 ('source', 'docs/releases/../review.json')]:
                manifest['botCompatibilityReview'] = {**review, key: invalid}
                raw = json.dumps(manifest).encode(); (artifact / 'frontend-release.json').write_bytes(raw)
                with self.assertRaisesRegex(ValueError, 'compatibility review metadata'):
                    release.verify(artifact, release.digest(raw), 'c' * 40, 'f' * 40)
            manifest['botCompatibilityReview'] = review
            raw = json.dumps(manifest).encode(); (artifact / 'frontend-release.json').write_bytes(raw)
            release.verify(artifact, release.digest(raw), 'c' * 40, 'f' * 40)
            del manifest['botCompatibilityReview']
            raw = json.dumps(manifest).encode(); (artifact / 'frontend-release.json').write_bytes(raw)
            with self.assertRaisesRegex(ValueError, 'bot version differs'):
                release.verify(artifact, release.digest(raw), 'c' * 40, '0' * 40)
            with self.assertRaisesRegex(ValueError, 'explicit bot version'):
                release.activate(artifact, root, release.digest(raw), 'c' * 40)
            runtime = Path(tmp) / 'runtime.json'
            runtime.write_text(json.dumps({'services': {'web': {'sourceCommit': 'c' * 40}, 'bot': {'sourceCommit': '0' * 40}}}))
            with patch.object(release, 'urlopen') as urlopen:
                urlopen.return_value.__enter__.return_value.read.return_value = json.dumps({'commit': 'c' * 40, 'service': 'web'}).encode()
                with self.assertRaisesRegex(ValueError, 'Runtime manifest bot version differs'):
                    release.activate(artifact, root, release.digest(raw), 'c' * 40, 'http://127.0.0.1:8791', runtime)
            self.assertFalse(root.exists())
            receipt = release.activate(artifact, root, release.digest(raw), 'c' * 40, bot_commit='f' * 40)
            self.assertEqual(receipt['botCommit'], 'f' * 40)
            self.assertFalse(receipt['containersRestarted'])
            del manifest['botFingerprint']
            raw = json.dumps(manifest).encode()
            (artifact / 'frontend-release.json').write_bytes(raw)
            with self.assertRaisesRegex(ValueError, 'Invalid backend service metadata'):
                release.verify(artifact, release.digest(raw), 'c' * 40)

    def review_fixture(self):
        return dict(version=1, kind='reviewed-bot-compatibility', apiCommit='b' * 40,
                    botCommit='c' * 40, candidateBotFingerprint='d' * 64,
                    retainedBotFingerprint='e' * 64, evidenceSHA256='f' * 64,
                    verification=dict(schemaUnchanged=True, outboxUnchanged=True,
                                      settingsUnchanged=True, retainedBotVerified=True,
                                      externalDeliveryDisabled=True, isolatedChecksPassed=True,
                                      coreCases=1, browserCases=1, actualUICases=1))

    def test_review_reads_exact_committed_bytes_and_retains_only_pins(self):
        raw = json.dumps(self.review_fixture()).encode()
        with patch.object(release, 'git', return_value=raw) as git:
            result = release.reviewed_bot_compatibility('a' * 40, 'b' * 40, 'c' * 40,
                        'docs/releases/review.json', release.digest(raw), 'd' * 64, 'e' * 64)
        git.assert_called_once_with('show', 'a' * 40 + ':docs/releases/review.json')
        self.assertEqual(result['botCommit'], 'c' * 40)
        self.assertEqual(result['sha256'], release.digest(raw))
        self.assertNotIn('verification', result)

    def test_review_rejects_wrong_sources_digests_and_incomplete_results(self):
        changes = [('apiCommit', '0' * 40), ('botCommit', '0' * 40),
                   ('candidateBotFingerprint', '0' * 64), ('retainedBotFingerprint', '0' * 64),
                   ('evidenceSHA256', 'invalid'), ('verification', {'isolatedChecksPassed': True})]
        for field, value in changes:
            with self.subTest(field=field):
                review = self.review_fixture(); review[field] = value
                raw = json.dumps(review).encode()
                with patch.object(release, 'git', return_value=raw), self.assertRaises(ValueError):
                    release.reviewed_bot_compatibility('a' * 40, 'b' * 40, 'c' * 40,
                        'docs/releases/review.json', release.digest(raw), 'd' * 64, 'e' * 64)
        raw = json.dumps(self.review_fixture()).encode()
        with patch.object(release, 'git', return_value=raw), self.assertRaisesRegex(ValueError, 'digest differs'):
            release.reviewed_bot_compatibility('a' * 40, 'b' * 40, 'c' * 40,
                        'docs/releases/review.json', '0' * 64, 'd' * 64, 'e' * 64)

    def test_review_rejects_untracked_paths_and_missing_transport_digest(self):
        for path, sha in [('/tmp/review.json', 'f' * 64), ('docs/releases/../review.json', 'f' * 64),
                          ('artifacts/review.json', 'f' * 64), ('docs/releases/review.json', None)]:
            with self.subTest(path=path, sha=sha), patch.object(release, 'git') as git, self.assertRaises(ValueError):
                release.reviewed_bot_compatibility('a' * 40, 'b' * 40, 'c' * 40, path, sha, 'd' * 64, 'e' * 64)
            git.assert_not_called()

    def test_review_requires_exact_additive_survey_schema_proof(self):
        review = self.review_fixture()
        review['verification'].update(schemaUnchanged=False, existingSchemaUnchanged=True,
                                      schemaExtensions=['activity-plans-v1'], activityPlanningExtensionVerified=True)
        def read(document):
            raw = json.dumps(document).encode()
            with patch.object(release, 'git', return_value=raw):
                return release.reviewed_bot_compatibility('a' * 40, 'b' * 40, 'c' * 40,
                            'docs/releases/review.json', release.digest(raw), 'd' * 64, 'e' * 64)
        self.assertEqual(read(review)['botCommit'], 'c' * 40)
        for field, value in [('existingSchemaUnchanged', False),
                             ('activityPlanningExtensionVerified', False),
                             ('schemaExtensions', ['unreviewed']), ('schemaUnchanged', None)]:
            with self.subTest(field=field):
                changed = json.loads(json.dumps(review)); changed['verification'][field] = value
                with self.assertRaisesRegex(ValueError, 'incomplete'):
                    read(changed)

    def test_completed_review_allows_mixed_version_build_without_changing_actual_pins(self):
        raw = json.dumps(self.review_fixture()).encode()
        with tempfile.TemporaryDirectory() as output, patch.object(release.subprocess, 'check_output', return_value='a' * 40 + '\n'), \
                patch.object(release, 'fingerprint', side_effect=['api', 'd' * 64, 'api', 'e' * 64]), \
                patch.object(release, 'git', return_value=raw), patch.object(release.subprocess, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'new absolute output directory'):
                release.build('a' * 40, 'b' * 40, output, 'c' * 40,
                              'docs/releases/review.json', release.digest(raw))
            run.assert_not_called()

    def test_failed_main_source_check_stops_before_install_or_build(self):
        with patch.object(release.subprocess, "check_output", side_effect=subprocess.CalledProcessError(1, "source check")), patch.object(release.subprocess, "run") as run:
            with self.assertRaises(subprocess.CalledProcessError):
                release.build("a" * 40, "b" * 40, "/unused/frontend", "c" * 40)
            run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
