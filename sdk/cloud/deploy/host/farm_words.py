# Each heard word's edges moved onto its sound. Groq Whisper's word times are guesses: a word often starts after its
# first sound and ends before its last, so a cut put on a word's edge clipped it (12-06: three street-interview cuts
# each lost a word's first sound, caught by raea check only after the render). Parakeet's path widened its words this
# way (words_edges.py, 12-03) and #372 took it away with Parakeet, leaving Groq's times raw; here they're widened again.
# A word ends where its sound falls into a gap and starts where it comes out of one, read every 10 ms, with the same
# gap the sound check holds edit points to (18 dB under the speech, or in a street's noise within 6 dB of its quietest,
# never closer than 8 dB to the speech). A word with no gap near it (said straight into the next) keeps Groq's time,
# a word with no sound under it at all (Whisper writing over silence) is no word, a word timed over the one before it
# with a pause between their sounds (two voices meeting) starts after that pause, and a word Whisper stretched over a
# pause after its sound ends where its sound does.
import numpy as np

FRAME = 0.01  # s
SPEECH_Q = 90
FLOOR_Q = 10
GAP = 18.0
GAP_FLOOR = 6.0
GAP_LEAST = 8.0
QUIET = 3  # frames under the gap that make a gap: 30 ms
LOOK = 0.5  # s a word's end may move later, its start earlier, at most: Groq put a word's start 300 ms after its sound (12-06)


def levels(x: np.ndarray, rate: int) -> np.ndarray:
    """dB of each 10 ms of mono samples in [-1, 1]"""
    n = int(rate * FRAME)
    k = len(x) // n
    if not k:
        return np.zeros(0)
    fr = x[: k * n].reshape(k, n).astype(np.float64)
    return 20 * np.log10(np.sqrt((fr**2).mean(1)) + 1e-9)


def gap_level(db: np.ndarray) -> float:
    """the level under which sound is a gap between words"""
    speech = float(np.percentile(db, SPEECH_Q))
    floor = float(np.percentile(db, FLOOR_Q))
    return min(speech - GAP_LEAST, max(speech - GAP, floor + GAP_FLOOR))


