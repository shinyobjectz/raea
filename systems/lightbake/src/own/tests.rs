use super::*;
use crate::texels::tests::{cuboid, glb};
use crate::texels::inside;
use crate::trace::{Settings, Sky, Starts, Sun, World, trace};
use rayon::prelude::*;

#[test]
fn a_model_reads_in_the_world_with_what_its_metal_leaves() {
    let m = read(&glb(&[(cuboid([0.0; 3], [1.0; 3]), [0.0, 2.0, 0.0])]), 64).unwrap();
    assert_eq!((m.meshes.len(), m.triangles.len(), m.surfaces.len()), (1, 12, 12));
    assert!(m.positions.iter().all(|p| (2.0..=3.0).contains(&p[1])), "the node's translation");
    // glTF's metallic is 1 when a material doesn't say: nothing left to bounce
    assert_eq!(m.surfaces[0].albedo, [0.0; 3]);
}

#[test]
fn texels_lie_where_the_second_uvs_put_them() {
    // a 2 m by 1 m wall standing at z = 3, facing +Z, over the left half of its map
    let quad = [([0.0f32, 0.0, 3.0], [0.0f32, 1.0f32]), ([2.0, 0.0, 3.0], [0.5, 1.0]), ([2.0, 1.0, 3.0], [0.5, 0.5]), ([0.0, 1.0, 3.0], [0.0, 0.5])];
    let m = Model {
        positions: quad.iter().map(|q| q.0).collect(),
        normals: vec![[0.0, 0.0, 1.0]; 4],
        uvs: vec![[0.0; 2]; 4],
        second: quad.iter().map(|q| q.1).collect(),
        triangles: vec![[0, 1, 2], [0, 2, 3]],
        surfaces: vec![Surface::default(); 2],
        meshes: vec![Mesh { name: "wall".into(), triangles: 0..2 }],
        ..Model::default()
    };
    let t = texels(&m, &m.meshes[0], 16, 1e-4);
    assert_eq!(t.len(), 8 * 8, "a quarter of 16 x 16, each once");
    for a in &t {
        let want = [(a.x as f32 + 0.5) / 8.0 * 2.0, 1.0 - (a.y as f32 + 0.5 - 8.0) / 8.0];
        assert!((a.origin[0] - want[0]).abs() < 1e-2 && (a.origin[1] - want[1]).abs() < 1e-2 && (a.origin[2] - 3.0001).abs() < 1e-5, "{},{} at {:?}", a.x, a.y, a.origin);
        assert_eq!(a.normal, [0.0, 0.0, 1.0]);
    }
}

fn number(name: &str, d: f32) -> f32 {
    std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(d)
}

/// lightbake.py's smooth: a 3 x 3 mean over the covered texels, `passes` times.
fn smooth(side: usize, map: &mut Vec<Option<[f32; 3]>>, passes: usize) {
    for _ in 0..passes {
        let from = map.clone();
        for (i, out) in map.iter_mut().enumerate().filter(|(_, v)| v.is_some()) {
            let (x, y) = ((i % side) as i32, (i / side) as i32);
            let near: Vec<[f32; 3]> = (-1..=1).flat_map(|dy| (-1..=1).map(move |dx| (x + dx, y + dy))).filter(|&(a, b)| a >= 0 && b >= 0 && a < side as i32 && b < side as i32).filter_map(|(a, b)| from[b as usize * side + a as usize]).collect();
            *out = Some(std::array::from_fn(|k| near.iter().map(|c| c[k]).sum::<f32>() / near.len() as f32));
        }
    }
}

