# geonodes.py: a geometry-nodes setup in a .blend evaluated with the inputs given, written as one .glb: Blender's
# procedural modelling (scatter, ivy, rocks, cables, a building kit's facade) as a model raea places with <Model>.
#   raea blender run blender/geonodes.py FILE.blend OUT.glb (--object NAME | --group NAME) [--set INPUT=VALUE ...]
#       [--frame N] [--list] [--licence SRC.json]
# --object takes an object whose Geometry Nodes modifier holds the setup (its own mesh is the input); --group takes a
# node group by name and runs it on an empty mesh (a group that makes its geometry). --set gives a group input by the
# name Blender shows: a number, true or false, a vector "x,y,z", a colour "#rrggbb", or an object or material by name.
# --list prints each input with its type and current value and writes nothing. The modifiers are applied in the
# export, so the .glb is the evaluated geometry with its materials. The .blend's licence sidecar (FILE.blend.json) is
# copied beside the .glb unless --licence names another.
import bpy, sys, os, json

NAME = "geonodes.py"


def fail(why):
    print(f"FAILED  {NAME}: {why}", file=sys.stderr)
    sys.exit(1)


def argv():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(a, k, d=None):
    return a[a.index(k) + 1] if k in a and a.index(k) + 1 < len(a) else d


def sets(a):
    out = []
    for i, x in enumerate(a):
        if x == "--set" and i + 1 < len(a):
            if "=" not in a[i + 1]:
                fail(f"--set takes INPUT=VALUE, got {a[i + 1]}")
            k, v = a[i + 1].split("=", 1)
            out.append((k.strip(), v.strip()))
    return out


def inputs(group):
    return [s for s in group.interface.items_tree if s.item_type == "SOCKET" and s.in_out == "INPUT" and s.socket_type != "NodeSocketGeometry"]


def value(sock, raw):
    t = sock.socket_type
    try:
        if t in ("NodeSocketFloat", "NodeSocketFloatFactor", "NodeSocketFloatDistance", "NodeSocketFloatAngle"):
            return float(raw)
        if t == "NodeSocketInt":
            return int(float(raw))
        if t == "NodeSocketBool":
            if raw.lower() not in ("true", "false", "1", "0"):
                raise ValueError(raw)
            return raw.lower() in ("true", "1")
        if t in ("NodeSocketVector", "NodeSocketVectorTranslation", "NodeSocketVectorXYZ", "NodeSocketRotation"):
            v = [float(x) for x in raw.split(",")]
            if len(v) != 3:
                raise ValueError(raw)
            return v
        if t == "NodeSocketColor":
            h = raw.lstrip("#")
            if len(h) != 6:
                raise ValueError(raw)
            # sRGB hex to Blender's linear scene colour
            lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
            return [lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)] + [1.0]
        if t == "NodeSocketObject":
            o = bpy.data.objects.get(raw)
            if o is None:
                raise ValueError(f"no object {raw}")
            return o
        if t == "NodeSocketMaterial":
            m = bpy.data.materials.get(raw)
            if m is None:
                raise ValueError(f"no material {raw}")
            return m
        if t == "NodeSocketString":
            return raw
    except ValueError as e:
        fail(f"--set {sock.name}={raw}: not a {t[len('NodeSocket'):].lower()} ({e})")
    fail(f"--set {sock.name}: a {t} input can't be given from here")


def get(mod, sock):
    # Blender 5.x holds the inputs at modifier.properties.inputs.<identifier>.value; 4.x as ID properties
    ins = getattr(getattr(mod, "properties", None), "inputs", None)
    if ins is not None and hasattr(ins, sock.identifier):
        return getattr(ins, sock.identifier).value
    return mod[sock.identifier]


def put(mod, sock, v):
    ins = getattr(getattr(mod, "properties", None), "inputs", None)
    if ins is not None and hasattr(ins, sock.identifier):
        getattr(ins, sock.identifier).value = v
    else:
        mod[sock.identifier] = v


def shown(v):
    if hasattr(v, "name"):
        return v.name
    try:
        return [round(x, 4) for x in v]
    except TypeError:
        return v


def main():
    a = argv()
    if len(a) < 2 or not a[0].endswith(".blend") or not (a[1].endswith(".glb") or "--list" in a):
        fail("usage: geonodes.py FILE.blend OUT.glb (--object NAME | --group NAME) [--set INPUT=VALUE ...] [--frame N] [--list]")
    src, out = os.path.abspath(a[0]), os.path.abspath(a[1])
    if not os.path.isfile(src):
        fail(f"no {src}")
    bpy.ops.wm.open_mainfile(filepath=src)
    sc = bpy.context.scene
    oname, gname = opt(a, "--object"), opt(a, "--group")
    if bool(oname) == bool(gname):
        groups = [g.name for g in bpy.data.node_groups if g.bl_idname == "GeometryNodeTree"]
        owners = [o.name for o in bpy.data.objects if any(m.type == "NODES" for m in o.modifiers)]
        fail(f"give --object (one of {owners}) or --group (one of {groups})")
    if oname:
        ob = bpy.data.objects.get(oname)
        if ob is None:
            fail(f"no object {oname}")
        mod = next((m for m in ob.modifiers if m.type == "NODES" and m.node_group), None)
        if mod is None:
            fail(f"{oname} has no Geometry Nodes modifier")
    else:
        group = bpy.data.node_groups.get(gname)
        if group is None or group.bl_idname != "GeometryNodeTree":
            fail(f"no geometry node group {gname}")
        ob = bpy.data.objects.new(gname, bpy.data.meshes.new(gname))
        sc.collection.objects.link(ob)
        mod = ob.modifiers.new(gname, "NODES")
        mod.node_group = group
    socks = inputs(mod.node_group)
    if "--list" in a:
        for s in socks:
            print(f"{NAME}: {s.name}: {s.socket_type[len('NodeSocket'):]} = {shown(get(mod, s))}")
        return
    by = {s.name: s for s in socks}
    for k, raw in sets(a):
        s = by.get(k)
        if s is None:
            fail(f"{mod.node_group.name} has no input {k} (it has {sorted(by)})")
        put(mod, s, value(s, raw))
    frame = opt(a, "--frame")
    if frame is not None:
        sc.frame_set(int(frame))
    ob.data.update()
    bpy.context.view_layer.update()
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = ev.to_mesh()
    tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
    ev.to_mesh_clear()
    if tris == 0:
        fail(f"{ob.name} evaluates to no faces with these inputs")
    bpy.ops.object.select_all(action="DESELECT")
    ob.hide_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_lights=False, export_cameras=False)
    lic = opt(a, "--licence") or next((c for c in (src + ".json", os.path.splitext(src)[0] + ".json") if os.path.isfile(c)), None)
    side = json.load(open(lic)) if lic else {"source": f"{os.path.basename(src)} (geometry nodes {mod.node_group.name})", "license": "the project's own", "credit": ""}
    side["made"] = {"by": NAME, "from": os.path.basename(src), "nodes": mod.node_group.name, "inputs": {s.name: shown(get(mod, s)) for s in socks}}
    json.dump(side, open(out + ".json", "w"), indent=1)
    print(f"{NAME}: {out}: {tris} triangles from {mod.node_group.name} ({', '.join(f'{k}={v}' for k, v in sets(a)) or 'its own inputs'})")


main()
