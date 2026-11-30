#!/usr/bin/env python3
"""Read public activities and reconcile explicitly configured QQ group names.

This independent worker neither opens the business database nor consumes outbox.
Runtime credentials, group IDs, state and source snapshots stay outside Git.
"""

import argparse
from dataclasses import dataclass, field
from datetime import datetime, time as day_time, timedelta, timezone
import fcntl
import json
import os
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


@dataclass(frozen=True)
class Group:
    group_id: int
    base_name: str
    initial_name: str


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

    @classmethod
    def load(cls, path):
        if path.stat().st_mode & 0o077:
            raise Failure('config_permissions')
        try:
            raw = json.loads(path.read_text())
            api, ob = urllib.parse.urlsplit(raw['api_url']), urllib.parse.urlsplit(raw['onebot_url'])
            if api.scheme != 'https' or not api.hostname or api.username or api.password or api.query or api.fragment:
                raise ValueError()
            if ob.scheme != 'http' or ob.hostname not in ('127.0.0.1', '::1') or ob.username or ob.password or ob.query or ob.fragment:
                raise ValueError()
            groups = []
            for item in raw['groups']:
                if not item.get('enabled', True):
                    continue
                gid, base = item['group_id'], item['base_name']
                initial = item.get('initial_name', base)
                if type(gid) is not int or gid <= 0 or not all(isinstance(n, str) and n.strip() and not any(ord(c) < 32 for c in n) for n in (base, initial)):
                    raise ValueError()
                groups.append(Group(gid, base, initial))
            if not groups or len({g.group_id for g in groups}) != len(groups):
                raise ValueError()
            poll, account = raw.get('poll_seconds', 300), raw['account_id']
            if type(poll) is not int or poll < 1 or type(account) is not int or account <= 0:
                raise ValueError()
            if not all(isinstance(raw.get(k), str) and raw[k] and not any(c.isspace() for c in raw[k]) for k in ('api_key', 'onebot_token')):
                raise ValueError()
            zone = raw.get('timezone', 'Asia/Shanghai')
            ZoneInfo(zone)
            return cls(raw['api_url'].rstrip('/'), raw['api_key'], raw['onebot_url'].rstrip('/') + '/', raw['onebot_token'], account, tuple(groups), poll, zone)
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


