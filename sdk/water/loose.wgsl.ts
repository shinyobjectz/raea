// What loose water is worked out with on the chip: particles carry it, and a grid keeps it from being squeezed. Everything
// particles add up is whole numbers, so their order doesn't matter and a film comes out the same each time.
export const BLOCK = 4;
export const loose = /* wgsl */ `
struct Now {
  n: vec3u, count: u32,
  o: vec3f, h: f32,
  g: vec3f, dt: f32,
  still: f32, thick: f32, full: f32, shapes: u32,
  mouth: vec3f, wide: f32,
  going: vec3f, first: u32,
  last: u32, tick: u32, sides: u32, density: f32,
  bodies: u32, dots: u32, slip: f32, top: u32,
  fast: f32,
};
struct Body { at: vec4f, turn: vec4f, v: vec4f, w: vec4f, inertia: vec4f, dv: vec4f, dw: vec4f, spare: vec4f };
// kind: 0 ball, 1 box, 2 capsule, 3 cylinder, 4 cup (open at the top)
struct Shape { at: vec3f, body: i32, turn: vec4f, size: vec3f, kind: u32 };
const ONE = 65536.;
const WET = .3;
const BLOCK = ${BLOCK}u;

fn turned(q: vec4f, v: vec3f) -> vec3f { let t = 2. * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
fn unturned(q: vec4f, v: vec3f) -> vec3f { return turned(vec4f(-q.xyz, q.w), v); }
fn hash(a: u32) -> vec3f {
  var h = a * vec3u(747796405u, 2246822519u, 3266489917u) + 2891336453u;
  h = (h ^ (h >> vec3u(16u))) * 2246822519u; h = (h ^ (h >> vec3u(13u))) * 3266489917u;
  return vec3f(h ^ (h >> vec3u(16u))) / 4294967296.;
}
`;
/** How far a place is from the solids, and how what it touches moves. Needs `bodies`, and `shapes`: what they are, and after
 *  them which are near each block of cells, or every drop would have to ask about every one. */
export const solids = /* wgsl */ `
fn boxed(p: vec3f, b: vec3f) -> f32 { let q = abs(p) - b; return length(max(q, vec3f(0.))) + min(max(q.x, max(q.y, q.z)), 0.); }
fn round(p: vec3f, r: f32, half: f32) -> f32 { let d = vec2f(length(p.xz) - r, abs(p.y) - half); return min(max(d.x, d.y), 0.) + length(max(d, vec2f(0.))); }
fn shaped(s: Shape, p: vec3f) -> f32 {
  switch s.kind {
    case 0u: { return length(p) - s.size.x; }
    case 1u: { return boxed(p, s.size); }
    case 2u: { return length(p - vec3f(0., clamp(p.y, -s.size.y, s.size.y), 0.)) - s.size.x; }
    case 3u: { return round(p, s.size.x, s.size.y); }
    default: {
      // a wall round, and a floor
      let ring = vec2f(abs(length(p.xz) - (s.size.x - .5 * s.size.z)) - .5 * s.size.z, abs(p.y) - s.size.y);
      let wall = min(max(ring.x, ring.y), 0.) + length(max(ring, vec2f(0.)));
      return min(wall, round(p + vec3f(0., s.size.y - .5 * s.size.z, 0.), s.size.x, .5 * s.size.z));
    }
  }
}
struct Near { d: f32, v: vec3f, shape: i32 };
fn shape(i: u32) -> Shape {
  let a = shapes[3u * i]; let b = shapes[3u * i + 2u];
  return Shape(bitcast<vec3f>(a.xyz), bitcast<i32>(a.w), bitcast<vec4f>(shapes[3u * i + 1u]), bitcast<vec3f>(b.xyz), b.w);
}
fn word(i: u32) -> u32 { return shapes[i / 4u][i % 4u]; }
// where the list of what's near a place starts and ends
fn about(p: vec3f) -> vec2u {
  if (now.shapes == 0u) { return vec2u(0u); }
  let c = vec3u(clamp((p - now.o) / now.h, vec3f(0.), vec3f(now.n) - 1.)) / BLOCK; let m = (now.n + BLOCK - 1u) / BLOCK;
  let i = 12u * now.shapes + c.x + m.x * (c.y + m.y * c.z);
  return vec2u(word(i), word(i + 1u));
}
fn away(i: u32, p: vec3f) -> f32 {
  let s = shape(i);
  var q = p;
  if (s.body >= 0) { let b = bodies[s.body]; q = unturned(b.turn, p - b.at.xyz); }
  return shaped(s, unturned(s.turn, q - s.at));
}
fn moving(body: i32, p: vec3f) -> vec3f {
  if (body < 0) { return vec3f(0.); }
  let b = bodies[body];
  return b.v.xyz + cross(b.w.xyz, p - b.at.xyz);
}
fn nearest(p: vec3f) -> Near {
  var r = Near(1e6, vec3f(0.), -1);
  let near = about(p);
  for (var k = near.x; k < near.y; k++) { let i = word(k); let d = away(i, p); if (d < r.d) { r.d = d; r.shape = i32(i); } }
  if (r.shape >= 0) { r.v = moving(shape(u32(r.shape)).body, p); }
  return r;
}
`;
const grid = /* wgsl */ `
fn at(c: vec3u) -> u32 { return c.x + now.n.x * (c.y + now.n.y * c.z); }
fn cell(i: u32) -> vec3u { return vec3u(i % now.n.x, (i / now.n.x) % now.n.y, i / (now.n.x * now.n.y)); }
// how far the water's top is past the middle of a cell, towards one that's air, in cells
fn brim(full: f32, next: f32) -> f32 { return clamp(full - .5 + next, .2, 1.); }
fn within(c: vec3u) -> bool { return all(c > vec3u(0u)) && all(c < now.n - 1u); }
`;
const b = (i: number, kind: string, name: string, type: string) =>
  `@group(0) @binding(${i}) var<${kind}> ${name}: ${type};\n`;
