# look.py: a .blend that `raea blender open EDIT.tsx` built given the rest of the composition's look, so Cycles or EEVEE
# draws it as raea does: the <Environment> panorama as the world's light and sky, the <ToneMapping> curve and exposure,
# and the camera's <DepthOfField>. The scene export carries the parts, materials, lights and camera; these it lists as
# "not carried", so they are given here with the composition's own values, in raea's units.
#   raea blender run blender/look.py IN.blend OUT.blend [--hdri media/sky.hdr] [--strength 1] [--rotation 0]
#       [--no-background] [--tone agx|aces|neutral|none] [--exposure 0] [--focus M --fstop F]
#       [--engine cycles|eevee] [--samples 256] [--no-adaptive] [--size WxH] [--frame N --still OUT.png]
# --strength is the Environment's `intensity` (1 = 1000 cd/m², raea's), --rotation its `rotation` (radians,
# counter-clockwise from above), --exposure the ToneMapping's `exposure` (stops), --focus the Camera3d's `focus` and
# --fstop the DepthOfField's `aperture`. The world's ambient from the export is replaced by the panorama. --still renders
# one frame there and then (Cycles denoised with OpenImageDenoise); else render with raea blender shot OUT.blend.
import bpy, sys, os, math

NAME = "look.py"
# raea's light units against Blender's: 683 lumens a watt; raea's Environment intensity 1 is 1000 cd/m² (core/scene)
LM_PER_W = 683.0
ENV_NITS = 1000.0
# Bevy's physical camera: a Super 35 sensor 18.66 mm tall (bevy_post_process dof sensor_height)
SENSOR_MM = 18.66


def fail(why):
    print(f"FAILED  {NAME}: {why}", file=sys.stderr)
    sys.exit(1)


def argv():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(a, k, d=None):
    return a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else d


def images_found(sc):
    """Fails, naming each, on an image a rendered material, light or the world reads whose file isn't there: Blender
    draws it magenta without a word, and a bake bounces the magenta."""
    trees = {}
    for i in bpy.context.evaluated_depsgraph_get().object_instances:
        o = i.object.original
        if o.hide_render:
            continue
        for m in [s.material for s in i.object.material_slots] + list(getattr(i.object.data, "materials", None) or []):
            if m:
                trees.setdefault(f"material {m.original.name}", m.original.node_tree)
        if o.type == "LIGHT":
            trees.setdefault(f"light {o.name}", o.data.node_tree)
    if sc.world:
        trees.setdefault(f"world {sc.world.name}", sc.world.node_tree)
    lost, seen = [], set()

    def look_in(where, tree):
        if tree is None or (where, tree.name_full) in seen:
            return
        seen.add((where, tree.name_full))
        for n in tree.nodes:
            if n.mute or not any(s.is_linked for s in n.outputs):
                continue
            if n.type == "GROUP":
                look_in(where, n.node_tree)
            img = getattr(n, "image", None) if n.type in ("TEX_IMAGE", "TEX_ENVIRONMENT") else None
            if img is None or img.packed_file or len(img.packed_files) or img.source not in ("FILE", "SEQUENCE", "MOVIE", "TILED"):
                continue
            path = bpy.path.abspath(img.filepath, library=img.library)
            files = [path.replace("<UDIM>", str(t.number)) for t in img.tiles] if img.source == "TILED" else [path]
            lost.extend(f"{where}, node {n.name}: {f}" for f in files if not os.path.isfile(f))

    for where, tree in trees.items():
        look_in(where, tree)
    if lost:
        fail(f"{len(lost)} image node(s) read a file that isn't there (Blender would draw them magenta):\n  " + "\n  ".join(sorted(lost)))


def world(a, base_exposure):
    hdri = opt(a, "--hdri")
    if not hdri:
        return "kept the export's ambient"
    path = os.path.abspath(hdri)
    if not os.path.isfile(path):
        fail(f"no panorama {path}")
    sc = bpy.context.scene
    w = bpy.data.worlds.new("raea-environment")
    if not getattr(w, "node_tree", None) or not w.node_tree.nodes:
        w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    coord = nt.nodes.new("ShaderNodeTexCoord")
    turn = nt.nodes.new("ShaderNodeMapping")
    # raea's panorama (systems/environment Equirect::sample) puts the picture's middle straight ahead (-Z) and its
    # right half to +X; Blender's puts its middle along -X. The export's root turns raea's y up to Blender's z up
    # (raea -Z ahead is Blender +Y), so the same panorama is a quarter turn about +Z away; and raea's `rotation` turns the
    # environment counter-clockwise from above, which the lookup undoes: the vector is turned by pi/2 - rotation
    turn.inputs["Rotation"].default_value = (0.0, 0.0, math.pi / 2 - float(opt(a, "--rotation", "0")))
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(path)
    light = nt.nodes.new("ShaderNodeBackground")
    strength = float(opt(a, "--strength", "1")) * ENV_NITS / LM_PER_W
    light.inputs["Strength"].default_value = strength
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(coord.outputs["Generated"], turn.inputs["Vector"])
    nt.links.new(turn.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], light.inputs["Color"])
    if "--no-background" in a:
        # light and reflections from the panorama, a black sky where the camera sees it (raea's background={false})
        path_ = nt.nodes.new("ShaderNodeLightPath")
        black = nt.nodes.new("ShaderNodeBackground")
        black.inputs["Strength"].default_value = 0.0
        mix = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(path_.outputs["Is Camera Ray"], mix.inputs["Fac"])
        nt.links.new(light.outputs["Background"], mix.inputs[1])
        nt.links.new(black.outputs["Background"], mix.inputs[2])
        nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    else:
        nt.links.new(light.outputs["Background"], out.inputs["Surface"])
    sc.world = w
    return f"panorama {os.path.basename(path)} at strength {strength:.3f}"


