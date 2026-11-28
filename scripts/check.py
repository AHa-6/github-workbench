"""Build the current project, run offline tests, and save verifiable local evidence."""
from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json
import re
import subprocess
import sys

project = Path(__file__).resolve().parent.parent
report_file = project / "docs" / "offline-results.json"
report_file.unlink(missing_ok=True)
for source in (project / "src").rglob("*.ts"):
    data = source.read_bytes()
    assert not any((value < 32 and value not in (9, 10, 13)) or value == 127 for value in data), "Control byte in " + str(source)
print("source control-byte check passed", flush=True)
results = {}
for label, args in [("build", ["npm", "run", "build"]), ("tests", ["npm", "test"])]:
    result = subprocess.run(args, cwd=project, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    log = project.parent / (label + ".log")
    log.write_text(result.stdout, encoding="utf-8")
    print(label + " exit=" + str(result.returncode), flush=True)
    tail = result.stdout.splitlines()[-14:] if result.returncode == 0 else result.stdout.splitlines()[-70:]
    print("\n".join(tail), flush=True)
    if result.returncode:
        sys.exit(result.returncode)
    results[label] = {"command": " ".join(args), "exit_code": result.returncode, "log_sha256": hashlib.sha256(log.read_bytes()).hexdigest()}
    if label == "tests":
        counts = {}
        for key in ["tests", "pass", "fail", "cancelled", "skipped", "todo"]:
            # Node 18 emits "# tests 1", Node 20+ emits "ℹ tests 1"; accept both.
            matches = re.findall(r"^(?:#|\u2139) " + key + r" (\d+)\s*$", result.stdout, re.MULTILINE)
            assert matches, "Missing TAP count: " + key
            counts[key] = int(matches[-1])
        assert counts["tests"] == counts["pass"] and counts["fail"] == counts["cancelled"] == counts["skipped"] == counts["todo"] == 0
        results["tests"]["counts"] = counts

input_files = [project / name for name in ["package.json", "package-lock.json", "tsconfig.json", "manifest.json"]]
for folder in ["src", "scripts", "tests", "dist"]:
    input_files.extend(path for path in (project / folder).rglob("*") if path.is_file() and path.suffix in {".ts", ".cjs", ".py", ".js"})
inputs = {path.relative_to(project).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(input_files)}
report = {"validated_at_utc": datetime.now(timezone.utc).isoformat(), "toolpkg_id": "com.operit.github_workbench", "version": "0.1.0", "node": subprocess.check_output(["node", "--version"], text=True).strip(), "typescript": json.loads((project / "node_modules" / "typescript" / "package.json").read_text())["version"], "results": results, "input_sha256": inputs, "scope": "Local compilation and offline mocks; no Operit installation, host UI or live GitHub writes"}
report_file.parent.mkdir(exist_ok=True)
report_file.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("Recorded docs/offline-results.json", flush=True)