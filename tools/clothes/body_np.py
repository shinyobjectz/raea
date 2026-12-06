# body.py without Blender (sheet3d plan I1, 11-29): SOMA's template body (NVlabs/SOMA-X, Apache-2.0) as a raea body
# folder, read straight from SOMA_template_rig.usda (usda.py) and written by tools/garments/glbwrite.py. The same
# folder body.py writes: body.glb skinned to flat joints under SOMA's names, skeleton.json (rig "soma": the 78
# named joints first, then the 32 twist joints as helpers; metres, Y up, facing +Z; skin samples per part;
# T-pose turns), joint.glb, and with CUT the collar.json ring. SHAPE, CUT and SKIN as body.py takes them.
#   python -I tools/clothes/body_np.py SOMA_template_rig.usda SOMA_neutral.npz OUT_DIR
import json, os, random, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, "..", "garments"))
from usda import read
from glbwrite import write_plain, write_rig

usd, npz, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
prims = read(usd)
by_path = {p["path"]: p for p in prims}
CM = 0.01                                                     # the file's metersPerUnit; Y up, +Z ahead, as raea's

# the skeleton: joints by path, parents first; heads from the bind transforms (row vectors, translation last row)
skp = next(p for p in prims if p["type"] == "Skeleton")
jpaths = skp["attrs"]["joints"]
bindM = skp["attrs"]["bindTransforms"]
jname = [j.split("/")[-1] for j in jpaths]
jpar = {jname[i]: (jpaths[i].rsplit("/", 1)[0].split("/")[-1] if "/" in jpaths[i] else None) for i in range(len(jpaths))}
head = {n: bindM[i][3, :3] * CM for i, n in enumerate(jname)}
kids = {n: [m for m in jname if jpar[m] == n] for n in jname}
bones = [n for n in jname if n != "Root"]                     # SOMA's Root is a fixed frame at the floor, not a joint

BODY = ["Hips", "Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head"] + [s + n for s in ("Left", "Right") for n in ("Shoulder", "Arm", "ForeArm", "Hand")] \
    + [s + n for s in ("Left", "Right") for n in ("Leg", "Shin", "Foot", "ToeBase")]
named = [b for b in bones if "Twist" not in b]
named = BODY + [b for b in named if b not in BODY]
order = named + [b for b in bones if "Twist" in b]
idx = {b: i for i, b in enumerate(order)}


def visible(p):
    path = p["path"]
    while path:
        q = by_path.get(path)
        if q is not None and q["attrs"].get("visibility") == "invisible":
            return False
        path = path.rsplit("/", 1)[0] if "/" in path else ""
    return True


def mesh_of(p):
    """a USD mesh as polygons, positions (metres), dense weights over `order`, and its faceVarying UV sets"""
    a = p["attrs"]
    V = a["points"] * CM
    counts, fvi = a["faceVertexCounts"].astype(int), a["faceVertexIndices"].astype(int)
    starts = np.r_[0, np.cumsum(counts)[:-1]]
    polys = [fvi[s:s + c] for s, c in zip(starts, counts)]
    es = p["meta"].get("primvars:skel:jointIndices", {}).get("elementSize", 1)
    ji = a["primvars:skel:jointIndices"].reshape(len(V), es); jw = a["primvars:skel:jointWeights"].reshape(len(V), es)
    local = [j.split("/")[-1] for j in a["skel:joints"]]
    Wd = np.zeros((len(V), len(order)))
    for c in range(es):
        for li, n in enumerate(local):
            if n in idx:
                m = ji[:, c] == li
                Wd[m, idx[n]] += jw[m, c]
    Wd[Wd < 1e-5] = 0                                         # what Blender's USD importer leaves out (11-29: the same 2,024 samples)
    uvs = []
    for key in ("primvars:st", "primvars:st1", "primvars:st2"):
        if key in a:
            uvs.append((a[key], a[key + ":indices"].astype(int) if key + ":indices" in a else fvi))
    return {"name": p["name"], "V": V, "polys": polys, "corner0": starts, "W": Wd, "uvs": uvs}


keep = [mesh_of(p) for p in prims if p["type"] == "Mesh" and visible(p) and not p["name"].endswith(("_lo", "_xlo")) and p["name"] != "c_fullBody_hi"]
skin = next(m for m in keep if m["name"].startswith("c_skin"))