def tone(a, base_exposure):
    sc = bpy.context.scene
    want = opt(a, "--tone", "agx").lower()
    # Blender's view transforms by their names in this Blender (5.x: AgX, ACES 1.3, Khronos PBR Neutral, Standard).
    # The list comes from its colour config at run time (the RNA's static items say only NONE): try each name
    pick = {"agx": ["AgX"], "aces": ["ACES 1.3", "ACES 2.0", "Filmic"], "neutral": ["Khronos PBR Neutral"], "none": ["Standard"]}.get(want)
    if pick is None:
        fail(f"--tone is agx, aces, neutral or none, got {want}")
    got, why = None, ""
    for n in pick:
        try:
            sc.view_settings.view_transform = n
            got = n
            break
        except TypeError as e:
            why = str(e)
    if got is None:
        fail(f"this Blender has none of {pick}: {why}")
    sc.view_settings.look = "None"
    sc.view_settings.exposure = base_exposure + float(opt(a, "--exposure", "0"))
    return f"{got}, exposure {sc.view_settings.exposure:+.2f}"


def lens(a):
    cam = bpy.context.scene.camera
    if cam is None:
        return "no camera"
    focus = opt(a, "--focus")
    if focus is None:
        cam.data.dof.use_dof = False
        return "no depth of field"
    # the same vertical field of view on Bevy's sensor, so the same f-number blurs as much
    angle = cam.data.angle_y
    cam.data.sensor_fit = "VERTICAL"
    cam.data.sensor_height = SENSOR_MM
    cam.data.lens = (SENSOR_MM / 2) / math.tan(angle / 2)
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = float(focus)
    cam.data.dof.aperture_fstop = float(opt(a, "--fstop", "2.8"))
    return f"focus {float(focus):.2f} m at f/{cam.data.dof.aperture_fstop:g}"


def engine(a):
    sc = bpy.context.scene
    e = opt(a, "--engine", "cycles").lower()
    if e == "cycles":
        sc.render.engine = "CYCLES"
        sc.cycles.samples = int(opt(a, "--samples", "256"))
        # Cycles' adaptive sampling stops a dark pocket before it has seen the light
        if "--no-adaptive" in a:
            sc.cycles.use_adaptive_sampling = False
        sc.cycles.use_denoising = True
        try:
            sc.cycles.denoiser = "OPENIMAGEDENOISE"
        except TypeError:
            pass
    elif e == "eevee":
        ids = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
        sc.render.engine = next((i for i in ids if i.startswith("BLENDER_EEVEE")), ids[0])
        sc.eevee.taa_render_samples = int(opt(a, "--samples", "64"))
    else:
        fail(f"--engine is cycles or eevee, got {e}")
    size = opt(a, "--size")
    if size:
        w, h = (int(x) for x in size.lower().split("x"))
        sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    return f"{sc.render.engine} {opt(a, '--samples', '256' if e == 'cycles' else '64')} samples"


def main():
    a = argv()
    if len(a) < 2 or not a[0].endswith(".blend"):
        fail("usage: look.py IN.blend OUT.blend [--hdri F] [--strength S] [--rotation R] [--tone T] [--exposure E] [--focus M --fstop F] [--engine E] [--samples N] [--no-adaptive] [--still OUT.png]")
    src, out = os.path.abspath(a[0]), os.path.abspath(a[1])
    if not os.path.isfile(src):
        fail(f"no {src}")
    bpy.ops.wm.open_mainfile(filepath=src)
    # the export set the exposure that matches raea's camera (EV100 9.7) on the view: the ToneMapping's stops go on top
    base = bpy.context.scene.view_settings.exposure
    said = [world(a, base), tone(a, base), lens(a), engine(a)]
    if opt(a, "--still"):
        images_found(bpy.context.scene)
    bpy.ops.wm.save_as_mainfile(filepath=out)
    print(f"{NAME}: {out}: " + "; ".join(said))
    still = opt(a, "--still")
    if still:
        sc = bpy.context.scene
        sc.frame_set(int(opt(a, "--frame", str(sc.frame_start))))
        sc.render.image_settings.file_format = "PNG"
        sc.render.filepath = os.path.abspath(still)
        bpy.ops.render.render(write_still=True)
        print(f"{NAME}: rendered {sc.render.filepath}")


main()
