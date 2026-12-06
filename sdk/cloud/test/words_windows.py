# words_edges.windows and trusted: the aligner reads a minute at a time, and a drifted time gives way to Parakeet's (12-05)
#   uv run --no-project --with numpy python sdk/cloud/test/words_windows.py
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "deploy", "modal"))
from words_edges import windows, trusted

def w(t, a, b): return {"text": t, "start": a, "end": b}

# a word every 2 s for 10 minutes, with a longer pause after every tenth
heard = [w(f"w{i}", i * 2.0 + (0.5 if i % 10 == 0 else 0), i * 2.0 + 1.0) for i in range(300)]
ws = windows(heard, 600.0)
assert ws[0][0] == 0 and ws[-1][1] == 300 and ws[0][2] == 0.0 and ws[-1][3] == 600.0
for (a, b, s, e), nxt in zip(ws, ws[1:] + [None]):
    assert e - s <= 60.0 + 1e-9, (s, e)
    assert all(s <= x["start"] and x["end"] <= e for x in heard[a:b])
    if nxt: assert nxt[0] == b and nxt[2] == e
print("windows", len(ws), [(round(s), round(e)) for _, _, s, e in ws[:3]])

# Interview5's drift: the aligner's "what's" ran 91 s; Parakeet's time stands, a good one is kept
h = [w("Okay,", 1.07, 1.52), w("what's", 1.76, 2.0), w("the", 2.05, 2.2)]
g = [w("Okay,", 1.05, 1.5), w("what's", 1.76, 93.12), w("the", 93.12, 140.64)]
t = trusted(h, g)
assert t[0] is g[0] and t[1] is h[1] and t[2] is h[2]
print("trusted ok")
