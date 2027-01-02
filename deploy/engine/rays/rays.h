// What rays.cpp has that neural.mm works with.
#pragma once
#include <slang-rhi.h>
#include <slang-rhi/shader-cursor.h>
#include <algorithm>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>
#ifdef _WIN32
#define API extern "C" __declspec(dllexport)
#else
#define API extern "C" __attribute__((visibility("default")))
#endif
using namespace rhi;
extern ComPtr<IDevice> chip;
extern ComPtr<ICommandQueue> queue;
/** Whoever asks the chip for anything holds this. */
extern std::mutex asking;
extern std::string wrong;
#define OK(it) if (SLANG_FAILED(it)) { if (wrong.empty()) wrong = #it; return 0; }
ComPtr<IBuffer> buffer(size_t size, BufferUsage use, const void *from = nullptr, MemoryType where = MemoryType::DeviceLocal);
ComPtr<IComputePipeline> pipeline(slang::IModule *of, const char *name);
#ifdef __APPLE__
/** Where a frame's dots go that the Neural Engine is to have. */
IBuffer *neural_dots(int slot);
/** How many rows of it to ask for at once. */
int neural_rows(int h);
/** Until the frames before are out of its hands. */
void neural_rest();
/** Once the dots have been asked for: what the network's asked, and then it's in its hands. */
int neural_enter(const void *job, size_t size, int slot);
void neural_stop();
#endif