const NOW = b(0, "uniform", "now", "Now"),
  read = "storage, read",
  write = "storage, read_write";

/** What a particle weighs on the grid: its speed on the faces of cells, and itself in their middles. */
export const spread = `${loose}${NOW}${b(1, write, "place", "array<vec4f>")}${b(2, write, "speed", "array<vec4f>")}${b(3, write, "sums", "array<atomic<i32>>")}${grid}
fn add(c: vec3f, k: u32, v: f32, weighs: bool) {
  let a = floor(c); let t = c - a; let s = 1. - t; let base = vec3u(a);
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u);
    let w = select(s.x, t.x, e.x == 1u) * select(s.y, t.y, e.y == 1u) * select(s.z, t.z, e.z == 1u);
    let i = at(base + e) * 7u + k;
    if (weighs) { atomicAdd(&sums[i], i32(round(w * v * ONE))); atomicAdd(&sums[i + 1u], i32(round(w * ONE))); }
    else { atomicAdd(&sums[i], i32(round(w * ONE))); }
  }
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= now.count) { return; }
  if (i >= now.first && i < now.last) {
    // poured this step: somewhere in the mouth, and somewhere along what falls out of it meanwhile
    let r = hash(i); let d = normalize(now.going);
    let a = normalize(cross(d, select(vec3f(1., 0., 0.), vec3f(0., 1., 0.), abs(d.x) > .9))); let c = cross(d, a);
    let q = sqrt(r.x) * now.wide; let turn = 6.2831853 * r.y;
    place[i] = vec4f(now.mouth + q * (cos(turn) * a + sin(turn) * c) + now.going * now.dt * r.z, 1.);
    speed[i] = vec4f(now.going, 0.);
  }
  if (place[i].w <= 0.) { return; }
  let v = speed[i].xyz + now.g * now.dt; speed[i] = vec4f(v, speed[i].w);
  let p = (place[i].xyz - now.o) / now.h;
  if (any(p < vec3f(1.)) || any(p > vec3f(now.n) - 1.)) { return; }
  // speeds are in cells a step, so the sums are as fine at any size
  let u = v * now.dt / now.h;
  add(p - vec3f(0., .5, .5), 0u, u.x, true);
  add(p - vec3f(.5, 0., .5), 2u, u.y, true);
  add(p - vec3f(.5, .5, 0.), 4u, u.z, true);
  add(p - vec3f(.5), 6u, 1., false);
}`;