# SHAPE="k:sigmas,...": the body moved along SOMA's shape model, each joint with the skin it carries (body.py's notes)
SHAPE = [(int(a), float(b)) for a, b in (kv.split(":") for kv in os.environ.get("SHAPE", "").split(",") if kv)]
shape_d, moved = None, {}
if SHAPE:
    zz = np.load(npz)
    shape_d = sum(c * float(np.sqrt(zz["eigenvalues"][k])) * zz["shapedirs"][k].reshape(-1, 3) for k, c in SHAPE) / 100.0
    V0 = skin["V"].copy()
    shape_d[:, 1] -= (V0[:, 1] + shape_d[:, 1]).min() - V0[:, 1].min()     # the soles where they were
    for b in bones:                                                          # parents first
        par = jpar[b] if jpar[b] in idx else None
        near = {b} | {c for c in kids[b] if "Twist" in c} | ({c for c in kids[par] if "Twist" in c} if par else set())
        acc = np.zeros(len(V0))
        for n_ in near:
            w_ = skin["W"][:, idx[n_]]
            acc += np.where(w_ > 1e-3, w_, 0)
        ii = np.nonzero(acc)[0]
        if len(ii):
            w = acc[ii] * np.exp(-np.sum((V0[ii] - head[b]) ** 2, 1) / (2 * 0.08 ** 2))
            moved[b] = (shape_d[ii] * w[:, None]).sum(0) / max(w.sum(), 1e-12) if w.sum() > 1e-9 else None
        if moved.get(b) is None:
            moved[b] = moved.get(par, np.zeros(3)) if par else np.zeros(3)
    for n, m in moved.items():
        head[n] = head[n] + m
    print("shaped joints: Head moved", [round(float(x) * 100, 1) for x in moved["Head"]], "cm, LeftArm", [round(float(x) * 100, 1) for x in moved["LeftArm"]], "cm")
    for m in keep:
        if m is skin:
            m["V"] = m["V"] + shape_d
            print("shaped", SHAPE, "largest move mm", round(float(np.linalg.norm(shape_d, axis=1).max()) * 1000, 1))
        else:
            m["V"] = m["V"] + moved["Head"]

R = lambda v: [round(float(v[0]), 5), round(float(v[1]), 5), round(float(v[2]), 5)]


def tail_of(b):
    ks = [c for c in kids[b] if "Twist" not in c]
    if "Twist" in b:
        sib = sorted([c for c in kids[jpar[b]] if "Twist" in c])
        k = sib.index(b)
        if k + 1 < len(sib):
            return head[sib[k + 1]]
        far = [c for c in kids[jpar[b]] if "Twist" not in c]
        return head[far[0]] if far else head[b] + [0, 0.02, 0]
    if ks:
        pick = next((c for c in ks if c.endswith(("Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head", "HeadEnd", "Middle1"))), ks[0])
        return head[pick]
    p = jpar[b]
    d = head[b] - head[p] if p and p in head else np.array([0, 0.03, 0])
    return head[b] + d / np.linalg.norm(d) * 0.02


joints = [{"name": b, "parent": idx[jpar[b]] if jpar[b] in idx else -1, "head": R(head[b]), "tail": R(tail_of(b)), **({"helper": True} if "Twist" in b else {})} for b in order]


def poly_normals(V, polys):
    """vertex normals as Blender makes them on polygons: each corner's polygon normal (Newell) by its corner angle"""
    n = np.zeros_like(V)
    for P in polys:
        Q = V[P]; fn = np.cross(Q, np.roll(Q, -1, 0)).sum(0); fn /= np.linalg.norm(fn) + 1e-30
        e1 = np.roll(Q, -1, 0) - Q; e0 = np.roll(Q, 1, 0) - Q
        c = (e0 * e1).sum(1) / (np.linalg.norm(e0, axis=1) * np.linalg.norm(e1, axis=1) + 1e-30)
        n[P] += fn * np.arccos(np.clip(c, -1, 1))[:, None]
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-30)


# CUT=height (metres): the skin cut level through the neck (new vertices on the plane, weights and UVs between
# their edge's ends), everything above gone, and the eyes with it
CUT = float(os.environ.get("CUT", "0")) or None
if CUT and SHAPE:
    CUT = round(CUT + float(moved["Neck1"][1] + moved["Neck2"][1]) / 2, 4)
