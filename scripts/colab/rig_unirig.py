"""Auto-rig TRELLIS.2 GLBs with UniRig (skeleton + clean learned skin weights).

Replaces the naive Euclidean proximity-weight bind that caused cloak/ear
spiking in Runs 1 & 2. Runs on the same Colab GPU after `generate_village.py`.

Usage (inside Colab):
    python3 rig_unirig.py --input /content/out/rabbit.glb --output /content/out/rabbit_rigged.glb
"""

import argparse
import os
import subprocess
import sys
from pathlib import Path

UNIRIG_DIR = Path(os.environ.get("UNIRIG_DIR", "/content/UniRig"))


def run(cmd: list[str], cwd: Path | None = None) -> None:
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=str(cwd) if cwd else None, check=True)


def rig_glb(input_glb: Path, output_glb: Path, seed: int = 42) -> None:
    if not UNIRIG_DIR.exists():
        raise FileNotFoundError(
            f"UniRig not found at {UNIRIG_DIR}. Clone VAST-AI-Research/UniRig first."
        )
    if not input_glb.is_file():
        raise FileNotFoundError(f"Input GLB not found: {input_glb}")

    output_glb.parent.mkdir(parents=True, exist_ok=True)
    work_dir = output_glb.parent / f".unirig_{input_glb.stem}"
    work_dir.mkdir(parents=True, exist_ok=True)

    skel_fbx = work_dir / f"{input_glb.stem}_skeleton.fbx"
    skin_fbx = work_dir / f"{input_glb.stem}_skinned.fbx"

    # 1. Predict skeleton (learned joints instead of a fixed proximity template)
    run(
        [
            "bash",
            "launch/inference/generate_skeleton.sh",
            "--input",
            str(input_glb.resolve()),
            "--output",
            str(skel_fbx.resolve()),
            "--seed",
            str(seed),
        ],
        cwd=UNIRIG_DIR,
    )

    # 2. Predict learned skinning weights (prevents arm-to-cloak/ear tearing)
    run(
        [
            "bash",
            "launch/inference/generate_skin.sh",
            "--input",
            str(skel_fbx.resolve()),
            "--output",
            str(skin_fbx.resolve()),
        ],
        cwd=UNIRIG_DIR,
    )

    # 3. Merge original painted texture & UVs back onto the rigged mesh -> GLB
    run(
        [
            "bash",
            "launch/inference/merge.sh",
            "--source",
            str(skin_fbx.resolve()),
            "--target",
            str(input_glb.resolve()),
            "--output",
            str(output_glb.resolve()),
        ],
        cwd=UNIRIG_DIR,
    )
    print(f"Rigged GLB saved: {output_glb} ({output_glb.stat().st_size:,} bytes)", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Auto-rig a TRELLIS.2 GLB using UniRig.")
    parser.add_argument("--input", required=True, type=Path, help="Path to raw TRELLIS.2 .glb")
    parser.add_argument("--output", required=True, type=Path, help="Path to rigged output .glb")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for skeleton prediction")
    args = parser.parse_args()
    rig_glb(args.input, args.output, seed=args.seed)


if __name__ == "__main__":
    main()
