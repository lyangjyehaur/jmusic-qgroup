import concurrent.futures
import http.client
import importlib.util
import io
import json
from pathlib import Path
import socket
import ssl
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('anime_metadata_relay', Path(__file__).resolve().parents[1] / 'deploy/anime_metadata_relay.py')
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class MetadataRelayTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.calls = []
        self.logs = []
        self.result = relay.Result(200, b'{"data":[]}', upstream_status=200)
        def fetch(method, url, body, timeout):
            self.calls.append((method, url, body))
            return self.result
        self.proxy = relay.CachedProxy(relay.PublicCache(str(Path(self.directory.name)/'cache.sqlite3')), fetch, interval=0, wait=.8, log=self.logs.append)
        self.server = relay.ProxyServer(('127.0.0.1', 0), relay.Handler)
        self.server.metadata_key = 'a' * 64
        self.server.proxy = self.proxy
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
        self.proxy.close(); self.directory.cleanup()
    def request(self, path, key=None, body=None, private=False):
        headers = {'X-QGroup-Metadata-Key': key} if key else {}
        if private: headers['Cookie'] = 'private-session'
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=3)
        try:
            connection.request('POST' if body is not None else 'GET', path, body=body, headers=headers)
            response = connection.getresponse()
            return response.status, response.read(), dict(response.getheaders())
        finally:
            connection.close()
    def test_authentication_fixed_sources_and_credentials(self):
        self.assertEqual(self.request('/bangumi/v0/subjects/328609')[0], 403)
        for path in ['/bangumi/https://evil.test', '/bangumi/v0/subjects/1/../../admin', '/other/v0/subjects/1', '/bangumi/v0/users/private', '/poster/pic/cover/../private', '/poster/pic/cover/a.jpg?source=evil']:
            self.assertEqual(self.request(path, self.server.metadata_key)[0], 400)
        self.assertEqual(self.request('/bangumi/v0/subjects/1', self.server.metadata_key, private=True)[0], 400)
        self.assertEqual(self.calls, [])
    def test_search_body_cache_keys_and_canonical_json(self):
        for body in [b'{"keyword":"one","filter":{}}', b'{"filter":{}, "keyword":"one"}', b'{"keyword":"two"}']:
            self.assertEqual(self.request('/bangumi/v0/search/subjects?limit=15', self.server.metadata_key, body)[0], 200)
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.calls[0][1], 'https://api.bgm.tv/v0/search/subjects?limit=15')
        self.assertNotIn('one', json.dumps(self.logs))
        self.assertNotIn(self.server.metadata_key, json.dumps(self.logs))
    def test_cache_survives_process_reopen(self):
        first = self.proxy.get('GET', '/bangumi/v0/subjects/1')
        self.assertEqual(first.cache, 'MISS')
        cache = relay.PublicCache(str(Path(self.directory.name)/'cache.sqlite3'))
        restarted = relay.CachedProxy(cache, lambda *args: self.fail('Unexpected upstream'), interval=0, log=self.logs.append)
        try:
            result = restarted.get('GET', '/bangumi/v0/subjects/1')
            self.assertEqual(result.cache, 'HIT'); self.assertEqual(result.body, first.body)
        finally: restarted.close()
    def test_stale_data_returns_immediately_when_upstream_fails(self):
        self.proxy.get('GET', '/bangumi/v0/subjects/1')
        with self.proxy.cache.lock:
            self.proxy.cache.db.execute('UPDATE cache SET created=?', (time.time()-90000,)); self.proxy.cache.db.commit()
        self.result = relay.failure('upstream_timeout', 504)
        started = time.monotonic(); result = self.proxy.get('GET', '/bangumi/v0/subjects/1')
        self.assertEqual(result.cache, 'STALE'); self.assertEqual(result.status, 200)
        self.assertLess(time.monotonic()-started, .2)
    def test_singleflight_merges_simultaneous_requests(self):
        gate = threading.Event(); calls = []
        def fetch(*args): calls.append(1); gate.wait(1); return relay.Result(200, b'{}')
        self.proxy.fetcher = fetch
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            requests = [pool.submit(self.proxy.get, 'GET', '/bangumi/v0/subjects/1') for _ in range(8)]
            time.sleep(.05); gate.set()
            self.assertTrue(all(f.result().status == 200 for f in requests))
        self.assertEqual(len(calls), 1)
    def test_rate_limit_keeps_status_and_cools_down_without_retries(self):
        self.result = relay.failure('rate_limited', 429, 429, 60)
        first = self.request('/bangumi/v0/subjects/1', self.server.metadata_key)
        second = self.request('/bangumi/v0/subjects/2', self.server.metadata_key)
        self.assertEqual(first[0], 429); self.assertEqual(first[2]['Retry-After'], '60')
        self.assertEqual(second[0], 429); self.assertEqual(len(self.calls), 1)
    def test_distinct_error_headers_and_no_error_cache(self):
        self.result = relay.failure('tls_error')
        first = self.request('/bangumi/v0/subjects/1', self.server.metadata_key)
        self.assertEqual(first[2]['X-QGroup-Error'], 'tls_error')
        self.result = relay.Result(200, b'{}')
        self.assertEqual(self.request('/bangumi/v0/subjects/1', self.server.metadata_key)[0], 200)
    def test_request_pacing_bounds_start_rate(self):
        self.proxy.interval = .07
        starts = []
        def fetch(*args): starts.append(time.monotonic()); return relay.Result(200, b'{}')
        self.proxy.fetcher = fetch
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = [pool.submit(self.proxy.get, 'GET', '/bangumi/v0/subjects/'+str(i)) for i in [1, 2]]
            self.assertTrue(all(f.result().status == 200 for f in results))
        self.assertGreaterEqual(starts[1]-starts[0], .06)
    def test_fast_connection_failure_retries_once(self):
        calls = []
        def fetch(*args): calls.append(1); return relay.failure('connection_error') if len(calls) == 1 else relay.Result(200, b'{}')
        self.proxy.wait = 3
        self.proxy.fetcher = fetch
        self.assertEqual(self.proxy.get('GET', '/bangumi/v0/subjects/1').status, 200)
        self.assertEqual(len(calls), 2)
    def test_cache_evicts_oldest_and_prunes_expired_data(self):
        cache = relay.PublicCache(str(Path(self.directory.name)/'bounded.sqlite3'), max_bytes=8)
        try:
            cache.put('old', relay.Result(200, b'12345'), time.time()-8*86400)
            cache.put('a', relay.Result(200, b'12345'), time.time()-1)
            cache.put('b', relay.Result(200, b'67890'), time.time())
            self.assertIsNone(cache.get('old',time.time()));self.assertIsNone(cache.get('a',time.time()));self.assertIsNotNone(cache.get('b',time.time()))
        finally: cache.close()
    def test_saturated_unique_work_queue_is_bounded(self):
        gate=threading.Event()
        def fetch(*args): gate.wait(.3); return relay.Result(200,b'{}')
        self.proxy.fetcher=fetch
        self.proxy.wait=.15
        with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool:
            requests=[pool.submit(self.proxy.get,'GET','/bangumi/v0/subjects/'+str(i)) for i in range(1,25)]
            time.sleep(.05)
            with self.proxy.lock:self.assertLessEqual(len(self.proxy.pending),16)
            gate.set();results=[f.result() for f in requests]
        self.assertTrue(any(result.status==503 for result in results))
    def test_http_date_retry_after_and_invalid_values(self):
        self.assertEqual(relay.retry_seconds('Thu, 01 Jan 1970 00:02:00 GMT',now=60),60)
        self.assertEqual(relay.retry_seconds('invalid'),30)
        self.assertEqual(relay.retry_seconds('100000'),30)
    def test_query_parameter_order_and_cover_binary_cache(self):
        self.proxy.get('GET', '/bangumi/v0/episodes?limit=100&subject_id=1')
        result = self.proxy.get('GET', '/bangumi/v0/episodes?subject_id=1&limit=100')
        self.assertEqual(result.cache, 'HIT')
        self.result = relay.Result(200,b'image','image/jpeg')
        result = self.request('/poster/pic/cover/l/aa/1.jpg', self.server.metadata_key)
        self.assertEqual(result[:2], (200,b'image'));self.assertEqual(self.calls[-1][1], 'https://lain.bgm.tv/pic/cover/l/aa/1.jpg')


