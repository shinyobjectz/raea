# bake_batch.py's garment bake without Blender (sheet3d plan I1): each GPU-draped garment (drape_mlx.py) becomes a
# worn, skinned glb: seams welded, the flat cut as UVs (split where the cut's pieces meet), faces turned one way and
# outward, smooth normals, weights from the body's skin at the nearest point of its surface (barycentric, as
# Blender's POLYINTERP_NEAREST data transfer did), on the body's own flat rig (glbwrite.py).
#   python bake_np.py BODY.glb DIR...      (each DIR holds one <name>.draped.npz; COLOUR=#rrggbb, PANELS='{"collar": "#rrggbb"}')
# The pictures bake_batch.py renders on the mannequin (the data engine's, PICTURES=1) are not made here.
import json, os, sys, glob, time, zlib

import igl
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbwrite import read_skinned, top4, vnormals, write_skinned

PALETTE = ["#d9d4c7", "#2f3b52", "#8a3b2f", "#3f5a3c", "#c9a227", "#6b4f7a", "#1f1f1f", "#b8c4cc", "#a85d3d", "#e8e2d6"]
body_glb, dirs = sys.argv[1], sys.argv[2:]
BV, BF, names, heads, BW = read_skinned(body_glb)
PANELS = json.loads(os.environ.get("PANELS") or "{}")
rgba = lambda c: [(int(c[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)] + [1.0]   # sRGB to the factor's linear


for d in dirs:
    t0 = time.time()
    src = glob.glob(os.path.join(d, "*.draped.npz"))
    if not src:
        print(f"bake: {d}: nothing draped", flush=True); continue
    Z = np.load(src[0]); name = os.path.basename(src[0])[:-len(".draped.npz")]
    X = Z["X"].astype(np.float64); F0 = Z["F"].astype(np.int64); FLAT = Z["FLAT"].astype(np.float64)
    # seams welded as bake_batch.py welds them: each pair's second vertex onto its first, chains followed, so every
    # seam lies where its first piece's edge was draped
    tg = {}
    for i, j in Z["seams"]:
        i, j = int(i), int(j)
        while i in tg: i = tg[i]
        while j in tg: j = tg[j]
        if j != i: tg[j] = i
    rep = np.arange(len(X))
    for v in tg:
        r = v
        while r in tg: r = tg[r]
        rep[v] = r
    keep_v, wid = np.unique(rep, return_inverse=True)
    Fw = wid[F0]
    ok = (Fw[:, 0] != Fw[:, 1]) & (Fw[:, 1] != Fw[:, 2]) & (Fw[:, 0] != Fw[:, 2])
    Fw, Fc = Fw[ok], F0[ok]                                     # welded faces, and the same faces' cut corners
    Xw = X[keep_v].copy()                                       # each seam at its first vertex, as Blender's weld left it
    # one way round each piece of cloth, then outward (from the body): what bmesh's recalc_face_normals gave
    Fo, comp = igl.bfs_orient(Fw)
    Fo = np.asarray(Fo); comp = np.asarray(comp).ravel()
    flip = np.any(Fo != Fw, axis=1)
    Fc = np.where(flip[:, None], Fc[:, [0, 2, 1]], Fc); Fw = Fo
    cen = Xw[Fw].mean(1); fn = np.cross(Xw[Fw[:, 1]] - Xw[Fw[:, 0]], Xw[Fw[:, 2]] - Xw[Fw[:, 0]])
    _, _, C = igl.point_mesh_squared_distance(cen, BV, BF)
    out = np.einsum("ij,ij->i", fn, cen - C)
    for c in np.unique(comp):
        m = comp == c
        if out[m].sum() < 0:
            Fw[m] = Fw[m][:, [0, 2, 1]]; Fc[m] = Fc[m][:, [0, 2, 1]]
    # weights from the skin at the nearest surface point
    _, I, C = igl.point_mesh_squared_distance(Xw, BV, BF)
    tri = BF[I]
    bc = igl.barycentric_coordinates(C, BV[tri[:, 0]], BV[tri[:, 1]], BV[tri[:, 2]])
    Wd = (BW[tri] * bc[..., None]).sum(1)
    J4, W4 = top4(Wd)
    # vertices split where the cut's UVs differ (a corner's UV is its unwelded vertex's flat place)
    corner_w = Fw.reshape(-1); corner_uv = FLAT[Fc.reshape(-1)]
    key = np.c_[corner_w, np.round(corner_uv * 1e6)].astype(np.int64)
    ukey, first, cinv = np.unique(key, axis=0, return_index=True, return_inverse=True); cinv = cinv.ravel()
    sv = corner_w[first]                                        # each output vertex's welded vertex
    Fout = cinv.reshape(-1, 3)
    Nw = vnormals(Xw, Fw)                                       # smooth across the cut's UV seams, as Blender's
    colour = os.environ.get("COLOUR") or PALETTE[zlib.crc32(name.encode()) % len(PALETTE)]
    groups, cols = [Fout], [rgba(colour)]
    if PANELS:                                                  # pieces whose names hold a key: their own colour
        pnames = [p["name"] for p in json.load(open(os.path.join(d, name + ".panels.json")))["pieces"]]
        piece = np.searchsorted(np.asarray(Z["start"]), Fc[:, 0], "right") - 1
        fk = np.full(len(Fout), -1)
        for k, key_ in enumerate(PANELS):
            hit = np.array([key_ in pnames[p_] for p_ in piece]) & (fk < 0)
            fk[hit] = k
            print(f"bake: {name}: {key_} pieces {'in their own colour (%d faces)' % hit.sum() if hit.any() else 'NOT FOUND among ' + ', '.join(pnames)}", flush=True)
        groups = [Fout[fk < 0]] + [Fout[fk == k] for k in range(len(PANELS))]
        cols = [rgba(colour)] + [rgba(c) for c in PANELS.values()]
    write_skinned(os.path.join(d, name + ".glb"), Xw[sv], groups, names, heads, J4[sv], W4[sv], N=Nw[sv], UV=corner_uv[first] * [1, -1] + [0, 1],
                  name=name, colour=cols if len(cols) > 1 else cols[0], rough=0.9)
    json.dump({"name": name, "colour": colour, "views": [], "vertices": int(len(Xw))}, open(os.path.join(d, name + ".bake.json"), "w"))
    print(f"bake: {name}: {len(X)} -> {len(Xw)} vertices, {colour}, {time.time() - t0:.1f} s", flush=True)
