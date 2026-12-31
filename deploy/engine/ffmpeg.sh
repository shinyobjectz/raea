#!/usr/bin/env bash
# The FFmpeg raea carries, in FOLDER: built from FFmpeg's own release and dav1d's, with only what's named here, so it's
# LGPL and a third of the size. It reads what people film, record, post and are sent; it writes what raea and its agents
# make. H.264 is written by the Mac's own chip or by Windows itself. A Mac builds a Mac's and a Linux builds Windows'.
# A Linux has a package for it, so raea carries none there.
#   deploy/engine/ffmpeg.sh FOLDER
# It wants a C compiler, python3 and pkg-config, and nasm for Windows'. On Ubuntu:
#   apt install gcc-mingw-w64-x86-64 libz-mingw-w64-dev nasm pkg-config python3-venv
set -euo pipefail

video="h264 hevc libdav1d vp8 vp9 apv prores prores_raw dnxhd cfhd mjpeg mjpegb mpeg1video mpeg2video mpegvideo mpeg4
  h263 h263p h263i flv msmpeg4* wmv1 wmv2 wmv3 vc1 dvvideo theora svq1 svq3 cinepak rpza qtrle ffv1 ffvhuff huffyuv
  utvideo magicyuv hap rawvideo v210 v308 v408 v410 r210 r10k yuv4 bitpacked wrapped_avframe"
pictures="png apng gif webp webp_anim bmp tiff targa exr hdr dpx qoi psd jpeg2000 jpegls ppm pgm pbm pam"
sound="aac aac_at aac_latm mp1 mp2 mp3float ac3 eac3 dca truehd mlp alac flac opus vorbis speex wavpack ape tta
  wmav1 wmav2 wmapro wmalossless amrnb amrwb gsm gsm_ms nellymoser qdm2 mace3 mace6 s302m pcm_* adpcm_ima_qt
  adpcm_ima_wav adpcm_ms adpcm_g722 adpcm_g726 adpcm_swf adpcm_yamaha"
words="ass ssa subrip srt webvtt movtext text"
files="mov matroska avi mpegts mpegps mpegvideo asf flv ogg wav w64 mp3 aac ac3 eac3 dts truehd mlp flac aiff au caf amr
  amrnb amrwb ape tta wv mxf gxf dv ivf obu av1 h264 hevc h263 m4v mjpeg apv gif apng webp_anim image2 image2pipe
  image_*_pipe yuv4mpegpipe rawvideo pcm_* nut concat ffmetadata srt ass webvtt"
writes="*_videotoolbox *_at h264_mf hevc_mf aac_mf mp3_mf mpeg4 mjpeg ffv1 qtrle prores prores_ks rawvideo
  wrapped_avframe png apng gif bmp tiff ppm pgm pam aac opus vorbis flac alac pcm_* ass ssa subrip srt webvtt movtext text"
into="mov mp4 ipod matroska webm avi mpegts mp3 adts flac wav aiff caf ogg oga ogv opus gif apng mjpeg image2 image2pipe
  rawvideo pcm_* null yuv4mpegpipe nut srt ass webvtt segment tee ffmetadata framemd5 framehash md5 hash streamhash"

to=$(mkdir -p "${1:?FOLDER}" && cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
cd "$work"
# fetch NAME HASH URL
fetch() {
  curl -fsSL --retry 5 --retry-all-errors -o "$1.tar.xz" "$3"
  echo "$2  $1.tar.xz" | shasum -a 256 -c - >/dev/null || { echo "$1 isn't the file it was" >&2; exit 1; }
  mkdir "$1" && tar -xJf "$1.tar.xz" -C "$1" --strip-components 1
}
fetch ffmpeg 8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz
fetch dav1d bf6e056c1260cd0de03bacc41a49c738809750c7c3544ec2629070dc512562b7 https://downloads.videolan.org/pub/videolan/dav1d/1.6.0/dav1d-1.6.0.tar.xz
export PIP_DISABLE_PIP_VERSION_CHECK=1
python3 -m venv tools && tools/bin/pip -q install meson==1.9.1 ninja==1.13.0 && PATH=$work/tools/bin:$PATH

cross=() system=()
if [ "$(uname -s)" = Darwin ]; then
  export MACOSX_DEPLOYMENT_TARGET=14.0
  system=(--enable-videotoolbox --enable-audiotoolbox --install-name-dir=@loader_path)
else
  mingw=x86_64-w64-mingw32
  cross=(--cross-file "$work/dav1d/package/crossfiles/$mingw.meson")
  # zlib goes in the program, and not beside it
  mkdir zlib && cp "/usr/$mingw/lib/libz.a" zlib/
  system=(--target-os=mingw32 --arch=x86_64 --cross-prefix=$mingw- --enable-cross-compile --pkg-config=pkg-config
    --enable-w32threads --enable-mediafoundation --enable-d3d11va "--extra-ldflags=-static-libgcc -L$work/zlib")
fi
meson setup dav1d/build dav1d ${cross[@]+"${cross[@]}"} --prefix="$work/got" --libdir=lib --buildtype=release \
  --default-library=static -Denable_tools=false -Denable_tests=false >/dev/null
ninja -C dav1d/build install >/dev/null

# these in FFmpeg's own way of saying it: with commas. Nothing here is a file's name
set -f
list() { echo $* | tr ' ' ','; }
# the two programs share their libraries: apart, each has all of it
cd ffmpeg
PKG_CONFIG_PATH=$work/got/lib/pkgconfig ./configure --prefix="$work/got" "${system[@]}" \
  --enable-shared --disable-static --disable-autodetect --disable-debug --disable-doc --disable-ffplay --disable-network \
  --disable-everything --enable-zlib --enable-libdav1d --enable-swscale --enable-filters --enable-protocols \
  --enable-parsers --enable-bsfs --enable-hwaccels --enable-indev=lavfi \
  --enable-decoder="$(list $video $pictures $sound $words)" --enable-demuxer="$(list $files)" \
  --enable-encoder="$(list $writes)" --enable-muxer="$(list $into)" >"$work/said" || { tail "$work/said" >&2; exit 1; }
set +f
{ make -j"$(getconf _NPROCESSORS_ONLN)" && make install; } >"$work/said" 2>&1 || { tail "$work/said" >&2; exit 1; }
cd "$work/got"
if [ "$(uname -s)" = Darwin ]; then
  cp bin/* "$to/"
  # each library is there by three names, and this is the one they're asked for by
  (cd lib && cp -L $(otool -L ../bin/ffmpeg | sed -n 's|.*@loader_path/\([^ ]*\).*|\1|p') "$to/")
  strip -x "$to"/ff* "$to"/*.dylib
  cp -R include "$to/" # frames.sh is made with them, and pack.mjs leaves them out
else
  cp bin/*.exe bin/*.dll "$to/"
  $mingw-strip "$to"/*.exe "$to"/*.dll
  if $mingw-objdump -p "$to"/*.exe "$to"/*.dll | grep -iE 'DLL Name: (lib|zlib)'; then
    echo "it needs what Windows hasn't got" >&2 && exit 1
  fi
fi
cp "$work/ffmpeg/COPYING.LGPLv2.1" "$to/FFmpeg-LICENSE.txt"
cp "$work/dav1d/COPYING" "$to/dav1d-LICENSE.txt"
