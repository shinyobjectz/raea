use raea_sys_lighttrace::*;
use crate::texels::tests::{cuboid, glb, set};
use crate::texels::{request, starts, texels};
use parry3d::glamx::Vec3;

fn world(mesh: &parry3d::shape::TriMesh, surfaces: &[Surface]) -> (Vec<[f32; 3]>, Vec<[u32; 3]>, Vec<Surface>) {
    (mesh.vertices().iter().map(|v| v.to_array()).collect(), mesh.indices().to_vec(), surfaces.to_vec())
}

/// The light on t's texels, each triangle's surface given by its centroid.
fn run(t: &crate::texels::Texels, surface: impl Fn([f32; 3]) -> Surface, s: &Settings) -> Vec<[f32; 3]> {
    let v = t.mesh.vertices();
    let surfaces: Vec<Surface> = t.mesh.indices().iter().map(|i| surface(std::array::from_fn(|k| i.iter().map(|&j| v[j as usize][k]).sum::<f32>() / 3.0))).collect();
    let (p, i, s2) = world(&t.mesh, &surfaces);
    let normal: Vec<[f32; 3]> = t.layout.texels.iter().map(|x| x.n).collect();
    let starts = Starts { origin: &t.origin, normal: &normal, sides: &t.sides, open: &t.open, offset: t.offset };
    trace(&World { positions: &p, triangles: &i, surfaces: &s2, uvs: &[], textures: &[] }, &starts, s, &mut |_, _| {}).unwrap()
}

/// A white set under a white sky: whatever bounces, every texel's light is the sky's (a white furnace). The block sunk
/// in the slab and the box set by its node make real concave corners; paths there bounce until they find the sky.
#[test]
fn a_white_furnace_is_the_sky_at_every_texel() {
    let t = texels(&set(), &request(8.0, 1024)).unwrap();
    let s = Settings { samples: 64, bounces: 64, per_pass: 16, sky: Sky::even([1.0; 3]), ..Settings::default() };
    let light = run(&t, |_| Surface { albedo: [1.0; 3], emission: [0.0; 3], texture: None }, &s);
    let open: Vec<[f32; 3]> = light.iter().zip(&t.inside()).filter(|(_, i)| !**i).map(|(l, _)| *l).collect();
    let off = open.iter().filter(|l| l.iter().any(|c| (c - 1.0).abs() > 0.01)).count();
    println!("furnace: {off} of {} off by more than 1%", open.len());
    let worst = open.iter().flatten().fold(0.0f32, |m, c| m.max((c - 1.0).abs()));
    println!("furnace: worst {worst}, mean {}", open.iter().map(|l| l[0]).sum::<f32>() / open.len() as f32);
    assert!(open.len() > 500 && off == 0, "{off} of {} texels more than 1% off the sky, worst {worst}", open.len());
}

/// A black wall 40 m long and 2 m high on a black floor under a white sky: the floor's light at a distance d from its
/// foot is what the sky leaves, 1/2 (1 + d / sqrt(d^2 + h^2)) (an endless wall's form factor), which only cosine-weighted
/// rays give.
#[test]
fn a_walls_shadow_on_the_floor_is_its_form_factor() {
    let set = glb(&[(cuboid([0.0, -0.1, -20.0], [6.0, 0.0, 20.0]), [0.0; 3]), (cuboid([-0.2, -0.1, -20.0], [0.0, 2.0, 20.0]), [0.0; 3])]);
    let t = texels(&set, &request(4.0, 1024)).unwrap();
    let light = run(&t, |_| Surface { albedo: [0.0; 3], emission: [0.0; 3], texture: None }, &Settings { samples: 512, ..Settings::default() });
    for d in [0.5f32, 1.0, 2.0, 4.0] {
        let v: Vec<(f32, f32)> = t.layout.texels.iter().zip(&light).filter(|(x, _)| x.p[1].abs() < 1e-3 && x.n[1] > 0.9 && x.p[2].abs() < 4.0 && (x.p[0] - d).abs() < 0.13).map(|(x, l)| (0.5 * (1.0 + x.p[0] / (x.p[0] * x.p[0] + 4.0).sqrt()), l[0])).collect();
        let (want, got) = v.iter().fold((0.0, 0.0), |(a, b), (w, g)| (a + w / v.len() as f32, b + g / v.len() as f32));
        println!("wall: d {d} m: {got:.4} for {want:.4} over {} texels", v.len());
        assert!(v.len() > 20 && (got - want).abs() < 0.01, "{d} m from the wall the floor gets {got}, not {want}");
    }
}

