#!/usr/bin/env python3
"""Capture a schema22, credential-free private snapshot without live writes."""
import argparse
import gzip
import hashlib
import json
import pathlib
import subprocess
import sys

REMOTE = r'''
import base64, datetime, gzip, hashlib, json, os, pathlib, secrets, shutil, sqlite3
os.umask(0o077)
source = pathlib.Path('/var/lib/qgroup-unified/data/kanban.sqlite3')
root = pathlib.Path('/var/lib/qgroup-runtime-maintenance') / ('mini-preview-capture-' + secrets.token_hex(12))
root.mkdir(mode=0o700)
def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024*1024), b''):
            h.update(chunk)
    return h.hexdigest()
def authority():
    env = {}
    for line in pathlib.Path('/etc/qgroup-native/web.env').read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            k, v = line.split('=', 1); env[k.strip()] = v.strip().strip('"\'')
    folder = pathlib.Path(env['REBUILD_ERASURE_AUTHORITY_ROOT'])
    raw = (folder/'authority-manifest.json').read_bytes(); pin = hashlib.sha256(raw).hexdigest()
    if pin != env['REBUILD_ERASURE_AUTHORITY_MANIFEST_SHA256']:
        raise RuntimeError('Authority pin differs')
    manifest = json.loads(raw); headRaw = (folder/'authority-head.json').read_bytes(); head = json.loads(headRaw)
    checkpoint = pathlib.Path(env['REBUILD_ERASURE_AUTHORITY_CHECKPOINT'])
    if digest(checkpoint) != manifest['checkpointSha256'] or head['authoritySha256'] != pin:
        raise RuntimeError('Authority checkpoint/head differs')
    ledgers = {}; files = {'authority-manifest.json': raw, 'authority-head.json': headRaw}
    for row in manifest['baseline']:
        data = (folder/row['path']).read_bytes()
        if len(data) != row['size'] or hashlib.sha256(data).hexdigest() != row['sha256']:
            raise RuntimeError('Authority baseline differs')
        ledgers[row['domain']] = data; files[row['path']] = data
    previous = pin
    records = sorted((folder/'records').iterdir())
    if len(records) != head['sequence'] or head['sequence'] > 100000:
        raise RuntimeError('Authority publication incomplete')
    for i, path in enumerate(records, 1):
        if path.name != str(i).zfill(12)+'.json':
            raise RuntimeError('Authority inventory differs')
        rawRecord = path.read_bytes(); row = json.loads(rawRecord)
        if row['authoritySha256'] != pin or row['sequence'] != i or row['previousRecordSha256'] != previous:
            raise RuntimeError('Authority record chain differs')
        suffix = base64.b64decode(row['suffixBase64'], validate=True)
        ledgers[row['domain']] += suffix
        if len(ledgers[row['domain']]) != row['ledgerSize'] or hashlib.sha256(ledgers[row['domain']]).hexdigest() != row['ledgerSha256']:
            raise RuntimeError('Authority record ledger differs')
        previous = hashlib.sha256(rawRecord).hexdigest(); files['records/'+path.name] = rawRecord
    if head['recordSha256'] != (previous if records else None):
        raise RuntimeError('Authority last record differs')
    for domain, data in ledgers.items():
        if head['ledgers'][domain] != {'size':len(data), 'sha256':hashlib.sha256(data).hexdigest()}:
            raise RuntimeError('Authority head ledger differs')
    if source.with_suffix('.erasures.jsonl').read_bytes() != ledgers['unified']:
        raise RuntimeError('Live ledger differs from retained authority')
    return files, ledgers['unified'], checkpoint, pin
try:
    before, ledger, checkpoint, pin = authority()
    live = sqlite3.connect('file:'+str(source)+'?mode=ro', uri=True, timeout=10)
    copy = sqlite3.connect(root/'state.sqlite3')
    live.backup(copy, pages=128, sleep=0.01); live.close()
    copy.execute('PRAGMA journal_mode=DELETE')
    if copy.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or copy.execute('PRAGMA foreign_key_check').fetchone() is not None:
        raise RuntimeError('Source snapshot integrity/FK check failed')
    if copy.execute('SELECT version FROM rebuild_schema').fetchone() != (22,):
        raise RuntimeError('Expected schema22')
    fixed = sqlite3.connect('file:'+str(checkpoint)+'?mode=ro', uri=True)
    if fixed.execute('SELECT lineage_id FROM rebuild_storage WHERE id=1').fetchone() != copy.execute('SELECT lineage_id FROM rebuild_storage WHERE id=1').fetchone():
        raise RuntimeError('Snapshot checkpoint lineage differs')
    fixed.close()
    # Full nonempty intent signature/receipt verification requires the application reader.
    # Refuse that case here instead of assuming markers prove applied deletion.
    if ledger.strip() or copy.execute('SELECT count(*) FROM erasure_applied').fetchone()[0]:
        raise RuntimeError('Nonempty unified erasure ledger requires application-reader capture')
    after, _, _, _ = authority()
    if before != after:
        raise RuntimeError('Authority changed during capture; preserve this attempt and recapture')
    counts = {t:copy.execute('SELECT count(*) FROM '+t).fetchone()[0] for t in ('users','events','attendees')}
    sanitized = sanitize(copy)
    copy.close()
    if authority()[0] != before:
        raise RuntimeError('Authority changed during sanitization')
    for name, data in before.items():
        p=root/'authority'/name; p.parent.mkdir(mode=0o700,parents=True,exist_ok=True);p.write_bytes(data)
    (root/'state.erasures.jsonl').write_bytes(ledger)
    with (root/'state.sqlite3').open('rb') as src, (root/'state.sqlite3.gz').open('wb') as dst:
        with gzip.GzipFile(filename='',mode='wb',fileobj=dst,mtime=0) as out:
            shutil.copyfileobj(src,out,1024*1024)
    databaseSHA=digest(root/'state.sqlite3'); (root/'state.sqlite3').unlink()
    release=json.loads(pathlib.Path('/opt/qgroup/release-manifest.json').read_text())
    files=[{'path':str(p.relative_to(root)),'size':p.stat().st_size,'sha256':digest(p)} for p in sorted(root.rglob('*')) if p.is_file()]
    result={'version':2,'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source':'server2 production read-only SQLite online backup','schema':22,'counts':counts,**sanitized,'databaseSha256':databaseSHA,'authorityManifestSha256':pin,'authorityStable':True,'unifiedErasureLedgerEmpty':True,'imagesCaptured':False,'frontendCommit':release.get('frontend',{}).get('commit'),'apiCommit':release.get('services',{}).get('web',{}).get('sourceCommit'),'files':files,'purpose':'Isolated mini preview API and login checks; no visual image acceptance','retireWhen':'Replaced by a verified newer snapshot and no running preview references this copy'}
    (root/'preview-snapshot.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({'root':str(root),'capturedAt':result['capturedAt'],'counts':counts}))
except BaseException as e:
    (root/'capture-failed.json').write_text(json.dumps({'state':'failed','error':type(e).__name__,'reason':str(e),'root':str(root),'rawCopyMayContainCredentials':True,'retained':True})+'\n')
    print(json.dumps({'state':'failed','root':str(root),'reason':str(e)}))
    sys.exit(1)
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destination', required=True)
    args = parser.parse_args()
    private = pathlib.Path('/Users/danersaka/Projects/qgroup/artifacts/private')
    destination = pathlib.Path(args.destination).resolve()
    if not destination.is_relative_to(private) or destination == private or destination.exists():
        parser.error('Use a new ignored directory under artifacts/private')
    destination.mkdir(mode=0o700, parents=True)
    sanitizer = pathlib.Path(__file__).with_name('preview_sanitizer.py').read_text()
    run = subprocess.run(['ssh','-o','BatchMode=yes','-o','ConnectTimeout=10','server2','python3 -'],input=sanitizer+'\nimport sys\n'+REMOTE,text=True,capture_output=True)
    (destination/'capture-command.json').write_text(json.dumps({'exitCode':run.returncode,'stdout':run.stdout,'stderr':run.stderr})+'\n')
    info = json.loads(run.stdout)
    if run.returncode:
        raise RuntimeError('Capture failed; retained remote and local failure records: '+info['root'])
    remote = info['root']
    if not __import__('re').fullmatch('/var/lib/qgroup-runtime-maintenance/mini-preview-capture-[a-f0-9]{24}',remote):
        raise RuntimeError('Unexpected capture staging path')
    subprocess.run(['scp','-q','-r','server2:'+remote+'/.',str(destination)],check=True)
    manifest = json.loads((destination/'preview-snapshot.json').read_text())
    for row in manifest['files']:
        path = destination/row['path']
        if path.is_symlink() or not path.resolve().is_relative_to(destination) or path.stat().st_size != row['size'] or hashlib.sha256(path.read_bytes()).hexdigest() != row['sha256']:
            raise RuntimeError('Transferred snapshot differs; retain both copies')
        path.chmod(0o600)
    raw=gzip.decompress((destination/'state.sqlite3.gz').read_bytes())
    if hashlib.sha256(raw).hexdigest()!=manifest['databaseSha256']:
        raise RuntimeError('Transferred SQLite gzip differs; retain both copies')
    for path in destination.rglob('*'):
        path.chmod(0o700 if path.is_dir() else 0o600)
    subprocess.run(['ssh','-o','BatchMode=yes','server2','rm -r -- '+remote],check=True)
    print(json.dumps({'destination':str(destination),'capturedAt':manifest['capturedAt'],'counts':manifest['counts'],'remotePayloadRetired':True}))


if __name__ == '__main__':
    main()
