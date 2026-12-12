mod binder;
mod blas;
mod extract;
mod types;

use bevy::asset::embedded_asset;
use bevy::shader::load_shader_library;
pub use binder::{prepare_raytracing_scene_resources, UNLIT};
pub use binder::{RaytracingSceneBindings, RaytracingSceneNeedsPreviousFrameData};
// raea: EnvironmentSun, a panorama's sun sampled as a light
pub use types::{EnvironmentSun, RaytracingMesh3d, SkyPortals, MAX_SKY_PORTALS};


use bevy::app::{App, Plugin};
use bevy::ecs::schedule::IntoScheduleConfigs;
use bevy::render::{
    mesh::{
        allocator::{allocate_and_free_meshes, MeshAllocatorSettings},
        RenderMesh,
    },
    render_asset::prepare_assets,
    render_resource::{update_sparse_buffers, BufferUsages},
    renderer::{RenderDevice, RenderGraph, RenderGraphSystems},
    ExtractSchedule, GpuResourceAppExt, Render, RenderApp, RenderSystems,
};
use binder::{
    build_raytracing_tlas, prepare_raytracing_scene_bind_group, prepare_soft_scene, TlasInstanceSetupPipeline,
};
use blas::{compact_raytracing_blas, delete_raytracing_blas, prepare_raytracing_blas, track_soft_meshes, BlasManager};
use extract::{
    extract_raytracing_environment_map_light, extract_raytracing_material_assets,
    extract_raytracing_scene_meshes_and_materials, extract_raytracing_scene_structural,
    extract_raytracing_scene_transforms, ExtractedEnvironmentMapLight, StandardMaterialAssets,
};
use bevy::log::warn;

/// [`WgpuFeatures`] the scene and the path tracer need (Solari's set).
/// The features this device needs for the scene: ray queries only when the hardware traces it (bvh::soft)
pub fn needed_wgpu_features(device: &RenderDevice) -> bevy::render::settings::WgpuFeatures {
    let all = required_wgpu_features();
    if crate::bvh::soft(device) { all - bevy::render::settings::WgpuFeatures::EXPERIMENTAL_RAY_QUERY } else { all }
}

pub fn required_wgpu_features() -> bevy::render::settings::WgpuFeatures {
    use bevy::render::settings::WgpuFeatures;
    WgpuFeatures::EXPERIMENTAL_RAY_QUERY
        | WgpuFeatures::BUFFER_BINDING_ARRAY
        | WgpuFeatures::TEXTURE_BINDING_ARRAY
        | WgpuFeatures::SAMPLED_TEXTURE_AND_STORAGE_BUFFER_ARRAY_NON_UNIFORM_INDEXING
        | WgpuFeatures::PARTIALLY_BOUND_BINDING_ARRAY
}

/// Creates acceleration structures and binding arrays of resources for raytracing.
pub struct RaytracingScenePlugin;

impl Plugin for RaytracingScenePlugin {
    fn build(&self, app: &mut App) {
        load_shader_library!(app, "brdf.wesl");
        load_shader_library!(app, "bindings.wesl");
        load_shader_library!(app, "sampling.wesl");
        load_shader_library!(app, "rays.wesl");
        crate::trace_library(app);
        embedded_asset!(app, "binder/setup_tlas_instances.wesl");
    }

    fn finish(&self, app: &mut App) {
        let render_device = app.sub_app(RenderApp).world().resource::<RenderDevice>();
        let features = render_device.features();
        let needed = needed_wgpu_features(render_device);
        if !features.contains(needed) {
            warn!(
                "RaytracingScenePlugin not loaded. GPU lacks support for required features: {:?}.",
                needed.difference(features)
            );
            return;
        }
        // raea (PT2): traced in the shaders, the scene is raea's own (rt's instances and mesh trees), its upper tree
        // over this binder's slots (binder/soft.rs); no BLAS or TLAS is built
        let soft = crate::bvh::soft(render_device);
        if soft {
            crate::install(app);
        }
        let render_app = app.sub_app_mut(RenderApp);

        render_app
            .world_mut()
            .resource_mut::<MeshAllocatorSettings>()
            .extra_buffer_usages |= BufferUsages::BLAS_INPUT | BufferUsages::STORAGE;

        render_app
            .init_resource::<ExtractedEnvironmentMapLight>()
            .init_gpu_resource::<BlasManager>()
            .init_gpu_resource::<StandardMaterialAssets>()
            .init_gpu_resource::<RaytracingSceneBindings>()
            .add_systems(
                ExtractSchedule,
                (
                    extract_raytracing_scene_structural,
                    extract_raytracing_scene_transforms,
                    extract_raytracing_scene_meshes_and_materials,
                    extract_raytracing_material_assets,
                    extract_raytracing_environment_map_light,
                ),
            )
            .add_systems(
                Render,
                (
                    prepare_raytracing_scene_resources.in_set(RenderSystems::PrepareResources),
                    prepare_raytracing_scene_bind_group.in_set(RenderSystems::PrepareBindGroups),
                ),
            );
        if soft {
            render_app.add_systems(
                Render,
                track_soft_meshes.in_set(RenderSystems::PrepareAssets).before(prepare_assets::<RenderMesh>).after(allocate_and_free_meshes),
            );
            render_app.add_systems(
                Render,
                prepare_soft_scene
                    .in_set(RenderSystems::PrepareResources)
                    .after(prepare_raytracing_scene_resources)
                    .after(crate::bvh::build),
            );
            return;
        }
        render_app
            .init_gpu_resource::<TlasInstanceSetupPipeline>()
            .add_systems(
                Render,
                (
                    prepare_raytracing_blas
                        .in_set(RenderSystems::PrepareAssets)
                        .before(prepare_assets::<RenderMesh>)
                        .after(allocate_and_free_meshes),
                    compact_raytracing_blas
                        .in_set(RenderSystems::PrepareAssets)
                        .after(prepare_raytracing_blas),
                ),
            )
            .add_systems(
                RenderGraph,
                (
                    build_raytracing_tlas
                        .after(update_sparse_buffers)
                        .in_set(RenderGraphSystems::Begin),
                    delete_raytracing_blas.in_set(RenderGraphSystems::Finish),
                ),
            );
    }
}
