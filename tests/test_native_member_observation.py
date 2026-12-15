"""Opt-in member observation preserves native activation/rollback configuration."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deploy'))
from native_deploy import activation_environment, group_admission_environment


class NativeMemberObservationTests(unittest.TestCase):
    record = {'release': '/fixed/bot-source', 'manifestSha256': 'a' * 64}

    def test_default_activation_retains_existing_configuration(self):
        original = b'# private\nQQBOT_APP_SECRET="synthetic-$(`credential`)"\nKANBAN_BOT_GROUP="synthetic"\nKANBAN_BOT_MEMBER_OBSERVE="0"\nQGROUP_BUILD_INFO="old"\n'
        updated = activation_environment(original, self.record, 'bot')
        self.assertIn(b'QQBOT_APP_SECRET="synthetic-$(`credential`)"\n', updated)
        self.assertIn(b'KANBAN_BOT_MEMBER_OBSERVE="0"\n', updated)
        self.assertNotIn(b'QGROUP_BUILD_INFO="old"', updated)

    def test_opt_in_replaces_only_controlled_entries_and_keeps_saved_original(self):
        original = b'QQBOT_APP_SECRET="synthetic"\nKANBAN_BOT_MEMBER_OBSERVE="0"\nKANBAN_BOT_BOUND_QQ_APP_ID="999"\n'
        updated = activation_environment(original, self.record, 'bot', True, '12345')
        self.assertIn(b'QQBOT_APP_SECRET="synthetic"\n', updated)
        self.assertEqual(updated.count(b'KANBAN_BOT_MEMBER_OBSERVE='), 1)
        self.assertIn(b'KANBAN_BOT_MEMBER_OBSERVE="1"\n', updated)
        self.assertIn(b'KANBAN_BOT_BOUND_QQ_APP_ID="12345"\n', updated)
        self.assertIn(b'KANBAN_BOT_BOUND_QQ_APP_ID="999"\n', original)

    def test_group_admission_scope_is_derived_without_exposing_or_evaluating_secrets(self):
        bot = {'QQBOT_APP_ID':'bot', 'KANBAN_BOT_GROUP':'group', 'KANBAN_BOT_MEMBER_OBSERVE':'1', 'KANBAN_BOT_BOUND_QQ_APP_ID':'12345'}
        original = b'REBUILD_QQ_APP_ID="12345"\nSECRET="$(unchanged)"\nREBUILD_GROUP_ACCESS_MODE="off"\n'
        updated = group_admission_environment(original, 'enforce', bot, '2026-12-15T16:01:11.168Z')
        self.assertIn(b'SECRET="$(unchanged)"\n', updated)
        self.assertEqual(updated.count(b'REBUILD_GROUP_ACCESS_MODE='), 1)
        self.assertIn(b'REBUILD_GROUP_ACCESS_MODE="enforce"\n', updated)
        self.assertIn(b'REBUILD_GROUP_ACCESS_QQ_APP_ID="12345"\n', updated)
        self.assertIn(b'REBUILD_GROUP_ACCESS_DIRECTORY="/var/lib/qgroup/bot-logs/membership-observation"\n', updated)
        for field in ['KANBAN_BOT_MEMBER_OBSERVE','KANBAN_BOT_BOUND_QQ_APP_ID','QQBOT_APP_ID','KANBAN_BOT_GROUP']:
            with self.assertRaises(ValueError):
                group_admission_environment(original, 'enforce', dict(bot, **{field:''}), '2026-12-15T16:01:11.168Z')
        with self.assertRaises(ValueError):
            group_admission_environment(b'REBUILD_QQ_APP_ID="999"\n', 'enforce', bot, '2026-12-15T16:01:11.168Z')
        retained = group_admission_environment(updated, 'enforce', bot)
        self.assertIn(b'REBUILD_GROUP_ACCESS_SINCE="2026-12-15T16:01:11.168Z"', retained)
        with self.assertRaises(ValueError):
            group_admission_environment(updated, 'enforce', bot, '2026-12-16T00:00:00Z')
        disabled = group_admission_environment(updated, 'off', {})
        self.assertIn(b'REBUILD_GROUP_ACCESS_SINCE="2026-12-15T16:01:11.168Z"', disabled)
        for since in [None, '', 'invalid', '2026-02-30T00:00:00Z', '2026-12-15T16:01:11Z\nEVIL=1']:
            with self.assertRaises(ValueError):
                group_admission_environment(original, 'enforce', bot, since)
        self.assertNotIn(b'REBUILD_GROUP_ACCESS_GROUP=', disabled)
        self.assertIn(b'SECRET="$(unchanged)"\n', disabled)

    def test_rejects_web_or_unbound_application_before_configuration_change(self):
        for service, client in [('web', '123'), ('bot', ''), ('bot', 'abc'), ('bot', '123\nQQBOT_APP_SECRET=other')]:
            with self.assertRaises(ValueError):
                activation_environment(b'original\n', self.record, service, True, client)


if __name__ == '__main__':
    unittest.main()