/** The sums as speeds, and how much of each face is open. \`flow\` has x, y, z and how full the cell is. */
export const settle = `${loose}${NOW}${b(1, write, "sums", "array<i32>")}${b(2, write, "flow", "array<vec4f>")}${b(3, write, "before", "array<vec4f>")}${b(4, write, "open", "array<vec4f>")}${b(5, write, "wall", "array<vec4f>")}${b(6, read, "bodies", "array<Body>")}${b(7, read, "shapes", "array<vec4u>")}${grid}${solids}
fn take(i: u32) -> f32 { let v = f32(sums[i]); sums[i] = 0; return v; }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = cell(id.x + id.y * 64u * 65535u); let i = id.x + id.y * 64u * 65535u; if (c.z >= now.n.z) { return; }
  var v = vec3f(0.); var has = vec3f(0.);
  for (var k = 0u; k < 3u; k++) {
    let m = take(i * 7u + 2u * k); let w = take(i * 7u + 2u * k + 1u);
    if (w > 0.) { v[k] = m / w * now.h / now.dt; has[k] = 1.; }
  }
  let mass = take(i * 7u + 6u) / ONE / now.full;
  // the tank: a cell all round is wall, or nothing where a side is open
  var a = vec3f(1.); var s = vec3f(0.); var along = vec3f(0.);
  let p = now.o + vec3f(c) * now.h;
  var d = 1e6;
  if (now.shapes > 0u) {
    let mid = nearest(p + .5 * now.h); d = mid.d;
    if (d < 2. * now.h) {
      for (var k = 0u; k < 3u; k++) {
        var f = p + .5 * now.h; f[k] -= .5 * now.h;
        let near = nearest(f);
        a[k] = clamp(.5 + near.d / now.h, 0., 1.); s[k] = near.v[k];
        if (a[k] < .02) {
          var e = vec3f(0.); e[k] = .25 * now.h; let i = u32(near.shape);
          along[k] = step(abs(away(i, f + e) - away(i, f - e)) / (.5 * now.h), .7);
        }
      }
    }
  }
  for (var k = 0u; k < 3u; k++) {
    let low = c[k] <= 1u; let high = c[k] >= now.n[k] - 1u;
    let shut = select(now.sides == 1u, true, k == 1u);
    if ((low || high) && shut && !(k == 1u && high && now.top == 0u)) {
      a[k] = 0.; s[k] = 0.;
      if (c[k] != 1u) { d = min(d, -now.h); }
    }
  }
  // a face that's all wall goes as the wall does
  var was = v;
  for (var k = 0u; k < 3u; k++) {
    if (a[k] < .02) { a[k] = 0.; v[k] = s[k]; if (has[k] == 0.) { was[k] = s[k]; has[k] = 1.; } }
  }
  // what's spread into the wall itself is under no pressure, and says nothing of the water
  for (var k = 0u; k < 3u; k++) {
    for (var j = 0u; j < 3u; j++) {
      // nor is what runs along a solid held by it, unless it's thick
      if (along[k] == 1. && now.thick < .05) { has[k] = 0.; }
      if (j != k && (c[j] == 0u || c[j] == now.n[j] - 1u) && select(now.sides == 1u, true, j == 1u)) { has[k] = 0.; }
    }
  }
  // part of what's weighed for a cell by a wall is in the wall, where there's nothing
  let deep = clamp(d / now.h, -1., 1.);
  var room = max(.15, select(.5 * (1. + deep) * (1. + deep), 1. - .5 * (1. - deep) * (1. - deep), deep > 0.));
  for (var k = 0u; k < 3u; k++) {
    let shut = select(now.sides == 1u, true, k == 1u);
    if (shut && (c[k] == 1u || (c[k] == now.n[k] - 2u && !(k == 1u && now.top == 0u)))) { room *= .875; }
  }
  before[i] = vec4f(was, has.x + 2. * has.y + 4. * has.z);
  flow[i] = vec4f(v, mass / room);
  open[i] = vec4f(a, d);
  wall[i] = vec4f(s, 0.);
}`;

