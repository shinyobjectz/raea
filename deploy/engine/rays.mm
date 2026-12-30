// A Mac's own ray tracing: it's given a scene as sdk/rays.ts packs it, and runs `trace` of sdk/rays/rays.slang, which Slang
// has made into Metal. What it finds is left in memory both the chip and JavaScript see.
#import <Metal/Metal.h>
#include <atomic>
#include <cstring>
#include <string>
#include <vector>
#define API extern "C" __attribute__((visibility("default")))

/** By the numbers they're bound to in rays.slang. */
enum { JOB, WORLD, POINTS, TRIANGLES, THINGS, STUFFS, LAMPS, PICTURES, DOTS };
struct Thing { float now[12], was[12]; uint32_t first, tree, stuff, shape : 31, lets : 1; };
static id<MTLDevice> chip;
static id<MTLCommandQueue> queue;
static id<MTLComputePipelineState> trace;
static id<MTLBuffer> buffers[DOTS + 1], list, scratch;
static NSMutableArray<id<MTLAccelerationStructure>> *shapes;
static id<MTLAccelerationStructure> world;
static std::atomic<int> state;
static std::string wrong;

static bool failed(NSError *e) {
  if (e) wrong = e.localizedDescription.UTF8String;
  return !!e;
}
/** Whether this Mac traces rays itself. */
API int rays_begin(const char *code) {
  @autoreleasepool {
    chip = MTLCreateSystemDefaultDevice();
    // chips before the M3 answer too, in software of Apple's that's still faster than ours
    if (!chip.supportsRaytracing) return 0;
    NSError *e = nil;
    MTLCompileOptions *o = [MTLCompileOptions new];
    o.languageVersion = MTLLanguageVersion3_1;
    id<MTLLibrary> all = [chip newLibraryWithSource:@(code) options:o error:&e];
    if (!all) return failed(e), 0;
    trace = [chip newComputePipelineStateWithFunction:[all newFunctionWithName:@"trace"] error:&e];
    if (!trace) return failed(e), 0;
    queue = [chip newCommandQueue];
    return 1;
  }
}
API const char *rays_wrong() { return wrong.c_str(); }
API void rays_put(int which, const void *from, uint64_t size) {
  @autoreleasepool { buffers[which] = [chip newBufferWithBytes:from length:size options:MTLResourceStorageModeShared]; }
}
static id<MTLAccelerationStructure> build(id<MTLCommandBuffer> c, MTLAccelerationStructureDescriptor *d) {
  MTLAccelerationStructureSizes size = [chip accelerationStructureSizesWithDescriptor:d];
  id<MTLAccelerationStructure> made = [chip newAccelerationStructureWithSize:size.accelerationStructureSize];
  scratch = [chip newBufferWithLength:MAX(size.buildScratchBufferSize, 16) options:MTLResourceStorageModePrivate];
  id<MTLAccelerationStructureCommandEncoder> e = [c accelerationStructureCommandEncoder];
  for (id<MTLAccelerationStructure> s in shapes) [e useResource:s usage:MTLResourceUsageRead];
  [e buildAccelerationStructure:made descriptor:d scratchBuffer:scratch scratchBufferOffset:0];
  [e endEncoding];
  return made;
}
/** Each shape's first triangle and how many it has, of the points and triangles that have been put. */
API void rays_shapes(const uint32_t *of, int n) {
  @autoreleasepool {
    auto *t = (const uint32_t *)buffers[TRIANGLES].contents;
    size_t all = buffers[TRIANGLES].length / 16;
    // there each triangle has its material beside its points, and the chip wants the points alone
    id<MTLBuffer> index = [chip newBufferWithLength:all * 12 options:MTLResourceStorageModeShared];
    for (size_t i = 0; i < all; i++) memcpy((uint32_t *)index.contents + i * 3, t + i * 4, 12);
    NSMutableArray *made = [NSMutableArray new];
    shapes = nil;
    id<MTLCommandBuffer> c = [queue commandBuffer];
    for (int i = 0; i < n; i++) {
      MTLAccelerationStructureTriangleGeometryDescriptor *g = [MTLAccelerationStructureTriangleGeometryDescriptor descriptor];
      g.vertexBuffer = buffers[POINTS];
      g.vertexStride = 32;
      g.vertexFormat = MTLAttributeFormatFloat3;
      g.indexBuffer = index;
      g.indexBufferOffset = of[i * 2] * 12;
      g.indexType = MTLIndexTypeUInt32;
      g.triangleCount = of[i * 2 + 1];
      g.opaque = YES;
      MTLPrimitiveAccelerationStructureDescriptor *d = [MTLPrimitiveAccelerationStructureDescriptor descriptor];
      d.geometryDescriptors = @[ g ];
      [made addObject:build(c, d)];
    }
    [c commit];
    shapes = made;
  }
}
/** Starts on a frame, and gives where it'll be. */
API void *rays_trace(const void *job, uint64_t size, int w, int h) {
  @autoreleasepool {
    auto *of = (const Thing *)buffers[THINGS].contents;
    size_t n = buffers[THINGS].length / sizeof(Thing);
    list = [chip newBufferWithLength:n * sizeof(MTLAccelerationStructureInstanceDescriptor) options:MTLResourceStorageModeShared];
    auto *to = (MTLAccelerationStructureInstanceDescriptor *)list.contents;
    for (size_t i = 0; i < n; i++) {
      to[i] = {.options = MTLAccelerationStructureInstanceOptionOpaque, .mask = of[i].lets ? 2u : 1u, .accelerationStructureIndex = of[i].shape};
      for (int x = 0; x < 4; x++)
        for (int y = 0; y < 3; y++) to[i].transformationMatrix.columns[x].elements[y] = of[i].now[y * 4 + x];
    }
    MTLInstanceAccelerationStructureDescriptor *d = [MTLInstanceAccelerationStructureDescriptor descriptor];
    d.instancedAccelerationStructures = shapes;
    d.instanceCount = n;
    d.instanceDescriptorBuffer = list;
    if (buffers[DOTS].length != (size_t)w * h * 32) buffers[DOTS] = [chip newBufferWithLength:(size_t)w * h * 32 options:MTLResourceStorageModeShared];
    id<MTLCommandBuffer> c = [queue commandBuffer];
    world = build(c, d);
    [c commit];
    state = 0;
    // a film's are so many rows at a time, or whatever else is on the screen would wait for all of it
    std::vector<uint8_t> its((const uint8_t *)job, (const uint8_t *)job + size);
    uint32_t paths;
    memcpy(&paths, its.data() + size - 24, 4);
    const uint32_t rows = paths > 4 ? 256 : h + 7;
    for (uint32_t y = 0; y < (uint32_t)h; y += rows) {
      memcpy(its.data() + size - 8, &y, 4);
      c = [queue commandBuffer];
      id<MTLComputeCommandEncoder> e = [c computeCommandEncoder];
      [e setComputePipelineState:trace];
      [e setBytes:its.data() length:size atIndex:JOB];
      [e setAccelerationStructure:world atBufferIndex:WORLD];
      for (int i = POINTS; i <= DOTS; i++) [e setBuffer:buffers[i] offset:0 atIndex:i];
      for (id<MTLAccelerationStructure> s in shapes) [e useResource:s usage:MTLResourceUsageRead];
      [e dispatchThreadgroups:MTLSizeMake((w + 7) / 8, (MIN(rows, h - y) + 7) / 8, 1) threadsPerThreadgroup:MTLSizeMake(8, 8, 1)];
      [e endEncoding];
      bool last = y + rows >= (uint32_t)h;
      [c addCompletedHandler:^(id<MTLCommandBuffer> b) {
        if (failed(b.error)) state = -1;
        else if (last && !state) state = 1;
      }];
      [c commit];
    }
    return buffers[DOTS].contents;
  }
}
API int rays_done() { return state; }
