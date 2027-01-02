# The middle of sdk/rays/clean.slang's network for a Mac's Neural Engine, from the same numbers: FOLDER/clean.mlmodelc. It takes
# what `enter` gives for a tile, and gives what `gather` reads.   python neural.py clean.tza FOLDER    (numpy, zstandard, coremltools)
import struct, sys, tempfile
import coremltools as ct, numpy as np, zstandard
from coremltools.converters.mil import Builder as mb
from coremltools.converters.mil.mil import types

SIDE = 1088  # as rays.mm has it
file = open(sys.argv[1], "rb").read()
at, numbers = struct.unpack_from("<Q", file, 4)[0], {}
many, at = struct.unpack_from("<I", file, at)[0], at + 4
for _ in range(many):
    n = struct.unpack_from("<H", file, at)[0]
    name, d = file[at + 2 : at + 2 + n].decode(), file[at + 2 + n]
    dims = struct.unpack_from(f"<{d}I", file, at + 3 + n)
    at += 3 + n + 5 * d
    kind, packed, start, size = struct.unpack_from("<cBQQ", file, at)
    data, at = file[start : start + size], at + 18
    numbers[name] = np.frombuffer(zstandard.decompress(data) if packed else data, {b"f": "<f4", b"h": "<f2", b"b": "i1"}[kind]).reshape(dims)

half = lambda a: np.asarray(a).astype(np.float16)
# every layer gives whole numbers from 0 to 255, and the engine is quickest when it's told so
whole = lambda x: mb.dequantize(
    input=mb.quantize(input=x, scale=half(1), zero_point=np.uint8(0), output_dtype="uint8"), scale=half(1), zero_point=np.uint8(0)
)


def layer(name, x):
    less = 32 if name.endswith("fe_conv") else 1
    weight = mb.constexpr_blockwise_shift_scale(
        data=numbers[name + ".weight"], scale=half(numbers[name + ".scale"].reshape(-1, 1, 1, 1) / less)
    )
    return mb.conv(x=x, weight=weight, bias=half(numbers[name + ".bias"] / less), pad_type="same")


def size(name, x):
    near = now = whole(layer(name + ".spat_conv", x))
    if name + ".expd_conv.weight" in numbers:
        now = whole(layer(name + ".expd_conv", near))
    if name + ".proj_conv.weight" in numbers:
        kept = mb.mul(x=near, y=half(numbers[name + ".proj_conv.residual_scale"][0]))
        now = whole(mb.add(x=layer(name + ".proj_conv", now), y=kept))
    return now


pool = lambda x: mb.max_pool(x=x, kernel_sizes=[2, 2], strides=[2, 2], pad_type="valid")
up = lambda x, was: whole(mb.add(x=mb.upsample_nearest_neighbor(x=x, scale_factor_height=2, scale_factor_width=2), y=was))


@mb.program(input_specs=[mb.TensorSpec((1, 128, SIDE // 2, SIDE // 2), dtype=types.fp16)], opset_version=ct.target.macOS15)
def network(x):
    was = [whole(x)]
    for name in ("enc0", "enc1", "enc2", "enc3"):
        was.append(pool(size(name, was[-1])))
    now = size("enc4b", size("enc4a", was.pop()))
    says = [layer("enc4b.fe_conv", now)]
    for name in ("dec3", "dec2", "dec1", "dec0"):
        now = size(name, up(now, was.pop()))
        says.append(layer(name + ".fe_conv", now))
    return tuple(mb.identity(x=s, name=f"f{i}") for i, s in enumerate(reversed(says)))


made = ct.convert(
    network, minimum_deployment_target=ct.target.macOS15, compute_units=ct.ComputeUnit.CPU_AND_NE, compute_precision=ct.precision.FLOAT16, skip_model_load=True
)
with tempfile.TemporaryDirectory() as d:
    made.save(f"{d}/clean.mlpackage")
    ct.models.utils.compile_model(f"{d}/clean.mlpackage", f"{sys.argv[2]}/clean.mlmodelc")