if CUT:
    keep = [skin]
    V, W = skin["V"], skin["W"]
    newV, newW, newkey = [], [], {}
    polys2, cuv = [], [[] for _ in skin["uvs"]]
    nV = len(V)

    def cutpoint(a, b):
        k = (min(a, b), max(a, b))
        if k not in newkey:
            t = (CUT - V[a, 1]) / (V[b, 1] - V[a, 1])
            newkey[k] = (nV + len(newV), t if a < b else 1 - t)
            p = V[min(a, b)] + (V[max(a, b)] - V[min(a, b)]) * newkey[k][1]; p[1] = CUT
            newV.append(p); newW.append(W[min(a, b)] + (W[max(a, b)] - W[min(a, b)]) * newkey[k][1])
        return newkey[k][0]

    for pi, P in enumerate(skin["polys"]):
        below = V[P, 1] <= CUT + 1e-5
        c0 = skin["corner0"][pi]
        cuvs = [uv[ix[c0:c0 + len(P)]] for uv, ix in skin["uvs"]]
        if below.all():
            polys2.append(list(P)); [cuv[t].append(cuvs[t]) for t in range(len(cuvs))]; continue
        if not below.any():
            continue
        Q, U = [], [[] for _ in cuvs]
        for k in range(len(P)):
            a, b = P[k], P[(k + 1) % len(P)]
            if below[k]:
                Q.append(a); [U[t].append(cuvs[t][k]) for t in range(len(cuvs))]
            if below[k] != below[(k + 1) % len(P)]:
                t_ = (CUT - V[a, 1]) / (V[b, 1] - V[a, 1])
                Q.append(cutpoint(a, b)); [U[t].append(cuvs[t][k] + (cuvs[t][(k + 1) % len(P)] - cuvs[t][k]) * t_) for t in range(len(cuvs))]
        polys2.append(Q); [cuv[t].append(np.array(U[t])) for t in range(len(cuvs))]
    V2 = np.vstack([V, np.array(newV)]) if newV else V
    W2 = np.vstack([W, np.array(newW)]) if newW else W
    used = np.unique(np.concatenate(polys2)); remap = -np.ones(len(V2), int); remap[used] = np.arange(len(used))
    skin["V"], skin["W"] = V2[used], W2[used]
    skin["polys"] = [remap[np.array(P)] for P in polys2]
    skin["cuv"] = [np.vstack(c) for c in cuv]
    print("cut at", CUT, "verts left", len(skin["V"]))

for m in keep:                                                # each corner's UVs (one row per corner, polygons in order)
    if "cuv" not in m:
        m["cuv"] = [uv[ix] for uv, ix in m["uvs"]]
    m["N"] = poly_normals(m["V"], m["polys"])

# skin samples, by the part the vertex mostly follows, written on the joints a pose turns (body.py's notes)
PART = {"Hips": "hips", "Spine1": "waist", "Spine2": "torso", "Chest": "chest", "Neck1": "neck", "Neck2": "neck", "Head": "head", "Jaw": "head",
        "Shoulder": "chest", "Arm": "upperArm", "ForeArm": "foreArm", "Hand": "palm", "Leg": "thigh", "Shin": "shin", "Foot": "foot", "ToeBase": "toes"}
COUNT = {"hips": 120, "torso": 120, "chest": 120, "waist": 94, "head": 80, "palm": 80, "neck": 30}


def part_of(name):
    side = "L" if name.startswith("Left") else "R" if name.startswith("Right") else ""
    n = name[len("Left"):] if side == "L" else name[len("Right"):] if side == "R" else name
    if "Twist" in n:
        n = n[:n.index("Twist")]
    if n.startswith("Hand") and n != "Hand":
        f = n[4:]
        finger = next(x for x in ("Thumb", "Index", "Middle", "Ring", "Pinky") if f.startswith(x))
        k = f[len(finger):]
        if finger == "Thumb":
            return (f"thumb{k}" if k in ("1", "2", "3") else "thumb3"), side
        return ("palm" if k == "1" else f"{finger.lower()}{min(int(k) - 1, 3)}" if k.isdigit() else f"{finger.lower()}3"), side
    return PART.get(n, "chest"), side


