// Followed light made clean by a network that has seen many pictures with too few ways tried in them: Intel's Open Image
// Denoise 2.5.1 (Apache-2.0), its RT filter for light with the colour of what's there and which way it faces. clean.tza is its
// numbers and clean.ts its shape. A picture too big for one go is done in tiles.
#include "rays.slang"

struct Layer {
  uint w, h;            // the tile, as big as this layer has it
  uint left, right;     // fours of numbers a dot has in `a`, and in `b` after them
  uint gives, first;    // fours of numbers it gives, and where its own begin
  uint half, pool;      // `a` is half as big; the most of each four dots is all that's kept
  uint last, x, y;      // it's the last; where the tile is in the picture
  uint l, t, r, b;      // the part of the picture it's the one to give
  uint W, H, none;      // the picture
};
[[vk::binding(14)]] ConstantBuffer<Layer> layer;
[[vk::binding(15)]] RWStructuredBuffer<float> exposure;  // what light is multiplied by, then how bright each part is
#ifdef HALF
typealias Four = half4;
typealias Kept = half4;
Four read(Kept k) { return k; }
Kept keep4(Four f) { return f; }
#else
typealias Four = float4;
typealias Kept = uint2;
Four read(Kept k) { return opened(k); }
Kept keep4(Four f) { return packed(f); }
#endif
[[vk::binding(16)]] StructuredBuffer<Kept> numbers;
[[vk::binding(17)]] RWStructuredBuffer<Kept> a;
[[vk::binding(18)]] RWStructuredBuffer<Kept> b;
[[vk::binding(19)]] RWStructuredBuffer<Kept> gives;

float3 inked(Dot x) { return max(colour(x.ink).rgb, 0.02); }
float3 seen(Dot x) { return x.thing != 0xffffffffu ? max(opened(x.light).rgb, 0) * inked(x) : 0; }

/** How bright each part of the picture is, 16 dots a side. */
[shader("compute")] [numthreads(8, 8, 1)]
void parts(uint3 id : SV_DispatchThreadID) {
  uint2 size = uint2(layer.W, layer.H), many = (size + 15) / 16;
  if (any(id.xy >= many)) return;
  uint2 from = id.xy * size / many, to = (id.xy + 1) * size / many; float sum = 0;
  for (uint y = from.y; y < to.y; y++)
    for (uint x = from.x; x < to.x; x++) sum += dot(seen(dots[y * layer.W + x]), float3(0.212671, 0.71516, 0.072169));
  exposure[1 + id.y * many.x + id.x] = sum / float((to.x - from.x) * (to.y - from.y));
}
[shader("compute")] [numthreads(1, 1, 1)]
void expose() {
  uint2 many = (uint2(layer.W, layer.H) + 15) / 16; float sum = 0, n = 0;
  for (uint i = 1; i <= many.x * many.y; i++)
    if (exposure[i] > 1e-8) { sum += log2(exposure[i]); n++; }
  exposure[0] = n > 0 ? 0.18 / exp2(sum / n) : 1;
}

// light as evenly as it's seen, from 0 to 1
static const float MOST = 0.192653254 * log(65504.0 + 0.00626026094) + 0.998620152;
float even(float y) {
  return (y <= 1.5794576e-6 ? 1412.83765 * y : y <= 0.0322087631 ? 1.64593172 * pow(y, 0.431384981) - 0.00294139609
          : 0.192653254 * log(y + 0.00626026094) + 0.998620152) / MOST;
}
float uneven(float x) {
  x *= MOST;
  return x <= 0.00223151711 ? x / 1412.83765 : x <= 0.370974749 ? pow((x + 0.00294139609) / 1.64593172, 1 / 0.431384981)
         : exp((x - 0.998620152) / 0.192653254) - 0.00626026094;
}
[shader("compute")] [numthreads(8, 8, 1)]
void enter(uint3 id : SV_DispatchThreadID) {
  if (id.x >= layer.w || id.y >= layer.h) return;
  uint at = (id.y * layer.w + id.x) * 3; uint2 p = id.xy + uint2(layer.x, layer.y); float3 c = 0, ink = 0, n = 0;
  if (p.x < layer.W && p.y < layer.H) {
    Dot x = dots[p.y * layer.W + p.x]; bool there = x.thing != 0xffffffffu;
    c = seen(x) * exposure[0]; c = float3(even(c.r), even(c.g), even(c.b));
    ink = there ? inked(x) : 0; n = (there ? faces(x.facing) : 0) * 0.5 + 0.5;
  }
  to[at] = packed(float4(c, ink.r)); to[at + 1] = packed(float4(ink.gb, n.xy)); to[at + 2] = packed(float4(n.z, 0, 0, 0));
}
/** The clean light, without the colour of what's there. */
[shader("compute")] [numthreads(8, 8, 1)]
void leave(uint3 id : SV_DispatchThreadID) {
  uint2 p = id.xy + uint2(layer.l, layer.t);
  if (p.x >= layer.r || p.y >= layer.b) return;
  float3 c = max(opened(from[(p.y - layer.y) * layer.w + p.x - layer.x]).rgb, 0); uint at = p.y * layer.W + p.x;
  to[at] = packed(float4(float3(uneven(c.r), uneven(c.g), uneven(c.b)) / exposure[0] / inked(dots[at]), 1));
}

