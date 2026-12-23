"""Stage a verified live snapshot for offline recovery; never activates it."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sqlite3
from live_backup import digest, inspect, verify


def stage(marker, output):
    marker, output = Path(marker).resolve(), Path(output)
    if not output.is_absolute() or output.exists() or output.parent.resolve() != output.parent:
        raise ValueError('New canonical offline recovery directory required')
    record = json.loads(marker.read_text())['liveMonitoring']
    source = verify(marker.parent, record, marker.name.removesuffix('.complete.json'))
    output.mkdir(mode=0o700)
    target = output / 'live-monitor.sqlite3'
    shutil.copyfile(source, target)
    target.chmod(0o600)
    with sqlite3.connect(target) as db:
        db.execute('PRAGMA journal_mode=DELETE')
        db.execute('UPDATE live_notifications SET enabled=0,revision=revision+1')
        changed = db.execute("UPDATE live_bot_outbox SET status='skipped',last_error='離線還原，備份後投遞結果待人工核對；禁止自動重送' WHERE status IN ('pending','sending')").rowcount
        db.execute('DELETE FROM live_lease')
    result = {'state': 'offline-staged', 'sourceMarkerSha256': digest(marker),
              'originalSnapshotSha256': record['sha256'], 'stagedSha256': digest(target),
              'notificationsDisabled': True, 'retiredUnresolvedNotices': changed,
              'productionActivated': False, 'latestDeliveryReviewRequired': True,
              **inspect(target)}
    (output / 'recovery.json').write_text(json.dumps(result, indent=2) + '\n')
    (output / 'recovery.json').chmod(0o600)
    return result


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument('--marker', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    print(json.dumps(stage(args.marker, args.output)))
