"""Independent local build stages. No Colab imports or credentials required."""
from pathlib import Path
from hashlib import sha256
import json
import os
import shutil
import subprocess
import sys

ART = Path(__file__).resolve().parent
ROOT = ART.parents[1]
TOOLS = ART.parent / "blender"
VILLAGE = ROOT / "apps/web/src/components/village"
LEVELS = ("near", "far", "tiny")


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def stage(directory, name, inputs, settings, outputs, command):
    stamp = directory / (name + ".stamp.json")
    key = sha256(json.dumps([settings, [digest(p) for p in inputs]], sort_keys=True).encode()).hexdigest()
    try:
        old = json.loads(stamp.read_text())
        if old["key"] == key and old["outputs"] == {f: digest(directory / f) for f in outputs}:
            print("cached", name, directory.parent.name)
            return
    except (OSError, ValueError, TypeError, KeyError):
        pass
    stamp.unlink(missing_ok=True)
    subprocess.run(command, cwd=ROOT, check=True)
    stamp.write_text(json.dumps({"key": key, "outputs": {f: digest(directory / f) for f in outputs}}))


def review(directory, baseline=None):
    directory = directory.resolve()
    name = json.loads((directory / "raw.json").read_text())["name"]
    manifest = json.loads((ART / "batch.json").read_text())
    row = next(r for r in manifest["assets"] if r["name"] == name)
    blender = os.getenv("BLENDER") or shutil.which("blender") or "/Applications/Blender.app/Contents/MacOS/Blender"
    yaw = float(os.getenv("YAW", row.get("yaw", 0)))
    raw = directory / "raw.glb"
    masters = [level + ".glb" for level in LEVELS]
    runtime = [level + ".runtime.glb" for level in LEVELS]
    finish = TOOLS / "finish_village_asset.py"
    version = subprocess.check_output([blender, "--version"], text=True).splitlines()[0]
    stage(directory, "finish", [raw, finish, TOOLS / "rig_triposr_critter.py", TOOLS / "village_anatomy.py"],
          [name, version, yaw, row["lod"], row["rig"], row.get("singleSurface", False),
           row.get("targetHeight", 0.76 if row["rig"] else 1.0), row.get("anchors", [])],
          masters + ["finish.json"], [blender, "-b", "--factory-startup", "--python-exit-code", "1",
          "-P", finish, "--", name, raw, "--yaw", str(yaw)])
    tsx = ROOT / "node_modules/.bin/tsx"
    pack = TOOLS / "pack-village.ts"
    stage(directory, "pack", [pack, ROOT / "package-lock.json", *(directory / m for m in masters)],
          {}, runtime + ["runtime.json"], [tsx, pack, directory])
    renderer = TOOLS / "review-village.ts"
    inputs = [renderer, TOOLS / "porch-review.ts", ROOT / "apps/web/public/models/village/hero/cottage.glb", TOOLS / "render-review.ts", raw, directory / "finish.json",
              *(directory / m for m in masters + runtime), *sorted(VILLAGE.rglob("*.ts"))]
    baseline = baseline or row.get("baseline")
    if baseline:
        inputs.append(ROOT / baseline)
    stage(directory, "render", inputs, [name, baseline, row["profile"], row["anchors"], os.getenv("CHROME_CHANNEL")],
          ["review.png", "porch.png", "metrics.json"], [tsx, renderer, name, directory, baseline or ""])
    if row["rig"]:
        capture = TOOLS / "capture-runtime-critters.ts"
        stage(directory, "motion", [capture, TOOLS / "render-runtime-critters.ts",
              directory / "near.runtime.glb", *sorted(VILLAGE.rglob("*.ts"))],
              [name, os.getenv("CHROME_CHANNEL")], ["contacts.json", "motion.webp", "faces.webp", "acting.json", f"{name}-rest.png"],
              [tsx, capture, "--candidate", directory])
    print(directory / "review.png")


if __name__ == "__main__":
    review(Path(sys.argv[1]), sys.argv[2] if len(sys.argv)>2 else None)
