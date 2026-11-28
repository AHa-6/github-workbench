"""Create and verify deterministic local ToolPkg and complete development bundles.

Run only after npm run build and npm test. No installed plugin data is read.
"""
from pathlib import Path, PurePosixPath
import hashlib
import json
import re
import stat
import zipfile

project = Path(__file__).resolve().parent.parent
artifacts = project.parent / "artifacts"
manifest = json.loads((project / "manifest.json").read_text(encoding="utf-8"))
assert manifest["schema_version"] == 1
assert manifest["api_version"] == "2.0.0"
assert manifest["toolpkg_id"] == "com.operit.github_workbench"
name = manifest["toolpkg_id"] + "-v" + manifest["version"]

# Refuse stale builds/tests after any source, build script, test or JS output changes.
evidence = json.loads((project / "docs" / "offline-results.json").read_text(encoding="utf-8"))
assert evidence["results"]["build"]["exit_code"] == evidence["results"]["tests"]["exit_code"] == 0
assert evidence["results"]["tests"]["counts"]["fail"] == 0
current_inputs = [project / item for item in ["package.json", "package-lock.json", "tsconfig.json", "manifest.json"]]
for folder in ["src", "scripts", "tests", "dist"]:
    current_inputs.extend(path for path in (project / folder).rglob("*") if path.is_file() and path.suffix in {".ts", ".cjs", ".py", ".js"})
actual_hashes = {path.relative_to(project).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest() for path in current_inputs}
assert actual_hashes == evidence["input_sha256"], "Build/test evidence is stale; run npm run check first"

root_files = {"manifest.json", "package.json", "package-lock.json", "tsconfig.json", "README.md", "NOTICE.md", ".gitignore"}
allowed_roots = {"src", "dist", "resources", "scripts", "tests", "docs"}
excluded_parts = {"node_modules", ".git", ".cache", "__pycache__", "coverage", ".work", ".packaging"}

def valid_name(value):
    item = PurePosixPath(value)
    assert value and "\\" not in value and not item.is_absolute()
    assert all(part not in {"", ".", ".."} for part in value.split("/")), value
    return value

def file_bytes(path):
    assert not path.is_symlink(), "Symbolic links cannot be shipped: " + str(path)
    return path.read_bytes()

payload = {}
for rel in sorted(root_files):
    payload[rel] = file_bytes(project / rel)
for folder in sorted(allowed_roots):
    for path in sorted((project / folder).rglob("*")):
        rel = path.relative_to(project)
        if any(part in excluded_parts for part in rel.parts):
            continue
        assert not path.is_symlink(), "Symbolic links cannot be shipped: " + str(rel)
        if not path.is_file() or path.suffix in {".log", ".tmp", ".pyc"}:
            continue
        assert not (path.name in {"settings.json", ".env"} or path.name.startswith(".env.") or path.suffix in {".pem", ".key"}), "Unexpected private file: " + str(rel)
        payload[valid_name(rel.as_posix())] = file_bytes(path)
required = [manifest["main"]] + [item["entry"] for item in manifest["subpackages"]] + [item["path"] for item in manifest.get("resources", [])]
for entry in required:
    assert valid_name(entry) in payload, "Missing manifest entry: " + entry
assert "src/main.ts" in payload and "src/ui/hub.ts" in payload
assert "dist/ui/hub.js" in payload

# Verify actual compiled metadata rather than just the TypeScript declarations.
packages = []
all_tools = set()
for member in manifest["subpackages"]:
    source = payload[member["entry"]].decode("utf-8")
    match = re.search(r"/\* METADATA\s*([\s\S]*?)\*/", source)
    assert match, "Missing compiled metadata: " + member["id"]
    metadata = json.loads(match[1])
    assert metadata["name"] == member["id"] and metadata["api_version"] == "2.0.0"
    tools = [tool["name"] for tool in metadata["tools"]]
    assert len(set(tools)) == len(tools)
    for tool in tools:
        assert tool not in all_tools, "Duplicate tool: " + tool
        assert re.search(r"exports\." + re.escape(tool) + r"\s*=", source), "Missing tool export: " + tool
        all_tools.add(tool)
    packages.append({"id": member["id"], "entry": member["entry"], "tool_count": len(tools), "tools": tools})
assert len(packages) == 5 and len(all_tools) == 42

# Check every compiled relative require resolves inside the delivered archive.
for rel, data in payload.items():
    if not rel.startswith("dist/") or not rel.endswith(".js"):
        continue
    for target in re.findall(r'require\([\'"]([^\'\"]+)[\'"]\)', data.decode("utf-8")):
        assert target.startswith("."), "Unexpected runtime dependency: " + target
        import posixpath
        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(rel), target))
        assert resolved.startswith("dist/")
        assert any(candidate in payload for candidate in [resolved, resolved + ".js", resolved + "/index.js"]), "Missing runtime module: " + resolved

sdk = project.parent / "types"
assert (sdk / "index.d.ts").is_file(), "Complete sibling SDK types directory is required"
source_payload = {project.name + "/" + rel: data for rel, data in payload.items()}
for path in sorted(sdk.rglob("*")):
    assert not path.is_symlink(), "SDK contains a symbolic link"
    if path.is_file():
        source_payload["types/" + path.relative_to(sdk).as_posix()] = file_bytes(path)
assert "types/toolpkg.d.ts" in source_payload and "types/compose-dsl.d.ts" in source_payload

artifacts.mkdir(exist_ok=True)
def archive_and_verify(destination, entries):
    temporary = destination.with_name(destination.name + ".tmp")
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
            for rel, data in sorted(entries.items()):
                info = zipfile.ZipInfo(valid_name(rel), (1980, 1, 1, 0, 0, 0))
                info.create_system = 3
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, data, compresslevel=9)
        with zipfile.ZipFile(temporary) as archive:
            assert archive.testzip() is None
            names = archive.namelist()
            assert len(names) == len(set(names)) and set(names) == set(entries)
            for entry in archive.infolist():
                valid_name(entry.filename)
                assert not stat.S_ISLNK(entry.external_attr >> 16)
                assert archive.read(entry) == entries[entry.filename], "Archive content mismatch: " + entry.filename
        temporary.replace(destination)
    finally:
        if temporary.exists():
            temporary.unlink()
    digest = hashlib.sha256(destination.read_bytes()).hexdigest()
    (artifacts / (destination.name + ".sha256")).write_text(digest + "  " + destination.name + "\n", encoding="utf-8")
    return {"file": destination.name, "bytes": destination.stat().st_size, "sha256": digest, "entries": len(entries), "crc_and_content_verified": True}

bundles = [archive_and_verify(artifacts / (name + ".toolpkg"), payload), archive_and_verify(artifacts / (name + "-source.zip"), source_payload)]
report = {"toolpkg_id": manifest["toolpkg_id"], "version": manifest["version"], "api_version": manifest["api_version"], "subpackages": packages, "tool_count": len(all_tools), "bundles": bundles, "toolpkg_manifest_at_root": True, "runtime_modules_resolved": True, "source_bundle_includes_sdk": True, "installed": False, "host_ui_tested": False, "live_github_write_tested": False}
(artifacts / (name + "-verification.json")).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
for bundle in bundles:
    print(f'{bundle["file"]}: {bundle["bytes"]} bytes, {bundle["entries"]} entries, sha256 {bundle["sha256"]}')
print("Verified: root manifest, 5 subpackages / 42 tools, runtime imports, archive CRC and byte content, SDK source bundle")