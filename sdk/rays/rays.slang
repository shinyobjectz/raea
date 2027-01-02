// A scene drawn by following its light, and the picture made smooth after. This one source is made into what each chip runs
// best: `trace` asks the chip's own ray tracing what a ray meets, and for WebGPU (rays.sh) a tree of boxes
// is walked here. ../rays.ts fills these and picks between the two.
struct Point { float4 p; float4 n; };                    // where it is and its u, which way it faces and its v
struct Thing { float4 r[3]; float4 was[3]; uint4 of; };  // object to world, now and a frame ago; its shape's first triangle and tree,
                                                         // first material, and which shape, with the top bit if it lets light through
struct Stuff {
  float4 ink;    // colour, roughness
  float4 kind;   // metal, how much light goes through, how much it bends, opacity
  float4 glow;   // what it gives off, and 1 where nothing lights it
  float4 takes;  // what's lost of light in it, by the length; 1 where it's seen from both sides
  float4 maps;   // pictures of its colour, its roughness and metal, its bumps and its glow, or -1
};
struct Lamp { float4 at; float4 x; float4 y; float4 to; float4 gives; };  // its kind; half its sides; its area; where it points
struct Eye { float4 x, y, z, p; };                                        // half the view's width and height are in x.w and y.w
struct Job {
  Eye now, was;
  float4 sky, ground, up;  // what comes from where there's nothing; in ground.w, whether anything lets light through
  uint w, h, paths, seed;
  uint lamps, bounces;
  uint step;   // how far apart neighbours are, or the row it starts at
  uint first;  // whether there was no frame before
  uint moments, things;  // how many times over the things are there, each time where they are a little later; how many they are
  float open;  // how much of the time since the frame before the shutter's open for
};
/** What a dot is of, for smoothing: 32 bytes. */
struct Dot { uint2 light; uint facing; float far; uint moved, thing, ink; float luck; };  // luck: how far off its light may be

[[vk::binding(0)]] ConstantBuffer<Job> job;
#ifdef CHIP
// one for each moment: Metal has no lists of them
[[vk::binding(1)]] RaytracingAccelerationStructure world0;
[[vk::binding(24)]] RaytracingAccelerationStructure world1;
[[vk::binding(25)]] RaytracingAccelerationStructure world2;
[[vk::binding(26)]] RaytracingAccelerationStructure world3;
[[vk::binding(27)]] RaytracingAccelerationStructure world4;
[[vk::binding(28)]] RaytracingAccelerationStructure world5;
[[vk::binding(29)]] RaytracingAccelerationStructure world6;
[[vk::binding(30)]] RaytracingAccelerationStructure world7;
#else
[[vk::binding(1)]] StructuredBuffer<float4> boxes;       // two each: the least corner and what's first, the most and how many
#endif
[[vk::binding(2)]] StructuredBuffer<Point> points;
[[vk::binding(3)]] StructuredBuffer<uint4> triangles;    // three points, and which of the shape's materials
[[vk::binding(4)]] StructuredBuffer<Thing> things;
[[vk::binding(5)]] StructuredBuffer<Stuff> stuffs;
[[vk::binding(6)]] StructuredBuffer<Lamp> lamps;
[[vk::binding(7)]] StructuredBuffer<uint> pictures;      // eight about each, then all their dots
[[vk::binding(8)]] RWStructuredBuffer<Dot> dots;

/** Which of the moments this way of light is in. */
static uint moment;
Thing thing(uint i) { return things[moment * job.things + i]; }

static const float PI = 3.14159265;
static const float FAR = 1e9;
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u, w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float bright(float3 c) { return dot(c, float3(0.3, 0.6, 0.1)); }
// Dice that fall evenly: one Sobol sequence, scrambled as Owen has it, wound through the picture, so the ways of a dot and of
// those round it share out every choice between them. Each choice has a throw of its own, by how many came before it.
static uint dice, way, throws;
uint owen(uint x, uint by) {
  x = reversebits(x) + by; x ^= x * 0x6c50b47cu; x ^= x * 0xb82f1e52u; x ^= x * 0xc7afe638u; x ^= x * 0x8d22f6e6u;
  return reversebits(x);
}
uint winds(uint x) { x = (x | (x << 8)) & 0x00ff00ffu; x = (x | (x << 4)) & 0x0f0f0f0fu; x = (x | (x << 2)) & 0x33333333u; return (x | (x << 1)) & 0x55555555u; }
float chance() { uint h = pcg(dice + throws++); return float(owen(reversebits(owen(way, h)), h * 0x9e3779b1u) >> 8) / 16777216.0; }
float2 chances() {
  uint h = pcg(dice + throws++), i = owen(way, h), y = 0;
  for (uint v = 1u << 31, n = i; n != 0; n >>= 1, v ^= v >> 1) if ((n & 1) != 0) y ^= v;
  return float2(owen(reversebits(i), h * 0x9e3779b1u) >> 8, owen(y, h * 0x85ebca6bu) >> 8) / 16777216.0;
}

