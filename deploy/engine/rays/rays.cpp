// A chip's own ray tracing, whichever chip it is: it's given a scene as sdk/rays.ts packs it, and runs `trace` of
// sdk/rays/rays.slang. slang-rhi speaks to the chip: Metal on a Mac, Vulkan elsewhere.
#include "rays.h"
#include <slang-rhi/acceleration-structure-utils.h>
#include <cstdlib>

/** By the numbers they're bound to in rays.slang. */
constexpr int MOMENTS = 8;
enum { JOB, WORLD, POINTS, TRIANGLES, THINGS, STUFFS, LAMPS, PICTURES, DOTS };
static const char *names[] = {"job", "world0", "points", "triangles", "things", "stuffs", "lamps", "pictures", "dots"};
struct Thing { float now[12], was[12]; uint32_t first, tree, stuff, shape : 31, lets : 1; };
ComPtr<IDevice> chip;
ComPtr<ICommandQueue> queue;
std::mutex asking;
std::string wrong;
static ComPtr<IComputePipeline> trace;
static ComPtr<IBuffer> buffers[DOTS + 1], read;
static std::vector<ComPtr<IAccelerationStructure>> shapes;
static ComPtr<IAccelerationStructure> worlds[MOMENTS];
static ComPtr<IFence> fence;
static uint64_t asked;
static size_t dots, points;
static std::vector<uint32_t> triangles;
static std::vector<Thing> things;
static std::vector<ComPtr<IBuffer>> held;  // what the chip works in, until it has been given all its work
static void *seen;

/** What makes the light clean, as sdk/rays/clean.ts has planned it: its buffers, and what's run in turn. By clean.slang's numbers
 *  for what each is bound to; of the buffers the first two are the picture, and -2 is the dots. */
struct Step { int pipe; uint8_t layer[72]; int at[24]; uint32_t groups[3]; };
static const char *kinds[] = {"parts", "expose", "enter", "halve", "gather", "fold", "flat"};
static const char *bound[24] = {0, 0, 0, 0, 0, 0, 0, 0, "dots", 0, 0, 0, 0, 0, 0, "exposure", "numbers", "a", "b", "gives", "sizes", "cleaned", "finished", "depths"};
static ComPtr<IComputePipeline> pipes[7];
static bool matrix;  // the chip multiplies matrices of its own accord
static std::vector<ComPtr<IBuffer>> rooms;
static std::vector<Step> steps;

struct Says : IDebugCallback {
  void SLANG_MCALL handleMessage(DebugMessageType t, DebugMessageSource, const char *m) override { if (t == DebugMessageType::Error) wrong = m; }
} says;