/// A closed box glowing 1 all round with an albedo of a half: every point inside gets 1 + 1/2 + 1/4 ... = 2.
#[test]
fn a_glowing_box_adds_up_its_bounces() {
    let inward = cuboid([-1.0; 3], [1.0; 3]).into_iter().map(|[a, b, c]| [a, c, b]).collect();
    let t = texels(&glb(&[(inward, [0.0; 3])]), &request(8.0, 1024)).unwrap();
    let light = run(&t, |_| Surface { albedo: [0.5; 3], emission: [1.0; 3], texture: None }, &Settings { samples: 64, bounces: 64, per_pass: 16, sky: Sky::even([0.0; 3]), ..Settings::default() });
    let mean = light.iter().zip(&t.inside()).filter(|(_, i)| !**i).map(|(l, _)| l[0]).sum::<f32>() / t.inside().iter().filter(|i| !**i).count() as f32;
    println!("box: {mean:.4} for 2, {} of {} texels marked inside", t.inside().iter().filter(|i| **i).count(), t.inside().len());
    assert!((mean - 2.0).abs() < 0.01, "the glowing box's light is {mean}, not 2");
}

/// A white floor beside a red wall: the floor near the wall gets redder than the floor far from it.
#[test]
fn a_red_wall_bleeds_onto_the_floor() {
    let floor = cuboid([-1.0, -0.1, -2.0], [1.0, 0.0, 2.0]);
    let wall = cuboid([-1.0, 0.0, -2.0], [-0.9, 2.0, 2.0]);
    let t = texels(&glb(&[(floor, [0.0; 3]), (wall, [0.0; 3])]), &request(16.0, 1024)).unwrap();
    let red = |c: [f32; 3]| Surface { albedo: if c[1] > 0.5 { [0.9, 0.0, 0.0] } else { [0.9; 3] }, emission: [0.0; 3], texture: None };
    let light = run(&t, red, &Settings { samples: 128, bounces: 4, per_pass: 32, sky: Sky::even([1.0; 3]), ..Settings::default() });
    // floor top texels near the wall (x -0.9..-0.7) and far (x > 0.6)
    let mean = |near: bool| {
        let v: Vec<f32> = t.layout.texels.iter().zip(&light).zip(&t.inside()).filter(|((x, _), i)| !**i && x.p[1].abs() < 1e-3 && x.n[1] > 0.9 && if near { x.p[0] < -0.7 } else { x.p[0] > 0.6 }).map(|((_, l), _)| l[1] / l[0]).collect();
        v.iter().sum::<f32>() / v.len() as f32
    };
    let (near, far) = (mean(true), mean(false));
    assert!(near < far * 0.97, "green over red near the red wall {near}, far from it {far}");
}

#[test]
fn the_same_bake_gives_the_same_bytes() {
    let t = texels(&set(), &request(8.0, 1024)).unwrap();
    let s = Settings { samples: 16, per_pass: 8, ..Settings::default() };
    let surf = |c: [f32; 3]| Surface { albedo: [0.5 + 0.1 * c[0].abs().fract(); 3], emission: [0.0; 3], texture: None };
    let (a, b) = (run(&t, surf, &s), run(&t, surf, &s));
    assert!(a.iter().any(|l| l[0] > 0.1), "no light at all");
    assert_eq!(a, b);
}

