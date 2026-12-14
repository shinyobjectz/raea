# Groq's words widened onto their sound (deploy/modal/farm_words.py): python3 test/farm_words.py from sdk/cloud (needs
# numpy and ffmpeg). A synthetic street: a noise floor and bursts of "speech". Checked: a word Groq starts 300 ms after
# its sound starts in the gap before it, a word it ends early ends in the gap after it, two words said with no gap
# between them keep their meeting point, no word is narrowed or runs into the next, a word with no sound under it (over
# silence or the street's noise) is dropped, and an MP3 is decoded for it.

import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "deploy", "modal"))
try:
    import numpy as np
except ImportError:
    sys.exit("test/farm_words.py needs numpy (the farm's image has it): pip install 'numpy<2.3'")
import farm_words as fw  # noqa: E402

RATE = 16000
rng = np.random.default_rng(7)
t = 4.0
x = rng.normal(0, 0.002, int(RATE * t))  # the street, about -54 dB
loud = [(1.00, 1.40), (2.00, 2.50), (3.00, 3.30), (3.30, 3.60)]  # the words' real sound; the last two run together
for a, b in loud:
    n = int((b - a) * RATE)
    x[int(a * RATE) : int(a * RATE) + n] += rng.normal(0, 0.2, n)  # about -14 dB
x = np.clip(x, -1, 1).astype(np.float32)

heard = [
    {"text": "late", "start": 1.30, "end": 1.40},  # Groq starts it 300 ms into its sound
    {"text": "early", "start": 2.00, "end": 2.30},  # and ends this one 200 ms before its sound does
    {"text": "run", "start": 3.00, "end": 3.30},
    {"text": "together", "start": 3.30, "end": 3.60},
]
db = fw.levels(x, RATE)
g = fw.gap_level(db)
out = fw.edges(heard, db)
fails = []


def gap_at(s: float) -> bool:
    return db[int(round(s / fw.FRAME))] < g


def ok(cond: bool, what: str) -> None:
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        fails.append(what)


ok(0.90 <= out[0]["start"] < 1.00 and gap_at(out[0]["start"]), f"a late start moves into the gap before its sound ({out[0]['start']})")
ok(2.50 <= out[1]["end"] <= 2.60 and gap_at(out[1]["end"]), f"an early end moves into the gap after its sound ({out[1]['end']})")
ok(out[2]["end"] == 3.30 and out[3]["start"] == 3.30, "words said with no gap between them keep where they meet")
ok(all(o["start"] <= h["start"] and o["end"] >= h["end"] for h, o in zip(heard, out)), "no word is narrowed")
ok(all(a["end"] <= b["start"] for a, b in zip(out, out[1:])), "no word runs into the next")

# Whisper writing over silence or over the street's noise between words: no sound under it, no word (B137)
quiet = np.concatenate([x, np.zeros(RATE, dtype=np.float32)])
ghosts = heard + [{"text": "Subtitles", "start": 4.30, "end": 4.60}, {"text": "by", "start": 4.62, "end": 4.64}]
kept = fw.heard(ghosts, fw.levels(quiet, RATE))
ok([w["text"] for w in kept] == [w["text"] for w in heard], f"words over silence are dropped, every word said kept ({[w['text'] for w in kept]})")
street = heard[:1] + [{"text": "the", "start": 1.60, "end": 1.80}] + heard[1:]
ok([w["text"] for w in fw.heard(street, db)] == [w["text"] for w in heard], "a word over the street's noise alone is dropped")

# two voices meeting (B157): a host's "year?" (sound 1.00-1.40), a 160 ms pause, a guest's "That" (1.56-1.90) that
# Whisper starts 100 ms into "year?" and stretches back over the pause; and two words truly said over each other
y = rng.normal(0, 0.002, int(RATE * 3.0))
for a, b in [(1.00, 1.40), (1.56, 1.90), (2.20, 2.70)]:
    y[int(a * RATE) : int(b * RATE)] += rng.normal(0, 0.2, int(b * RATE) - int(a * RATE))
ydb = fw.levels(np.clip(y, -1, 1).astype(np.float32), RATE)
met = fw.unlap([{"text": "year?", "start": 1.00, "end": 1.20}, {"text": "That", "start": 1.10, "end": 1.90}, {"text": "over", "start": 2.20, "end": 2.60}, {"text": "us", "start": 2.30, "end": 2.70}], ydb)
ok(1.50 <= met[1]["start"] <= 1.58, f"a word timed over the one before it starts after the pause between their sounds ({met[1]['start']})")
ok(met[3]["start"] == 2.30, "two words said over each other, no pause between, keep their times")
ok(met[0] == {"text": "year?", "start": 1.00, "end": 1.20}, "the word before is left as it is")

with tempfile.TemporaryDirectory() as d:
    wav, mp3 = os.path.join(d, "s.wav"), os.path.join(d, "s.mp3")
    pcm16 = (x * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", "-b:a", "32k", mp3], input=pcm16, check=True)
    got = fw.widen(open(mp3, "rb").read(), heard)
    ok(0.90 <= got[0]["start"] < 1.00, f"an MP3 piece is decoded and widened the same way ({got[0]['start']})")
    try:
        fw.widen(b"not a sound", heard)
        ok(False, "a piece ffmpeg can't decode is refused")
    except RuntimeError:
        ok(True, "a piece ffmpeg can't decode is refused")

sys.exit(1 if fails else 0)
