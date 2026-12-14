//! DC4a: a 2D scene staged by kit::stage, written by glb::write and read back by the independent `gltf` crate: its
//! hierarchy, its pictures as blended unlit quads, and the game's draw order as depth toward the camera on +Z.
use raea_decompose::kit::glb;
use raea_decompose::kit::scene::*;
use raea_decompose::kit::stage::{self, Art, Picture};
use std::rc::Rc;

fn picture(node: usize, art: &Art, order: i64) -> Picture {
    Picture {
        node,
        image: art.clone(),
        color: [1.0, 1.0, 1.0, 0.5],
        rect: [-1.0, -1.0, 1.0, 1.0],
        slice: None,
        fill_center: true,
        crop: [0.0, 0.0, 1.0, 1.0],
        flip: [false, false],
        key: (0, order, 0),
    }
}

#[test]
fn a_staged_scene_reads_back_in_draw_order() {
    let mut s = Scene { name: "level".into(), ..Default::default() };
    let mut root = Node::named("Level");
    root.children = vec![1, 2];
    let mut ground = Node::named("Ground");
    ground.translation = [0.0, -2.0, 3.0];
    let mut hero = Node::named("Hero");
    hero.translation = [1.0, 0.0, -3.0];
    s.nodes = vec![root, ground, hero];
    s.roots = vec![0];
    let art = Art {
        key: "px".into(),
        name: "px".into(),
        png: Rc::new(png_rgba(1, 1, &[0, 255, 0, 255]).unwrap()),
        px: [1.0, 1.0],
    };
    // the hero drawn over the ground although Unity's z puts it further away
    let bounds = stage::place(&mut s, vec![picture(2, &art, 5), picture(1, &art, 0)]);
    assert_eq!(bounds, vec![-1.0, -3.0, 2.0, 1.0]);

    let bytes = glb::write(&s).unwrap();
    let (doc, _, images) = gltf::import_slice(&bytes).expect("gltf crate reads it");
    assert_eq!(images.len(), 1, "one picture shared by both quads");
    let m = doc.materials().next().unwrap();
    assert!(m.unlit());
    assert!(m.double_sided());
    assert_eq!(m.alpha_mode(), gltf::material::AlphaMode::Blend);

    // world z of each picture node, from the read-back hierarchy
    let mut z = std::collections::HashMap::new();
    fn walk(n: gltf::Node, parent: [[f32; 4]; 4], z: &mut std::collections::HashMap<String, f32>) {
        let l = n.transform().matrix();
        let mut w = [[0.0; 4]; 4];
        for c in 0..4 {
            for r in 0..4 {
                w[c][r] = (0..4).map(|k| parent[k][r] * l[c][k]).sum();
            }
        }
        z.insert(n.name().unwrap_or("").to_string(), w[3][2]);
        for ch in n.children() {
            walk(ch, w, z);
        }
    }
    for n in doc.scenes().next().unwrap().nodes() {
        walk(n, [[1., 0., 0., 0.], [0., 1., 0., 0.], [0., 0., 1., 0.], [0., 0., 0., 1.]], &mut z);
    }
    assert!(z["Hero picture"] > z["Ground picture"], "{z:?}");
}