#[test]
fn mismatched_inputs_are_refused() {
    let starts = Starts { origin: &[[0.0; 3]], normal: &[], sides: &[], open: &[], offset: 1e-4 };
    assert!(trace(&World { positions: &[], triangles: &[], surfaces: &[], uvs: &[], textures: &[] }, &starts, &Settings::default(), &mut |_, _| {}).is_err());
}

/// A floor, and something on it: the light on a texel 0.4 m a side whose centre is 0.1 m under its edge at x = 0, by
/// its starts, and which of them are open.
fn half_covered(on_it: &[crate::texels::tests::Tri], samples_at_centre: bool) -> (f32, u32) {
    let floor = [[-40.0, 0.0, -40.0], [-40.0, 0.0, 80.0], [80.0, 0.0, -40.0]];
    let mesh = parry3d::shape::TriMesh::new(std::iter::once(floor).chain(on_it.iter().copied()).flatten().map(Vec3::from).collect(), (0..on_it.len() as u32 + 1).map(|k| [3 * k, 3 * k + 1, 3 * k + 2]).collect()).unwrap();
    let sides = [[0.4, 0.0, 0.0], [0.0, 0.0, 0.4]];
    let (origin, open) = starts(&mesh, floor.map(Vec3::from), Vec3::new(0.1, 0.0, 0.0), Vec3::Y, sides.map(Vec3::from), 1e-4, 7, false);
    let (p, i, s) = world(&mesh, &vec![Surface::default(); mesh.indices().len()]);
    let st = Starts { origin: &[origin], normal: &[[0.0, 1.0, 0.0]], sides: &[sides], open: &[if samples_at_centre { CENTRE } else { open }], offset: 1e-4 };
    let l = trace(&World { positions: &p, triangles: &i, surfaces: &s, uvs: &[], textures: &[] }, &st, &Settings { samples: 4096, ..Settings::default() }, &mut |_, _| {}).unwrap();
    (l[0][0], open)
}

/// A texel with a sheet 0.2 mm over three quarters of it (a stack's ledge): a quarter of the sky, as Cycles' jittered
/// samples see, where its centre alone sees nothing.
#[test]
fn a_texel_under_a_sheets_edge_sees_the_part_that_is_open() {
    let sheet = cuboid([0.0, 0.0002, -10.0], [10.0, 0.0052, 10.0]);
    let (centre, _) = half_covered(&sheet, true);
    let (over, open) = half_covered(&sheet, false);
    println!("ledge: centre {centre:.4}, over the texel {over:.4} for 0.249, open {open:#x}");
    assert!(centre < 0.01 && (over - 0.249).abs() < 0.01 && open == 0xffff, "{centre} {over} {open:#x}");
}

/// A texel three quarters inside a block sunk in the floor: only its open quarter counts, not that quarter averaged with
/// the dark inside.
#[test]
fn a_texel_half_buried_is_lit_by_its_open_part() {
    let block = cuboid([0.0, -1.0, -10.0], [10.0, 1.0, 10.0]);
    let (over, open) = half_covered(&block, false);
    println!("block: {over:.4} over its open part, open {open:#x}");
    assert!(open == 0x1111 && (0.48..0.58).contains(&over), "{over} {open:#x}");
}

