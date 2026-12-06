# A skinned glb written straight from arrays, no Blender: a body or a garment on raea's flat rig (tools/clothes/body.py:
# every joint a node of its own under one root named for the rig, at its head, unturned, none a child of another; the
# skin's inverse bind matrices are those translations undone). What Blender's exporter wrote for body.py and
# bake_batch.py, so <Character> reads either the same (docs/character.feature, plan I1 in sheet3d's plan).
#   from glbwrite import write_skinned, read_skinned
import json
import struct

import numpy as np

from glbio import Glb


def write_skinned(path, V, F, joints, heads, J, W, N=None, UV=None, name="mesh", rig="soma", colour=(0.8, 0.8, 0.8, 1.0),
                  rough=1.0, double_sided=True, extras=None):
    """V (n, 3) metres, Y up; F (m, 3), or a list of face sets (one material each, `colour` then a list of colours);
    joints: names; heads (k, 3) each joint's place; J (n, 4) joint indices and W (n, 4) weights (rows summing to 1);
    N normals (smooth, from F if None); UV (n, 2) or None, glTF's way up (v down from the top, so a cut laid flat
    with v up is passed as 1 - v, as Blender's exporter wrote it)."""
    groups = F if isinstance(F, (list, tuple)) else [F]
    colours = colour if isinstance(colour[0], (list, tuple)) else [colour] * len(groups)
    mats = [{"name": name if i == 0 else f"{name}-{i}", "colour": c, "rough": rough, "double_sided": double_sided,
             **({"extras": extras} if extras and i == 0 else {})} for i, c in enumerate(colours)]
    mesh = {"name": name, "V": V, "F": groups, "materials": list(range(len(groups))), "N": N, "UV": [UV] if UV is not None else [], "J": J, "W": W}
    return write_rig(path, joints, heads, [mesh], mats, rig=rig)


def write_rig(path, joints, heads, meshes, materials, rig="soma"):
    """several meshes skinned to one flat rig. meshes: dicts of name, V, F (a list of face sets), materials (each
    set's index into `materials`), N (or None), UV (a list of (n, 2) sets: TEXCOORD_0, _1, ...), J, W.
    materials: dicts of name, colour (linear RGBA), rough, double_sided, extras and png (a base colour picture's
    bytes), both optional. A mesh may also carry attrs: {glTF attribute name: (n, k) array}, COLOR_0 and the like."""
    g = Glb.__new__(Glb); g.j = {"asset": {"version": "2.0", "generator": "raea glbwrite"}}; g.views = []
    heads = np.asarray(heads, np.float64); k = len(joints)
    out_meshes = []
    for m in meshes:
        V = np.asarray(m["V"], np.float32)
        groups = [np.asarray(f_, np.uint32 if len(V) > 65535 else np.uint16).reshape(-1, 3) for f_ in m["F"]]
        F = np.concatenate(groups)
        N = m.get("N")
        N = vnormals(V.astype(np.float64), F.astype(np.int64)) if N is None else np.asarray(N, np.float64)
        N = N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)
        W = np.asarray(m["W"], np.float32); W = W / np.maximum(W.sum(1, keepdims=True), 1e-12)
        J = np.asarray(m["J"], np.uint8 if k < 256 else np.uint16)
        attrs = {"POSITION": g.accessor(V, 34962, bounds=True), "NORMAL": g.accessor(N.astype(np.float32), 34962)}
        for t, uv in enumerate(m.get("UV") or []):
            attrs[f"TEXCOORD_{t}"] = g.accessor(np.asarray(uv, np.float32), 34962)
        attrs["JOINTS_0"] = g.accessor(J, 34962); attrs["WEIGHTS_0"] = g.accessor(W, 34962)
        for an, arr in (m.get("attrs") or {}).items():                       # COLOR_0 and the like, as given
            attrs[an] = g.accessor(np.asarray(arr, np.float32), 34962)
        prims = [{"attributes": attrs, "indices": g.accessor(f_.reshape(-1, 1), 34963), "material": int(mi)} for f_, mi in zip(groups, m["materials"])]
        out_meshes.append({"name": m["name"], "primitives": prims})
    ibm = np.zeros((k, 4, 4), np.float32); ibm[:] = np.eye(4); ibm[:, :3, 3] = -heads
    ibm_a = g.accessor(ibm.transpose(0, 2, 1).reshape(k, 16))                  # glTF matrices are column-major
    nodes = [{"name": n, "translation": [float(x) for x in h]} for n, h in zip(joints, heads)]
    nodes += [{"name": m["name"], "mesh": i, "skin": 0} for i, m in enumerate(meshes)]
    nodes.append({"name": rig, "children": list(range(k))})
    mats = []
    for mt in materials:
        m_ = {"name": mt["name"], "doubleSided": bool(mt.get("double_sided", True)),
              "pbrMetallicRoughness": {"baseColorFactor": [float(x) for x in mt["colour"]], "metallicFactor": 0.0, "roughnessFactor": float(mt.get("rough", 1.0))}}
        if mt.get("extras"):
            m_["extras"] = mt["extras"]
        if mt.get("png"):                                                    # a picture for the base colour, in the glb
            im = g.image(mt["png"], "image/png")
            g.j.setdefault("textures", []).append({"source": im})
            m_["pbrMetallicRoughness"]["baseColorTexture"] = {"index": len(g.j["textures"]) - 1}
            m_["pbrMetallicRoughness"]["baseColorFactor"] = [1.0, 1.0, 1.0, 1.0]
        mats.append(m_)
    root = len(nodes) - 1
    g.j.update({"scene": 0, "scenes": [{"name": "Scene", "nodes": [root] + list(range(k, k + len(meshes)))}], "nodes": nodes,
                "meshes": out_meshes, "skins": [{"name": rig, "joints": list(range(k)), "inverseBindMatrices": ibm_a, "skeleton": root}],
                "materials": mats})
    return g.save(path)