// ---- what a ray meets
struct Hit { float t; uint thing, triangle; float2 uv; };
static const uint SOLID = 1, LETS = 2, ALL = 3;  // things that let no light through, those that let some, and both
#ifdef CHIP
// on a Mac Metal's own `intersector`, and not the query every other has: Apple's chips hold less for one while it's searching, and it's faster
/** How far off it is, whose it is, and which triangle; where on that is in uv. */
uint3 asks_metal(RaytracingAccelerationStructure w0, RaytracingAccelerationStructure w1, RaytracingAccelerationStructure w2, RaytracingAccelerationStructure w3, RaytracingAccelerationStructure w4, RaytracingAccelerationStructure w5, RaytracingAccelerationStructure w6, RaytracingAccelerationStructure w7,
                 uint when, float3 o, float3 d, float far, bool any, uint which, inout float2 uv) {
  __requirePrelude(R"(
typedef raytracing::instance_acceleration_structure World;
uint3 asks_chip(World w0, World w1, World w2, World w3, World w4, World w5, World w6, World w7, uint when, float3 o, float3 d, float far, bool any, uint which, thread float2* uv) {
  raytracing::intersector<raytracing::triangle_data, raytracing::instancing> i;
  i.assume_geometry_type(raytracing::geometry_type::triangle); i.force_opacity(raytracing::forced_opacity::opaque);
  i.accept_any_intersection(any);
  World w = w0;
  switch (when) { case 1: w = w1; break; case 2: w = w2; break; case 3: w = w3; break; case 4: w = w4; break; case 5: w = w5; break; case 6: w = w6; break; case 7: w = w7; break; }
  auto h = i.intersect(raytracing::ray(o, d, 0, far), w, which);
  if (h.type == raytracing::intersection_type::none) return uint3(0, 0xffffffffu, 0);
  *uv = h.triangle_barycentric_coord;
  return uint3(as_type<uint>(h.distance), h.instance_id, h.primitive_id);
})");
  __intrinsic_asm "asks_chip";
}
uint3 asks(float3 o, float3 d, float far, bool any, uint which, inout float2 uv) {
  __target_switch {
  case metal: return asks_metal(world0, world1, world2, world3, world4, world5, world6, world7, moment, o, d, far, any, which, uv);
  default:
    RayQuery<RAY_FLAG_FORCE_OPAQUE | RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES> q;
    RayDesc ray = {o, 0, d, far}; uint how = any ? RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH : RAY_FLAG_NONE;
    switch (moment) {
    case 1: q.TraceRayInline(world1, how, which, ray); break;
    case 2: q.TraceRayInline(world2, how, which, ray); break;
    case 3: q.TraceRayInline(world3, how, which, ray); break;
    case 4: q.TraceRayInline(world4, how, which, ray); break;
    case 5: q.TraceRayInline(world5, how, which, ray); break;
    case 6: q.TraceRayInline(world6, how, which, ray); break;
    case 7: q.TraceRayInline(world7, how, which, ray); break;
    default: q.TraceRayInline(world0, how, which, ray); break;
    }
    while (q.Proceed()) {}
    if (q.CommittedStatus() != COMMITTED_TRIANGLE_HIT) return uint3(0, 0xffffffffu, 0);
    uv = q.CommittedTriangleBarycentrics();
    return uint3(asuint(q.CommittedRayT()), q.CommittedInstanceIndex(), q.CommittedPrimitiveIndex());
  }
}
bool meets(float3 o, float3 d, float far, bool any, uint which, out Hit h) {
  h = {};
  uint3 k = asks(o, d, far, any, which, h.uv);
  if (k.y == 0xffffffffu) return false;
  h.t = asfloat(k.x); h.thing = k.y; h.triangle = k.z + thing(k.y).of.x;
  return true;
}
#else
float enters(uint k, float3 o, float3 i, float far) {
  float3 p = (boxes[k * 2].xyz - o) * i, q = (boxes[k * 2 + 1].xyz - o) * i, x = min(p, q), y = max(p, q);
  float a = max(max(x.x, x.y), max(x.z, 0.0)), b = min(min(y.x, y.y), min(y.z, far));
  return a <= b * 1.0000004 ? a : 1e30;
}
/** Down the tree round the things, and into each thing's own, in its own space. */
bool meets(float3 o, float3 d, float far, bool any, uint which, out Hit h) {
  h = {}; h.t = far;
  bool got = false;
  uint stack[48]; int n = 1; stack[0] = 0;
  int inner = -1; uint now = 0;
  float3 O = o, D = d, I = 1 / d;
  while (n > 0) {
    if (inner >= 0 && n <= inner) { inner = -1; O = o; D = d; I = 1 / d; }
    uint k = stack[--n], first = asuint(boxes[k * 2].w), many = asuint(boxes[k * 2 + 1].w);
    if (many == 0) {
      float a = enters(first, O, I, h.t), b = enters(first + 1, O, I, h.t);
      bool near = a <= b;
      if (max(a, b) < 1e30) stack[n++] = near ? first + 1 : first;
      if (min(a, b) < 1e30) stack[n++] = near ? first : first + 1;
    } else if (inner < 0) {
      now = first;
      Thing s = thing(now);
      if ((which & (1 + (s.of.w >> 31))) == 0) continue;
      float3x3 m = float3x3(s.r[0].xyz, s.r[1].xyz, s.r[2].xyz);
      float3 a = float3(m[0].x, m[1].x, m[2].x), b = float3(m[0].y, m[1].y, m[2].y), c = float3(m[0].z, m[1].z, m[2].z);
      float3 bc = cross(b, c), ca = cross(c, a), ab = cross(a, b), from = o - float3(s.r[0].w, s.r[1].w, s.r[2].w);
      float det = dot(a, bc);
      if (abs(det) < 1e-30) continue;
      O = float3(dot(from, bc), dot(from, ca), dot(from, ab)) / det;
      D = float3(dot(d, bc), dot(d, ca), dot(d, ab)) / det;
      I = 1 / D;
      inner = n; stack[n++] = s.of.y;
    } else {
      for (uint i = first; i < first + many; i++) {
        uint4 t = triangles[i];
        float3 p = points[t.x].p.xyz, e = points[t.y].p.xyz - p, f = points[t.z].p.xyz - p, P = cross(D, f);
        float det = dot(e, P);
        if (det == 0) continue;
        float3 T = O - p, Q = cross(T, e);
        float u = dot(T, P) / det, v = dot(D, Q) / det, z = dot(f, Q) / det;
        if (u < 0 || v < 0 || u + v > 1 || z <= 0 || z >= h.t) continue;
        h.t = z; h.uv = float2(u, v); h.triangle = i; h.thing = now; got = true;
        if (any) return true;
      }
    }
  }
  return got;
}
#endif