/// The atelier's run (docs/bake.feature BK3): a model lightbake.py baked, traced on its own maps under the light its
/// .blend held, and each map against Cycles' (compare.rs's map_stops: the mean distance in stops and the signed one,
/// over the texels both cover, Cycles' clipped ones out). RAEA_BAKE_DIR holds set.glb, set.lightmaps.json and
/// lightmaps/, RAEA_BAKE_SKY the panorama; _RUNS ("512x4": samples x bounces, each in turn), _STRENGTH, _ROTATION, _SMOOTH, _SUN ("x,y,z,r,g,b")
/// _ONLY (mesh names), _FINE (points a side of each texel), _DUMP (a folder: each map's luminances, raea's and Cycles', and the texel's place, as f32 threes)
/// and _OUT (each run's table, OUT-RUN.json).
#[test]
#[ignore]
fn against_cycles() {
    let dir = std::path::PathBuf::from(std::env::var("RAEA_BAKE_DIR").expect("RAEA_BAKE_DIR"));
    let t0 = std::time::Instant::now();
    let m = read(&std::fs::read(dir.join("set.glb")).unwrap(), 512).unwrap();
    let listed: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("set.lightmaps.json")).unwrap()).unwrap();
    let far = m.positions.iter().flatten().fold(0.0f32, |a, v| a.max(v.abs()));
    let offset = (1e-5 * far).max(1e-5);
    let hdr = image::open(std::env::var("RAEA_BAKE_SKY").expect("RAEA_BAKE_SKY")).unwrap().to_rgb32f();
    let sky = Sky { width: hdr.width(), height: hdr.height(), rgb: hdr.pixels().map(|p| p.0).collect(), strength: number("RAEA_BAKE_STRENGTH", 1.0), rotation: number("RAEA_BAKE_ROTATION", 0.0) };
    let sun = std::env::var("RAEA_BAKE_SUN").ok().map(|s| {
        let v: Vec<f32> = s.split(',').map(|x| x.parse().unwrap()).collect();
        Sun { dir: [v[0], v[1], v[2]], irradiance: [v[3], v[4], v[5]], half_angle: 0.00459 }
    });
    // each texel traced as fine x fine points of its footprint, then averaged (what Cycles' jittered samples see)
    let fine = number("RAEA_BAKE_FINE", 1.0) as u32;
    let mut maps = vec![];
    for l in listed["meshes"].as_array().unwrap() {
        let name = l["mesh"].as_str().unwrap();
        if std::env::var("RAEA_BAKE_ONLY").is_ok_and(|only| !only.split(',').any(|o| o == name)) {
            continue;
        }
        let mesh = m.meshes.iter().find(|x| x.name == name).unwrap_or_else(|| panic!("no mesh {name}"));
        let side = l["size"].as_u64().unwrap() as u32;
        maps.push((name.to_string(), mesh, side, l["lightmap_exposure"].as_f64().unwrap() as f32 / 683.0, texels(&m, mesh, side * fine, offset)));
    }
    let origin: Vec<[f32; 3]> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.origin)).collect();
    let normal: Vec<[f32; 3]> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.normal)).collect();
    let mesh = parry3d::shape::TriMesh::new(m.positions.iter().map(|p| Vec3::from(*p)).collect(), m.triangles.clone()).unwrap();
    let hid: Vec<bool> = (0..origin.len()).into_par_iter().map(|i| inside(&mesh, Vec3::from(origin[i]), Vec3::from(normal[i]), i as u32)).collect();
    println!("{} meshes, {} triangles, {} texels, {} inside, {} textures; read and laid in {:.1} s", m.meshes.len(), m.triangles.len(), origin.len(), hid.iter().filter(|h| **h).count(), m.textures.len(), t0.elapsed().as_secs_f64());
    let runs = std::env::var("RAEA_BAKE_RUNS").unwrap_or("512x4".into());
    let w = World { positions: &m.positions, triangles: &m.triangles, surfaces: &m.surfaces, uvs: &m.uvs, textures: &m.textures };
    for run in runs.split(',') {
        let [samples, bounces] = run.split('x').collect::<Vec<_>>().try_into().expect("SAMPLESxBOUNCES");
        let s = Settings { samples: samples.parse().unwrap(), bounces: bounces.parse().unwrap(), per_pass: 8, sky: sky.clone(), sun };
        let t1 = std::time::Instant::now();
        let light = trace(&w, &Starts { origin: &origin, normal: &normal, inside: &hid, offset }, &s, &mut |_, _| {}).unwrap();
        let seconds = t1.elapsed().as_secs_f64();
        println!("{} values that aren't finite", light.iter().flatten().filter(|v| !v.is_finite()).count());
        println!("{run}: traced {} samples, {} bounces in {seconds:.1} s", s.samples, s.bounces);
        let passes = number("RAEA_BAKE_SMOOTH", 2.0) as usize;
        let (mut first, mut rows) = (0, vec![]);
        let (mut abs, mut signed, mut n, mut zeros) = (0.0f64, 0.0f64, 0usize, 0usize);
        for (name, mesh, side, scale, at) in &maps {
            let side = *side as usize;
            let mut mine = vec![None; side * side];
            let (mut got, mut open) = (vec![([0.0f32; 3], 0u32); side * side], vec![false; side * side]);
            for (k, a) in at.iter().enumerate() {
                let i = (a.y / fine) as usize * side + (a.x / fine) as usize;
                // a point inside other geometry is dark, and counts: a texel half buried is half lit
                let v = if hid[first + k] { [0.0; 3] } else { light[first + k] };
                open[i] |= !hid[first + k];
                got[i] = ([got[i].0[0] + v[0], got[i].0[1] + v[1], got[i].0[2] + v[2]], got[i].1 + 1);
            }
            for i in (0..side * side).filter(|&i| open[i]) {
                mine[i] = Some(got[i].0.map(|c| c / got[i].1 as f32));
            }
            first += at.len();
            smooth(side, &mut mine, passes);
            let file = listed["meshes"].as_array().unwrap().iter().find(|l| l["mesh"] == name.as_str()).unwrap()["map"].as_str().unwrap().rsplit('/').next().unwrap().to_string();
            let theirs = image::open(dir.join("lightmaps").join(file)).unwrap().to_rgb16();
            let lum = |c: [f32; 3]| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            let (mut a, mut b, mut k) = (0.0f64, 0.0f64, 0usize);
            let mut pairs: Vec<f32> = vec![];
            for (i, v) in mine.iter().enumerate() {
                let q = theirs.get_pixel((i % side) as u32, (i / side) as u32).0;
                let (Some(v), false) = (v, q.contains(&u16::MAX)) else { continue };
                let (x, y) = (lum(*v), lum(q.map(|c| c as f32 / 65535.0 * scale)));
                pairs.extend([x, y, i as f32]);
                if x <= 0.0 || y <= 0.0 {
                    zeros += 1;
                    continue;
                }
                let st = (x / y).log2() as f64;
                (a, b, k) = (a + st.abs(), b + st, k + 1);
            }
            if let Ok(d) = std::env::var("RAEA_BAKE_DUMP") {
                std::fs::write(format!("{d}/{run}-{name}.f32"), pairs.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>()).unwrap();
            }
            let s0 = m.surfaces[mesh.triangles.start];
            (abs, signed, n) = (abs + a, signed + b, n + k);
            rows.push(serde_json::json!({ "mesh": name, "side": side, "texels": k, "mean_stops": a / k.max(1) as f64, "bias_stops": b / k.max(1) as f64, "textured": s0.texture.is_some(), "albedo": s0.albedo }));
        }
        let over = rows.iter().filter(|r| r["texels"].as_u64().unwrap() > 0 && r["mean_stops"].as_f64().unwrap() > 1.0 / 3.0).count();
        println!("{n} texels compared ({zeros} left out, one side exactly 0): mean {:.3} stops, bias {:+.3}; {over} of {} meshes over 1/3 stop", abs / n as f64, signed / n as f64, rows.len());
        if let Ok(out) = std::env::var("RAEA_BAKE_OUT") {
            std::fs::write(format!("{out}-{run}.json"), serde_json::json!({ "samples": s.samples, "bounces": s.bounces, "trace_seconds": seconds, "mean_stops": abs / n as f64, "bias_stops": signed / n as f64, "meshes": rows }).to_string()).unwrap();
        }
    }
}
