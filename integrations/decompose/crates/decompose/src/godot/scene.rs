//! A Godot scene file -> one kit scene. Instanced scenes are flattened in (overrides applied), Skeleton3D bones
//! become nodes, MeshInstance3D meshes and skins are converted, and every AnimationPlayer's clips come along.

use crate::godot::load::{Loader, Target};
use crate::godot::material::{self, Images};
use crate::godot::packed;
use crate::godot::rsrc::{Resource, Var};
use crate::godot::xform::{self, M34};
use crate::godot::{anim, canvas, mesh};
use crate::kit::stage;
use crate::kit::scene::{Node, Scene, Skin};
use std::collections::HashMap;
use std::rc::Rc;

/// A node of the flattened tree; each property remembers the file it was read in, for its resource references.
pub struct FNode {
    pub name: String,
    pub class: String,
    pub parent: Option<usize>,
    pub props: Vec<(String, Var, Rc<Resource>)>,
}

impl FNode {
    pub fn get(&self, k: &str) -> Option<(&Var, &Rc<Resource>)> {
        self.props.iter().rev().find(|(n, _, _)| n == k).map(|(_, v, c)| (v, c))
    }
    /// A property read as one kind of value: `n.prop("z_index", Var::int)`, `n.prop("scale", Var::reals)`.
    pub fn prop<'a, T>(&'a self, k: &str, read: impl Fn(&'a Var) -> Option<T>) -> Option<T> {
        self.get(k).and_then(|(v, _)| read(v))
    }
}

/// A property set to something, not cleared to Nil.
fn set<'a>(p: Option<(&'a Var, &'a Rc<Resource>)>) -> Option<(&'a Var, &'a Rc<Resource>)> {
    p.filter(|(v, _)| !matches!(v, Var::Nil))
}

fn child(nodes: &[FNode], at: usize, name: &str) -> Option<usize> {
    (0..nodes.len()).find(|&i| nodes[i].parent == Some(at) && nodes[i].name == name)
}

/// `path` from node `from` ("..", "." and names).
pub fn resolve(nodes: &[FNode], from: usize, path: &[String]) -> Option<usize> {
    let mut at = from;
    for part in path {
        match part.as_str() {
            "." | "" => {}
            ".." => at = nodes[at].parent?,
            name => at = child(nodes, at, name)?,
        }
    }
    Some(at)
}

pub fn flatten(loader: &Loader, path: &str, depth: usize, notes: &mut Vec<String>) -> Result<Vec<FNode>, String> {
    if depth > 12 {
        return Err(format!("{path}: scenes instanced more than 12 deep"));
    }
    let res = loader.resource(path)?;
    let main = res.main().ok_or_else(|| format!("{path}: empty"))?;
    let bundled = main.get("_bundled").ok_or_else(|| format!("{path}: not a PackedScene ({})", main.class))?;
    let table = packed::nodes(bundled)?;
    let mut out: Vec<FNode> = vec![];
    let mut map = vec![0usize; table.len()];
    for (j, p) in table.iter().enumerate() {
        let parent = match (&p.parent, &p.parent_path) {
            (Some(i), _) => Some(map[*i]),
            (None, Some(pp)) => {
                let parts: Vec<String> = pp.split('/').map(String::from).collect();
                resolve(&out, 0, &parts)
            }
            _ => None,
        };
        let props: Vec<(String, Var, Rc<Resource>)> = p.props.iter().map(|(k, v)| (k.clone(), v.clone(), res.clone())).collect();
        let sub = p.instance.as_ref().and_then(|v| res.ext_path(v)).map(String::from);
        if let Some(sub) = sub {
            match flatten(loader, &sub, depth + 1, notes) {
                Ok(mut inner) if !inner.is_empty() => {
                    let off = out.len();
                    for n in inner.iter_mut() {
                        n.parent = n.parent.map(|x| x + off);
                    }
                    inner[0].parent = parent;
                    inner[0].name = p.name.clone();
                    inner[0].props.extend(props);
                    out.extend(inner);
                    map[j] = off;
                    continue;
                }
                Ok(_) => {}
                Err(e) => notes.push(format!("instance {sub}: {e}")),
            }
        }
        if p.class.is_empty() && j > 0 {
            // an override of a node inside an instanced scene
            if let Some(existing) = parent.and_then(|pa| child(&out, pa, &p.name)) {
                out[existing].props.extend(props);
                map[j] = existing;
                continue;
            }
        }
        out.push(FNode { name: p.name.clone(), class: p.class.clone(), parent, props });
        map[j] = out.len() - 1;
    }
    Ok(out)
}

