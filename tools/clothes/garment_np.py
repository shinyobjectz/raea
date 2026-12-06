# garment.py without Blender (sheet3d plan I1, 11-29): clothes laid on SOMA's own skin by procedure (raea
# docs/character.feature CH45b, CH45c), the making and wearing behind `raea make clothes cover` and `raea make clothes wear`.
# The same rules as garment.py (its notes say why each is there); SOMA's template read from its USD (usda.py), the
# glbs read and written in numpy (tools/garments/glbio.py, glbwrite.py). A hard piece's even remesh is marching cubes
# on its hull's distance at 4 mm (libigl), where garment.py used Blender's voxel remesh at 4 mm.
#
#   cover: python -I garment_np.py cover BODY.glb RIG.usda OUT.json PART[:SHARE],... #RRGGBB STAND_M [UNDER.json]
#          [--hard [--sole MM] [--sole-colour #RRGGBB] [--panels #RRGGBB,...]]
#   wear:  python -I garment_np.py wear BODY.glb RIG.usda OUT_DIR GARMENT.json...   (innermost first)
#   NEUTRAL=BODY.glb: the template-shaped body a shaped BODY was built beside (same export, same vertex order)
import io, json, os, sys

import numpy as np
from scipy.spatial import ConvexHull, cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, "..", "garments"))
import igl
from glbio import Glb
from glbwrite import vnormals, write_rig
from usda import read as read_usda

args = sys.argv[1:]
FLAGS = {}
for k_ in ("--sole", "--sole-colour", "--panels"):
    if k_ in args:
        i_ = args.index(k_); FLAGS[k_] = args[i_ + 1]; del args[i_:i_ + 2]
if "--hard" in args:
    args.remove("--hard"); FLAGS["--hard"] = True
mode, body_glb, rig_usd = args[:3]
OFF, THICK = 0.004, 0.003


def canon():
    """SOMA's template vertices at rest, metres (Y up): the numbers a garment is kept by"""
    p = next(p for p in read_usda(rig_usd) if p["type"] == "Mesh" and p["name"].startswith("c_skin_mid"))
    return p["attrs"]["points"] * 0.01