/** Thick liquid drags on itself: each face is drawn to those around it, a few times over. */
export const drag = `${loose}${NOW}${b(1, write, "flow", "array<vec4f>")}${b(2, read, "before", "array<vec4f>")}${b(3, read, "open", "array<vec4f>")}
override red = 0u;
${grid}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 64u * 65535u; let c = cell(i);
  if (c.z >= now.n.z || !within(c) || ((c.x + c.y + c.z) & 1u) != red) { return; }
  let mine = u32(before[i].w); var v = flow[i].xyz; let step = array(1u, now.n.x, now.n.x * now.n.y);
  for (var k = 0u; k < 3u; k++) {
    if (((mine >> k) & 1u) == 0u || open[i][k] == 0.) { continue; }
    var sum = 0.; var n = 0.;
    for (var j = 0u; j < 3u; j++) {
      for (var side = 0u; side < 2u; side++) {
        let o = select(i - step[j], i + step[j], side == 1u);
        if (((u32(before[o].w) >> k) & 1u) == 1u) { sum += flow[o][k]; n += 1.; }
      }
    }
    v[k] = (before[i][k] + now.thick * sum) / (1. + now.thick * n);
  }
  flow[i] = vec4f(v, flow[i].w);
}`;

/** How much more goes out of each cell than comes in, and what it's shared between. */
export const gather = `${loose}${NOW}${b(1, read, "flow", "array<vec4f>")}${b(2, read, "open", "array<vec4f>")}${b(3, read, "wall", "array<vec4f>")}${b(4, write, "asks", "array<vec2f>")}${grid}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 64u * 65535u; let c = cell(i); if (c.z >= now.n.z) { return; }
  asks[i] = vec2f(0.);
  if (!within(c) || flow[i].w < WET) { return; }
  let step = array(1u, now.n.x, now.n.x * now.n.y);
  var out = 0.; var sides = 0.; var inside = true;
  for (var k = 0u; k < 3u; k++) {
    let j = i + step[k]; let a = open[i][k]; let e = open[j][k];
    out += e * flow[j][k] + (1. - e) * wall[j][k] - a * flow[i][k] - (1. - a) * wall[i][k];
    let low = flow[i - step[k]].w; let high = flow[j].w;
    sides += select(a, a / brim(flow[i].w, low), low < WET) + select(e, e / brim(flow[i].w, high), high < WET);
    if ((a > .5 && low < WET) || (e > .5 && high < WET)) { inside = false; }
  }
  if (sides < .05) { return; }
  // where it has bunched up it's let out, and where it's thin inside it's drawn in, a little each step
  let full = flow[i].w; let deep = open[i].w / now.h;
  let off = select(max(0., full - 1.06), full - clamp(full, .96, 1.04), inside && deep >= .999);
  out -= clamp(off, -.25, .5) * .12 * now.h / now.dt;
  asks[i] = vec2f(-out, 1. / sides);
}`;

/** The pressure that evens it out: every other cell from those beside it, and then the rest. */
export const press = `${loose}${NOW}${b(1, read, "asks", "array<vec2f>")}${b(2, read, "open", "array<vec4f>")}${b(3, write, "push", "array<f32>")}
override red = 0u;
${grid}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 64u * 65535u; let c = cell(i);
  if (c.z >= now.n.z || ((c.x + c.y + c.z) & 1u) != red) { return; }
  let q = asks[i]; if (q.y == 0.) { push[i] = 0.; return; }
  let y = now.n.x; let z = now.n.x * now.n.y; let a = open[i];
  let sum = a.x * push[i - 1u] + open[i + 1u].x * push[i + 1u] + a.y * push[i - y] + open[i + y].y * push[i + y]
    + a.z * push[i - z] + open[i + z].z * push[i + z];
  push[i] = max(-.5, push[i] + 1.72 * ((q.x + sum) * q.y - push[i]));
}`;