// ---- what's there
/** A picture's colour at a place, between its four nearest dots. */
float4 picture(int which, float2 uv) {
  uint k = uint(which) * 8, at = pictures[k], w = pictures[k + 1], h = pictures[k + 2], how = pictures[k + 3];
  uv = uv * float2(asfloat(pictures[k + 4]), asfloat(pictures[k + 5])) + float2(asfloat(pictures[k + 6]), asfloat(pictures[k + 7]));
  float2 p = ((how & 2) != 0 ? saturate(uv) : uv - floor(uv)) * float2(w, h) - 0.5, f = p - floor(p);
  int2 q = int2(floor(p));
  if ((how & 8) != 0) f = round(f);  // its dots are to be seen
  float4 all = 0;
  for (int i = 0; i < 4; i++) {
    int2 r = q + int2(i & 1, i >> 1), size = int2(w, h);
    r = (how & 2) != 0 ? clamp(r, 0, size - 1) : (r + size) % size;
    uint c = pictures[at + uint(r.y) * w + uint(r.x)];
    float4 one = float4(c & 255, (c >> 8) & 255, (c >> 16) & 255, c >> 24) / 255.0;
    if ((how & 4) != 0) one.a = 1;
    if ((how & 1) != 0) one.rgb = select(one.rgb <= 0.04045, one.rgb / 12.92, pow((one.rgb + 0.055) / 1.055, 2.4));
    all += one * ((i & 1) != 0 ? f.x : 1 - f.x) * ((i >> 1) != 0 ? f.y : 1 - f.y);
  }
  return all;
}
struct Place { float3 p, flat, n, ink, glow, takes; float rough, metal, through, bends, opacity; bool out, unlit; };
float3 turned(Thing s, float3 n) {
  float3 a = float3(s.r[0].x, s.r[1].x, s.r[2].x), b = float3(s.r[0].y, s.r[1].y, s.r[2].y), c = float3(s.r[0].z, s.r[1].z, s.r[2].z);
  float3 m = cross(b, c) * n.x + cross(c, a) * n.y + cross(a, b) * n.z;
  return dot(a, cross(b, c)) < 0 ? -m : m;
}
Place place(Hit h, float3 o, float3 d) {
  Place x; Thing s = thing(h.thing); uint4 t = triangles[h.triangle];
  Point a = points[t.x], b = points[t.y], c = points[t.z];
  float3 w = float3(1 - h.uv.x - h.uv.y, h.uv);
  x.p = o + d * h.t;
  x.flat = normalize(turned(s, cross(b.p.xyz - a.p.xyz, c.p.xyz - a.p.xyz)));
  x.n = normalize(turned(s, a.n.xyz * w.x + b.n.xyz * w.y + c.n.xyz * w.z));
  float2 uv = float2(a.p.w, a.n.w) * w.x + float2(b.p.w, b.n.w) * w.y + float2(c.p.w, c.n.w) * w.z;
  Stuff m = stuffs[s.of.z + t.w];
  x.ink = m.ink.rgb; x.rough = m.ink.w; x.metal = m.kind.x; x.through = m.kind.y; x.bends = m.kind.z; x.opacity = m.kind.w;
  x.glow = m.glow.rgb; x.unlit = m.glow.w > 0; x.takes = m.takes.rgb;
  if (m.maps.x >= 0) { float4 k = picture(int(m.maps.x), uv); x.ink *= k.rgb; x.opacity *= k.a; }
  if (m.maps.y >= 0) { float4 k = picture(int(m.maps.y), uv); x.rough *= k.g; x.metal *= k.b; }
  if (m.maps.w >= 0) x.glow *= picture(int(m.maps.w), uv).rgb;
  if (m.maps.z >= 0) {
    float3 e = b.p.xyz - a.p.xyz, f = c.p.xyz - a.p.xyz;
    float2 g = float2(b.p.w, b.n.w) - float2(a.p.w, a.n.w), k = float2(c.p.w, c.n.w) - float2(a.p.w, a.n.w);
    float det = g.x * k.y - k.x * g.y;
    if (abs(det) > 1e-12) {
      float3 u = (e * k.y - f * g.y) / det;
      u = float3(dot(s.r[0].xyz, u), dot(s.r[1].xyz, u), dot(s.r[2].xyz, u));
      u = normalize(u - x.n * dot(u, x.n));
      float3 v = cross(x.n, u) * (det < 0 ? -1.0 : 1.0), q = picture(int(m.maps.z), uv).xyz * 2 - 1;
      x.n = normalize(u * q.x + v * q.y + x.n * q.z);
    }
  }
  x.out = dot(x.flat, d) > 0;
  if (x.out) { x.flat = -x.flat; x.n = -x.n; if (m.takes.w == 0 && x.through == 0) x.opacity = 0; }
  // a face that bends away from who sees it is brought back to its edge
  float k = dot(x.n, -d);
  if (k < 1e-3) x.n = normalize(x.n - d * (1e-3 - k));
  x.rough = clamp(x.rough, 0.03, 1.0);
  return x;
}

