// Followed light made clean on a Mac without leaving the chip: `enter` of sdk/rays/clean.slang writes what the network is asked
// where the Neural Engine reads it, `gather` reads its answers where they're written, and the finished picture lies where WebGPU
// can draw it. While the engine has one frame the graphics chip traces the next. neural.py makes the network.
// Apple's first: it has a Size of its own
#import <CoreML/CoreML.h>
#import <CoreVideo/CoreVideo.h>
#import <Metal/Metal.h>
#include "rays.h"
#include <array>
#include <condition_variable>
#include <deque>
#include <thread>

/** The network takes a square of the picture, and what's nearer its edge than this it can't see well. */
constexpr int SIDE = 1088, EDGE = 96, SLOTS = 3, DESKS = 2;
struct Layer { uint32_t w = SIDE, h = SIDE, left, right, gives, first, half, pool, last = 0, x = 0, y = 0, l = 0, t = 0, r = 0, b = 0, W, H; float kept; };
struct Tile { int x, y, l, t, r, b; };
struct Desk {
  ComPtr<IBuffer> asks, sizes, cleaned, answers[5];
  id<MLFeatureProvider> given;
  MLPredictionOptions *into;
};
struct Slot {
  ComPtr<IBuffer> dots, exposure, picture, far;
  CVPixelBufferRef seen[2] = {};
  Desk desks[DESKS];
  std::vector<uint8_t> job;
  uint64_t entered, turn;
  double began;
};
static MLModel *net;
static ComPtr<IComputePipeline> parts, expose, enter, halve, gather;
static ComPtr<IBuffer> numbers;
static ComPtr<IFence> steps, ready;  // what's been asked of the engine, and which pictures are there
static uint64_t step, turns;
static Slot slots[SLOTS];
static int W, H;
static std::vector<Tile> tiles;
static std::thread by;
static std::deque<Slot *> waiting;
static std::mutex m;
static std::condition_variable more;
static bool over, busy;
static double took, traced;  // how long the last frame's light took, in ms, and when it was there
static std::string failed;

