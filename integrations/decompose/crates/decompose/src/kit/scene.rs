//! The engine-neutral scene every reader fills: one prefab, Godot scene or Unreal mesh with what it needs to render
//! and move (nodes, meshes, materials, images, skins, animations). `glb::write` turns it into a .glb raea loads.
//! Conventions are glTF's: right-handed, +Y up, metres, quaternions as [x, y, z, w], column-major matrices.

#[derive(Clone, Debug, Default)]
pub struct Scene {
    pub name: String,
    pub nodes: Vec<Node>,
    pub roots: Vec<usize>,
    pub meshes: Vec<Mesh>,
    pub materials: Vec<Material>,
    pub images: Vec<Image>,
    pub skins: Vec<Skin>,
    pub animations: Vec<Animation>,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub name: String,
    pub translation: [f32; 3],
    pub rotation: [f32; 4],
    pub scale: [f32; 3],
    pub children: Vec<usize>,
    pub mesh: Option<usize>,
    pub skin: Option<usize>,
}

impl Node {
    pub fn named(name: impl Into<String>) -> Node {
        Node {
            name: name.into(),
            translation: [0.0; 3],
            rotation: [0.0, 0.0, 0.0, 1.0],
            scale: [1.0; 3],
            children: vec![],
            mesh: None,
            skin: None,
        }
    }
}

/// One vertex buffer shared by its primitives (a Unity submesh, a Godot surface, an Unreal section).
#[derive(Clone, Debug, Default)]
pub struct Mesh {
    pub name: String,
    pub positions: Vec<[f32; 3]>,
    pub normals: Option<Vec<[f32; 3]>>,
    pub uv0: Option<Vec<[f32; 2]>>,
    pub colors: Option<Vec<[f32; 4]>>,
    pub joints: Option<Vec<[u16; 4]>>,
    pub weights: Option<Vec<[f32; 4]>>,
    pub primitives: Vec<Primitive>,
    pub morphs: Vec<Morph>,
}

#[derive(Clone, Debug, Default)]
pub struct Primitive {
    pub indices: Vec<u32>,
    pub material: Option<usize>,
}

/// A blend shape: position deltas for every vertex of its mesh.
#[derive(Clone, Debug, Default)]
pub struct Morph {
    pub name: String,
    pub positions: Vec<[f32; 3]>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum AlphaMode {
    #[default]
    Opaque,
    Mask(f32),
    Blend,
}

#[derive(Clone, Debug)]
pub struct Material {
    pub name: String,
    /// The engine's shader, kept so a look can be matched later (toon, unlit, additive particle...).
    pub shader: String,
    pub base_color: [f32; 4],
    pub base_color_texture: Option<usize>,
    pub emissive: [f32; 3],
    pub emissive_texture: Option<usize>,
    pub normal_texture: Option<usize>,
    pub metallic: f32,
    pub roughness: f32,
    pub alpha: AlphaMode,
    pub double_sided: bool,
    pub unlit: bool,
    /// Every texture the engine bound, by its property name (matcaps, ramps, masks...): kept for look matching.
    pub textures: Vec<(String, usize)>,
    /// The engine's own material parameters (an Unreal instance's scalar and vector values: mask-channel tints,
    /// roughness, dirt), for look matching where the shader that mixes them is not carried.
    pub params: serde_json::Value,
}

impl Material {
    pub fn named(name: impl Into<String>) -> Material {
        Material {
            name: name.into(),
            shader: String::new(),
            base_color: [1.0; 4],
            base_color_texture: None,
            emissive: [0.0; 3],
            emissive_texture: None,
            normal_texture: None,
            metallic: 0.0,
            roughness: 0.8,
            alpha: AlphaMode::Opaque,
            double_sided: false,
            unlit: false,
            textures: vec![],
            params: serde_json::Value::Null,
        }
    }
}

/// An image, already encoded as PNG.
#[derive(Clone, Debug)]
pub struct Image {
    pub name: String,
    pub png: Vec<u8>,
}

#[derive(Clone, Debug, Default)]
pub struct Skin {
    pub joints: Vec<usize>,
    /// One per joint, column-major.
    pub inverse_bind: Vec<[f32; 16]>,
    pub skeleton: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Path {
    Translation,
    Rotation,
    Scale,
    Weights,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Interpolation {
    #[default]
    Linear,
    Step,
}

#[derive(Clone, Debug)]
pub struct Channel {
    pub node: usize,
    pub path: Path,
    pub interpolation: Interpolation,
    /// Seconds, increasing.
    pub times: Vec<f32>,
    /// Flat: 3 per key for translation and scale, 4 for rotation, one per morph target for weights.
    pub values: Vec<f32>,
}

#[derive(Clone, Debug, Default)]
pub struct Animation {
    pub name: String,
    pub channels: Vec<Channel>,
}

/// PNG-encode RGBA8 pixels, top row first.
pub fn png_rgba(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}
