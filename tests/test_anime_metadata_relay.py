import importlib.util
import io
import http.client
import json
from pathlib import Path
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('anime_metadata_relay', Path(__file__).resolve().parents[1] / 'deploy/anime_metadata_relay.py')
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)

class Response(io.BytesIO):
    headers = {'Content-Type': 'application/json'}

class MetadataRelayTest(unittest.TestCase):
    def setUp(self):
        self.server = relay.ThreadingHTTPServer(('127.0.0.1', 0), relay.Handler)
        self.server.metadata_key = 'a' * 64
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.origin = 'http://127.0.0.1:' + str(self.server.server_port)
    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
    def request(self, path, key=None, body=None):
        headers = {'X-QGroup-Metadata-Key': key} if key else {}
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        try:
            connection.request('POST' if body is not None else 'GET', path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()
    def test_authentication_and_path_boundary_make_no_external_requests(self):
        with patch.object(relay.urllib.request, 'build_opener') as opener:
            self.assertEqual(self.request('/bangumi/v0/subjects/328609')[0], 403)
            for path in ['/bangumi/https://evil.test', '/bangumi/v0/subjects/1/../../admin', '/other/v0/subjects/1', '/bangumi/v0/users/private']:
                self.assertEqual(self.request(path, self.server.metadata_key)[0], 400)
            opener.assert_not_called()
    def test_public_search_preserves_body_and_never_forwards_the_relay_key(self):
        with patch.object(relay.urllib.request, 'build_opener') as opener:
            opener.return_value.open.return_value = Response(b'{"data":[]}')
            body = json.dumps({'keyword': 'ぼっち'}).encode()
            self.assertEqual(self.request('/bangumi/v0/search/subjects?limit=15', self.server.metadata_key, body), (200, b'{"data":[]}'))
            request = opener.return_value.open.call_args.args[0]
            self.assertEqual(request.full_url, 'https://api.bgm.tv/v0/search/subjects?limit=15')
            self.assertEqual(request.data, body)
            self.assertNotIn('x-qgroup-metadata-key', {k.lower() for k in request.headers})
            self.assertNotIn('cookie', {k.lower() for k in request.headers})
    def test_invalid_or_oversized_source_response_is_not_forwarded(self):
        with patch.object(relay.urllib.request, 'build_opener') as opener:
            for raw in [b'not json', b' ' * (relay.LIMIT + 1)]:
                opener.return_value.open.return_value = Response(raw)
                self.assertEqual(self.request('/bangumi/v0/subjects/1', self.server.metadata_key)[0], 502)

if __name__ == '__main__': unittest.main()
