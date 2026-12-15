#!/usr/bin/env python3
"""Passive OneBot membership evidence. Never grants access or sends QQ messages."""
import argparse
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import signal
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from datetime import datetime, timezone


def stamp():
    return datetime.now(timezone.utc).isoformat()


def identifier(value):
    if type(value) is int and 0 < value < 10 ** 20:
        return str(value)
    if isinstance(value, str) and value.isascii() and value.isdigit() and 0 < len(value) <= 20 and int(value) > 0:
        return str(int(value))
    return None


def atomic_json(path, value):
    temporary = path.with_name(path.name + '.new')
    with temporary.open('w') as handle:
        os.chmod(temporary, 0o600)
        json.dump(value, handle, ensure_ascii=False, separators=(',', ':'))
        handle.write('\n')
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def load_config(path):
    if path.is_symlink() or path.stat().st_mode & 0o077:
        raise ValueError('config_permissions')
    config = json.loads(path.read_text())
    account = identifier(config.get('account_id'))
    groups = config.get('groups')
    if not account or not isinstance(groups, list) or not groups or any(not identifier(g) for g in groups):
        raise ValueError('config_identity')
    config['account_id'] = account
    config['groups'] = [identifier(g) for g in groups]
    if len(set(config['groups'])) != len(groups):
        raise ValueError('duplicate_groups')
    for name in ('onebot_token', 'incoming_token'):
        token = config.get(name)
        if not isinstance(token, str) or len(token) < 24 or any(c.isspace() for c in token):
            raise ValueError('config_token')
    url = urllib.parse.urlsplit(config.get('onebot_url', ''))
    if url.scheme != 'http' or url.hostname not in ('127.0.0.1', '::1') or url.username or url.password or url.query or url.fragment:
        raise ValueError('config_onebot_url')
    address = ipaddress.ip_address(config.get('bind_host', ''))
    if address.version != 4 or not address.is_private or address.is_unspecified:
        raise ValueError('config_bind_host')
    sources = config.get('allowed_sources')
    if not isinstance(sources, list) or not sources or any(ipaddress.ip_address(s).version != 4 for s in sources):
        raise ValueError('config_sources')
    if type(config.get('port')) is not int or not 1024 <= config['port'] <= 65535:
        raise ValueError('config_port')
    interval = config.get('poll_seconds', 300)
    if type(interval) is not int or interval < 30:
        raise ValueError('config_interval')
    config['poll_seconds'] = interval
    relay = config.get('relay')
    if relay is not None:
        if not isinstance(relay, dict):
            raise ValueError('config_relay')
        target = urllib.parse.urlsplit(relay.get('url', ''))
        private = False
        try:
            private = ipaddress.ip_address(target.hostname).is_private
        except ValueError:
            pass
        if target.scheme not in ('https', 'http') or target.scheme == 'http' and not private or target.username or target.password or target.query or target.fragment or target.path != '/api/v2/internal/group-access/sync':
            raise ValueError('config_relay_url')
        if not isinstance(relay.get('token'), str) or len(relay['token']) < 32 or any(c.isspace() for c in relay['token']):
            raise ValueError('config_relay_token')
        if type(relay.get('authoritative_roster', False)) is not bool:
            raise ValueError('config_relay_roster')
    return config


