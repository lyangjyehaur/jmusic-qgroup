import importlib.util
import json
import os
import sqlite3
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer

spec = importlib.util.spec_from_file_location('membership_observer', Path(__file__).parents[1] / 'deploy/qq_group_membership_observer.py')
observer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(observer)


class ObservationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.store = observer.Store(self.directory)
        self.config = {'account_id': '42', 'groups': ['100'], 'incoming_token': 'i'*32,
                       'onebot_token': 's'*32, 'onebot_url': 'http://127.0.0.1:1',
                       'bind_host': '127.0.0.1', 'port': 0, 'allowed_sources': ['127.0.0.1']}
        self.notice = {'self_id': 42, 'group_id': 100, 'post_type': 'notice', 'notice_type': 'group_decrease',
                       'sub_type': 'leave', 'time': 1234, 'user_id': 1111111111, 'operator_id': 1111111111}

    def tearDown(self):
        self.store.close()
        self.temporary.cleanup()

    def rows(self):
        return self.store.db.execute('SELECT kind,subtype,user_ref,details FROM events').fetchall()

    def test_leave_kick_rejoin_are_distinct_and_durable(self):
        for change in [{}, {'sub_type': 'kick'}, {'notice_type': 'group_increase', 'sub_type': 'approve'}]:
            self.assertEqual(self.store.ingest({**self.notice, **change}, self.config), 'membership')
        self.assertEqual(len(self.rows()), 3)
        self.store.close()
        self.store = observer.Store(self.directory)
        self.assertEqual(len(self.rows()), 3)

    def test_duplicate_notice_does_not_replay(self):
        self.assertEqual(self.store.ingest(self.notice, self.config), 'membership')
        self.assertEqual(self.store.ingest(self.notice, self.config), 'duplicate')
        self.assertEqual(len(self.rows()), 1)

    def test_optional_relay_retains_hash_only_and_deduplicates_notices(self):
        import hashlib
        self.config['relay'] = {'url': 'http://127.0.0.1:1/api/v2/internal/group-access/sync', 'token': 'r'*32}
        code = 'A'*32
        message = {'self_id': 42, 'group_id': 100, 'post_type': 'message', 'user_id': 1111111111, 'time': 1234, 'raw_message': '綁定 '+code}
        self.store.ingest(message, self.config)
        self.store.ingest(message, self.config)
        self.store.ingest({**message, 'raw_message': '  绑定 '+code+'  '}, self.config)
        self.store.ingest({**message, 'group_id': 101}, self.config)
        self.store.ingest({**message, 'raw_message': 'unrelated private text'}, self.config)
        self.store.ingest(self.notice, self.config)
        self.store.ingest(self.notice, self.config)
        rows = self.store.db.execute('SELECT sequence,payload FROM relay_queue ORDER BY sequence').fetchall()
        self.assertEqual(len(rows), 2)
        self.assertEqual([row[0] for row in rows], [1, 2])
        event = json.loads(rows[0][1])
        self.assertEqual(event['codeHash'], hashlib.sha256(code.encode()).hexdigest())
        self.assertEqual(event['qqTail'], '1111')
        self.assertEqual(json.loads(rows[1][1])['kind'], 'leave')
        self.store.db.commit()
        raw = (self.directory/'observations.sqlite3').read_bytes()
        for secret in [code.encode(), b'1111111111', b'unrelated private text', b'r'*32]:
            self.assertNotIn(secret, raw)

    def test_relay_survives_restart_and_lost_ack_without_losing_sequence(self):
        received = []
        class Receiver(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_POST(self):
                event = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                received.append(event)
                body = json.dumps({'sequence': event['sequence'], 'duplicate': len(received)>1}).encode()
                self.send_response(503 if len(received)==1 else 200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        server = HTTPServer(('127.0.0.1', 0), Receiver)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        self.config['relay'] = {'url': 'http://127.0.0.1:'+str(server.server_port)+'/api/v2/internal/group-access/sync', 'token': 'r'*32}
        try:
            with self.store.lock, self.store.db:
                self.store.enqueue({'kind':'heartbeat','eventAt':observer.stamp(),'groupRef':self.store.reference('100'),'online':True})
            self.assertFalse(observer.deliver_one(self.config, self.store))
            self.store.close()
            self.store = observer.Store(self.directory)
            self.assertTrue(observer.deliver_one(self.config, self.store))
            self.assertEqual(received[0], received[1])
            self.assertEqual(self.store.db.execute('SELECT count(*) FROM relay_queue').fetchone()[0], 0)
            with self.store.lock, self.store.db:
                self.store.enqueue({'kind':'heartbeat','eventAt':observer.stamp(),'groupRef':self.store.reference('100'),'online':True})
            self.assertEqual(self.store.db.execute('SELECT sequence FROM relay_queue').fetchone()[0], received[0]['sequence']+1)
        finally:
            server.shutdown()
            server.server_close()
            worker.join()

    def test_relay_disabled_keeps_the_existing_passive_behavior(self):
        self.store.ingest(self.notice, self.config)
        self.store.ingest({'self_id':42,'group_id':100,'post_type':'message','user_id':111,'time':1234,'raw_message':'綁定 '+'A'*32}, self.config)
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM relay_queue').fetchone()[0], 0)

    def test_other_group_or_account_cannot_write_membership(self):
        for change in [{'group_id': 101}, {'self_id': 43}, {'self_id': True}]:
            self.store.ingest({**self.notice, **change}, self.config)
        self.assertEqual(self.rows(), [])

    def test_message_body_and_raw_identifiers_are_not_stored(self):
        self.store.ingest(self.notice, self.config)
        self.store.ingest({'self_id': 42, 'group_id': 100, 'post_type': 'message',
                           'message': 'PRIVATE_MESSAGE_SECRET', 'sender': {'nickname': 'PRIVATE_NAME'}}, self.config)
        self.store.write_status()
        self.store.db.commit()
        raw = b''.join(p.read_bytes() for p in self.directory.iterdir() if p.is_file())
        for secret in [b'1111111111', b'PRIVATE_MESSAGE_SECRET', b'PRIVATE_NAME', b'i'*32, b's'*32]:
            self.assertNotIn(secret, raw)

    def test_empty_or_failed_refresh_cannot_remove_cached_members(self):
        self.store.roster('100', {'42', '111'}, 'observed_nonempty', 2, 'observed_nonempty')
        self.store.roster('100', None, 'api_error', 0, 'unexpected_empty')
        self.assertEqual(len(self.rows()), 1)
        self.store.write_status()
        status = json.loads((self.directory / 'status.json').read_text())
        self.assertEqual(status['groups'][0]['cached_count'], 2)
        self.assertEqual(status['groups'][0]['forced_outcome'], 'unexpected_empty')
        self.assertFalse(status['access_control_enabled'])

    def test_changed_roster_keeps_only_pseudonymous_delta(self):
        self.store.roster('100', {'42', '111'}, 'observed_nonempty', None, 'api_error')
        self.store.roster('100', {'42', '222'}, 'observed_nonempty', None, 'api_error')
        details = json.loads(self.rows()[1][3])
        self.assertEqual(details['removed'], [self.store.reference('111')])
        self.assertEqual(details['added'], [self.store.reference('222')])
        self.assertFalse(details['authoritative'])

    def test_roster_rejects_duplicates_missing_self_and_boolean_ids(self):
        for data, expected in [([], 'unexpected_empty'), ([{'user_id': 42}, {'user_id': 42}], 'invalid_members'),
                               ([{'user_id': 43}], 'missing_observer_account'), ([{'user_id': True}], 'invalid_members')]:
            result = observer.roster_result({'status': 'ok', 'retcode': 0, 'data': data}, '42')
            self.assertIsNone(result[0])
            self.assertEqual(result[2], expected)

    def test_receipt_preserves_health_and_release_status(self):
        self.store.write_status(runtime_online=True, source_commit='a'*40)
        self.store.ingest(self.notice, self.config)
        self.store.write_status(last_receipt='membership')
        status = json.loads((self.directory / 'status.json').read_text())
        self.assertTrue(status['runtime_online'])
        self.assertEqual(status['source_commit'], 'a'*40)

    def test_authoritative_roster_requires_matching_fresh_group_counts(self):
        members = {'42', '111'}
        info = {'status': 'ok', 'retcode': 0, 'data': {'group_id': 100, 'member_count': 2}}
        self.assertEqual(observer.complete_roster_result(members, members, info, info, '100'), (2, 'verified_complete'))
        for change in [{'group_id': 101}, {'member_count': True}, {'member_count': '2'}, {'member_count': 0}, {'member_count': 10001}]:
            invalid = {**info, 'data': {**info['data'], **change}}
            self.assertEqual(observer.complete_roster_result(members, members, info, invalid, '100')[1], 'group_count_unverified')
        changed = {**info, 'data': {**info['data'], 'member_count': 3}}
        self.assertEqual(observer.complete_roster_result(members, members, info, changed, '100')[1], 'group_count_changed')
        self.assertEqual(observer.complete_roster_result(members, members, changed, changed, '100'), (3, 'member_count_mismatch'))
        self.assertEqual(observer.complete_roster_result(members, {'42', '222'}, info, info, '100')[1], 'member_lists_differ')
        self.assertEqual(observer.complete_roster_result(members, None, info, info, '100')[1], 'member_list_unverified')
        self.assertEqual(observer.complete_roster_result(members, members, info, {**info, 'retcode': False}, '100')[1], 'group_count_unverified')

    def test_partial_rosters_cannot_enqueue_authoritative_snapshot(self):
        self.config.update(poll_seconds=0, relay={'url': 'http://127.0.0.1:1/api/v2/internal/group-access/sync',
            'token': 'r'*32, 'authoritative_roster': True})
        original_write = self.store.write_status
        for expected_count, expected_outcome in [(3, 'member_count_mismatch'), (2, 'verified_complete')]:
            with self.subTest(expected_count=expected_count):
                stopped = threading.Event()
                calls = []
                def read(action, params=None):
                    calls.append((action, params))
                    data = {'user_id': 42} if action == 'get_login_info' else {'online': True} if action == 'get_status' else [{'user_id': 42}, {'user_id': 111}] if action == 'get_group_member_list' else {'group_id': 100, 'member_count': expected_count}
                    return {'status': 'ok', 'retcode': 0, 'data': data}
                def finished(**fields):
                    original_write(**fields)
                    stopped.set()
                with patch.object(observer.API, 'read', side_effect=read), patch.object(self.store, 'write_status', side_effect=finished):
                    observer.poll(self.config, self.store, stopped)
                kinds = [json.loads(row[0])['kind'] for row in self.store.db.execute('SELECT payload FROM relay_queue')]
                self.assertEqual(kinds, ['heartbeat'] if expected_count == 3 else ['snapshot', 'heartbeat'])
                self.assertEqual([params.get('no_cache', False) for action, params in calls if action == 'get_group_info'], [False, True])
                status = json.loads((self.directory/'status.json').read_text())
                self.assertEqual(status['roster_checks'][self.store.reference('100')]['outcome'], expected_outcome)
                with self.store.db:
                    self.store.db.execute('DELETE FROM relay_queue')

    def test_unverified_roster_mode_keeps_original_read_only_api_calls(self):
        self.config.update(poll_seconds=0)
        stopped, calls = threading.Event(), []
        original_write = self.store.write_status
        def read(action, params=None):
            calls.append(action)
            data = {'user_id': 42} if action == 'get_login_info' else {'online': True} if action == 'get_status' else [{'user_id': 42}]
            return {'status': 'ok', 'retcode': 0, 'data': data}
        def finished(**fields):
            original_write(**fields)
            stopped.set()
        with patch.object(observer.API, 'read', side_effect=read), patch.object(self.store, 'write_status', side_effect=finished):
            observer.poll(self.config, self.store, stopped)
        self.assertEqual(calls, ['get_login_info', 'get_status', 'get_group_member_list', 'get_group_member_list'])
        self.assertEqual(self.store.db.execute('SELECT count(*) FROM relay_queue').fetchone()[0], 0)

    def test_http_authentication_scope_and_ack(self):
        server = observer.make_server(self.config, self.store)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        url = 'http://127.0.0.1:%d/onebot/events' % server.server_address[1]
        try:
            for token, expected in [('wrong', 401), ('i'*32, 200)]:
                request = urllib.request.Request(url, json.dumps(self.notice).encode(),
                    headers={'Authorization': 'Bearer '+token, 'Content-Type': 'application/json'})
                try:
                    with urllib.request.urlopen(request, timeout=2) as response:
                        code = response.status
                except urllib.error.HTTPError as error:
                    code = error.code
                    error.close()
                self.assertEqual(code, expected)
            self.assertEqual(len(self.rows()), 1)
        finally:
            server.shutdown()
            server.server_close()
            worker.join()

    def test_disallowed_source_rejected(self):
        self.config['allowed_sources'] = ['127.0.0.2']
        server = observer.make_server(self.config, self.store)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        try:
            request = urllib.request.Request('http://127.0.0.1:%d/onebot/events' % server.server_address[1],
                json.dumps(self.notice).encode(), headers={'Authorization': 'Bearer '+'i'*32})
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(request, timeout=2)
            self.assertEqual(caught.exception.code, 403)
            caught.exception.close()
        finally:
            server.shutdown()
            server.server_close()
            worker.join()

    def test_observer_api_cannot_send_messages(self):
        with self.assertRaisesRegex(ValueError, 'read_action_required'):
            observer.API(self.config).read('send_group_msg', {})

    def test_config_permissions_and_public_bind_are_rejected(self):
        path = self.directory / 'config.json'
        config = {**self.config, 'port': 3003}
        path.write_text(json.dumps(config))
        path.chmod(0o644)
        with self.assertRaisesRegex(ValueError, 'config_permissions'):
            observer.load_config(path)
        path.chmod(0o600)
        self.assertEqual(observer.load_config(path)['groups'], ['100'])
        config['bind_host'] = '0.0.0.0'
        path.write_text(json.dumps(config))
        with self.assertRaisesRegex(ValueError, 'config_bind_host'):
            observer.load_config(path)

    def test_process_observes_local_api_heartbeat_and_stops_cleanly(self):
        actions = []
        class FakeOneBot(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass
            def do_POST(self):
                payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                actions.append(payload['action'])
                if payload['action'] == 'get_login_info':
                    data = {'user_id': 42}
                elif payload['action'] == 'get_status':
                    data = {'online': True}
                else:
                    data = [] if payload['params'].get('no_cache') else [{'user_id': 42}, {'user_id': 111}]
                body = json.dumps({'status': 'ok', 'retcode': 0, 'data': data}).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        api = HTTPServer(('127.0.0.1', 0), FakeOneBot)
        api_worker = threading.Thread(target=api.serve_forever)
        api_worker.start()
        with socket.socket() as reserved:
            reserved.bind(('127.0.0.1', 0))
            port = reserved.getsockname()[1]
        config = {**self.config, 'port': port, 'poll_seconds': 30,
                  'onebot_url': 'http://127.0.0.1:%d' % api.server_port}
        path = self.directory / 'process-config.json'
        path.write_text(json.dumps(config))
        path.chmod(0o600)
        state = self.directory / 'process-state'
        program = Path(__file__).parents[1] / 'deploy/qq_group_membership_observer.py'
        process = subprocess.Popen([sys.executable, str(program), '--config', str(path), '--state-directory', str(state)],
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1', 'QGROUP_OBSERVER_COMMIT': 'b'*40})
        try:
            deadline = time.monotonic()+6
            status = {}
            while time.monotonic() < deadline:
                try:
                    status = json.loads((state / 'status.json').read_text())
                except FileNotFoundError:
                    pass
                if status.get('runtime_online'):
                    break
                time.sleep(.05)
            self.assertTrue(status.get('runtime_online'))
            self.assertEqual(status['groups'][0]['forced_outcome'], 'unexpected_empty')
            request = urllib.request.Request('http://127.0.0.1:%d/onebot/events' % port,
                json.dumps({'self_id': 42, 'post_type': 'meta_event', 'meta_event_type': 'heartbeat'}).encode(),
                headers={'Authorization': 'Bearer '+'i'*32})
            with urllib.request.urlopen(request, timeout=2) as response:
                self.assertEqual(response.status, 200)
            status = json.loads((state / 'status.json').read_text())
            self.assertIn('last_heartbeat_at', status)
            self.assertEqual(status['source_commit'], 'b'*40)
            self.assertFalse(status['access_control_enabled'])
            self.assertEqual(set(actions), {'get_login_info', 'get_status', 'get_group_member_list'})
        finally:
            process.terminate()
            stdout, stderr = process.communicate(timeout=6)
            api.shutdown()
            api.server_close()
            api_worker.join()
        self.assertEqual(process.returncode, 0, stderr.decode())


if __name__ == '__main__':
    unittest.main()
