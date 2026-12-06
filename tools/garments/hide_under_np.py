# hide_under.py without Blender (sheet3d plan I1): the body with the skin wholly under cloth left out, and each garment
# with what lies wholly under the garments worn over it left out (innermost first), by the same tests: a body vertex
# is under cloth when a ray out along its normal meets a garment within REACH (6 cm), a face goes when its vertices
# and all their neighbours are under; a garment's vertex is under the garments over it when a ray either way along
# its normal meets one within REACH, or it lies within 3 cm straight under or over one's face. FOLLOW=NAME,...: the
# followed garments' cloth below the crotch hides nothing. NO_LAYERS=1 leaves garments whole.
# The glbs are rewritten in place through glbio.py: only the hidden faces leave the index lists; materials,
# textures, other meshes and the rig are kept as they were.
#   python hide_under_np.py BODY.glb OUT.glb GARMENT.glb...
import os, sys

import numpy as np
import trimesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbio import Glb
from glbwrite import vnormals

body_glb, out, garments = sys.argv[1], sys.argv[2], sys.argv[3:]
REACH = float(os.environ.get("REACH", "0.06"))
CLOSE, LATERAL = 0.03, 0.002
FOLLOW = {n for n in os.environ.get("FOLLOW", "").split(",") if n}


def node_world(j):
    """each node's world matrix (glTF: translation, rotation, scale, matrix), parents first"""
    nodes = j["nodes"]; par = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
    def local(n):
        if "matrix" in n: return np.array(n["matrix"], float).reshape(4, 4).T
        t = np.array(n.get("translation", [0, 0, 0]), float); x, y, z, w = n.get("rotation", [0, 0, 0, 1]); s = np.array(n.get("scale", [1, 1, 1]), float)
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        M = np.eye(4); M[:3, :3] = R * s; M[:3, 3] = t; return M
    memo = {}
    def world(i):
        if i not in memo: memo[i] = (world(par[i]) if i in par else np.eye(4)) @ local(nodes[i])
        return memo[i]
    return [world(i) for i in range(len(nodes))]


def meshes(g):
    """every mesh primitive of a glb in the world (a skinned one at its bind: glTF puts it where its vertices say)"""
    j = g.j; W = node_world(j); out_ = []
    for ni, n in enumerate(j["nodes"]):
        if "mesh" not in n: continue
        M = np.eye(4) if "skin" in n else W[ni]
        for pi, p in enumerate(j["meshes"][n["mesh"]]["primitives"]):
            V = g.read(p["attributes"]["POSITION"]).astype(np.float64); V = V @ M[:3, :3].T + M[:3, 3]
            F = g.read(p["indices"]).reshape(-1, 3).astype(np.int64) if "indices" in p else np.arange(len(V)).reshape(-1, 3)
            out_.append((n["mesh"], pi, V, F))
    return out_


