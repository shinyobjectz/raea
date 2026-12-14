//! A SkinnedMeshRenderer's bones -> model nodes, the two ways Unity allows (as unity-rs's FBX writer does):
//! directly, through the bones' Transform components; or through the mesh's bone-name hashes, Unity's CRC32 of each
//! bone's path, matched against every suffix of every node's path. Whichever resolves more bones wins.

use std::collections::HashMap;
use std::hash::Hash;
use unity_rs_core::mesh::Mesh;
use unity_rs_core::model_ir::ModelIr;
use unity_rs_core::scene_hierarchy::SceneObjectKey;

pub struct Index {
    transforms: HashMap<SceneObjectKey, usize>,
    hashes: HashMap<u32, usize>,
}

impl Index {
    pub fn build(ir: &ModelIr) -> Index {
        let mut transforms = HashMap::new();
        let mut hashes = HashMap::new();
        let position: HashMap<SceneObjectKey, usize> = ir.nodes.iter().enumerate().map(|(i, n)| (n.object, i)).collect();
        for (i, n) in ir.nodes.iter().enumerate() {
            let Some(t) = &n.transform else { continue };
            transforms.insert(t.component, i);
            // the node's path from its root, "Root/Hips/Spine", then each suffix: "Hips/Spine", "Spine"
            let mut names = vec![n.name.as_str()];
            let mut parent = n.parent;
            while let Some(p) = parent.and_then(|p| position.get(&p)) {
                names.push(ir.nodes[*p].name.as_str());
                parent = ir.nodes[*p].parent;
            }
            names.reverse();
            for start in 0..names.len() {
                let path = names[start..].join("/");
                hashes.entry(crc32fast::hash(path.as_bytes())).or_insert(i);
            }
        }
        Index { transforms, hashes }
    }
}

/// Each key's node, when there is one key per bind pose (else none resolves).
fn lookup<K: Hash + Eq>(keys: impl ExactSizeIterator<Item = Option<K>>, nodes: &HashMap<K, usize>, n: usize) -> Vec<Option<usize>> {
    if keys.len() != n {
        return vec![None; n];
    }
    keys.map(|k| nodes.get(&k?).copied()).collect()
}

/// One node per bind pose (None where a bone resolves neither way), or None when no bone resolves.
pub fn resolve(ir: &ModelIr, ix: &Index, bones: &[Option<SceneObjectKey>], mesh: &Mesh) -> Option<Vec<Option<usize>>> {
    let n = mesh.bind_poses.len();
    let direct = lookup(bones.iter().copied(), &ix.transforms, n);
    let hashed = lookup(mesh.bone_name_hashes.iter().map(|&h| Some(h)), &ix.hashes, n);
    let count = |v: &[Option<usize>]| v.iter().filter(|x| x.is_some()).count();
    let _ = ir;
    let best = if count(&hashed) > count(&direct) { hashed } else { direct };
    (count(&best) > 0).then_some(best)
}
