#!/usr/bin/env python3
"""Read public activities and reconcile explicitly configured QQ group names.

This independent worker neither opens the business database nor consumes outbox.
Runtime credentials, group IDs, state and source snapshots stay outside Git.
"""

import argparse
from dataclasses import dataclass, field
from datetime import datetime, time as day_time, timedelta, timezone
import fcntl
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import ipaddress
import json
import os
import re
from pathlib import Path
import signal
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo


class Failure(Exception):
    def __init__(self, kind, code=None):
        super().__init__(kind)
        self.kind, self.code = kind, code


def stamp(moment=None):
    return (moment or datetime.now(timezone.utc)).isoformat()


def write_json(path, value):
    temporary = path.with_suffix('.tmp')
    with temporary.open('w', encoding='utf-8') as out:
        os.chmod(temporary, 0o600)
        json.dump(value, out, ensure_ascii=False, indent=2)
        out.write('\n')
        out.flush()
        os.fsync(out.fileno())
    temporary.replace(path)
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


@dataclass(frozen=True)
class Group:
    group_id: int
    base_name: str
    initial_name: str
    source_group_id: str = ''
    api_key: str = field(default='', repr=False)
    webhook_secret: str = field(default='', repr=False)


@dataclass(frozen=True)
class Config:
    api_url: str
    api_key: str = field(repr=False)
    onebot_url: str = ''
    onebot_token: str = field(default='', repr=False)
    account_id: int = 0
    groups: tuple = ()
    poll_seconds: int = 300
    timezone: str = 'Asia/Shanghai'
    webhook_host: str = '127.0.0.1'
    webhook_port: int = 0
    webhook_secret: str = field(default='', repr=False)
    webhook_sources: tuple = ('127.0.0.1',)
    max_name_bytes: int = 96
    version: int = 1

    @classmethod
    def load(cls, path):
        if path.stat().st_mode & 0o077:
            raise Failure('config_permissions')
        try:
            raw = json.loads(path.read_text(), object_pairs_hook=unique_object)
            version = raw.get('version', 1)
            if type(version) is not int or version not in (1, 2):
                raise ValueError()
            api, ob = urllib.parse.urlsplit(raw['api_url']), urllib.parse.urlsplit(raw['onebot_url'])
            if api.scheme != 'https' or not api.hostname or api.username or api.password or api.query or api.fragment:
                raise ValueError()
            if ob.scheme != 'http' or ob.hostname not in ('127.0.0.1', '::1') or ob.username or ob.password or ob.query or ob.fragment:
                raise ValueError()
            if version == 2 and (api.path.rstrip('/') != '/api/public/v2' or 'api_key' in raw or 'webhook_secret' in raw):
                raise ValueError()
            groups = []
            for item in raw['groups']:
                if not item.get('enabled', True):
                    continue
                gid, base = item['group_id'], item['base_name']
                initial = item.get('initial_name', base)
                if type(gid) is not int or gid <= 0 or not all(isinstance(n, str) and n.strip() and not any(ord(c) < 32 for c in n) for n in (base, initial)):
                    raise ValueError()
                if version == 2:
                    source, key, group_secret = item['source_group_id'], item['api_key'], item.get('webhook_secret', '')
                    if not isinstance(source, str) or not re.fullmatch('g_[a-f0-9]{32}', source) or not isinstance(key, str) or not re.fullmatch('[A-Za-z0-9_-]{32,128}', key) or group_secret and not re.fullmatch('[a-f0-9]{64}', group_secret):
                        raise ValueError()
                    groups.append(Group(gid, base, initial, source, key, group_secret))
                else:
                    if any(k in item for k in ('source_group_id', 'api_key', 'webhook_secret')):
                        raise ValueError()
                    groups.append(Group(gid, base, initial))
            if not groups or len(groups) > 100 or len({g.group_id for g in groups}) != len(groups) or version == 2 and len({g.source_group_id for g in groups}) != len(groups):
                raise ValueError()
            poll, account = raw.get('poll_seconds', 300), raw['account_id']
            if type(poll) is not int or poll < 1 or type(account) is not int or account <= 0:
                raise ValueError()
            if not all(isinstance(raw.get(k), str) and raw[k] and not any(c.isspace() for c in raw[k]) for k in (('api_key', 'onebot_token') if version == 1 else ('onebot_token',))):
                raise ValueError()
            zone = raw.get('timezone', 'Asia/Shanghai')
            ZoneInfo(zone)
            max_name_bytes = raw.get('max_name_bytes', 96)
            if type(max_name_bytes) is not int or not 32 <= max_name_bytes <= 96:
                raise ValueError()
            # Preserve the configured base name and leave enough room for the
            # longest mandatory no-location single-event prefix.
            if any(len(('今23:59有活动｜' + g.base_name).encode()) > max_name_bytes or len(g.initial_name.encode()) > max_name_bytes for g in groups):
                raise ValueError()
            host, port = raw.get('webhook_host', '127.0.0.1'), raw.get('webhook_port', 0)
            secret, sources = raw.get('webhook_secret', ''), raw.get('webhook_sources', ['127.0.0.1'])
            if type(port) is not int or not 0 <= port <= 65535 or ipaddress.ip_address(host).version != 4:
                raise ValueError()
            secrets_valid = bool(re.fullmatch('[a-f0-9]{64}', secret)) if version == 1 else all(re.fullmatch('[a-f0-9]{64}', g.webhook_secret) for g in groups) and len({g.webhook_secret for g in groups}) == len(groups)
            if port and (not secrets_valid or not isinstance(sources, list) or not sources):
                raise ValueError()
            if any(ipaddress.ip_address(source).version != 4 for source in sources):
                raise ValueError()
            return cls(raw['api_url'].rstrip('/'), raw.get('api_key', ''), raw['onebot_url'].rstrip('/') + '/', raw['onebot_token'], account, tuple(groups), poll, zone, host, port, secret, tuple(sources), max_name_bytes, version)
        except (KeyError, TypeError, ValueError, OSError, AttributeError):
            raise Failure('config_invalid') from None


