import json
import sqlite3
import unittest
from preview_sanitizer import sanitize


class SanitizerTests(unittest.TestCase):
    def test_schema22_children_credentials_and_history(self):
        db = sqlite3.connect(':memory:')
        db.executescript('''
          PRAGMA foreign_keys=ON;
          CREATE TABLE users(id TEXT PRIMARY KEY,token_hash TEXT,nickname TEXT);
          CREATE TABLE browser_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT REFERENCES users);
          CREATE TABLE request_results(user_id TEXT,request_key TEXT,PRIMARY KEY(user_id,request_key));
          CREATE TABLE group_request_result_scopes(user_id TEXT,request_key TEXT,FOREIGN KEY(user_id,request_key) REFERENCES request_results);
          CREATE TRIGGER immutable_scopes BEFORE DELETE ON group_request_result_scopes BEGIN SELECT RAISE(ABORT,'append-only');END;
          CREATE TABLE events(invite_token TEXT,bot_enabled INTEGER);
          CREATE TABLE bot_outbox(id INTEGER);
          CREATE TABLE music_legacy_profiles(pin_hash TEXT);
          CREATE TABLE history(payload_json TEXT);
          CREATE TRIGGER immutable_history BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'immutable');END;
          INSERT INTO users VALUES('a','live-token','original');
          INSERT INTO browser_sessions VALUES('live-session','a');
          INSERT INTO request_results VALUES('a','request');
          INSERT INTO group_request_result_scopes VALUES('a','request');
          INSERT INTO events VALUES('live-invitation',1);
          INSERT INTO bot_outbox VALUES(1);
          INSERT INTO music_legacy_profiles VALUES('live-pin');
        ''')
        db.execute('INSERT INTO history VALUES(?)', (json.dumps({'title':'keep','nested':{'pin_hash':'live','token':'live'}}),))
        result = sanitize(db)
        self.assertTrue(result['deliveryDisabled'])
        self.assertIsNone(db.execute('PRAGMA foreign_key_check').fetchone())
        self.assertEqual(db.execute('SELECT nickname FROM users').fetchone()[0], 'original')
        self.assertNotEqual(db.execute('SELECT token_hash FROM users').fetchone()[0], 'live-token')
        self.assertEqual(db.execute('SELECT count(*) FROM group_request_result_scopes').fetchone()[0], 0)
        self.assertEqual(db.execute('SELECT count(*) FROM request_results').fetchone()[0], 0)
        self.assertEqual(db.execute('SELECT bot_enabled FROM events').fetchone()[0], 0)
        self.assertEqual(db.execute('SELECT pin_hash FROM music_legacy_profiles').fetchone()[0], '')
        self.assertEqual(json.loads(db.execute('SELECT payload_json FROM history').fetchone()[0]), {'title':'keep','nested':{'pin_hash':'','token':''}})
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute("UPDATE history SET payload_json='{}'")
        db.close()


if __name__ == '__main__':
    unittest.main()
