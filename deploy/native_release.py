#!/usr/bin/env python3
"""Versioned Node releases for systemd. Building never touches a live service."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from datetime import datetime, timezone
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
SHA = re.compile(r"[a-f0-9]{40}\Z")
HASH = re.compile(r"[a-f0-9]{64}\Z")
NODE_VERSION = "v22.22.3"
NPM_VERSION = "10.9.8"
ENTRY = {"web": ".rebuild-dist/api/start.mjs", "bot": ".rebuild-dist/bot/start.mjs"}
MANIFEST = "native-release.json"


def run(command, **kwargs):
    return subprocess.check_output(command, text=True, **kwargs).strip()


def digest(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def atomic_json(path, value, mode=0o600):
    path = Path(path)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, prefix=".pending-", delete=False) as stream:
        temp = Path(stream.name)
        try:
            json.dump(value, stream, sort_keys=True, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
            os.fchmod(stream.fileno(), mode)
        except BaseException:
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def inventory(folder):
    folder = Path(folder).resolve()
    result = {}
    for path in sorted(folder.rglob("*")):
        name = path.relative_to(folder).as_posix()
        if name == MANIFEST:
            continue
        if path.is_symlink():
            target = os.readlink(path)
            if Path(target).is_absolute() or not path.resolve().is_relative_to(folder):
                raise ValueError("Release symlink escapes its directory: " + name)
            result[name] = {"symlink": target}
        elif path.is_file():
            result[name] = {"sha256": digest(path), "mode": path.stat().st_mode & 0o777}
        elif not path.is_dir():
            raise ValueError("Only regular release files and internal symlinks are accepted")
    return result


def verify(folder, expected_hash, service, execute=False, check_files=True):
    folder = Path(folder).resolve()
    manifest = folder / MANIFEST
    if not HASH.fullmatch(expected_hash) or manifest.is_symlink() or digest(manifest) != expected_hash:
        raise ValueError("Native release manifest digest differs")
    m = json.loads(manifest.read_text())
    if m.get("version") != 1 or m.get("source") != "origin-main" or m.get("service") != service:
        raise ValueError("Native release source or service differs")
    if not all(SHA.fullmatch(m.get(key, "")) for key in ("commit", "tree")):
        raise ValueError("Explicit source and tree SHAs are required")
    if m.get("node", {}).get("version") != NODE_VERSION or m["node"].get("platform") != "linux" or m["node"].get("architecture") != "x64":
        raise ValueError("Unsupported pinned Node runtime")
    if check_files and inventory(folder) != m.get("files"):
        raise ValueError("Native release file inventory differs")
    if not {ENTRY[service], "release-source.json", "runtime/bin/node", "node_modules/better-sqlite3/package.json", "node_modules/sharp/package.json"}.issubset(m["files"]):
        raise ValueError("Native release is incomplete")
    source = json.loads((folder / "release-source.json").read_text())
    if source != {"version": 1, "source": "origin-main", "commit": m["commit"], "tree": m["tree"]}:
        raise ValueError("Runtime build source differs")
    if (check_files and digest(folder / "runtime/bin/node") != m["node"].get("sha256")) or not os.access(folder / "runtime/bin/node", os.X_OK):
        raise ValueError("Pinned Node binary differs or is not executable")
    if execute:
        if platform.system() != "Linux" or platform.machine() not in ("x86_64", "amd64"):
            raise ValueError("Execute the release on Linux amd64")
        node = str(folder / "runtime/bin/node")
        if run([node, "--version"]) != NODE_VERSION:
            raise ValueError("Pinned Node version differs")
        env = dict(os.environ, NODE_ENV="production", QGROUP_BUILD_INFO=str(folder / "release-source.json"))
        version = json.loads(run([node, ENTRY[service], "--version"], cwd=folder, env=env))
        if version.get("commit") != m["commit"] or version.get("tree") != m["tree"] or version.get("service") != service:
            raise ValueError("Executable runtime source differs")
        # Native module ABI and host library checks use only an in-memory DB.
        run([node, "-e", "const D=require('better-sqlite3');const d=new D(':memory:');if(d.prepare('select 1 as n').get().n!==1)throw Error('SQLite');d.close();require('sharp')({create:{width:1,height:1,channels:4,background:'#000'}}).png().toBuffer().then(b=>{if(!b.length)process.exit(1)}).catch(()=>process.exit(1))"], cwd=folder, env=env)
    return m


def seal(folder, service, commit, tree, provenance):
    folder = Path(folder)
    # Retained workspace links are not runtime dependencies; removing their
    # dangling links also lets standalone packages verify without source trees.
    for path in (folder / "node_modules").rglob("*"):
        if path.is_symlink() and not path.exists():
            path.unlink()
    for path in folder.rglob("*"):
        if not path.is_symlink():
            path.chmod(0o755 if path.is_dir() or path.stat().st_mode & 0o111 else 0o644)
    folder.chmod(0o755)
    m = dict(version=1, source="origin-main", service=service, commit=commit, tree=tree,
             node=dict(version=NODE_VERSION, platform="linux", architecture="x64", sha256=digest(folder / "runtime/bin/node")),
             provenance=provenance, files=inventory(folder))
    atomic_json(folder / MANIFEST, m, 0o644)
    sha = digest(folder / MANIFEST)
    verify(folder, sha, service)
    return sha


def approved(commit):
    if not SHA.fullmatch(commit):
        raise ValueError("A full commit SHA is required")
    if run([sys.executable, str(ROOT / "deploy/check_release_source.py"), "--commit", commit]) != commit:
        raise ValueError("Release source was not approved")
    return run(["git", "-C", str(ROOT), "rev-parse", commit + "^{tree}"])


def output_directory(output):
    output = Path(output)
    if not output.is_absolute() or output.exists() or Path(str(output) + ".tar.gz").exists():
        raise ValueError("Use a new absolute output directory")
    output.parent.mkdir(parents=True, exist_ok=True)
    return output


def pack(folder, service, sha):
    archive = Path(str(folder) + ".tar.gz")
    with tarfile.open(archive, "x:gz", compresslevel=1) as bundle:
        for path in sorted(Path(folder).rglob("*")):
            bundle.add(path, arcname=path.relative_to(folder).as_posix(), recursive=False)
    return {"artifact": str(folder), "archive": str(archive), "archiveSha256": digest(archive), "manifestSha256": sha, "service": service}


def import_image(commit, service, image, output):
    """One-time migration: copy the exact approved, already verified image bytes."""
    tree = approved(commit)
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", image):
        raise ValueError("Use an immutable image ID")
    spec = json.loads(run(["docker", "image", "inspect", image]))[0]
    if spec["Id"] != image or spec["Architecture"] != "amd64" or spec["Os"] != "linux" or spec["Config"]["Labels"].get("org.opencontainers.image.revision") != commit:
        raise ValueError("Retained image source or architecture differs")
    output = output_directory(output)
    container = run(["docker", "create", "--platform", "linux/amd64", "--network", "none", image])
    try:
        output.mkdir(mode=0o755)
        (output / "runtime/bin").mkdir(parents=True)
        for path in (".rebuild-dist", "node_modules", "release-source.json"):
            subprocess.run(["docker", "cp", container + ":/app/" + path, str(output / path)], check=True)
        subprocess.run(["docker", "cp", container + ":/usr/local/bin/node", str(output / "runtime/bin/node")], check=True)
        sha = seal(output, service, commit, tree, {"kind": "retained-image", "imageId": image})
        return pack(output, service, sha)
    finally:
        subprocess.run(["docker", "rm", container], check=True, stdout=subprocess.DEVNULL)


def build(commit, service, node, cache, output):
    """Compile an approved archive on an isolated native Linux build machine."""
    tree = approved(commit)
    node = Path(node).resolve()
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "amd64") or run([str(node), "--version"]) != NODE_VERSION:
        raise ValueError("Build with pinned Node " + NODE_VERSION + " on Linux amd64")
    npm = node.parent / "npm"
    if not npm.is_file() or any(not shutil.which(tool) for tool in ("python3", "make", "g++")):
        raise ValueError("The isolated builder needs npm, Python, make and g++")
    if run([str(node), str(npm), "--version"]) != NPM_VERSION:
        raise ValueError("Build with pinned npm " + NPM_VERSION)
    output = output_directory(output)
    cache = Path(cache).resolve()
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(prefix="qgroup-native-build-") as tmp:
        stage = Path(tmp)
        archive = stage / "source.tar"
        archive.write_bytes(subprocess.check_output(["git", "-C", str(ROOT), "archive", "--format=tar", commit]))
        subprocess.run(["tar", "-xf", str(archive), "-C", str(stage)], check=True)
        archive.unlink()
        env = dict(os.environ, PATH=str(node.parent) + os.pathsep + os.environ.get("PATH", ""), npm_config_cache=str(cache), npm_config_fetch_retries="4", npm_config_fetch_timeout="30000")
        # Runtime builds omit the frontend workspace dependency tree. Keep
        # root compiler/server dependencies and every core workspace binding.
        # Prune with the same selection to avoid reinstalling frontend packages.
        workspaces = ["--include-workspace-root", "--workspace=apps/api", "--workspace=apps/bot", "--workspace=packages"]
        for args in (["ci", "--no-audit", "--no-fund", *workspaces], ["run", "build:runtime"], ["prune", "--omit=dev", "--no-audit", "--no-fund", *workspaces]):
            subprocess.run([str(npm), *args], cwd=stage, env=env, check=True)
        output.mkdir()
        for name in (".rebuild-dist", "node_modules"):
            shutil.copytree(stage / name, output / name, symlinks=True)
        atomic_json(output / "release-source.json", dict(version=1, source="origin-main", commit=commit, tree=tree), 0o644)
        (output / "runtime/bin").mkdir(parents=True)
        shutil.copy2(node, output / "runtime/bin/node")
        sha = seal(output, service, commit, tree, {"kind": "native-build"})
        verify(output, sha, service, execute=True)
    # Retire the disposable source/dependencies before allocating the final tar.
    return pack(output, service, sha)


def install(artifact, sha, service, root):
    m = verify(artifact, sha, service)
    root = Path(root)
    if not root.is_absolute() or root.is_symlink() or str(root) in ("/", "/opt", "/etc", "/var"):
        raise ValueError("Use an explicit native release root")
    releases = root / "releases"
    if releases.is_symlink():
        raise ValueError("Release storage must be a directory")
    releases.mkdir(parents=True, exist_ok=True, mode=0o755)
    root.chmod(0o755)
    releases.chmod(0o755)
    target = releases / (service + "-" + m["commit"] + "-" + sha[:16])
    if target.exists():
        verify(target, sha, service)
    else:
        with tempfile.TemporaryDirectory(prefix=".incoming-", dir=releases) as tmp:
            stage = Path(tmp) / "release"
            shutil.copytree(artifact, stage, symlinks=True)
            verify(stage, sha, service)
            stage.rename(target)
    return {"release": str(target), "manifestSha256": sha, "sourceCommit": m["commit"], "service": service, "nodeVersion": m["node"]["version"], "nodeSha256": m["node"]["sha256"]}


def health(folder, service, expected_commit, newer_than=0):
    if service == "web":
        port = os.environ.get("REBUILD_PORT", "8791")
        if not re.fullmatch(r"[1-9][0-9]{0,4}", port) or int(port) > 65535:
            raise ValueError("Invalid local health port")
        origin = "http://127.0.0.1:" + port
        for path in ("/api/v2/health", "/api/v2/version"):
            with urlopen(origin + path, timeout=3) as response:
                value = json.load(response)
            if path.endswith("health") and value.get("ok") is not True or path.endswith("version") and (value.get("commit") != expected_commit or value.get("service") != service):
                raise ValueError("Running web source or health differs")
    else:
        node = Path(folder) / "runtime/bin/node"
        subprocess.run([str(node), ENTRY[service], "--check-health"], cwd=folder, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
        path = Path(os.environ.get("KANBAN_BOT_LOG_DIR", "/var/lib/qgroup/bot-logs")) / "bot-health.json"
        if path.is_symlink() or path.stat().st_size > 16384:
            raise ValueError("Invalid bot health file")
        value = json.loads(path.read_text())
        if value.get("updated_at", 0) < newer_than:
            raise ValueError("Waiting for health from the new bot process")


def health_result(folder, service, expected_commit, newer_than=0):
    result = dict(service=service, sourceCommit=expected_commit, checkedAt=datetime.now(timezone.utc).isoformat())
    try:
        health(folder, service, expected_commit, newer_than)
        result["healthy"] = True
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        # Do not log private URL, environment values, IDs or exception payloads.
        result.update(healthy=False, reason="Runtime health or source verification failed")
    return result


def start(folder, sha, service):
    m = verify(folder, sha, service, execute=True)
    folder = Path(folder).resolve()
    env = dict(os.environ, QGROUP_BUILD_INFO=str(folder / "release-source.json"))
    env["PATH"] = str(folder / "runtime/bin") + ":/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin"
    os.chdir(folder)
    os.execve(str(folder / "runtime/bin/node"), [str(folder / "runtime/bin/node"), ENTRY[service]], env)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("build", "import-image"):
        p = sub.add_parser(command)
        p.add_argument("--commit", required=True)
        p.add_argument("--service", choices=ENTRY, required=True)
        p.add_argument("--output", required=True)
        if command == "build":
            p.add_argument("--node", required=True)
            p.add_argument("--cache", required=True)
        else:
            p.add_argument("--image", required=True)
    for command in ("verify", "install", "start", "health", "wait-health"):
        p = sub.add_parser(command)
        p.add_argument("--artifact", required=True)
        p.add_argument("--service", choices=ENTRY, required=True)
        p.add_argument("--manifest-sha256", default=os.environ.get("QGROUP_NATIVE_MANIFEST_SHA256"), required="QGROUP_NATIVE_MANIFEST_SHA256" not in os.environ)
        if command == "verify":
            p.add_argument("--execute", action="store_true")
        if command == "install":
            p.add_argument("--root", required=True)
        if command == "health":
            p.add_argument("--output")
        if command == "wait-health":
            p.add_argument("--timeout", type=int, default=120)
    args = parser.parse_args()
    if args.command == "build":
        result = build(args.commit, args.service, args.node, args.cache, args.output)
    elif args.command == "import-image":
        result = import_image(args.commit, args.service, args.image, args.output)
    elif args.command == "install":
        result = install(args.artifact, args.manifest_sha256, args.service, args.root)
    elif args.command == "start":
        start(args.artifact, args.manifest_sha256, args.service)
        return
    else:
        # Install/start verify all files. Periodic liveness probes verify the
        # pinned metadata without rereading hundreds of MB every 30 seconds.
        m = verify(args.artifact, args.manifest_sha256, args.service, getattr(args, "execute", False), check_files=args.command == "verify")
        if args.command == "verify":
            result = dict(verified=True, sourceCommit=m["commit"], service=args.service)
        elif args.command == "wait-health":
            began = time.time()
            while True:
                result = health_result(args.artifact, args.service, m["commit"], began)
                if result["healthy"] or time.time() - began >= args.timeout:
                    break
                time.sleep(1)
        else:
            result = health_result(args.artifact, args.service, m["commit"])
            if args.output:
                atomic_json(args.output, result)
        if result.get("healthy") is False:
            print(json.dumps(result))
            return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
