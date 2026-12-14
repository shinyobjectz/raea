//! A skinned, morphing, animated triangle written by glb::write and read back by the independent `gltf` crate.
use raea_decompose::kit::glb;
use raea_decompose::kit::scene::*;

#[test]
fn round_trip() {
    let mut s = Scene { name: "t".into(), ..Default::default() };
    let mut root = Node::named("root");
    root.children = vec![1, 2];
    let mut body = Node::named("body");
    body.mesh = Some(0);
    body.skin = Some(0);
    let bone = Node::named("bone");
    s.nodes = vec![root, body, bone];
    s.roots = vec![0];
    s.images.push(Image { name: "px".into(), png: png_rgba(1, 1, &[255, 0, 0, 255]).unwrap() });
    let mut m = Material::named("red");
    m.base_color_texture = Some(0);
    m.unlit = true;
    s.materials.push(m);
    s.meshes.push(Mesh {
        name: "tri".into(),
        positions: vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]],
        normals: Some(vec![[0.0, 0.0, 1.0]; 3]),
        uv0: Some(vec![[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]),
        joints: Some(vec![[0, 0, 0, 0]; 3]),
        weights: Some(vec![[1.0, 0.0, 0.0, 0.0]; 3]),
        primitives: vec![Primitive { indices: vec![0, 1, 2], material: Some(0) }],
        morphs: vec![Morph { name: "up".into(), positions: vec![[0.0, 0.5, 0.0]; 3] }],
        ..Default::default()
    });
    s.skins.push(Skin { joints: vec![2], inverse_bind: vec![[1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.]], skeleton: Some(2) });
    s.animations.push(Animation {
        name: "wave".into(),
        channels: vec![
            Channel { node: 2, path: Path::Rotation, interpolation: Interpolation::Linear, times: vec![0.0, 1.0],
                      values: vec![0., 0., 0., 1., 0., 0.7071, 0., 0.7071] },
            Channel { node: 1, path: Path::Weights, interpolation: Interpolation::Linear, times: vec![0.0, 1.0],
                      values: vec![0.0, 1.0] },
        ],
    });
    let bytes = glb::write(&s).unwrap();
    let (doc, buffers, images) = gltf::import_slice(&bytes).expect("gltf crate reads it");
    assert_eq!(doc.meshes().count(), 1);
    assert_eq!(doc.skins().next().unwrap().joints().count(), 1);
    assert_eq!(doc.animations().next().unwrap().channels().count(), 2);
    assert_eq!(images[0].width, 1);
    let prim = doc.meshes().next().unwrap().primitives().next().unwrap();
    let r = prim.reader(|b| Some(&buffers[b.index()]));
    assert_eq!(r.read_positions().unwrap().count(), 3);
    assert_eq!(r.read_indices().unwrap().into_u32().collect::<Vec<_>>(), vec![0, 1, 2]);
    assert_eq!(prim.morph_targets().count(), 1);
}