/** The pressure taken off the speeds. */
export const ease = `${loose}${NOW}${b(1, write, "flow", "array<vec4f>")}${b(2, read, "open", "array<vec4f>")}${b(3, read, "push", "array<f32>")}${b(4, write, "before", "array<vec4f>")}${grid}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 64u * 65535u; let c = cell(i); if (c.z >= now.n.z || any(c == vec3u(0u))) { return; }
  let step = array(1u, now.n.x, now.n.x * now.n.y); var v = flow[i].xyz; var has = u32(before[i].w);
  for (var k = 0u; k < 3u; k++) {
    if (open[i][k] == 0.) { continue; }
    let o = i - step[k]; let here = flow[i].w; let there = flow[o].w; var by = push[i] - push[o];
    if (here < WET && there >= WET) { by /= brim(there, here); }
    if (there < WET && here >= WET) { by /= brim(here, there); }
    v[k] -= by;
  }
  flow[i] = vec4f(v, flow[i].w);
}`;

/** What the water does to each body: pressure over dots on its skin, and some drag along it. */
export const lean = `${loose}${NOW}${b(1, read, "flow", "array<vec4f>")}${b(2, read, "push", "array<f32>")}${b(3, read, "open", "array<vec4f>")}${b(4, read, "bodies", "array<Body>")}${b(5, read, "skin", "array<vec4f>")}${b(6, write, "felt", "array<atomic<i32>>")}${grid}
// where it is: place, area; which way out, body
fn pressed(p: vec3f) -> vec2f {
  let q = (p - now.o) / now.h - .5; let a = floor(q);
  if (any(a < vec3f(0.)) || any(a > vec3f(now.n) - 2.)) { return vec2f(0., -1.); }
  let t = q - a; let base = vec3u(a); var sum = 0.; var all = 0.; var wet = 0.;
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u); let i = at(base + e);
    if (open[i].w < -.5 * now.h) { continue; }
    let w = select(1. - t.x, t.x, e.x == 1u) * select(1. - t.y, t.y, e.y == 1u) * select(1. - t.z, t.z, e.z == 1u);
    sum += w * push[i]; all += w; wet += w * step(WET, flow[i].w);
  }
  if (all < .01) { return vec2f(0., -1.); }
  return vec2f(sum, wet) / all;
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= now.dots) { return; }
  let s = skin[2u * id.x]; let o = skin[2u * id.x + 1u]; let k = u32(o.w); let b = bodies[k]; if (b.at.w == 0.) { return; }
  let n = turned(b.turn, o.xyz); let r = turned(b.turn, s.xyz); let p = b.at.xyz + r;
  var near = pressed(p + n * now.h); let far = pressed(p + n * 2. * now.h);
  // what it is at the skin itself, from the two further out
  var q = max(0., near.x + clamp(near.x - far.x, -near.x, near.x) * step(.05, far.y));
  if (near.y < 0.) {
    // flat against something: water creeps in there, pressed as it is at that height beside the body
    var by = vec2f(0.); let away = normalize(vec2f(r.x + 1e-5, r.z)) * (b.dw.w + 1.5 * now.h);
    for (var j = 0u; j < 4u; j++) {
      let d = array(away, -away, vec2f(-away.y, away.x), vec2f(away.y, -away.x))[j];
      let up = max(p.y, now.o.y + 1.6 * now.h);
      let e = pressed(vec3f(b.at.x + d.x, up, b.at.z + d.y));
      if (e.y > .05) { by += vec2f(e.x + (up - p.y) / now.h * length(now.g) * now.dt * e.y, 1.); }
    }
    if (by.y == 0.) { return; }
    near = vec2f(by.x / by.y, .5); q = near.x;
  }
  if (near.y < .05) { return; }
  let c = vec3u(clamp((p + n * now.h - now.o) / now.h, vec3f(1.), vec3f(now.n) - 2.));
  let i = at(c); let u = .5 * (flow[i].xyz + vec3f(flow[at(c + vec3u(1u, 0u, 0u))].x, flow[at(c + vec3u(0u, 1u, 0u))].y, flow[at(c + vec3u(0u, 0u, 1u))].z));
  var along = u - b.v.xyz - cross(b.w.xyz, r); along -= n * dot(along, n);
  let j = -n * q * s.w * now.h * now.density + along * near.y * s.w * now.density * (now.slip * length(along) * now.dt + now.thick * now.h);
  // in shares of its own weight, so a cork and a ship count as finely
  let e = j * b.at.w; let t = cross(r, j) * b.at.w; let base = k * 8u;
  for (var x = 0u; x < 3u; x++) {
    atomicAdd(&felt[base + x], i32(round(clamp(e[x], -50., 50.) * 1048576.)));
    atomicAdd(&felt[base + 3u + x], i32(round(clamp(t[x], -50., 50.) * 1048576.)));
  }
  atomicAdd(&felt[base + 6u], i32(round(s.w * near.y / b.dv.w * ONE)));
}`;