class Store:
    def __init__(self, directory):
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(directory, 0o700)
        self.directory = directory
        self.lock = threading.RLock()
        salt = directory / 'identity-salt'
        if not salt.exists():
            with salt.open('x') as handle:
                os.chmod(salt, 0o600)
                handle.write(secrets.token_hex(32))
        if salt.is_symlink() or salt.stat().st_mode & 0o077:
            raise ValueError('salt_permissions')
        self.salt = bytes.fromhex(salt.read_text())
        if len(self.salt) != 32:
            raise ValueError('salt_invalid')
        self.db = sqlite3.connect(str(directory / 'observations.sqlite3'), timeout=1, check_same_thread=False)
        os.chmod(directory / 'observations.sqlite3', 0o600)
        self.db.execute('PRAGMA synchronous=FULL')
        self.db.executescript('''
          CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS state(name TEXT PRIMARY KEY,value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS events(
            id INTEGER PRIMARY KEY,received_at TEXT NOT NULL,platform_time INTEGER,
            kind TEXT NOT NULL,subtype TEXT NOT NULL,group_ref TEXT NOT NULL,
            user_ref TEXT NOT NULL,operator_ref TEXT NOT NULL,source_key TEXT NOT NULL UNIQUE,
            details TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS rosters(
            group_ref TEXT PRIMARY KEY,members TEXT NOT NULL,checked_at TEXT NOT NULL,
            forced_count INTEGER,forced_outcome TEXT NOT NULL,cached_outcome TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS relay_queue(sequence INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT NOT NULL,source_key TEXT NOT NULL UNIQUE);
        ''')
        self.db.commit()

    def reference(self, value):
        return hmac.new(self.salt, str(value).encode(), hashlib.sha256).hexdigest()[:24]

    def enqueue(self, payload, key=None):
        # A rejected AUTOINCREMENT insert still consumes a sequence. Check
        # under the same lock as ingress so duplicate receipts create no gap.
        key = key or secrets.token_hex(24)
        with self.lock:
            if self.db.execute('SELECT 1 FROM relay_queue WHERE source_key=?', (key,)).fetchone():
                return
            self.db.execute('INSERT INTO relay_queue(payload,source_key) VALUES(?,?)', (json.dumps(payload, separators=(',', ':')), key))

    def _count(self, name):
        self.db.execute('INSERT INTO counters VALUES(?,1) ON CONFLICT(name) DO UPDATE SET value=value+1', (name,))

    def _state(self, name, value):
        self.db.execute('INSERT INTO state VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value', (name, json.dumps(value)))

    def ingest(self, payload, config):
        if not isinstance(payload, dict) or identifier(payload.get('self_id')) != config['account_id']:
            return 'ignored_identity'
        post = payload.get('post_type')
        group = identifier(payload.get('group_id'))
        if post != 'meta_event' and group not in config['groups']:
            return 'ignored_group'
        now = stamp()
        with self.lock, self.db:
            self._count('received_total')
            self._state('last_event_at', now)
            if post == 'meta_event':
                self._count('meta_event_total')
                if payload.get('meta_event_type') == 'heartbeat':
                    self._state('last_heartbeat_at', now)
                self._state('last_transport_event_at', now)
                return 'transport'
            if post == 'message':
                self._count('group_message_total')
                self._state('last_group_message_at', now)
                # Only the exact new command is inspected. Never retain the
                # code, message body, QQ number or unrelated message segments.
                text = payload.get('raw_message')
                if text is None and isinstance(payload.get('message'), list) and all(isinstance(s, dict) and s.get('type') == 'text' and isinstance(s.get('data'), dict) and isinstance(s['data'].get('text'), str) for s in payload['message']):
                    text = ''.join(s['data']['text'] for s in payload['message'])
                match = re.fullmatch(r'(?:綁定|绑定) ([A-Za-z0-9_-]{32})', text.strip()) if isinstance(text, str) and len(text) <= 64 else None
                user, event_time = identifier(payload.get('user_id')), payload.get('time')
                if config.get('relay') and match and user and type(event_time) is int and 0 < event_time < 253402300799:
                    code_hash = hashlib.sha256(match[1].encode()).hexdigest()
                    key = hashlib.sha256(json.dumps([group, user, code_hash, event_time]).encode()).hexdigest()
                    self.enqueue({'kind': 'binding', 'groupRef': self.reference(group), 'memberRef': self.reference(user), 'codeHash': code_hash, 'qqTail': user[-4:], 'eventAt': datetime.fromtimestamp(event_time, timezone.utc).isoformat(), 'online': True}, key)
                return 'message_metadata'
            kind = payload.get('notice_type')
            if post != 'notice' or kind not in ('group_increase', 'group_decrease'):
                self._count('other_event_total')
                return 'other'
            user = identifier(payload.get('user_id'))
            operator = identifier(payload.get('operator_id'))
            subtype = payload.get('sub_type')
            allowed = ('approve', 'invite') if kind == 'group_increase' else ('leave', 'kick', 'kick_me')
            platform_time = payload.get('time')
            if not user or subtype not in allowed or type(platform_time) is not int or not 0 < platform_time < 253402300799:
                self._count('invalid_membership_total')
                return 'invalid_membership'
            refs = [self.reference(group), self.reference(user), self.reference(operator) if operator else '']
            key = hashlib.sha256(json.dumps([platform_time, kind, subtype, *refs]).encode()).hexdigest()
            cursor = self.db.execute('''INSERT OR IGNORE INTO events(
              received_at,platform_time,kind,subtype,group_ref,user_ref,operator_ref,source_key,details)
              VALUES(?,?,?,?,?,?,?,?,?)''', (now, platform_time, kind, subtype, *refs, key, '{}'))
            if cursor.rowcount:
                self._count('membership_event_total')
                self._state('last_membership_at', now)
                if config.get('relay'):
                    self.enqueue({'kind': 'join' if kind == 'group_increase' else 'leave', 'groupRef': refs[0], 'memberRef': refs[1], 'eventAt': datetime.fromtimestamp(platform_time, timezone.utc).isoformat(), 'online': True}, key)
            else:
                self._count('duplicate_membership_total')
            return 'membership' if cursor.rowcount else 'duplicate'

    def roster(self, group, cached, cached_outcome, forced_count, forced_outcome):
        ref, now = self.reference(group), stamp()
        with self.lock, self.db:
            row = self.db.execute('SELECT members FROM rosters WHERE group_ref=?', (ref,)).fetchone()
            before = set(json.loads(row[0])) if row else set()
            members = before if cached is None else {self.reference(member) for member in cached}
            if cached is not None and (row is None or members != before):
                details = {'count': len(members), 'added': sorted(members-before), 'removed': sorted(before-members), 'authoritative': False}
                self.db.execute('''INSERT INTO events(received_at,kind,subtype,group_ref,user_ref,operator_ref,source_key,details)
                  VALUES(?,?,?,?,?,?,?,?)''', (now, 'roster_baseline' if row is None else 'roster_change', 'cached', ref, '', '', secrets.token_hex(24), json.dumps(details)))
            self.db.execute('''INSERT INTO rosters VALUES(?,?,?,?,?,?) ON CONFLICT(group_ref) DO UPDATE SET
              members=excluded.members,checked_at=excluded.checked_at,forced_count=excluded.forced_count,
              forced_outcome=excluded.forced_outcome,cached_outcome=excluded.cached_outcome''',
              (ref, json.dumps(sorted(members)), now, forced_count, forced_outcome, cached_outcome))
            self._state('last_roster_poll_at', now)

    def write_status(self, **fields):
        with self.lock, self.db:
            for name, item in fields.items():
                self._state(name, item)
            value = {name: json.loads(item) for name, item in self.db.execute('SELECT name,value FROM state')}
            value['counters'] = dict(self.db.execute('SELECT name,value FROM counters'))
            value['groups'] = [{'group_ref': ref, 'cached_count': len(json.loads(members)), 'checked_at': checked,
                                'forced_count': forced, 'forced_outcome': outcome, 'cached_outcome': cached}
                               for ref, members, checked, forced, outcome, cached in self.db.execute('SELECT * FROM rosters')]
            value.update(fields)
            value['generated_at'] = stamp()
            value['mode'] = 'observe_only'
            value['access_control_enabled'] = False
            atomic_json(self.directory / 'status.json', value)

    def roster_verification(self, group, value):
        with self.lock, self.db:
            row = self.db.execute('SELECT value FROM state WHERE name=?', ('roster_checks',)).fetchone()
            checks = json.loads(row[0]) if row else {}
            checks[self.reference(group)] = {**value, 'checked_at': stamp()}
            self._state('roster_checks', checks)

    def close(self):
        self.db.close()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class API:
    def __init__(self, config):
        self.config = config
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def read(self, action, params=None):
        if action not in ('get_status', 'get_login_info', 'get_group_member_list', 'get_group_info'):
            raise ValueError('read_action_required')
        request = urllib.request.Request(self.config['onebot_url'].rstrip('/')+'/',
            json.dumps({'action': action, 'params': params or {}}).encode(),
            headers={'Authorization': 'Bearer '+self.config['onebot_token'], 'Content-Type': 'application/json'})
        try:
            with self.opener.open(request, timeout=8) as response:
                data = response.read(2*1024*1024+1)
                if len(data) > 2*1024*1024:
                    return {'status': 'response_too_large'}
                result = json.loads(data)
                return result if isinstance(result, dict) else {'status': 'invalid_response'}
        except (OSError, ValueError):
            return {'status': 'unavailable'}


