// A chip's own ray tracing, whichever chip it is: it's given a scene as sdk/rays.ts packs it, and runs `trace` of
// sdk/rays/rays.slang. slang-rhi speaks to the chip: Metal on a Mac, Vulkan elsewhere.
#include <slang-rhi.h>
#include <slang-rhi/acceleration-structure-utils.h>
#include <slang-rhi/shader-cursor.h>
#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#ifdef _WIN32
#define API extern "C" __declspec(dllexport)
#else
#define API extern "C" __attribute__((visibility("default")))
#endif
using namespace rhi;

/** By the numbers they're bound to in rays.slang. */
enum { JOB, WORLD, POINTS, TRIANGLES, THINGS, STUFFS, LAMPS, PICTURES, DOTS };
static const char *names[] = {"job", "world", "points", "triangles", "things", "stuffs", "lamps", "pictures", "dots"};
struct Thing { float now[12], was[12]; uint32_t first, tree, stuff, shape : 31, lets : 1; };
static ComPtr<IDevice> chip;
static ComPtr<ICommandQueue> queue;
static ComPtr<IComputePipeline> trace;
static ComPtr<IBuffer> buffers[DOTS + 1], read;
static std::vector<ComPtr<IAccelerationStructure>> shapes;
static ComPtr<IAccelerationStructure> world;
static ComPtr<IFence> fence;
static uint64_t asked;
static size_t dots, points;
static std::vector<uint32_t> triangles;
static std::vector<Thing> things;
static std::vector<ComPtr<IBuffer>> held;  // what the chip works in, until it has been given all its work
static std::string wrong;
static void *seen;

struct Says : IDebugCallback {
  void SLANG_MCALL handleMessage(DebugMessageType t, DebugMessageSource, const char *m) override { if (t == DebugMessageType::Error) wrong = m; }
} says;
#define OK(it) if (SLANG_FAILED(it)) { if (wrong.empty()) wrong = #it; return 0; }

