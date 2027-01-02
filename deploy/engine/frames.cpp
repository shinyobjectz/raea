// A video's frames as the graphics chip has them: read by its video part, drawn on by WebGPU where they lie, and written by
// its video part again. Nothing is copied out. FFmpeg's own libraries read and write; Dawn is told of each frame by the
// switchboard its calls go through, so what JavaScript asks for as a texture named "frame ADDRESS PLANE" is that frame.
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavfilter/avfilter.h>
#include <libavfilter/buffersink.h>
#include <libavfilter/buffersrc.h>
#include <libavformat/avformat.h>
#include <libavutil/hwcontext.h>
}
#include <dawn/dawn_proc_table.h>
#include <dlfcn.h>
#include <atomic>
#include <cmath>
#include <cstring>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#ifdef __APPLE__
#include <CoreVideo/CoreVideo.h>
constexpr auto CHIP = AV_HWDEVICE_TYPE_VIDEOTOOLBOX;
constexpr auto ON_CHIP = AV_PIX_FMT_VIDEOTOOLBOX;
constexpr WGPUFeatureName WANTS[] = {WGPUFeatureName_SharedTextureMemoryIOSurface, WGPUFeatureName_SharedFenceMTLSharedEvent, WGPUFeatureName_DawnMultiPlanarFormats, WGPUFeatureName_MultiPlanarRenderTargets, WGPUFeatureName_MultiPlanarFormatExtendedUsages};
#else
#include <libavutil/hwcontext_vaapi.h>
#include <unistd.h>
#include <va/va_drmcommon.h>
constexpr auto CHIP = AV_HWDEVICE_TYPE_VAAPI;
constexpr auto ON_CHIP = AV_PIX_FMT_VAAPI;
constexpr WGPUFeatureName WANTS[] = {WGPUFeatureName_SharedTextureMemoryDmaBuf, WGPUFeatureName_SharedFenceSyncFD};
#endif
using namespace std;

static DawnProcTable dawn;
static AVBufferRef *chip;
static mutex saying;
static string wrong;
struct Stop {};
static void must(int r, const char *what) {
  if (r >= 0) return;
  char why[128];
  av_strerror(r, why, sizeof why);
  lock_guard l(saying);
  wrong = string(what) + ": " + why;
  throw Stop{};
}

/** One of the chip's frames as WebGPU has it: its brightness, and its colour at half the size. */
struct Shared {
  WGPUSharedTextureMemory memory[2] = {};
  WGPUTexture texture[2] = {};
};
struct Pool {
  map<uintptr_t, Shared> all;
  ~Pool() {
    for (auto &[_, s] : all)
      for (int i = 0; i < 2; i++) {
        if (s.texture[i]) dawn.textureRelease(s.texture[i]);
        if (s.memory[i]) dawn.sharedTextureMemoryRelease(s.memory[i]);
      }
  }
};
struct Frame {
  AVFrame *av;
  Pool *pool;
  /** Which memory it is. What a Mac wraps it in is another each time. */
  uintptr_t key() const {
#ifdef __APPLE__
    return (uintptr_t)CVPixelBufferGetIOSurface((CVPixelBufferRef)av->data[3]);
#else
    return (uintptr_t)av->data[3];
#endif
  }
};

