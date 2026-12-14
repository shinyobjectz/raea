"""Groq: what's said in a piece of sound, word by word, by Whisper large-v3 (zoo.tsv's raea/whisper-hosted). The only
transcriber in raea's cloud (12-06, Shane: "in the cloud we ONLY use groq whisper ONLY"): no Parakeet, no fallback.
The farm's /v1/words calls it (sdk/cloud/deploy/modal/farm.py), with the key from its Modal secret raea-farm-groq.

    groq_words.key()                       the key, or "" when this host has none
    groq_words.ask(key, mp3, language)     (status, answer or {"error"}, seconds Groq asked to wait)
    groq_words.hear(key, mp3, language)    the same, with a round's rate limits and 5xx asked again
"""
import json
import os
import time
import urllib.error
import urllib.request

import zoo_ids
import zoo_prompts

KEY = zoo_ids.ENV["groq"]
URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODEL = os.environ.get("RAEA_GROQ_WHISPER", zoo_ids.IDS["raea/whisper-hosted"]["groq"])


def key():
    return os.environ.get(KEY, "")


def ask(key, mp3, language=None):
    """one request: a piece of MP3 (16 kHz mono, at most 24 MB) heard with word and segment times"""
    # the text before the sound says how it's written down: with none, Whisper writes what was meant and leaves out the
    # "uh" and a start said twice, so take() can't cut them (12-14, a street round kept "this is this is Gigi" and "uh,
    # sounds great"; Whisper large-v3-turbo heard "This is Gigi." and "Sounds great!" with none, every word with this)
    fields = [("model", MODEL), ("response_format", "verbose_json"), ("timestamp_granularities[]", "word"), ("timestamp_granularities[]", "segment"), ("prompt", zoo_prompts.say("words.verbatim"))]
    if language:
        fields.append(("language", language))
    b = "raea" + os.urandom(12).hex()
    data = b"".join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields)
    data += f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="piece.mp3"\r\nContent-Type: audio/mpeg\r\n\r\n'.encode() + mp3 + f"\r\n--{b}--\r\n".encode()
    r = urllib.request.Request(URL, data=data, headers={"authorization": f"Bearer {key}", "content-type": f"multipart/form-data; boundary={b}", "user-agent": "raea-farm"})
    try:
        with urllib.request.urlopen(r, timeout=120) as f:
            return 200, json.load(f), 0
    except urllib.error.HTTPError as e:
        return e.code, {"error": e.read()[:500].decode("utf8", "replace")}, float(e.headers.get("retry-after") or 0)


def hear(key, mp3, language=None):
    """ask, and when a round's takes all at once meet Groq's rate limit (or a 5xx), wait as long as it says, a few
    times, then fail: (status, answer)"""
    for n in range(4):
        code, got, wait = ask(key, mp3, language)
        if code not in (429, 500, 502, 503) or n == 3:
            return code, got
        print(f"words: Groq said {code}, asking again in {min(max(wait, 2 ** n), 20):.0f} s", flush=True)
        time.sleep(min(max(wait, 2 ** n), 20))
