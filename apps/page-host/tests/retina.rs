//! The page the host shows is painted at the image target's scale (page.rs size), and laid out at the window's size in
//! points.
use bevy::camera::{NormalizedRenderTarget, RenderTarget};
use bevy::ecs::system::RunSystemOnce;
use bevy::prelude::*;
use bevy::window::{PrimaryWindow, WindowRef, WindowResolution};
use raea_page_host::inject::Target;
use raea_page_host::page::{self, HostPage};
use raea_sys_page::Page;

fn app(scale: f32) -> (App, Entity) {
    let mut app = App::new();
    app.add_plugins(MinimalPlugins);
    let window = app.world_mut().spawn((Window { resolution: WindowResolution::new((1440.0 * scale) as u32, (900.0 * scale) as u32).with_scale_factor_override(scale), ..default() }, PrimaryWindow)).id();
    let norm: NormalizedRenderTarget = RenderTarget::Window(WindowRef::Primary).normalize(Some(window)).unwrap();
    app.world_mut().insert_resource(Target { image: Handle::default(), norm, scale: 1.0 });
    let page = app.world_mut().spawn(Page { size: UVec2::new(400, 300), scale: 1.0 }).id();
    app.world_mut().insert_resource(HostPage(page));
    (app, page)
}

#[test]
fn the_page_keeps_the_images_scale() {
    let (mut app, page) = app(2.0);
    app.world_mut().run_system_once(page::size).unwrap();
    let p = *app.world().get::<Page>(page).unwrap();
    assert_eq!((p.size, p.scale), (UVec2::new(1440, 900), 1.0));
}