/** Bodies go on between a film's frames as the water has them, so it isn't pushed by where they were. */
export const carry = `${loose}${NOW}${b(1, write, "bodies", "array<Body>")}${b(2, write, "felt", "array<i32>")}
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id: vec3u) {
  let k = id.x; if (k >= now.bodies) { return; }
  var b = bodies[k]; var f: array<f32, 7>;
  for (var i = 0u; i < 7u; i++) { f[i] = f32(felt[k * 8u + i]); felt[k * 8u + i] = 0; }
  if (b.at.w > 0.) {
    let wet = clamp(f[6] / ONE, 0., 1.);
    // water has to move out of its way, which makes a light thing slower to start
    let share = 1. / (1. + .6 * wet * b.v.w * now.density * b.at.w);
    let dv = (vec3f(f[0], f[1], f[2]) / 1048576. + now.g * now.dt) * share - now.g * now.dt;
    let t = unturned(b.turn, vec3f(f[3], f[4], f[5]) / 1048576. / b.at.w);
    let dw = turned(b.turn, t * b.inertia.xyz) * share;
    b.v = vec4f(b.v.xyz + dv + now.g * now.dt, b.v.w); b.w = vec4f(b.w.xyz + dw, wet);
    b.dv = vec4f(b.dv.xyz + dv, b.dv.w); b.dw = vec4f(b.dw.xyz + dw, b.dw.w); b.spare.x = max(b.spare.x, wet);
  }
  b.at = vec4f(b.at.xyz + b.v.xyz * now.dt, b.at.w);
  let w = b.w.xyz * now.dt * .5; let q = b.turn;
  b.turn = normalize(q + vec4f(w * q.w + cross(w, q.xyz), -dot(w, q.xyz)));
  bodies[k] = b;
}`;