pub struct Built {
    pub scene: Scene,
    pub problems: Vec<String>,
    pub triangles: usize,
    pub skinned: bool,
    pub particles: bool,
    pub scripts: Vec<String>,
    /// Sprite2D pictures staged (a 2D scene), and what they cover.
    pub pictures: usize,
    pub bounds2d: Option<Vec<f32>>,
}

struct Bones {
    names: Vec<String>,
    kit: Vec<usize>,
    rest_global: Vec<M34>,
}

pub fn build(loader: &Loader, name: &str, nodes: &[FNode]) -> Built {
    let mut b = Built { scene: Scene { name: name.into(), ..Default::default() }, problems: vec![], triangles: 0, skinned: false, particles: false, scripts: vec![], pictures: 0, bounds2d: None };
    let mut images = Images::default();
    let sc = &mut b.scene;
    // one kit node per scene node, same index
    for n in nodes {
        let mut k = Node::named(&n.name);
        if let Some(t) = canvas::trs(n) {
            (k.translation, k.rotation, k.scale) = t;
        } else {
            let t = xform::node_trs(|key| n.get(key).map(|(v, _)| v.clone()));
            (k.translation, k.rotation, k.scale) = (t.t, t.r, t.s);
        }
        sc.nodes.push(k);
    }
    for (i, n) in nodes.iter().enumerate() {
        match n.parent {
            Some(p) => sc.nodes[p].children.push(i),
            None => sc.roots.push(i),
        }
        if n.class.contains("Particles") {
            b.particles = true;
        }
        if let Some((Var::Ext(e), ctx)) = n.get("script") {
            if let Some(x) = ctx.external.get(*e) {
                b.scripts.push(x.path.trim_start_matches("res://").to_string());
            }
        }
    }
    // skeleton bones under their Skeleton3D
    let mut skeletons: HashMap<usize, Bones> = HashMap::new();
    for (i, n) in nodes.iter().enumerate().filter(|(_, n)| n.class == "Skeleton3D") {
        let mut bones = Bones { names: vec![], kit: vec![], rest_global: vec![] };
        for k in 0.. {
            let Some((Var::Str(bn), _)) = n.get(&format!("bones/{k}/name")) else { break };
            let parent = n.get(&format!("bones/{k}/parent")).and_then(|(v, _)| v.int()).unwrap_or(-1);
            let rest = n.get(&format!("bones/{k}/rest")).and_then(|(v, _)| v.reals().and_then(xform::m34)).unwrap_or(xform::matrix_of(&xform::IDENTITY));
            let mut t = xform::trs_of(&rest);
            let pose = |key: &str| n.get(&format!("bones/{k}/{key}")).and_then(|(v, _)| v.reals());
            if let Some(p) = pose("position") {
                t.t = [p[0] as f32, p[1] as f32, p[2] as f32];
            }
            if let Some(q) = pose("rotation") {
                t.r = [q[0] as f32, q[1] as f32, q[2] as f32, q[3] as f32];
            }
            if let Some(s) = pose("scale") {
                t.s = [s[0] as f32, s[1] as f32, s[2] as f32];
            }
            let mut node = Node::named(bn.clone());
            (node.translation, node.rotation, node.scale) = (t.t, t.r, t.s);
            sc.nodes.push(node);
            let id = sc.nodes.len() - 1;
            let (pk, global) = if parent >= 0 && (parent as usize) < bones.kit.len() {
                (bones.kit[parent as usize], xform::mul(&bones.rest_global[parent as usize], &rest))
            } else {
                (i, rest)
            };
            sc.nodes[pk].children.push(id);
            bones.names.push(bn.clone());
            bones.kit.push(id);
            bones.rest_global.push(global);
        }
        skeletons.insert(i, bones);
    }
    // meshes, materials, skins
    let mut materials: HashMap<(usize, usize), usize> = HashMap::new();
    // what the game starts hidden (a node with visible = false, and everything under it) is left out
    let hidden: Vec<bool> = {
        let mut h = vec![false; nodes.len()];
        for (i, n) in nodes.iter().enumerate() {
            let own = n.get("visible").and_then(|(v, _)| v.int()) == Some(0);
            h[i] = own || n.parent.is_some_and(|p| p < i && h[p]);
        }
        h
    };
    for (i, n) in nodes.iter().enumerate().filter(|(i, n)| (n.class == "MeshInstance3D" || n.class == "SoftBody3D") && !hidden[*i]) {
        let Some((mv, ctx)) = n.get("mesh") else { continue };
        let Some(Target::Res(mres, mi)) = loader.follow(ctx, mv) else { continue };
        let mr = &mres.resources[mi];
        let surfaces = mr.get("_surfaces").map(|v| v.array()).unwrap_or(&[]);
        let mname = mr.get("resource_name").and_then(|v| v.str()).unwrap_or(&n.name).to_string();
        let made = if surfaces.is_empty() { crate::godot::primitive::generate(mr, &mname).map(Ok) } else { None };
        let (mut m, surf) = match made.unwrap_or_else(|| mesh::convert(&mname, surfaces)) {
            Ok(x) => x,
            Err(e) => {
                b.problems.push(format!("{}: {e}", n.name));
                continue;
            }
        };
        if m.positions.is_empty() {
            continue;
        }
        let over = set(n.get("material_override"));
        for (k, s) in surf.iter().enumerate() {
            if s.blend_shapes {
                b.problems.push(format!("{}: blend shapes not carried yet", n.name));
            }
            let pick = set(n.get(&format!("surface_material_override/{k}")))
                .or(over)
                .map(|(v, c)| (v.clone(), c.clone()))
                .or_else(|| s.material.clone().map(|v| (v, mres.clone())));
            let Some((v, c)) = pick else { continue };
            let Some(t) = loader.follow(&c, &v) else { continue };
            let key = match &t {
                Target::Res(r, ix) => (Rc::as_ptr(r) as usize, *ix),
                Target::File { .. } => continue,
            };
            let mat = *materials.entry(key).or_insert_with(|| {
                sc.materials.push(material::convert(loader, &t, &mut images));
                sc.materials.len() - 1
            });
            m.primitives[k].material = Some(mat);
        }
        b.triangles += m.primitives.iter().map(|p| p.indices.len() / 3).sum::<usize>();
        // the skin: an explicit Skin, or the skeleton's rest poses
        let skel_path = match n.get("skeleton") {
            Some((Var::NodePath { names, .. }, _)) => names.clone(),
            _ => vec!["..".into()],
        };
        let skel = resolve(nodes, i, &skel_path).filter(|s| skeletons.contains_key(s));
        if let (Some(s), true) = (skel, m.joints.is_some()) {
            let bones = &skeletons[&s];
            let mut skin = Skin { skeleton: Some(s), ..Default::default() };
            let explicit = n.get("skin").and_then(|(v, c)| loader.follow(c, v));
            if let Some(Target::Res(sr, si)) = explicit {
                let r = &sr.resources[si];
                for k in 0..r.get("bind_count").and_then(|v| v.int()).unwrap_or(0) {
                    let bone = r.get(&format!("bind/{k}/bone")).and_then(|v| v.int()).unwrap_or(-1);
                    let bname = r.get(&format!("bind/{k}/name")).and_then(|v| v.str()).unwrap_or("");
                    let idx = if bone >= 0 { Some(bone as usize) } else { bones.names.iter().position(|x| x == bname) };
                    let pose = r.get(&format!("bind/{k}/pose")).and_then(|v| v.reals().and_then(xform::m34));
                    skin.joints.push(idx.and_then(|x| bones.kit.get(x)).copied().unwrap_or(s));
                    skin.inverse_bind.push(xform::column_major(&pose.unwrap_or(xform::matrix_of(&xform::IDENTITY))));
                }
            } else {
                for (k, id) in bones.kit.iter().enumerate() {
                    skin.joints.push(*id);
                    skin.inverse_bind.push(xform::column_major(&xform::inverse(&bones.rest_global[k])));
                }
            }
            if !skin.joints.is_empty() {
                sc.skins.push(skin);
                sc.nodes[i].skin = Some(sc.skins.len() - 1);
                b.skinned = true;
            }
        }
        if sc.nodes[i].skin.is_none() {
            m.joints = None;
            m.weights = None;
        }
        sc.meshes.push(m);
        sc.nodes[i].mesh = Some(sc.meshes.len() - 1);
    }
    // animation players
    struct T<'a> {
        nodes: &'a [FNode],
        root: usize,
        skeletons: &'a HashMap<usize, Bones>,
    }
    impl anim::Targets for T<'_> {
        fn target(&self, names: &[String], subnames: &[String]) -> Option<usize> {
            let at = resolve(self.nodes, self.root, names)?;
            match (subnames.first(), self.skeletons.get(&at)) {
                (Some(bone), Some(b)) => b.names.iter().position(|x| x == bone).map(|k| b.kit[k]),
                (None, _) => Some(at),
                _ => None,
            }
        }
    }
    let mut skipped: HashMap<String, usize> = HashMap::new();
    for (i, n) in nodes.iter().enumerate().filter(|(_, n)| n.class == "AnimationPlayer") {
        let root_path = match n.get("root_node") {
            Some((Var::NodePath { names, .. }, _)) => names.clone(),
            _ => vec!["..".into()],
        };
        let Some(root) = resolve(nodes, i, &root_path) else { continue };
        let targets = T { nodes, root, skeletons: &skeletons };
        // a `libraries` dictionary (to 4.3), or one `libraries/<name>` property per library (4.4 on)
        let mut libs: Vec<(String, Var, Rc<Resource>)> = vec![];
        if let Some((Var::Dict(d), ctx)) = n.get("libraries") {
            libs.extend(d.iter().map(|(k, v)| (k.str().unwrap_or("").to_string(), v.clone(), ctx.clone())));
        }
        for (k, v, ctx) in &n.props {
            if let Some(name) = k.strip_prefix("libraries/") {
                libs.push((name.to_string(), v.clone(), ctx.clone()));
            }
        }
        for (lib, lv, ctx) in &libs {
            let Some(Target::Res(lr, li)) = loader.follow(ctx, lv) else { continue };
            let Some(Var::Dict(data)) = lr.resources[li].get("_data") else { continue };
            let prefix = if lib.is_empty() { String::new() } else { format!("{lib}/") };
            for (clip, av) in data {
                let Some(Target::Res(ar, ai)) = loader.follow(&lr, av) else { continue };
                let cname = format!("{prefix}{}", clip.str().unwrap_or("clip"));
                let (a, rep) = anim::convert(&cname, &ar.resources[ai], &targets);
                for s in rep.skipped {
                    *skipped.entry(s).or_insert(0) += 1;
                }
                if !a.channels.is_empty() {
                    sc.animations.push(a);
                }
            }
        }
    }
    let mut sk: Vec<_> = skipped.into_iter().collect();
    sk.sort();
    for (s, c) in sk {
        b.problems.push(format!("animation: {s} (x{c})"));
    }
    // the 2D: each Sprite2D a picture, in the game's draw order
    let pictures = canvas::pictures(loader, nodes, &mut images, &mut b.problems);
    b.problems.extend(images.problems.drain(..));
    sc.images = std::mem::take(&mut images.list);
    if !pictures.is_empty() {
        b.pictures = pictures.len();
        b.bounds2d = Some(stage::place(sc, pictures));
    }
    b
}