def load_body(path):
    """a body glb's skinned meshes: the skin (the biggest) and the rest, each with its node, primitive arrays and
    dense weights; the rig's joint names and heads"""
    g = Glb(path); j = g.j
    sk = j["skins"][0]; names = [j["nodes"][i]["name"] for i in sk["joints"]]
    ibm = g.read(sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    heads = np.array([np.linalg.inv(m)[:3, 3] for m in ibm])
    meshes = []
    for ni, nd in enumerate(j["nodes"]):
        if "mesh" in nd and "skin" in nd:
            p = j["meshes"][nd["mesh"]]["primitives"][0]
            a = p["attributes"]
            V = g.read(a["POSITION"]).astype(np.float64)
            F = np.concatenate([g.read(q["indices"]).reshape(-1, 3) for q in j["meshes"][nd["mesh"]]["primitives"]]).astype(np.int64)
            Jn = g.read(a["JOINTS_0"]).astype(np.int64); Wn = g.read(a["WEIGHTS_0"]).astype(np.float64)
            Wd = np.zeros((len(V), len(names)))
            for c in range(Jn.shape[1]):
                np.add.at(Wd, (np.arange(len(V)), Jn[:, c]), Wn[:, c])
            uvs = [g.read(a[f"TEXCOORD_{t}"]).astype(np.float64) for t in range(8) if f"TEXCOORD_{t}" in a]
            N = g.read(a["NORMAL"]).astype(np.float64) if "NORMAL" in a else vnormals(V, F)
            meshes.append({"node": ni, "mesh": nd["mesh"], "name": nd.get("name", ""), "V": V, "F": F, "W": Wd, "UV": uvs, "N": N})
    skin = max(meshes, key=lambda m: len(m["V"]))
    return g, skin, [m for m in meshes if m is not skin], names, heads


C = canon()
tree = cKDTree(C)
neutral = os.environ.get("NEUTRAL")
if neutral:
    cid = tree.query(load_body(neutral)[1]["V"])[1]
G, skin, others, names, heads = load_body(body_glb)
co, F = skin["V"], skin["F"]
# the stand-off along the body's own stored normals, as Blender's import gave garment.py (body.py worked them out on
# SOMA's quads; worked out again on the triangles they were up to 5 degrees off, 0.5 mm at a 6 mm stand, 11-29)
no = skin["N"] / (np.linalg.norm(skin["N"], axis=1, keepdims=True) + 1e-30)
n = len(co)
if neutral:
    assert len(cid) == n, f"the shaped body has {n} vertices, its neutral twin {len(cid)}"
else:
    cid = tree.query(co)[1]
ring = [set() for _ in range(n)]
for a, b, c in F:
    ring[a] |= {b, c}; ring[b] |= {a, c}; ring[c] |= {a, b}
ring = [sorted(r) for r in ring]
J = dict(zip(names, heads))


def boundary_edges(Fx):
    e = np.sort(np.concatenate([Fx[:, [0, 1]], Fx[:, [1, 2]], Fx[:, [2, 0]]]), 1)
    u, cnt = np.unique(e, axis=0, return_counts=True)
    return u[cnt == 1]


def png(tex):
    """an (h, w, 3) picture, 0-1, rows from the top (glTF's way), as PNG bytes"""
    from PIL import Image
    b = io.BytesIO(); Image.fromarray((np.clip(tex, 0, 1) * 255 + 0.5).astype(np.uint8)).save(b, "PNG"); return b.getvalue()


def make_hard(g, covered, stand_v):
    """footwear as its own mesh (garment.py make_hard's rules): each foot's covered skin stood off, closed in its
    convex hull, remeshed even, its top over the leg opened as the collar, its corners rounded, kept 2 mm off the
    skin, a sole laid flat and coloured, a toe cap, a heel and a band in the panels' colours; weights from the four
    nearest covered skin vertices by inverse distance. Returns vertices, faces, weights, UVs, the palette."""
    hard, sole = g["hard"], g["hard"]["sole_m"]
    base = tuple(float(x) for x in np.mean(g["colour_srgb"], axis=0))
    pal = [base]; Vs, Fs, Ws, UVs = [], [], [], []
    fn_skin = np.cross(co[F[:, 1]] - co[F[:, 0]], co[F[:, 2]] - co[F[:, 0]]); fn_skin /= np.linalg.norm(fn_skin, axis=1, keepdims=True) + 1e-30
    skin_tree = cKDTree(co)
    for side in ("Left", "Right"):
        foot, toe = J.get(side + "Foot"), J.get(side + "ToeBase")
        if foot is None or toe is None:
            continue
        other = J.get(("Right" if side == "Left" else "Left") + "Foot")
        idx = np.where(covered & (np.linalg.norm(co - foot, axis=1) < (np.linalg.norm(co - other, axis=1) if other is not None else 9)))[0]
        if len(idx) < 8:
            continue
        P = co[idx] + no[idx] * stand_v[idx, None]
        hull = ConvexHull(P)
        # even: the hull's surface from its distance on a 4 mm grid (inside, the largest plane distance)
        lo, hi = P.min(0) - 0.012, P.max(0) + 0.012
        nx, ny, nz = (np.ceil((hi - lo) / 0.004).astype(int) + 1)
        gx, gy, gz = [lo[k] + np.arange(m) * 0.004 for k, m in enumerate((nx, ny, nz))]
        GV = np.stack(np.meshgrid(gx, gy, gz, indexing="ij"), -1).transpose(2, 1, 0, 3).reshape(-1, 3)   # x fastest
        S = (GV @ hull.equations[:, :3].T + hull.equations[:, 3]).max(1)
        V, Fh, _ = igl.marching_cubes(S, GV, int(nx), int(ny), int(nz), 0.0)
        V = np.asarray(V, np.float64); Fh = np.asarray(Fh, np.int64)
        fnh = np.cross(V[Fh[:, 1]] - V[Fh[:, 0]], V[Fh[:, 2]] - V[Fh[:, 0]])
        if np.einsum("ij,ij->i", fnh, V[Fh].mean(1) - P.mean(0)).sum() < 0:
            Fh = Fh[:, [0, 2, 1]]; fnh = -fnh
        fnh /= np.linalg.norm(fnh, axis=1, keepdims=True) + 1e-30
        # the collar: faces facing up whose nearest skin vertex is not covered, left open
        cap = (fnh[:, 1] > 0.2) & ~covered[skin_tree.query(V[Fh].mean(1))[1]]
        Fh = Fh[~cap]
        used = np.unique(Fh); rm = -np.ones(len(V), int); rm[used] = np.arange(len(used)); V = V[used]; Fh = rm[Fh]
        held = np.zeros(len(V), bool); held[boundary_edges(Fh).ravel()] = True
        nb = [set() for _ in range(len(V))]
        for a, b, c in Fh:
            nb[a] |= {b, c}; nb[b] |= {a, c}; nb[c] |= {a, b}
        nb = [np.array(sorted(s)) for s in nb]
        for it in range(40):                                  # its corners rounded (Taubin: no shrinking)
            lam = 0.5 if it % 2 == 0 else -0.53
            mean = np.array([V[s].mean(0) if len(s) else V[i] for i, s in enumerate(nb)])
            V = np.where(held[:, None], V, V + (mean - V) * lam)
        _, I, Cp = igl.point_mesh_squared_distance(V, co, F)  # never nearer the skin than 2 mm
        d = np.einsum("ij,ij->i", V - Cp, fn_skin[I])
        V = np.where((d < 0.002)[:, None], V + fn_skin[I] * (0.002 - d)[:, None], V)
        # the sole: the bottom laid flat a little below the bare foot, set out a few millimetres, its colour a sole's
        # thickness up the side (Y up: heights are y, the ground plane x and z)
        y0 = float(np.percentile(co[idx, 1], 1)); yb = y0 - min(sole, 0.008)
        ax = (toe - foot)[[0, 2]]; ax /= np.linalg.norm(ax) + 1e-9
        mid = co[idx][:, [0, 2]].mean(0)
        V[V[:, 1] < yb + 0.006, 1] = yb
        low = V[:, 1] < yb + 0.8 * sole
        o_ = V[low][:, [0, 2]] - mid; o_ /= np.linalg.norm(o_, axis=1, keepdims=True) + 1e-9
        V[np.ix_(low, [0, 2])] += o_ * 0.003
        along = (V[:, [0, 2]] - foot[[0, 2]]) @ ax; a0, a1 = along.min(), along.max()
        tip = V[np.argmax(along - np.abs(V[:, 1] - (yb + sole + 0.02)))]
        heel = V[np.argmin(along + np.abs(V[:, 1] - (yb + sole + 0.03)))]
        pn = hard["panels_srgb"]
        cen = V[Fh].mean(1); h = cen[:, 1] - yb; t = (((cen[:, [0, 2]] - foot[[0, 2]]) @ ax) - a0) / max(a1 - a0, 1e-6)
        cols = [base] * len(Fh)
        for fi in range(len(Fh)):
            if h[fi] < sole:
                cols[fi] = tuple(hard["sole_srgb"])
            elif pn and np.linalg.norm(cen[fi] - tip) < 0.055:
                cols[fi] = tuple(pn[0])
            elif len(pn) > 1 and np.linalg.norm(cen[fi] - heel) < 0.05:
                cols[fi] = tuple(pn[1])
            elif len(pn) > 2 and 0.3 < t[fi] < 0.72 and abs(h[fi] - (sole + 0.012 + 0.05 * (t[fi] - 0.3))) < 0.009:
                cols[fi] = tuple(pn[2])
        dd, ii = cKDTree(co[idx]).query(V, 4)
        w = np.zeros((len(V), len(names)))
        for k in range(4):
            w += skin["W"][idx[ii[:, k]]] / np.maximum(dd[:, k], 1e-4)[:, None]
        w /= w.sum(1, keepdims=True) + 1e-30; w[w <= 1e-3] = 0
        # each face its own three corners, its UV the palette cell of its colour
        for c in cols:
            if c not in pal:
                pal.append(c)
        o = sum(len(x) for x in Vs)
        Vs.append(V[Fh].reshape(-1, 3)); Ws.append(w[Fh].reshape(-1, len(names)))
        UVs.append(np.repeat([[(pal.index(c) + 0.5) / 16, 0.5] for c in cols], 3, axis=0))
        Fs.append(np.arange(len(Fh) * 3).reshape(-1, 3) + o)
    return np.vstack(Vs), np.vstack(Fs), np.vstack(Ws), np.vstack(UVs), pal


def top4(Wd):
    Jx = np.argsort(-Wd, axis=1)[:, :4]
    return Jx, np.take_along_axis(Wd, Jx, 1)


def wear(out_dir, garments):
    os.makedirs(out_dir, exist_ok=True)
    under = np.zeros(n, bool)
    seam = np.zeros(n, bool); seam[boundary_edges(F).ravel()] = True        # the body's own open edges (UV seams)
    for path in garments:
        g = json.load(open(path))
        if "views" in g["source"]:
            sys.exit(f"clothes: {g['name']} was measured from drawn pictures, which raea no longer wears: sew it (raea make clothes make) or lay it on the skin (raea make clothes cover)")
        stand = np.zeros(len(C)); col = np.zeros((len(C), 3)); has = np.zeros(len(C), bool)
        has[g["vertices"]] = True; stand[g["vertices"]] = g["stand"]; col[g["vertices"]] = g["colour_srgb"]
        covered = has[cid]
        mats = [{"name": g["name"], "colour": [1, 1, 1, 1], "rough": 0.85}]
        if g.get("hard"):
            V, Fp, Wd, UV, pal = make_hard(g, covered, stand[cid])
            tex = np.ones((4, 64, 3), np.float32)
            for k, c in enumerate(pal[:16]):
                tex[:, k * 4:(k + 1) * 4] = c
            Jx, Wx = top4(Wd)
            # one vertex per place and palette cell (each face was given its own three corners)
            key = np.c_[np.round(V * 1e7), np.round(UV * 1e6)].astype(np.int64)
            _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
            Fp = inv[Fp]; V, UV, Jx, Wx = V[first], UV[first], Jx[first], Wx[first]
            _, pf, pinv = np.unique(np.round(V * 1e7).astype(np.int64), axis=0, return_index=True, return_inverse=True); pinv = pinv.ravel()
            Nw = vnormals(V[pf], pinv[Fp])[pinv]                  # smooth across the colours' borders
            mesh = {"name": g["name"], "V": V, "F": [Fp], "materials": [0], "N": Nw, "UV": [UV], "J": Jx, "W": Wx}
        else:
            V = co + no * stand[cid][:, None]
            Fp = F[covered[F].all(1)]
            used = np.unique(Fp); rm = -np.ones(n, int); rm[used] = np.arange(len(used))
            V, Fp, sv = V[used].copy(), rm[Fp], used
            # the hem evened: each open-edge vertex (not a body seam) drawn toward the middle of its two neighbours
            # along the edge, four times
            be = boundary_edges(Fp); sm = seam[sv]
            nbr = {}
            for a, b in be:
                if not sm[a] and not sm[b]:
                    nbr.setdefault(a, []).append(b); nbr.setdefault(b, []).append(a)
            edge = [v for v in set(be.ravel()) if not sm[v]]
            for _ in range(4):
                to = {v: V[v] * 0.5 + (V[nbr[v][0]] + V[nbr[v][1]]) * 0.25 for v in edge if len(nbr.get(v, [])) == 2}
                for v, c in to.items():
                    V[v] = c
            tex = np.tile(np.mean(g["colour_srgb"], axis=0).astype(np.float32), (4, 4, 1))
            Jx, Wx = top4(skin["W"][sv])
            mesh = {"name": g["name"], "V": V, "F": [Fp], "materials": [0], "N": vnormals(V, Fp), "UV": [u[sv] for u in skin["UV"]],
                    "J": Jx, "W": Wx}                         # (its colour is its picture: Blender's export carried no COLOR_0)
        mats[0]["png"] = png(tex)
        out = os.path.join(out_dir, g["name"] + ".glb")
        write_rig(out, names, heads, [mesh], mats, rig="soma")
        under |= covered
        print(f"clothes: wore {g['name']} over {int(covered.sum())} of the body's vertices: {out}", flush=True)
    # the skin wholly under cloth left out: a vertex covered, with every neighbour covered too
    deep = under & np.array([under[r].all() if len(r) else True for r in ring])
    gone = deep[F].all(1)
    p = G.j["meshes"][skin["mesh"]]["primitives"][0]
    keepF = F[~gone]
    p["indices"] = G.accessor(keepF.astype(np.uint32 if keepF.max(initial=0) > 65535 else np.uint16).reshape(-1, 1), 34963)
    G.drop_accessors(G.used_accessors())
    G.save(os.path.join(out_dir, "body.glb"))
    print(f"clothes: the body without the skin wholly under cloth ({int(gone.sum())} of {len(F)} faces left out): {os.path.join(out_dir, 'body.glb')}", flush=True)


STAND_CAP = {"upperArm": 0.03, "foreArm": 0.025, "hand": 0.01, "thigh": 0.04, "shin": 0.035, "foot": 0.015, "toes": 0.01, "neck": 0.03, "head": 0.03}
LIMB = {"Arm": ("upperArm", "ForeArm"), "ForeArm": ("foreArm", "Hand"), "Leg": ("thigh", "Shin"), "Shin": ("shin", "Foot"), "Foot": ("foot", "ToeBase")}
TRUNK = {"Hips": "hips", "Spine1": "waist", "Spine2": "torso", "Chest": "chest", "Shoulder": "chest", "Neck1": "neck", "Neck2": "neck", "ToeBase": "toes", "ToeEnd": "toes"}
PARTS = sorted(set(TRUNK.values()) | {v[0] for v in LIMB.values()} | {"hand", "head"})


def part_of(name):
    side = "Left" if name.startswith("Left") else "Right" if name.startswith("Right") else ""
    j = name[len(side):]
    if "Twist" in j:
        j = j[:j.index("Twist")]
    if j.startswith("Hand"):
        return "hand", None
    if j in LIMB:
        return LIMB[j][0], (side + j, side + LIMB[j][1])
    return TRUNK.get(j, "head"), None


def cover(out, spec, colour, stand_m, under=None):
    want = {}
    for s in spec.split(","):
        p, _, share = s.strip().partition(":")
        if p not in PARTS:
            raise SystemExit(f"clothes: no part {p!r}; the parts are {', '.join(PARTS)}")
        want[p] = float(share) if share else 1.0
    below = {"thigh": "shin", "shin": "foot", "upperArm": "foreArm", "foreArm": "hand"}
    above = {"shin": "thigh", "thigh": "hips", "foreArm": "upperArm", "upperArm": "chest"}
    from_below = lambda p: below.get(p) in want and above.get(p) not in want
    covered = np.zeros(n, bool)
    Wd = skin["W"]
    for i in range(n):
        if not (Wd[i] > 0).any():
            continue
        top = names[int(np.argmax(Wd[i]))]
        p, limb = part_of(top)
        if p not in want:
            continue
        if limb and want[p] < 1.0 and limb[0] in J and limb[1] in J:
            a, b = J[limb[0]], J[limb[1]]
            t = float((co[i] - a) @ (b - a)) / max(float((b - a) @ (b - a)), 1e-9)
            if (t < 1.0 - want[p]) if from_below(p) else (t > want[p]):
                continue
        covered[i] = True
    for _ in range(2):
        k = np.array([covered[r].sum() / max(len(r), 1) for r in ring])
        covered = np.where(k > 2 / 3, True, np.where(k < 1 / 3, False, covered))
    covered = covered | np.array([covered[r].any() if len(r) else False for r in ring])
    rgb = [int(colour.lstrip("#")[k:k + 2], 16) / 255 for k in (0, 2, 4)]
    ids = sorted(set(int(c) for c in cid[covered]))
    stand = np.full(len(ids), max(stand_m, OFF))
    if under and "stand" not in under:
        raise SystemExit(f"cover: --over {under.get('name')}: it is sewn, not laid on the skin; make this one without "
                         "--over and list it before the sewn one in `raea make clothes wear`, which layers them in that order")
    if under:
        u = np.zeros(len(C)); u[under["vertices"]] = under["stand"]
        stand = np.maximum(stand, u[ids] + THICK)
    g = {"name": os.path.splitext(os.path.basename(out))[0], "topology": "SOMA template, c_skin_mid, 18056 vertices", "units": "metres", "layer": (under["layer"] + 1) if under else 0,
         **({"over": under["name"]} if under else {}),
         "source": {"how": "raea make clothes cover (tools/clothes/garment_np.py cover)", "parts": spec, "colour": colour},
         "vertices": ids, "stand": [round(float(x), 5) for x in stand], "colour_srgb": [[round(x, 4) for x in rgb]] * len(ids),
         "stray": [round(float(max(0.0, x - 0.012) * 0.6), 5) for x in stand]}
    if FLAGS.get("--hard"):
        srgb = lambda h: [round(int(h.lstrip("#")[k:k + 2], 16) / 255, 4) for k in (0, 2, 4)]
        g["hard"] = {"sole_m": float(FLAGS.get("--sole", "10")) / 1000, "sole_srgb": srgb(FLAGS.get("--sole-colour", "#e8e2d4")),
                     "panels_srgb": [srgb(h) for h in FLAGS["--panels"].split(",")] if FLAGS.get("--panels") else []}
        g["stray"] = [0.0] * len(ids)
    json.dump(g, open(out, "w"), separators=(",", ":"))
    print(f"clothes: {g['name']}: layer {g['layer']}, {len(ids)} of {len(C)} template vertices covered ({spec}), {colour}, {stand.min() * 1000:.1f} to {stand.max() * 1000:.1f} mm off what is under it")


if mode == "cover":
    cover(args[3], args[4], args[5], float(args[6]), json.load(open(args[7])) if len(args) > 7 else None)
else:
    wear(args[3], args[4:])