/** Each particle goes as the grid does, and keeps some of how it went itself. */
export const go = `${loose}${NOW}${b(1, write, "place", "array<vec4f>")}${b(2, write, "speed", "array<vec4f>")}${b(3, read, "flow", "array<vec4f>")}${b(4, read, "before", "array<vec4f>")}${b(5, read, "open", "array<vec4f>")}${b(6, read, "bodies", "array<Body>")}${b(7, read, "shapes", "array<vec4u>")}${b(8, write, "looks", "array<vec4f>")}${grid}${solids}
struct Seen { next: f32, was: f32 };
fn see(c: vec3f, k: u32, or: f32) -> Seen {
  let a = floor(c); let t = c - a; let base = vec3u(a); var n = 0.; var w = 0.; var all = 0.;
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u); let i = at(base + e); let b = before[i];
    if (((u32(b.w) >> k) & 1u) == 0u) { continue; }
    let s = select(1. - t.x, t.x, e.x == 1u) * select(1. - t.y, t.y, e.y == 1u) * select(1. - t.z, t.z, e.z == 1u);
    n += s * flow[i][k]; w += s * b[k]; all += s;
  }
  if (all < .001) { return Seen(or, or); }
  return Seen(n / all, w / all);
}
fn gone(i: u32) { place[i] = vec4f(0., -1e5, 0., 0.); speed[i] = vec4f(0.); }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= now.count || place[i].w <= 0.) { return; }
  let x = place[i].xyz; var v = speed[i].xyz; var foam = speed[i].w;
  let p = (x - now.o) / now.h; let top = vec3f(now.n) - 1.;
  if (any(p < vec3f(1.)) || any(p > top)) {
    // over the brim or off the edge: it only falls, until it's out of sight
    let q = x + v * now.dt; if (p.y < -30.) { gone(i); return; }
    place[i] = vec4f(q, .5); speed[i] = vec4f(v, foam * .98); return;
  }
  let sx = see(p - vec3f(0., .5, .5), 0u, v.x); let sy = see(p - vec3f(.5, 0., .5), 1u, v.y); let sz = see(p - vec3f(.5, .5, 0.), 2u, v.z);
  let next = vec3f(sx.next, sy.next, sz.next); let was = vec3f(sx.was, sy.was, sz.was);
  // how full it is here, and which way that rises
  let m = p - .5; let a = floor(m); let t = m - a; let base = vec3u(a); var rho = 0.; var slope = vec3f(0.); var by = 1e6;
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u); let c = at(base + e); let w = select(1. - t, t, e == vec3u(1u));
    let solid = open[c].w < 0. || (base + e).y == 0u; let f = select(min(flow[c].w, 1.), 1., solid);
    rho += w.x * w.y * w.z * flow[c].w; by = min(by, open[c].w);
    slope += f * vec3f(select(-1., 1., e.x == 1u) * w.y * w.z, select(-1., 1., e.y == 1u) * w.x * w.z, select(-1., 1., e.z == 1u) * w.x * w.y);
  }
  let slid = v - was;
  // on its own in the air it flies as it was going; in the water it goes along with it
  v = mix(v + next - was, next, now.still);
  let carried = mix(v, next, smoothstep(.15, .7, rho));
  var q = x + carried * now.dt;
  // out of anything solid, and no longer into it
  let skin = .2 * now.h;
  if (now.shapes > 0u && by < 3. * now.h) {
    let near = about(x);
    for (var k = near.x; k < near.y; k++) {
      let s = word(k); let d = away(s, q); if (d >= skin) { continue; }
      let e = .25 * now.h;
      let n = normalize(vec3f(away(s, q + vec3f(e, 0., 0.)) - away(s, q - vec3f(e, 0., 0.)), away(s, q + vec3f(0., e, 0.)) - away(s, q - vec3f(0., e, 0.)), away(s, q + vec3f(0., 0., e)) - away(s, q - vec3f(0., 0., e))) + vec3f(0., 1e-6, 0.));
      q += n * (skin - d); let u = moving(shape(s).body, q); v -= n * min(0., dot(v - u, n));
    }
  }
  let low = now.o + now.h * 1.02; let high = now.o + (vec3f(now.n) - 1.02) * now.h;
  for (var k = 0u; k < 3u; k++) {
    let shut = k == 1u || now.sides == 1u;
    if (shut && q[k] < low[k]) { q[k] = low[k]; v[k] = max(0., v[k]); }
    if (shut && !(k == 1u && now.top == 0u) && q[k] > high[k]) { q[k] = high[k]; v[k] = min(0., v[k]); }
  }
  // nothing here could send it off faster than it falls or is thrown
  let fast = length(v) / min(now.fast, 3. * now.h / now.dt); if (fast > 1.) { v /= fast; }
  // air is caught where it tumbles at the top, and rises out again: small or slow, its skin holds and none is
  let wild = smoothstep(.6, 6., dot(slid, slid) / max(length(now.g) * now.h, .2)) * (1. - smoothstep(.75, 1.1, rho)) * smoothstep(.12, .4, rho);
  foam = clamp(foam * exp(-now.dt / .5) + wild * now.dt * 9., 0., 1.);
  place[i] = vec4f(q, clamp(.45 + .6 * smoothstep(.04, .5, rho), .4, 1.));
  speed[i] = vec4f(v, foam);
  // flattened along the way out, so a sheet is a sheet and not beads
  let long = length(slope); let fit = smoothstep(.12, .55, long) * smoothstep(.1, .4, rho); let r = 1. + .3 * fit;
  var n = select(vec3f(0., 0., 1.), slope / max(long, 1e-4), long > 1e-3); if (n.z < 0.) { n = -n; }
  looks[2u * i] = vec4f(r, r, 1. / (r * r), 1.);
  looks[2u * i + 1u] = normalize(vec4f(-n.y, n.x, 0., 1. + n.z));
}`;

