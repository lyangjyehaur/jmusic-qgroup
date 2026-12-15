#!/usr/bin/env python3
"""Activate native releases, preserving data and independent service versions."""
import argparse
import copy
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import sqlite3
import subprocess
import tempfile
import time
from datetime import datetime, timezone

from native_release import atomic_json, digest, install, verify
from frontend_release import activate as activate_frontend, verify as verify_frontend

NATIVE = Path('/opt/qgroup-native')
ENV = Path('/etc/qgroup-native')
MANIFEST = Path('/opt/qgroup/release-manifest.json')
UNITS = Path('/etc/systemd/system')
SERVICES = ('web', 'bot')


def command(args, timeout=180):
    return subprocess.check_output(args, text=True, stderr=subprocess.PIPE, timeout=timeout).strip()


def environment_bytes(values):
    lines = []
    for key, value in sorted(values.items()):
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key) or any(c in value for c in ('\0', '\r', '\n')):
            raise ValueError('Invalid native environment entry')
        lines.append(key + '="' + value.replace('\\', '\\\\').replace('"', '\\"') + '"')
    return ('\n'.join(lines) + '\n').encode()


def write_environment(path, values):
    path = Path(path)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.env-', delete=False) as output:
        tmp = Path(output.name)
        output.write(environment_bytes(values))
        output.flush()
        os.fsync(output.fileno())
        os.fchmod(output.fileno(), 0o600)
    os.replace(tmp, path)


def activation_environment(saved, record, service, observe=False, client_id=''):
    """Keep original configuration in preservation; opt-in changes happen stopped."""
    if observe and (service != 'bot' or not re.fullmatch(r'[0-9]+', client_id)):
        raise ValueError('Official member observation requires bot and a bound QQ APPID')
    managed = {'QGROUP_BUILD_INFO': record['release'] + '/release-source.json',
               'QGROUP_NATIVE_MANIFEST_SHA256': record['manifestSha256']}
    if observe:
        managed.update(KANBAN_BOT_MEMBER_OBSERVE='1', KANBAN_BOT_BOUND_QQ_APP_ID=client_id)
    prefixes = tuple(key + '=' for key in managed)
    lines = [line for line in saved.decode().splitlines() if not line.startswith(prefixes)]
    lines.extend(environment_bytes(managed).decode().splitlines())
    return ('\n'.join(lines) + '\n').encode()


def group_admission_environment(saved, mode, bot, since=None):
    if mode not in ('off', 'observe', 'enforce'):
        raise ValueError('Invalid group admission mode')
    original = dict(line.split('=', 1) for line in saved.decode().splitlines() if '=' in line and not line.startswith('#'))
    previous = shlex.split(original.get('REBUILD_GROUP_ACCESS_SINCE', ''))
    if since is None:
        since = previous[0] if len(previous) == 1 else None
    if previous and (len(previous) != 1 or since != previous[0]):
        raise ValueError('The fixed admission start cannot change on later activations')
    if since is not None:
        if not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z', since):
            raise ValueError('Invalid fixed group admission start')
        datetime.fromisoformat(since.replace('Z', '+00:00'))
    if mode != 'off' and since is None:
        raise ValueError('Set the initial fixed group admission start explicitly')
    values = {'REBUILD_GROUP_ACCESS_MODE': mode}
    if since is not None:
        values['REBUILD_GROUP_ACCESS_SINCE'] = since
    if mode != 'off':
        client = bot.get('KANBAN_BOT_BOUND_QQ_APP_ID', '')
        if bot.get('KANBAN_BOT_MEMBER_OBSERVE') != '1' or not re.fullmatch('[0-9]+', client):
            raise ValueError('Running official bot is not observing the bound application')
        for key in ('QQBOT_APP_ID', 'KANBAN_BOT_GROUP'):
            if not re.fullmatch('[A-Za-z0-9_-]{1,128}', bot.get(key, '')):
                raise ValueError('Invalid official group scope')
        directory = bot.get('KANBAN_BOT_LOG_DIR', '/var/lib/qgroup/bot-logs')
        if not directory.startswith('/') or any(c in directory for c in ('\n', '\r', '\x00', '"', "'", '\\')):
            raise ValueError('Invalid observation directory')
        configured = shlex.split(original.get('REBUILD_QQ_APP_ID', ''))
        if configured != [client]:
            raise ValueError('Website and bot bound QQ applications differ')
        values.update(REBUILD_GROUP_ACCESS_DIRECTORY=directory.rstrip('/') + '/membership-observation',
                      REBUILD_GROUP_ACCESS_BOT_APP_ID=bot['QQBOT_APP_ID'],
                      REBUILD_GROUP_ACCESS_QQ_APP_ID=client, REBUILD_GROUP_ACCESS_GROUP=bot['KANBAN_BOT_GROUP'])
    lines = [line for line in saved.decode().splitlines() if not line.startswith('REBUILD_GROUP_ACCESS_')]
    lines.extend(environment_bytes(values).decode().splitlines())
    return ('\n'.join(lines) + '\n').encode()