// ---- how light leaves it
void across(float3 n, out float3 a, out float3 b) {
  float s = n.z >= 0 ? 1.0 : -1.0, k = -1.0 / (s + n.z), m = n.x * n.y * k;
  a = float3(1 + s * n.x * n.x * k, s * m, -s * n.x); b = float3(m, s + n.y * n.y * k, -n.y);
}
float spread(float nh, float a) { float a2 = a * a, x = nh * nh * (a2 - 1) + 1; return a2 / max(PI * x * x, 1e-12); }
float hidden(float nv, float a) { return 2 * nv / max(nv + sqrt(a * a + (1 - a * a) * nv * nv), 1e-9); }
float3 shine(Place x) { return lerp(float3(0.04), x.ink, x.metal); }
float3 edge(float3 f0, float c) { return f0 + (1 - f0) * pow(saturate(1 - c), 5.0); }
float shiny(Place x, float3 v) {
  float3 f = edge(shine(x), dot(x.n, v)), d = x.ink * (1 - x.metal);
  float a = dot(f, float3(0.33)), b = dot(d, float3(0.33));
  return clamp(a / max(a + b, 1e-4), 0.15, 1.0);
}
/** What it sends from l to v, times the slant, and how likely `bounce` was to go there. */
float4 sends(Place x, float3 v, float3 l) {
  float nl = dot(x.n, l), nv = dot(x.n, v);
  if (nl <= 0 || nv <= 0 || dot(x.flat, l) <= 0) return 0;
  float a = x.rough * x.rough; float3 h = normalize(v + l);
  float d = spread(saturate(dot(x.n, h)), a), g = hidden(nv, a), s = shiny(x, v);
  float3 f = edge(shine(x), dot(v, h));
  return float4(f * (d * g * hidden(nl, a) / (4 * nv)) + (1 - f) * x.ink * (1 - x.metal) * nl / PI,
                s * d * g / (4 * nv) + (1 - s) * nl / PI);
}
/** A small face of a rough one, as somebody at v sees them. */
float3 facet(float3 n, float a, float3 v) {
  float3 t, b; across(n, t, b);
  float3 w = normalize(float3(a * dot(v, t), a * dot(v, b), dot(v, n)));
  float2 k = chances(); float turn = k.x * 2 * PI, z = (1 - k.y) * (1 + w.z) - w.z, r = sqrt(saturate(1 - z * z));
  float3 c = float3(r * cos(turn), r * sin(turn), z) + w, h = normalize(float3(a * c.x, a * c.y, max(1e-6, c.z)));
  return normalize(t * h.x + b * h.y + n * h.z);
}
float3 bounce(Place x, float3 v) {
  if (chance() < shiny(x, v)) return reflect(-v, facet(x.n, x.rough * x.rough, v));
  float3 t, b; across(x.n, t, b);
  float2 k = chances(); float u = k.x, turn = k.y * 2 * PI, r = sqrt(u);
  return normalize(t * (r * cos(turn)) + b * (r * sin(turn)) + x.n * sqrt(1 - u));
}

