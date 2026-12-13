mod extract;
mod node;
mod prepare;
// <Pathtracer>'s samples and media (raea's, beside the tracer)
mod settings;
pub use settings::*;

use crate::scene::RaytracingSceneBindings;
use bevy::app::{App, Plugin};
use bevy::asset::embedded_asset;
use bevy::camera::Hdr;
use bevy::core_pipeline::{
    schedule::{Core3d, Core3dSystems},
    tonemapping::tonemapping,
};
use bevy::ecs::{component::Component, reflect::ReflectComponent, schedule::IntoScheduleConfigs};
use bevy::reflect::{std_traits::ReflectDefault, Reflect};
use bevy::render::{
    init_gpu_resource, renderer::RenderDevice, ExtractSchedule, Render, RenderApp, RenderStartup,
    RenderSystems,
};
use extract::extract_pathtracer;
use node::{init_pathtracer_pipelines, pathtracer};
use prepare::prepare_pathtracer_accumulation_texture;
use bevy::log::warn;

/// Non-realtime pathtracing.
///
/// This plugin is meant to generate reference screenshots to compare against,
/// and is not intended to be used by games.
pub struct PathtracingPlugin;

impl Plugin for PathtracingPlugin {
    fn build(&self, app: &mut App) {
        embedded_asset!(app, "pathtracer.wesl");
        bevy::shader::load_shader_library!(app, "media.wesl");
    }

    fn finish(&self, app: &mut App) {
        let render_app = app.sub_app_mut(RenderApp);

        let render_device = render_app.world().resource::<RenderDevice>();
        let features = render_device.features();
        let needed = crate::scene::needed_wgpu_features(render_device);
        if !features.contains(needed) {
            warn!(
                "PathtracingPlugin not loaded. GPU lacks support for required features: {:?}.",
                needed.difference(features)
            );
            return;
        }

        render_app
            .init_resource::<PathtracerMedia>()
            .init_resource::<PathtracerLamps>()
            .add_systems(
                RenderStartup,
                init_pathtracer_pipelines.after(init_gpu_resource::<RaytracingSceneBindings>),
            )
            .add_systems(ExtractSchedule, extract_pathtracer)
            .add_systems(
                Render,
                (prepare_pathtracer_accumulation_texture, prepare_lamps).in_set(RenderSystems::PrepareResources),
            )
            .add_systems(
                Core3d,
                pathtracer
                    .after(Core3dSystems::MainPass)
                    .before(tonemapping),
            );
    }
}

/// raea: the participating media the path tracer walks (media.wesl): raea_sys_fog's froxel.rs puts its fog volumes'
/// buffer here each frame (froxel_volume.wesl's `Volume`). None: the tracer walks a single empty volume.
#[derive(bevy::ecs::resource::Resource, Default)]
pub struct PathtracerMedia(pub Option<bevy::render::render_resource::Buffer>);

/// raea (PT4): the point and spot lights the path tracer samples (pathtracer.wesl `sample_lamp`, lamps.wesl), this
/// frame's, from what Bevy extracted. None: the scene has none, and the tracer reads one lamp of no light.
#[derive(bevy::ecs::resource::Resource, Default)]
pub struct PathtracerLamps(pub Option<bevy::render::render_resource::Buffer>);

fn prepare_lamps(
    lights: bevy::ecs::system::Query<&bevy::pbr::ExtractedPointLight>,
    device: bevy::ecs::system::Res<bevy::render::renderer::RenderDevice>,
    queue: bevy::ecs::system::Res<bevy::render::renderer::RenderQueue>,
    mut lamps: bevy::ecs::system::ResMut<PathtracerLamps>,
) {
    let all: Vec<crate::lamps::Lamp> = lights.iter().filter_map(crate::lamps::of_extracted).collect();
    if all.is_empty() {
        lamps.0 = None;
        return;
    }
    let mut buffer = bevy::render::render_resource::StorageBuffer::from(all);
    buffer.write_buffer(&device, &queue);
    lamps.0 = buffer.buffer().cloned();
}

#[derive(Component, Reflect, Default, Clone)]
#[reflect(Component, Default, Clone)]
#[require(Hdr)]
pub struct Pathtracer {
    pub reset: bool,
}