static id<MTLSharedEvent> event(IFence *f) { NativeHandle n; f->getNativeHandle(&n); return (__bridge id<MTLSharedEvent>)(void *)n.value; }
/** Memory all three have: the engine and WebGPU as a picture, and the graphics chip as a buffer. */
static ComPtr<IBuffer> shared(int w, int h, OSType of, CVPixelBufferRef *as) {
  ComPtr<IBuffer> b;
  if (CVPixelBufferCreate(0, w, h, of, (__bridge CFDictionaryRef)@{(id)kCVPixelBufferIOSurfacePropertiesKey: @{}, (id)kCVPixelBufferBytesPerRowAlignmentKey: @64}, as)) return b;
  IOSurfaceRef s = CVPixelBufferGetIOSurface(*as);
  NativeHandle d;
  DeviceNativeHandles all;
  chip->getNativeDeviceHandles(&all);
  auto *metal = (__bridge id<MTLDevice>)(void *)all.handles[0].value;
  id<MTLBuffer> its = [metal newBufferWithBytesNoCopy:IOSurfaceGetBaseAddress(s) length:IOSurfaceGetAllocSize(s) & ~16383ul options:0 deallocator:nil];
  BufferDesc desc;
  desc.size = its.length, desc.usage = BufferUsage::UnorderedAccess | BufferUsage::ShaderResource;
  chip->createBufferFromNativeHandle({NativeHandleType::MTLBuffer, (uint64_t)(__bridge void *)its}, desc, b.writeRef());
  return b;
}
static MLMultiArray *array(CVPixelBufferRef p, int n, int side) { return [[MLMultiArray alloc] initWithPixelBuffer:p shape:@[@1, @(n), @(side), @(side)]]; }
static bool sit(Desk &d) {
  auto use = BufferUsage::UnorderedAccess | BufferUsage::ShaderResource;
  NSError *e;
  CVPixelBufferRef p = 0;
  if (!(d.asks = shared(SIDE / 2, SIDE / 2 * 128, kCVPixelFormatType_OneComponent16Half, &p))) return false;
  d.given = [[MLDictionaryFeatureProvider alloc] initWithDictionary:@{@"x": array(p, 128, SIDE / 2)} error:&e];
  CVPixelBufferRelease(p);
  auto *b = [NSMutableDictionary new];
  for (int l = 0; l < 5; l++) {
    int n = l < 4 ? 120 : 100, side = SIDE >> (l + 1);
    if (!(d.answers[l] = shared(side, side * n, kCVPixelFormatType_OneComponent16Half, &p))) return false;
    b[[NSString stringWithFormat:@"f%d", l]] = array(p, n, side);
    CVPixelBufferRelease(p);
  }
  d.into = [MLPredictionOptions new], d.into.outputBackings = b;
  d.sizes = buffer(SIDE * SIDE * 11, use), d.cleaned = buffer(SIDE * SIDE * 11, use);
  return d.given && d.sizes && d.cleaned;
}
/** Where the tiles are along one side. */
static std::vector<std::array<int, 3>> along(int size) {
  int many = size <= SIDE ? 1 : (size - 2 * EDGE + SIDE - 2 * EDGE - 1) / (SIDE - 2 * EDGE);
  std::vector<std::array<int, 3>> all;
  for (int i = 0; i < many; i++) all.push_back({many > 1 ? i * (size - SIDE) / (many - 1) : 0, 0, size});
  for (int i = 1; i < many; i++) all[i][1] = all[i - 1][2] = (all[i][0] + all[i - 1][0] + SIDE) / 2;
  return all;
}
static int run(IComputePassEncoder *pass, IComputePipeline *pipe, const Slot &s, const Desk *d, const Layer &layer, int w, int h) {
  auto *root = pass->bindPipeline(pipe);
  ShaderCursor at(root);
  auto give = [&](const char *name, IBuffer *b) { auto to = at[name]; return to.isValid() ? to.setBinding(b) : SLANG_OK; };
  OK(at["layer"].getDereferenced().setData(&layer, sizeof layer));
  OK(at["job"].getDereferenced().setData(s.job.data(), s.job.size()));
  OK(give("dots", s.dots)); OK(give("exposure", s.exposure)); OK(give("numbers", numbers));
  OK(give("finished", s.picture)); OK(give("depths", s.far));
  if (d) { OK(give("sizes", d->sizes)); OK(give("cleaned", d->cleaned)); OK(give("asking", d->asks)); OK(give("answers", d->answers[layer.last])); }
  pass->dispatchCompute((w + 7) / 8, (h + 7) / 8, 1);
  return 1;
}
static Layer of(const Tile &t) { Layer l = {}; l.x = t.x, l.y = t.y, l.l = t.l, l.t = t.t, l.r = t.r, l.b = t.b, l.W = W, l.H = H; return l; }
static int send(ICommandEncoder *e, IFence *f, uint64_t value) {
  ComPtr<ICommandBuffer> c;
  OK(e->finish(c.writeRef()));
  ICommandBuffer *one = c;
  SubmitDesc s;
  s.commandBuffers = &one, s.commandBufferCount = 1;
  if (f) s.signalFences = &f, s.signalFenceValues = &value, s.signalFenceCount = 1;
  OK(queue->submit(s));
  return 1;
}
/** Asks of these tiles what the network is to answer. */
static int ask(Slot &s, size_t from) {
  ComPtr<ICommandEncoder> e;
  OK(queue->createCommandEncoder(e.writeRef()));
  auto *pass = e->beginComputePass();
  if (!from && (!run(pass, parts, s, 0, of(tiles[0]), (W + 15) / 16, (H + 15) / 16) || !run(pass, expose, s, 0, of(tiles[0]), 1, 1))) return 0;
  for (size_t i = from; i < std::min(tiles.size(), from + DESKS); i++) {
    auto l = of(tiles[i]);
    if (!run(pass, enter, s, &s.desks[i - from], l, SIDE / 2, SIDE / 2)) return 0;
    for (l.last = 1; l.last < 5; l.last++) if (!run(pass, halve, s, &s.desks[i - from], l, SIDE >> l.last, SIDE >> l.last)) return 0;
  }
  pass->end();
  return send(e, steps, s.entered = ++step);
}
/** Makes these tiles clean by what it answered. */
static int take(Slot &s, size_t from) {
  ComPtr<ICommandEncoder> e;
  OK(queue->createCommandEncoder(e.writeRef()));
  auto *pass = e->beginComputePass();
  for (size_t i = from; i < std::min(tiles.size(), from + DESKS); i++) {
    auto l = of(tiles[i]);
    for (int k = 4; k >= 0; k--) if (l.last = k, !run(pass, gather, s, &s.desks[i - from], l, SIDE >> k, SIDE >> k)) return 0;
  }
  pass->end();
  return send(e, from + DESKS >= tiles.size() ? ready.get() : nullptr, s.turn);
}
static double now() { return CFAbsoluteTimeGetCurrent() * 1e3; }
static std::string clean(Slot &s) {
  for (size_t from = 0; from < tiles.size(); from += DESKS) {
    if (from) { std::lock_guard l(asking); if (!ask(s, from)) return wrong; }
    if (@available(macOS 12, *)) if (![event(steps) waitUntilSignaledValue:s.entered timeoutMS:120000]) return "the graphics chip didn't answer";
    if (!from) { std::lock_guard l(m); double at = now(); took = at - std::max(traced, s.began), traced = at; }
    for (size_t i = from; i < std::min(tiles.size(), from + DESKS); i++) {
      NSError *e;
      if (@available(macOS 14, *)) if (![net predictionFromFeatures:s.desks[i - from].given options:s.desks[i - from].into error:&e]) return e.localizedDescription.UTF8String;
    }
    std::lock_guard l(asking);
    if (!take(s, from)) return wrong;
  }
  return "";
}
static void work() {
  for (;;) @autoreleasepool {
    std::unique_lock l(m);
    more.wait(l, [] { return over || !waiting.empty(); });
    if (over) return;
    auto *s = waiting.front();
    waiting.pop_front(), busy = true;
    l.unlock();
    auto why = clean(*s);
    l.lock(), busy = false, failed = why, l.unlock();
    more.notify_all();
    if (why.empty()) continue;
    // whoever waits for the picture mustn't wait for ever
    event(ready).signaledValue = s->turn;
  }
}
/** Whether this Mac has a Neural Engine that will do it: clean.slang after rays.slang as `code`, the network's own numbers for
 *  what's left to the graphics chip, and the network at `at`. */