// ---- where light comes from
float3 sky(float3 d) { return lerp(job.ground.rgb, job.sky.rgb, dot(d, job.up.xyz) * 0.5 + 0.5); }
/** What of a lamp's light gets by. */
float3 passes(float3 o, float3 d, float far) {
  Hit h;
  if (meets(o, d, far, true, SOLID, h)) return 0;
  if (job.ground.w == 0) return 1;
  float3 left = 1;
  for (int i = 0; i < 12; i++) {
    if (!meets(o, d, far, false, LETS, h)) return left;
    Place x = place(h, o, d);
    left *= lerp(1.0, x.through * (x.out ? exp(-x.takes * h.t) : x.ink), x.opacity);
    if (max(left.r, max(left.g, left.b)) < 1e-3) return 0;
    float on = max(1e-4, h.t * 1e-5);
    o = x.p + d * on; far -= h.t + on;
  }
  return 0;
}
/** How much less there is of a lamp's light this far off, and this far from where it points. */
float reach(Lamp e, float far, float c) {
  float k = pow(max(far, 0.01), -e.x.x);
  if (e.x.y > 0) { float z = saturate(1 - pow(far / e.x.y, 4.0)); k *= z * z; }
  return e.at.w == 3 ? k * smoothstep(e.y.x, e.y.y, c) : k;
}
/** About how much light a face at p gets from a lamp with nothing between, which is how often it's asked. */
float asked(Lamp e, float3 p, float3 n) {
  float much = bright(e.gives.rgb);
  if (e.at.w == 2) return much * saturate(0.02 - dot(n, e.to.xyz));
  float3 v = e.at.xyz - p; float far = length(v);
  if (e.at.w == 1 || e.at.w == 3) return much * reach(e, far, -dot(v, e.to.xyz) / far) * saturate(dot(v, n) / far);
  float xx = dot(e.x.xyz, e.x.xyz), yy = dot(e.y.xyz, e.y.xyz), wide = sqrt(xx + yy), over = -dot(v, e.to.xyz);
  if (over <= 0) return 0;
  // from its nearest point, or a wide one that's close would seem far off
  v += e.x.xyz * clamp(-dot(v, e.x.xyz) / xx, -1.0, 1.0) + e.y.xyz * clamp(-dot(v, e.y.xyz) / yy, -1.0, 1.0);
  float near = length(v), all = e.x.w * over;
  return much * all / (near * near * near + all) * saturate((dot(e.at.xyz - p, n) + wide) / (far + wide));
}
/** Where a way bounced, what all the lamps would give there, and how likely it was to go where it did. */
struct From { float3 p, n; float whole, was; };
/** What counts of a lamp's light when a way that bounced comes upon it, as it could have been asked for as well. */
float upon(From b, Lamp l, float3 at) {
  if (b.was >= 1e6 || b.whole <= 0) return 1;
  float3 v = at - b.p; float far = length(v);
  float p = far * far / (max(abs(dot(v / far, l.to.xyz)), 1e-6) * l.x.w) * asked(l, b.p, b.n) / b.whole;
  return b.was * b.was / (b.was * b.was + p * p);
}
/** The flat lamps that a ray meets before anything else. */
float3 lamp(float3 o, float3 d, float far, From b) {
  float3 got = 0;
  for (uint i = 0; i < job.lamps; i++) {
    Lamp l = lamps[i];
    if (l.at.w != 0) continue;
    float c = -dot(d, l.to.xyz);
    if (c <= 0) continue;
    float t = dot(o - l.at.xyz, l.to.xyz) / c;
    if (t <= 0 || t >= far) continue;
    float3 q = o + d * t - l.at.xyz;
    if (abs(dot(q, l.x.xyz)) > dot(l.x.xyz, l.x.xyz) || abs(dot(q, l.y.xyz)) > dot(l.y.xyz, l.y.xyz)) continue;
    got += l.gives.rgb * upon(b, l, o + d * t);
  }
  return got;
}
float3 lit(Place x, float3 v, float3 from, out float whole) {
  whole = 0; float mine = 0, u = chance(); uint k = 0;
  for (uint i = 0; i < job.lamps; i++) {
    float w = asked(lamps[i], from, x.n);
    whole += w;
    if (w <= 0) continue;
    // one throw does for all of them: what's left of it is as even as it was
    if (u * whole < w) { k = i; mine = w; u *= whole / w; } else u = (u * whole - w) / (whole - w);
  }
  if (whole <= 0) return 0;
  Lamp e = lamps[k];
  float3 l; float far = FAR, p = mine / whole; float3 gives = e.gives.rgb; bool flat = e.at.w == 0;
  float2 two = chances();
  if (e.at.w == 2) {
    float r = sqrt(two.x), turn = two.y * 2 * PI;
    float3 a, b; across(e.to.xyz, a, b);
    l = normalize(-e.to.xyz + (a * cos(turn) + b * sin(turn)) * r * e.x.w);
  } else {
    float3 at = e.at.xyz;
    if (flat) at += e.x.xyz * (2 * two.x - 1) + e.y.xyz * (2 * two.y - 1);
    l = at - from; far = length(l); l /= far;
    float c = -dot(l, e.to.xyz);
    if (flat) { if (c <= 0) return 0; p *= far * far / (c * e.x.w); }
    else gives *= reach(e, far, c);
  }
  float4 f = sends(x, v, l);
  if (all(f.rgb <= 1e-8) || all(gives <= 0)) return 0;
  float part = flat ? p / (p * p + f.w * f.w) : 1 / p;
  return f.rgb * gives * part * passes(from, l, far * (1 - 1e-4));
}