def moment(value):
    try:
        result = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if result.tzinfo is None:
            raise ValueError()
        return result
    except (AttributeError, TypeError, ValueError):
        raise Failure('activity_time_invalid') from None


@dataclass(frozen=True)
class Plan:
    name: str
    next_boundary: datetime
    reason: str


def location_name(event):
    location = event.get('location')
    if not isinstance(location, str) or not location.strip() or any(ord(c) < 32 for c in location):
        raise Failure('activity_location_invalid')
    location = ' '.join(location.split())
    return None if any(marker in location for marker in ('@', '｜')) else location


def required_name(prefix, base_name, max_name_bytes):
    name = prefix + '｜' + base_name
    if len(name.encode()) > max_name_bytes:
        raise Failure('group_name_budget_invalid')
    return name


def optional_location(prefix, fallback, location, base_name, max_name_bytes):
    if location:
        candidate = prefix + '@' + location + '｜' + base_name
        if len(candidate.encode()) <= max_name_bytes:
            return candidate
    return required_name(fallback, base_name, max_name_bytes)


def common_location(events):
    locations = [location_name(event) for _, event in events]
    return locations[0] if locations and locations[0] and all(value == locations[0] for value in locations) else None


def event_clock(value):
    return value.strftime('%H:%M')


def plan_name(events, base_name, now, zone='Asia/Shanghai', max_name_bytes=96):
    local = now.astimezone(ZoneInfo(zone))
    today = local.date()
    midnight = datetime.combine(today + timedelta(days=1), day_time(), local.tzinfo)
    boundaries, today_events, future = [midnight], [], {1: [], 2: []}
    ongoing = []
    for event in events:
        if event.get('bot_enabled') is not True:
            continue
        lifecycle = event.get('lifecycle')
        if lifecycle not in ('scheduled', 'ongoing', 'ended', 'cancelled'):
            raise Failure('activity_state_invalid')
        if lifecycle in ('ended', 'cancelled') or event.get('archived_at') or event.get('status') in ('cancelled', 'deleted'):
            continue
        start = moment(event.get('starts_at'))
        end = moment(event['ends_at']) if event.get('ends_at') else None
        if end and end < start:
            raise Failure('activity_time_invalid')
        for boundary in (start, end):
            if boundary and boundary > now:
                boundaries.append(boundary)
        if end and end <= now:
            continue
        local_start = start.astimezone(local.tzinfo)
        if start <= now:
            ongoing.append((local_start, event))
            continue
        day = (local_start.date() - today).days
        if day == 0:
            today_events.append((local_start, event))
        elif day in future and start > now:
            future[day].append((local_start, event))
    next_boundary = min(boundaries)
    if ongoing:
        ongoing.sort(key=lambda item: (item[0], item[1].get('id', '')))
        if len(ongoing) == 1:
            name = optional_location('进行中', '活动进行中', location_name(ongoing[0][1]), base_name, max_name_bytes)
        else:
            prefix = f'{len(ongoing)}场进行中'
            name = optional_location(prefix, prefix, common_location(ongoing), base_name, max_name_bytes)
        return Plan(name, next_boundary, 'ongoing')
    if today_events:
        today_events.sort(key=lambda item: (item[0], item[1].get('id', '')))
        clock = event_clock(today_events[0][0])
        if len(today_events) == 1:
            name = optional_location(f'今{clock}', f'今{clock}有活动', location_name(today_events[0][1]), base_name, max_name_bytes)
        else:
            prefix = f'今{len(today_events)}场·{clock}起'
            name = optional_location(prefix, prefix, common_location(today_events), base_name, max_name_bytes)
        return Plan(name, next_boundary, 'today')
    if future[1]:
        tomorrow = sorted(future[1], key=lambda item: (item[0], item[1].get('id', '')))
        clock = event_clock(tomorrow[0][0])
        if len(tomorrow) == 1:
            name = optional_location(f'明{clock}', f'明{clock}有活动', location_name(tomorrow[0][1]), base_name, max_name_bytes)
        else:
            prefix = f'明{len(tomorrow)}场·{clock}起'
            name = optional_location(prefix, prefix, common_location(tomorrow), base_name, max_name_bytes)
        return Plan(name, next_boundary, 'upcoming')
    if future[2]:
        return Plan(required_name('后天有活动', base_name, max_name_bytes), next_boundary, 'upcoming')
    return Plan(base_name, next_boundary, 'none')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class API:
    def __init__(self, config):
        self.config = config
        self.opener = urllib.request.build_opener(NoRedirect())

    def request(self, url, token, payload=None, timeout=10):
        data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode()
        req = urllib.request.Request(url, data=data, headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        try:
            with self.opener.open(req, timeout=timeout) as response:
                body = response.read(4 * 1024 * 1024 + 1)
                if len(body) > 4 * 1024 * 1024:
                    raise Failure('response_too_large')
                return json.loads(body, object_pairs_hook=unique_object)
        except urllib.error.HTTPError as error:
            code = error.code
            error.close()
            raise Failure('http_error', code) from None
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            raise Failure('request_failed') from None

    def events(self, group=None):
        if self.config.version == 2:
            return self.scoped_events(group)
        if group is not None:
            raise Failure('activity_source_scope_invalid')
        found, total, offset, seen = [], None, 0, set()
        deadline = time.monotonic() + 30
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or offset in seen:
                raise Failure('activity_snapshot_incomplete')
            seen.add(offset)
            page = self.request(self.config.api_url + '/events?' + urllib.parse.urlencode({'limit': 100, 'offset': offset}), self.config.api_key, timeout=min(10, remaining))
            if not isinstance(page, dict) or page.get('api_version') != 1 or not isinstance(page.get('events'), list) or type(page.get('total')) is not int or page['total'] < 0:
                raise Failure('activity_response_invalid')
            if total is not None and total != page['total']:
                raise Failure('activity_snapshot_changed')
            total = page['total']
            found.extend(page['events'])
            offset = page.get('next_offset')
            if offset is None:
                break
            if type(offset) is not int or offset <= 0 or not page['events']:
                raise Failure('activity_response_invalid')
        if any(not isinstance(e, dict) or not isinstance(e.get('id'), str) or type(e.get('bot_enabled')) is not bool for e in found) or len(found) != total or len({e['id'] for e in found}) != total:
            raise Failure('activity_snapshot_incomplete')
        return found

    def scoped_events(self, group):
        if group not in self.config.groups or not group.source_group_id:
            raise Failure('activity_source_scope_invalid')
        page = self.request(self.config.api_url + '/groups/' + group.source_group_id + '/group-name/events', group.api_key)
        fields = {'group_id', 'id', 'location', 'starts_at', 'ends_at', 'lifecycle', 'status', 'archived_at', 'bot_enabled'}
        if not isinstance(page, dict) or set(page) != {'api_version', 'group_id', 'snapshot', 'events'} or type(page['api_version']) is not int or page['api_version'] != 2 or page['group_id'] != group.source_group_id or not isinstance(page['snapshot'], str) or not re.fullmatch('[a-f0-9]{64}', page['snapshot']) or not isinstance(page['events'], list) or len(page['events']) > 10000:
            raise Failure('activity_response_invalid')
        events = page['events']
        if any(not isinstance(e, dict) or set(e) != fields or e['group_id'] != group.source_group_id or not isinstance(e['id'], str) or not re.fullmatch('[A-Za-z0-9_-]{1,128}', e['id']) or type(e['bot_enabled']) is not bool or e['bot_enabled'] is not True for e in events) or len({e['id'] for e in events}) != len(events):
            raise Failure('activity_source_scope_invalid')
        for event in events:
            if event['lifecycle'] not in ('scheduled', 'ongoing', 'ended', 'cancelled') or event['status'] not in ('open', 'closed', 'cancelled') or event['archived_at'] is not None and not isinstance(event['archived_at'], str):
                raise Failure('activity_response_invalid')
            location_name(event)
            start = moment(event['starts_at'])
            if event['ends_at'] is not None and moment(event['ends_at']) < start:
                raise Failure('activity_time_invalid')
        return events

    def onebot(self, action, params=None):
        result = self.request(self.config.onebot_url, self.config.onebot_token, {'action': action, 'params': params or {}})
        if not isinstance(result, dict) or result.get('status') != 'ok' or result.get('retcode') != 0:
            code = result.get('retcode') if isinstance(result, dict) else None
            raise Failure('onebot_' + action, code if type(code) is int else None)
        return result.get('data')


class Reminder:
    def __init__(self, config, directory, api=None, logger=None):
        self.config, self.directory, self.api = config, directory, api or API(config)
        self.log = logger or (lambda event, **fields: print(json.dumps({'at': stamp(), 'event': event, **fields}, ensure_ascii=False), flush=True))
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        scoped = config.version == 2
        self.state_path, self.status_path = directory / ('scoped-state.json' if scoped else 'state.json'), directory / ('scoped-status.json' if scoped else 'status.json')
        if directory.stat().st_mode & 0o077:
            raise Failure('state_directory_permissions')
        self.lock = (directory / '.lock').open('a')
        os.chmod(directory / '.lock', 0o600)
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.lock.close()
            raise Failure('another_worker_running') from None
        try:
            self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {'version': config.version, 'groups': {}}
            if self.state.get('version') != config.version or not isinstance(self.state.get('groups'), dict) or self.state_path.exists() and self.state_path.stat().st_mode & 0o077:
                raise ValueError()
            for item in self.state['groups'].values():
                if not isinstance(item, dict) or not isinstance(item.get('managed_name'), str) or type(item.get('paused')) is not bool or ('pending_name' in item and not isinstance(item['pending_name'], str)):
                    raise ValueError()
            if scoped:
                binding = hashlib.sha256(json.dumps({'api_url': config.api_url, 'account_id': config.account_id}, sort_keys=True).encode()).hexdigest()
                if self.state_path.exists() and self.state.get('binding') != binding:
                    raise ValueError()
                self.state['binding'] = binding
                by_destination = {g.group_id: g.source_group_id for g in config.groups}
                by_source = {g.source_group_id: g.group_id for g in config.groups}
                for source, item in self.state['groups'].items():
                    destination = item.get('group_id')
                    if not re.fullmatch('g_[a-f0-9]{32}', source) or type(destination) is not int or destination <= 0 or source in by_source and destination != by_source[source] or destination in by_destination and source != by_destination[destination]:
                        raise ValueError()
        except (TypeError, ValueError, OSError, AttributeError):
            self.close()
            raise Failure('state_invalid') from None

    def close(self):
        self.lock.close()

    def save(self):
        write_json(self.state_path, self.state)

    def names(self):
        result = self.api.onebot('get_group_list')
        if not isinstance(result, list):
            raise Failure('group_list_invalid')
        return {g['group_id']: g['group_name'] for g in result if isinstance(g, dict) and type(g.get('group_id')) is int and isinstance(g.get('group_name'), str)}

    def cycle(self, now=None, dry_run=False, resume=None, source_groups=None):
        now = now or datetime.now(timezone.utc)
        selected = self.config.groups
        source_failures, source_counts = {}, {}
        if self.config.version == 2:
            if source_groups is not None:
                if not set(source_groups).issubset({g.source_group_id for g in selected}):
                    raise Failure('activity_source_scope_invalid')
                selected = tuple(g for g in selected if g.source_group_id in source_groups)
            plans = {}
            for group in selected:
                try:
                    events = self.api.events(group)
                    plans[group.group_id] = plan_name(events, group.base_name, now, self.config.timezone, self.config.max_name_bytes)
                    source_counts[group.source_group_id] = len(events)
                except Failure as error:
                    source_failures[group.group_id] = error
        else:
            if source_groups is not None:
                raise Failure('activity_source_scope_invalid')
            events = self.api.events()
            plans = {g.group_id: plan_name(events, g.base_name, now, self.config.timezone, self.config.max_name_bytes) for g in selected}
        login, status = self.api.onebot('get_login_info'), self.api.onebot('get_status')
        if not isinstance(login, dict) or str(login.get('user_id')) != str(self.config.account_id):
            raise Failure('wrong_qq_account')
        if not isinstance(status, dict) or status.get('online') is not True or status.get('good') is not True:
            raise Failure('qq_offline')
        current = self.names()
        states = json.loads(json.dumps(self.state)) if dry_run else self.state
        outcomes = []
        for group in selected:
            if group.group_id in source_failures:
                error = source_failures[group.group_id]
                outcomes.append({'group_id': group.group_id, 'source_group_id': group.source_group_id, 'status': 'failed', 'kind': error.kind})
                continue
            key = group.source_group_id if self.config.version == 2 else str(group.group_id)
            plan = plans[group.group_id]
            actual = current.get(group.group_id)
            item = states['groups'].setdefault(key, {'managed_name': group.initial_name, 'paused': False, **({'group_id': group.group_id} if self.config.version == 2 else {})})
            if actual is None:
                outcomes.append({'group_id': group.group_id, 'status': 'missing'})
                continue
            if resume == group.group_id and not dry_run:
                item.update(managed_name=actual, paused=False)
                item.pop('pending_name', None)
                self.save()
                self.log('resumed', group_id=group.group_id)
            pending = item.get('pending_name')
            if pending and actual == pending and not item.get('paused'):
                item.update(managed_name=actual, last_success_at=stamp(now))
                item.pop('pending_name', None)
                if not dry_run:
                    self.save()
            if item.get('paused'):
                outcomes.append({'group_id': group.group_id, 'status': 'paused', 'desired_name': plan.name})
                continue
            if actual != item.get('managed_name'):
                item.update(paused=True, paused_at=stamp(now))
                if not dry_run:
                    self.save()
                    self.log('manual_name_change', group_id=group.group_id)
                outcomes.append({'group_id': group.group_id, 'status': 'paused', 'desired_name': plan.name})
                continue
            if dry_run:
                outcomes.append({'group_id': group.group_id, 'status': 'preview', 'current_name': actual, 'desired_name': plan.name, 'reason': plan.reason})
                continue
            if actual == plan.name:
                item.update(managed_name=actual)
                item.pop('pending_name', None)
                outcomes.append({'group_id': group.group_id, 'status': 'unchanged', 'name': actual, 'reason': plan.reason})
                continue
            item['pending_name'] = plan.name
            item['last_attempt_at'] = stamp(now)
            self.save()
            try:
                self.api.onebot('set_group_name', {'group_id': group.group_id, 'group_name': plan.name})
                verified = self.names().get(group.group_id)
                if verified != plan.name:
                    raise Failure('rename_unconfirmed')
                item.update(managed_name=plan.name, last_success_at=stamp(now))
                item.pop('pending_name', None)
                item.pop('error', None)
                self.save()
                # The managed state necessarily retains the actual group name,
                # but journald does not need a copy of activity location text.
                self.log('renamed', group_id=group.group_id, name_chars=len(plan.name), reason=plan.reason)
                outcomes.append({'group_id': group.group_id, 'status': 'renamed', 'name': plan.name, 'reason': plan.reason})
            except Failure as error:
                # Persist the possible new name before any write. The next cycle
                # reads QQ first, then recomputes the latest plan; no stale replay.
                item['error'] = {'kind': error.kind, 'code': error.code, 'at': stamp(now)}
                self.save()
                self.log('rename_failed', group_id=group.group_id, kind=error.kind, code=error.code)
                outcomes.append({'group_id': group.group_id, 'status': 'failed', 'kind': error.kind})
        if self.config.version == 2:
            sources = {g.group_id: g.source_group_id for g in selected}
            for outcome in outcomes:
                outcome['source_group_id'] = sources[outcome['group_id']]
        boundary = min((p.next_boundary for p in plans.values()), default=now + timedelta(seconds=self.config.poll_seconds))
        healthy = all(o['status'] in ('unchanged', 'renamed', 'preview') for o in outcomes)
        result = {'checked_at': stamp(now), 'healthy': healthy, 'dry_run': dry_run, 'source_events': source_counts if self.config.version == 2 else len(events), 'next_boundary': stamp(boundary), 'groups': outcomes}
        write_json(self.status_path, result)
        if not dry_run:
            self.save()
            self.log('checked', healthy=healthy, groups=len(outcomes), next_boundary=stamp(boundary))
        return result


class WebhookInbox:
    """Persist a wake-up before acknowledging it; independent of QQ ownership."""
    def __init__(self, directory, wake, log):
        self.path, self.wake, self.log = directory / 'webhook-state.json', wake, log
        self.lock = threading.Lock()
        self.state = {'version': 1, 'pending_id': None, 'recent': {}, 'received_at': None, 'processed_at': None}
        if self.path.exists():
            try:
                saved = json.loads(self.path.read_text())
                if saved['version'] != 1 or not isinstance(saved['recent'], dict):
                    raise ValueError()
                self.state = saved
            except (KeyError, ValueError, OSError):
                raise Failure('webhook_state_invalid') from None

    def accept(self, identity):
        with self.lock:
            if identity in self.state['recent']:
                return False
            recent = {**self.state['recent'], identity: time.time()}
            recent = dict(list(recent.items())[-128:])
            value = {**self.state, 'pending_id': identity, 'recent': recent, 'received_at': stamp()}
            write_json(self.path, value)
            self.state = value
        self.wake.set()
        self.log('webhook_received')
        return True

    def pending(self):
        with self.lock:
            return self.state['pending_id']

    def complete(self, identity):
        if not identity:
            return
        with self.lock:
            value = {**self.state, 'processed_at': stamp()}
            if value['pending_id'] == identity:
                value['pending_id'] = None
            write_json(self.path, value)
            self.state = value


class ScopedWebhookInbox:
    """Group-scoped durable wake-ups; legacy dedupe files remain untouched."""
    def __init__(self, directory, wake, log, config):
        self.path, self.wake, self.log = directory / 'scoped-webhook-state.json', wake, log
        self.lock = threading.Lock()
        self.secrets = {g.source_group_id: g.webhook_secret for g in config.groups}
        self.binding = hashlib.sha256(json.dumps({'api_url': config.api_url, 'account_id': config.account_id, 'groups': sorted((g.source_group_id, g.group_id) for g in config.groups)}, sort_keys=True).encode()).hexdigest()
        self.state = {'version': 2, 'binding': self.binding, 'groups': {}}
        if self.path.exists():
            try:
                saved = json.loads(self.path.read_text())
                if self.path.stat().st_mode & 0o077 or saved['version'] != 2 or saved['binding'] != self.binding or not isinstance(saved['groups'], dict) or not set(saved['groups']).issubset(self.secrets):
                    raise ValueError()
                for item in saved['groups'].values():
                    if not isinstance(item, dict) or not isinstance(item['recent'], dict) or len(item['recent']) > 128 or item['pending_id'] is not None and not valid_signal_id(item['pending_id']) or any(not valid_signal_id(identity) or type(received) not in (int, float) for identity, received in item['recent'].items()):
                        raise ValueError()
                self.state = saved
            except (KeyError, TypeError, ValueError, OSError):
                raise Failure('webhook_state_invalid') from None

    def accept(self, group_id, identity):
        if group_id not in self.secrets or not valid_signal_id(identity):
            raise ValueError()
        with self.lock:
            item = self.state['groups'].get(group_id, {'pending_id': None, 'recent': {}})
            if identity in item['recent']:
                return False
            recent = dict(list({**item['recent'], identity: time.time()}.items())[-128:])
            current = {**item, 'pending_id': identity, 'recent': recent, 'received_at': stamp()}
            value = {**self.state, 'groups': {**self.state['groups'], group_id: current}}
            write_json(self.path, value)
            self.state = value
        self.wake.set()
        self.log('webhook_received', source_group_id=group_id)
        return True

    def pending(self):
        with self.lock:
            return {group: item['pending_id'] for group, item in self.state['groups'].items() if item['pending_id']}

    def complete(self, identities, successful):
        with self.lock:
            groups = {**self.state['groups']}
            for group in successful:
                if group not in identities or group not in groups:
                    continue
                item = {**groups[group], 'processed_at': stamp()}
                if item['pending_id'] == identities[group]:
                    item['pending_id'] = None
                groups[group] = item
            value = {**self.state, 'groups': groups}
            write_json(self.path, value)
            self.state = value


def valid_signal_id(value):
    return isinstance(value, str) and bool(re.fullmatch('[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}', value))


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


class WebhookServer(HTTPServer):
    allow_reuse_address = True
    request_queue_size = 8

    def __init__(self, address, secret, sources, inbox):
        self.secret, self.sources, self.inbox = secret, sources, inbox
        super().__init__(address, WebhookHandler)

    def verify_request(self, request, client_address):
        request.settimeout(3)
        return client_address[0] in self.sources


class WebhookHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        try:
            if self.path != '/activity-changed':
                return self.respond(404)
            keys = ('Content-Length', 'X-Reminder-Timestamp', 'X-Reminder-Signature', 'Content-Type')
            if any(len(self.headers.get_all(key, [])) != 1 for key in keys) or self.headers.get('Transfer-Encoding'):
                return self.respond(400)
            length, timestamp, signature, content_type = (self.headers[key] for key in keys)
            maximum = 256 if isinstance(self.server.secret, dict) else 128
            if not re.fullmatch('[0-9]{1,3}', length) or not 1 <= int(length) <= maximum or content_type != 'application/json':
                return self.respond(400)
            if not re.fullmatch('[0-9]{10}', timestamp) or abs(time.time() - int(timestamp)) > 60:
                return self.respond(401)
            body = self.rfile.read(int(length))
            if len(body) != int(length):
                return self.respond(400)
            value = json.loads(body, object_pairs_hook=unique_object)
            scoped = isinstance(self.server.secret, dict)
            fields = {'version', 'groupId', 'id'} if scoped else {'version', 'id'}
            if not isinstance(value, dict) or set(value) != fields or type(value['version']) is not int or value['version'] != (2 if scoped else 1) or not valid_signal_id(value['id']):
                return self.respond(400)
            if scoped:
                if not isinstance(value['groupId'], str) or not re.fullmatch('g_[a-f0-9]{32}', value['groupId']):
                    return self.respond(400)
                secret = self.server.secret.get(value['groupId'])
                if not secret:
                    return self.respond(401)
            else:
                secret = self.server.secret
            expected = hmac.new(secret.encode(), timestamp.encode() + b'\n' + body, hashlib.sha256).hexdigest()
            if not re.fullmatch('[a-f0-9]{64}', signature) or not hmac.compare_digest(expected, signature):
                return self.respond(401)
            if scoped:
                self.server.inbox.accept(value['groupId'], value['id'])
            else:
                self.server.inbox.accept(value['id'])
            ack = hmac.new(secret.encode(), b'ack\n' + timestamp.encode() + b'\n' + body, hashlib.sha256).hexdigest()
            return self.respond(202, ack)
        except (ValueError, KeyError, TypeError, UnicodeDecodeError):
            self.respond(400)
        except OSError:
            # Never ACK a wake-up that could not be persisted.
            try:
                self.respond(503)
            except OSError:
                pass

    def respond(self, status, ack=None):
        self.send_response(status)
        self.send_header('Content-Length', '0')
        self.send_header('Connection', 'close')
        if ack:
            self.send_header('X-Reminder-Ack', ack)
        self.end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True, type=Path)
    parser.add_argument('--state-directory', required=True, type=Path)
    parser.add_argument('--once', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--resume-group', type=int)
    args = parser.parse_args()
    if args.resume_group and not args.once:
        parser.error('--resume-group requires --once; stop the service first')
    worker, server, server_thread = None, None, None
    try:
        config = Config.load(args.config)
        if args.resume_group and args.resume_group not in {g.group_id for g in config.groups}:
            raise Failure('resume_group_not_configured')
        worker = Reminder(config, args.state_directory)
        stopped, wake = threading.Event(), threading.Event()
        def stop(*_):
            stopped.set()
            wake.set()
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, stop)
        inbox = None
        if config.webhook_port and not args.once:
            inbox = ScopedWebhookInbox(args.state_directory, wake, worker.log, config) if config.version == 2 else WebhookInbox(args.state_directory, wake, worker.log)
            secret = inbox.secrets if config.version == 2 else config.webhook_secret
            server = WebhookServer((config.webhook_host, config.webhook_port), secret, config.webhook_sources, inbox)
            server_thread = threading.Thread(target=server.serve_forever, daemon=True)
            server_thread.start()
            worker.log('webhook_listening')
        failures, last_started, next_poll = 0, 0, 0
        worker.log('started', dry_run=args.dry_run, poll_seconds=config.poll_seconds, configured_groups=len(config.groups))
        while not stopped.is_set():
            if stopped.wait(max(0, 1 - (time.monotonic() - last_started))):
                break
            last_started = time.monotonic()
            wake.clear()
            pending = inbox.pending() if inbox else None
            delay = config.poll_seconds
            try:
                subset = tuple(pending) if config.version == 2 and pending and time.monotonic() < next_poll else None
                result = worker.cycle(dry_run=args.dry_run, resume=args.resume_group, source_groups=subset)
                if config.version == 2:
                    if subset is None:
                        next_poll = time.monotonic() + config.poll_seconds
                    if pending and not args.dry_run:
                        successful = [g['source_group_id'] for g in result['groups'] if g['status'] in ('unchanged', 'renamed')]
                        inbox.complete(pending, successful)
                elif pending and result['healthy'] and not args.dry_run:
                    inbox.complete(pending)
                    worker.log('webhook_processed')
                failures = failures + 1 if any(g['status'] == 'failed' for g in result['groups']) else 0
                until_boundary = (moment(result['next_boundary']) - datetime.now(timezone.utc)).total_seconds()
                if not failures or config.version == 2:
                    delay = min(delay, max(0.1, until_boundary))
                if config.version == 2:
                    next_poll = min(next_poll, time.monotonic() + max(0.1, until_boundary))
                    delay = min(delay, max(0.1, next_poll - time.monotonic()))
                if args.once:
                    print(json.dumps(result, ensure_ascii=False))
                    return 0 if result['healthy'] else 1
            except Failure as error:
                failures += 1
                result = {'checked_at': stamp(), 'healthy': False, 'error': {'kind': error.kind, 'code': error.code}}
                write_json(worker.status_path, result)
                worker.log('check_failed', kind=error.kind, code=error.code)
                if args.once:
                    return 1
            if failures and config.version == 1:
                delay = min(3600, config.poll_seconds * 2 ** min(failures - 1, 6))
                if inbox and inbox.pending():
                    delay = min(delay, 30)
            if config.version == 2 and inbox and inbox.pending():
                delay = min(delay, 30)
            # A burst of authenticated invalidations coalesces into latest data.
            wake.wait(max(0.1, delay))
        worker.log('stopped')
        return 0
    except Failure as error:
        print(json.dumps({'event': 'fatal', 'kind': error.kind, 'code': error.code}), flush=True)
        return 1
    finally:
        if server:
            server.shutdown()
            server.server_close()
            server_thread.join(timeout=4)
        if worker:
            worker.close()


if __name__ == '__main__':
    raise SystemExit(main())
