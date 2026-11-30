import json
from pathlib import Path
import tempfile
import unittest
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading

from deploy.qq_group_name_reminder import API, Config, Failure, Group, Reminder, plan_name


def dt(value):
    return datetime.fromisoformat(value)


def event(start='2026-12-01T14:00:00+08:00', end='2026-12-01T19:00:00+08:00', lifecycle='scheduled', **extra):
    return {'id': 'a' * 16, 'starts_at': start, 'ends_at': end, 'lifecycle': lifecycle, 'status': 'open', 'archived_at': None, 'location': '华宇广场麦颂', 'bot_enabled': True, **extra}


class Plans(unittest.TestCase):
    def test_single_today_uses_alias_when_it_fits_and_omits_long_location(self):
        now = dt('2026-12-01T10:00:00+08:00')
        self.assertEqual(plan_name([event()], '飯糰、KK、蛋', now).name, '飯糰、KK、蛋｜今14:00有活动')
        aliases = (('华宇广场麦颂', '华宇麦颂'),)
        self.assertEqual(plan_name([event()], '飯糰、KK、蛋', now, location_aliases=aliases).name, '飯糰、KK、蛋｜今14:00@华宇麦颂')
        long = event('2026-12-01T14:30:00+08:00', location='重庆市江北区观音桥商圈华宇广场麦颂')
        self.assertEqual(plan_name([long], '飯糰、KK、蛋', now).name, '飯糰、KK、蛋｜今14:30有活动')

    def test_multiple_today_counts_events_and_only_shows_a_common_fitting_location(self):
        now = dt('2026-12-01T10:00:00+08:00')
        events = [event(location='音乐派'), event('2026-12-01T19:00:00+08:00', '2026-12-01T23:00:00+08:00', id='b' * 16, location='音乐派')]
        self.assertEqual(plan_name(events, '群', now).name, '群｜今2场·14:00起@音乐派')
        self.assertEqual(plan_name(events, '飯糰、KK、蛋', now).name, '飯糰、KK、蛋｜今2场·14:00起')
        different = [events[0], {**events[1], 'location': '华宇广场麦颂'}]
        self.assertEqual(plan_name(different, '群', now).name, '群｜今2场·14:00起')
        same_time = [events[0], {**events[0], 'id': 'c' * 16}]
        self.assertEqual(plan_name(same_time, '群', now).name, '群｜今2场·14:00起@音乐派')

    def test_disabled_events_do_not_affect_name_count_or_boundaries(self):
        now = dt('2026-12-01T10:00:00+08:00')
        enabled = event()
        disabled = event('2026-12-01T11:00:00+08:00', id='b' * 16, bot_enabled=False)
        plan = plan_name([disabled, enabled], '群', now)
        self.assertEqual(plan.name, '群｜今14:00@华宇广场麦颂')
        self.assertEqual(plan.next_boundary, dt('2026-12-01T14:00:00+08:00'))
        self.assertEqual(plan_name([disabled], '群', now).name, '群')

    def test_three_calendar_days_not_rolling_72_hours(self):
        events = [event('2026-12-03T23:30:00+08:00', '2026-12-04T01:00:00+08:00')]
        now = dt('2026-12-01T23:00:00+08:00')
        self.assertEqual(plan_name(events, '群', now).name, '群｜后天有活动')
        self.assertEqual(plan_name([event('2026-12-04T01:00:00+08:00', None)], '群', now).name, '群')

    def test_midnight_uses_explicit_date_then_ongoing_and_restores(self):
        e = event('2026-12-01T00:00:00+08:00', '2026-12-01T06:00:00+08:00')
        before = plan_name([e], '群', dt('2026-11-30T23:55:00+08:00'))
        self.assertEqual(before.name, '群｜明00:00@华宇广场麦颂')
        self.assertEqual(before.next_boundary, dt('2026-12-01T00:00:00+08:00'))
        self.assertEqual(plan_name([e], '群', dt('2026-12-01T00:01:00+08:00')).name, '群｜今00:00@华宇广场麦颂')
        e['lifecycle'] = 'ongoing'
        self.assertEqual(plan_name([e], '群', dt('2026-12-01T00:01:00+08:00')).name, '群｜进行中@华宇广场麦颂')
        self.assertEqual(plan_name([e], '群', dt('2026-12-01T06:00:00+08:00')).name, '群')

    def test_overnight_activity_survives_midnight_and_new_year(self):
        e = event('2026-12-31T23:00:00+08:00', '2027-01-01T06:00:00+08:00', 'ongoing')
        self.assertEqual(plan_name([e], '群', dt('2027-01-01T02:00:00+08:00')).name, '群｜进行中@华宇广场麦颂')
        midnight = event('2027-01-01T00:00:00+08:00', '2027-01-01T03:00:00+08:00')
        self.assertEqual(plan_name([midnight], '群', dt('2026-12-31T22:00:00+08:00')).name, '群｜明00:00@华宇广场麦颂')

    def test_expired_states_cancelled_archived_and_ended_do_not_remind(self):
        cases = [event('2026-11-29T12:00:00+08:00', '2026-11-29T17:00:00+08:00', 'ongoing'), event(status='cancelled'), event(archived_at='2026-11-30'), event(lifecycle='ended')]
        self.assertEqual(plan_name(cases, '群', dt('2026-12-01T10:00:00+08:00')).name, '群')

    def test_ongoing_with_unknown_end_requires_explicit_end(self):
        e = event('2026-11-30T23:00:00+08:00', None, 'ongoing')
        self.assertEqual(plan_name([e], '群', dt('2026-12-01T01:00:00+08:00')).reason, 'ongoing')
        e['lifecycle'] = 'ended'
        self.assertEqual(plan_name([e], '群', dt('2026-12-01T01:00:00+08:00')).reason, 'none')

    def test_next_activity_appears_after_current_ends(self):
        running = event('2026-12-01T10:00:00+08:00', '2026-12-01T12:00:00+08:00', 'ongoing')
        later = event()
        self.assertEqual(plan_name([running, later], '群', dt('2026-12-01T11:00:00+08:00')).reason, 'ongoing')
        self.assertEqual(plan_name([running, later], '群', dt('2026-12-01T12:00:00+08:00')).name, '群｜今14:00@华宇广场麦颂')

    def test_multiple_ongoing_only_counts_ongoing_and_requires_common_location(self):
        now = dt('2026-12-01T11:00:00+08:00')
        first = event('2026-12-01T09:00:00+08:00', '2026-12-01T12:00:00+08:00', 'ongoing', location='音乐派')
        second = event('2026-12-01T10:00:00+08:00', '2026-12-01T13:00:00+08:00', 'ongoing', id='b' * 16, location='音乐派')
        later = event('2026-12-01T19:00:00+08:00', id='c' * 16)
        self.assertEqual(plan_name([first, second, later], '群', now).name, '群｜2场进行中@音乐派')
        second['location'] = '华宇广场麦颂'
        self.assertEqual(plan_name([first, second, later], '群', now).name, '群｜2场进行中')

    def test_tomorrow_is_detailed_before_day_after_and_beijing_timezone_is_used(self):
        events = [event('2026-12-02T06:00:00+00:00', '2026-12-02T11:00:00+00:00'), event('2026-12-03T04:00:00+00:00', None)]
        self.assertEqual(plan_name(events, '群', dt('2026-12-01T10:00:00+08:00')).name, '群｜明14:00@华宇广场麦颂')
        self.assertEqual(plan_name([events[1]], '群', dt('2026-12-01T10:00:00+08:00')).name, '群｜后天有活动')
        self.assertEqual(plan_name([event('2026-12-01T06:00:00+00:00', None)], '群', dt('2026-12-01T10:00:00+08:00')).name, '群｜今14:00@华宇广场麦颂')

    def test_bad_active_time_aborts_plan_instead_of_restoring_name(self):
        with self.assertRaises(Failure):
            plan_name([event(start='bad')], '群', dt('2026-12-01T10:00:00+08:00'))


