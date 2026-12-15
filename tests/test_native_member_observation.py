"""Opt-in member observation preserves native activation/rollback configuration."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'deploy'))
from native_deploy import activation_environment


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

    def test_rejects_web_or_unbound_application_before_configuration_change(self):
        for service, client in [('web', '123'), ('bot', ''), ('bot', 'abc'), ('bot', '123\nQQBOT_APP_SECRET=other')]:
            with self.assertRaises(ValueError):
                activation_environment(b'original\n', self.record, service, True, client)


if __name__ == '__main__':
    unittest.main()