struct Seen { float3 light, ink, n; float far; uint thing; float2 moved; bool straight; };  // straight: it got to what's behind the glass
float2 seen(Eye c, float3 p) {
  float3 v = p - c.p.xyz; float z = -dot(v, c.z.xyz);
  return float2(dot(v, c.x.xyz) / (z * c.x.w), -dot(v, c.y.xyz) / (z * c.y.w));
}
/** One way light could have come to a dot. Its colour is apart from the light on it, so smoothing doesn't blur a picture.
 *  `turn` is where its two first turns at a glass fall, spread evenly over a dot's ways. */
Seen path(float3 o, float3 d, float2 turn) {
  Seen s = {}; s.ink = 1; s.thing = 0xffffffffu; s.n = -d;
  float3 left = 1, light = 0; From b = {}; b.was = -1; bool looked = false, clear = job.paths > 1, sent = false; uint turns = 0;
  for (uint i = 0; i < job.bounces + 24 && turns < job.bounces; i++) {
    throws = 16 * (i + 1);
    Hit h; bool any = meets(o, d, FAR, false, ALL, h);
    if (b.was > 0) light += left * lamp(o, d, any ? h.t : FAR, b);
    if (!any) { s.straight = s.straight || !sent; if (looked) light += left * sky(d); break; }
    Place x = place(h, o, d);
    float on = max(1e-4, h.t * 1e-5) + 1e-6 * length(x.p);
    // the first thing there is what the dot is of, whether this way stops at it or goes on through
    if (s.thing == 0xffffffffu && x.opacity > 0.1) {
      s.far = distance(x.p, job.now.p.xyz); s.n = x.n; s.thing = h.thing;
      Thing g = thing(h.thing); uint4 t = triangles[h.triangle]; float3 w = float3(1 - h.uv.x - h.uv.y, h.uv);
      float4 p = float4(points[t.x].p.xyz * w.x + points[t.y].p.xyz * w.y + points[t.z].p.xyz * w.z, 1);
      s.moved = (seen(job.was, float3(dot(g.was[0], p), dot(g.was[1], p), dot(g.was[2], p))) - seen(job.now, x.p)) * 0.5;
    }
    if (chance() >= x.opacity) { o = x.p + d * on; continue; }
    // what's in a mirror or behind glass has its own edges, which smoothing keeps too
    if (looked && clear && s.thing != 0xffffffffu) { s.thing = s.thing * 4099 + h.thing + 1; s.n = x.n; }
    clear = clear && x.rough < 0.1 && (x.through > 0.5 || x.metal > 0.5) && !x.unlit;
    s.straight = s.straight || (!clear && !sent);
    if (!looked) { looked = true; s.ink = x.unlit || x.through > 0 ? 1 : max(lerp(x.ink, 1, 0.04), 0.02); }
    light += left * x.glow;
    if (x.unlit) { light += left * x.ink; break; }
    float3 v = -d;
    if (x.through > 0 && chance() < x.through) {
      if (x.out) left *= exp(-x.takes * h.t);
      float3 n = x.rough > 0.04 ? facet(x.n, x.rough * x.rough, v) : x.n;
      float k = x.out ? x.bends : 1 / x.bends, c = max(dot(n, v), 1e-4), in2 = 1 - k * k * (1 - c * c), f = 1;
      if (in2 > 0) {
        float z = sqrt(in2), a = (k * c - z) / (k * c + z), b = (c - k * z) / (c + k * z);
        f = 0.5 * (a * a + b * b);
      }
      // the little that a glass sends back is looked for more often than it's sent, and counts for less
      float often = i < 2 ? clamp(f, 0.25, max(f, 0.75)) : f;
      if ((i < 2 ? turn[i] : chance()) < often) { left *= f / often; sent = sent || clear; d = reflect(d, n); o = x.p + x.flat * on; }
      else { left *= (1 - f) / (1 - often); d = normalize(d * k + n * (k * c - sqrt(in2))); o = x.p - x.flat * on; if (!x.out) left *= x.ink; }
      b.was = 1e6;  // as good as a mirror: a lamp in it is seen as it is
    } else {
      o = x.p + x.flat * on;
      light += left * lit(x, v, o, b.whole);
      d = bounce(x, v);
      float4 f = sends(x, v, d);
      if (f.w <= 0) break;
      left *= f.rgb / f.w; b.was = f.w; b.p = o; b.n = x.n; turns++;
    }
    if (i > 2) {
      float keep = min(max(left.x, max(left.y, left.z)), 0.95);
      if (chance() >= keep) break;
      left /= keep;
    }
  }
  s.light = light; if (!looked) s.thing = 0xffffffffu;
  return s;
}

