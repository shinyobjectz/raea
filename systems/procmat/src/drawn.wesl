// The colour a procedural surface draws (lib.rs), as a module with no bindings, imports, stages or derivatives, so a
// fragment shader and a compute kernel can both take it (docs/bake.feature BK3): what a pixel knows from its screen
// derivatives comes in as an argument. NOT YET USED: procmat.wesl still has its own copy, and takes this one (the copy
// deleted) in the commit that compiles it.

struct Proc {
    a: vec4<f32>,
    b: vec4<f32>,
    gap_color: vec4<f32>,
    dust_color: vec4<f32>,
    dirt_color: vec4<f32>,
    // kind, scale, rough_a, rough_b
    k: vec4<f32>,
    // bump, seed, tile_x, tile_y
    t: vec4<f32>,
    // gap, dust, dirt, edges
    w: vec4<f32>,
}

fn proc_hash(p: vec3<f32>) -> f32 {
    let q = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    let r = q * 17.0;
    return fract(r.x * r.y * r.z * (r.x + r.y + r.z));
}

fn proc_vnoise(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = mix(mix(proc_hash(i), proc_hash(i + vec3(1.0, 0.0, 0.0)), u.x), mix(proc_hash(i + vec3(0.0, 1.0, 0.0)), proc_hash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
    let b = mix(mix(proc_hash(i + vec3(0.0, 0.0, 1.0)), proc_hash(i + vec3(1.0, 0.0, 1.0)), u.x), mix(proc_hash(i + vec3(0.0, 1.0, 1.0)), proc_hash(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
    return mix(a, b, u.z);
}

fn proc_fbm(p: vec3<f32>) -> f32 {
    var s = 0.0;
    var w = 0.5;
    var q = p;
    for (var k = 0; k < 5; k++) {
        s += w * proc_vnoise(q);
        q = q * 2.03 + vec3(1.7, 9.2, 3.1);
        w *= 0.5;
    }
    return s / 0.96875;
}

// the face's own plane: the two axes across the dominant normal (a wall's x-y, a floor's x-z)
fn proc_plane(p: vec3<f32>, n: vec3<f32>) -> vec2<f32> {
    let a = abs(n);
    if (a.y >= a.x && a.y >= a.z) { return p.xz; }
    if (a.x >= a.z) { return vec2(p.z, p.y); }
    return p.xy;
}

// (mix between a and b, gap mask, height 0..1); duv: how much of the face's plane (proc_plane) a pixel or a texel covers
fn proc_pattern(pm: Proc, p: vec3<f32>, n: vec3<f32>, duv: vec2<f32>) -> vec3<f32> {
    let kind = i32(pm.k.x + 0.5);
    let q = p / max(pm.k.y, 1e-4) + vec3(pm.t.y * 17.3);
    let uv = proc_plane(p, n);
    // wood: rings round the local y axis, wandering, and fine grain along it
    if (kind == 1) {
        let r = length(q.xz + vec2(proc_fbm(q * 0.4), proc_fbm(q * 0.4 + 7.0)) * 0.6) * 4.0;
        let ring = smoothstep(0.0, 0.6, fract(r)) * (1.0 - smoothstep(0.75, 1.0, fract(r)));
        let grain = proc_vnoise(vec3(q.x * 30.0, q.y * 1.5, q.z * 30.0));
        let m = clamp(ring * 0.75 + grain * 0.35, 0.0, 1.0);
        return vec3(m, 0.0, 0.3 * ring + 0.2 * grain);
    }
    // marble: sharp veins through soft clouding
    if (kind == 2) {
        let v = pow(1.0 - abs(sin(q.x * 2.0 + q.y * 0.7 + proc_fbm(q * 0.8) * 7.0)), 10.0);
        let cloud = proc_fbm(q * 0.5) * 0.3;
        return vec3(clamp(v + cloud, 0.0, 1.0), 0.0, 0.05 * v);
    }
    // stone / concrete: mottled, pitted, speckled
    if (kind == 3) {
        let m = proc_fbm(q);
        let pits = smoothstep(0.78, 0.84, proc_vnoise(q * 9.0));
        let speck = step(0.93, proc_hash(floor(q * 30.0)));
        return vec3(clamp(m * 0.8 + speck * 0.4, 0.0, 1.0), pits, m * 0.6 - pits * 0.5);
    }
    // brick (running bond) and tiles: cells on the face's plane with gaps between, each cell its own shade
    if (kind == 4 || kind == 5) {
        let size = vec2(max(pm.t.z, 1e-3), max(pm.t.w, 1e-3));
        var c = uv / size;
        let row = floor(c.y);
        if (kind == 4) { c.x += 0.5 * (row - 2.0 * floor(row / 2.0)); }
        let id = floor(c);
        let f = fract(c);
        let g = vec2(pm.w.x) / size;
        let edge = min(min(f.x, 1.0 - f.x) / max(g.x, 1e-4), min(f.y, 1.0 - f.y) / max(g.y, 1e-4));
        let gap = 1.0 - smoothstep(0.5, 1.0, edge);
        let shade = proc_hash(vec3(id, pm.t.y)) * 0.7 + proc_fbm(q * 2.0) * 0.3;
        let bevel = smoothstep(0.5, 2.0, edge);
        return vec3(shade, gap, bevel * (0.8 + 0.2 * proc_fbm(q * 3.0)));
    }
    // fabric: a plain weave
    if (kind == 6) {
        let f = uv / max(pm.k.y, 1e-4) * 6.2831;
        let warp = 0.5 + 0.5 * sin(f.x) * sign(sin(f.y * 0.5));
        let weft = 0.5 + 0.5 * sin(f.y) * sign(sin(f.x * 0.5 + 1.57));
        // threads finer than a pixel fade to the weave's mean shade, so a distant sofa doesn't shimmer in moire
        let far = smoothstep(0.8, 2.5, length(duv) / max(pm.k.y, 1e-4) * 6.2831);
        let m = mix(max(warp, weft), 0.72, far);
        return vec3(clamp(m * 0.6 + proc_fbm(q * 0.3) * 0.4, 0.0, 1.0), 0.0, m * (1.0 - far));
    }
    // brushed metal: long fine streaks along the face
    if (kind == 7) {
        let sy = uv.y / max(pm.k.y, 1e-4) * 60.0;
        let s = mix(proc_vnoise(vec3(uv.x / max(pm.k.y, 1e-4) * 0.4, sy, pm.t.y)), 0.5, smoothstep(0.5, 1.5, duv.y / max(pm.k.y, 1e-4) * 60.0));
        return vec3(s * 0.6 + proc_fbm(q * 0.2) * 0.4, 0.0, s * 0.15);
    }
    // plaster: soft trowel marks and fine bumps
    if (kind == 8) {
        let m = proc_fbm(q * 0.6);
        let fine = proc_vnoise(q * 18.0);
        return vec3(m, 0.0, m * 0.5 + fine * 0.2);
    }
    // noise: two colours by fractal noise
    let m = proc_fbm(q);
    return vec3(m, 0.0, m * 0.5);
}

// Where a surface is drawn: its point and normal in the mesh's own space and the world's, and how fast its normal turns
// (1 / metres: the raster's fwidth of the normal over the position's; a ray hit's, over its triangle's edges).
struct ProcAt {
    p: vec3<f32>,
    wp: vec3<f32>,
    wn: vec3<f32>,
    curve: f32,
}

// (colour, roughness) of the pattern with its use over it: dust on what faces up; dirt in the gaps, the hollows,
// undersides and along the floor line; edges worn lighter and smoother where hands and feet go
fn proc_drawn(pm: Proc, pat: vec3<f32>, at: ProcAt) -> vec4<f32> {
    let t = pat.x;
    let gap = pat.y;
    var c = mix(pm.a.rgb, pm.b.rgb, t);
    var rough = mix(pm.k.z, pm.k.w, t);
    c = mix(c, pm.gap_color.rgb, gap);
    rough = mix(rough, 0.95, gap);
    let wq = at.p / max(pm.k.y, 1e-4) * 0.7 + vec3(pm.t.y * 3.1);
    let up = smoothstep(0.55, 0.95, at.wn.y);
    let dust = clamp(up * pm.w.y * (0.55 + 0.45 * proc_fbm(wq * 2.0 + 30.0)), 0.0, 0.9);
    c = mix(c, pm.dust_color.rgb, dust);
    rough = mix(rough, 0.95, dust);
    let floor_line = 1.0 - smoothstep(0.0, 0.25, at.wp.y);
    let under = clamp(-at.wn.y, 0.0, 1.0);
    let dirt = clamp((gap * 0.8 + under * 0.5 + floor_line * 0.7 + smoothstep(0.6, 0.9, proc_fbm(wq * 0.8 + 50.0)) * 0.4) * pm.w.z, 0.0, 0.85) * (0.6 + 0.4 * proc_fbm(wq * 3.0 + 70.0));
    c = mix(c, pm.dirt_color.rgb, dirt);
    rough = mix(rough, 0.9, dirt);
    let edge = smoothstep(25.0, 90.0, at.curve) * pm.w.w * (0.5 + 0.5 * proc_fbm(wq * 4.0 + 90.0));
    c = mix(c, min(c * 1.35 + vec3(0.04), vec3(1.0)), edge);
    rough = mix(rough, rough * 0.6, edge);
    return vec4(c, rough);
}