class Configuration(unittest.TestCase):
    def value(self, **extra):
        return {
            'api_url': 'https://example.invalid/api', 'api_key': 'PRIVATE',
            'onebot_url': 'http://127.0.0.1:3001', 'onebot_token': 'PRIVATE',
            'account_id': 111, 'groups': [{'group_id': 222, 'base_name': '測試群'}],
            **extra,
        }

    def load(self, value):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'config.json'
            path.write_text(json.dumps(value, ensure_ascii=False))
            path.chmod(0o600)
            return Config.load(path)

    def test_loads_name_budget_and_normalized_location_aliases(self):
        config = self.load(self.value(max_name_chars=20, location_aliases={' 完整  地點 ': ' 短  稱 '}))
        self.assertEqual(config.max_name_chars, 20)
        self.assertEqual(config.location_aliases, (('完整 地點', '短 稱'),))

    def test_rejects_base_that_leaves_no_location_budget(self):
        with self.assertRaises(Failure) as raised:
            self.load(self.value(groups=[{'group_id': 222, 'base_name': '固定群名真的非常非常長'}]))
        self.assertEqual(raised.exception.kind, 'config_invalid')

    def test_rejects_alias_with_group_name_delimiters(self):
        for alias in ('地點@分店', '地點｜分店'):
            with self.assertRaises(Failure) as raised:
                self.load(self.value(location_aliases={'完整地點': alias}))
            self.assertEqual(raised.exception.kind, 'config_invalid')