def point(path, target):
    path = Path(path)
    if path.exists() and not path.is_symlink():
        raise ValueError('Current must be a managed release symlink')
    pending = path.parent / ('.current-' + os.urandom(8).hex())
    pending.symlink_to(target)
    os.replace(pending, path)


def state(service):
    values = dict(line.split('=', 1) for line in command(['systemctl', 'show', 'qgroup-native@' + service + '.service', '--property=ActiveState,SubState,MainPID,ExecMainStartTimestamp,ExecMainStatus,NRestarts,MemoryMax,MemorySwapMax,TasksMax,CPUQuotaPerSecUSec']).splitlines())
    return dict(manager='systemd', unit='qgroup-native@' + service + '.service', mainPID=int(values['MainPID']), activeState=values['ActiveState'], subState=values['SubState'], startedAt=values['ExecMainStartTimestamp'], restartCount=int(values['NRestarts']), exitStatus=int(values['ExecMainStatus']), limits={key: values[key] for key in ('MemoryMax', 'MemorySwapMax', 'TasksMax', 'CPUQuotaPerSecUSec')})


def stopped(service):
    s = state(service)
    if s['mainPID'] != 0 or s['activeState'] not in ('inactive', 'failed'):
        raise RuntimeError('Native service has not stopped; refusing a second process')


def database_state(path):
    with sqlite3.connect('file:' + str(path) + '?mode=ro', uri=True, timeout=10) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchone():
            raise RuntimeError('Database integrity verification failed')
        schema = db.execute('SELECT version FROM rebuild_schema').fetchone()[0]
        settings = {t: db.execute('SELECT * FROM ' + t + ' ORDER BY rowid').fetchall() for t in ('bot_settings', 'bot_settings_history', 'site_settings')}
        terminal = db.execute("SELECT id,status FROM bot_outbox WHERE status IN ('sent','skipped') ORDER BY id").fetchall()
    import hashlib
    return dict(schema=schema, settingsSha256=hashlib.sha256(json.dumps(settings, sort_keys=True, default=str).encode()).hexdigest(), terminalOutbox=terminal)


def backup(folder):
    folder = Path(folder)
    before = set(folder.glob('*.complete.json'))
    command(['systemctl', 'start', 'qgroup-backup.service'])
    added = set(folder.glob('*.complete.json')) - before
    if len(added) != 1:
        raise RuntimeError('A new complete paired backup is required')
    marker = added.pop()
    m = json.loads(marker.read_text())
    for name, key in (('database', 'databaseSha256'), ('images', 'imagesSha256')):
        if digest(folder / m[name]) != m[key]:
            raise RuntimeError('Paired backup digest differs')
    retained = folder / m['retained']
    if digest(retained / 'checkpoint.sqlite3') != m['checkpointSha256'] or digest(retained / 'authority/authority-manifest.json') != m['authorityManifestSha256']:
        raise RuntimeError('Retained authority or checkpoint backup differs')
    return dict(marker=str(marker), markerSha256=digest(marker), databaseSha256=m['databaseSha256'], imagesSha256=m['imagesSha256'], authorityManifestSha256=m['authorityManifestSha256'], checkpointSha256=m['checkpointSha256'])


