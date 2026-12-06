//! The passes that read each surface's own data, for a model that turns a scene's passes into a picture
//! (docs/video-model-research.md): `material` (roughness and metallic), `id` (which mesh), `uv` (where on its
//! texture) and `rest` (where on the mesh before it's posed). Every mesh is drawn with a SurfaceMaterial in place of
//! its own (each of its MeshMaterial3d components taken off, whatever their type), so each pixel says what it is, not
//! how it looks; surface.wesl packs the values as bytes, which passes.rs keeps through the post-processing as it keeps
//! albedo. The id pass names its ids in RAEA_PASS_IDS's JSON: each id's row (the scene's name for it, a Character's
//! `NAME-body` or `NAME-PART`), its mesh's name and its index among the row's meshes. The rest pass gives each mesh its
//! rest positions as vertex colours (a skin moves the position, not the colour), across the mesh's own bounds.
//! Limits: instanced copies of one mesh (MeshTag) share an id, and a surface drawn by an extended material keeps no
//! alpha mask (only a StandardMaterial's map and cutoff are read).

use std::collections::{BTreeMap, HashMap};

use bevy::asset::AssetId;
use bevy::mesh::VertexAttributeValues;
use bevy::pbr::{Material, MaterialPlugin};
use bevy::prelude::*;
use bevy::render::render_resource::{AsBindGroup, ShaderType};
use bevy::shader::ShaderRef;
use raea_sys_frame::FrameRows;

use super::passes::Pass;

#[derive(ShaderType, Clone, Copy, Default, Debug)]
struct SurfaceParams {
    mode: u32,
    id: u32,
    flags: u32,
    alpha_cutoff: f32,
    base_color: Vec4,
    rm: Vec4,
    lo: Vec4,
    size: Vec4,
}

#[derive(Asset, TypePath, AsBindGroup, Clone)]
pub struct SurfaceMaterial {
    #[uniform(0)]
    p: SurfaceParams,
    #[texture(1)]
    #[sampler(2)]
    base: Option<Handle<Image>>,
    #[texture(3)]
    #[sampler(4)]
    mr: Option<Handle<Image>>,
}

impl Material for SurfaceMaterial {
    fn fragment_shader() -> ShaderRef {
        "embedded://raea_sys_compose/surface.wesl".into()
    }
    // drawn in the main pass only: a prepass of its own would know nothing of its alpha mask (the hair cards')
    fn enable_prepass() -> bool {
        false
    }
    fn enable_shadows() -> bool {
        false
    }
}

/// The pass's mode in surface.wesl, for the passes drawn with SurfaceMaterial.
pub fn mode(pass: Pass) -> Option<u32> {
    match pass {
        Pass::Material => Some(0),
        Pass::Id => Some(1),
        Pass::Uv => Some(2),
        Pass::Rest => Some(3),
        _ => None,
    }
}

pub fn install(app: &mut App, pass: Pass) {
    let Some(mode) = mode(pass) else { return };
    bevy::asset::embedded_asset!(app, "surface.wesl");
    app.add_plugins(MaterialPlugin::<SurfaceMaterial>::default()).init_resource::<Surfaced>().add_systems(Last, move |w: &mut World| swap(w, mode));
}

/// Each mesh drawn so far: its SurfaceMaterial, by entity; ids handed out; meshes given rest colours, with their bounds.
#[derive(Resource, Default)]
struct Surfaced {
    by_entity: HashMap<Entity, Handle<SurfaceMaterial>>,
    next_id: u32,
    named: BTreeMap<u32, serde_json::Value>,
    rest: HashMap<AssetId<Mesh>, (Vec3, Vec3)>,
}

