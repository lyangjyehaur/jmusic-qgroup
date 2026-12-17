import sqlite3
import unittest
import public_api
from qgroup_core.common import APIError


class LegacyPartnerGroupGuard(unittest.TestCase):
    def test_all_legacy_paths_refuse_group_storage_before_any_business_query(self):
        db = sqlite3.connect(':memory:')
        try:
            db.execute('CREATE TABLE groups(id TEXT PRIMARY KEY)')
            db.execute("INSERT INTO groups VALUES('g_' || 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')")
            db.execute('PRAGMA query_only=ON')
            for suffix in ('', '/events', '/events/0123456789abcdef', '/events/0123456789abcdef/participants', '/events/0123456789abcdef/rooms'):
                with self.subTest(suffix=suffix), self.assertRaises(APIError) as raised:
                    public_api.read(db, public_api.PREFIX + suffix, '')
                self.assertEqual(raised.exception.status, 503)
        finally:
            db.close()

    def test_legacy_index_still_requires_no_new_schema_or_migration(self):
        db = sqlite3.connect(':memory:')
        try:
            db.execute('PRAGMA query_only=ON')
            self.assertEqual(public_api.read(db, public_api.PREFIX, '')['api_version'], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM sqlite_master').fetchone()[0], 0)
        finally:
            db.close()