def roster_result(response, account):
    if response.get('status') != 'ok' or type(response.get('retcode')) is not int or response['retcode'] != 0:
        return None, None, 'api_error'
    data = response.get('data')
    if not isinstance(data, list):
        return None, None, 'invalid_response'
    if not data:
        return None, 0, 'unexpected_empty'
    members = [identifier(item.get('user_id')) if isinstance(item, dict) else None for item in data]
    if any(not member for member in members) or len(set(members)) != len(members):
        return None, len(data), 'invalid_members'
    if account not in members:
        return None, len(data), 'missing_observer_account'
    return set(members), len(members), 'observed_nonempty'


def roster_count(response, group):
    if response.get('status') != 'ok' or type(response.get('retcode')) is not int or response['retcode'] != 0:
        return None
    data = response.get('data')
    target = identifier(group)
    if not target or not isinstance(data, dict) or identifier(data.get('group_id')) != target:
        return None
    count = data.get('member_count')
    return count if type(count) is int and 0 < count <= 10000 else None


def complete_roster_result(cached, forced, cached_info, forced_info, group):
    if not cached or not forced:
        return None, 'member_list_unverified'
    count, refreshed = roster_count(cached_info, group), roster_count(forced_info, group)
    if count is None or refreshed is None:
        return None, 'group_count_unverified'
    if count != refreshed:
        return None, 'group_count_changed'
    if cached != forced:
        return count, 'member_lists_differ'
    if len(forced) != count:
        return count, 'member_count_mismatch'
    return count, 'verified_complete'