/// Every mesh drawn with its SurfaceMaterial, every other material taken off it (run last, each frame: a row can put
/// its material back on).
fn swap(w: &mut World, mode: u32) {
    let meshes: Vec<(Entity, AssetId<Mesh>)> = w.query::<(Entity, &Mesh3d)>().iter(w).map(|(e, m)| (e, m.id())).collect();
    let mut wrote = false;
    for (e, mesh) in meshes {
        if !w.resource::<Surfaced>().by_entity.contains_key(&e) {
            // a rest pass needs the mesh loaded (its positions): tried again next frame until it is
            let bounds = if mode == 3 {
                match rest_colours(w, mesh) {
                    Some(b) => b,
                    None => continue,
                }
            } else {
                (Vec3::ZERO, Vec3::ONE)
            };
            let own = w.get::<MeshMaterial3d<StandardMaterial>>(e).and_then(|m| w.resource::<Assets<StandardMaterial>>().get(&m.0).cloned());
            let id = {
                let mut s = w.resource_mut::<Surfaced>();
                s.next_id += 1;
                s.next_id
            };
            if mode == 1 {
                let (row, part) = row_of(w, e);
                let mesh_name = w.get::<Name>(e).map(|n| n.as_str().to_string()).unwrap_or_default();
                w.resource_mut::<Surfaced>().named.insert(id, serde_json::json!({ "row": row, "mesh": mesh_name, "part": part }));
                wrote = true;
            }
            let mut p = SurfaceParams { mode, id, lo: bounds.0.extend(0.0), size: bounds.1.extend(0.0), base_color: Vec4::ONE, rm: Vec4::new(1.0, 0.0, 0.0, 0.0), ..default() };
            let (mut base, mut mr) = (None, None);
            if let Some(m) = &own {
                p.base_color = m.base_color.to_linear().to_vec4();
                p.rm = Vec4::new(m.perceptual_roughness, m.metallic, 0.0, 0.0);
                base = m.base_color_texture.clone();
                mr = m.metallic_roughness_texture.clone();
                if let AlphaMode::Mask(c) = m.alpha_mode {
                    p.flags |= 4;
                    p.alpha_cutoff = c;
                }
            }
            p.flags |= u32::from(base.is_some()) | (u32::from(mr.is_some()) << 1);
            let h = w.resource_mut::<Assets<SurfaceMaterial>>().add(SurfaceMaterial { p, base, mr });
            w.resource_mut::<Surfaced>().by_entity.insert(e, h);
        }
        let h = w.resource::<Surfaced>().by_entity[&e].clone();
        strip(w, e);
        if w.get::<MeshMaterial3d<SurfaceMaterial>>(e).is_none() {
            w.entity_mut(e).insert(MeshMaterial3d(h));
        }
    }
    if wrote {
        if let Some(path) = raea_io_trace::stat_value("RAEA_PASS_IDS") {
            let named = &w.resource::<Surfaced>().named;
            let json = serde_json::json!({ "ids": named.iter().map(|(k, v)| (k.to_string(), v.clone())).collect::<serde_json::Map<_, _>>() });
            if let Err(e) = std::fs::write(&path, serde_json::to_string_pretty(&json).unwrap_or_default()) {
                eprintln!("raea: the id pass's names ({path}): {e}");
            }
        }
    }
}

/// Every MeshMaterial3d<…> on the entity but SurfaceMaterial's taken off, by component name, so an extended or a
/// crate's own material goes too without this crate knowing its type.
fn strip(w: &mut World, e: Entity) {
    let ours = std::any::type_name::<MeshMaterial3d<SurfaceMaterial>>();
    let Ok(infos) = w.inspect_entity(e) else { return };
    let drop: Vec<_> = infos.filter(|(_, c)| { let n = c.name().to_string(); n.contains("MeshMaterial3d<") && n != ours }).map(|(id, _)| id).collect();
    for id in drop {
        w.entity_mut(e).remove_by_id(id);
    }
}

/// The row a mesh belongs to (the nearest entity up its parents that's a row of the scene) by its `name` (or its
/// row's index when it has none), and the mesh's index among the meshes the id pass has met in that row so far.
fn row_of(w: &mut World, e: Entity) -> (String, u32) {
    let mut at = Some(e);
    let mut row = None;
    while let Some(x) = at {
        if w.resource::<FrameRows>().ix.contains_key(&x) {
            row = Some(x);
            break;
        }
        at = w.get::<ChildOf>(x).map(|c| c.parent());
    }
    let name = row.map(|r| {
        let rows = w.resource::<FrameRows>();
        rows.vals(r).and_then(|v| match v.get("name") { Some(raea_core_program::ir::V::S(s)) => Some(s.clone()), _ => None }).unwrap_or_else(|| format!("row{}", rows.ix[&r]))
    });
    let name = name.unwrap_or_else(|| "(no row)".into());
    let part = w.resource::<Surfaced>().named.values().filter(|v| v["row"] == name.as_str()).count() as u32;
    (name, part)
}

/// The mesh's rest positions copied into its vertex colours, once a mesh; its bounds (lowest corner, size). None while
/// it isn't loaded or has no positions.
fn rest_colours(w: &mut World, mesh: AssetId<Mesh>) -> Option<(Vec3, Vec3)> {
    if let Some(b) = w.resource::<Surfaced>().rest.get(&mesh) {
        return Some(*b);
    }
    let mut meshes = w.resource_mut::<Assets<Mesh>>();
    let mut m = meshes.get_mut(mesh)?;
    let Some(VertexAttributeValues::Float32x3(pos)) = m.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
    let (mut lo, mut hi) = (Vec3::splat(f32::MAX), Vec3::splat(f32::MIN));
    let colours: Vec<[f32; 4]> = pos
        .iter()
        .map(|p| {
            let v = Vec3::from(*p);
            lo = lo.min(v);
            hi = hi.max(v);
            [p[0], p[1], p[2], 1.0]
        })
        .collect();
    if colours.is_empty() {
        return None;
    }
    m.insert_attribute(Mesh::ATTRIBUTE_COLOR, colours);
    drop(m);
    drop(meshes);
    let b = (lo, (hi - lo).max(Vec3::splat(1e-6)));
    w.resource_mut::<Surfaced>().rest.insert(mesh, b);
    Some(b)
}
