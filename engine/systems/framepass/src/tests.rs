use super::*;

#[test]
fn the_module_has_what_the_pass_asks_for() {
    let m = module("fn shade(in: FullscreenVertexOutput) -> vec4<f32> { return frame(in.uv); }", &[("k".into(), "f32")], &["pal".into()], Some("frames"), false, false);
    assert!(m.contains("@binding(11) var tex_frames: texture_2d_array<f32>;"));
    assert!(m.contains("fn u_k() -> f32 { return raea_pass.s[0].x; }"));
    assert!(m.contains("@binding(3) var tex_pal") && m.contains("@binding(4) var samp_pal"));
    assert!(!m.contains("fn depth(") && m.contains("return shade(in);"));
    let d = module("@fragment fn f(in: FullscreenVertexOutput) -> @location(0) vec4<f32> { return vec4(depth(in.uv)); }", &[], &[], None, true, false);
    assert!(d.contains("fn depth(") && d.contains("fn normal(") && !d.contains("raea_frame_pass("));
    // what was drawn, in the camera's space and the world's, from the depth and the camera's lens and transform
    assert!(d.contains("fn view_position(uv: vec2<f32>) -> vec3<f32>") && d.contains("raea_pass.world_from_view * vec4<f32>(view_position(uv), 1.0)"));
    assert!(m.contains("lens: vec4<f32>, world_from_view: mat4x4<f32>, s: array<vec4<f32>, 16>") && UNIFORM_BYTES == 16 * (7 + SLOTS as u64));
    // the frame, the depth and the normals are read at the Viewport's uv mapped onto their textures
    assert!(m.contains("textureSampleLevel(raea_frame, raea_frame_sampler, raea_view_uv(clamp(uv, h, 1.0 - h)), 0.0)"));
    assert!(d.contains("(raea_pass.view.zw + (clamp(uv, vec2<f32>(0.0), vec2<f32>(0.99999)) + raea_pass.near.w) * raea_pass.near.yz * raea_pass.view.xy) * vec2<f32>(size)"));
}

#[test]
fn the_depth_is_read_where_the_main_pass_drew_the_frame() {
    assert_eq!(deep(None, Some(UVec2::new(640, 360)), 0.0), Vec3::new(1.0, 1.0, 0.0));
    assert_eq!(deep(Some(UVec2::new(320, 180)), Some(UVec2::new(640, 360)), 0.0), Vec3::new(0.5, 0.5, 0.0));
    // 5% overscan drawn at 1 / 1.1 of the size, filling the Viewport: the frame is its middle, uv 0 at 0.05 / 1.1
    let d = deep(Some(UVec2::new(640, 360)), Some(UVec2::new(640, 360)), 0.05);
    assert!((d.x - 1.0 / 1.1).abs() < 1e-6 && ((0.0 + d.z) * d.x - 0.05 / 1.1).abs() < 1e-6 && ((1.0 + d.z) * d.x - 1.05 / 1.1).abs() < 1e-6);
}

#[test]
fn a_pass_spans_the_cameras_viewport_not_the_tag_row_under_it() {
    // the Engine's 640 x 361 target, its camera's 640 x 360 Viewport at the top: uv 1 is the frame's last row
    let (port, view) = rect(UVec2::ZERO, UVec2::new(640, 360), UVec2::new(640, 361)).unwrap();
    assert_eq!(port, [0.0, 0.0, 640.0, 360.0]);
    assert_eq!(view, Vec4::new(1.0, 360.0 / 361.0, 0.0, 0.0));
    // a Viewport placed in its target: its corner over the target's
    let (_, v) = rect(UVec2::new(100, 50), UVec2::new(200, 100), UVec2::new(400, 200)).unwrap();
    assert_eq!(v, Vec4::new(0.5, 0.5, 0.25, 0.25));
    assert!(rect(UVec2::ZERO, UVec2::ZERO, UVec2::new(640, 361)).is_none());
}

