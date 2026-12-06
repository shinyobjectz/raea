# Each heard word's edges moved onto its sound (12-03): a transcriber's word times are its frames' (Parakeet's 80 ms,
# Whisper's guesses), so a cut put on a word's end can land on its tail. StreetTalk's Elfster cuts said "really goo-",
# "ever sin-": each out point came from words.json. Here a word ends where its sound falls into a gap and starts where it
# comes out of one, read every 10 ms, with the same gap the sound check holds edit points to (sdk/goal packs/sound.ts:
# 18 dB under the speech, or in a street's noise within 6 dB of its quietest, never closer than 8 dB to the speech).
# A word with no gap near it (said straight into the next) keeps the transcriber's time.
import numpy as np

FRAME = 0.01  # s
SPEECH_Q = 90
FLOOR_Q = 10
GAP = 18.0
GAP_FLOOR = 6.0
GAP_LEAST = 8.0
QUIET = 3  # frames under the gap that make a gap: 30 ms
LOOK = 0.25  # s a word's end may move later, its start earlier, at most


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
                w["end"] = round(max(f * FRAME, w["end"]), 3)
                break
        # the start: the last gap that ends at or before the heard start
        for f in range(at(w["start"]), at(max(w["start"] - LOOK, prev_end)) - 1, -1):
            if f - QUIET >= 0 and not loud[f - QUIET : f].any():
                w["start"] = round(min(f * FRAME, w["start"]), 3)
                break
    return out


# The forced aligner reads about a minute at a time (12-05): given a whole 10-minute piece, Qwen3-ForcedAligner's times
# drifted, and Elfster's Interview5 came back with "what's" from 1.8 s to 93 s and "the" from 93 s to 141 s. Its words
# still matched Parakeet's by their letters, so the times were taken, and every cut from that take's first minutes went
# uncaptioned. Each window is cut in the longest pause of its last third; a word's aligned time is kept only where it's a
# word's length and near where Parakeet heard it.
ALIGN_S = 60.0
LONGEST_WORD = 2.5  # s
NEAR = 1.0  # s


def windows(heard: list[dict], total: float, most: float = ALIGN_S) -> list[tuple[int, int, float, float]]:
    """heard's words in runs of at most `most` seconds, each ending in the longest pause of its last third: (first word,
    one past the last, from s, to s), the runs covering 0 to `total` with no gap"""
    out: list[tuple[int, int, float, float]] = []
    i, at = 0, 0.0
    while i < len(heard):
        j = i
        while j + 1 < len(heard) and heard[j + 1]["end"] - at <= most:
            j += 1
        if j + 1 < len(heard):
            lo = i + (j - i) * 2 // 3
            j = max(range(lo, j + 1), key=lambda k: heard[k + 1]["start"] - heard[k]["end"])
            to = (heard[j]["end"] + heard[j + 1]["start"]) / 2
        else:
            to = max(total, heard[j]["end"])
        out.append((i, j + 1, at, to))
        i, at = j + 1, to
    return out


def trusted(heard: list[dict], got: list[dict]) -> list[dict]:
    """each word on the aligner's times where they're a word's (no longer than LONGEST_WORD) and within NEAR of where
    Parakeet heard it; Parakeet's own times where not"""
    return [g if g["end"] - g["start"] <= LONGEST_WORD and abs(g["start"] - h["start"]) <= NEAR else h for h, g in zip(heard, got)]
