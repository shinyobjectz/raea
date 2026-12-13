//! The one test app for a brick's plugin: MinimalPlugins, what the plugin reads that Bevy or another brick owns, then the
//! plugin, ambiguity detection on in every schedule. Two systems touching the same data in no fixed order fail it when
//! either is raea's; a pair of two `bevy_` crates' systems (Bevy's, or a vendored one's, broken.tsv) is theirs to order.

use bevy::app::{Plugins, SubApps};
use bevy::ecs::schedule::{LogLevel, ScheduleBuildSettings, ScheduleLabel, Schedules};
use bevy::prelude::*;
use bevy::render::{extract_plugin::ExtractPlugin, renderer::RenderGraph, MainWorld, Render, RenderApp, RenderStartup, RenderSystems};

/// Builds the app for `plugin` and runs three updates. `needs` adds what the plugin reads and doesn't own. With
/// `render`, the assets render bricks read come first, and after `needs` a render world stands in for Bevy's: its
/// schedules and no GPU, so only the plugin's render systems are in it. It never runs; its schedules are built at the end.
pub fn plugin_app<M>(render: bool, needs: impl FnOnce(&mut App), plugin: impl Plugins<M>) {
    let mut app = App::new();
    app.add_plugins(MinimalPlugins);
    if render {
        app.add_plugins(AssetPlugin::default()).init_asset::<bevy::shader::Shader>().init_asset::<Mesh>().init_asset::<Image>();
        app.init_asset::<StandardMaterial>().init_asset::<bevy::render::storage::ShaderBuffer>();
    }
    needs(&mut app);
    if render {
        let marks = (RenderSystems::ExtractCommands.intern(), RenderSystems::PostCleanup.intern());
        app.add_plugins(ExtractPlugin::<RenderApp>::new(|_, _| {}, Render::base_schedule, Render.intern(), marks.0, marks.1));
        let server = app.world().resource::<AssetServer>().clone();
        let r = app.sub_app_mut(RenderApp);
        r.add_schedule(RenderGraph::base_schedule()).init_schedule(RenderStartup).insert_resource(server).insert_resource(MainWorld::default());
        // as Bevy's render world declares it: TextureCache hands each caller a texture of its own, in any order
        r.allow_ambiguous_resource::<bevy::render::texture::TextureCache>();
    }
    app.add_plugins(plugin);
    app.finish();
    app.cleanup();
    // Warn, not Error: Error fails on Bevy's own pairs too, so build_all fails on raea's itself
    let warn = ScheduleBuildSettings { ambiguity_detection: LogLevel::Warn, use_shortnames: false, ..default() };
    let SubApps { main, sub_apps } = app.sub_apps_mut();
    main.configure_schedules(warn.clone());
    for sub in sub_apps.values_mut() {
        sub.configure_schedules(warn.clone());
        sub.take_extract();
    }
    for _ in 0..3 {
        app.update();
    }
    let SubApps { main, sub_apps } = app.sub_apps_mut();
    sub_apps.values_mut().chain([main]).for_each(|sub| build_all(sub.world_mut()));
}

/// A brick's test that its plugin runs with no ambiguity of raea's, named plugin_runs_unambiguous: plugin_app's arguments.
#[macro_export]
macro_rules! plugin_test {
    ($($arg:expr),+ $(,)?) => {
        #[test]
        fn plugin_runs_unambiguous() {
            $crate::test_app::plugin_app($($arg),+);
        }
    };
}

/// Builds each schedule in `world` that hasn't been, and panics on any ambiguous pair with a system of raea's in it.
fn build_all(world: &mut World) {
    let labels: Vec<_> = world.resource::<Schedules>().iter().map(|(_, schedule)| schedule.label()).collect();
    for label in labels {
        world.schedule_scope(label, |world, schedule| {
            if let Err(e) = schedule.initialize(world) {
                panic!("schedule {label:?}: {}", e.to_string(schedule.graph(), world));
            }
            // the built schedule holds the systems now, not its graph, so their names are read from it
            let names: std::collections::HashMap<_, _> = schedule.systems().expect("built").map(|(k, s)| (k, s.name())).collect();
            let comps = world.components();
            let ours: Vec<_> = (schedule.graph().conflicting_systems().iter())
                .filter(|(a, b, _)| !(names[a].starts_with("bevy_") && names[b].starts_with("bevy_")))
                .map(|(a, b, on)| (&names[a], &names[b], on.iter().map(|&c| comps.get_name(c)).collect::<Vec<_>>()))
                .map(|(a, b, on)| format!("  {a}\n  and {b}\n    conflict on {on:?}"))
                .collect();
            assert!(ours.is_empty(), "schedule {label:?}: systems with conflicting data access in no fixed order:\n{}", ours.join("\n"));
        });
    }
}

#[cfg(test)]
mod tests {
    use bevy::prelude::*;

    #[derive(Resource, Default)]
    struct N(u32);

    #[test]
    #[should_panic(expected = "conflicting data access in no fixed order")]
    fn an_ambiguity_fails() {
        let plugin = |app: &mut App| {
            app.init_resource::<N>().add_systems(Update, (|mut n: ResMut<N>| n.0 += 1, |mut n: ResMut<N>| n.0 *= 2));
        };
        super::plugin_app(false, |_| {}, plugin);
    }
}