uint2 packed(float4 c) { uint4 h = f32tof16(c); return uint2(h.x | (h.y << 16), h.z | (h.w << 16)); }
float4 opened(uint2 p) { return f16tof32(uint4(p.x & 0xffff, p.x >> 16, p.y & 0xffff, p.y >> 16)); }
uint facing(float3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  float2 s = float2(n.x >= 0 ? 1.0 : -1.0, n.y >= 0 ? 1.0 : -1.0), p = n.z >= 0 ? n.xy : (1 - abs(n.yx)) * s;
  uint2 q = uint2(round((p * 0.5 + 0.5) * 65535)); return q.x | (q.y << 16);
}
float3 faces(uint u) {
  float2 p = float2(u & 0xffff, u >> 16) / 65535.0 * 2 - 1; float3 n = float3(p, 1 - abs(p.x) - abs(p.y));
  float t = saturate(-n.z); n.x += n.x >= 0 ? -t : t; n.y += n.y >= 0 ? -t : t; return normalize(n);
}
uint coloured(float4 c) { uint4 b = uint4(round(sqrt(saturate(c)) * 255)); return b.x | (b.y << 8) | (b.z << 16) | (b.w << 24); }
float4 colour(uint u) { float4 c = float4(u & 255, (u >> 8) & 255, (u >> 16) & 255, u >> 24) / 255.0; return c * c; }

/** The light and how it varies, in memory: Apple's newest chips now and then lose a sum they keep at hand through a ray, for 32
 *  dots at once, which are then black. */
groupshared float4 sums[64];
[shader("compute")] [numthreads(8, 8, 1)]
void trace(uint3 part : SV_DispatchThreadID, uint mine : SV_GroupIndex) {
  // some rows at a time, or a slow chip's driver would think it had stopped
  uint3 id = part + uint3(0, job.step, 0);
  if (id.x >= job.w || id.y >= job.h) return;
  uint begins = (winds(id.x) | (winds(id.y) << 1)) * job.paths; dice = pcg(job.seed * 9781u + 1u); way = begins; throws = 0;
  float3 ink = 0; float there = 0; Seen first = {}; first.thing = 0xffffffffu; first.n = job.now.z.xyz;
  float2 turn = chances();
  sums[mine] = 0;
  for (uint i = 0; i < job.paths; i++) {
    way = begins + i; throws = 8;
    // spread evenly over the dot, the same in each, so an edge is clean. The first goes through its middle
    float2 within = job.paths == 1 ? float2(chance(), chance()) : frac(0.5 + float(i) * float2(0.7548776662, 0.5698402910));
    float2 q = (float2(id.xy) + within) / float2(job.w, job.h) * 2 - 1;
    // each of its ways is at a moment of its own. What moves is in so many places, and the camera in any
    moment = (i + uint(turn.x * 8)) % job.moments;
    float late = job.open * (1 - (job.moments > 1 ? moment + 0.5 : i + turn.y) / float(job.moments > 1 ? job.moments : job.paths));
    Eye c = job.now, e = job.was;
    c.x = lerp(c.x, e.x, late); c.y = lerp(c.y, e.y, late); c.z = lerp(c.z, e.z, late); c.p = lerp(c.p, e.p, late);
    Seen s = path(c.p.xyz, normalize(c.x.xyz * (q.x * c.x.w) - c.y.xyz * (q.y * c.y.w) - c.z.xyz), frac(turn + float(i) * float2(0.8191725134, 0.6710436067)));
    if (s.thing == 0xffffffffu) continue;
    if (there == 0 || (s.straight && !first.straight)) first = s;
    there++; ink += s.ink;
    if (all(isfinite(s.light))) { float3 l = min(s.light, 24 * s.ink); sums[mine] += float4(l, bright(l) * bright(l)); }
  }
  float3 light = sums[mine].rgb; float square = sums[mine].w;
  float k = 1 / max(there, 1); Dot x = {}; ink = max(ink * k, 0.02);
  x.light = packed(float4(light * k / ink, 1)); x.facing = facing(first.n); x.far = there > 0 ? first.far : FAR;
  uint2 m = f32tof16(first.moved); x.moved = m.x | (m.y << 16); x.thing = first.thing; x.ink = coloured(float4(ink, there / job.paths));
  float mean = bright(light) * k; x.luck = max(square * k - mean * mean, 0) * k / max(bright(ink) * bright(ink), 1e-4);
  dots[id.y * job.w + id.x] = x;
}

// ---- made smooth, on WebGPU everywhere
[[vk::binding(9)]] StructuredBuffer<Dot> before;         // the frame before this
[[vk::binding(10)]] RWStructuredBuffer<uint2> from;
[[vk::binding(11)]] RWStructuredBuffer<uint2> to;
[[vk::binding(12)]] [format("rgba16f")] WTexture2D<float4> shown;
[[vk::binding(13)]] [format("r32f")] WTexture2D<float> depth;