/** Whether a dot's in the tile: past its edge there's nothing. */
bool inside(int2 p) { return p.x >= 0 && p.y >= 0 && p.x < int(layer.w) && p.y < int(layer.h); }
// a group does 16 by 16 dots: it reads them and those round them once, four numbers of each at a time, for all its threads
static const uint ACROSS = 8, DOWN = 8, WIDE = ACROSS * 2 + 2, TILE = WIDE * (DOWN * 2 + 2);
groupshared Four near[TILE];
/** One layer: each number is all those of the nine dots round it, each times one of the network's. A thread does four dots,
 *  and eight numbers of each. */
[shader("compute")] [numthreads(ACROSS, DOWN, 1)]
void fold(uint3 g : SV_GroupID, uint3 l : SV_GroupThreadID, uint me : SV_GroupIndex) {
  int2 corner = int2(g.xy) * int2(ACROSS, DOWN) * 2; uint2 p = uint2(corner) + l.xy * 2; uint o = g.z * 2, all = layer.left + layer.right;
  uint at = layer.first + g.z * (all * 72 + 2), base = l.y * 2 * WIDE + l.x * 2;
  float4 sum[8];
  [ForceUnroll] for (uint q = 0; q < 4; q++) { sum[q * 2] = read(numbers[at]); sum[q * 2 + 1] = read(numbers[at + 1]); }
  at += 2;
  for (uint k = 0; k < all; k++) {
    for (uint i = me; i < TILE; i += ACROSS * DOWN) {
      // Windows' own compiler refuses these two said any other way
      int2 q = corner + int2(i % WIDE, i / WIDE) - 1; Four v = Four(0);
      if (inside(q) && k < layer.left) v = read(a[((q.y >> layer.half) * (layer.w >> layer.half) + (q.x >> layer.half)) * layer.left + k]);
      if (inside(q) && k >= layer.left) v = read(b[(q.y * layer.w + q.x) * layer.right + k - layer.left]);
      near[i] = v;
    }
    GroupMemoryBarrierWithGroupSync();
    Four part[8];
    [ForceUnroll] for (uint n = 0; n < 8; n++) part[n] = Four(0);
    for (uint row = 0; row < 3; row++) {
      [ForceUnroll] for (uint t = 0; t < 3; t++) {
        Four m[8];
        [ForceUnroll] for (uint n = 0; n < 8; n++) m[n] = read(numbers[at + t * 8 + n]);
        [ForceUnroll] for (uint q = 0; q < 4; q++) {
          Four v = near[base + (row + (q >> 1)) * WIDE + t + (q & 1)];
          part[q * 2] += m[0] * v.x + m[1] * v.y + m[2] * v.z + m[3] * v.w;
          part[q * 2 + 1] += m[4] * v.x + m[5] * v.y + m[6] * v.z + m[7] * v.w;
        }
      }
      at += 24;
    }
    [ForceUnroll] for (uint n = 0; n < 8; n++) sum[n] += float4(part[n]);
    GroupMemoryBarrierWithGroupSync();
  }
  if (p.x >= layer.w || p.y >= layer.h) return;
  [ForceUnroll] for (uint s = 0; s < 2; s++) {
    if (o + s >= layer.gives) return;
    if (layer.last == 0) { [ForceUnroll] for (uint q = 0; q < 4; q++) sum[q * 2 + s] = max(sum[q * 2 + s], 0); }
    if (layer.pool != 0) {
      gives[((p.y >> 1) * (layer.w >> 1) + (p.x >> 1)) * layer.gives + o + s] = keep4(Four(max(max(sum[s], sum[2 + s]), max(sum[4 + s], sum[6 + s]))));
    } else {
      [ForceUnroll] for (uint q = 0; q < 4; q++) {
        uint x = p.x + (q & 1), y = p.y + (q >> 1);
        if (x < layer.w && y < layer.h) gives[(y * layer.w + x) * layer.gives + o + s] = keep4(Four(sum[q * 2 + s]));
      }
    }
  }
}