class FakeResponse:
    def __init__(self, body=b'{}', status=200, headers=None):
        self.body = io.BytesIO(body); self.status = status; self.headers = headers or {'Content-Type':'application/json'}
    def getheader(self, name): return self.headers.get(name)
    def read1(self, size): return self.body.read(size)


class TransportTest(unittest.TestCase):
    def test_transport_reuses_tls_connection_and_strips_private_headers(self):
        transport=relay.Transport()
        with patch.object(relay.http.client, 'HTTPSConnection') as connection:
            connection.return_value.sock=None;connection.return_value.getresponse.side_effect=[FakeResponse(),FakeResponse()]
            for _ in range(2):self.assertEqual(transport('GET','https://api.bgm.tv/v0/subjects/1',None,1).status,200)
            self.assertEqual(connection.call_count,1)
            headers=connection.return_value.request.call_args.kwargs['headers'];self.assertNotIn('Cookie',headers);self.assertNotIn('Authorization',headers)
        transport.close()
    def test_transport_classifies_timeout_tls_dns_and_http_status(self):
        for error,expected in [(TimeoutError(),'upstream_timeout'),(ssl.SSLError(),'tls_error'),(socket.gaierror(),'dns_error'),(ConnectionResetError(),'connection_error')]:
            transport=relay.Transport()
            with patch.object(relay.http.client,'HTTPSConnection') as connection:
                connection.return_value.request.side_effect=error
                self.assertEqual(transport('GET','https://api.bgm.tv/v0/subjects/1',None,1).error,expected)
            transport.close()
        for status in [429,403,404,500,302]:
            transport=relay.Transport()
            with patch.object(relay.http.client,'HTTPSConnection') as connection:
                connection.return_value.getresponse.return_value=FakeResponse(status=status,headers={'Retry-After':'60'})
                result=transport('GET','https://api.bgm.tv/v0/subjects/1',None,1)
                self.assertEqual(result.upstream_status,status)
                if status==429:self.assertEqual(result.retry_after,60)
            transport.close()
    def test_transport_rejects_html_invalid_json_and_oversize(self):
        for response in [FakeResponse(b'html',headers={'Content-Type':'text/html'}),FakeResponse(b'not json'),FakeResponse(b' '*(relay.LIMIT+1))]:
            transport=relay.Transport()
            with patch.object(relay.http.client,'HTTPSConnection') as connection:
                connection.return_value.getresponse.return_value=response
                self.assertEqual(transport('GET','https://api.bgm.tv/v0/subjects/1',None,1).error,'invalid_response')
            transport.close()

if __name__ == '__main__': unittest.main()