/** What was seen here a frame ago is kept where it's still the same thing. Only a game has one: a film's frames each stand by
 *  themselves, so it looks the same whichever of them is made first. */
[shader("compute")] [numthreads(8, 8, 1)]
void keep(uint3 id : SV_DispatchThreadID) {
  if (id.x >= job.w || id.y >= job.h) return;
  int2 p = int2(id.xy), size = int2(job.w, job.h); uint at = id.y * job.w + id.x;
  Dot x = dots[at]; float3 c = opened(x.light).rgb, sum = 0, square = 0, most = 0, next = 0; float n = 1, alike = 0, luck = x.luck;
  if (x.thing == 0xffffffffu) { to[at] = x.light; return; }
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    int2 s = clamp(p + int2(i, j), 0, size - 1); Dot y = dots[uint(s.y) * job.w + uint(s.x)];
    float3 k = opened(y.light).rgb; sum += k; square += k * k;
    if (y.thing == x.thing && (i != 0 || j != 0)) {
      if (bright(k) > bright(most)) { next = most; most = k; } else if (bright(k) > bright(next)) next = k;
      alike++; luck += y.luck;
    }
  }
  // one dot far brighter than all those round it is luck, not light
  bool unsure = job.paths == 1 || sqrt(x.luck) > 0.2 * bright(c);
  if (unsure && alike > 3 && bright(c) > bright(next)) c = next;
  float3 many = sum / 9;
  // with one way tried there's nothing to tell its luck by but the dots round it
  luck = job.paths > 1 ? luck / (alike + 1) : bright(max(square / 9 - many * many, 0));
  float2 q = f16tof32(uint2(x.moved & 0xffff, x.moved >> 16)) * float2(size) + float2(p);
  int2 r = int2(round(q));
  if (job.first == 0 && all(r >= 0) && all(r < size)) {
    uint b = uint(r.y) * job.w + uint(r.x); Dot y = before[b];
    if (y.thing == x.thing && dot(faces(y.facing), faces(x.facing)) > 0.8) {
      sum /= 9; float3 wide = sqrt(max(square / 9 - sum * sum, 0)) * 2.5 + 0.02; float4 old = opened(from[b]);
      n = min(old.w + 1, 24); c = lerp(clamp(old.rgb, sum - wide, sum + wide), c, 1 / n);
    }
  }
  // in the place of where it was, which is done with: the dots round it still read its own luck
  dots[at].moved = asuint(sqrt(luck / n));
  to[at] = packed(float4(c, n));
}
/** Neighbours that are alike share their light. */
[shader("compute")] [numthreads(8, 8, 1)]
void share(uint3 id : SV_DispatchThreadID) {
  if (id.x >= job.w || id.y >= job.h) return;
  static const float near[3] = {0.375, 0.25, 0.0625};
  int2 p = int2(id.xy), size = int2(job.w, job.h); uint at = id.y * job.w + id.x;
  Dot x = dots[at]; float4 c = opened(from[at]);
  if (x.thing == 0xffffffffu) { to[at] = from[at]; return; }
  float3 n = faces(x.facing), sum = c.rgb * 0.140625; float all = 0.140625, l = bright(c.rgb);
  float loose = 4 * asfloat(x.moved) / sqrt(float(job.step)) + 0.01 * l + 1e-4;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    int2 q = p + int2(i, j) * int(job.step);
    if ((i == 0 && j == 0) || any(q < 0) || any(q >= size)) continue;
    uint k = uint(q.y) * job.w + uint(q.x); Dot y = dots[k];
    if (y.thing != x.thing) continue;
    float3 d = opened(from[k]).rgb;
    float w = near[abs(i)] * near[abs(j)] * pow(saturate(dot(n, faces(y.facing))), 64.0) *
      exp(-abs(x.far - y.far) / (x.far * 0.02 * float(job.step) + 1e-4) - abs(l - bright(d)) / loose);
    sum += d * w; all += w;
  }
  to[at] = packed(float4(sum / all, c.w));
}
/** How far off a dot is for what's drawn after. */
float away(uint2 id, Dot x) {
  float2 q = (float2(id) + 0.5) / float2(job.w, job.h) * 2 - 1; Eye e = job.now;
  return x.thing == 0xffffffffu ? FAR : x.far / length(float3(q.x * e.x.w, q.y * e.y.w, 1));
}
/** The light on it in its colour, as much of it as it covers, and how far off it is. */
[shader("compute")] [numthreads(8, 8, 1)]
void show(uint3 id : SV_DispatchThreadID) {
  if (id.x >= job.w || id.y >= job.h) return;
  uint at = id.y * job.w + id.x; Dot x = dots[at]; float4 ink = colour(x.ink);
  shown.Store(id.xy, float4(opened(from[at]).rgb * ink.rgb, ink.a));
  depth.Store(id.xy, away(id.xy, x));
}