def confirm(service, record):
    s = state(service)
    if s['activeState'] != 'active' or s['subState'] != 'running' or not s['mainPID'] or s['restartCount']:
        raise RuntimeError('Native service did not become active without restarts')
    process = Path('/proc') / str(s['mainPID'])
    if digest(process / 'exe') != record['nodeSha256'] or (process / 'cwd').resolve() != Path(record['release']):
        raise RuntimeError('Actual native process executable or release differs')
    if process.stat().st_uid != 994:
        raise RuntimeError('Actual native service account differs')
    verify(record['release'], record['manifestSha256'], service)
    # Run the bounded health probe inside exactly the service environment and
    # mount namespace. systemctl start of the health unit does not restart runtime.
    command(['systemctl', 'start', 'qgroup-native-health@' + service + '.service'], timeout=30)
    h = json.loads(Path('/var/lib/qgroup-native-health', service + '.json').read_text())
    if not h['healthy'] or h['sourceCommit'] != record['sourceCommit'] or time.time() - datetime.fromisoformat(h['checkedAt']).timestamp() > 30:
        raise RuntimeError('Native health or source differs')
    return dict(record, **s, health='healthy')


def setup(tools_commit):
    if not re.fullmatch('[a-f0-9]{40}', tools_commit):
        raise ValueError('An approved full tools commit is required')
    source = Path(__file__).resolve().parent.parent
    # The caller archives this exact approved tools commit, never a checkout.
    pin = json.loads((source / 'native-tools-source.json').read_text())
    if pin.get('commit') != tools_commit or pin.get('source') != 'origin-main':
        raise ValueError('Archived deployment tools source differs')
    tool_target = NATIVE / 'tool-releases' / tools_commit
    tool_target.parent.mkdir(parents=True, exist_ok=True)
    if not tool_target.exists():
        shutil.copytree(source, tool_target, symlinks=True)
    point(NATIVE / 'tools', tool_target)
    for path in (NATIVE, NATIVE / 'releases', NATIVE / 'tool-releases'):
        path.chmod(0o755)
    for path in tool_target.rglob('*'):
        if not path.is_symlink():
            path.chmod(0o755 if path.is_dir() else 0o644)
    tool_target.chmod(0o755)
    ENV.mkdir(mode=0o700, exist_ok=True)
    ENV.chmod(0o700)
    health = Path('/var/lib/qgroup-native-health')
    health.mkdir(mode=0o700, exist_ok=True)
    health.chmod(0o700)
    os.chown(health, 994, 992)
    # ReadWritePaths is resolved before private bind mounts are applied. The
    # mount targets must exist on the host, including on a fresh installation.
    for target in (Path('/var/lib/qgroup'), Path('/var/lib/qgroup-frontend')):
        if target.is_symlink() or (target.exists() and not target.is_dir()):
            raise ValueError('Native storage mount target must be a directory')
        target.mkdir(mode=0o755, exist_ok=True)
    units = tool_target / 'deploy/native-systemd'
    for name in ('qgroup-native@.service', 'qgroup-native-health@.service', 'qgroup-native-health@.timer'):
        shutil.copyfile(units / name, UNITS / name)
        (UNITS / name).chmod(0o644)
    drop = UNITS / 'qgroup-native@web.service.d'
    drop.mkdir(exist_ok=True)
    shutil.copyfile(units / 'web.conf', drop / 'storage.conf')
    command(['systemd-analyze', 'verify', 'qgroup-native@web.service', 'qgroup-native@bot.service'])
    command(['systemctl', 'daemon-reload'])