above = {j["name"]: joints[j["parent"]]["name"] for j in joints if j["parent"] >= 0}
PALM = tuple(f"Hand{f}1" for f in ("Index", "Middle", "Ring", "Pinky"))


def carrier(n):
    while n in above and ("Twist" in n or n.endswith("End") or n.endswith(PALM)):
        n = above[n]
    return n


by_part = {}
SV, SW, SN = skin["V"], skin["W"], skin["N"]
for vi in range(len(SV)):
    nz = np.nonzero(SW[vi] > 0)[0]
    ws = sorted(((float(SW[vi, j]), order[j]) for j in nz), reverse=True)[:3]
    if not ws:
        continue
    tot = sum(w for w, _ in ws)
    part, side = part_of(ws[0][1])
    j0, on = carrier(ws[0][1]), {}
    for w, n in ws:
        on[carrier(n)] = on.get(carrier(n), 0) + w
    ws = [(on[j0], j0)] + sorted(((w, n) for n, w in on.items() if n != j0), reverse=True)
    by_part.setdefault((part, side), []).append({"part": part, "side": side, "j": [idx[n] for _, n in ws], "w": [round(w / tot, 4) for w, _ in ws],
                                                 "o": R(SV[vi] - head[j0]), "n": R(SN[vi])})
random.seed(7)
surface = []
for (part, side), vs in sorted(by_part.items()):
    n = COUNT.get(part, 30 if side else 60)
    if side and part in COUNT:
        n //= 2
    surface += random.sample(vs, min(n, len(vs)))


def to_quat(M):
    """a rotation matrix (rows) to (x, y, z, w) as Blender's Matrix.to_quaternion gives it"""
    m = M.T                                                   # Blender's m[col][row]
    tr = 0.25 * (1 + m[0, 0] + m[1, 1] + m[2, 2])
    if tr > 1e-4:
        s = np.sqrt(tr); w = s; s = 1 / (4 * s)
        x, y, z = (m[1, 2] - m[2, 1]) * s, (m[2, 0] - m[0, 2]) * s, (m[0, 1] - m[1, 0]) * s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = 2 * np.sqrt(1 + m[0, 0] - m[1, 1] - m[2, 2]); x = 0.25 * s; s = 1 / s
        w, y, z = (m[1, 2] - m[2, 1]) * s, (m[1, 0] + m[0, 1]) * s, (m[2, 0] + m[0, 2]) * s
    elif m[1, 1] > m[2, 2]:
        s = 2 * np.sqrt(1 + m[1, 1] - m[0, 0] - m[2, 2]); y = 0.25 * s; s = 1 / s
        w, x, z = (m[2, 0] - m[0, 2]) * s, (m[1, 0] + m[0, 1]) * s, (m[2, 1] + m[1, 2]) * s
    else:
        s = 2 * np.sqrt(1 + m[2, 2] - m[0, 0] - m[1, 1]); z = 0.25 * s; s = 1 / s
        w, x, y = (m[0, 1] - m[1, 0]) * s, (m[2, 0] + m[0, 2]) * s, (m[2, 1] + m[1, 2]) * s
    q = np.array([x, y, z, w]); q /= np.linalg.norm(q)
    return q if q[3] >= 0 else -q


bind = {}
for n, M in zip(jname, bindM):
    u, _, vt = np.linalg.svd(M.T[:3, :3]); bind[n] = u @ vt
z = np.load(npz)
tp = dict(zip([str(x) for x in z["t_pose_world__v0.2.0__joint_names"]], z["t_pose_world__v0.2.0"].astype(float)))
tpose = {n: [round(float(c), 6) for c in to_quat(tp[n] @ bind[n].T)] for n in idx if n in tp}
ys = SV[:, 1]
eyes = (head["LeftEye"] + head["RightEye"]) / 2
skel = {"name": "soma", "rig": "soma", "body": {"source": "NVlabs/SOMA-X assets/SOMA_template_rig.usda, Apache-2.0"}, "height": round(float(ys.max() - ys.min()), 4),
        "joints": joints, "landmarks": {"eyes": R(eyes), "sitDrop": 0.09}, "captured": len(BODY), "tpose": tpose, "surface": surface}
