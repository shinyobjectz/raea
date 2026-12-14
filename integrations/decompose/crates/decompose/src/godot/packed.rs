//! A PackedScene's `_bundled` dictionary -> its node table, as scene/resources/packed_scene.cpp packs it
//! (SceneState::set_bundled_scene): names and variants are shared tables; each node is a run of ints.

use crate::godot::rsrc::Var;

const NAME_INDEX_BITS: u32 = 18;
const FLAG_ID_IS_PATH: i32 = 1 << 30;
const FLAG_MASK: i32 = (1 << 24) - 1;
const TYPE_INSTANTIATED: i32 = 0x7fff_ffff;

#[derive(Clone, Debug)]
pub struct PNode {
    pub name: String,
    /// The class, or "" for an instance of another scene (see `instance`).
    pub class: String,
    /// Index of the parent in the table; None for the root or when `parent_path` names it instead.
    pub parent: Option<usize>,
    /// A parent given as a path from the root, e.g. "Robot/Skeleton3D", which may lie inside an instanced scene.
    pub parent_path: Option<String>,
    /// The scene this node instances (a variant: an external resource, usually a PackedScene).
    pub instance: Option<Var>,
    pub props: Vec<(String, Var)>,
    pub groups: Vec<String>,
}

impl PNode {
    pub fn get(&self, name: &str) -> Option<&Var> {
        self.props.iter().find(|(k, _)| k == name).map(|(_, v)| v)
    }
}

pub fn nodes(bundled: &Var) -> Result<Vec<PNode>, String> {
    let names: &[String] = match bundled.get("names") {
        Some(Var::Strings(s)) => s,
        _ => &[],
    };
    let variants = bundled.get("variants").map(|v| v.array()).unwrap_or(&[]);
    let count = bundled.get("node_count").and_then(|v| v.int()).unwrap_or(0) as usize;
    let ints: &[i32] = match bundled.get("nodes") {
        Some(Var::I32s(v)) => v,
        _ => &[],
    };
    let paths: Vec<String> = bundled
        .get("node_paths")
        .map(|v| v.array())
        .unwrap_or(&[])
        .iter()
        .map(|p| match p {
            Var::NodePath { names, .. } => names.join("/"),
            _ => String::new(),
        })
        .collect();
    let name = |i: i32| names.get((i & FLAG_MASK) as usize).cloned().unwrap_or_default();
    let mut it = ints.iter().copied();
    let mut next = || it.next().ok_or("packed scene: node table ends early");
    let mut out: Vec<PNode> = Vec::with_capacity(count);
    for _ in 0..count {
        let parent = next()?;
        let _owner = next()?;
        let ty = next()?;
        let name_index = next()? as u32;
        let instance = next()?;
        let mut node = PNode {
            name: name((name_index & ((1 << NAME_INDEX_BITS) - 1)) as i32),
            class: if ty == TYPE_INSTANTIATED { String::new() } else { name(ty) },
            parent: None,
            parent_path: None,
            instance: (instance >= 0).then(|| variants.get((instance & FLAG_MASK) as usize).cloned()).flatten(),
            props: vec![],
            groups: vec![],
        };
        if parent < 0 {
            // the root
        } else if parent & FLAG_ID_IS_PATH != 0 {
            node.parent_path = Some(paths.get((parent & FLAG_MASK) as usize).cloned().unwrap_or_default());
        } else if parent >= 0 {
            node.parent = Some(parent as usize);
        }
        for _ in 0..next()? {
            let (k, v) = (next()?, next()?);
            let value = variants.get(v as usize).cloned().unwrap_or(Var::Nil);
            node.props.push((name(k), value));
        }
        for _ in 0..next()? {
            node.groups.push(name(next()?));
        }
        out.push(node);
    }
    Ok(out)
}
