//! The compute pipeline that writes each TLAS slot's transform and BLAS address (setup_tlas_instances.wesl), split
//! from tlas.rs.
use bevy::asset::load_embedded_asset;
use bevy::ecs::{
    resource::Resource,
    world::{FromWorld, World},
};
use bevy::render::render_resource::{
    binding_types::{storage_buffer_read_only_sized, storage_buffer_sized},
    BindGroupLayoutDescriptor, BindGroupLayoutEntries, CachedComputePipelineId, ComputePipelineDescriptor,
    PipelineCache, ShaderStages,
};
use bevy::render::renderer::RenderDevice;
use bevy::utils::default;

use super::tlas_build;

/// Compute pipeline that writes per-slot transforms and BLAS addresses into TLAS descriptors.
#[derive(Resource)]
pub struct TlasInstanceSetupPipeline {
    pub layout: BindGroupLayoutDescriptor,
    pub id: Option<CachedComputePipelineId>,
}

impl FromWorld for TlasInstanceSetupPipeline {
    fn from_world(world: &mut World) -> Self {
        let layout = BindGroupLayoutDescriptor::new(
            "tlas_instance_setup_bind_group_layout",
            &BindGroupLayoutEntries::sequential(
                ShaderStages::COMPUTE,
                (
                    storage_buffer_read_only_sized(false, None),
                    storage_buffer_read_only_sized(false, None),
                    storage_buffer_sized(false, None),
                    // raea: each slot's instance mask (instances.rs MASK_*)
                    storage_buffer_read_only_sized(false, None),
                ),
            ),
        );

        if tlas_build::resolve(world.resource::<RenderDevice>()).is_none() {
            return Self { layout, id: None };
        }

        let shader = load_embedded_asset!(world, "setup_tlas_instances.wesl");
        let id =
            world
                .resource::<PipelineCache>()
                .queue_compute_pipeline(ComputePipelineDescriptor {
                    label: Some("tlas_instance_setup_pipeline".into()),
                    layout: vec![layout.clone()],
                    shader,
                    entry_point: Some("setup_tlas_instances".into()),
                    ..default()
                });

        Self {
            layout,
            id: Some(id),
        }
    }
}

