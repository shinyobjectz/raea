// Followed light made clean by a network that has seen many pictures with too few ways tried in them: Intel's Open Image
// Denoise 3 (alpha, Apache-2.0), its filter for one frame by its light, its colour and which way it faces. For each dot it says
// how much to take of each round it, at five sizes of the picture, so what's shown is always made of what was found and never
// painted. clean.tza is its numbers and clean.ts its shape. A picture too big for one go is done in tiles. Where a Mac's Neural
// Engine does the middle of it (deploy/engine/rays), `enter` and `gather` are all that's left for the graphics chip.
#include "rays.slang"

struct Layer {
  uint w, h;            // the tile, as big as this layer has it
  uint left, right;     // fours of numbers a dot has in `a`, and in `b`
  uint gives, first;    // fours of numbers it gives, and where its own begin
  uint half, pool;      // `a` is half as big and is added to `b`; the most of each four dots is all that's kept
  uint last, x, y;      // it's an answer, or which size this is; where the tile is in the picture
  uint l, t, r, b;      // the part of the picture it's the one to give
  uint W, H;            // the picture
  float kept;           // how much of `b` is added to what it gives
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
#ifdef NEURAL
// the Neural Engine has each of its numbers as a picture, and a row of a picture is a whole number of 64 bytes
[[vk::binding(17)]] StructuredBuffer<half> answers;
[[vk::binding(19)]] RWStructuredBuffer<half> asking;
#else
[[vk::binding(17)]] RWStructuredBuffer<Kept> a;
[[vk::binding(18)]] RWStructuredBuffer<Kept> b;
[[vk::binding(19)]] RWStructuredBuffer<Kept> gives;
#endif
#ifdef CHIP
// what WebGPU draws from, on a chip's own way: rows are as above
[[vk::binding(22)]] RWStructuredBuffer<half4> finished;
[[vk::binding(23)]] RWStructuredBuffer<half2> depths;   // two halves that are it together
uint row(uint w, uint to) { return (w + to - 1) & ~(to - 1); }
#endif
[[vk::binding(20)]] RWStructuredBuffer<Kept> sizes;    // the tile at five sizes, one after another
[[vk::binding(21)]] RWStructuredBuffer<Kept> cleaned;  // and clean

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
/** Where a size of the tile begins among them. */
uint begins(uint level) { uint n = 0; for (uint i = 0; i < level; i++) n += (layer.w >> i) * (layer.h >> i); return n; }
Four settled(float4 v) { return Four(clamp(round(v), 0, 255)); }

static float four[4][32];
/** The first two layers look at one dot at a time, and then four dots are made one with four times the numbers. */
[shader("compute")] [numthreads(8, 8, 1)]
void enter(uint3 id : SV_DispatchThreadID) {
  uint2 half = uint2(layer.w, layer.h) / 2;
  if (any(id.xy >= half)) return;
  for (uint q = 0; q < 4; q++) {
    uint2 at = id.xy * 2 + uint2(q & 1, q >> 1), p = min(at + uint2(layer.x, layer.y), uint2(layer.W, layer.H) - 1);
    Dot d = dots[p.y * layer.W + p.x]; bool there = d.thing != 0xffffffffu;
    float3 c = min(seen(d) * exposure[0], 60000), ink = there ? inked(d) : 0, n = (there ? faces(d.facing) : 0) * 0.5 + 0.5;
    sizes[at.y * layer.w + at.x] = keep4(Four(float4(c, 1)));
    Four x[3] = {Four(float4(even(c.r), even(c.g), even(c.b), ink.r)), Four(float4(ink.gb, n.xy)), Four(float4(n.z, 0, 0, 0))}, y[16];
    uint k = 16;
    for (uint i = 0; i < 16; i++) {
      Four v = read(numbers[i]);
      for (uint m = 0; m < 3; m++) for (uint e = 0; e < 4; e++) v += read(numbers[k++]) * x[m][e];
      y[i] = max(v, Four(0));
    }
    uint plus = k; k += 8;
    for (uint i = 0; i < 8; i++) {
      float4 v = float4(read(numbers[plus + i]));
      for (uint m = 0; m < 16; m++) for (uint e = 0; e < 4; e++) v += float4(read(numbers[k++]) * y[m][e]);
      v = float4(settled(v));
      for (uint e = 0; e < 4; e++) four[q][i * 4 + e] = v[e];
    }
  }
  for (uint n = 0; n < 32; n++) asks(half, id.xy, n, Four(float4(four[0][n], four[1][n], four[2][n], four[3][n])));
}
#ifdef NEURAL
void asks(uint2 size, uint2 p, uint n, Four v) { for (uint i = 0; i < 4; i++) asking[((n * 4 + i) * size.y + p.y) * row(size.x, 32) + p.x] = half(v[i]); }
float answer(uint2 size, uint2 p, uint n) { return float(answers[((n * 4 + (p.y & 1) * 2 + (p.x & 1)) * size.y + p.y / 2) * row(size.x, 32) + p.x / 2]); }
#else
void asks(uint2 size, uint2 p, uint n, Four v) { gives[(p.y * size.x + p.x) * 32 + n] = keep4(v); }
float answer(uint2 size, uint2 p, uint n) { return float(read(a[(p.y / 2 * size.x + p.x / 2) * layer.left + n])[(p.y & 1) * 2 + (p.x & 1)]); }
#endif

/** The tile at half the size of the one before. */
[shader("compute")] [numthreads(8, 8, 1)]
void halve(uint3 id : SV_DispatchThreadID) {
  uint l = layer.last, w = layer.w >> l, up = layer.w >> (l - 1);
  if (id.x >= w || id.y >= layer.h >> l) return;
  uint at = begins(l - 1) + id.y * 2 * up + id.x * 2;
  sizes[begins(l) + id.y * w + id.x] = keep4((read(sizes[at]) + read(sizes[at + 1]) + read(sizes[at + up]) + read(sizes[at + up + 1])) * Four(0.25));
}
/** One size made clean: of 25 dots of its own, and four of the size below. The largest goes in the picture, without the colour
 *  of what's there. */
[shader("compute")] [numthreads(8, 8, 1)]
void gather(uint3 id : SV_DispatchThreadID) {
  uint l = layer.last; int2 w = int2(layer.w, layer.h) >> l, low = w / 2;
  if (any(int2(id.xy) >= w)) return;
  uint2 p = id.xy + uint2(layer.x, layer.y);
  if (l == 0 && (any(p < uint2(layer.l, layer.t)) || any(p >= uint2(layer.r, layer.b)))) return;
  uint own = begins(l); float3 c = 0; float sum = 0;
  for (uint i = 0; i < 25; i++) {
    int2 q = clamp(int2(id.xy) + int2(i % 5, i / 5) - 2, 0, w - 1); float k = exp(answer(low, id.xy, i));
    sum += k; c += k * float3(read(sizes[own + q.y * w.x + q.x]).rgb);
  }
  c /= sum;
  if (l < 4) {
    float3 u = 0; sum = 0; uint below = begins(l + 1);
    for (uint i = 0; i < 4; i++) {
      int2 q = clamp((int2(id.xy) + 1) / 2 - 1 + int2(i & 1, i >> 1), 0, low - 1); float k = exp(answer(low, id.xy, 25 + i));
      sum += k; u += k * float3(read(cleaned[below + q.y * low.x + q.x]).rgb);
    }
    c = lerp(c, u / sum, 1 / (1 + exp(-answer(low, id.xy, 29))));
  }
  if (l > 0) { cleaned[own + id.y * w.x + id.x] = keep4(Four(float4(c, 1))); return; }
  uint at = p.y * layer.W + p.x; c /= exposure[0] * inked(dots[at]);
#ifdef CHIP
  // as `show` has it, where WebGPU will read it
  float4 ink = colour(dots[at].ink); float off = min(away(p, dots[at]), 6e4); half most = half(off);
  finished[p.y * row(layer.W, 8) + p.x] = half4(float4(c * ink.rgb, ink.a));
  depths[p.y * row(layer.W, 16) + p.x] = half2(most, half(off - float(most)));
#else
  to[at] = packed(float4(c, 1));
#endif
}
#ifndef NEURAL

/** What a layer reads, and nothing past the tile's edge. */
Four given(int2 p, uint k) {
  // Windows' own compiler refuses this said any other way
  Four v = Four(0); bool there = p.x >= 0 && p.y >= 0 && p.x < int(layer.w) && p.y < int(layer.h);
  if (there) v = read(a[((p.y >> layer.half) * (layer.w >> layer.half) + (p.x >> layer.half)) * layer.left + k]);
  if (there && layer.half != 0) v = min(v + read(b[(p.y * layer.w + p.x) * layer.right + k]), Four(255));
  return v;
}
// a group does 16 by 16 dots: it reads them and those round them once, four numbers of each at a time, for all its threads
static const uint ACROSS = 8, DOWN = 8, WIDE = ACROSS * 2 + 2, TILE = WIDE * (DOWN * 2 + 2);
#ifdef MATRIX
// the two below on a chip that multiplies matrices of its own accord: sixteen dots and sixteen numbers of each at a time
[[vk::binding(40)]] RWStructuredBuffer<half> has;      // `a` and `numbers`, number by number
[[vk::binding(41)]] StructuredBuffer<half> times;
typealias Dots = linalg::CoopMat<half, MemoryScope::Subgroup, 16, 16, linalg::CoopMatMatrixUse::MatrixA>;
typealias Times = linalg::CoopMat<half, MemoryScope::Subgroup, 16, 16, linalg::CoopMatMatrixUse::MatrixB>;
typealias Sum = linalg::CoopMat<half, MemoryScope::Subgroup, 16, 16, linalg::CoopMatMatrixUse::MatrixAccumulator>;
static const linalg::CoopMatMatrixLayout ROWS = linalg::CoopMatMatrixLayout::RowMajor;
groupshared half near[18 * 18 * 16];
groupshared half made[512];
/** Four of what's been made for a dot, and what's always added. */
float4 told(uint dot, uint s, uint first) {
  uint i = dot * 16 + s * 4;
  return float4(made[i], made[i + 1], made[i + 2], made[i + 3]) + float4(numbers[first + s]);
}
[shader("compute")] [numthreads(32, 1, 1)]
void fold(uint3 g : SV_GroupID, uint me : SV_GroupIndex) {
  if (g.z * 4 >= layer.gives) return;
  uint first = layer.first + g.z * (layer.left * 144 + 4); uint2 corner = g.xy * 16;
  Sum sum[16];
  [ForceUnroll] for (uint y = 0; y < 16; y++) sum[y] = Sum(half(0));
  for (uint k = 0; k < layer.left; k += 4) {
    for (uint i = me; i < 18 * 18 * 4; i += 32) {
      half4 v = given(int2(corner) + int2(i / 4 % 18, i / 72) - 1, k + i % 4);
      [ForceUnroll] for (uint c = 0; c < 4; c++) near[i * 4 + c] = v[c];
    }
    GroupMemoryBarrierWithGroupSync();
    for (uint t = 0; t < 9; t++) {
      Times by = Times.Load<ROWS>(times, (first + 4 + (k / 4 * 9 + t) * 64) * 4, 16);
      [ForceUnroll] for (uint y = 0; y < 16; y++) sum[y] = linalg::coopMatMulAdd<half, false>(Dots.Load<ROWS>(near, ((y + t / 3) * 18 + t % 3) * 16, 16), by, sum[y]);
    }
    GroupMemoryBarrierWithGroupSync();
  }
  [ForceUnroll] for (uint y = 0; y < 16; y += 2) {
    sum[y].Store<ROWS>(made, 0, 16); sum[y + 1].Store<ROWS>(made, 256, 16);
    GroupMemoryBarrierWithGroupSync();
    uint2 p = corner + uint2(me % 16, y + me / 16);
    if (p.x < layer.w && p.y < layer.h) for (uint s = 0; s < 4; s++)
      if (g.z * 4 + s < layer.gives) gives[(p.y * layer.w + p.x) * layer.gives + g.z * 4 + s] = settled(told(me, s, first));
    GroupMemoryBarrierWithGroupSync();
  }
}
[shader("compute")] [numthreads(32, 1, 1)]
void flat(uint3 g : SV_GroupID, uint me : SV_GroupIndex) {
  if (g.z * 4 >= layer.gives) return;
  uint first = layer.first + g.z * (layer.left * 16 + 4), all = layer.w * layer.h;
  // where only the most of four is kept a group does a square of dots, and else the next 64 there are
  for (uint pair = 0; pair < (layer.pool != 0 ? 8 : 2); pair++) {
    uint y = g.y * 16 + pair * 2, from = layer.pool != 0 ? y * layer.w + g.x * 16 : (g.y * ((layer.w + 7) / 8) + g.x) * 64 + pair * 32;
    uint next = from + (layer.pool != 0 ? layer.w : 16);
    if (from >= all) break;
    Sum one = Sum(half(0)), two = Sum(half(0));
    for (uint k = 0; k < layer.left; k += 4) {
      Times by = Times.Load<ROWS>(times, (first + 4 + k * 16) * 4, 16);
      one = linalg::coopMatMulAdd<half, false>(Dots.Load<ROWS>(has, (from * layer.left + k) * 4, layer.left * 4), by, one);
      two = linalg::coopMatMulAdd<half, false>(Dots.Load<ROWS>(has, (next * layer.left + k) * 4, layer.left * 4), by, two);
    }
    one.Store<ROWS>(made, 0, 16); two.Store<ROWS>(made, 256, 16);
    GroupMemoryBarrierWithGroupSync();
    if (layer.pool != 0) {
      uint x = me % 8, s = me / 8, o = g.z * 4 + s; half4 most = half4(-1e4);
      for (uint q = 0; q < 4; q++) {
        uint dot = x * 2 + q % 2 + q / 2 * 16; float4 v = told(dot, s, first);
        if (layer.kept != 0) v += float4(b[((q > 1 ? next : from) + x * 2 + q % 2) * layer.right + o]) * layer.kept;
        most = max(most, settled(v));
      }
      uint2 to = uint2(g.x * 8 + x, y / 2);
      if (to.x < layer.w / 2 && to.y < layer.h / 2 && o < layer.gives) gives[(to.y * (layer.w / 2) + to.x) * layer.gives + o] = most;
    } else if (from + me < all) for (uint s = 0; s < 4; s++) {
      uint o = g.z * 4 + s; float4 v = told(me, s, first);
      if (layer.kept != 0) v += float4(b[(from + me) * layer.right + o]) * layer.kept;
      if (o < layer.gives) gives[(from + me) * layer.gives + o] = layer.last != 0 ? half4(v) : settled(v);
    }
    GroupMemoryBarrierWithGroupSync();
  }
}
#else
groupshared Four near[TILE];
/** A layer where each number is all those of the nine dots round it, each times one of the network's. A thread does four dots,
 *  and eight numbers of each. */
[shader("compute")] [numthreads(ACROSS, DOWN, 1)]
void fold(uint3 g : SV_GroupID, uint3 l : SV_GroupThreadID, uint me : SV_GroupIndex) {
  int2 corner = int2(g.xy) * int2(ACROSS, DOWN) * 2; uint2 p = uint2(corner) + l.xy * 2;
  uint at = layer.first + g.z / 2 * (layer.left * 144 + 4) + g.z % 2 * 2, base = l.y * 2 * WIDE + l.x * 2;
  float4 sum[8];
  [ForceUnroll] for (uint q = 0; q < 4; q++) { sum[q * 2] = read(numbers[at]); sum[q * 2 + 1] = read(numbers[at + 1]); }
  for (uint k = 0; k < layer.left; k++) {
    for (uint i = me; i < TILE; i += ACROSS * DOWN) near[i] = given(corner + int2(i % WIDE, i / WIDE) - 1, k);
    GroupMemoryBarrierWithGroupSync();
    Four part[8];
    [ForceUnroll] for (uint n = 0; n < 8; n++) part[n] = Four(0);
    for (uint row = 0; row < 3; row++) {
      [ForceUnroll] for (uint t = 0; t < 3; t++) {
        Four m[8];
        [ForceUnroll] for (uint n = 0; n < 8; n++) m[n] = read(numbers[at + 4 + (k / 4 * 9 + row * 3 + t) * 64 + (k % 4 * 4 + n % 4) * 4 + n / 4]);
        [ForceUnroll] for (uint q = 0; q < 4; q++) {
          Four v = near[base + (row + (q >> 1)) * WIDE + t + (q & 1)];
          part[q * 2] += m[0] * v.x + m[1] * v.y + m[2] * v.z + m[3] * v.w;
          part[q * 2 + 1] += m[4] * v.x + m[5] * v.y + m[6] * v.z + m[7] * v.w;
        }
      }
    }
    [ForceUnroll] for (uint n = 0; n < 8; n++) sum[n] += float4(part[n]);
    GroupMemoryBarrierWithGroupSync();
  }
  [ForceUnroll] for (uint q = 0; q < 4; q++) {
    uint x = p.x + (q & 1), y = p.y + (q >> 1);
    if (x < layer.w && y < layer.h) [ForceUnroll] for (uint s = 0; s < 2; s++) gives[(y * layer.w + x) * layer.gives + g.z * 2 + s] = keep4(settled(sum[q * 2 + s]));
  }
}
/** A layer where each dot's numbers are all its own, each times one of the network's. */
[shader("compute")] [numthreads(8, 8, 1)]
void flat(uint3 id : SV_DispatchThreadID) {
  uint many = layer.pool + 1, o = id.z * 2, first = layer.first + id.z / 2 * (layer.left * 16 + 4) + id.z % 2 * 2;
  if (id.x * many >= layer.w || id.y * many >= layer.h) return;
  Four most[2] = {Four(-1e4), Four(-1e4)};
  for (uint q = 0; q < many * many; q++) {
    uint from = (id.y * many + (q >> 1)) * layer.w + id.x * many + (q & 1), at = first + 4; float4 v[2] = {read(numbers[first]), read(numbers[first + 1])};
    for (uint k = 0; k < layer.left; k++) {
      Four x = read(a[from * layer.left + k]);
      for (uint s = 0; s < 2; s++) v[s] += float4(read(numbers[at + s]) * x.x + read(numbers[at + 4 + s]) * x.y + read(numbers[at + 8 + s]) * x.z + read(numbers[at + 12 + s]) * x.w);
      at += 16;
    }
    for (uint s = 0; s < 2; s++) {
      if (layer.kept != 0) v[s] += float4(read(b[from * layer.right + o + s])) * layer.kept;
      most[s] = max(most[s], layer.last != 0 ? Four(v[s]) : settled(v[s]));
    }
  }
  uint to = (id.y * (layer.w / many) + id.x) * layer.gives + o;
  gives[to] = keep4(most[0]); gives[to + 1] = keep4(most[1]);
}
#endif
#endif