def plan_name(events, base_name, now, zone='Asia/Shanghai'):
    local = now.astimezone(ZoneInfo(zone))
    today = local.date()
    midnight = datetime.combine(today + timedelta(days=1), day_time(), local.tzinfo)
    boundaries, today_times, future = [midnight], set(), {1: [], 2: []}
    ongoing = False
    for event in events:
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
        if lifecycle == 'ongoing' and start <= now:
            ongoing = True
            continue
        day = (start.astimezone(local.tzinfo).date() - today).days
        if day == 0:
            # A scheduled activity whose start has passed remains a time notice;
            # only the authoritative lifecycle permits the "ongoing" label.
            today_times.add(start.astimezone(local.tzinfo).strftime('%H:%M'))
        elif day in future and start > now:
            future[day].append(start.astimezone(local.tzinfo))
    next_boundary = min(boundaries)
    if ongoing:
        return Plan(base_name + '｜活动进行中', next_boundary, 'ongoing')
    if today_times:
        return Plan(base_name + '｜今天' + '、'.join(sorted(today_times)) + '有活动', next_boundary, 'today')
    notices, ordinary = [], []
    for offset, label in ((1, '明天'), (2, '后天')):
        if not future[offset]:
            continue
        midnight_events = [d for d in future[offset] if d.hour == 0 and d.minute == 0]
        if midnight_events:
            date = midnight_events[0]
            notices.append(f'{date.month}/{date.day} 00:00有活动')
        else:
            ordinary.append(label)
    if ordinary:
        notices.append('、'.join(ordinary) + '有活动')
    if notices:
        return Plan(base_name + '｜' + '｜'.join(notices), next_boundary, 'upcoming')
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
                return json.loads(body)
        except urllib.error.HTTPError as error:
            code = error.code
            error.close()
            raise Failure('http_error', code) from None
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            raise Failure('request_failed') from None

    def events(self):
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
        if any(not isinstance(e, dict) or not isinstance(e.get('id'), str) for e in found) or len(found) != total or len({e['id'] for e in found}) != total:
            raise Failure('activity_snapshot_incomplete')
        return found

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
        self.state_path, self.status_path = directory / 'state.json', directory / 'status.json'
        self.lock = (directory / '.lock').open('a')
        os.chmod(directory / '.lock', 0o600)
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.lock.close()
            raise Failure('another_worker_running') from None
        try:
            self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {'version': 1, 'groups': {}}
            if self.state.get('version') != 1 or not isinstance(self.state.get('groups'), dict):
                raise ValueError()
            for item in self.state['groups'].values():
                if not isinstance(item, dict) or not isinstance(item.get('managed_name'), str) or type(item.get('paused')) is not bool or ('pending_name' in item and not isinstance(item['pending_name'], str)):
                    raise ValueError()
        except (ValueError, OSError, AttributeError):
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

    def cycle(self, now=None, dry_run=False, resume=None):
        now = now or datetime.now(timezone.utc)
        events = self.api.events()
        plans = {g.group_id: plan_name(events, g.base_name, now, self.config.timezone) for g in self.config.groups}
        login, status = self.api.onebot('get_login_info'), self.api.onebot('get_status')
        if not isinstance(login, dict) or str(login.get('user_id')) != str(self.config.account_id):
            raise Failure('wrong_qq_account')
        if not isinstance(status, dict) or status.get('online') is not True or status.get('good') is not True:
            raise Failure('qq_offline')
        current = self.names()
        states = json.loads(json.dumps(self.state)) if dry_run else self.state
        outcomes = []
        for group in self.config.groups:
            key, plan = str(group.group_id), plans[group.group_id]
            actual = current.get(group.group_id)
            item = states['groups'].setdefault(key, {'managed_name': group.initial_name, 'paused': False})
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
                self.log('renamed', group_id=group.group_id, name=plan.name, reason=plan.reason)
                outcomes.append({'group_id': group.group_id, 'status': 'renamed', 'name': plan.name, 'reason': plan.reason})
            except Failure as error:
                # Persist the possible new name before any write. The next cycle
                # reads QQ first, then recomputes the latest plan; no stale replay.
                item['error'] = {'kind': error.kind, 'code': error.code, 'at': stamp(now)}
                self.save()
                self.log('rename_failed', group_id=group.group_id, kind=error.kind, code=error.code)
                outcomes.append({'group_id': group.group_id, 'status': 'failed', 'kind': error.kind})
        boundary = min(p.next_boundary for p in plans.values())
        healthy = all(o['status'] in ('unchanged', 'renamed', 'preview') for o in outcomes)
        result = {'checked_at': stamp(now), 'healthy': healthy, 'dry_run': dry_run, 'source_events': len(events), 'next_boundary': stamp(boundary), 'groups': outcomes}
        write_json(self.status_path, result)
        if not dry_run:
            self.save()
            self.log('checked', healthy=healthy, groups=len(outcomes), next_boundary=stamp(boundary))
        return result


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
    worker = None
    try:
        config = Config.load(args.config)
        if args.resume_group and args.resume_group not in {g.group_id for g in config.groups}:
            raise Failure('resume_group_not_configured')
        worker = Reminder(config, args.state_directory)
        stopped = threading.Event()
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, lambda *_: stopped.set())
        failures = 0
        worker.log('started', dry_run=args.dry_run, poll_seconds=config.poll_seconds, configured_groups=len(config.groups))
        while not stopped.is_set():
            delay = config.poll_seconds
            try:
                result = worker.cycle(dry_run=args.dry_run, resume=args.resume_group)
                failures = failures + 1 if any(g['status'] == 'failed' for g in result['groups']) else 0
                until_boundary = (moment(result['next_boundary']) - datetime.now(timezone.utc)).total_seconds()
                if not failures:
                    delay = min(delay, max(0.1, until_boundary))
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
            if failures:
                delay = min(3600, config.poll_seconds * 2 ** min(failures - 1, 6))
            stopped.wait(delay)
        worker.log('stopped')
        return 0
    except Failure as error:
        print(json.dumps({'event': 'fatal', 'kind': error.kind, 'code': error.code}), flush=True)
        return 1
    finally:
        if worker:
            worker.close()


if __name__ == '__main__':
    raise SystemExit(main())