static void share(WGPUDevice device, const AVFrame *av, Shared &s) {
#ifdef __APPLE__
  // there it's one texture of two planes: it's asked for twice, for each to be used by itself
  for (auto &memory : s.memory) {
    WGPUSharedTextureMemoryIOSurfaceDescriptor io = WGPU_SHARED_TEXTURE_MEMORY_IO_SURFACE_DESCRIPTOR_INIT;
    io.ioSurface = CVPixelBufferGetIOSurface((CVPixelBufferRef)av->data[3]);
    io.allowStorageBinding = false;
    WGPUSharedTextureMemoryDescriptor m = WGPU_SHARED_TEXTURE_MEMORY_DESCRIPTOR_INIT;
    m.nextInChain = &io.chain;
    memory = dawn.deviceImportSharedTextureMemory(device, &m);
  }
#else
  VADisplay va = ((AVVAAPIDeviceContext *)((AVHWDeviceContext *)chip->data)->hwctx)->display;
  VADRMPRIMESurfaceDescriptor d{};
  if (vaExportSurfaceHandle(va, (VASurfaceID)(uintptr_t)av->data[3], VA_SURFACE_ATTRIB_MEM_TYPE_DRM_PRIME_2, VA_EXPORT_SURFACE_READ_WRITE | VA_EXPORT_SURFACE_SEPARATE_LAYERS, &d)) return;
  for (int i = 0; i < 2; i++) {
    auto &l = d.layers[i];
    auto &o = d.objects[l.object_index[0]];
    WGPUSharedTextureMemoryDmaBufPlane plane{o.fd, l.offset[0], l.pitch[0]};
    WGPUSharedTextureMemoryDmaBufDescriptor buf = WGPU_SHARED_TEXTURE_MEMORY_DMA_BUF_DESCRIPTOR_INIT;
    buf.size = {(uint32_t)av->width >> i, (uint32_t)av->height >> i, 1};
    buf.drmFormat = l.drm_format;
    buf.drmModifier = o.drm_format_modifier;
    buf.planeCount = 1;
    buf.planes = &plane;
    WGPUSharedTextureMemoryDescriptor m = WGPU_SHARED_TEXTURE_MEMORY_DESCRIPTOR_INIT;
    m.nextInChain = &buf.chain;
    s.memory[i] = dawn.deviceImportSharedTextureMemory(device, &m);
  }
  for (uint32_t i = 0; i < d.num_objects; i++) close(d.objects[i].fd);
#endif
}
#ifdef __APPLE__
/** Which plane of its frame each of our textures is for. */
static map<WGPUTexture, WGPUTextureAspect> halves;
static WGPUTextureView createView(WGPUTexture t, const WGPUTextureViewDescriptor *d) {
  auto half = halves.find(t);
  if (half == halves.end()) return dawn.textureCreateView(t, d);
  WGPUTextureViewDescriptor its = d ? *d : WGPUTextureViewDescriptor WGPU_TEXTURE_VIEW_DESCRIPTOR_INIT;
  its.aspect = half->second;
  its.format = half->second == WGPUTextureAspect_Plane0Only ? WGPUTextureFormat_R8Unorm : WGPUTextureFormat_RG8Unorm;
  return dawn.textureCreateView(t, &its);
}
#endif
#ifdef __APPLE__
/** What another of raea's libraries draws for WebGPU to read (rays/neural.mm): a texture named "surface ADDRESS". */
static map<void *, pair<WGPUSharedTextureMemory, WGPUTexture>> surfaces;
static WGPUDevice on;
#endif
static WGPUTexture createTexture(WGPUDevice device, const WGPUTextureDescriptor *d) {
  void *at;
  int plane;
  string name = d->label.data ? string(d->label.data, d->label.length == WGPU_STRLEN ? strlen(d->label.data) : d->label.length) : "";
#ifdef __APPLE__
  if (sscanf(name.c_str(), "surface %p", &at) == 1) {
    WGPUSharedTextureMemoryIOSurfaceDescriptor io = WGPU_SHARED_TEXTURE_MEMORY_IO_SURFACE_DESCRIPTOR_INIT;
    io.ioSurface = at;
    WGPUSharedTextureMemoryDescriptor m = WGPU_SHARED_TEXTURE_MEMORY_DESCRIPTOR_INIT;
    m.nextInChain = &io.chain;
    auto &[memory, texture] = surfaces[at];
    on = device, memory = dawn.deviceImportSharedTextureMemory(device, &m), texture = dawn.sharedTextureMemoryCreateTexture(memory, d);
    dawn.textureAddRef(texture);
    return texture;
  }
#endif
  if (sscanf(name.c_str(), "frame %p %d", &at, &plane) != 2) return dawn.deviceCreateTexture(device, d);
  auto *f = (Frame *)at;
  auto &s = f->pool->all[f->key()];
  if (!s.memory[0]) share(device, f->av, s);
#ifdef __APPLE__
  WGPUTextureDescriptor both = *d;
  WGPUSharedTextureMemoryProperties p = WGPU_SHARED_TEXTURE_MEMORY_PROPERTIES_INIT;
  dawn.sharedTextureMemoryGetProperties(s.memory[plane], &p);
  both.format = p.format;
  both.size = p.size;
  d = &both;
#endif
  s.texture[plane] = dawn.sharedTextureMemoryCreateTexture(s.memory[plane], d);
#ifdef __APPLE__
  halves[s.texture[plane]] = plane ? WGPUTextureAspect_Plane1Only : WGPUTextureAspect_Plane0Only;
#endif
  dawn.textureAddRef(s.texture[plane]);
  return s.texture[plane];
}
static WGPUFuture requestDevice(WGPUAdapter adapter, const WGPUDeviceDescriptor *d, WGPURequestDeviceCallbackInfo cb) {
  WGPUDeviceDescriptor more = *d;
  vector<WGPUFeatureName> features(d->requiredFeatures, d->requiredFeatures + d->requiredFeatureCount);
  for (auto f : WANTS)
    if (dawn.adapterHasFeature(adapter, f)) features.push_back(f);
  more.requiredFeatures = features.data();
  more.requiredFeatureCount = features.size();
  return dawn.adapterRequestDevice(adapter, &more, cb);
}