def write_plain(path, V, F, name="mesh", colour=(0.8, 0.8, 0.8, 1.0)):
    """an unskinned mesh, one material (joint.glb's little cube)"""
    g = Glb.__new__(Glb); g.j = {"asset": {"version": "2.0", "generator": "raea glbwrite"}}; g.views = []
    V = np.asarray(V, np.float32); F = np.asarray(F, np.uint16).reshape(-1, 3)
    attrs = {"POSITION": g.accessor(V, 34962, bounds=True), "NORMAL": g.accessor(vnormals(V.astype(np.float64), F.astype(np.int64)).astype(np.float32), 34962)}
    g.j.update({"scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": name, "mesh": 0}],
                "meshes": [{"name": name, "primitives": [{"attributes": attrs, "indices": g.accessor(F.reshape(-1, 1), 34963), "material": 0}]}],
                "materials": [{"name": name, "pbrMetallicRoughness": {"baseColorFactor": list(colour), "metallicFactor": 0.0, "roughnessFactor": 0.5}}]})
    return g.save(path)


def vnormals(V, F):
    """smooth vertex normals weighted by each face's corner angle, as Blender's are (area-weighted ones were up to
    117 degrees off on the SOMA body's fine triangles, 11-29)"""
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-30
    n = np.zeros_like(V, dtype=np.float64)
    for k in range(3):
        e1, e2 = V[F[:, (k + 1) % 3]] - V[F[:, k]], V[F[:, (k + 2) % 3]] - V[F[:, k]]
        c = (e1 * e2).sum(1) / (np.linalg.norm(e1, axis=1) * np.linalg.norm(e2, axis=1) + 1e-30)
        np.add.at(n, F[:, k], fn * np.arccos(np.clip(c, -1, 1))[:, None])
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def read_skinned(path):
    """the largest skinned mesh of a glb: V, F, joint names, joint heads (from the inverse binds), dense weights (n, k)"""
    g = Glb(path); j = g.j
    best = None
    for ni, nd in enumerate(j["nodes"]):
        if "mesh" in nd and "skin" in nd:
            p = j["meshes"][nd["mesh"]]["primitives"][0]
            n = j["accessors"][p["attributes"]["POSITION"]]["count"]
            if best is None or n > best[0]:
                best = (n, nd)
    _, nd = best
    prims = j["meshes"][nd["mesh"]]["primitives"]; p = prims[0]; sk = j["skins"][nd["skin"]]
    V = g.read(p["attributes"]["POSITION"]).astype(np.float64)
    F = np.concatenate([g.read(q["indices"]).reshape(-1, 3) for q in prims]).astype(np.int64)
    Jn = g.read(p["attributes"]["JOINTS_0"]).astype(np.int64); Wn = g.read(p["attributes"]["WEIGHTS_0"]).astype(np.float64)
    names = [j["nodes"][i]["name"] for i in sk["joints"]]
    ibm = g.read(sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    heads = np.array([np.linalg.inv(m)[:3, 3] for m in ibm])
    Wd = np.zeros((len(V), len(names)))
    for c in range(Jn.shape[1]):
        np.add.at(Wd, (np.arange(len(V)), Jn[:, c]), Wn[:, c])
    return V, F, names, heads, Wd


def top4(Wd):
    """dense weights (n, k) to four joints and weights a vertex"""
    J = np.argsort(-Wd, axis=1)[:, :4]
    W = np.take_along_axis(Wd, J, 1)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-12)
    return J, W