API int rays_neural(const char *code, const void *its, uint64_t size, const char *at) {
  @autoreleasepool {
    std::lock_guard l(asking);
    if (@available(macOS 15, *)) {
      bool has = false;
      for (id d in MLModel.availableComputeDevices) has |= [d isKindOfClass:MLNeuralEngineComputeDevice.class];
      if (!has) return 0;
      auto *o = [MLModelConfiguration new];
      o.computeUnits = MLComputeUnitsCPUAndNeuralEngine;
      NSError *e;
      if (!(net = [MLModel modelWithContentsOfURL:[NSURL fileURLWithPath:@(at)] configuration:o error:&e])) return wrong = e.localizedDescription.UTF8String, 0;
    } else return 0;
    ComPtr<slang::ISession> session;
    OK(chip->getSlangSession(session.writeRef()));
    ComPtr<slang::IBlob> said;
    auto *all = session->loadModuleFromSourceString("clean", "clean.slang", code, said.writeRef());
    if (!all) return wrong = said ? (const char *)said->getBufferPointer() : "clean.slang can't be read", 0;
    if (!(parts = pipeline(all, "parts")) || !(expose = pipeline(all, "expose")) || !(enter = pipeline(all, "enter")) || !(halve = pipeline(all, "halve")) || !(gather = pipeline(all, "gather"))) return 0;
    numbers = buffer(size, BufferUsage::ShaderResource, its);
    OK(chip->createFence({}, steps.writeRef()));
    OK(chip->createFence({}, ready.writeRef()));
    by = std::thread(work);
    return 1;
  }
}
static void empty() {
  for (auto &s : slots) { for (auto p : s.seen) CVPixelBufferRelease(p); s = {}; }
}
/** Makes room for pictures of this size, once nothing's on its way. */
API int rays_room(int w, int h) {
  if (W == w && H == h) return 1;
  for (;; usleep(1000)) { std::lock_guard l(m); if (event(ready).signaledValue >= turns) break; }
  std::lock_guard l(asking);
  queue->waitOnHost(), empty(), tiles.clear(), W = w, H = h;
  for (auto y : along(h)) for (auto x : along(w)) tiles.push_back({x[0], y[0], x[1], y[1], x[2], y[2]});
  auto use = BufferUsage::UnorderedAccess | BufferUsage::ShaderResource;
  bool fine = true;
  for (auto &s : slots) {
    s.dots = buffer((size_t)w * h * 32, use), s.exposure = buffer(4 + (size_t)((w + 15) / 16) * ((h + 15) / 16) * 4, use);
    s.picture = shared(w, h, kCVPixelFormatType_64RGBAHalf, &s.seen[0]), s.far = shared(w, h, kCVPixelFormatType_TwoComponent16Half, &s.seen[1]);
    for (auto &d : s.desks) fine = fine && sit(d);
    fine = fine && s.dots && s.exposure && s.picture && s.far;
  }
  if (!fine) empty(), W = H = 0, wrong = "there's no memory for the Neural Engine";
  return fine;
}
// WebGPU's drawing waits on the chip for a picture, and macOS stops whatever has waited there for more than a second or so. So a
// frame that takes long is traced some rows at a time, and the one before gets its turn after the first of them
IBuffer *neural_dots(int slot) { return slots[slot].began = now(), slots[slot].dots; }
int neural_rows(int h) { std::lock_guard l(m); return !took ? 128 : took < 60 ? h + 7 : std::max(8, int(h * 50 / took)) & ~7; }
void neural_rest() { std::unique_lock l(m); more.wait(l, [] { return over || (waiting.empty() && !busy); }); }
int neural_enter(const void *job, size_t size, int slot) {
  auto &s = slots[slot];
  s.job.assign((const uint8_t *)job, (const uint8_t *)job + size), s.turn = ++turns;
  if (!ask(s, 0)) return 0;
  { std::lock_guard l(m); waiting.push_back(&s); }
  more.notify_all();
  return 1;
}
/** A slot's picture, or how far off it is: what WebGPU draws from. */
API void *rays_surface(int slot, int which) { return CVPixelBufferGetIOSurface(slots[slot].seen[which]); }
/** What says a picture is there, by reaching its turn. */
API void *rays_event() { return (__bridge void *)event(ready); }
API double rays_turn(int slot) { return (double)slots[slot].turn; }
/** How long a frame's light takes, in ms, or 0 before there's been one. */
API double rays_took() { std::lock_guard l(m); return took; }
/** 1 once a slot's light has been followed, and -1 if one went wrong. */
API int rays_traced(int slot) {
  std::lock_guard l(m);
  if (!failed.empty()) return wrong = failed, -1;
  return event(steps).signaledValue >= slots[slot].entered;
}
void neural_stop() {
  if (by.joinable()) { { std::lock_guard l(m); over = true; } more.notify_all(); by.join(); }
  if (queue) queue->waitOnHost();
  empty();
  parts = expose = enter = halve = gather = nullptr, numbers = nullptr, steps = ready = nullptr, net = nil;
}
