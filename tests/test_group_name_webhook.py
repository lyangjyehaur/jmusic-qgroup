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
from deploy.qq_group_name_reminder import WebhookInbox, WebhookServer

SECRET = '1' * 64


class WebhookTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.wake = threading.Event()
        self.inbox = WebhookInbox(Path(self.root.name), self.wake, lambda *_: None)
        self.server = WebhookServer(('127.0.0.1', 0), SECRET, ('127.0.0.1',), self.inbox)
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.root.cleanup()

    def request(self, body=None, timestamp=None, signature=None, path='/activity-changed', extra=None):
        body = body if body is not None else json.dumps({'version': 1, 'id': str(uuid4())})
        timestamp = timestamp or str(int(time.time()))
        headers = {'Content-Type': 'application/json', 'X-Reminder-Timestamp': timestamp,
                   'X-Reminder-Signature': signature or hmac.new(SECRET.encode(), (timestamp + '\n' + body).encode(), hashlib.sha256).hexdigest()}
        headers.update(extra or {})
        connection = HTTPConnection('127.0.0.1', self.server.server_port, timeout=4)
        try:
            connection.request('POST', path, body.encode(), headers)
            response = connection.getresponse()
            ack = response.getheader('X-Reminder-Ack')
            response.read()
            return response.status, ack, body, timestamp
        finally:
            connection.close()

    def test_authenticated_signal_persists_before_ack_and_wakes(self):
        status, ack, body, timestamp = self.request()
        self.assertEqual(status, 202)
        self.assertEqual(ack, hmac.new(SECRET.encode(), ('ack\n' + timestamp + '\n' + body).encode(), hashlib.sha256).hexdigest())
        self.assertTrue(self.wake.is_set())
        saved = json.loads(self.inbox.path.read_text())
        self.assertEqual(saved['pending_id'], json.loads(body)['id'])
        self.assertEqual(self.inbox.path.stat().st_mode & 0o777, 0o600)

    def test_duplicate_after_processing_does_not_wake_or_repeat(self):
        _, _, body, _ = self.request()
        self.inbox.complete(self.inbox.pending())
        self.wake.clear()
        self.assertEqual(self.request(body)[0], 202)
        self.assertFalse(self.wake.is_set())
        self.assertIsNone(self.inbox.pending())

    def test_restart_retains_pending_and_deduplication(self):
        _, _, body, _ = self.request()
        wake = threading.Event()
        restored = WebhookInbox(Path(self.root.name), wake, lambda *_: None)
        identity = json.loads(body)['id']
        self.assertEqual(restored.pending(), identity)
        self.assertFalse(restored.accept(identity))
        restored.complete(identity)
        self.assertIsNone(restored.pending())

    def test_concurrent_arrival_is_not_erased_by_previous_completion(self):
        self.request()
        first = self.inbox.pending()
        self.request()
        current = self.inbox.pending()
        self.inbox.complete(first)
        self.assertEqual(self.inbox.pending(), current)

    def test_rejects_bad_signature_expired_timestamp_and_changed_payload(self):
        self.assertEqual(self.request(signature='0' * 64)[0], 401)
        self.assertEqual(self.request(timestamp=str(int(time.time()) - 120))[0], 401)
        self.assertEqual(self.request(timestamp='garbage')[0], 401)
        self.assertFalse(self.wake.is_set())

    def test_rejects_wrong_path_oversize_and_any_embedded_commands(self):
        self.assertEqual(self.request(path='/set_group_name')[0], 404)
        self.assertEqual(self.request(body='x' * 129)[0], 400)
        for value in [{'version': True, 'id': str(uuid4())}, {'version': 1, 'id': str(uuid4()), 'name': 'arbitrary'}, {'version': 1, 'id': 'bad'}, []]:
            self.assertEqual(self.request(body=json.dumps(value))[0], 400)
        self.assertFalse(self.wake.is_set())

    def test_failed_persistence_is_never_acknowledged(self):
        with patch('deploy.qq_group_name_reminder.write_json', side_effect=OSError('full')):
            self.assertEqual(self.request()[0], 503)
        self.assertFalse(self.wake.is_set())
        self.assertIsNone(self.inbox.pending())

    def test_source_address_is_checked_before_accepting_request(self):
        self.server.sources = ('192.0.2.1',)
        with self.assertRaises(OSError):
            self.request()
        self.assertFalse(self.wake.is_set())