class FakeAPI:
    def __init__(self):
        self.activities = [event()]
        self.current = '群'
        self.writes = []
        self.account_id = 111
        self.fail_source = False
        self.fail_after_rename = False

    def events(self):
        if self.fail_source:
            raise Failure('request_failed')
        return self.activities

    def onebot(self, action, params=None):
        if action == 'get_login_info':
            return {'user_id': self.account_id}
        if action == 'get_status':
            return {'online': True, 'good': True}
        if action == 'get_group_list':
            return [{'group_id': 222, 'group_name': self.current}]
        if action == 'set_group_name':
            self.writes.append(params)
            self.current = params['group_name']
            if self.fail_after_rename:
                raise Failure('request_failed')
            return None
        raise AssertionError(action)


class Reconciliation(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.api = FakeAPI()
        self.config = Config('https://example.invalid/api', 'TEST', 'http://127.0.0.1:3001/', 'TEST', 111, (Group(222, '群', '群'),))
        self.worker = self.make_worker()
        self.now = dt('2026-12-01T10:00:00+08:00')

    def make_worker(self):
        return Reminder(self.config, self.directory, self.api, lambda *_args, **_kwargs: None)

    def tearDown(self):
        self.worker.close()
        self.temp.cleanup()

    def test_applies_only_to_configured_group_once_and_survives_restart(self):
        self.worker.cycle(self.now)
        self.worker.cycle(self.now)
        self.worker.close()
        self.worker = self.make_worker()
        self.worker.cycle(self.now)
        self.assertEqual(self.api.writes, [{'group_id': 222, 'group_name': '群｜今14:00@华宇广场麦颂'}])

    def test_source_failure_keeps_current_name_and_does_not_write(self):
        self.worker.cycle(self.now)
        self.api.fail_source = True
        with self.assertRaises(Failure):
            self.worker.cycle(self.now)
        self.assertEqual(len(self.api.writes), 1)
        self.assertEqual(self.api.current, '群｜今14:00@华宇广场麦颂')

    def test_manual_override_and_manual_restore_pause_until_explicit_resume(self):
        self.worker.cycle(self.now)
        self.api.current = '群'
        result = self.worker.cycle(self.now)
        self.assertEqual(result['groups'][0]['status'], 'paused')
        self.worker.cycle(self.now)
        self.assertEqual(len(self.api.writes), 1)
        self.worker.cycle(self.now, resume=222)
        self.assertEqual(len(self.api.writes), 2)

    def test_uncertain_success_is_read_back_after_restart_without_duplicate(self):
        self.api.fail_after_rename = True
        self.worker.cycle(self.now)
        self.worker.close()
        self.worker = self.make_worker()
        self.worker.cycle(self.now)
        self.assertEqual(len(self.api.writes), 1)
        self.assertNotIn('pending_name', self.worker.state['groups']['222'])

    def test_uncertain_operation_recomputes_latest_plan_instead_of_replaying_old_name(self):
        self.api.fail_after_rename = True
        self.worker.cycle(self.now)
        self.api.fail_after_rename = False
        self.api.activities = []
        self.worker.cycle(self.now)
        self.assertEqual([p['group_name'] for p in self.api.writes], ['群｜今14:00@华宇广场麦颂', '群'])

    def test_wrong_account_and_dry_run_never_change_group(self):
        self.api.account_id = 333
        with self.assertRaises(Failure):
            self.worker.cycle(self.now)
        self.api.account_id = 111
        self.worker.cycle(self.now, dry_run=True)
        self.assertEqual(self.api.writes, [])
        self.assertFalse(self.worker.state_path.exists())
        self.assertEqual(self.worker.state['groups'], {})

    def test_second_worker_cannot_reconcile_same_state(self):
        with self.assertRaises(Failure) as raised:
            self.make_worker()
        self.assertEqual(raised.exception.kind, 'another_worker_running')


class SnapshotValidation(unittest.TestCase):
    def test_missing_bot_sync_flag_aborts_snapshot_instead_of_restoring_names(self):
        api = API(Config('https://example.invalid/api', 'TEST'))
        row = event(); row.pop('bot_enabled')
        api.request = lambda *_args, **_kwargs: {'api_version': 1, 'events': [row], 'total': 1, 'next_offset': None}
        with self.assertRaises(Failure) as raised:
            api.events()
        self.assertEqual(raised.exception.kind, 'activity_snapshot_incomplete')

    def test_pagination_cannot_silently_drop_or_duplicate_activity(self):
        api = API(Config('https://example.invalid/api', 'TEST'))
        pages = iter([
            {'api_version': 1, 'events': [event()], 'total': 2, 'next_offset': 1},
            {'api_version': 1, 'events': [event()], 'total': 2, 'next_offset': None},
        ])
        api.request = lambda *_args, **_kwargs: next(pages)
        with self.assertRaises(Failure):
            api.events()

    def test_complete_snapshot_preserves_every_activity(self):
        api = API(Config('https://example.invalid/api', 'TEST'))
        events = [event(), event(id='b' * 16)]
        api.request = lambda *_args, **_kwargs: {'api_version': 1, 'events': events, 'total': 2, 'next_offset': None}
        self.assertEqual(api.events(), events)


class HTTPTransport(unittest.TestCase):
    def test_onebot_posts_action_to_root_with_private_auth(self):
        observed = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_POST(self):
                observed.append((self.path, self.headers.get('Authorization'), json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
                body = json.dumps({'status': 'ok', 'retcode': 0, 'data': {'online': True, 'good': True}}).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            api = API(Config('https://example.invalid', 'PRIVATE_API', f'http://127.0.0.1:{server.server_port}/', 'PRIVATE_OB'))
            self.assertTrue(api.onebot('get_status')['online'])
            self.assertEqual(observed, [('/', 'Bearer PRIVATE_OB', {'action': 'get_status', 'params': {}})])
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_redirect_does_not_forward_credentials_or_log_response(self):
        paths = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                paths.append(self.path)
                self.send_response(302)
                self.send_header('Location', '/leak?secret=PRIVATE_API')
                self.send_header('Content-Length', '0')
                self.end_headers()

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            api = API(Config('https://example.invalid', 'PRIVATE_API'))
            with self.assertRaises(Failure) as raised:
                api.request(f'http://127.0.0.1:{server.server_port}/', 'PRIVATE_API')
            self.assertEqual(paths, ['/'])
            self.assertEqual(raised.exception.kind, 'http_error')
            self.assertEqual(raised.exception.code, 302)
            self.assertNotIn('PRIVATE_API', str(raised.exception))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == '__main__':
    unittest.main()
