"""Own and account for short canonical temporary paths used by bounded stages."""
import json
import errno
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import tempfile
import owned_empty_fixture

KIND = 'qgroup-owned-short-stage-temporary-v1'
REGISTRY = 'temporary-location.json'
MARKER = '.qgroup-stage-owner.json'


def identity(path):
    value = path.lstat()
    if not stat.S_ISDIR(value.st_mode) or path.resolve() != path:
        raise ValueError('stage temporary directory must be canonical')
    return {'device': value.st_dev, 'inode': value.st_ino,
            'uid': value.st_uid, 'mode': stat.S_IMODE(value.st_mode)}


def private_json(path):
    value = path.lstat()
    if (not stat.S_ISREG(value.st_mode) or value.st_nlink != 1 or
            stat.S_IMODE(value.st_mode) != 0o600 or value.st_uid != os.getuid() or
            value.st_size > 16384):
        raise ValueError('stage temporary registry must be a private regular file')
    return json.loads(path.read_text())


def write_registry(stage, value):
    temporary = stage / (REGISTRY + '.next')
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as target:
        json.dump(value, target, separators=(',', ':'))
        target.write('\n')
    temporary.chmod(0o600)
    os.replace(temporary, stage / REGISTRY)


def validate(stage, record):
    if (record.get('kind') != KIND or record.get('stage') != str(stage) or
            record.get('stageIdentity') != identity(stage)):
        raise ValueError('stage temporary owner differs')
    path = Path(record['temporary'])
    if (path.parent != Path('/tmp').resolve() or
            not re.fullmatch(r'qg-stage-[a-z0-9_]{8}', path.name) or
            record.get('temporaryIdentity') != identity(path) or
            record['temporaryIdentity']['uid'] != os.getuid() or
            record['temporaryIdentity']['mode'] != 0o700):
        raise ValueError('stage temporary path or identity differs')
    if private_json(path / MARKER) != {'stage': str(stage), 'nonce': record['nonce']}:
        raise ValueError('stage temporary marker differs')
    return path


def create(stage):
    path = Path(tempfile.mkdtemp(prefix='qg-stage-', dir=Path('/tmp').resolve())).resolve()
    try:
        path.chmod(0o700)
        if path.stat().st_dev != stage.stat().st_dev:
            raise ValueError('short stage temporary path must share the stage filesystem')
        record = {'kind': KIND, 'stage': str(stage), 'stageIdentity': identity(stage),
                  'temporary': str(path), 'temporaryIdentity': identity(path),
                  'nonce': secrets.token_hex(16), 'state': 'active'}
        marker = path / MARKER
        marker.write_text(json.dumps({'stage': str(stage), 'nonce': record['nonce']}) + '\n')
        marker.chmod(0o600)
        write_registry(stage, record)
        validate(stage, record)
        return path
    except BaseException:
        shutil.rmtree(path)
        raise


def transition(stage, state):
    if state not in {'removed', 'relocated'}:
        raise ValueError('unsupported stage temporary retirement')
    record = private_json(stage / REGISTRY)
    path = validate(stage, record)
    if record.get('state') != 'active':
        raise ValueError('stage temporary is not active')
    nested, errors = registered_roots([], temporary_roots=[path])
    if nested or errors:
        raise ValueError('nested stage temporary still active or invalid: ' + '; '.join(errors))
    record['state'] = 'retiring'
    write_registry(stage, record)
    path = Path(record['temporary'])
    if state == 'removed':
        shutil.rmtree(path)
        destination = None
    elif state == 'relocated':
        destination = stage / 'temp-evidence-v1'
        os.rename(path, destination)
    record['state'] = state
    if destination is not None:
        record['retainedPath'] = str(destination)
    write_registry(stage, record)
    return destination


def registered_roots(checkouts, temporary_roots=()):
    paths, errors, seen, stages = [], [], set(), []
    for checkout in checkouts:
        private = checkout / 'artifacts' / 'private'
        if not private.is_dir() or private.is_symlink():
            continue
        stages.extend(private.glob('bounded-stage-*'))

    def nested_stages(root):
        def walk_error(error):
            # Disposable fixture directories may disappear between samples.
            # Ownership/registry validation below remains strict.
            if not owned_empty_fixture.accounts_for(error) and error.errno != errno.ENOENT:
                errors.append(str(error))
        for base, dirs, _ in os.walk(root, followlinks=False,
                                     onerror=walk_error):
            dirs[:] = [name for name in dirs if not Path(base, name).is_symlink()]
            parent = Path(base)
            if parent.name == 'private' and parent.parent.name == 'artifacts':
                for name in dirs:
                    if name.startswith('bounded-stage-'):
                        stages.append(parent / name)

    for root in temporary_roots:
        nested_stages(root)
    inspected_stages = set()
    index = 0
    while index < len(stages):
        stage = stages[index]
        index += 1
        if stage in inspected_stages:
            continue
        inspected_stages.add(stage)
        if not stage.is_dir() or stage.is_symlink():
            continue
        try:
            registry = stage / REGISTRY
            if not registry.exists() and not registry.is_symlink():
                continue
            record = private_json(registry)
            if (record.get('kind') != KIND or record.get('stage') != str(stage) or
                    record.get('stageIdentity') != identity(stage)):
                raise ValueError('stage temporary registry owner differs')
            state = record.get('state')
            if state in {'removed', 'relocated'}:
                retired = Path(record['temporary'])
                if retired.exists():
                    if identity(retired) == record.get('temporaryIdentity'):
                        raise ValueError('retired stage temporary path still exists')
                continue
            if state == 'retiring' and not Path(record['temporary']).exists():
                continue  # Atomic same-filesystem move/removal is in progress.
            if state not in {'active', 'retiring'}:
                raise ValueError('invalid stage temporary registry state')
            path = validate(stage, record)
            if path not in seen:
                seen.add(path)
                paths.append(path)
                nested_stages(path)
        except (ValueError, OSError, KeyError, TypeError) as error:
            errors.append(str(registry) + ': ' + str(error))
    return paths, errors