/** Frames handed from one thread to another. */
template <class T> struct Queue {
  mutex m;
  condition_variable changed;
  deque<T> all;
  bool closed = false;
  void put(T x) { { lock_guard l(m); all.push_back(x); } changed.notify_all(); }
  void close() { { lock_guard l(m); closed = true; } changed.notify_all(); }
};

struct Reader {
  Pool pool;
  Queue<AVFrame *> ready;
  atomic<bool> stopped{false};
  thread by;
  void read(string file, double from, string line, int ahead, int64_t frames) {
    AVFormatContext *in = 0;
    AVCodecContext *codec = 0;
    AVFilterGraph *graph = 0;
    AVFilterContext *first = 0, *last = 0;
    AVPacket *packet = av_packet_alloc();
    AVFrame *f = av_frame_alloc();
    int64_t end = 0;
    try {
      must(avformat_open_input(&in, file.c_str(), 0, 0), file.c_str());
      must(avformat_find_stream_info(in, 0), file.c_str());
      const AVCodec *which;
      int n = av_find_best_stream(in, AVMEDIA_TYPE_VIDEO, -1, -1, &which, 0);
      must(n, file.c_str());
      AVStream *s = in->streams[n];
      for (unsigned i = 0; i < in->nb_streams; i++) in->streams[i]->discard = (int)i == n ? AVDISCARD_DEFAULT : AVDISCARD_ALL;
      codec = avcodec_alloc_context3(which);
      must(avcodec_parameters_to_context(codec, s->codecpar), "the codec");
      codec->pkt_timebase = s->time_base;
      codec->hw_device_ctx = av_buffer_ref(chip);
      // at its own size a clip's frames are the codec's, all the way
      codec->extra_hw_frames = ahead + 10;
      codec->get_format = [](AVCodecContext *, const AVPixelFormat *p) {
        for (; *p != AV_PIX_FMT_NONE; p++)
          if (*p == ON_CHIP) return *p;
        return AV_PIX_FMT_NONE;
      };
      must(avcodec_open2(codec, which, 0), "the codec");
      // as the ffmpeg program seeks: to the keyframe before, and time counts from where it was sent
      int64_t zero = llrint(from * AV_TIME_BASE) + (in->start_time == AV_NOPTS_VALUE ? 0 : in->start_time), to = zero;
      if (!(in->iformat->flags & AVFMT_SEEK_TO_PTS) && s->codecpar->video_delay) to -= 3 * AV_TIME_BASE / 23;
      if (from > 0) avformat_seek_file(in, -1, INT64_MIN, to, to, 0);
      zero = av_rescale_q(zero, AV_TIME_BASE_Q, s->time_base);
      auto filtered = [&] {
        for (int e; !stopped;) {
          AVFrame *out = av_frame_alloc();
          if ((e = av_buffersink_get_frame(last, out)) < 0) {
            av_frame_free(&out);
            if (e != AVERROR(EAGAIN) && e != AVERROR_EOF) must(e, "the filters");
            return e != AVERROR_EOF;
          }
          unique_lock l(ready.m);
          ready.changed.wait(l, [&] { return stopped || (int)ready.all.size() < ahead; });
          ready.all.push_back(out);
          ready.changed.notify_all();
          if (!--frames) return false;
        }
        return false;
      };
      auto decoded = [&] {
        for (int e;;) {
          if ((e = avcodec_receive_frame(codec, f)) == AVERROR(EAGAIN)) return true;
          if (e == AVERROR_EOF) return false;
          must(e, "a frame");
          f->pts = f->best_effort_timestamp - zero;
          end = f->pts + f->duration;
          if (!graph) {
            graph = avfilter_graph_alloc();
            first = avfilter_graph_alloc_filter(graph, avfilter_get_by_name("buffer"), "in");
            auto *p = av_buffersrc_parameters_alloc();
            p->format = f->format; p->time_base = s->time_base; p->width = f->width; p->height = f->height;
            p->sample_aspect_ratio = f->sample_aspect_ratio; p->frame_rate = av_guess_frame_rate(in, s, 0); p->hw_frames_ctx = f->hw_frames_ctx;
            must(av_buffersrc_parameters_set(first, p), "the filters");
            av_free(p);
            must(avfilter_init_str(first, 0), "the filters");
            must(avfilter_graph_create_filter(&last, avfilter_get_by_name("buffersink"), "out", 0, 0, graph), "the filters");
            AVFilterInOut *a = avfilter_inout_alloc(), *b = avfilter_inout_alloc();
            *a = {av_strdup("in"), first, 0, 0};
            *b = {av_strdup("out"), last, 0, 0};
            must(avfilter_graph_parse_ptr(graph, line.c_str(), &b, &a, 0), line.c_str());
            avfilter_inout_free(&a);
            avfilter_inout_free(&b);
            for (unsigned i = 0; i < graph->nb_filters; i++) graph->filters[i]->extra_hw_frames = ahead + 8;
            must(avfilter_graph_config(graph, 0), line.c_str());
          }
          must(av_buffersrc_add_frame(first, f), "the filters");
          if (!filtered()) return false;
        }
      };
      bool more = true;
      while (more && !stopped && av_read_frame(in, packet) >= 0) {
        // a packet that's broken is passed over, as players do
        if (packet->stream_index == n && avcodec_send_packet(codec, packet) >= 0) more = decoded();
        av_packet_unref(packet);
      }
      if (more && !stopped) {
        avcodec_send_packet(codec, 0);
        decoded();
        if (first && frames) {
          must(av_buffersrc_close(first, end, 0), "the filters");
          filtered();
        }
      }
    } catch (Stop) {}
    ready.close();
    {
      // Intel's driver falls over where a codec goes while a frame of its is waited for
      unique_lock l(ready.m);
      ready.changed.wait(l, [&] { return !!stopped; });
    }
    av_packet_free(&packet);
    av_frame_free(&f);
    avfilter_graph_free(&graph);
    avcodec_free_context(&codec);
    avformat_close_input(&in);
  }
};

