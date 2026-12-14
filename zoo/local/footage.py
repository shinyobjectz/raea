"""Footage read through PyAV, as FFmpeg reads it, for the footage tools' run.py (matchmove, splat): their venv's PyAV,
whose wheels carry FFmpeg's own libraries, so no FFmpeg need be installed (local_setup.FOOTAGE). Each setup.py copies
this file in beside run.py, and run.py finds it there or here."""

import av

# the colour matrices FFmpeg names for a picture's colorspace tag: BT.601 for bt470bg (5) and smpte170m (6), else BT.709
# (an untagged phone or render clip is BT.709 limited range; FFmpeg alone would assume BT.601)
MATRIX = {5: "ITU601", 6: "ITU601"}


def footage(path):
    """The clip's width, height, frame rate (ffprobe's r_frame_rate), duration and colour matrix"""
    with av.open(path) as c:
        v = c.streams.video[0]
        rate = float(v.base_rate or v.average_rate or v.guessed_rate or 30)
        dur = float(v.duration * v.time_base) if v.duration else (c.duration or 0) / av.time_base
        return v.codec_context.width, v.codec_context.height, rate, dur, MATRIX.get(int(v.codec_context.colorspace or 2), "ITU709")


def decoded(path, start, seconds):
    """Each frame from `start` for `seconds`, as `ffmpeg -ss START -i PATH -t SECONDS` decodes them"""
    with av.open(path) as c:
        v = c.streams.video[0]
        v.thread_type = "AUTO"
        t0 = v.start_time or 0
        if start > 0:
            c.seek(t0 + int(start / v.time_base), stream=v, backward=True)
        for f in c.decode(v):
            if f.pts is None:
                continue
            t = float((f.pts - t0) * v.time_base)
            if t < start - 1e-6:
                continue
            if t >= start + seconds - 1e-6:
                break
            yield f


def rgb(f, matrix, **size):
    """A frame as RGB from limited-range YUV in `matrix` (FFmpeg's scale=in_color_matrix=M:in_range=tv,format=rgb24)"""
    return f.reformat(format="rgb24", src_colorspace=matrix, src_color_range="MPEG", **size).to_ndarray()