def poll(config, store, stopped):
    api = API(config)
    while not stopped.is_set():
        login = api.read('get_login_info')
        if stopped.is_set():
            return
        correct = login.get('status') == 'ok' and isinstance(login.get('data'), dict) and identifier(login['data'].get('user_id')) == config['account_id']
        status = api.read('get_status') if correct else {}
        online = correct and status.get('status') == 'ok' and isinstance(status.get('data'), dict) and status['data'].get('online') is True
        if online:
            for group in config['groups']:
                if stopped.is_set():
                    return
                cached, cached_count, cached_outcome = roster_result(api.read('get_group_member_list', {'group_id': int(group)}), config['account_id'])
                if stopped.is_set():
                    return
                forced, count, outcome = roster_result(api.read('get_group_member_list', {'group_id': int(group), 'no_cache': True}), config['account_id'])
                store.roster(group, cached, cached_outcome, count, outcome)
                verification, reported_count = 'not_enabled', None
                if config.get('relay', {}).get('authoritative_roster'):
                    if stopped.is_set():
                        return
                    cached_info = api.read('get_group_info', {'group_id': int(group)})
                    if stopped.is_set():
                        return
                    forced_info = api.read('get_group_info', {'group_id': int(group), 'no_cache': True})
                    reported_count, verification = complete_roster_result(cached, forced, cached_info, forced_info, group)
                    with store.lock, store.db:
                        if verification == 'verified_complete':
                            store.enqueue({'kind': 'snapshot', 'groupRef': store.reference(group), 'members': sorted(store.reference(member) for member in forced), 'authoritative': True, 'eventAt': stamp(), 'online': True})
                store.roster_verification(group, {'observed_cached_count': cached_count, 'observed_forced_count': count,
                    'reported_member_count': reported_count, 'outcome': verification})
        if config.get('relay'):
            with store.lock, store.db:
                store.enqueue({'kind': 'heartbeat', 'groupRef': store.reference(config['groups'][0]), 'eventAt': stamp(), 'online': bool(online)})
        store.write_status(runtime_online=bool(online), account_matches=bool(correct), source_commit=os.environ.get('QGROUP_OBSERVER_COMMIT', ''))
        stopped.wait(config['poll_seconds'])