def edges(words: list[dict], db: np.ndarray, gap: float | None = None) -> list[dict]:
    """words [{text, start, end}] (s), each widened onto the gaps around its sound: its end moved later to where its sound
    has fallen into a gap, its start earlier to where it came out of one. Never narrowed: a word's quiet edges (an
    "f", an "s", a breath) sit under the speech's level but are heard, so a cut is never put inside what the
    transcriber called the word. Not past the words beside it, nor more than LOOK."""
    if not len(db) or not words:
        return words
    g = gap_level(db) if gap is None else gap
    loud = db >= g
    n = len(db)
    at = lambda t: min(n, max(0, int(round(t / FRAME))))
    quiet = lambda f: f + QUIET <= n and not loud[f : f + QUIET].any()
    out = [dict(w) for w in words]
    for i, w in enumerate(out):
        prev_end = out[i - 1]["end"] if i else 0.0
        next_start = words[i + 1]["start"] if i + 1 < len(words) else n * FRAME
        # the end: the first gap at or after the heard end
        for f in range(at(w["end"]), at(min(w["end"] + LOOK, max(next_start, w["end"]))) + 1):
            if quiet(f):
                # the middle of the quiet run, so a cut there is in the gap; never into the next word
                w["end"] = round(max(min((f + QUIET // 2) * FRAME, max(next_start, w["end"])), w["end"]), 3)
                break
        # the start: the last gap that ends at or before the heard start
        for f in range(at(w["start"]), at(max(w["start"] - LOOK, prev_end)) - 1, -1):
            if f - QUIET >= 0 and not loud[f - QUIET : f].any():
                w["start"] = round(min(max((f - QUIET // 2 - 1) * FRAME, prev_end), w["start"]), 3)
                break
    return out


PAUSE = 10  # frames under the gap that make a pause between two voices: 100 ms


def unlap(words: list[dict], db: np.ndarray, gap: float | None = None) -> list[dict]:
    """words [{text, start, end}] (s), each one Whisper timed over the word before it moved to start after the last pause
    (PAUSE or more under the gap) between that word's end and its own: where two voices meet, Whisper starts the second
    voice's word inside the first's, and stretches it back over the silence between (B157, a street round: a guest's "That",
    said 160 ms after the host's "year?" ended, timed 120 ms into it and 1.1 s long, so no clean place to cut between
    the question and the answer was found, and the cuts played "year? | That sounds"). The pause is looked for from the
    first word's start, as Whisper stretches either over it (B159: a host's "it." timed 0.84 s over its 0.4 s of sound
    and the pause after it), and the first word then ends where the pause starts. A word with no pause inside it keeps
    its time: two voices truly over each other."""
    if not len(db) or not words:
        return words
    g = gap_level(db) if gap is None else gap
    loud = db >= g
    n = len(db)
    at = lambda t: min(n, max(0, int(round(t / FRAME))))
    out = [dict(w) for w in words]
    for i in range(1, len(out)):
        w, prev = out[i], out[i - 1]
        if w["start"] >= prev["end"] or w["end"] <= prev["end"]:
            continue
        lo, hi = at(prev["start"]), at(w["end"])
        run, last = 0, None
        for f in range(lo, hi):
            run = run + 1 if not loud[f] else 0
            if run >= PAUSE and f + 1 < hi and loud[f + 1]:
                last = (f + 1 - run, f + 1)
        # a pause before the second word's own time is the first word's, not between them
        if last is not None and last[1] * FRAME >= w["start"] - 0.02:
            w["start"] = round(max(w["start"], last[1] * FRAME), 3)
            if last[0] * FRAME > prev["start"]:
                prev["end"] = round(min(prev["end"], last[0] * FRAME), 3)
    return out


TRIM = 15  # frames under the gap inside a word that are a pause, not the word: 150 ms
SPILL = 12  # frames of the next word's sound a word may be timed over past such a pause: 120 ms


def trim(words: list[dict], db: np.ndarray, gap: float | None = None) -> list[dict]:
    """words [{text, start, end}] (s), each one Whisper ran over a pause (TRIM or more under the gap) ending where its
    sound does: Whisper stretches a word to the next one's start, so the pause after it is
    inside a word and no cut takes it out (B159, a street round: "like," timed 0.68 s over its 0.1 s of sound and the
    0.5 s after it, and the cut played that pause). A word timed into the next one's first sound (SPILL at most, the
    next word starting where it ends) gives that sound to the next word. Shorter quiet in a word (a stop's closure, a
    soft "f") is the word's, and so is the quiet before a word's sound: a word said softly sits under the gap level as a
    pause does (a guest's "a lot" off the mic, 6-8 dB under it, as quiet as the pauses), so a start is never trimmed.
    edges() then widens what's left onto the gap, as for any word."""
    if not len(db) or not words:
        return words
    g = gap_level(db) if gap is None else gap
    loud = db >= g
    n = len(db)
    at = lambda t: min(n, max(0, int(round(t / FRAME))))
    out = [dict(w) for w in words]
    for i, w in enumerate(out):
        a, b = at(w["start"]), at(w["end"])
        if not any(loud[a:b]):
            continue
        runs, r0 = [], None
        for f in range(a, b + 1):
            q = f < b and not loud[f]
            if q and r0 is None:
                r0 = f
            elif not q and r0 is not None:
                if f - r0 >= TRIM:
                    runs.append((r0, f))
                r0 = None
        if not runs:
            continue
        nxt = out[i + 1] if i + 1 < len(out) else None
        last = runs[-1]
        meets = nxt is not None and abs(nxt["start"] - w["end"]) <= 0.02
        if last[0] > a and (last[1] == b or (meets and b - last[1] <= SPILL)):
            w["end"] = round(last[0] * FRAME, 3)
            if last[1] < b and nxt is not None:
                nxt["start"] = round(last[1] * FRAME, 3)
    return out


def pcm(mp3: bytes, rate: int = 16000) -> np.ndarray:
    """the sound as mono samples in [-1, 1] at `rate`, decoded by ffmpeg; raises with ffmpeg's words when it can't.
    File in, file out, no pipes: on Modal (gVisor) a piece fed to ffmpeg's stdin by subprocess.run(input=...) stalled
    once it passed a pipe's buffer, so every 60 s piece hung the farm's /v1/words until the agent VM gave up (12-06)."""
    import os
    import subprocess
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        src, raw = os.path.join(d, "piece.mp3"), os.path.join(d, "piece.raw")
        with open(src, "wb") as f:
            f.write(mp3)
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", src, "-ac", "1", "-ar", str(rate), "-f", "s16le", raw]
        try:
            r = subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60)
        except subprocess.TimeoutExpired:
            raise RuntimeError("ffmpeg took over 60 s to decode the sound") from None
        if r.returncode != 0:
            raise RuntimeError(f"ffmpeg couldn't decode the sound: {r.stderr.decode('utf8', 'replace')[-300:]}")
        return np.fromfile(raw, dtype="<i2").astype(np.float32) / 32768


def heard(words: list[dict], db: np.ndarray) -> list[dict]:
    """the words with sound under them: one whose every 10 ms stays under the gap between words is Whisper writing over
    silence (B137: an end card's silent tail heard as "Subtitles by the Amara.org community")"""
    g, n = gap_level(db), len(db)
    at = lambda t: min(n - 1, max(0, int(round(t / FRAME))))
    return [w for w in words if float(db[at(w["start"]) : at(w["end"]) + 1].max()) >= g] if n else words


def widen(mp3: bytes, words: list[dict]) -> list[dict]:
    """Groq's words [{text, start, end}] on the piece `mp3`, those heard, each timed over the word before it moved past
    the pause between them, and each widened onto the gaps around its sound"""
    db = levels(pcm(mp3), 16000)
    words = unlap(words, db)
    return edges(trim(heard(words, db), db), db)
