import copy
from dataclasses import replace
import hashlib
import hmac
from http.client import HTTPConnection
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from uuid import uuid4
from deploy.qq_group_name_reminder import API, Config, Failure, Group, Reminder, ScopedWebhookInbox, WebhookServer
from tests.test_qq_group_name_reminder import event, dt

A, B = 'g_' + 'a' * 32, 'g_' + 'b' * 32
KEY_A, KEY_B = 'unit_service_a_' + 'a' * 40, 'unit_service_b_' + 'b' * 40
SECRET_A, SECRET_B = '1' * 64, '2' * 64
GROUP_A, GROUP_B = Group(222, 'A群', 'A群', A, KEY_A, SECRET_A), Group(333, 'B群', 'B群', B, KEY_B, SECRET_B)
CONFIG = Config('https://example.invalid/api/public/v2', '', 'http://127.0.0.1:3001/', 'PRIVATE_OB', 111, (GROUP_A, GROUP_B), version=2)
NOW = dt('2026-12-01T10:00:00+08:00')


def source(group, **overrides):
    return {'api_version': 2, 'group_id': group, 'snapshot': 'a' * 64, 'events': [event(group_id=group, location='A地點' if group == A else 'B地點')], **overrides}


class ScopedSources(unittest.TestCase):
    def test_each_request_uses_only_its_group_path_and_credential_without_pagination(self):
        api, calls = API(CONFIG), []
        def request(url, token, **_):
            calls.append((url, token))
            return source(A if token == KEY_A else B)
        api.request = request
        self.assertEqual(api.events(GROUP_A)[0]['group_id'], A)
        self.assertEqual(api.events(GROUP_B)[0]['group_id'], B)
        self.assertEqual(calls, [(CONFIG.api_url + '/groups/' + A + '/group-name/events', KEY_A), (CONFIG.api_url + '/groups/' + B + '/group-name/events', KEY_B)])
        with self.assertRaises(Failure):
            api.events()
        with self.assertRaises(Failure):
            api.events(replace(GROUP_A, source_group_id=B))
        self.assertNotIn(KEY_A, repr(GROUP_A))
        self.assertNotIn(SECRET_A, repr(GROUP_A))

    def test_rejects_foreign_or_mixed_groups_legacy_versions_extra_private_fields_and_incomplete_data(self):
        api = API(CONFIG)
        cases = [source(B), source(A, api_version=1), source(A, snapshot='bad'), source(A, events=[event(group_id=B)]), source(A, events=[{**event(group_id=A), 'title': 'PRIVATE'}]), source(A, events=[event(group_id=A), event(group_id=A)]), source(A, events=[event(group_id=A, bot_enabled=False)]), source(A, events=[event(group_id=A, bot_enabled=1)]), source(A, events=[event(group_id=A, lifecycle='invalid')]), source(A, events=[event(group_id=A, status='invalid')]), source(A, events=[event(group_id=A, ends_at='broken')]), {**source(A), 'next_offset': 1}]
        for page in cases:
            api.request = lambda *_args, **_kwargs: page
            with self.subTest(page=page), self.assertRaises(Failure):
                api.events(GROUP_A)


