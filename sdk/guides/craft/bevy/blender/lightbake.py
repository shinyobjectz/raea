# lightbake.py: Cycles' bounce light baked into lightmaps for raea's <Lightmap>, the way a realistic three.js scene
# gets its light: the static set path-traced once (sky, bounce, colour bleeding, contact darkening, soft fill), the sun
# kept live in raea with its shadow maps, so a moving thing still casts and is lit as before.
#   raea blender run blender/lightbake.py IN.blend OUT.glb [--maps DIR] [--texels 128] [--min 128] [--max 1024]
#       [--samples 512] [--clamp 10] [--smooth 2] [--only NAME,...] [--with-sun] [--no-adaptive] [--licence SRC.json]
# IN.blend is the scene as `raea blender open EDIT.tsx` built it (blender/look.py first, to light it from the
# composition's <Environment> panorama). Every mesh (or those --only names, by raea part name) gets a second UV map laid
# out for the bake (TEXCOORD_1, which Bevy's lightmaps read) and its own map, DIR/NAME.png (16-bit, linear), written
# beside OUT.glb in lightmaps/ unless --maps says. --texels is texels a metre (128 by default), each map between --min and
# --max a side. What is baked is all the light on each diffuse surface except the suns' direct light (the sky, every
# bounce, the lamps): raea draws the suns live. --with-sun bakes them too (then turn the scene's suns off on the baked
# meshes, or they count twice). OUT.json lists each mesh, its map and the lightmap_exposure that puts the bake at raea's
# brightness, and prints the TSX: a <Model> with a <Lightmap> and a <StandardMaterial lightmap_exposure> for each.
import bpy, sys, os, json, math, struct, zlib
import numpy as np

NAME = "lightbake.py"
LM_PER_W = 683.0  # Blender's radiometric watts against raea's photometric units (sdk/blender/src/scene.ts)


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


def png16(path, img):
    """A 16-bit RGB PNG of linear values 0..1 (img: h x w x 3, rows bottom up as Blender holds them): Bevy reads it as
    Rgba16Unorm, linear."""
    h, w, _ = img.shape
    q = np.clip(np.rint(img[::-1] * 65535), 0, 65535).astype(">u2")
    raw = b"".join(b"\x00" + q[y].tobytes() for y in range(h))
    def chunk(kind, data):
        c = struct.pack(">I", len(data)) + kind + data
        return c + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 16, 2, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 6)))
        f.write(chunk(b"IEND", b""))


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def smooth(rgb, cover, passes):
    """Path-tracing noise taken down inside each UV island: a 3x3 mean over the texels the bake covered, so light
    never bleeds across an island's edge from the empty atlas around it."""
    m = cover.astype(np.float32)[..., None]
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        wt = np.zeros_like(m)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                acc += np.roll(np.roll(rgb * m, dy, 0), dx, 1)
                wt += np.roll(np.roll(m, dy, 0), dx, 1)
        rgb = np.where(wt > 0, acc / np.maximum(wt, 1e-6), rgb)
    return rgb


def area(o):
    m = o.matrix_world
    return sum(p.area * (m.to_3x3().determinant() ** (2 / 3)) for p in o.data.polygons)


def side(o, a):
    texels, lo, hi = float(opt(a, "--texels", "128")), int(opt(a, "--min", "128")), int(opt(a, "--max", "1024"))
    want = math.sqrt(max(area(o), 1e-6)) * texels
    return int(min(hi, max(lo, 2 ** round(math.log2(max(want, 1))))))


def bake_into(o, img, sc, filt):
    for s in o.material_slots:
        nt = s.material.node_tree
        for n in nt.nodes:
            n.select = False
        t = nt.nodes.get("raea-lightbake")
        t.image = img
        t.select = True
        nt.nodes.active = t
    sc.render.bake.use_pass_direct = "DIRECT" in filt
    sc.render.bake.use_pass_indirect = "INDIRECT" in filt
    sc.render.bake.use_pass_color = False
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type="DIFFUSE", uv_layer="lightmap", margin=4)


