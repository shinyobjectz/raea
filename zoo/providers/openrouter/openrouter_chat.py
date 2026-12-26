"""OpenRouter's chat completions from Python, for the benches that ask hosted models (sdk/story/models,
pretty-please/optimize/bevy.py). raea gen's own OpenRouter client is the Rust one beside this (mod.rs).

    import sys; sys.path.insert(0, str(ROOT / "zoo/providers/openrouter")); import openrouter_chat
    openrouter_chat.chat({"model": ..., "messages": [...]}, title="story-eval", timeout=180, tries=3, backoff=2)
"""
import json
import os
import pathlib
import sys
import time
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "python"))
import zoo_ids  # noqa: E402

KEY = zoo_ids.ENV["openrouter"]
URL = "https://openrouter.ai/api/v1/chat/completions"


def key():
    """the key: the environment, then ~/.raea/env"""
    if os.environ.get(KEY):
        return os.environ[KEY]
    env = pathlib.Path.home() / ".raea/env"
    for line in env.read_text().splitlines() if env.exists() else []:
        if line.startswith(KEY + "="):
            return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit(f"no {KEY} in the environment or ~/.raea/env")


def chat(body, *, title=None, timeout=600, tries=4, backoff=5):
    """one completion's JSON answer; a network or provider hiccup is asked again `tries` times, `backoff` seconds more
    each time, then raised"""
    headers = {"Authorization": f"Bearer {key()}", "Content-Type": "application/json"}
    if title:
        headers["User-Agent"] = title
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers=headers)
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.load(r)
        except Exception as e:  # network or provider hiccup: asked again, never counted as the model's failure
            err = e
            time.sleep(backoff * (attempt + 1))
    raise RuntimeError(f"OpenRouter failed: {err}")