ComPtr<IBuffer> buffer(size_t size, BufferUsage use, const void *from, MemoryType where) {
  BufferDesc d;
  d.size = std::max<size_t>(size, 16), d.usage = use, d.memoryType = where;
  std::vector<uint8_t> whole;
  if (from && size < d.size) whole.assign(d.size, 0), memcpy(whole.data(), from, size), from = whole.data();
  ComPtr<IBuffer> b;
  chip->createBuffer(d, from, b.writeRef());
  return b;
}
ComPtr<IComputePipeline> pipeline(slang::IModule *of, const char *name) {
  ComPtr<slang::IEntryPoint> entry;
  ComPtr<slang::IComponentType> whole, linked;
  ComPtr<slang::IBlob> said;
  ComPtr<IShaderProgram> program;
  ComPtr<IComputePipeline> made;
  auto make = [&] {
    OK(of->findEntryPointByName(name, entry.writeRef()));
    slang::IComponentType *parts[] = {of, entry};
    OK(of->getSession()->createCompositeComponentType(parts, 2, whole.writeRef(), said.writeRef()));
    OK(whole->link(linked.writeRef(), said.writeRef()));
    ShaderProgramDesc p;
    p.slangGlobalScope = linked;
    OK(chip->createShaderProgram(p, program.writeRef(), said.writeRef()));
    ComputePipelineDesc c;
    c.program = program;
    OK(chip->createComputePipeline(c, made.writeRef()));
    return 1;
  };
  make();
  return made;
}
/** Whether this chip traces rays itself, with rays.slang as `code`. */
API int rays_begin(const char *code, const char *by) {
  DeviceDesc d;
  d.deviceType = !strcmp(by, "metal") ? DeviceType::Metal : DeviceType::Vulkan;
  d.debugCallback = &says, d.enableValidation = getenv("RAEA_RAYS_CHECK") != nullptr;
  slang::PreprocessorMacroDesc with[] = {{"CHIP", "1"}, {"HALF", "1"}};
  d.slang.preprocessorMacros = with, d.slang.preprocessorMacroCount = 2;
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
  if (!(trace = pipeline(all, "trace"))) return 0;
  OK(chip->createFence({}, fence.writeRef()));
  return 1;
}
API const char *rays_wrong() { return wrong.c_str(); }
API const char *rays_chip() { return chip->getInfo().adapterName; }
API void rays_put(int which, const void *from, uint64_t size) {
  std::lock_guard l(asking);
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
  std::lock_guard l(asking);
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
/** Makes clean.slang, after rays.slang, into what the chip runs. */
API int rays_cleans(const char *code) {
  std::lock_guard l(asking);
  if (pipes[0]) return 1;
  ComPtr<slang::ISession> session;
  OK(chip->getSlangSession(session.writeRef()));
  ComPtr<slang::IBlob> said;
  CooperativeMatrixDesc m{16, 16, 16};
  // its threads have to go in 32s, as all of NVIDIA's do
  matrix = chip->hasFeature(Feature::CooperativeMatrix) && strstr(chip->getInfo().adapterName, "NVIDIA") && SLANG_SUCCEEDED(chip->isCooperativeMatrixSupported(m, &matrix)) && matrix;
  auto *all = session->loadModuleFromSourceString("clean", "clean.slang", ((matrix ? "#define MATRIX\n" : "") + std::string(code)).c_str(), said.writeRef());
  if (!all) return wrong = said ? (const char *)said->getBufferPointer() : "clean.slang can't be read", 0;
  for (int i = 0; i < 7; i++) if (!(pipes[i] = pipeline(all, kinds[i]))) return 0;
  return 1;
}
API void rays_anew() { std::lock_guard l(asking); queue->waitOnHost(), rooms.clear(), steps.clear(); }
API int rays_buffer(uint64_t size, const void *from) {
  std::lock_guard l(asking);
  rooms.push_back(buffer(size, BufferUsage::UnorderedAccess | BufferUsage::ShaderResource | BufferUsage::CopySource, from));
  return (int)rooms.size() - 1;
}
API int rays_step(const char *kind, const void *layer, const int *at, const uint32_t *groups) {
  Step s;
  s.pipe = int(std::find_if(kinds, kinds + 7, [&](const char *k) { return !strcmp(k, kind); }) - kinds);
  memcpy(s.layer, layer, sizeof s.layer), memcpy(s.at, at, sizeof s.at), memcpy(s.groups, groups, sizeof s.groups);
  return steps.push_back(s), s.pipe < 7;
}
static int clean(ICommandEncoder *e, const std::vector<uint32_t> &job) {
  auto *pass = e->beginComputePass();
  for (auto &s : steps) {
    ShaderCursor root(pass->bindPipeline(pipes[s.pipe]));
    OK(root["layer"].getDereferenced().setData(s.layer, sizeof s.layer));
    if (s.pipe == 4) OK(root["job"].getDereferenced().setData(job.data(), job.size() * 4));
    for (int i = 0; i < 24; i++) if (s.at[i] != -1) OK(root[bound[i]].setBinding(s.at[i] == -2 ? buffers[DOTS] : rooms[s.at[i]]));
    if (matrix && s.pipe > 4) { OK(root["has"].setBinding(rooms[s.at[17]])); OK(root["times"].setBinding(rooms[s.at[16]])); }
    pass->dispatchCompute(s.groups[0], s.groups[1], s.groups[2]);
  }
  pass->end();
  uint64_t at = 0;
  for (int i = 0; i < 2; i++) {
    uint64_t size = rooms[i]->getDesc().size;
    e->copyBuffer(read, at, rooms[i], 0, size), at += size;
  }
  return 1;
}
/** Starts on a frame. Its dots are read back; or, for a `slot`, the Neural Engine and the chip make it clean between them; or,
 *  for -2, the chip does by what it was given to run, and the picture's read back. */
API int rays_trace(const void *job, uint64_t size, int w, int h, int slot) {
  std::unique_lock l(asking);
  // where in the job they are, as rays.slang has it
  const auto *its = (const uint32_t *)job;
  const uint32_t paths = its[46], moments = its[52];
  const size_t many = things.size() / moments;
  ComPtr<ICommandEncoder> e;
  OK(queue->createCommandEncoder(e.writeRef()));
  auto type = getAccelerationStructureInstanceDescType(chip);
  const size_t each = getAccelerationStructureInstanceDescSize(type);
  std::vector<AccelerationStructureInstanceDescGeneric> list(many);
  std::vector<uint8_t> native(many * each);
  for (uint32_t k = 0; k < moments; k++) {
    for (size_t i = 0; i < many; i++) {
      auto &t = things[k * many + i];
      memcpy(list[i].transform, t.now, 48);
      list[i].instanceID = (uint32_t)i, list[i].instanceMask = t.lets ? 2 : 1, list[i].instanceContributionToHitGroupIndex = 0;
      list[i].flags = AccelerationStructureInstanceFlags::ForceOpaque | AccelerationStructureInstanceFlags::TriangleFacingCullDisable;
      list[i].accelerationStructure = shapes[t.shape]->getHandle();
    }
    convertAccelerationStructureInstanceDescs(many, type, native.data(), each, list.data(), sizeof list[0]);
    AccelerationStructureBuildInput in = {};
    in.type = AccelerationStructureBuildInputType::Instances;
    auto where = buffer(native.size(), BufferUsage::AccelerationStructureBuildInput, native.data());
    in.instances.instanceBuffer = BufferOffsetPair(where, 0);
    in.instances.instanceCount = (uint32_t)many, in.instances.instanceStride = (uint32_t)each;
    worlds[k] = build(e, in, AccelerationStructureKind::TopLevel);
    if (!worlds[k]) return 0;
  }
#ifdef __APPLE__
  if (slot >= 0) buffers[DOTS] = neural_dots(slot);
#endif
  const size_t back = slot == -2 ? rooms[0]->getDesc().size + rooms[1]->getDesc().size : (size_t)w * h * 32;
  if (slot < 0 && (dots != (size_t)w * h * 32 || !read || read->getDesc().size != back)) {
    if (seen) chip->unmapBuffer(read), seen = nullptr;
    dots = (size_t)w * h * 32;
    buffers[DOTS] = buffer(dots, BufferUsage::UnorderedAccess | BufferUsage::ShaderResource | BufferUsage::CopySource);
    read = buffer(back, BufferUsage::CopyDestination, nullptr, MemoryType::ReadBack);
  }
  if (!submit(e)) return 0;
  // a film's are so many rows at a time, or whatever else is on the screen would wait for all of it
  std::vector<uint32_t> part(its, its + size / 4);
  uint32_t rows = paths > 4 ? 256 : h + 7;
#ifdef __APPLE__
  if (slot >= 0) rows = neural_rows(h);
#endif
  for (uint32_t y = 0; y < (uint32_t)h; y += rows) {
#ifdef __APPLE__
    if (slot >= 0 && y == rows) l.unlock(), neural_rest(), l.lock();
#endif
    part[50] = y;
    OK(queue->createCommandEncoder(e.writeRef()));
    auto *pass = e->beginComputePass();
    ShaderCursor root(pass->bindPipeline(trace));
    OK(root["job"].getDereferenced().setData(part.data(), size));
    for (uint32_t k = 0; k < MOMENTS; k++) OK(root[("world" + std::to_string(k)).c_str()].setBinding(worlds[k < moments ? k : 0]));
    for (int i = POINTS; i <= DOTS; i++) OK(root[names[i]].setBinding(buffers[i]));
    pass->dispatchCompute((w + 7) / 8, (std::min(rows, h - y) + 7) / 8, 1);
    pass->end();
    bool last = y + rows >= (uint32_t)h;
    if (last && slot == -1) e->copyBuffer(read, 0, buffers[DOTS], 0, dots);
    if (last && slot == -2 && !clean(e, part)) return 0;
    if (!submit(e, last)) return 0;
  }
#ifdef __APPLE__
  if (slot >= 0) return neural_enter(job, size, slot);
#endif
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
#ifdef __APPLE__
  neural_stop();
#endif
  if (queue) queue->waitOnHost();
  if (seen) chip->unmapBuffer(read), seen = nullptr;
  for (auto &w : worlds) w = nullptr;
  shapes.clear(), read = nullptr, trace = nullptr, fence = nullptr;
  for (auto &b : buffers) b = nullptr;
  for (auto &p : pipes) p = nullptr;
  rooms.clear();
  queue = nullptr, chip = nullptr;
}