struct Kind {
  AVBufferRef *frames;
  Pool pool;
};
/** The encoder's own frames, which every video of that size takes from. */
static Kind &kind(int w, int h) {
  static mutex one;
  lock_guard l(one);
  static map<pair<int, int>, Kind> all;
  auto &size = all[{w, h}];
  if (size.frames) return size;
  auto *made = av_hwframe_ctx_alloc(chip);
  auto *c = (AVHWFramesContext *)made->data;
  c->format = ON_CHIP; c->sw_format = AV_PIX_FMT_NV12; c->width = w; c->height = h;
#ifndef __APPLE__
  c->initial_pool_size = 24;
#endif
  must(av_hwframe_ctx_init(made), "the frames");
  size.frames = made;
  return size;
}
static void options(AVDictionary **d, const string &line) { must(av_dict_parse_string(d, line.c_str(), "=", " ", 0), line.c_str()); }
/** Whose turn it is to have an encoder: one that waits for it is never waited for by one before it. */
static int given = 0, had = 0;
static struct { mutex m; condition_variable changed; } turns;
struct Writer {
  Queue<AVFrame *> drawn;
  int turn;
  atomic<int> state{0};
  thread by;
  void write(string name, int w, int h, int fps, string by, string how, string into) {
    AVCodecContext *codec = 0;
    AVFormatContext *file = 0;
    AVPacket *p = av_packet_alloc();
    AVFrame *f = 0;
    AVDictionary *d = 0;
    /** The next one drawn, or none after the last. */
    auto next = [&] {
      av_frame_free(&f);
      unique_lock l(drawn.m);
      drawn.changed.wait(l, [&] { return drawn.closed || !drawn.all.empty(); });
      if (!drawn.all.empty()) f = drawn.all.front(), drawn.all.pop_front();
      return !!f;
    };
    bool whole = false;
    try {
      const AVCodec *its = avcodec_find_encoder_by_name(by.c_str());
      if (!its) must(AVERROR_ENCODER_NOT_FOUND, by.c_str());
      auto open = [&]() -> int {
        try {
        codec = avcodec_alloc_context3(its);
        codec->width = w; codec->height = h; codec->pix_fmt = ON_CHIP; codec->time_base = {1, fps}; codec->framerate = {fps, 1};
        codec->hw_frames_ctx = av_buffer_ref(kind(w, h).frames);
        codec->color_range = AVCOL_RANGE_MPEG; codec->colorspace = AVCOL_SPC_BT709; codec->color_primaries = AVCOL_PRI_BT709; codec->color_trc = AVCOL_TRC_BT709;
        codec->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
        av_dict_free(&d);
        options(&d, how);
        } catch (Stop) { return AVERROR(EINVAL); }
        return avcodec_open2(codec, its, &d);
      };
      unique_lock l(turns.m);
      turns.changed.wait(l, [&] { return had == turn; });
      l.unlock();
      int e = open();
#ifdef __APPLE__
      // a Mac has only so many at once, for every program on it: this one's comes when another's is done
      for (int waited = 0; e == AVERROR_EXTERNAL && waited < 1200; waited++) {
        avcodec_free_context(&codec);
        this_thread::sleep_for(chrono::milliseconds(50));
        av_log_set_level(AV_LOG_FATAL);
        e = open();
        av_log_set_level(AV_LOG_ERROR);
      }
#endif
      l.lock();
      had++;
      l.unlock();
      turns.changed.notify_all();
      must(e, "the encoder");
      if (auto *left = av_dict_get(d, "", 0, AV_DICT_IGNORE_SUFFIX)) must(AVERROR_OPTION_NOT_FOUND, left->key);
      must(avformat_alloc_output_context2(&file, 0, "mp4", name.c_str()), name.c_str());
      auto *stream = avformat_new_stream(file, 0);
      must(avcodec_parameters_from_context(stream->codecpar, codec), "the file");
      stream->time_base = codec->time_base;
      stream->avg_frame_rate = codec->framerate;
      must(avio_open(&file->pb, name.c_str(), AVIO_FLAG_WRITE), name.c_str());
      options(&d, into);
      must(avformat_write_header(file, &d), "the file");
      int64_t n = 0;
      for (bool more = true; more;) {
        if ((more = next())) f->pts = n++;
        must(avcodec_send_frame(codec, f), "the encoder");
        while (!(e = avcodec_receive_packet(codec, p))) {
          p->duration = 1;
          av_packet_rescale_ts(p, codec->time_base, stream->time_base);
          must(av_interleaved_write_frame(file, p), "the file");
        }
        if (e != AVERROR(EAGAIN) && e != AVERROR_EOF) must(e, "the encoder");
      }
      must(av_write_trailer(file), "the file");
      must(avio_closep(&file->pb), "the file");
      whole = true;
    } catch (Stop) {
      // what's still to come is let go, for nothing to wait for its frames
      while (next()) {}
    }
    av_frame_free(&f);
    av_packet_free(&p);
    av_dict_free(&d);
    if (file && file->pb) avio_closep(&file->pb);
    avcodec_free_context(&codec);
    avformat_free_context(file);
    state = whole ? 1 : -1;
  }
};

