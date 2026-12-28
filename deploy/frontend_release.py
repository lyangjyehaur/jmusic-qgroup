#!/usr/bin/env python3
"""Build from approved main; activate immutable frontend files without Docker.

No database, credentials, container lifecycle or reverse proxy is modified.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import posixpath
import re
import shutil
import subprocess
import tempfile
import tarfile
from datetime import datetime, timezone
from urllib.parse import urlparse
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
SHA = re.compile(r"[a-f0-9]{40}\Z")
HASH = re.compile(r"[a-f0-9]{64}\Z")
ASSET = re.compile(r"assets/[A-Za-z0-9_][A-Za-z0-9_.-]*-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+(?:\.(?:br|gz))?\Z")
FIXED = {"index.html", "sw.js", "music/sw.js", "manifest.webmanifest", "music/manifest.json", "icon.svg", "icon-192.png", "icon-512.png"}
BACKEND_INPUTS = ["apps/api", "apps/bot", "packages", "package.json", "package-lock.json", "tsconfig.rebuild.json", "tools/rebuild/build-api.mjs", "tools/rebuild/build-bot-dispatch.mjs", "deploy/unified.Dockerfile"]
RELATIVE_IMPORT = re.compile(rb'''(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["'](\.[^"']+)["']''')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def fingerprint(commit, service=None):
    if not SHA.fullmatch(commit):
        raise ValueError("A full commit SHA is required")
    # build-api.mjs rejects .test.ts dependencies in runtime bundles. Keep all
    # other support files, runtime sources, package inputs and build rules pinned.
    if service not in (None, 'api', 'bot'):
        raise ValueError('Unknown backend service')
    entries = {entry.partition(b'\t')[2].decode(): entry for entry in
               git("ls-tree", "-r", "-z", commit, "--", *BACKEND_INPUTS).split(b"\0")
               if entry and not entry.partition(b"\t")[2].endswith(b".test.ts")}
    selected = set(entries)
    if service == 'api':
        selected = {name for name in entries if not name.startswith('apps/bot/')}
        # API sources currently use bot outbox types. Keep cross-service imports
        # (including types and literal dynamic imports) and their dependencies
        # pinned, rather than assuming a directory is an isolation boundary.
        pending = list(selected)
        while pending:
            name = pending.pop()
            if not name.endswith(('.ts', '.tsx', '.js', '.mjs', '.cjs')):
                continue
            for specifier in RELATIVE_IMPORT.findall(git('show', commit + ':' + name)):
                target = posixpath.normpath(posixpath.join(posixpath.dirname(name), specifier.decode()))
                if not target.startswith('apps/bot/'):
                    continue
                candidates = [target, *[target + suffix for suffix in ('.ts', '.tsx', '.js', '.mjs', '.json')],
                              target + '/index.ts', target + '/index.tsx', target + '/index.js']
                if target.endswith(('.js', '.mjs')):
                    candidates += [target.rsplit('.', 1)[0] + '.ts', target.rsplit('.', 1)[0] + '.tsx']
                for candidate in candidates:
                    if candidate in entries:
                        if candidate not in selected:
                            selected.add(candidate)
                            pending.append(candidate)
                        break
    # Bot imports API helpers; its conservative scope retains both source trees.
    return digest(b"\0".join(entries[name] for name in sorted(selected)))


def reviewed_bot_compatibility(commit, api_commit, bot_commit, reference, expected_hash,
                               candidate_fingerprint, retained_fingerprint):
    """Bind a manual mixed-version review to immutable source and evidence bytes.

    This records an independently completed review; it does not infer behavior
    from a fingerprint or turn the release tool into a semantic verifier.
    """
    path = Path(reference or '')
    if (not reference or path.is_absolute() or '..' in path.parts
            or not path.as_posix().startswith('docs/releases/') or path.suffix != '.json'
            or not HASH.fullmatch(expected_hash or '')):
        raise ValueError('A tracked release review and its full digest are required')
    raw = git('show', commit + ':' + path.as_posix())
    if digest(raw) != expected_hash:
        raise ValueError('Bot compatibility review digest differs')
    review = json.loads(raw)
    if not isinstance(review, dict):
        raise ValueError('Bot compatibility review must be an object')
    if (review.get('version') != 1 or review.get('kind') != 'reviewed-bot-compatibility'
            or review.get('apiCommit') != api_commit or review.get('botCommit') != bot_commit
            or review.get('candidateBotFingerprint') != candidate_fingerprint
            or review.get('retainedBotFingerprint') != retained_fingerprint
            or not HASH.fullmatch(review.get('evidenceSHA256', ''))):
        raise ValueError('Bot compatibility review version or source pins differ')
    checks = review.get('verification', {})
    required = ('outboxUnchanged', 'settingsUnchanged',
                'retainedBotVerified', 'externalDeliveryDisabled', 'isolatedChecksPassed')
    # A reviewed opt-in survey extension preserves every existing schema
    # object. Keep its explicit proof distinct from a literally unchanged DB.
    schema_compatible = (checks.get('schemaUnchanged') is True or
                         (checks.get('schemaUnchanged') is False
                          and checks.get('existingSchemaUnchanged') is True
                          and checks.get('schemaExtensions') == ['activity-plans-v1']
                          and checks.get('activityPlanningExtensionVerified') is True)) if isinstance(checks, dict) else False
    if (not isinstance(checks, dict) or any(checks.get(key) is not True for key in required)
            or not schema_compatible
            or any(type(checks.get(key)) is not int or checks[key] <= 0
                   for key in ('coreCases', 'browserCases', 'actualUICases'))):
        raise ValueError('Bot compatibility review is incomplete')
    return dict(source=path.as_posix(), sha256=expected_hash, apiCommit=api_commit,
                botCommit=bot_commit, evidenceSHA256=review['evidenceSHA256'])


def allowed(name):
    return name in FIXED or name.removesuffix(".br").removesuffix(".gz") in FIXED or bool(ASSET.fullmatch(name))


def verify(folder, expected_hash, api_commit, bot_commit=None):
    folder = Path(folder)
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError('A regular release directory is required')
    raw = (folder / "frontend-release.json").read_bytes()
    if not HASH.fullmatch(expected_hash) or digest(raw) != expected_hash:
        raise ValueError("Frontend manifest digest differs")
    m = json.loads(raw)
    if m.get("version") != 1 or m.get("source") != "origin-main" or m.get("apiCommit") != api_commit:
        raise ValueError("Frontend source or API version differs")
    if not all(SHA.fullmatch(m.get(k, "")) for k in ("commit", "tree", "apiCommit")) or not HASH.fullmatch(m.get("backendFingerprint", "")) or not HASH.fullmatch(m.get("buildId", "")):
        raise ValueError("Invalid frontend metadata")
    service_metadata = ('botCommit', 'apiFingerprint', 'botFingerprint')
    if any(key in m for key in service_metadata):
        if not SHA.fullmatch(m.get('botCommit', '')) or not all(HASH.fullmatch(m.get(key, '')) for key in service_metadata[1:]):
            raise ValueError('Invalid backend service metadata')
    if bot_commit is not None and (not SHA.fullmatch(bot_commit) or m.get('botCommit') != bot_commit):
        raise ValueError('Frontend bot version differs')
    review = m.get('botCompatibilityReview')
    if review is not None:
        if (not isinstance(review, dict) or review.get('apiCommit') != api_commit
                or review.get('botCommit') != m.get('botCommit')
                or not HASH.fullmatch(review.get('sha256', ''))
                or not HASH.fullmatch(review.get('evidenceSHA256', ''))
                or not isinstance(review.get('source'), str)
                or not review['source'].startswith('docs/releases/')
                or '..' in Path(review['source']).parts):
            raise ValueError('Invalid bot compatibility review metadata')
    files = m["files"]
    if not FIXED.issubset(files) or not any(n.startswith("assets/") and n.endswith(".js") for n in files) or not any(n.startswith("assets/") and n.endswith(".css") for n in files):
        raise ValueError("Incomplete frontend build")
    actual = set()
    for p in folder.rglob("*"):
        if p.is_symlink() or not (p.is_file() or p.is_dir()):
            raise ValueError("Only regular release files are accepted")
        if p.is_file():
            actual.add(p.relative_to(folder).as_posix())
    if actual != set(files) | {"frontend-release.json"}:
        raise ValueError("Unexpected or missing release files")
    for name, sha in files.items():
        if not allowed(name) or not HASH.fullmatch(sha) or digest((folder / name).read_bytes()) != sha:
            raise ValueError("Invalid frontend file: " + name)
    html = (folder / "index.html").read_text()
    if f'name="qgroup-build" content="{m["buildId"]}"' not in html:
        raise ValueError("Shell and worker build version differ")
    # The legacy music worker only unregisters its old scope. It deliberately
    # has no build constant or fetch handler; its exact bytes are hashed above.
    if m["buildId"] not in (folder / 'sw.js').read_text():
        raise ValueError("Worker build version differs")
    for name in re.findall(r'(?:src|href)="/([^"?#]+)"', html):
        if name not in files:
            raise ValueError("Missing shell dependency: " + name)
    return m


def pack(folder, output):
    """Portable transport: omit macOS resource forks and filesystem xattrs."""
    folder, output = Path(folder), Path(output)
    with tarfile.open(output, 'x:gz', format=tarfile.PAX_FORMAT) as archive:
        for path in sorted(folder.rglob('*')):
            archive.add(path, arcname=path.relative_to(folder).as_posix(), recursive=False)
    return digest(output.read_bytes())


def build(commit, api_commit, output, bot_commit, bot_review=None, bot_review_sha256=None):
    if not all(SHA.fullmatch(value) for value in (commit, api_commit, bot_commit)):
        raise ValueError("Explicit full source, API and bot SHAs are required")
    approved = subprocess.check_output(["python3", str(ROOT / "deploy/check_release_source.py"), "--commit", commit], text=True).strip()
    if approved != commit:
        raise ValueError('Frontend source was not approved')
    api_fingerprint = fingerprint(commit, 'api')
    bot_fingerprint = fingerprint(commit, 'bot')
    if api_fingerprint != fingerprint(api_commit, 'api'):
        raise ValueError("API inputs changed; deploy and verify the API first")
    retained_bot_fingerprint = fingerprint(bot_commit, 'bot')
    review = None
    if bot_fingerprint != retained_bot_fingerprint or bot_review or bot_review_sha256:
        if not bot_review or not bot_review_sha256:
            raise ValueError("Bot inputs changed; deploy and verify the bot first, or supply a completed fixed-version compatibility review")
        review = reviewed_bot_compatibility(commit, api_commit, bot_commit, bot_review,
                                            bot_review_sha256, bot_fingerprint, retained_bot_fingerprint)
    output = Path(output)
    archive_path = Path(str(output) + '.tar.gz')
    if not output.is_absolute() or output.exists() or archive_path.exists():
        raise ValueError("A new absolute output directory is required")
    # Only the approved commit enters the build; no checkout files are copied.
    with tempfile.TemporaryDirectory(prefix="qgroup-frontend-build-") as tmp:
        stage = Path(tmp)
        archive = stage / "source.tar"
        archive.write_bytes(git("archive", "--format=tar", commit))
        subprocess.run(["tar", "-xf", str(archive), "-C", tmp], check=True)
        archive.unlink()
        for command in (["npm", "ci", "--no-audit", "--no-fund"], ["npm", "run", "build:frontend"]):
            subprocess.run(command, cwd=stage, check=True)
        web = stage / ".rebuild-dist/web"
        html = (web / "index.html").read_text()
        build_id = re.search(r'name="qgroup-build" content="([a-f0-9]{64})"', html).group(1)
        files = {p.relative_to(web).as_posix(): digest(p.read_bytes()) for p in sorted(web.rglob("*")) if p.is_file()}
        manifest = dict(version=1, source="origin-main", commit=commit, tree=git("rev-parse", commit + "^{tree}").decode().strip(), apiCommit=api_commit, botCommit=bot_commit, apiFingerprint=api_fingerprint, botFingerprint=bot_fingerprint, backendFingerprint=fingerprint(commit), buildId=build_id, files=files)
        if review:
            manifest['botCompatibilityReview'] = review
        raw = (json.dumps(manifest, sort_keys=True, separators=(",", ":")) + "\n").encode()
        (web / "frontend-release.json").write_bytes(raw)
        verify(web, digest(raw), api_commit, bot_commit)
        shutil.copytree(web, output)
    archive_sha = pack(output, archive_path)
    return {"artifact": str(output), "archive": str(archive_path), "archiveSha256": archive_sha, "manifestSha256": digest(raw), "commit": commit, "apiCommit": api_commit, "botCommit": bot_commit, "buildId": build_id}


def activate(artifact, root, manifest_sha256, api_commit, api_url=None, release_manifest=None, bot_commit=None):
    """Validate everything before switching; retained assets support old tabs."""
    m = verify(artifact, manifest_sha256, api_commit, bot_commit)
    if api_url:
        url = urlparse(api_url)
        if url.scheme != 'http' or url.hostname not in ('127.0.0.1', '::1', 'localhost') or url.path not in ('', '/') or url.username or url.password or url.query or url.fragment:
            raise ValueError('Use the local API origin without credentials')
        with urlopen(api_url.rstrip('/') + '/api/v2/version', timeout=5) as response:
            version = json.load(response)
        if version.get('commit') != api_commit or version.get('service') != 'web':
            raise ValueError('The running API version differs')
    runtime = None
    if release_manifest:
        if not api_url:
            raise ValueError('Verify the local API before updating the runtime manifest')
        runtime = json.loads(Path(release_manifest).read_text())
        if runtime['services']['web']['sourceCommit'] != api_commit:
            raise ValueError('Runtime manifest API version differs')
    if 'botCommit' in m:
        if runtime is None and bot_commit is None:
            raise ValueError('An explicit bot version or runtime manifest is required')
        if runtime is not None and runtime['services'].get('bot', {}).get('sourceCommit') != m['botCommit']:
            raise ValueError('Runtime manifest bot version differs')
    artifact, root = Path(artifact).resolve(), Path(root)
    if not root.is_absolute() or root.is_symlink() or str(root) in ("/", "/var", "/etc", "/opt"):
        raise ValueError("An explicit frontend-only root is required")
    managed = {'assets', 'releases', 'current', 'activation.json', '.release.lock'}
    if root.exists() and any(p.name not in managed for p in root.iterdir()):
        raise ValueError('Refusing a directory containing unrelated files')
    root.mkdir(parents=True, exist_ok=True, mode=0o755)
    root.chmod(0o755)  # Deployment commonly runs with umask 077.
    with (root / ".release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for directory in ("assets", "releases"):
            path = root / directory
            if path.is_symlink():
                raise ValueError("Release storage must not be a symlink")
            path.mkdir(exist_ok=True, mode=0o755)
            path.chmod(0o755)
        release_id = m["commit"] + "-" + manifest_sha256[:16]
        target = root / "releases" / release_id
        if target.exists():
            verify(target, manifest_sha256, api_commit)
        else:
            temp = Path(tempfile.mkdtemp(prefix=".incoming-", dir=root / "releases"))
            try:
                shutil.copytree(artifact, temp, dirs_exist_ok=True)
                verify(temp, manifest_sha256, api_commit)
                # Public artifacts contain no credentials. The service reads only.
                for p in temp.rglob("*"):
                    p.chmod(0o755 if p.is_dir() else 0o644)
                temp.chmod(0o755)
                temp.rename(target)
            finally:
                if temp.exists():
                    shutil.rmtree(temp)
        for name, sha in m["files"].items():
            if not name.startswith("assets/"):
                continue
            dest = root / name
            if dest.is_symlink() or dest.exists() and digest(dest.read_bytes()) != sha:
                raise ValueError("Immutable asset collision: " + name)
        for name in m["files"]:
            if name.startswith("assets/") and not (root / name).exists():
                # Complete files only; current still points at the old shell.
                temp = root / "assets" / (".incoming-" + os.urandom(8).hex())
                shutil.copyfile(target / name, temp)
                temp.chmod(0o644)
                os.replace(temp, root / name)
        previous = os.readlink(root / "current") if (root / "current").is_symlink() else None
        if (root / "current").exists() and previous is None:
            raise ValueError("Current must be a managed release symlink")
        result = dict(release=release_id, previous=previous, commit=m["commit"], apiCommit=api_commit, manifestSha256=manifest_sha256, buildId=m['buildId'], activatedAt=datetime.now(timezone.utc).isoformat(), containersRestarted=False)
        if 'botCommit' in m:
            result['botCommit'] = m['botCommit']
        runtime_temp = None
        if runtime is not None:
            runtime['frontend'] = dict(result, root=str(root))
            runtime_temp = Path(str(release_manifest) + '.frontend-pending')
            with runtime_temp.open('x') as output:
                output.write(json.dumps(runtime, indent=2) + '\n')
            runtime_temp.chmod(0o600)
        pointer = root / (".current-" + os.urandom(8).hex())
        pointer.symlink_to("releases/" + release_id)
        os.replace(pointer, root / "current")
        if runtime_temp:
            try:
                os.replace(runtime_temp, release_manifest)
            except OSError:
                if previous:
                    pointer.symlink_to(previous)
                    os.replace(pointer, root / 'current')
                else:
                    (root / 'current').unlink()
                runtime_temp.unlink(missing_ok=True)
                raise
        receipt = root / (".receipt-" + os.urandom(8).hex())
        receipt.write_text(json.dumps(result) + "\n")
        os.replace(receipt, root / "activation.json")
        return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="command", required=True)
    b = sub.add_parser("build")
    b.add_argument("--commit", required=True)
    b.add_argument("--api-commit", required=True)
    b.add_argument("--bot-commit", required=True)
    b.add_argument("--output", required=True)
    b.add_argument("--bot-compatibility-review")
    b.add_argument("--bot-review-sha256")
    for name in ("verify", "activate"):
        a = sub.add_parser(name)
        a.add_argument("--artifact", required=True)
        a.add_argument("--manifest-sha256", required=True)
        a.add_argument("--api-commit", required=True)
        a.add_argument("--bot-commit")
        if name == "activate":
            a.add_argument("--root", required=True)
            a.add_argument("--api-url")
            a.add_argument("--release-manifest")
    args = p.parse_args()
    if args.command == "build":
        result = build(args.commit, args.api_commit, args.output, args.bot_commit,
                       args.bot_compatibility_review, args.bot_review_sha256)
    elif args.command == "verify":
        m = verify(args.artifact, args.manifest_sha256, args.api_commit, args.bot_commit)
        result = {"verified": True, "commit": m["commit"], "apiCommit": m["apiCommit"]}
    else:
        result = activate(args.artifact, args.root, args.manifest_sha256, args.api_commit, args.api_url, args.release_manifest, args.bot_commit)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