#[test]
fn an_inline_pass_follows_its_uniforms_frame_by_frame() {
    // a render's frames each hand the pass their own values (a camera, a time): they were the first frame's
    let mut i = Inline::new(vec![("k".into(), "f32"), ("eye".into(), "vec3<f32>")]);
    let mut slots = [Vec4::ZERO; SLOTS];
    assert_eq!(i.follow(r#"{"k": 0.5, "eye": [1, 2, 3]}"#, &mut slots), Ok(true));
    assert_eq!((slots[0].x, slots[1]), (0.5, Vec4::new(1.0, 2.0, 3.0, 0.0)));
    // the same values again change nothing; one left out keeps its value
    assert_eq!(i.follow(r#"{"k": 0.5, "eye": [1, 2, 3]}"#, &mut slots), Ok(false));
    assert_eq!(i.follow(r#"{"k": 0.75}"#, &mut slots), Ok(true));
    assert_eq!((slots[0].x, slots[1].z), (0.75, 3.0));
    // its type is its first frame's
    assert!(i.follow(r#"{"k": [1, 2]}"#, &mut slots).is_err());
}

raea_sys_frame::plugin_test!(true, raea_sys_frame::install, install);

#[test]
fn each_pass_is_timed_by_its_own_name() {
    // renderer step 2: a project's passes are timed one by one (raea/pass/NAME), as the built-ins are; one with no
    // name is its slot's and its place among that slot's passes
    let mut world = World::new();
    let cam = world.spawn_empty().id();
    let p = |at, name: &str| Pass { name: name.into(), shader: 0, at, prepass: false, slots: [Vec4::ZERO; SLOTS], textures: vec![], array: None, written: None, inline: None, out: None, reads: vec![], scene: false };
    put(&mut world, cam, ProjectPasses(vec![p(At::AfterMain, ""), p(At::AfterMain, "crease"), p(At::AfterTonemap, ""), p(At::AfterMain, "")])).unwrap();
    let names: Vec<String> = world.get::<FramePasses>(cam).unwrap().0.iter().map(|x| x.name.clone()).collect();
    assert_eq!(names, ["after_main_1", "crease", "after_tonemap_1", "after_main_3"]);
}

#[test]
fn a_target_is_read_only_after_a_pass_writes_it() {
    // renderer step 2, G-b: an AO pass writes "ao" at half size after the main pass; a later pass reads it
    let p = |at, name: &str, out: Option<&str>, reads: &[&str]| Pass {
        name: name.into(),
        shader: 0,
        at,
        prepass: false,
        slots: [Vec4::ZERO; SLOTS],
        textures: vec![],
        array: None,
        written: None,
        inline: None,
        out: out.map(|n| Out { name: n.into(), scale: 0.5, height: 0, format: TextureFormat::R16Float }),
        reads: reads.iter().map(|r| r.to_string()).collect(),
        scene: false,
    };
    // written in a later slot than the reader's, but in the frame it runs first
    assert!(check_targets(&[p(At::AfterTonemap, "apply", None, &["ao"]), p(At::AfterMain, "ao", Some("ao"), &[])]).is_ok());
    let e = check_targets(&[p(At::AfterMain, "apply", None, &["ao"]), p(At::AfterMain, "ao", Some("ao"), &[])]).unwrap_err();
    assert!(e.contains("no pass before it writes"), "{e}");
    let e = check_targets(&[p(At::AfterMain, "a", Some("ao"), &[]), p(At::AfterMain, "b", Some("ao"), &[])]).unwrap_err();
    assert!(e.contains("two passes write"), "{e}");
    assert_eq!(Out::read(&serde_json::json!({"name": "ao", "scale": 0.5, "format": "r16float"})).unwrap(), Out { name: "ao".into(), scale: 0.5, height: 0, format: TextureFormat::R16Float });
    assert_eq!(Out::read(&serde_json::json!({"name": "blur"})).unwrap().format, TextureFormat::Rgba16Float);
    assert!(Out::read(&serde_json::json!({"name": "a b"})).is_err());
    assert!(Out::read(&serde_json::json!({"name": "ao", "scale": 0})).is_err());
    assert!(Out::read(&serde_json::json!({"name": "ao", "format": "r32float"})).is_err());
}

#[test]
fn the_main_passs_ambient_occlusion_is_a_before_main_pass_into_ssaos_texture() {
    // renderer step 2, G-c: a pass before the main pass writes "ambient_occlusion", which the main pass reads as SSAO's
    let p = |at, out: Option<(&str, f32)>| Pass {
        name: "ao".into(),
        shader: 0,
        at,
        prepass: true,
        slots: [Vec4::ZERO; SLOTS],
        textures: vec![],
        array: None,
        written: None,
        inline: None,
        out: out.map(|(n, scale)| Out { name: n.into(), scale, height: 0, format: TextureFormat::R16Float }),
        reads: vec![],
        scene: false,
    };
    assert!(check_targets(&[p(At::BeforeMain, Some((targets::AMBIENT_OCCLUSION, 1.0)))]).is_ok());
    // before the main pass there's no frame to write
    assert!(check_targets(&[p(At::BeforeMain, None)]).unwrap_err().contains("frame isn't drawn"));
    // the ambient occlusion is the camera's size, and before the main pass, or the main pass can't read it
    assert!(check_targets(&[p(At::AfterMain, Some((targets::AMBIENT_OCCLUSION, 1.0)))]).is_err());
    assert!(check_targets(&[p(At::BeforeMain, Some((targets::AMBIENT_OCCLUSION, 0.5)))]).is_err());
    // put: SSAO's texture and shader path on, its compute skipped; taken off again when no pass writes it
    let mut world = World::new();
    let cam = world.spawn_empty().id();
    put(&mut world, cam, ProjectPasses(vec![p(At::BeforeMain, Some((targets::AMBIENT_OCCLUSION, 1.0)))])).unwrap();
    assert!(world.get::<bevy::pbr::ScreenSpaceAmbientOcclusion>(cam).is_some() && world.get::<bevy::pbr::RaeaOwnAmbientOcclusion>(cam).is_some());
    put(&mut world, cam, ProjectPasses(vec![p(At::AfterMain, Some(("blur", 0.5)))])).unwrap();
    assert!(world.get::<bevy::pbr::RaeaOwnAmbientOcclusion>(cam).is_none());
    assert_eq!(At::ALL.map(At::key), ["before_main", "after_main", "before_tonemap", "after_tonemap"]);
}

#[test]
fn the_main_passs_indirect_light_is_a_before_main_pass_any_later_pass_reads() {
    // renderer step 2, G2: a pass before the main pass writes "indirect_light", which the main pass reads as raea GI's
    // screen (the traced preset's screen probes then skip the view); a later pass reads it, written or not
    let p = |name: &str, at, out: Option<(&str, f32, TextureFormat)>, reads: &[&str]| Pass {
        name: name.into(),
        shader: 0,
        at,
        prepass: true,
        slots: [Vec4::ZERO; SLOTS],
        textures: vec![],
        array: None,
        written: None,
        inline: None,
        out: out.map(|(n, scale, format)| Out { name: n.into(), scale, height: 0, format }),
        reads: reads.iter().map(|r| r.to_string()).collect(),
        scene: false,
    };
    let light = |at, scale, format| p("light", at, Some((targets::INDIRECT_LIGHT, scale, format)), &[]);
    assert!(check_targets(&[light(At::BeforeMain, 1.0, TextureFormat::Rgba16Float)]).is_ok());
    // the camera's size, in rgba16float, before the main pass: as the main pass reads it
    for bad in [light(At::AfterMain, 1.0, TextureFormat::Rgba16Float), light(At::BeforeMain, 0.5, TextureFormat::Rgba16Float), light(At::BeforeMain, 1.0, TextureFormat::R16Float)] {
        assert!(check_targets(&[bad]).unwrap_err().contains("the main pass's indirect light"));
    }
    // after the main pass it's there unwritten (the traced preset's, else zeros); before it, only once a pass wrote it
    let show = |at| p("show", at, None, &[targets::INDIRECT_LIGHT]);
    assert!(check_targets(&[show(At::AfterMain)]).is_ok() && check_targets(&[show(At::BeforeTonemap)]).is_ok());
    let early = p("early", At::BeforeMain, Some(("mine", 1.0, TextureFormat::Rgba16Float)), &[targets::INDIRECT_LIGHT]);
    assert!(check_targets(std::slice::from_ref(&early)).is_err());
    assert!(check_targets(&[light(At::BeforeMain, 1.0, TextureFormat::Rgba16Float), early]).is_ok());
    // a preset's pass writing it stays though nothing reads it, unless the project writes its own
    let preset = vec![p("preset_light", At::BeforeMain, Some((targets::INDIRECT_LIGHT, 1.0, TextureFormat::Rgba16Float)), &[])];
    assert_eq!(targets::yield_to(preset.clone(), &[]).len(), 1);
    assert!(targets::yield_to(preset, &[light(At::BeforeMain, 1.0, TextureFormat::Rgba16Float)]).is_empty());
    let passes = FramePasses(vec![light(At::BeforeMain, 1.0, TextureFormat::Rgba16Float)]);
    assert!(passes.writes(targets::INDIRECT_LIGHT) && !passes.writes(targets::AMBIENT_OCCLUSION));
}

#[test]
fn the_presets_ambient_occlusion_is_raeas_passes_and_a_projects_own_replaces_it() {
    // renderer step 2, G-d: the realistic preset's "ssao" is two frame passes, drawn before the project's
    let mut world = World::new();
    world.init_resource::<Assets<bevy::shader::Shader>>();
    let ao = builtin::ambient_occlusion(&mut world);
    assert_eq!(ao.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["ssao", "ssao_denoise"]);
    assert!(ao.iter().all(|p| p.at == At::BeforeMain && p.prepass));
    assert_eq!(ao[0].out, Some(Out { name: "ao_raw".into(), scale: 0.5, height: 0, format: TextureFormat::R16Float }));
    assert_eq!(ao[1].reads, ["ao_raw"]);
    let cam = world.spawn_empty().id();
    put(&mut world, cam, PresetPasses(ao.clone())).unwrap();
    assert!(world.get::<bevy::pbr::RaeaOwnAmbientOcclusion>(cam).is_some() && world.get::<bevy::pbr::ScreenSpaceAmbientOcclusion>(cam).is_some());
    // the project's passes after the preset's
    let mut grade = ao[0].clone();
    grade.name = String::new();
    grade.at = At::AfterTonemap;
    grade.out = None;
    grade.prepass = false;
    put(&mut world, cam, ProjectPasses(vec![grade])).unwrap();
    let names = |w: &World| w.get::<FramePasses>(cam).unwrap().0.iter().map(|p| p.name.clone()).collect::<Vec<_>>();
    assert_eq!(names(&world), ["ssao", "ssao_denoise", "after_tonemap_1"]);
    // a project's own ambient occlusion in the preset's place: both of the preset's passes go (ao_raw then unread)
    let mut own = ao[1].clone();
    own.name = "mine".into();
    own.reads = vec![];
    put(&mut world, cam, ProjectPasses(vec![own])).unwrap();
    assert_eq!(names(&world), ["mine"]);
    // the preset and the project's passes off: SSAO, put on only to carry the texture, goes with the marker
    put(&mut world, cam, ProjectPasses(vec![])).unwrap();
    put(&mut world, cam, PresetPasses(vec![])).unwrap();
    assert!(world.get::<bevy::pbr::RaeaOwnAmbientOcclusion>(cam).is_none() && world.get::<bevy::pbr::ScreenSpaceAmbientOcclusion>(cam).is_none());
}

#[test]
fn the_presets_bloom_is_bevys_natural_bloom_as_raeas_passes() {
    // renderer step 2, G-d: eight levels down from half size, seven up, the last into the frame before the tone curve
    let mut world = World::new();
    world.init_resource::<Assets<bevy::shader::Shader>>();
    let bloom = builtin::bloom(&mut world);
    let n = builtin::BLOOM_LEVELS;
    assert_eq!(bloom.len(), 2 * n);
    assert!(bloom.iter().all(|p| p.at == At::BeforeTonemap && !p.prepass && builtin::part(&p.name) == Some("bloom")));
    // Bevy's level sizes: 512 px tall, halved down to 4, whatever the frame's size
    assert_eq!(bloom[0].out.as_ref().map(|o| (o.name.as_str(), o.height)), Some(("bloom_0", 512)));
    assert_eq!(bloom[n - 1].out.as_ref().map(|o| (o.name.as_str(), o.height)), Some(("bloom_7", 4)));
    assert!(Out::read(&serde_json::json!({"name": "b", "scale": 0.5, "height": 64})).is_err());
    // the first upsample reads the level above the smallest (high) and the smallest (low); the last writes the frame
    assert_eq!(bloom[n].reads, ["bloom_6", "bloom_7"]);
    assert_eq!(bloom[2 * n - 1].reads, ["bloom_up_0"]);
    assert!(bloom[2 * n - 1].out.is_none());
    // Bevy's NATURAL blend constants: 0.15 plus the low-frequency boost, which grows toward the smallest level
    assert!((builtin::bloom_blend(0.0, 7.0) - 0.15).abs() < 1e-6);
    assert!(builtin::bloom_blend(7.0, 7.0) > builtin::bloom_blend(3.0, 7.0));
    assert_eq!(builtin::part("ssao_denoise"), Some("ssao"));
    assert_eq!(builtin::part("crease"), None);
    let cam = world.spawn_empty().id();
    let mut all = builtin::ambient_occlusion(&mut world);
    all.extend(bloom);
    put(&mut world, cam, PresetPasses(all.clone())).unwrap();
    // each pass's module, for a WGSL check (shown with --nocapture)
    let shaders = world.resource::<Assets<bevy::shader::Shader>>();
    for p in &all {
        let s = shaders.get(bevy::asset::AssetId::Uuid { uuid: bevy::asset::uuid::Uuid::from_u128(p.shader) }).unwrap();
        println!("@@module {}\n{}\n@@end", p.name, s.source.as_str());
    }
}


#[test]
fn a_scene_pass_imports_first_and_takes_group_2() {
    let src = "import raea_sys_rt::cache::{hash, LIFE};\nfn shade(in: FullscreenVertexOutput) -> vec4<f32> { return vec4(f32(hash(1u)), u_frame(), 0.0, 1.0); }\n";
    let m = module(src, &[("frame".into(), "f32")], &[], None, true, true);
    if let Ok(path) = std::env::var("RAEA_FRAMEPASS_MODULE_OUT") {
        std::fs::write(path, &m).unwrap();
    }
    assert!(m.starts_with("import raea_sys_rt::cache::{hash, LIFE};\n"), "{m}");
    assert_eq!(m.matches("import raea_sys_rt").count(), 1);
    assert!(!m.contains("@group(0)") && m.contains("@group(2) @binding(13) var raea_depth"), "{m}");
    let plain = module(src, &[], &[], None, false, false);
    assert!(plain.contains("@group(0) @binding(0) var raea_frame") && !plain.contains("@group(2)"));
}
