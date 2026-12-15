"""Generate textured village GLBs with TRELLIS.2. Runs on the Colab GPU."""

import json
import os
import sys
from pathlib import Path

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
os.environ.setdefault("ATTN_BACKEND", "xformers")
os.environ.setdefault("SPARSE_ATTN_BACKEND", "xformers")

sys.path.insert(0, "/content/TRELLIS.2")

import torch
from PIL import Image

from trellis2.pipelines import Trellis2ImageTo3DPipeline
import o_voxel

from huggingface_hub import snapshot_download

REVISION = "af44b45f2e35a493886929c6d786e563ec68364d"


def prepare_weights():
    # Use local paths for every dependency. The upstream default background
    # remover is separately gated. Use the public BiRefNet weights instead.
    dino = snapshot_download("facebook/dinov3-vitl16-pretrain-lvd1689m",
                             revision="ea8dc2863c51be0a264bab82070e3e8836b02d51",
                             token=os.environ.pop("HF_TOKEN"),
                             allow_patterns=["config.json", "model.safetensors"])
    rembg = snapshot_download("ZhengPeng7/BiRefNet",
                              revision="e2bf8e4460fc8fa32bba5ea4d94b3233d367b0e4",
                              allow_patterns=["config.json", "*.py", "model.safetensors"])
    decoder = snapshot_download("microsoft/TRELLIS-image-large",
                                revision="25e0d31ffbebe4b5a97464dd851910efc3002d96",
                                allow_patterns=["ckpts/ss_dec_conv3d_16l8_fp16.*"])
    weights = Path(snapshot_download("microsoft/TRELLIS.2-4B", revision=REVISION,
                                    allow_patterns=["pipeline.json", "ckpts/*"]))
    config = json.loads((weights / "pipeline.json").read_text())
    args = config["args"]
    args["image_cond_model"]["args"]["model_name"] = dino
    args["rembg_model"]["args"]["model_name"] = rembg
    target = Path("/content/village-weights")
    target.mkdir(exist_ok=True)
    for folder, origin in [("ckpts", weights / "ckpts"), ("microsoft/TRELLIS-image-large", decoder)]:
        link = target / folder
        link.parent.mkdir(exist_ok=True, parents=True)
        link.unlink(missing_ok=True)
        link.symlink_to(origin, target_is_directory=True)
    (target / "pipeline.json").write_text(json.dumps(config))
    return str(target)


def generate(pipeline, job) -> None:
    gpu = torch.cuda.get_device_name(0)
    tier = job["tier"]
    if tier == "1024" and not any(card in gpu for card in ("A100", "H100")):
        raise RuntimeError(f"Unexpected accelerator {gpu} for 1024")
    pipeline_type = "1024_cascade" if tier == "1024" else "512"
    texture_size = 2048 if tier == "1024" else 1024
    print(f"gpu={gpu} pipeline={pipeline_type} texture={texture_size}", flush=True)

    out = Path("/content/out")
    out.mkdir(parents=True, exist_ok=True)

    dest = out / (job["key"] + ".glb")
    dest.unlink(missing_ok=True)
    image = Image.open("/content/input")
    mesh = pipeline.run(image, seed=job["seed"], pipeline_type=pipeline_type)[0]
    glb = o_voxel.postprocess.to_glb(
        vertices=mesh.vertices,
        faces=mesh.faces,
        attr_volume=mesh.attrs,
        coords=mesh.coords,
        attr_layout=mesh.layout,
        voxel_size=mesh.voxel_size,
        aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
        decimation_target=job["faces"],
        texture_size=texture_size,
        remesh=True,
        remesh_band=1,
        remesh_project=0,
        verbose=True,
    )
    temp = dest.with_suffix(".part.glb")
    glb.export(str(temp))
    temp.replace(dest)
    print(f"saved {dest} {dest.stat().st_size}", flush=True)


def serve(lines):
    pipeline = None
    for line in lines:
        job = json.loads(line)
        if pipeline is None:
            pipeline = Trellis2ImageTo3DPipeline.from_pretrained(prepare_weights())
            pipeline.cuda()
        generate(pipeline, job)
        torch.cuda.empty_cache()
        print("VILLAGE_DONE " + job["key"], flush=True)


if __name__ == "__main__":
    serve(sys.stdin)