/// A 40 m floor lit by the sun at 45 degrees and nothing else: a point 0.1 m over it looking down gets the sunlit
/// floor's light, albedo x irradiance x cos 45 / pi; a point on the floor gets nothing, its own sun being live.
#[test]
fn the_sun_lights_what_it_bounces_to_and_not_the_texel_itself() {
    let p = [[-20.0, 0.0, -20.0], [20.0, 0.0, -20.0], [20.0, 0.0, 20.0], [-20.0, 0.0, 20.0]];
    let surfaces = [Surface { albedo: [0.5; 3], ..Surface::default() }; 2];
    let world = World { positions: &p, triangles: &[[0, 2, 1], [0, 3, 2]], surfaces: &surfaces, uvs: &[], textures: &[] };
    let starts = Starts { origin: &[[0.0, 0.1, 0.0], [8.0, 1e-4, 0.0]], normal: &[[0.0, -1.0, 0.0], [0.0, 1.0, 0.0]], sides: &[[[0.0; 3]; 2]; 2], open: &[CENTRE; 2], offset: 1e-4 };
    let sun = Sun { dir: [1.0, 1.0, 0.0], irradiance: [std::f32::consts::PI, 0.0, 0.0], half_angle: 0.0046 };
    let s = Settings { samples: 4096, per_pass: 64, bounces: 1, sky: Sky::even([0.0; 3]), sun: Some(sun), ..Settings::default() };
    let l = trace(&world, &starts, &s, &mut |_, _| {}).unwrap();
    println!("sun: over the floor {:?} for 0.3536, on it {:?} for 0", l[0], l[1]);
    assert!((l[0][0] - 0.3536).abs() < 0.005 && l[0][1] == 0.0 && l[1] == [0.0; 3], "{l:?}");
}

/// A sky lit only in its left-to-right middle half (straight ahead, -Z): a wall facing -Z gets the light, one facing +Z
/// none; turned a quarter counter-clockwise from above the light comes from -X.
#[test]
fn the_panorama_faces_ahead_and_turns_counter_clockwise() {
    let set = glb(&[(cuboid([-0.5, 0.0, -0.5], [0.5, 1.0, 0.5]), [0.0; 3])]);
    let t = texels(&set, &request(8.0, 512)).unwrap();
    let sky = |rotation| Sky { width: 64, height: 1, rgb: (0..64).map(|x| if (16..48).contains(&x) { [1.0; 3] } else { [0.0; 3] }).collect(), strength: 1.0, rotation };
    let faces = |rotation: f32| {
        let light = run(&t, |_| Surface::default(), &Settings { samples: 256, sky: sky(rotation), ..Settings::default() });
        [[0.0, 0.0, -1.0], [0.0, 0.0, 1.0], [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0]].map(|n: [f32; 3]| {
            let v: Vec<f32> = t.layout.texels.iter().zip(&light).filter(|(x, _)| (0..3).all(|k| (x.n[k] - n[k]).abs() < 0.1)).map(|(_, l)| l[0]).collect();
            v.iter().sum::<f32>() / v.len() as f32
        })
    };
    let (ahead, turned) = (faces(0.0), faces(std::f32::consts::FRAC_PI_2));
    println!("sky: -Z +Z -X +X {ahead:?}, turned {turned:?}");
    assert!(ahead[0] > 0.97 && ahead[1] < 0.03 && (ahead[2] - 0.5).abs() < 0.03, "{ahead:?}");
    assert!(turned[2] > 0.97 && turned[3] < 0.03 && (turned[0] - 0.5).abs() < 0.03, "{turned:?}");
}

/// Points looking straight up under an even sky, 134 million rays: one in 2^24 goes exactly up, where the panorama's
/// longitude is atan2(0, 0), which Metal gave as NaN (a whole texel lost on the atelier at 1024 samples).
#[test]
fn a_ray_straight_up_sees_the_sky() {
    let p = [[0.0, -5.0, 0.0], [1.0, -5.0, 0.0], [0.0, -5.0, 1.0]];
    let world = World { positions: &p, triangles: &[[0, 1, 2]], surfaces: &[Surface::default()], uvs: &[], textures: &[] };
    let n = 16384;
    let (origin, normal, sides, open) = (vec![[0.0; 3]; n], vec![[0.0, 1.0, 0.0]; n], vec![[[0.0; 3]; 2]; n], vec![CENTRE; n]);
    let l = trace(&world, &Starts { origin: &origin, normal: &normal, sides: &sides, open: &open, offset: 1e-4 }, &Settings { samples: 8192, per_pass: 128, ..Settings::default() }, &mut |_, _| {}).unwrap();
    assert_eq!(l.iter().flatten().filter(|v| !v.is_finite()).count(), 0, "values that aren't finite");
    assert!(l.iter().all(|c| (c[0] - 1.0).abs() < 1e-3), "not the sky: {:?}", l.iter().find(|c| (c[0] - 1.0).abs() >= 1e-3));
}