def main():
    a = argv()
    if len(a) < 2 or not a[0].endswith(".blend") or not a[1].endswith(".glb"):
        fail("usage: lightbake.py IN.blend OUT.glb [--maps DIR] [--texels 64] [--samples 256] [--only NAME,...] [--with-sun]")
    src, out = os.path.abspath(a[0]), os.path.abspath(a[1])
    maps = os.path.abspath(opt(a, "--maps", os.path.join(os.path.dirname(out), "lightmaps")))
    os.makedirs(maps, exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=src)
    sc = bpy.context.scene
    only = set(filter(None, (opt(a, "--only", "") or "").split(",")))
    ms = [o for o in sc.objects if o.type == "MESH" and o.visible_get() and (not only or o.name in only)]
    if not ms:
        fail(f"{src} holds no mesh" + (f" named {sorted(only)}" if only else ""))
    images_found(sc)
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = int(opt(a, "--samples", "512"))
    sc.cycles.use_denoising = False
    # Cycles' adaptive sampling stops a dark pocket's texel before it has seen the light (a cup's inside baked at half)
    if "--no-adaptive" in a:
        sc.cycles.use_adaptive_sampling = False
    # fireflies: a rare bright bounce path, clamped (in Blender's watts; the scene's sun is a few)
    sc.cycles.sample_clamp_indirect = float(opt(a, "--clamp", "10"))
    sc.render.bake.target = "IMAGE_TEXTURES"
    suns = [o for o in sc.objects if o.type == "LIGHT" and o.data.type == "SUN"]
    keep_sun = "--with-sun" in a or not suns

    # each mesh its own data (glTF names the mesh by it, and <Lightmap mesh> finds it so), a first UV map for its
    # textures if it has none, and a second laid out for the bake alone: islands that never overlap, a margin between
    for o in ms:
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.name = o.name
        uvs = o.data.uv_layers
        if len(uvs) == 0:
            uvs.new(name="UVMap")
        lm = uvs.get("lightmap") or uvs.new(name="lightmap")
        uvs.active = lm
        if not o.material_slots or not any(s.material for s in o.material_slots):
            m = bpy.data.materials.new(f"{o.name}-surface")
            o.data.materials.append(m)
        for s in o.material_slots:
            if s.material.users > 1:
                s.material = s.material.copy()
            s.material.use_nodes = True
            nt = s.material.node_tree
            if not nt.nodes.get("raea-lightbake"):
                t = nt.nodes.new("ShaderNodeTexImage")
                t.name = "raea-lightbake"
                u = nt.nodes.new("ShaderNodeUVMap")
                u.uv_map = "lightmap"
                nt.links.new(u.outputs["UV"], t.inputs["Vector"])
    bpy.ops.object.select_all(action="DESELECT")
    for o in ms:
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.02, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")

    world_strength = None
    listed = []
    for o in ms:
        n = side(o, a)
        full = bpy.data.images.new(f"{o.name}-full", n, n, alpha=False, float_buffer=True)
        full.colorspace_settings.name = "Non-Color"
        bake_into(o, full, sc, {"DIRECT", "INDIRECT"})
        px = pixels(full)
        if not keep_sun:
            # the suns' direct light alone (the world and every other lamp dark, no bounce), taken away again
            others = [l for l in sc.objects if l.type == "LIGHT" and l.data.type != "SUN"]
            saved = [(l, l.hide_render) for l in others]
            for l in others:
                l.hide_render = True
            bg = next((nd for nd in (sc.world.node_tree.nodes if sc.world and sc.world.node_tree else []) if nd.type == "BACKGROUND"), None)
            if bg is not None:
                world_strength = bg.inputs["Strength"].default_value
                bg.inputs["Strength"].default_value = 0.0
            sun = bpy.data.images.new(f"{o.name}-sun", n, n, alpha=False, float_buffer=True)
            sun.colorspace_settings.name = "Non-Color"
            bake_into(o, sun, sc, {"DIRECT"})
            sp = pixels(sun)
            px = np.concatenate([np.maximum(px[..., :3] - sp[..., :3], 0.0), px[..., 3:]], axis=-1)
            for l, h in saved:
                l.hide_render = h
            if bg is not None:
                bg.inputs["Strength"].default_value = world_strength
            bpy.data.images.remove(sun)
        rgb = px[..., :3]
        cover = rgb.sum(-1) > 0
        rgb = smooth(rgb, cover, int(opt(a, "--smooth", "2")))
        top = float(np.quantile(rgb[cover], 0.9995)) if cover.any() else 0.0
        scale = max(top, 1e-6)
        path = os.path.join(maps, f"{o.name}.png")
        png16(path, rgb / scale)
        bpy.data.images.remove(full)
        if top <= 1e-6:
            # a metal (or a black surface) takes no diffuse light: nothing to bake, so no <Lightmap> for it
            os.remove(path)
            print(f"{NAME}: {o.name}: no diffuse light (a metal?): left unbaked")
            continue
        listed.append({"mesh": o.data.name, "material": [s.material.name for s in o.material_slots if s.material], "map": path, "size": n, "lightmap_exposure": round(scale * LM_PER_W, 3)})
        print(f"{NAME}: {o.name}: {n}x{n}, brightest {top:.4f} W, lightmap_exposure {scale * LM_PER_W:.2f}")

    # the baked set as one .glb: both UV maps (TEXCOORD_0 for its textures, TEXCOORD_1 the bake's), y up, no bake nodes
    for o in ms:
        for s in o.material_slots:
            t = s.material.node_tree.nodes.get("raea-lightbake")
            if t:
                for l in list(t.inputs["Vector"].links):
                    s.material.node_tree.nodes.remove(l.from_node)
                s.material.node_tree.nodes.remove(t)
        o.data.uv_layers.active = o.data.uv_layers[0]
        o.data.uv_layers[0].active_render = True
    bpy.ops.object.select_all(action="DESELECT")
    for o in ms:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_lights=False, export_cameras=False)
    lic = opt(a, "--licence")
    side_car = json.load(open(lic)) if lic else {"source": f"baked from {os.path.basename(src)} by blender/lightbake.py (Cycles)", "license": "the project's own", "credit": ""}
    json.dump(side_car, open(out + ".json", "w"), indent=1)
    # staticFile paths are the project's media folder's: relative to the nearest folder named media above OUT, if any
    root = os.path.dirname(out)
    while root != os.path.dirname(root) and os.path.basename(root) != "media":
        root = os.path.dirname(root)
    if os.path.basename(root) != "media":
        root = os.path.dirname(out)
    rel = lambda p: os.path.relpath(p, root)
    json.dump({"glb": out, "suns": "live" if not keep_sun else "baked", "meshes": listed}, open(os.path.splitext(out)[0] + ".lightmaps.json", "w"), indent=1)
    print(f"{NAME}: {len(listed)} meshes baked into {out} and {maps} (the suns {'baked in' if keep_sun else 'left live'})")
    print("\n<Model src={staticFile(\"%s\")}>" % rel(out))
    for m in listed:
        print(f"  <Lightmap mesh=\"{m['mesh']}\" image={{staticFile(\"{rel(m['map'])}\")}} />")
        for mat in m["material"]:
            print(f"  <StandardMaterial material=\"{mat}\" lightmap_exposure={{{m['lightmap_exposure']}}} />")
    print("</Model>")


main()