def deliver_one(config, store):
    with store.lock:
        row = store.db.execute('SELECT sequence,payload FROM relay_queue ORDER BY sequence LIMIT 1').fetchone()
    if not row:
        return False
    sequence, raw = row
    event = json.loads(raw)
    event['sequence'] = sequence
    relay = config['relay']
    request = urllib.request.Request(relay['url'], data=json.dumps(event).encode(), headers={'Authorization': 'Bearer '+relay['token'], 'Content-Type': 'application/json'}, method='POST')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    try:
        with opener.open(request, timeout=5) as response:
            result = json.loads(response.read(65537))
            if response.status != 200 or not isinstance(result, dict) or type(result.get('sequence')) is not int or result.get('sequence') != sequence or type(result.get('duplicate')) is not bool:
                raise ValueError('relay_ack')
    except (OSError, ValueError, urllib.error.URLError):
        store.write_status(relay_outcome='retry_pending')
        return False
    with store.lock, store.db:
        store.db.execute('DELETE FROM relay_queue WHERE sequence=?', (sequence,))
    store.write_status(relay_outcome='acknowledged', last_relay_sequence=sequence, last_relay_at=stamp())
    return True


def run_relay(config, store, stopped):
    while not stopped.is_set():
        if not deliver_one(config, store):
            stopped.wait(5)


def make_server(config, store):
    class LimitedServer(HTTPServer):
        def get_request(self):
            connection, address = super().get_request()
            connection.settimeout(5)
            return connection, address

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, status):
            body = b'{}\n'
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Connection', 'close')
            self.end_headers()
            self.wfile.write(body)
            self.close_connection = True

        def do_POST(self):
            self.connection.settimeout(5)
            if self.path != '/onebot/events':
                return self.reply(404)
            if self.client_address[0] not in config['allowed_sources']:
                return self.reply(403)
            supplied = self.headers.get_all('Authorization', [])
            expected = 'Bearer '+config['incoming_token']
            if len(supplied) != 1 or not hmac.compare_digest(supplied[0], expected):
                return self.reply(401)
            lengths = self.headers.get_all('Content-Length', [])
            if self.headers.get('Transfer-Encoding') or len(lengths) != 1 or not lengths[0].isdigit():
                return self.reply(400)
            size = int(lengths[0])
            if size < 2 or size > 256*1024:
                return self.reply(413)
            try:
                raw = self.rfile.read(size)
                if len(raw) != size:
                    return self.reply(400)
                payload = json.loads(raw)
                result = store.ingest(payload, config)
                store.write_status(last_receipt=result)
            except (OSError, ValueError):
                return self.reply(400)
            except sqlite3.Error:
                return self.reply(503)
            self.reply(200)
    return LimitedServer((config['bind_host'], config['port']), Handler)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', type=Path)
    parser.add_argument('--state-directory', type=Path, required=True)
    parser.add_argument('--status', action='store_true')
    args = parser.parse_args()
    if args.status:
        print((args.state_directory / 'status.json').read_text(), end='')
        return
    os.umask(0o077)
    config = load_config(args.config)
    store = Store(args.state_directory)
    stopped = threading.Event()
    server = make_server(config, store)
    failures = []
    def run_poll():
        try:
            poll(config, store, stopped)
        except Exception as error:
            failures.append(type(error).__name__)
            try:
                store.write_status(poll_failed=True, failure_category=type(error).__name__)
            finally:
                stopped.set()
                server.shutdown()
    worker = threading.Thread(target=run_poll, daemon=True)
    def run_forward():
        try:
            run_relay(config, store, stopped)
        except Exception as error:
            failures.append(type(error).__name__)
            try:
                store.write_status(relay_failed=True, failure_category=type(error).__name__)
            finally:
                stopped.set()
                server.shutdown()
    relay_worker = threading.Thread(target=run_forward, daemon=True) if config.get('relay') else None
    def shutdown(*_):
        stopped.set()
        threading.Thread(target=server.shutdown, daemon=True).start()
    signal.signal(signal.SIGTERM, shutdown)
    signal.signal(signal.SIGINT, shutdown)
    store.write_status(source_commit=os.environ.get('QGROUP_OBSERVER_COMMIT', ''), started_at=stamp())
    worker.start()
    if relay_worker:
        relay_worker.start()
    try:
        server.serve_forever(poll_interval=.5)
    finally:
        stopped.set()
        server.server_close()
        worker.join(20)
        if relay_worker:
            relay_worker.join(6)
            if relay_worker.is_alive():
                raise RuntimeError('relay_did_not_stop')
        if worker.is_alive():
            raise RuntimeError('poll_did_not_stop')
        store.close()
    if failures:
        raise RuntimeError('observer_poll_failed')


if __name__ == '__main__':
    main()