/// A floor textured red on its left half and green on its right (sRGB 188 is 0.5 linear): the underside of a plate
/// over each half sees that half's colour.
#[test]
fn a_textured_floor_bounces_its_texture() {
    let (mut p, mut tri, mut uv) = (vec![], vec![], vec![]);
    for (x, z) in [(-20.0f32, -20.0f32), (20.0, -20.0), (20.0, 20.0), (-20.0, 20.0)] {
        p.push([x, 0.0, z]);
        uv.push([(x + 20.0) / 40.0, (z + 20.0) / 40.0]);
    }
    tri.extend([[0u32, 2, 1], [0, 3, 2]]);
    let image = Image { width: 2, height: 1, rgba: vec![0xff00_00bc, 0xff00_bc00] };
    let surfaces = vec![Surface { albedo: [1.0; 3], emission: [0.0; 3], texture: Some(0) }; 2];
    let origin: Vec<[f32; 3]> = [-10.0, 10.0].into_iter().map(|x| [x, 0.1, 0.0]).collect();
    let starts = Starts { origin: &origin, normal: &[[0.0, -1.0, 0.0]; 2], sides: &[[[0.0; 3]; 2]; 2], open: &[CENTRE; 2], offset: 1e-4 };
    let s = Settings { samples: 4096, per_pass: 64, bounces: 2, ..Settings::default() };
    let l = trace(&World { positions: &p, triangles: &tri, surfaces: &surfaces, uvs: &uv, textures: &[image] }, &starts, &s, &mut |_, _| {}).unwrap();
    println!("textured: {l:?}");
    assert!((l[0][0] - 0.5029).abs() < 0.01 && l[0][1] < 0.01 && (l[1][1] - 0.5029).abs() < 0.01 && l[1][0] < 0.01, "{l:?}");
    let bad = trace(&World { positions: &p, triangles: &tri, surfaces: &surfaces, uvs: &[], textures: &[] }, &starts, &s, &mut |_, _| {});
    assert!(bad.is_err());
}

/// The measured run (docs/bake.feature BK3): RAEA_BAKE_GLB at 64 texels a metre, every surface 0.7 grey under a white
/// sky, RAEA_BAKE_SAMPLES (default 512) a texel: the trace's time alone.
/// `cargo test -p raea-sys-lightbake trace_tests::measured -- --ignored --nocapture`
#[test]
#[ignore]
fn measured() {
    let glb = std::fs::read(std::env::var("RAEA_BAKE_GLB").expect("RAEA_BAKE_GLB: a .glb")).unwrap();
    let samples = std::env::var("RAEA_BAKE_SAMPLES").ok().and_then(|v| v.parse().ok()).unwrap_or(512);
    let t = texels(&glb, &request(64.0, 4096)).unwrap();
    let t0 = std::time::Instant::now();
    let light = run(&t, |_| Surface { albedo: [0.7; 3], emission: [0.0; 3], texture: None }, &Settings { samples, ..Settings::default() });
    let lit = light.iter().zip(&t.inside()).filter(|(_, i)| !**i).map(|(l, _)| l[0]).collect::<Vec<_>>();
    println!("{} texels, {} triangles, {samples} samples, 4 bounces: {:.2} s, mean light {:.3}", light.len(), t.mesh.indices().len(), t0.elapsed().as_secs_f64(), lit.iter().sum::<f32>() / lit.len() as f32);
}
