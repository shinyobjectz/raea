# A plain-text USD (.usda) read without USD's own library or Blender, enough for SOMA-X's template rig: the prim tree
# (each `def Type "name"` with its attributes), arrays as numpy. Every attribute on one line, as SOMA's file and
# usdcat write them; values that span lines (a dictionary, an attribute's metadata in parentheses) are skipped.
#   from usda import read; prims = read(path)   # [{"path", "type", "name", "attrs": {name: value}}], parents first
import re

import numpy as np

DEF = re.compile(r'^\s*def\s+(\w+)\s+"([^"]+)"')
ATTR = re.compile(r'^\s*(?:uniform\s+|custom\s+)*([\w\[\]:]+)\s+([\w:]+)\s*=\s*(.+?)\s*$')
NUM = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
STR = re.compile(r'"([^"]*)"')


def value(typ, raw):
    base = typ.rstrip("[]")
    if base in ("token", "string", "asset") or raw.startswith('"'):
        s = STR.findall(raw)
        return s if typ.endswith("[]") else (s[0] if s else raw)
    if base == "bool":
        return raw.strip() in ("1", "true")
    if raw.startswith("<"):
        return raw.strip("<>")
    a = np.array(NUM.findall(raw), np.float64)
    if base.startswith("int"):
        a = a.astype(np.int64)
    w = {"matrix4d": 16, "matrix3d": 9, "point3f": 3, "normal3f": 3, "float3": 3, "double3": 3, "color3f": 3, "vector3f": 3,
         "texCoord2f": 2, "float2": 2, "double2": 2, "quatf": 4, "quatd": 4, "float4": 4}.get(base, 1)
    if typ.endswith("[]"):
        return a.reshape(-1, 4, 4) if base == "matrix4d" else a.reshape(-1, w) if w > 1 else a
    return a.reshape(4, 4) if base == "matrix4d" else a if w > 1 else (a[0] if len(a) else raw)


def read(path):
    """prims parents first, each {"path", "type", "name", "attrs", "meta"}: meta[attr] holds an attribute's
    elementSize and interpolation"""
    prims, stack, pending, depth = [], [], None, 0
    meta, meta_for = 0, None                                          # inside ( ... ) metadata, and whose
    with open(path, encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if meta:
                meta += s.count("(") - s.count(")")
                if meta_for is not None:
                    k = re.match(r"^(elementSize|interpolation)\s*=\s*(.+)$", s)
                    if k:
                        meta_for[k.group(1)] = int(k.group(2)) if k.group(1) == "elementSize" else k.group(2).strip('"')
                if not meta:
                    meta_for = None
                continue
            m = DEF.match(line)
            if m:
                pending = {"type": m.group(1), "name": m.group(2), "attrs": {}, "meta": {}}
                if s.endswith("("):
                    meta = 1
                continue
            if s == "{":
                depth += 1
                if pending is not None:
                    pending["path"] = "/".join([p["name"] for p, _ in stack] + [pending["name"]])
                    stack.append((pending, depth)); prims.append(pending); pending = None
                continue
            if s == "}":
                if stack and stack[-1][1] == depth:
                    stack.pop()
                depth -= 1
                continue
            if not stack or s.startswith(("def ", "over ", "class ")):
                continue
            opens = s.endswith("(") and s.count("(") > s.count(")")
            a = ATTR.match(line[:line.rindex("(")] if opens else line)
            if a:
                raw = a.group(3)
                if raw.endswith(("]", ")", '"', ">")) or NUM.fullmatch(raw) or raw in ("true", "false"):
                    stack[-1][0]["attrs"][a.group(2)] = value(a.group(1), raw)
            if opens:
                meta = 1
                meta_for = stack[-1][0]["meta"].setdefault(a.group(2), {}) if a else None
    return prims