def migrate(args):
    old = json.loads(MANIFEST.read_text())
    if any(old['services'][s].get('manager') == 'systemd' for s in SERVICES):
        raise ValueError('Migration expects the retained Docker version combination')
    preserve = Path(args.preservation_directory)
    if not preserve.is_absolute() or preserve.exists():
        raise ValueError('Use a new private preservation directory')
    records, retained = {}, {}
    for service in SERVICES:
        sha = getattr(args, service + '_manifest_sha256')
        artifact = getattr(args, service + '_artifact')
        m = verify(artifact, sha, service, execute=True)
        spec = json.loads(command(['docker', 'inspect', old['services'][service]['containerId']]))[0]
        if not spec['State']['Running'] or spec['State']['Health']['Status'] != 'healthy' or spec['Image'] != old['services'][service]['imageId'] or m['commit'] != old['services'][service]['sourceCommit'] or m['provenance'].get('imageId') != spec['Image']:
            raise ValueError('Actual retained image or native package source differs')
        records[service] = install(artifact, sha, service, NATIVE)
        records[service]['timezone'] = command(['docker', 'exec', spec['Id'], 'node', '-e', 'console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)'])
        retained[service] = dict(containerId=spec['Id'], imageId=spec['Image'], restartPolicy=spec['HostConfig']['RestartPolicy'])
    preserve.mkdir(mode=0o700, parents=True)
    os.chmod(preserve, 0o700)
    shutil.copy2(MANIFEST, preserve / 'release-manifest.before.json')
    atomic_json(preserve / 'retained-containers.json', retained)
    before_db = database_state(Path(old['dataDirectory']) / 'kanban.sqlite3')
    atomic_json(preserve / 'database.before.json', before_db)
    prebackup = backup(old['backupDirectory'])
    setup(args.tools_commit)
    for service in SERVICES:
        folder = NATIVE / service
        folder.mkdir(exist_ok=True, mode=0o755)
        point(folder / 'current', records[service]['release'])
        spec = json.loads(command(['docker', 'inspect', retained[service]['containerId']]))[0]
        values = dict(entry.split('=', 1) for entry in spec['Config']['Env'])
        # Preserve the original environment for proof without printing credentials.
        atomic_json(preserve / (service + '.environment.before.json'), values)
        values.update(QGROUP_BUILD_INFO=records[service]['release'] + '/release-source.json', QGROUP_NATIVE_MANIFEST_SHA256=records[service]['manifestSha256'], TZ=records[service]['timezone'])
        write_environment(ENV / (service + '.env'), values)
    changed = []
    try:
        actual = {}
        for service in SERVICES:
            changed.append(service)
            container = retained[service]['containerId']
            command(['docker', 'update', '--restart=no', container])
            command(['docker', 'stop', '--time', '15', container])
            spec = json.loads(command(['docker', 'inspect', container]))[0]
            if spec['State']['Running'] or spec['State']['OOMKilled'] or spec['State']['ExitCode'] != 0:
                raise RuntimeError('Retained service did not stop normally')
            command(['systemctl', 'start', 'qgroup-native@' + service + '.service'])
            actual[service] = confirm(service, records[service])
        after_db = database_state(Path(old['dataDirectory']) / 'kanban.sqlite3')
        if before_db['schema'] != after_db['schema'] or before_db['settingsSha256'] != after_db['settingsSha256'] or not set(map(tuple, before_db['terminalOutbox'])).issubset(set(map(tuple, after_db['terminalOutbox']))):
            raise RuntimeError('Schema, settings or terminal delivery states changed')
        postbackup = backup(old['backupDirectory'])
        for service in SERVICES:
            command(['systemctl', 'enable', 'qgroup-native@' + service + '.service'])
        result = copy.deepcopy(old)
        result.update(previousRelease=old['release'], release='native-systemd-' + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S'), scope='both', manager='systemd', services=actual, previousServices=old['services'], toolsSourceCommit=args.tools_commit, preservationDirectory=str(preserve), lastVerifiedAt=datetime.now(timezone.utc).isoformat(), migrationPerformed=False, backups=dict(before=prebackup, after=postbackup), runtimeRoot=str(NATIVE))
        result['recovery'] = dict(manager='docker', retainedContainers=retained, manifest=str(preserve / 'release-manifest.before.json'), databaseRollbackAllowed=False, requiresBothServicesStopped=True)
        result['verification'] = dict(webHealthy=True, botHealthy=True, processSourceVerified=True, noMigration=True, settingsUnchanged=True, terminalDeliveriesPreserved=True, noLiveQQTest=True)
        # Frontend and API commits remain their independently verified versions.
        atomic_json(preserve / 'release-manifest.after.json', result)
        atomic_json(MANIFEST, result)
        return dict(migrated=True, scope='both', services=actual, preservationDirectory=str(preserve), schema=after_db['schema'])
    except BaseException:
        for service in reversed(changed):
            command(['systemctl', 'stop', 'qgroup-native@' + service + '.service'])
            stopped(service)
            command(['systemctl', 'disable', 'qgroup-native@' + service + '.service'])
        for service in changed:
            saved = retained[service]
            policy = saved['restartPolicy']
            restart = policy['Name'] + ((':' + str(policy['MaximumRetryCount'])) if policy['Name'] == 'on-failure' and policy['MaximumRetryCount'] else '')
            command(['docker', 'update', '--restart=' + restart, saved['containerId']])
            command(['docker', 'start', saved['containerId']])
        raise


def activate(args):
    observe = bool(getattr(args, 'bot_member_observe', False))
    client_id = getattr(args, 'bot_bound_qq_app_id', '') or ''
    if observe and (args.service != 'bot' or not re.fullmatch(r'[0-9]+', client_id)):
        raise ValueError('Official member observation requires bot and a bound QQ APPID')
    access_mode = getattr(args, 'web_group_access_mode', None)
    access_since = getattr(args, 'web_group_access_since', None)
    if access_since is not None and access_mode is None:
        raise ValueError('A fixed admission start requires an explicit admission mode')
    if access_mode is not None and args.service != 'web':
        raise ValueError('Group admission configuration belongs to web')
    old = json.loads(MANIFEST.read_text())
    if old.get('manager') != 'systemd':
        raise ValueError('Activate native releases only after the manager migration')
    service = args.service
    other = 'bot' if service == 'web' else 'web'
    other_before = state(other)
    record = install(args.artifact, args.manifest_sha256, service, NATIVE)
    frontend = None
    frontend_root = Path(old['frontend']['root'])
    frontend_previous = os.readlink(frontend_root / 'current')
    frontend_receipt = (frontend_root / 'activation.json').read_bytes()
    if args.frontend_artifact:
        if service != 'web' or not args.frontend_manifest_sha256:
            raise ValueError('Frontend artifacts belong to an API activation')
        verify_frontend(args.frontend_artifact, args.frontend_manifest_sha256, record['sourceCommit'])
    elif service == 'web' and record['sourceCommit'] != old['services']['web']['sourceCommit']:
        raise ValueError('A new API commit needs a frontend package pinned to that API')
    # A new source requires separate application compatibility proof before this
    # command is invoked; this tool handles activation and preservation only.
    preserve = Path(args.preservation_directory)
    if not preserve.is_absolute() or preserve.exists():
        raise ValueError('Use a new private preservation directory')
    preserve.mkdir(mode=0o700, parents=True)
    atomic_json(preserve / 'release-manifest.before.json', old)
    envpath = ENV / (service + '.env')
    saved_env = envpath.read_bytes()
    next_env = activation_environment(saved_env, record, service, observe, client_id)
    if access_mode is not None:
        pid = other_before['mainPID']
        bot_env = dict(item.split('=', 1) for item in Path('/proc', str(pid), 'environ').read_bytes().decode().split('\0') if '=' in item)
        next_env = group_admission_environment(next_env, access_mode, bot_env, access_since)
    (preserve / (service + '.env.before')).write_bytes(saved_env)
    (preserve / (service + '.env.before')).chmod(0o600)
    previous = (NATIVE / service / 'current').resolve()
    prebackup = backup(old['backupDirectory'])
    try:
        command(['systemctl', 'stop', 'qgroup-native@' + service + '.service'])
        stopped(service)
        if args.frontend_artifact:
            frontend = activate_frontend(args.frontend_artifact, str(frontend_root), args.frontend_manifest_sha256, record['sourceCommit'])
        point(NATIVE / service / 'current', record['release'])
        # Preserve every credential/configuration byte, replacing only these
        # two managed entries; no shell evaluates the environment file.
        envpath.write_bytes(next_env)
        envpath.chmod(0o600)
        command(['systemctl', 'start', 'qgroup-native@' + service + '.service'])
        actual = confirm(service, record)
        if state(other)['mainPID'] != other_before['mainPID']:
            raise RuntimeError('The unaffected service process changed')
        postbackup = backup(old['backupDirectory'])
        result = copy.deepcopy(old)
        result.update(previousRelease=old['release'], release='native-' + service + '-' + record['sourceCommit'][:12] + '-' + str(int(time.time())), scope=service, previousServices=old['services'], preservationDirectory=str(preserve), lastVerifiedAt=datetime.now(timezone.utc).isoformat(), backups=dict(before=prebackup, after=postbackup))
        result['services'][service] = actual
        if frontend:
            result['frontend'] = dict(frontend, root=str(frontend_root))
            result['sourceCommit'] = record['sourceCommit']
        result['recovery'] = dict(manager='systemd', release=str(previous), environment=str(preserve / (service + '.env.before')), manifest=str(preserve / 'release-manifest.before.json'), databaseRollbackAllowed=False)
        atomic_json(preserve / 'release-manifest.after.json', result)
        atomic_json(MANIFEST, result)
        return dict(activated=True, service=service, runtime=actual)
    except BaseException:
        command(['systemctl', 'stop', 'qgroup-native@' + service + '.service'])
        stopped(service)
        if frontend:
            point(frontend_root / 'current', frontend_previous)
            (frontend_root / 'activation.json').write_bytes(frontend_receipt)
        point(NATIVE / service / 'current', previous)
        envpath.write_bytes(saved_env)
        envpath.chmod(0o600)
        command(['systemctl', 'start', 'qgroup-native@' + service + '.service'])
        raise


def rollback(args):
    preserve = Path(args.preservation_directory)
    old = json.loads((preserve / 'release-manifest.before.json').read_text())
    current = json.loads(MANIFEST.read_text())
    schema = database_state(Path(current['dataDirectory']) / 'kanban.sqlite3')['schema']
    if schema != old['schema']['after']:
        raise ValueError('The rollback version combination has not verified this schema')
    services = list(SERVICES) if old.get('manager') != 'systemd' else [s for s in SERVICES if old['services'][s]['release'] != current['services'][s]['release']]
    if not services:
        raise ValueError('The requested previous version is already active')
    # Verify all retained artifacts before stopping anything.
    if old.get('manager') == 'systemd':
        for service in services:
            r = old['services'][service]
            verify(r['release'], r['manifestSha256'], service, execute=True)
            if not (preserve / (service + '.env.before')).is_file():
                raise ValueError('The previous private environment is missing')
    else:
        retained = json.loads((preserve / 'retained-containers.json').read_text())
        for service in services:
            spec = json.loads(command(['docker', 'inspect', retained[service]['containerId']]))[0]
            if spec['Image'] != old['services'][service]['imageId'] or spec['State']['Running']:
                raise ValueError('Retained Docker process or image differs')
    if current['frontend']['release'] != old['frontend']['release']:
        root = Path(old['frontend']['root'])
        release = root / 'releases' / old['frontend']['release']
        verify_frontend(release, old['frontend']['manifestSha256'], old['services']['web']['sourceCommit'])
    backup(current['backupDirectory'])
    for service in reversed(services):
        command(['systemctl', 'stop', 'qgroup-native@' + service + '.service'])
        stopped(service)
        if old.get('manager') != 'systemd':
            command(['systemctl', 'disable', 'qgroup-native@' + service + '.service'])
    if current['frontend']['release'] != old['frontend']['release']:
        root = Path(old['frontend']['root'])
        release = root / 'releases' / old['frontend']['release']
        point(root / 'current', 'releases/' + old['frontend']['release'])
        atomic_json(root / 'activation.json', old['frontend'], 0o644)
    actual = copy.deepcopy(old['services'])
    for service in services:
        if old.get('manager') == 'systemd':
            r = old['services'][service]
            point(NATIVE / service / 'current', r['release'])
            shutil.copyfile(preserve / (service + '.env.before'), ENV / (service + '.env'))
            (ENV / (service + '.env')).chmod(0o600)
            command(['systemctl', 'start', 'qgroup-native@' + service + '.service'])
            actual[service] = confirm(service, r)
        else:
            saved = retained[service]
            policy = saved['restartPolicy']
            restart = policy['Name'] + ((':' + str(policy['MaximumRetryCount'])) if policy['Name'] == 'on-failure' and policy['MaximumRetryCount'] else '')
            command(['docker', 'update', '--restart=' + restart, saved['containerId']])
            command(['docker', 'start', saved['containerId']])
            deadline = time.time() + 120
            while True:
                spec = json.loads(command(['docker', 'inspect', saved['containerId']]))[0]
                if spec['State']['Running'] and spec['State']['Health']['Status'] == 'healthy':
                    break
                if time.time() >= deadline:
                    raise RuntimeError('Retained Docker runtime did not become healthy')
                time.sleep(1)
            actual[service].update(containerId=spec['Id'], startedAt=spec['State']['StartedAt'], health='healthy', restartCount=spec['RestartCount'])
    result = copy.deepcopy(old)
    result.update(services=actual, lastVerifiedAt=datetime.now(timezone.utc).isoformat(), rollbackFrom=current['release'])
    atomic_json(preserve / 'rollback-result.json', result)
    atomic_json(MANIFEST, result)
    return dict(rolledBack=True, services=services, manager=old.get('manager', 'docker'), schema=schema, databaseReplaced=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('migrate')
    p.add_argument('--tools-commit', required=True)
    for service in SERVICES:
        p.add_argument('--' + service + '-artifact', required=True)
        p.add_argument('--' + service + '-manifest-sha256', required=True)
    p = sub.add_parser('activate')
    p.add_argument('--service', choices=SERVICES, required=True)
    p.add_argument('--artifact', required=True)
    p.add_argument('--manifest-sha256', required=True)
    p.add_argument('--frontend-artifact')
    p.add_argument('--frontend-manifest-sha256')
    p.add_argument('--bot-member-observe', action='store_true')
    p.add_argument('--bot-bound-qq-app-id')
    p.add_argument('--web-group-access-mode', choices=('off','observe','enforce'))
    p.add_argument('--web-group-access-since', help='Fixed initial admission start in UTC; preserved on later activations')
    sub.add_parser('rollback')
    for p in sub.choices.values():
        p.add_argument('--preservation-directory', required=True)
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error('Native activation requires the host administrator')
    with Path('/run/lock/qgroup-deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        result = {'migrate': migrate, 'activate': activate, 'rollback': rollback}[args.command](args)
    print(json.dumps(result))


if __name__ == '__main__':
    main()