static ComPtr<IBuffer> buffer(size_t size, BufferUsage use, const void *from = nullptr, MemoryType where = MemoryType::DeviceLocal) {
  BufferDesc d;
  d.size = std::max<size_t>(size, 16), d.usage = use, d.memoryType = where;
  std::vector<uint8_t> whole;
  if (from && size < d.size) whole.assign(d.size, 0), memcpy(whole.data(), from, size), from = whole.data();
  ComPtr<IBuffer> b;
  chip->createBuffer(d, from, b.writeRef());
  return b;
}
/** Whether this chip traces rays itself, with rays.slang as `code`. */
API int rays_begin(const char *code, const char *by) {
  DeviceDesc d;
  d.deviceType = !strcmp(by, "metal") ? DeviceType::Metal : DeviceType::Vulkan;
  d.debugCallback = &says, d.enableValidation = getenv("RAEA_RAYS_CHECK") != nullptr;
  slang::PreprocessorMacroDesc with{"CHIP", "1"};
  d.slang.preprocessorMacros = &with, d.slang.preprocessorMacroCount = 1;
  // a computer may have several: a card before what's built in, and the processor playing at one only where it's asked for
  std::vector<IAdapter *> chips;
  IAdapter *one;
  for (uint32_t i = 0; (one = getRHI()->getAdapter(d.deviceType, i)); i++)
    if ((one->getInfo().adapterType == AdapterType::Software) == !strcmp(by, "software")) chips.push_back(one);
  std::stable_sort(chips.begin(), chips.end(), [](IAdapter *a, IAdapter *b) { return a->getInfo().adapterType < b->getInfo().adapterType; });
  std::string without;
  for (auto *a : chips) {
    d.adapter = a, chip = nullptr;
    if (SLANG_SUCCEEDED(getRHI()->createDevice(d, chip.writeRef())) && chip->hasFeature(Feature::RayQuery)) break;
    without += (without.empty() ? "" : ", ") + std::string(a->getInfo().name), chip = nullptr;
  }
  if (!chip) return wrong = without.empty() ? "no graphics chip answers" : without + ": no ray tracing of its own", 0;
  wrong.clear();
  OK(chip->getQueue(QueueType::Graphics, queue.writeRef()));
  ComPtr<slang::ISession> session;
  OK(chip->getSlangSession(session.writeRef()));
  ComPtr<slang::IBlob> said;
  auto *all = session->loadModuleFromSourceString("rays", "rays.slang", code, said.writeRef());
  if (!all) return wrong = said ? (const char *)said->getBufferPointer() : "rays.slang can't be read", 0;
  ComPtr<slang::IEntryPoint> entry;
  OK(all->findEntryPointByName("trace", entry.writeRef()));
  slang::IComponentType *parts[] = {all, entry};
  ComPtr<slang::IComponentType> whole, linked;
  OK(session->createCompositeComponentType(parts, 2, whole.writeRef(), said.writeRef()));
  OK(whole->link(linked.writeRef(), said.writeRef()));
  ShaderProgramDesc p;
  p.slangGlobalScope = linked;
  ComPtr<IShaderProgram> program;
  OK(chip->createShaderProgram(p, program.writeRef(), said.writeRef()));
  ComputePipelineDesc c;
  c.program = program;
  OK(chip->createComputePipeline(c, trace.writeRef()));
  OK(chip->createFence({}, fence.writeRef()));
  return 1;
}
API const char *rays_wrong() { return wrong.c_str(); }
API const char *rays_chip() { return chip->getInfo().adapterName; }
API void rays_put(int which, const void *from, uint64_t size) {
  auto use = BufferUsage::ShaderResource;
  if (which == POINTS) use |= BufferUsage::AccelerationStructureBuildInput, points = size / 32;
  if (which == TRIANGLES) triangles.assign((const uint32_t *)from, (const uint32_t *)from + size / 4);
  if (which == THINGS) things.assign((const Thing *)from, (const Thing *)from + size / sizeof(Thing));
  buffers[which] = buffer(size, use, from);
}
static ComPtr<IAccelerationStructure> build(ICommandEncoder *e, const AccelerationStructureBuildInput &in, AccelerationStructureKind kind) {
  AccelerationStructureBuildDesc b;
  b.inputs = &in, b.inputCount = 1, b.flags = AccelerationStructureBuildFlags::PreferFastTrace;
  AccelerationStructureSizes size;
  if (SLANG_FAILED(chip->getAccelerationStructureSizes(b, &size))) return {};
  AccelerationStructureDesc d;
  d.kind = kind, d.size = size.accelerationStructureSize;
  ComPtr<IAccelerationStructure> made;
  if (SLANG_FAILED(chip->createAccelerationStructure(d, made.writeRef()))) return {};
  held.push_back(buffer(size.scratchSize, BufferUsage::UnorderedAccess));
  e->buildAccelerationStructure(b, made, nullptr, BufferOffsetPair(held.back(), 0), 0, nullptr);
  return made;
}
static bool submit(ICommandEncoder *e, bool last = false) {
  ComPtr<ICommandBuffer> c;
  if (SLANG_FAILED(e->finish(c.writeRef()))) return false;
  ICommandBuffer *one = c;
  IFence *f = fence;
  SubmitDesc s;
  s.commandBuffers = &one, s.commandBufferCount = 1;
  if (last) asked++, s.signalFences = &f, s.signalFenceValues = &asked, s.signalFenceCount = 1;
  bool gone = SLANG_SUCCEEDED(queue->submit(s));
  held.clear();
  return gone;
}
/** Each shape's first triangle and how many it has, of the points and triangles that have been put. */
API int rays_shapes(const uint32_t *of, int n) {
  // there each triangle has its material beside its points, and the chip wants the points alone
  std::vector<uint32_t> alone(triangles.size() / 4 * 3);
  for (size_t i = 0; i < triangles.size() / 4; i++) memcpy(&alone[i * 3], &triangles[i * 4], 12);
  auto index = buffer(alone.size() * 4, BufferUsage::AccelerationStructureBuildInput, alone.data());
  ComPtr<ICommandEncoder> e;
  OK(queue->createCommandEncoder(e.writeRef()));
  shapes.clear();
  for (int i = 0; i < n; i++) {
    AccelerationStructureBuildInput in = {};
    in.type = AccelerationStructureBuildInputType::Triangles;
    auto &t = in.triangles;
    t.vertexBuffers[0] = BufferOffsetPair(buffers[POINTS], 0), t.vertexBufferCount = 1;
    t.vertexFormat = Format::RGB32Float, t.vertexCount = (uint32_t)points, t.vertexStride = 32;
    t.indexBuffer = BufferOffsetPair(index, of[i * 2] * 12ull), t.indexFormat = IndexFormat::Uint32, t.indexCount = of[i * 2 + 1] * 3;
    t.flags = AccelerationStructureGeometryFlags::Opaque;
    shapes.push_back(build(e, in, AccelerationStructureKind::BottomLevel));
    if (!shapes.back()) return 0;
  }
  return submit(e);
}
/** Starts on a frame. */
API int rays_trace(const void *job, uint64_t size, int w, int h) {
  std::vector<AccelerationStructureInstanceDescGeneric> list(things.size());
  for (size_t i = 0; i < things.size(); i++) {
    memcpy(list[i].transform, things[i].now, 48);
    list[i].instanceID = (uint32_t)i, list[i].instanceMask = things[i].lets ? 2 : 1, list[i].instanceContributionToHitGroupIndex = 0;
    list[i].flags = AccelerationStructureInstanceFlags::ForceOpaque | AccelerationStructureInstanceFlags::TriangleFacingCullDisable;
    list[i].accelerationStructure = shapes[things[i].shape]->getHandle();
  }
  auto type = getAccelerationStructureInstanceDescType(chip);
  size_t each = getAccelerationStructureInstanceDescSize(type);
  std::vector<uint8_t> native(list.size() * each);
  convertAccelerationStructureInstanceDescs(list.size(), type, native.data(), each, list.data(), sizeof list[0]);
  AccelerationStructureBuildInput in = {};
  in.type = AccelerationStructureBuildInputType::Instances;
  auto where = buffer(native.size(), BufferUsage::AccelerationStructureBuildInput, native.data());
  in.instances.instanceBuffer = BufferOffsetPair(where, 0);
  in.instances.instanceCount = (uint32_t)list.size(), in.instances.instanceStride = (uint32_t)each;
  if (dots != (size_t)w * h * 32) {
    if (seen) chip->unmapBuffer(read), seen = nullptr;
    dots = (size_t)w * h * 32;
    buffers[DOTS] = buffer(dots, BufferUsage::UnorderedAccess | BufferUsage::CopySource);
    read = buffer(dots, BufferUsage::CopyDestination, nullptr, MemoryType::ReadBack);
  }
  ComPtr<ICommandEncoder> e;
  OK(queue->createCommandEncoder(e.writeRef()));
  world = build(e, in, AccelerationStructureKind::TopLevel);
  if (!world || !submit(e)) return 0;
  // a film's are so many rows at a time, or whatever else is on the screen would wait for all of it
  std::vector<uint8_t> its((const uint8_t *)job, (const uint8_t *)job + size);
  uint32_t paths;
  memcpy(&paths, its.data() + size - 24, 4);
  const uint32_t rows = paths > 4 ? 256 : h + 7;
  for (uint32_t y = 0; y < (uint32_t)h; y += rows) {
    memcpy(its.data() + size - 8, &y, 4);
    OK(queue->createCommandEncoder(e.writeRef()));
    auto *pass = e->beginComputePass();
    ShaderCursor root(pass->bindPipeline(trace));
    OK(root["job"].getDereferenced().setData(its.data(), its.size()));
    OK(root["world"].setBinding(world));
    for (int i = POINTS; i <= DOTS; i++) OK(root[names[i]].setBinding(buffers[i]));
    pass->dispatchCompute((w + 7) / 8, (std::min(rows, h - y) + 7) / 8, 1);
    pass->end();
    bool last = y + rows >= (uint32_t)h;
    if (last) e->copyBuffer(read, 0, buffers[DOTS], 0, dots);
    if (!submit(e, last)) return 0;
  }
  return 1;
}
/** 1 once it's there, and -1 if it went wrong. */
API int rays_done() {
  uint64_t now = 0;
  return SLANG_FAILED(fence->getCurrentValue(&now)) ? -1 : now >= asked;
}
API void *rays_dots() {
  if (seen) chip->unmapBuffer(read), seen = nullptr;
  return SLANG_SUCCEEDED(chip->mapBuffer(read, CpuAccessMode::Read, &seen)) ? seen : nullptr;
}
/** Lets go of the chip, which has to be before the program ends. */
API void rays_stop() {
  if (queue) queue->waitOnHost();
  if (seen) chip->unmapBuffer(read), seen = nullptr;
  world = nullptr, shapes.clear(), read = nullptr, trace = nullptr, fence = nullptr;
  for (auto &b : buffers) b = nullptr;
  queue = nullptr, chip = nullptr;
}
