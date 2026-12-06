//! cloth_follow.py's problem replayed by raea's cloth (sheet3d tools/dress/cloth_export.py's folder): the garments,
//! innermost first, each frame on the posed body (and the outer one on the inner), the time each frame takes, and
//! the numbers cloth_follow prints (stretch, how far off its skinned place) beside cloth_follow's own result.
//!
//!     cargo run --release -p raea-sys-cloth --example replay -- REPLAY_DIR [--substeps N] [--passes N] [--pre N]
//! Writes REPLAY_DIR/raea_gK.bin (frames x vertices x 3, f32) for each garment.

use glam::Vec3;
use raea_sys_cloth::*;
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dir = std::path::PathBuf::from(args.first().expect("REPLAY_DIR"));
    let flag = |k: &str, d: f32| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1)).and_then(|v| v.parse().ok()).unwrap_or(d);
    let h: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("header.json")).unwrap()).unwrap();
    let shape = |name: &str| h["arrays"][name]["shape"].as_array().unwrap().iter().map(|v| v.as_u64().unwrap() as usize).collect::<Vec<_>>();
    let f32s = |name: &str| std::fs::read(dir.join(format!("{name}.bin"))).unwrap().chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<_>>();
    let u32s = |name: &str| std::fs::read(dir.join(format!("{name}.bin"))).unwrap().chunks_exact(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<_>>();
    let v3 = |v: Vec<f32>| v.chunks_exact(3).map(|c| Vec3::new(c[0], c[1], c[2])).collect::<Vec<_>>();
    let tris = |v: Vec<u32>| v.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect::<Vec<_>>();
    let frames = h["frames"].as_u64().unwrap() as usize;
    let fps = h["fps"].as_f64().unwrap() as f32;
    let nb = h["body_vertices"].as_u64().unwrap() as usize;
    let body: Vec<Vec3> = v3(f32s("body_V"));
    let body_f = tris(u32s("body_F"));
    let settings = Settings { substeps: flag("--substeps", 10.0) as u32, passes: flag("--passes", 2.0) as u32, ..Settings::default() };
    let pre = flag("--pre", 40.0) as usize;
    struct G {
        g: Garment,
        f: Vec<[u32; 3]>,
        target: Vec<Vec3>,
        sim: Vec<Vec3>,
        out: Vec<f32>,
        n: usize,
    }
    let mut gs: Vec<G> = (0..h["garments"].as_array().unwrap().len())
        .map(|k| {
            let n = shape(&format!("g{k}_X"))[0];
            let target = v3(f32s(&format!("g{k}_target")));
            let pairs = u32s(&format!("g{k}_pairs")).chunks_exact(2).map(|c| [c[0], c[1]]).collect();
            let edges = h["garments"][k]["edges"].as_u64().unwrap() as usize;
            let g = Garment::new(target[..n].to_vec(), pairs, f32s(&format!("g{k}_rest")), edges, f32s(&format!("g{k}_free")));
            println!("replay: {}: {n} vertices, {} links in {} colours", h["garments"][k]["name"], shape(&format!("g{k}_pairs"))[0], g.colours());
            G { g, f: tris(u32s(&format!("g{k}_F"))), target, sim: v3(f32s(&format!("g{k}_sim"))), out: Vec::with_capacity(frames * n * 3), n }
        })
        .collect();
    let body_at = |t: usize| &body[t * nb..(t + 1) * nb];
    let dt = 1.0 / fps;
    let mut times = Vec::new();
    let mut in_step = 0.0f64;
    let sched: Vec<(usize, usize)> = std::iter::repeat_n((0, 0), pre).chain((0..frames).map(|t| (t.saturating_sub(1), t))).collect();
    let mut body_n_prev = normals(body_at(0), &body_f);
    for (step, &(ta, tb)) in sched.iter().enumerate() {
        let t0 = Instant::now();
        let body_n = normals(body_at(tb), &body_f);
        let body_grid = Grid::new(body_at(tb), settings.reach);
        // innermost first: each garment rests on the body and on those under it, as they were and are this frame
        let mut under: Vec<(Vec<Vec3>, Vec<Vec3>, Vec<Vec3>, Vec<Vec3>, Grid)> = Vec::new();
        for gk in gs.iter_mut() {
            let n = gk.n;
            let before = gk.g.x.clone();
            let before_n = normals(&before, &gk.f);
            let mut from = vec![Surface { pos: body_at(ta), nrm: &body_n_prev, clearance: 0.004 }];
            let mut to = vec![Surface { pos: body_at(tb), nrm: &body_n, clearance: 0.004 }];
            let mut grids = vec![&body_grid];
            for (pa, na, pb, nb_, grid) in &under {
                from.push(Surface { pos: pa, nrm: na, clearance: 0.003 });
                to.push(Surface { pos: pb, nrm: nb_, clearance: 0.003 });
                grids.push(grid);
            }
            let ts = Instant::now();
            gk.g.step(&settings, dt, &gk.target[ta * n..(ta + 1) * n], &gk.target[tb * n..(tb + 1) * n], &from, &to, &grids);
            if step >= pre {
                in_step += ts.elapsed().as_secs_f64() * 1000.0;
            }
            let after = gk.g.x.clone();
            let after_n = normals(&after, &gk.f);
            let grid = Grid::new(&after, settings.reach);
            drop((from, to, grids));
            under.push((before, before_n, after, after_n, grid));
        }
        body_n_prev = body_n;
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        if step >= pre {
            times.push(ms);
            for gk in gs.iter_mut() {
                gk.out.extend(gk.g.x.iter().flat_map(|p| p.to_array()));
            }
        }
        if step >= pre && ((step - pre) % 60 == 0 || tb == frames - 1) {
            for (k, gk) in gs.iter().enumerate() {
                let mut st = gk.g.strain();
                st.sort_by(|a, b| a.total_cmp(b));
                let n = gk.n;
                let mut off: Vec<f32> = (0..n).map(|i| gk.g.x[i].distance(gk.target[tb * n + i]) * 1000.0).collect();
                off.sort_by(|a, b| a.total_cmp(b));
                let mut vs: Vec<f32> = (0..n).map(|i| gk.g.x[i].distance(gk.sim[tb * n + i]) * 1000.0).collect();
                vs.sort_by(|a, b| a.total_cmp(b));
                let p = |v: &[f32], q: f32| v[((v.len() - 1) as f32 * q) as usize];
                println!(
                    "replay: frame {tb} g{k}: strain p95 {:+.3}, off its skinned place mm p50/p99 {:.0}/{:.0}; from cloth_follow's mm p50/p99 {:.0}/{:.0}",
                    p(&st, 0.95),
                    p(&off, 0.5),
                    p(&off, 0.99),
                    p(&vs, 0.5),
                    p(&vs, 0.99)
                );
            }
        }
    }
    times.sort_by(|a, b| a.total_cmp(b));
    let p = |q: f64| times[((times.len() - 1) as f64 * q) as usize];
    println!("replay: {} frames, both garments, ms a frame p50 {:.2} p99 {:.2} max {:.2} ({} substeps of {} passes, {} threads)", times.len(), p(0.5), p(0.99), times[times.len() - 1], settings.substeps, settings.passes, rayon::current_num_threads());
    println!("replay: in Garment::step {:.2} ms a frame (the rest: normals, grids, copies)", in_step / times.len() as f64);
    for (k, gk) in gs.iter().enumerate() {
        let bytes: Vec<u8> = gk.out.iter().flat_map(|f| f.to_le_bytes()).collect();
        std::fs::write(dir.join(format!("raea_g{k}.bin")), bytes).unwrap();
    }
}
