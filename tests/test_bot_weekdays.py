"""Weekdays use the same local calendar dates as the card's displayed time."""
import unittest

from qgroup_core import bot_outbox


class WeekdayTests(unittest.TestCase):
    def test_calendar_validation_and_all_weekdays(self):
        for offset, weekday in enumerate('一二三四五六日'):
            day = '2026-12-%02d' % (7 + offset)
            self.assertEqual(bot_outbox.local_date(day), day + ' 星期' + weekday)
        self.assertEqual(bot_outbox.local_date('2028-02-29'), '2028-02-29 星期二')
        self.assertEqual(bot_outbox.local_date('0001-01-01'), '0001-01-01 星期一')
        for value in ('0000-01-01', '2026-02-29', '2026-13-01', '2026-12-00', '待投票确定', ''):
            self.assertEqual(bot_outbox.local_date(value), value)

    def test_timezone_midnight_and_naive_wall_time(self):
        self.assertEqual(bot_outbox.local_time('2026-12-06T16:30:00Z', 'Asia/Taipei'),
                         '2026-12-07 星期一 00:30')
        self.assertEqual(bot_outbox.local_time('2026-12-07T01:30:00Z', 'America/New_York'),
                         '2026-12-06 星期日 20:30')
        self.assertEqual(bot_outbox.local_time('2026-12-31T16:30:00Z', 'Asia/Tokyo'),
                         '2027-01-01 星期五 01:30')
        self.assertEqual(bot_outbox.local_time('2026-03-08T02:30:00', 'America/New_York'),
                         '2026-03-08 星期日 02:30')

    def test_legacy_context_comparison_does_not_change_saved_dates(self):
        event = dict(starts_at='2026-12-07T19:00:00', timezone='Asia/Taipei', lifecycle='scheduled')
        for start in ('2026-12-07 19:00', '2026-12-07 星期一 19:00'):
            context = dict(starts_at=start)
            self.assertEqual(bot_outbox.delivery_context(context, event)['_countdown_event'], event)
            self.assertEqual(context, dict(starts_at=start))
            changed = dict(event, starts_at='2026-12-08T19:00:00')
            self.assertIsNone(bot_outbox.delivery_context(context, changed)['_countdown_event'])