#define JS extern "C" __attribute__((visibility("default")))
/** Puts itself between JavaScript and Dawn, which is at `path`, and finds the chip's video part. */
JS int frames_begin(const char *path, const char *device) {
  void *lib = dlopen(path, RTLD_LAZY | RTLD_NOLOAD);
  if (!lib) return 0;
  auto get = (const DawnProcTable &(*)())dlsym(lib, "_ZN4dawn6native8GetProcsEv");
  auto set = (void (*)(const DawnProcTable *))dlsym(lib, "dawnProcSetProcs");
  if (!get || !set) return 0;
  if (av_hwdevice_ctx_create(&chip, CHIP, *device ? device : 0, 0, 0) < 0) return 0;
  av_log_set_level(AV_LOG_ERROR);
  dawn = get();
  static DawnProcTable ours;
  ours = dawn;
  ours.adapterRequestDevice = requestDevice;
  ours.deviceCreateTexture = createTexture;
#ifdef __APPLE__
  ours.textureCreateView = createView;
#endif
  set(&ours);
  return 1;
}
JS const char *frames_wrong() { return wrong.c_str(); }
JS Reader *frames_read(const char *file, double from, const char *filters, int ahead, int64_t frames) {
  auto *r = new Reader;
  r->by = thread(&Reader::read, r, string(file), from, string(filters), ahead, frames);
  return r;
}
/** The next frame, once it's there. `state` says why there's none: 0 not yet, 1 that was the last. */
JS Frame *frames_next(Reader *r, int *state) {
  unique_lock l(r->ready.m);
  r->ready.changed.wait_for(l, chrono::milliseconds(1), [&] { return r->ready.closed || !r->ready.all.empty(); });
  if (r->ready.all.empty()) { *state = r->ready.closed; return 0; }
  auto *f = new Frame{r->ready.all.front(), &r->pool};
  r->ready.all.pop_front();
  l.unlock();
  r->ready.changed.notify_all();
#ifndef __APPLE__
  // the codec hands a frame over before it's all there
  vaSyncSurface(((AVVAAPIDeviceContext *)((AVHWDeviceContext *)chip->data)->hwctx)->display, (VASurfaceID)f->key());
#endif
  return f;
}
JS void frames_stop(Reader *r) {
  { lock_guard l(r->ready.m); r->stopped = true; }
  r->ready.changed.notify_all();
  r->by.join();
  for (auto *f : r->ready.all) av_frame_free(&f);
  delete r;
}
/** Which of its reader's frames this is: they come round again. */
JS double frames_which(Frame *f) { return (double)f->key(); }
/** WebGPU may use it from here on, once its textures are made, until `leave`. */
JS int frames_enter(Frame *f) {
  auto &s = f->pool->all[f->key()];
  for (int i = 0; i < 2; i++) {
    WGPUSharedTextureMemoryBeginAccessDescriptor d = WGPU_SHARED_TEXTURE_MEMORY_BEGIN_ACCESS_DESCRIPTOR_INIT;
    d.initialized = true;
#ifndef __APPLE__
    WGPUSharedTextureMemoryVkImageLayoutBeginState layout = WGPU_SHARED_TEXTURE_MEMORY_VK_IMAGE_LAYOUT_BEGIN_STATE_INIT;
    layout.oldLayout = layout.newLayout = 1; // as it lies
    d.nextInChain = &layout.chain;
#endif
    if (dawn.sharedTextureMemoryBeginAccess(s.memory[i], s.texture[i], &d) != WGPUStatus_Success) return 0;
  }
  return 1;
}
JS int frames_leave(Frame *f) {
  auto &s = f->pool->all[f->key()];
  int fine = 1;
  for (int i = 0; i < 2; i++) {
    WGPUSharedTextureMemoryEndAccessState d = WGPU_SHARED_TEXTURE_MEMORY_END_ACCESS_STATE_INIT;
#ifndef __APPLE__
    WGPUSharedTextureMemoryVkImageLayoutEndState layout = WGPU_SHARED_TEXTURE_MEMORY_VK_IMAGE_LAYOUT_END_STATE_INIT;
    d.nextInChain = &layout.chain;
#endif
    if (dawn.sharedTextureMemoryEndAccess(s.memory[i], s.texture[i], &d) != WGPUStatus_Success) fine = 0;
    else dawn.sharedTextureMemoryEndAccessStateFreeMembers(d);
  }
  return fine;
}
#ifdef __APPLE__
/** WebGPU may read a surface from here on, until `frames_back`: what it's asked waits for `event` to reach `turn`. */
JS int frames_lend(void *surface, void *event, double turn) {
  static map<void *, WGPUSharedFence> fences;
  auto &fence = fences[event];
  if (!fence) {
    WGPUSharedFenceMTLSharedEventDescriptor its = WGPU_SHARED_FENCE_MTL_SHARED_EVENT_DESCRIPTOR_INIT;
    its.sharedEvent = event;
    WGPUSharedFenceDescriptor f = WGPU_SHARED_FENCE_DESCRIPTOR_INIT;
    f.nextInChain = &its.chain;
    fence = dawn.deviceImportSharedFence(on, &f);
  }
  auto &[memory, texture] = surfaces[surface];
  uint64_t value = (uint64_t)turn;
  WGPUSharedTextureMemoryBeginAccessDescriptor d = WGPU_SHARED_TEXTURE_MEMORY_BEGIN_ACCESS_DESCRIPTOR_INIT;
  d.initialized = true, d.fences = &fence, d.fenceCount = 1, d.signaledValues = &value, d.signaledValueCount = 1;
  return dawn.sharedTextureMemoryBeginAccess(memory, texture, &d) == WGPUStatus_Success;
}
JS int frames_back(void *surface) {
  auto &[memory, texture] = surfaces[surface];
  WGPUSharedTextureMemoryEndAccessState d = WGPU_SHARED_TEXTURE_MEMORY_END_ACCESS_STATE_INIT;
  if (dawn.sharedTextureMemoryEndAccess(memory, texture, &d) != WGPUStatus_Success) return 0;
  dawn.sharedTextureMemoryEndAccessStateFreeMembers(d);
  return 1;
}
/** It isn't drawn from again. */
JS void frames_drop(void *surface) {
  auto &[memory, texture] = surfaces[surface];
  dawn.textureRelease(texture), dawn.sharedTextureMemoryRelease(memory), surfaces.erase(surface);
}
#endif
/** The chip has drawn all that used it. */
JS void frames_free(Frame *f) { av_frame_free(&f->av); delete f; }