class ScopedConfig(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'config.json'
        self.raw = {'version': 2, 'api_url': CONFIG.api_url, 'onebot_url': CONFIG.onebot_url, 'onebot_token': 'TEST', 'account_id': 111, 'groups': [dict(group_id=g.group_id, source_group_id=g.source_group_id, api_key=g.api_key, webhook_secret=g.webhook_secret, base_name=g.base_name) for g in CONFIG.groups], 'webhook_port': 3002}

    def tearDown(self):
        self.temp.cleanup()

    def load(self, raw):
        self.path.write_text(json.dumps(raw)); self.path.chmod(0o600)
        return Config.load(self.path)

    def test_requires_explicit_version_and_no_shared_fallback_with_unique_source_and_qq_destination(self):
        self.assertEqual(self.load(self.raw).groups, CONFIG.groups)
        cases = [{**self.raw, 'api_key': KEY_A}, {**self.raw, 'webhook_secret': SECRET_A}, {**self.raw, 'version': 1}, {**self.raw, 'api_url': 'https://example.invalid/api/public/v1'}, {**self.raw, 'version': True}]
        for field, value in [('source_group_id', B), ('group_id', 333), ('api_key', 'short'), ('source_group_id', 'qq_group_openid'), ('webhook_secret', 'short'), ('webhook_secret', SECRET_B)]:
            raw = copy.deepcopy(self.raw); raw['groups'][0][field] = value; cases.append(raw)
        for raw in cases:
            with self.subTest(raw=raw), self.assertRaises(Failure):
                self.load(raw)


class FakeScopedAPI:
    def __init__(self):
        self.sources = {A: source(A)['events'], B: source(B)['events']}
        self.current = {222: 'A群', 333: 'B群', 999: 'Unmanaged'}
        self.reads, self.writes, self.fail_source, self.fail_after = [], [], set(), set()

    def events(self, group):
        self.reads.append(group.source_group_id)
        if group.source_group_id in self.fail_source:
            raise Failure('request_failed')
        return self.sources[group.source_group_id]

    def onebot(self, action, params=None):
        if action == 'get_login_info': return {'user_id': 111}
        if action == 'get_status': return {'online': True, 'good': True}
        if action == 'get_group_list': return [{'group_id': k, 'group_name': v} for k, v in self.current.items()]
        if action == 'set_group_name':
            self.writes.append(params)
            self.current[params['group_id']] = params['group_name']
            if params['group_id'] in self.fail_after: raise Failure('request_failed')
            return None
        raise AssertionError(action)


class ScopedReconciliation(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.api = FakeScopedAPI()
        self.worker = self.make()

    def make(self, config=CONFIG):
        return Reminder(config, self.root, self.api, lambda *_args, **_kwargs: None)

    def tearDown(self):
        self.worker.close(); self.temp.cleanup()

    def test_names_and_ownership_are_independent_and_unconfigured_qq_is_never_written(self):
        self.worker.cycle(NOW)
        self.assertEqual(self.api.writes, [{'group_id': 222, 'group_name': '今14:00@A地點｜A群'}, {'group_id': 333, 'group_name': '今14:00@B地點｜B群'}])
        self.assertEqual(set(self.worker.state['groups']), {A, B})
        self.assertEqual(self.worker.state['groups'][A]['group_id'], 222)
        self.worker.cycle(NOW)
        self.assertEqual(len(self.api.writes), 2)
        self.assertEqual(self.worker.state_path.name, 'scoped-state.json')
        self.assertEqual(self.worker.state_path.stat().st_mode & 0o777, 0o600)

    def test_one_source_failure_does_not_rename_it_or_block_the_other_source(self):
        self.api.fail_source.add(A)
        result = self.worker.cycle(NOW)
        self.assertEqual([g['status'] for g in result['groups']], ['failed', 'renamed'])
        self.assertEqual([p['group_id'] for p in self.api.writes], [333])
        self.assertEqual(self.api.current[222], 'A群')
        self.assertNotIn(A, self.worker.state['groups'])

    def test_webhook_subset_reads_and_changes_only_its_bound_destination(self):
        result = self.worker.cycle(NOW, source_groups=(A,))
        self.assertEqual(self.api.reads, [A]); self.assertEqual([p['group_id'] for p in self.api.writes], [222])
        self.assertEqual([g['source_group_id'] for g in result['groups']], [A]); self.assertNotIn(B, self.worker.state['groups'])
        with self.assertRaises(Failure): self.worker.cycle(NOW, source_groups=('unknown',))

    def test_manual_pause_and_explicit_resume_do_not_change_other_group_ownership(self):
        self.worker.cycle(NOW); self.api.current[222] = 'Manual'
        self.api.sources[B] = []
        result = self.worker.cycle(NOW)
        self.assertEqual([g['status'] for g in result['groups']], ['paused', 'renamed'])
        self.assertEqual(self.api.current[222], 'Manual'); self.assertEqual(self.api.current[333], 'B群')
        before = copy.deepcopy(self.worker.state['groups'][B]); self.worker.cycle(NOW, resume=222, source_groups=(A,))
        self.assertEqual(self.worker.state['groups'][B], before)

    def test_unknown_rename_is_read_back_after_restart_and_latest_plan_wins(self):
        self.api.fail_after.add(222); self.worker.cycle(NOW); self.worker.close(); self.worker = self.make()
        self.api.fail_after.clear(); self.api.sources[A] = []
        self.worker.cycle(NOW)
        self.assertEqual([p['group_name'] for p in self.api.writes if p['group_id'] == 222], ['今14:00@A地點｜A群', 'A群'])
        self.assertNotIn('pending_name', self.worker.state['groups'][A])

    def test_refuses_source_destination_account_or_origin_rebinding_and_preserves_old_files(self):
        legacy = self.root / 'state.json'; legacy.write_text('LEGACY PRIVATE STATE'); legacy.chmod(0o600)
        self.worker.cycle(NOW); self.worker.close()
        for config in [replace(CONFIG, groups=(replace(GROUP_A, group_id=444), GROUP_B)), replace(CONFIG, groups=(replace(GROUP_A, source_group_id='g_'+'c'*32), GROUP_B)), replace(CONFIG, account_id=112), replace(CONFIG, api_url='https://different.invalid/api/public/v2')]:
            with self.subTest(config=config), self.assertRaises(Failure): self.make(config)
        self.worker = self.make(); self.assertEqual(legacy.read_text(), 'LEGACY PRIVATE STATE')

    def test_dry_run_preserves_ownership_and_pending_without_external_writes(self):
        before = copy.deepcopy(self.worker.state); self.worker.cycle(NOW, dry_run=True)
        self.assertEqual(self.worker.state, before); self.assertEqual(self.api.writes, []); self.assertFalse(self.worker.state_path.exists())


class ScopedWebhooks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.root = Path(self.temp.name)
        self.wake = threading.Event(); self.inbox = ScopedWebhookInbox(self.root, self.wake, lambda *_args, **_kwargs: None, CONFIG)
        self.server = WebhookServer(('127.0.0.1', 0), self.inbox.secrets, ('127.0.0.1',), self.inbox)
        self.thread = threading.Thread(target=self.server.serve_forever); self.thread.start()

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join(); self.temp.cleanup()

    def request(self, group=A, identity=None, secret=SECRET_A, body=None):
        body = body if body is not None else json.dumps({'version': 2, 'groupId': group, 'id': identity or str(uuid4())})
        timestamp = str(int(time.time()))
        signature = hmac.new(secret.encode(), (timestamp+'\n'+body).encode(), hashlib.sha256).hexdigest()
        conn = HTTPConnection('127.0.0.1', self.server.server_port, timeout=4)
        try:
            conn.request('POST', '/activity-changed', body.encode(), {'Content-Type': 'application/json', 'X-Reminder-Timestamp': timestamp, 'X-Reminder-Signature': signature})
            response = conn.getresponse(); ack = response.getheader('X-Reminder-Ack'); response.read()
            return response.status, ack, body, timestamp
        finally: conn.close()

    def test_per_group_secret_authenticated_ack_dedupe_and_pending_survive_restart(self):
        identity = str(uuid4()); status, ack, body, timestamp = self.request(identity=identity)
        self.assertEqual(status, 202); self.assertEqual(ack, hmac.new(SECRET_A.encode(), ('ack\n'+timestamp+'\n'+body).encode(), hashlib.sha256).hexdigest())
        self.assertEqual(self.request(B, identity, SECRET_B)[0], 202)
        restored = ScopedWebhookInbox(self.root, self.wake, lambda *_args, **_kwargs: None, CONFIG)
        self.assertEqual(restored.pending(), {A: identity, B: identity})
        restored.complete(restored.pending(), (A,)); self.assertEqual(restored.pending(), {B: identity})
        self.assertFalse(restored.accept(A, identity)); self.assertEqual(restored.path.stat().st_mode & 0o777, 0o600)

    def test_old_completion_cannot_erase_new_signal_and_other_group_failure_retains_pending(self):
        self.request(); first = self.inbox.pending(); self.request(); latest = self.inbox.pending(); self.request(B, secret=SECRET_B)
        self.inbox.complete(first, (A,)); self.assertEqual(self.inbox.pending()[A], latest[A]); self.assertIn(B, self.inbox.pending())
        self.inbox.complete(self.inbox.pending(), (A,)); self.assertEqual(set(self.inbox.pending()), {B})

    def test_wrong_group_secret_unknown_group_legacy_commands_and_duplicate_keys_never_wake(self):
        self.assertEqual(self.request(B)[0], 401)
        self.assertEqual(self.request('g_'+'c'*32)[0], 401)
        cases = [json.dumps({'version': 1, 'id': str(uuid4())}), json.dumps({'version': 2, 'groupId': A, 'id': str(uuid4()), 'name': 'command'}), '{"version":2,"version":2,"groupId":"'+A+'","id":"'+str(uuid4())+'"}', '[]']
        for body in cases: self.assertEqual(self.request(body=body)[0], 400)
        self.assertFalse(self.wake.is_set()); self.assertEqual(self.inbox.pending(), {})

    def test_failed_storage_is_not_acknowledged_or_applied_and_legacy_file_is_never_adopted(self):
        old = self.root/'webhook-state.json'; old.write_text('LEGACY'); old.chmod(0o600)
        with patch('deploy.qq_group_name_reminder.write_json', side_effect=OSError('disk')): self.assertEqual(self.request()[0], 503)
        self.assertEqual(self.inbox.pending(), {}); self.assertFalse(self.wake.is_set()); self.assertEqual(old.read_text(), 'LEGACY')


if __name__ == '__main__': unittest.main()
