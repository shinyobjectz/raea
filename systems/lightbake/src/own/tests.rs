use super::*;
use crate::texels::tests::{cuboid, glb};
use raea_sys_lighttrace::{Settings, Sky, Starts, Sun, World, trace};

#[test]
fn a_model_reads_in_the_world_with_its_materials() {
    let m = read(&glb(&[(cuboid([0.0; 3], [1.0; 3]), [0.0, 2.0, 0.0])]), 64).unwrap();
    assert_eq!((m.meshes.len(), m.triangles.len(), m.surfaces.len()), (1, 12, 12));
    assert!(m.positions.iter().all(|p| (2.0..=3.0).contains(&p[1])), "the node's translation");
    // glTF's metallic and roughness are 1 when a material doesn't say; the rest under it has the dielectric's F0
    assert_eq!(m.surfaces[0], Surface { albedo: [1.0; 3], metallic: 1.0, roughness: 1.0, f0: 0.04, ..Surface::default() });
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
    let world = parry3d::shape::TriMesh::new(m.positions.iter().map(|p| Vec3::from(*p)).collect(), m.triangles.clone()).unwrap();
    let t = texels(&m, &m.meshes[0], &world, 16, 1e-4, false);
    assert_eq!(t.len(), 8 * 8, "a quarter of 16 x 16, each once");
    for a in &t {
        let want = [(a.x as f32 + 0.5) / 8.0 * 2.0, 1.0 - (a.y as f32 + 0.5 - 8.0) / 8.0];
        assert!((a.origin[0] - want[0]).abs() < 1e-2 && (a.origin[1] - want[1]).abs() < 1e-2 && (a.origin[2] - 3.0001).abs() < 1e-5, "{},{} at {:?}", a.x, a.y, a.origin);
        assert_eq!(a.normal, [0.0, 0.0, 1.0]);
        assert_eq!(a.sides, [[0.25, 0.0, 0.0], [0.0, -0.125, 0.0]], "a texel's sides");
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
/// _ONLY (mesh names), _OFFSET (metres), _WHOLE (a texel's buried part counts, as in Cycles), _LAMBERT (no glossy layers, for a diffuse-only reference), _DUMP (a folder: each map's luminances, raea's and Cycles', and the texel's place, as f32 threes)
/// and _OUT (each run's table, OUT-RUN.json).
#[test]
#[ignore]
fn against_cycles() {
    let dir = std::path::PathBuf::from(std::env::var("RAEA_BAKE_DIR").expect("RAEA_BAKE_DIR"));
    let t0 = std::time::Instant::now();
    let mut m = read(&std::fs::read(dir.join("set.glb")).unwrap(), 512).unwrap();
    if std::env::var("RAEA_BAKE_LAMBERT").is_ok() {
        m.surfaces.iter_mut().for_each(|s| *s = Surface { albedo: s.albedo.map(|c| c * (1.0 - s.metallic)), metallic: 0.0, f0: 0.0, ..*s });
    }
    let listed: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("set.lightmaps.json")).unwrap()).unwrap();
    let far = m.positions.iter().flatten().fold(0.0f32, |a, v| a.max(v.abs()));
    let offset = number("RAEA_BAKE_OFFSET", crate::texels::offset(far));
    let hdr = image::open(std::env::var("RAEA_BAKE_SKY").expect("RAEA_BAKE_SKY")).unwrap().to_rgb32f();
    let sky = Sky { width: hdr.width(), height: hdr.height(), rgb: hdr.pixels().map(|p| p.0).collect(), strength: number("RAEA_BAKE_STRENGTH", 1.0), rotation: number("RAEA_BAKE_ROTATION", 0.0) };
    let sun = std::env::var("RAEA_BAKE_SUN").ok().map(|s| {
        let v: Vec<f32> = s.split(',').map(|x| x.parse().unwrap()).collect();
        Sun { dir: [v[0], v[1], v[2]], irradiance: [v[3], v[4], v[5]], half_angle: 0.00459 }
    });
    let world = parry3d::shape::TriMesh::new(m.positions.iter().map(|p| Vec3::from(*p)).collect(), m.triangles.clone()).unwrap();
    let mut maps = vec![];
    for l in listed["meshes"].as_array().unwrap() {
        let name = l["mesh"].as_str().unwrap();
        if std::env::var("RAEA_BAKE_ONLY").is_ok_and(|only| !only.split(',').any(|o| o == name)) {
            continue;
        }
        let mesh = m.meshes.iter().find(|x| x.name == name).unwrap_or_else(|| panic!("no mesh {name}"));
        let side = l["size"].as_u64().unwrap() as u32;
        maps.push((name.to_string(), mesh, side, l["lightmap_exposure"].as_f64().unwrap() as f32 / 683.0, texels(&m, mesh, &world, side, offset, std::env::var("RAEA_BAKE_WHOLE").is_ok())));
    }
    let origin: Vec<[f32; 3]> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.origin)).collect();
    let sides: Vec<[[f32; 3]; 2]> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.sides)).collect();
    let open: Vec<u32> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.open)).collect();
    let normal: Vec<[f32; 3]> = maps.iter().flat_map(|x| x.4.iter().map(|a| a.normal)).collect();
    println!("{} meshes, {} triangles, {} texels, {} inside, {} textures; read and laid in {:.1} s", m.meshes.len(), m.triangles.len(), origin.len(), open.iter().filter(|m| **m == 0).count(), m.textures.len(), t0.elapsed().as_secs_f64());
    let runs = std::env::var("RAEA_BAKE_RUNS").unwrap_or("512x4".into());
    let w = World { positions: &m.positions, triangles: &m.triangles, surfaces: &m.surfaces, uvs: &m.uvs, textures: &m.textures };
    for run in runs.split(',') {
        let [samples, bounces] = run.split('x').collect::<Vec<_>>().try_into().expect("SAMPLESxBOUNCES");
        let s = Settings { samples: samples.parse().unwrap(), bounces: bounces.parse().unwrap(), per_pass: 8, sky: sky.clone(), sun };
        let t1 = std::time::Instant::now();
        let light = trace(&w, &Starts { origin: &origin, normal: &normal, sides: &sides, open: &open, offset }, &s, &mut |_, _| {}).unwrap();
        let seconds = t1.elapsed().as_secs_f64();
        println!("{} values that aren't finite", light.iter().flatten().filter(|v| !v.is_finite()).count());
        println!("{run}: traced {} samples, {} bounces in {seconds:.1} s", s.samples, s.bounces);
        let passes = number("RAEA_BAKE_SMOOTH", 2.0) as usize;
        let (mut first, mut rows) = (0, vec![]);
        let (mut abs, mut signed, mut n, mut zeros) = (0.0f64, 0.0f64, 0usize, 0usize);
        for (name, mesh, side, scale, at) in &maps {
            let side = *side as usize;
            let mut mine = vec![None; side * side];
            for (k, a) in at.iter().enumerate() {
                if open[first + k] != 0 {
                    mine[a.y as usize * side + a.x as usize] = Some(light[first + k]);
                }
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
