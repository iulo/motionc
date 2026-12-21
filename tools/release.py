"""Check the release snapshot and assemble only reviewed distribution files."""
import hashlib
import io
import json
import re
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

PACKAGES = ("runtime", "compiler", "figma", "cli")
SKILLS = ("capture", "bind", "optimize", "verify")
PATTERNS = {
    "local path": r"(?i)(?:/(?:users|home|private/tmp)/[^/\s]+/|[a-z]:[\\/]users[\\/])",
    "email": r"(?i)[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b",
    "credential": r"(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|npm_[a-zA-Z0-9]{30,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|AKIA[0-9A-Z]{16}|://[^/\s]+:[^/\s]+@)",
    "private address": r"(?i)\b(?:local[h]ost|(?:127|10)\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)\b",
    "design link": r"figma\.com/(?:design|file)/[A-Za-z0-9_-]{12,}",
}


def check(ok, reason):
    if not ok:
        raise SystemExit(reason)


def scan(data):
    text = data.decode("utf-8")
    check("\0" not in text, "Unexpected binary file")
    for label, pattern in PATTERNS.items():
        check(not re.search(pattern, text), "Release stopped: suspected " + label)


def sources():
    paths = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
    for name in filter(None, paths):
        p = Path(name)
        check(p.is_file() and not p.is_symlink(), "Unexpected source entry")
        check(p.name in {"LICENSE", ".gitignore"} or p.suffix in {
            ".js", ".mjs", ".ts", ".json", ".css", ".html", ".md", ".yml", ".yaml", ".py"
        }, "Unexpected source file type")
        scan(name.encode())
        scan(p.read_bytes())


def package(path, directory, version):
    with tarfile.open(path, "r:gz") as archive:
        seen = set()
        for member in archive:
            name = member.name.removeprefix("package/")
            check(member.isfile() and member.name == "package/" + name and name not in seen,
                  "Unexpected or duplicate npm entry")
            seen.add(name)
            standard = name in {"package.json", "LICENSE", "README.md"} or re.fullmatch(
                r"dist/[a-zA-Z0-9_-]+\.(?:js|d\.ts)", name)
            extra = directory == "cli" and (name == "bin/motionc.js" or
                name in {"docs/capture.md", "docs/capture.zh-CN.md", "docs/bindings.md", "docs/bindings.zh-CN.md", "docs/reference.md"} or
                name in {f"skills/motionc-{s}/SKILL.md" for s in SKILLS} or
                name == "skills/motionc-optimize/scripts/size.mjs")
            check(standard or extra, "Unexpected npm file")
            data = archive.extractfile(member).read()
            scan(data)
            if name == "package.json":
                obj = json.loads(data)
                expected = "@motionc/" + directory
                check(obj["name"] == expected and obj["version"] == version and not obj.get("private"),
                      "Unexpected package identity")
                check(obj["repository"]["url"] == "git+https://github.com/iulo/motionc.git",
                      "Wrong repository")
                check(all(v == version for k, v in obj.get("dependencies", {}).items()
                          if k.startswith("@motionc/")), "Mismatched dependency")
            elif name.startswith("skills/"):
                check(Path(name).read_bytes() == data, "Stale skill")
        check({"package.json", "dist/index.js", "LICENSE"} <= seen, "Incomplete package")


def bundle(paths):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for source, name in paths:
            data = Path(source).read_bytes()
            scan(data)
            info = zipfile.ZipInfo(name)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, data)
    return stream.getvalue()


def main(tag):
    cli_only = tag.startswith("cli-")
    tag = tag.removeprefix("cli-")
    check(re.fullmatch(r"v\d+\.\d+\.\d+", tag), "Expected vX.Y.Z")
    sources()
    assets = {}
    for directory in PACKAGES:
        name = "motionc-" + directory
        file = Path("dist/packages") / f"{name}-{tag[1:]}.tgz"
        package(file, directory, tag[1:])
        assets[file.name] = file.read_bytes()
    items = [f"skills/motionc-{s}/SKILL.md" for s in SKILLS]
    items.append("skills/motionc-optimize/scripts/size.mjs")
    assets["motionc-skills.zip"] = bundle([(p, p.removeprefix("skills/")) for p in items] + [("LICENSE", "LICENSE")])
    for app, files in [("figma-plugin", ("manifest.json", "code.js", "ui.html")),
                       ("playground", ("demo.html", "bindings.html", "references.html"))]:
        assets[f"motionc-{app}.zip"] = bundle([(f"apps/{app}/dist/{f}", f) for f in files] + [("LICENSE", "LICENSE")])
    if cli_only:
        filename = f"motionc-cli-{tag[1:]}.tgz"
        assets = {filename: assets[filename]}
    output = Path("dist/release")
    output.mkdir(exist_ok=False)
    for name, data in assets.items():
        (output / name).write_bytes(data)
    (output / "SHA256SUMS").write_text("".join(
        f"{hashlib.sha256(data).hexdigest()}  {name}\n" for name, data in sorted(assets.items())))
    print(f"Release snapshot checked, {len(assets)} artifacts selected")


if __name__ == "__main__":
    main(sys.argv[1])
