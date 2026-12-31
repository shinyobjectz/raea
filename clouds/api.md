# Making things from a program of your own
Render Anything (raea) at APP makes pictures, film, voices and music with whichever models your workspace has, and with its people, products and places. Whoever runs the workspace makes a key in Settings, under Generating, and says what it may spend in a month. Keep it on a server: whoever has it can spend up to that.

Every request has `authorization: Bearer raea_…`. What's sent and answered is JSON, and anything that went wrong is `{ "error": "why, in words" }`.

| Asked | What it gives |
|---|---|
| `GET /v1/models?like=seedance` | The models, with what each takes. `like` is a word or `image`, `video`, `audio` |
| `GET /v1/identities` | Who and what can be gone by, by name: `@mara` |
| `POST /v1/media` | Keeps a file to go by, sent as it is with its own `content-type`: png, jpeg, webp, mp4, mp3 or wav, up to 100 MB. Gives its `id` |
| `POST /v1/cost` | What one would cost in dollars, without making it |
| `POST /v1/generations` | Has one made. It answers at once with an `id` |
| `GET /v1/generations/ID` | How it's going: `making`, `made` or `failed`, with `cost`, and `error` if it failed |
| `GET /v1/generations/ID/file` | What was made |

Making and pricing take the same:

| Field | |
|---|---|
| `model` | By its name: `seedance-2.6`. It's the same name whoever makes it |
| `prompt` | What to make |
| `with` | What it goes by, in order: `["@mara", "ID.png"]`. `first=ID.png` begins a film on that picture, and `last=` ends it there |
| `seconds`, `shape`, `size` | `5`, `"9:16"`, `"720p"` |
| `kind` | `image`, `video` or `audio`, where a name could be more than one |
| `set` | What else the model has: `{ "generate_audio": false }` |
| `max_cost` | In dollars. It isn't made if it's more |
| `request_id` | Your own name for this one. The same again is the same one and is paid for once, so ask again with it if an answer got lost |

```
curl APP/v1/generations -H "authorization: Bearer $RAEA_KEY" -H "content-type: application/json" \
  -d '{"model":"seedance-2.6","prompt":"@mara opens the box","with":["@mara"],"seconds":5,"shape":"9:16","max_cost":2,"request_id":"order-1041"}'
```

Ask how it's going every few seconds: a picture takes under a minute and film several. `without` in an answer is what the model had no room for. What was made is kept for a week, so fetch it. One that failed isn't paid for, and is asked for again with a new `request_id`.