def crotch(g):
    j = g.j
    for s in j.get("skins", []):
        names = [j["nodes"][i].get("name", "") for i in s["joints"]]
        ibm = g.read(s["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        ys = [np.linalg.inv(ibm[k])[1, 3] for k, nm in enumerate(names) if nm in ("LeftLeg", "RightLeg", "thigh_l", "thigh_r")]
        if ys: return min(ys) - 0.08
    return None


def cover_mesh(paths, crotch_y):
    vs, fs, o = [], [], 0
    for path in paths:
        stem = os.path.splitext(os.path.basename(path))[0]
        for _, _, V, F in meshes(Glb(path)):
            if stem in FOLLOW and crotch_y is not None:
                F = F[~np.all(V[F][:, :, 1] < crotch_y, axis=1)]
            vs.append(V); fs.append(F + o); o += len(V)
    return trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)


def ray_hit(tm, P, D):
    """a ray from each point (nudged 0.5 mm along it) meets the mesh within REACH: exact (Moller-Trumbore on every
    triangle near the ray, found by a k-d tree of their centres), edges and corners counted as hits, as Blender's
    BVH ray cast counts them (trimesh's intersector missed about 1 in 100 at a seam, 11-29)"""
    from scipy.spatial import cKDTree
    V, F = np.asarray(tm.vertices), np.asarray(tm.faces)
    A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; cen = (A + B + C) / 3
    rad = np.sqrt(np.max([((X - cen) ** 2).sum(1) for X in (A, B, C)], axis=0)).max()
    tree = cKDTree(cen); e1, e2 = B - A, C - A
    O = P + D * 5e-4; hit = np.zeros(len(P), bool)
    near = tree.query_ball_point(O + D * REACH / 2, REACH / 2 + rad)
    ri = np.repeat(np.arange(len(P)), [len(c) for c in near]); ti = np.fromiter((t for c in near for t in c), np.int64, len(ri))
    for k in range(0, len(ri), 1 << 20):
        r, t = ri[k:k + (1 << 20)], ti[k:k + (1 << 20)]
        d = D[r]; h = np.cross(d, e2[t]); a = (e1[t] * h).sum(1); ok = np.abs(a) > 1e-14
        f = 1 / np.where(ok, a, 1); sv = O[r] - A[t]; u = f * (sv * h).sum(1); q = np.cross(sv, e1[t])
        v = f * (d * q).sum(1); tt = f * (e2[t] * q).sum(1)
        good = ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (tt >= 0) & (tt < REACH)
        hit[r[good]] = True
    return hit


def rewrite(g, path, mesh_i, prim_i, F_keep):
    p = g.j["meshes"][mesh_i]["primitives"][prim_i]
    dt = np.uint32 if F_keep.max(initial=0) > 65535 else np.uint16
    p["indices"] = g.accessor(F_keep.astype(dt).reshape(-1, 1), 34963)
    g.drop_accessors(g.used_accessors()); g.save(path)


bg = Glb(body_glb)
CROTCH = crotch(bg)
if FOLLOW and CROTCH is None: sys.exit("hide_under: FOLLOW given but the body has no thigh joints to find its crotch by")
cb = cover_mesh(garments, CROTCH)
mi, pi, V, F = max(meshes(bg), key=lambda m: len(m[2]))                  # the skin: the body's biggest mesh
under = ray_hit(cb, V, vnormals(V, F))
nbr = [[] for _ in range(len(V))]
for a, b, c in F:
    nbr[a] += [b, c]; nbr[b] += [c, a]; nbr[c] += [a, b]
deep = under.copy()
for i in np.nonzero(under)[0]:
    if not under[nbr[i]].all(): deep[i] = False
gone = deep[F].all(1)
rewrite(bg, out, mi, pi, F[~gone])
print(f"hide_under: {int(gone.sum())} of {len(F)} faces under cloth left out: {out}", flush=True)

if os.environ.get("NO_LAYERS") != "1":
    for k, gpath in enumerate(garments[:-1]):
        g = Glb(gpath)
        ob = cover_mesh(garments[k + 1:], CROTCH)
        pq = trimesh.proximity.ProximityQuery(ob)
        for mi_, pi_, Vg, Fg in meshes(g):
            n_ = vnormals(Vg, Fg)
            hit = ray_hit(ob, Vg, n_) | ray_hit(ob, Vg, -n_)
            rest = np.nonzero(~hit)[0]
            if len(rest):
                q, dist, tri = pq.on_surface(Vg[rest])
                near = dist < CLOSE
                nq = ob.face_normals[tri]; off = Vg[rest] - q
                lat = np.linalg.norm(off - (off * nq).sum(1, keepdims=True) * nq, axis=1)
                hit[rest[near & (lat < LATERAL)]] = True
            gone_g = hit[Fg].all(1)
            rewrite(g, gpath, mi_, pi_, Fg[~gone_g])
            print(f"hide_under: {os.path.basename(gpath)}: {int(gone_g.sum())} of {len(Fg)} faces under the garments over it left out", flush=True)
            g = Glb(gpath)