/** What draws it is given its shape and its foam apart. */
export const dress = `${loose}${NOW}${b(1, read, "speed", "array<vec4f>")}${b(2, read, "looks", "array<vec4f>")}${b(3, write, "wide", "array<vec4f>")}${b(4, write, "turn", "array<vec4f>")}${b(5, write, "foam", "array<f32>")}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= now.count) { return; }
  let l = looks[2u * i];
  wide[i] = select(vec4f(1.), l, l.w > 0.); turn[i] = select(vec4f(0., 0., 0., 1.), looks[2u * i + 1u], l.w > 0.);
  foam[i] = speed[i].w;
}`;

const fine = /* wgsl */ `
fn spot(c: vec3u) -> u32 { return c.x + 2u * now.n.x * (c.y + 2u * now.n.y * c.z); }
`;
/** Drops counted twice as finely, to see where they bunch. */
export const crowd = `${loose}${NOW}${b(1, read, "place", "array<vec4f>")}${b(2, write, "many", "array<atomic<i32>>")}${fine}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= now.count || place[i].w <= 0.) { return; }
  let p = (place[i].xyz - now.o) / now.h * 2. - .5; let a = floor(p);
  if (any(a < vec3f(0.)) || any(a > 2. * vec3f(now.n) - 2.)) { return; }
  let t = p - a; let s = 1. - t;
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u);
    let w = select(s.x, t.x, e.x == 1u) * select(s.y, t.y, e.y == 1u) * select(s.z, t.z, e.z == 1u);
    atomicAdd(&many[spot(vec3u(a) + e)], i32(round(w * ONE)));
  }
}`;
/** Each moves a little from where it's crowded to where it isn't, so they lie evenly and don't line up along a wall. */
export const part = `${loose}${NOW}${b(1, write, "place", "array<vec4f>")}${b(2, read, "many", "array<i32>")}${b(3, read, "open", "array<vec4f>")}${grid}${fine}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= now.count || place[i].w <= 0.) { return; }
  let p = (place[i].xyz - now.o) / now.h * 2. - .5; let a = floor(p);
  if (any(a < vec3f(2.)) || any(a > 2. * vec3f(now.n) - 4.)) { return; }
  let t = p - a; var up = vec3f(0.);
  for (var j = 0u; j < 8u; j++) {
    let e = vec3u(j & 1u, (j >> 1u) & 1u, j >> 2u); let c = vec3u(a) + e; let w = select(1. - t, t, e == vec3u(1u));
    let f = max(0., f32(many[spot(c)]) / ONE - 1.) + select(0., .5, open[at(c / 2u)].w < 0.);
    up += f * vec3f(select(-1., 1., e.x == 1u) * w.y * w.z, select(-1., 1., e.y == 1u) * w.x * w.z, select(-1., 1., e.z == 1u) * w.x * w.y);
  }
  let far = length(up); if (far < 1e-4) { return; }
  let q = place[i].xyz - up / far * min(.2 * far, .12) * .5 * now.h;
  let low = now.o + now.h * 1.02; let high = now.o + (vec3f(now.n) - 1.02) * now.h;
  place[i] = vec4f(clamp(q, low, high), place[i].w);
}`;
