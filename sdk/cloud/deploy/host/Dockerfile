# What a job on a workspace's own server runs in (jobs.py): raea's libraries, Mesa's Intel and CPU Vulkan drivers and an
# FFmpeg with Quick Sync. raea itself is mounted, so a new main build needs no new image. libmfx-gen1.2 is Quick Sync's
# runtime for 12th generation graphics on: without it every session fails (MFX -9).
FROM debian:trixie-slim
RUN sed -i 's/^Components: main$/Components: main non-free/' /etc/apt/sources.list.d/debian.sources \
    && apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
       ca-certificates python3 libasound2t64 libfontconfig1 fonts-noto-color-emoji fonts-dejavu-core libvulkan1 mesa-vulkan-drivers \
       vulkan-tools intel-media-va-driver-non-free libmfx-gen1.2 libvpl2 vainfo ffmpeg \
       libxext6 libx11-6 libgl1 libegl1 libxi6 libxfixes3 libxrender1 libxkbcommon0 > /dev/null \
    && rm -rf /var/lib/apt/lists/* \
    && ffmpeg -hide_banner -encoders | grep -qw h264_qsv && ffmpeg -hide_banner -decoders | grep -qw hevc_qsv