json.dump(skel, open(os.path.join(out, "skeleton.json"), "w"), separators=(",", ":"))

if CUT:
    # the open edge the cut left, in order round the neck: each vertex's place, normal and the joints that carry it
    edges = {}
    for P in skin["polys"]:
        for k in range(len(P)):
            e = (min(P[k], P[(k + 1) % len(P)]), max(P[k], P[(k + 1) % len(P)]))
            edges[e] = edges.get(e, 0) + 1
    edge = [e for e, c in edges.items() if c == 1 and all(abs(SV[v, 1] - CUT) < 1e-4 for v in e)]
    nxt = {}
    for a_, b_ in edge:
        nxt.setdefault(a_, []).append(b_); nxt.setdefault(b_, []).append(a_)
    ring = [edge[0][0]]
    while True:
        more = [v for v in nxt[ring[-1]] if v not in ring]
        if not more:
            break
        ring.append(more[0])

    def carried(i):
        ws = sorted(((float(SW[i, j]), order[j]) for j in np.nonzero(SW[i] > 1e-4)[0]), reverse=True)[:4]
        t = sum(w for w, _ in ws)
        return {n: round(w / t, 4) for w, n in ws}
    json.dump({"units": "metres, Y up, +Z ahead", "cut": CUT, "closed": len(ring) == len(nxt),
               "ring": [{"at": R(SV[i]), "normal": R(SN[i]), "weights": carried(i)} for i in ring]},
              open(os.path.join(out, "collar.json"), "w"), indent=1)
    print("collar ring", len(ring), "of", len(nxt), "edge vertices")
print("clothes: SOMA's body, joints", len(joints), "named", len(named), "samples", len(surface), "height", skel["height"], "floor", round(float(ys.min()), 4))

# body.glb: every mesh's polygons in triangles (a quad cut on its 0-2 diagonal, an n-gon fanned), vertices split where
# a corner's UVs differ, UVs glTF's way up, four weights a vertex
tone = [float(x) ** 2.2 for x in os.environ.get("SKIN", "0.81,0.80,0.79").split(",")]
mats = [{"name": "skin", "colour": tone + [1.0], "rough": 0.6}, {"name": "eye", "colour": [0.05, 0.05, 0.06, 1.0], "rough": 0.5}]
meshes = []
for m in keep:
    corners = np.concatenate([np.asarray(P) for P in m["polys"]])
    cuv = m["cuv"]
    key = np.c_[corners, *[np.round(u * 1e6).astype(np.int64) for u in cuv]] if cuv else corners[:, None]
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
    tris, c = [], 0
    Vm = m["V"]
    for P in m["polys"]:
        if len(P) == 4:                                       # Blender's quad split: 0-2, or 1-3 where 0-2 would fold it
            n1 = np.cross(Vm[P[1]] - Vm[P[0]], Vm[P[2]] - Vm[P[0]]); n2 = np.cross(Vm[P[2]] - Vm[P[0]], Vm[P[3]] - Vm[P[0]])
            if np.dot(n1, n2) <= 0:
                tris += [(inv[c + 1], inv[c + 2], inv[c + 3]), (inv[c + 1], inv[c + 3], inv[c])]; c += 4; continue
        for k in range(1, len(P) - 1):
            tris.append((inv[c], inv[c + k], inv[c + k + 1]))
        c += len(P)
    vi = corners[first]
    Wd = m["W"][vi]
    J = np.argsort(-Wd, axis=1)[:, :4]; W4 = np.take_along_axis(Wd, J, 1)
    meshes.append({"name": m["name"], "V": m["V"][vi], "F": [np.array(tris)], "materials": [0 if m is skin else 1], "N": m["N"][vi],
                   "UV": [u[first] * [1, -1] + [0, 1] for u in cuv], "J": J, "W": W4})
write_rig(os.path.join(out, "body.glb"), order, [head[b] for b in order], meshes, mats, rig="soma")
cube = np.array([[x, y, z] for x in (-0.005, 0.005) for y in (-0.005, 0.005) for z in (-0.005, 0.005)])
cf = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
write_plain(os.path.join(out, "joint.glb"), cube, cf, name="Cube")
print("saved", os.path.join(out, "body.glb"))