JS Writer *frames_write(const char *file, int w, int h, int fps, const char *codec, const char *how, const char *into) {
  auto *o = new Writer;
  o->turn = given++;
  o->by = thread([=, name = string(file), codec = string(codec), how = string(how), into = string(into)] {
    o->write(name, w, h, fps, codec, how, into);
  });
  return o;
}
/** An empty frame to draw on, or none while enough are on their way to who writes them. */
JS Frame *frames_empty(Writer *o, int w, int h) {
  if (o) { lock_guard l(o->drawn.m); if (o->drawn.all.size() > 12) return 0; }
  AVFrame *f = av_frame_alloc();
  Kind *size = 0;
  try { size = &kind(w, h); } catch (Stop) {}
  if (!size || av_hwframe_get_buffer(size->frames, f, 0) < 0) { av_frame_free(&f); return 0; }
  f->color_range = AVCOL_RANGE_MPEG; f->colorspace = AVCOL_SPC_BT709; f->color_primaries = AVCOL_PRI_BT709; f->color_trc = AVCOL_TRC_BT709;
  return new Frame{f, &size->pool};
}
/** Drawn on, it's written after those before. */
JS void frames_put(Writer *o, Frame *f) { o->drawn.put(f->av); delete f; }
JS void frames_end(Writer *o) { o->drawn.close(); }
/** 0 while it's still at it, 1 when it's whole, -1 when it went wrong. Then it's gone. */
JS int frames_ended(Writer *o) {
  int s = o->state;
  if (!s) return 0;
  o->by.join();
  delete o;
  return s;
}
