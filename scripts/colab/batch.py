"""Run a resumable village batch in a disposable Colab session."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import uuid
import time

HERE = Path(__file__).resolve().parent
ART = HERE.parent / "image-to-3d"
OUT = ART / "out"
SCRIPTS = ("bootstrap.sh", "finish_setup.sh", "generate_village.py")


def textured(path):
    try:
        data = path.read_bytes()
        magic, version, size, n, tag = struct.unpack_from("<4sIII4s", data)
        if (magic, version, size, tag) != (b"glTF", 2, len(data), b"JSON"):
            return False
        doc = json.loads(data[20:20+n])
        length, tag = struct.unpack_from("<I4s", data, 20+n)
        if tag != b"BIN\0" or length + n + 28 != size:
            return False
        primitives = [p for mesh in doc["meshes"] for p in mesh["primitives"]]
        for p in primitives:
            mat = doc["materials"][p["material"]]["pbrMetallicRoughness"]
            tex = doc["textures"][mat["baseColorTexture"]["index"]]
            view = doc["bufferViews"][doc["images"][tex["source"]]["bufferView"]]
            if not {"POSITION", "TEXCOORD_0"} <= p["attributes"].keys():
                return False
            if not 0 < view["byteLength"] <= length - view.get("byteOffset", 0):
                return False
        return bool(primitives)
    except (OSError, ValueError, IndexError, TypeError, KeyError, struct.error):
        return False


def plan(manifest, names, tier, *, review=False):
    assets = {row["name"]: row for row in manifest["assets"]}
    if len(assets) != len(manifest["assets"]) or not names or len(set(names)) != len(names):
        raise ValueError("Missing or duplicate asset names")
    recipe = dict(source=re.search(r"^revision=([a-f0-9]{40})$", (HERE / "bootstrap.sh").read_text(), re.M)[1],
                  generator=hashlib.sha256((HERE / "generate_village.py").read_bytes()).hexdigest())
    pilot = json.loads((HERE / "pilot-recipe.json").read_text())
    jobs = []
    for name in names:
        if name not in assets or not re.fullmatch("[a-z0-9_]+", name):
            raise ValueError(f"Invalid asset {name}")
        row = assets[name]
        image = (ART / row["image"]).resolve()
        if ART not in image.parents or not image.is_file():
            raise ValueError(f"Missing or invalid source {image}")
        subprocess.run(
            ["node", "-e", "require('sharp')(process.argv[1]).stats().catch(e=>{console.error(e);process.exit(1)})",
             str(image)], cwd=ART, check=True,
        )
        job = dict(name=name, recipe=recipe, tier=tier, faces=row["faces"],
                   seed=row.get("seed", manifest["seed"]), image=hashlib.sha256(image.read_bytes()).hexdigest())
        if (type(job["faces"]) != int or type(job["seed"]) != int
                or not 0 <= job["seed"] < 2**32 or type(row["rig"]) != bool
                or len(row["lod"]) != 3 or not all(type(n) == int for n in row["lod"])
                or not job["faces"] >= row["lod"][0] > row["lod"][1] > row["lod"][2] > 2):
            raise ValueError(f"Invalid face budgets, rig flag or seed for {name}")
        # Retain the original, immutable pilot folders only for an exact
        # match of the inputs and the equivalent single-job generation code.
        recipes = [recipe]
        if recipe == pilot["compatible"]:
            recipes.insert(0, pilot["original"])
        for candidate in recipes:
            job = dict(job, recipe=candidate)
            job.pop("key", None)
            job["key"] = hashlib.sha256(json.dumps(job, sort_keys=True).encode()).hexdigest()
            path = OUT / name / job["key"] / "raw.glb"
            try:
                cached = json.loads(path.with_suffix(".json").read_text()) == job and textured(path)
            except (OSError, ValueError):
                cached = False
            if cached:
                break
        print("cached" if cached else "generate", name, path, flush=True)
        if review and not cached:
            raise ValueError(f"Missing validated {tier} result for {name}")
        if review or not cached:
            jobs.append((job, image, path))
    return jobs


def authorize(token):
    if not token:
        raise SystemExit("Set HF_TOKEN or HF_TOKEN_FILE before generating")
    conn = http.client.HTTPSConnection("huggingface.co", timeout=20)
    try:
        conn.request("HEAD", "/facebook/dinov3-vitl16-pretrain-lvd1689m/resolve/ea8dc2863c51be0a264bab82070e3e8836b02d51/model.safetensors",
                     headers={"Authorization": "Bearer " + token})
        response = conn.getresponse()
        if response.status not in (200, 302, 307) or not response.getheader("x-repo-commit"):
            raise SystemExit(f"DINOv3 weights unavailable ({response.status}). No GPU allocated.")
    finally:
        conn.close()


def commands(session):
    cli = os.getenv("COLAB") or shutil.which("colab") or str(Path.home() / "tools/colab-cli/bin/colab")

    def run(command, *args):
        env = os.environ.copy()
        if command == "new":
            env.setdefault("COLAB_CLI_REQUEST_TIMEOUT", "60")
            env.setdefault("COLAB_CLI_ASSIGN_RETRIES", "1")
        if command == "new":
            result = subprocess.run([cli, command, "-s", session, *args], env=env,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=300)
            print(result.stdout, flush=True)
            result.check_returncode()
        else:
            subprocess.run([cli, command, "-s", session, *args], env=env, check=True, timeout=300)

    def execute(script, *, kernel=False):
        # Forward subprocess output through Jupyter so a failed install
        # includes its original compiler error in the local transcript.
        code = script if kernel else f"""import subprocess
