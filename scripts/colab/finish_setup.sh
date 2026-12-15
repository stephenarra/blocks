#!/bin/bash
# Continue TRELLIS.2 setup after flash-attn's source build failed.
# Uses a CUDA 12.4 nvcc that matches the conda torch, and xformers instead of flash-attn.
set -euo pipefail
source /opt/conda/etc/profile.d/conda.sh
conda activate trellis2
# setup.sh may have activated trellis2 in the parent shell already.
export PATH="/opt/conda/envs/trellis2/bin:$PATH"
test "$CONDA_PREFIX" = /opt/conda/envs/trellis2
test "$(command -v python)" = "$CONDA_PREFIX/bin/python"

echo "[setup] torch $(python -c 'import torch; print(torch.__version__, torch.version.cuda)')"

if ! python -c "import xformers" >/dev/null 2>&1; then
  python -m pip install "xformers==0.0.29.post2" --index-url https://download.pytorch.org/whl/cu124
fi
python -c "import torch, xformers; print('xformers', xformers.__version__, 'torch', torch.__version__)"

if [ ! -x "${CONDA_PREFIX}/bin/nvcc" ]; then
  conda install -y -c nvidia cuda-nvcc=12.4.131
fi
# nvcc alone has no toolkit headers. cuda-cudart-dev supplies cuda_runtime.h
# next to the conda compiler. Do not point CUDA_HOME at the env prefix:
# that hides the headers nvcc finds on its own.
conda install -y -c nvidia cuda-cudart-dev=12.4.127 cuda-cccl=12.4.127
# Headers now live in $CONDA_PREFIX/include. Point the compiler there.
# Torch also includes cusparse.h from the pip NVIDIA packages, which are not
# on the default include path.
export CUDA_HOME="${CONDA_PREFIX}"
export PATH="${CUDA_HOME}/bin:${PATH}"
NVIDIA_INC="$(find "${CONDA_PREFIX}/lib/python3.10/site-packages/nvidia" -type d -name include | paste -sd: -)"
export CPATH="${NVIDIA_INC}:${CUDA_HOME}/include"
export CPLUS_INCLUDE_PATH="${CPATH}"
NVIDIA_LIB="$(find "${CONDA_PREFIX}/lib/python3.10/site-packages/nvidia" -type d -name lib | paste -sd: -)"
export LIBRARY_PATH="${NVIDIA_LIB}"
export LD_LIBRARY_PATH="${NVIDIA_LIB}${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
# The linker is only given -L$CONDA_PREFIX/lib. Put the pip CUDA libs there.
while IFS= read -r so; do
  ln -sfn "${so}" "${CONDA_PREFIX}/lib/$(basename "${so}")"
done < <(find "${CONDA_PREFIX}/lib/python3.10/site-packages/nvidia" -name 'libcudart.so*' -o -name 'libnvrtc.so*' -o -name 'libcublas.so*' -o -name 'libcusparse.so*' -o -name 'libcurand.so*')
# -lcudart follows the unversioned name. Point it at the pip CUDA 12.4 library,
# not the broken conda symlink libcudart.so -> libcudart.so.12.4.127.
ln -sfn "${CONDA_PREFIX}/lib/python3.10/site-packages/nvidia/cuda_runtime/lib/libcudart.so.12" "${CONDA_PREFIX}/lib/libcudart.so"
nvcc --version
test -f "${CUDA_HOME}/include/cuda_runtime_api.h"
test -n "${NVIDIA_INC}"

cd /content/TRELLIS.2
# A previous attempt left a partial clone here, and setup.sh refuses to reuse it.
rm -rf /tmp/extensions
# GLB export needs rasterization. nvdiffrec is only for environment-light previews.
export MAX_JOBS=2
pip install 'transformers==4.57.3' einops
# Reuse wheels only for the same accelerator, CPython/Torch/CUDA ABI
# and installer revision. Rebuild on any failed compatibility probe.
mkdir -p /tmp/extensions/wheels
abi="$(python -c 'import sys,torch,platform;print(sys.implementation.cache_tag,platform.machine(),torch.__version__,torch.version.cuda,torch.cuda.get_device_capability(),torch._C._GLIBCXX_USE_CXX11_ABI)')"
wheel_dir=/tmp/extensions/wheels
restore_wheels() {
  test -f /content/wheels.tar || return 1
  tar -xf /content/wheels.tar -C "$wheel_dir" || return 1
  test "$(cat "$wheel_dir/abi")" = "$abi" || return 1
  python -m pip install --force-reinstall "$wheel_dir"/*.whl --no-deps || return 1
  python -c 'import torch, nvdiffrast.torch, flex_gemm, cumesh, o_voxel'
}
build_wheel() {
  local path=$1
  if [ "$#" = 3 ]; then
    git init -q "$path"
    git -C "$path" fetch --depth 1 "$2" "$3"
    git -C "$path" checkout --detach FETCH_HEAD
    git -C "$path" submodule update --init --recursive
  fi
  python -m pip wheel --no-deps --no-build-isolation -w "$wheel_dir" "$path"
}
if ! restore_wheels; then
  rm -f "$wheel_dir"/*.whl
  build_wheel /tmp/extensions/nvdiffrast https://github.com/NVlabs/nvdiffrast.git 253ac4fcea7de5f396371124af597e6cc957bfae
  build_wheel /tmp/extensions/CuMesh https://github.com/JeffreyXiang/CuMesh.git 12289e1062f0603f2f0d0771b02e1395d247f26f
  build_wheel /tmp/extensions/FlexGEMM https://github.com/JeffreyXiang/FlexGEMM.git 6dd94a859c26ee8246888502eada3dd8ad85532e
  build_wheel /content/TRELLIS.2/o-voxel
  python -m pip install --force-reinstall --no-deps "$wheel_dir"/*.whl
  echo "$abi" > "$wheel_dir/abi"
fi
tar -cf /content/built-wheels.tar -C "$wheel_dir" .
python - << 'PY'
mods = ["xformers.ops", "nvdiffrast", "flex_gemm", "cumesh", "o_voxel"]
failed = []
for name in mods:
    try:
        __import__(name)
        print("import", name, "ok")
    except Exception as exc:
        failed.append(f"{name}: {exc}")
        print("import", name, "FAIL", exc)
if failed:
    raise SystemExit(1)
print("extensions ok")
PY