with subprocess.Popen(["bash", "-eo", "pipefail", "-c", {script!r}],
                      stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as child:
    for line in child.stdout:
        print(line, end="", flush=True)
    if child.wait():
        raise RuntimeError(f"Remote command exited {{child.returncode}}")
"""
        subprocess.run([cli, "exec", "-s", session, "--timeout", "0", "-f", "/dev/stdin"],
                       input=code, text=True, check=True, timeout=3600 if "bootstrap.sh" in script else 1200)

    return run, execute


def install(gpu, run, execute):
    # Wheels are specific to the accelerator architecture and pinned toolchain.
    build = hashlib.sha256(b"".join((HERE / s).read_bytes() for s in SCRIPTS[:2])).hexdigest()
    wheels = OUT / ".wheels" / gpu / (build + ".tar")
    checksum = wheels.with_suffix(".sha256")
    if wheels.exists() and checksum.exists() and checksum.read_text() == hashlib.sha256(wheels.read_bytes()).hexdigest():
        run("upload", wheels, "/content/wheels.tar")
    execute("bash /content/bootstrap.sh")
    run("restart-kernel")
    wheels.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=wheels.parent) as tmp:
        artifact = Path(tmp) / "wheels.tar"
        try:
            run("download", "/content/built-wheels.tar", artifact)
            checksum.write_text(hashlib.sha256(artifact.read_bytes()).hexdigest())
            artifact.replace(wheels)
        except (OSError, subprocess.SubprocessError):
            print("Wheel cache unavailable. Continuing with the installed environment.")


# The notebook retains the process between CLI calls. Each completed result
# is downloaded and verified before the next image is staged.
WORKER = """
import subprocess
from pathlib import Path
if "village_worker" not in globals() or village_worker.poll() is not None:
    village_worker = subprocess.Popen(
        ["bash", "-eo", "pipefail", "-c", "export HF_TOKEN=$(cat /content/.hf_token); rm -f /content/.hf_token; "
         "source /opt/conda/etc/profile.d/conda.sh; conda activate trellis2; "
         "export LD_LIBRARY_PATH=${CONDA_PREFIX}/lib:${LD_LIBRARY_PATH:-}; "
         "cd /content/TRELLIS.2; exec python -u /content/generate_village.py"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
village_worker.stdin.write(request + "\\n")
village_worker.stdin.flush()
for line in village_worker.stdout:
    if line.strip() == "VILLAGE_DONE " + key:
        break
    print(line, end="", flush=True)
else:
    raise RuntimeError("Inference worker stopped before completing " + key)
"""


def capacity_status(output):
    match = re.search(r"Backend returned HTTP (502|503|504) while allocating", output or "")
    return match.group(1) if match else None


def allocation_limit():
    raw = os.getenv("COLAB_ALLOC_ATTEMPTS", "").strip()
    if not raw:
        return None
    try:
        limit = int(raw)
    except ValueError:
        limit = 0
    if limit < 1:
        raise SystemExit("COLAB_ALLOC_ATTEMPTS must be a positive integer")
    return limit


def allocation_wait(failure):
    base = float(os.getenv("COLAB_ALLOC_BACKOFF", "30"))
    cap = float(os.getenv("COLAB_ALLOC_BACKOFF_MAX", "300"))
    return min(cap, base * (2 ** (failure - 1)))


def sessions_idle():
    """True only when Colab reports that the failed assign created nothing."""
    cli = os.getenv("COLAB") or shutil.which("colab") or str(Path.home() / "tools/colab-cli/bin/colab")
    try:
        result = subprocess.run(
            [cli, "sessions"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, timeout=60,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode == 0 and "no active sessions" in (result.stdout or "").lower()


def open_session(cards):
    # A 502/503/504 during `colab new` means the assign was refused before a
    # runtime existed. Rotate across all candidate cards in the tier before
    # backing off and retrying. A timeout or any live session is ambiguous and
    # must not be retried.
    limit = allocation_limit()
    remaining = list(cards)
    rounds = 0
    while True:
        last_exc = None
        for gpu in list(remaining):
            session = "village-" + uuid.uuid4().hex[:10]
            run, execute = commands(session)
            try:
                run("new", "--gpu", gpu)
                return gpu, session, run, execute
            except subprocess.CalledProcessError as exc:
                output = exc.output or ""
                if "Backend rejected accelerator" in output and len(remaining) > 1:
                    print(f"[colab] {gpu} rejected by backend; trying next card.", flush=True)
                    remaining.remove(gpu)
                    continue
                status = capacity_status(output)
                if status and sessions_idle():
                    last_exc = exc
                    if gpu != remaining[-1]:
                        print(
                            f"[colab] HTTP {status} while allocating {gpu}. No session was created. "
                            f"Trying next card in tier...",
                            flush=True,
                        )
                    continue
                print("Check colab sessions for an incomplete allocation", session, flush=True)
                raise
            except (subprocess.SubprocessError, KeyboardInterrupt):
                print("Check colab sessions for an incomplete allocation", session, flush=True)
                raise
        rounds += 1
        if last_exc is not None and (limit is None or rounds < limit):
            wait = allocation_wait(rounds)
            names = "/".join(remaining)
            print(
                f"[colab] Capacity unavailable for {names}. No session was created. "
                f"Waiting {wait:.0f}s, then trying again (round {rounds}).",
                flush=True,
            )
            time.sleep(wait)
            continue
        if last_exc is not None:
            raise last_exc
        raise RuntimeError("No candidate GPUs available")


def generate(jobs, gpu, token):
    cards = [gpu] if isinstance(gpu, str) else list(gpu)
    gpu, session, run, execute = open_session(cards)
    started = time.monotonic()
    try:
        for s in SCRIPTS:
            run("upload", HERE / s, "/content/" + s)
        install(gpu, run, execute)
        process_jobs(jobs, token, run, execute)
    finally:
        try:
            run("stop")
        finally:
            OUT.mkdir(parents=True, exist_ok=True)
            with (OUT / "runs.jsonl").open("a") as log:
                print(json.dumps(dict(session=session, gpu=gpu, timestamp=time.time(),
                                      seconds=round(time.monotonic()-started, 1),
                                      completed=[j["key"] for j, _, path in jobs if path.is_file()])), file=log)


def process_jobs(jobs, token, run, execute):
    for index, (job, image, path) in enumerate(jobs):
        if hashlib.sha256(image.read_bytes()).hexdigest() != job["image"]:
            raise ValueError(f"Image changed after preflight: {image}")
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
            staging = Path(tmp)
            (staging / "job.json").write_text(json.dumps(job, indent=2))
            run("upload", image, "/content/input")
            if index == 0:
                with open(staging / "token", "x", opener=lambda p, f: os.open(p, f, 0o600)) as f:
                    f.write(token)
                run("upload", staging / "token", "/content/.hf_token")
                (staging / "token").unlink()
            request = json.dumps(job)
            execute(f"request={request!r}\nkey={job['key']!r}\n" + WORKER, kernel=True)
            part = staging / "raw.glb"
            run("download", "/content/out/" + job["key"] + ".glb", part)
            if not textured(part):
                raise ValueError(f"Invalid textured GLB for {job['name']}")
            (staging / "job.json").replace(path.with_suffix(".json"))
            part.replace(path)
            print("saved", path, flush=True)


def allocate(jobs, cards, token):
    generate(jobs, cards, token)


def main():
    manifest = json.loads((ART / "batch.json").read_text())
    parser = argparse.ArgumentParser()
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--batch", choices=manifest["batches"], default="animals")
    selection.add_argument("--only", nargs="+")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    parser.add_argument("--tier", choices=["512","1024"], help="Choose a compatible GPU without changing quality")
    args = parser.parse_args()
    gpu = os.getenv("COLAB_GPU", "A100").upper()
    if gpu not in ("A100", "H100", "L4", "T4", "G4"):
        parser.error("Unsupported COLAB_GPU")
    cards = [gpu]
    if args.tier:
        cards = ["A100", "H100"] if args.tier == "1024" else ["L4", "G4"]
        if "COLAB_GPU" in os.environ:
            if gpu not in cards and not (gpu == "T4" and args.tier == "512"):
                parser.error("COLAB_GPU conflicts with --tier")
            cards = [gpu]
    token_file = os.environ.pop("HF_TOKEN_FILE", None)
    token = os.environ.pop("HF_TOKEN", "")
    jobs = plan(manifest, args.only or manifest["batches"][args.batch],
                "1024" if cards[0] in ("A100", "H100") else "512")
    if args.dry_run or not jobs:
        return
    if not token and token_file:
        token = Path(token_file).read_text()
    local = ART.parents[1] / ".env.local"
    if not token and local.is_file():
        for line in local.read_text().splitlines():
            if line.strip().startswith("HF_TOKEN="):
                token = line.split("=", 1)[1].strip().strip("'\"")
                break
    authorize(token.strip())
    allocate(jobs, cards, token.strip())


if __name__ == "__main__":
    main()
