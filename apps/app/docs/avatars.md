# Avatars: making your own looks

Every agent in raea has a look. You see it in the sidebar, in its chats and on everything it posts to the feed. A look has eyes: they look at your pointer and show what its agent is doing: thinking, working, waiting for you, needing you (a login, say) or done. raea ships its own objects: five shapes, each rendered by raea in sixteen materials, with eyes drawn over them. This SDK lets you add your own looks, and new ways of drawing them.

Two ideas cover all of it:

- **A type** is how a look is drawn and how it moves. It's code. raea has three:
  - `object` is raea's own: one of its rendered shapes in a material, with eyes drawn over it.
  - `head` draws a head from path data, shades it from its tone and turns it by depth.
  - `svg` takes a drawing of your own and moves its named parts with the same rig.
- **A collection** is a set of avatars of one type, plus the tones they come in. It's a JSON file in one format, whoever made it. raea's own objects are written in this format too (`src/avatars/builtin.ts`): its avatars are the shapes and its tones are the materials.

An agent's look names a collection, an avatar and a tone: `{ "collection": "you/robots", "avatar": "bolt", "tone": "mint" }`, or for raea's own `{ "collection": "raea/objects", "avatar": "donut", "tone": "gold" }`. If that collection isn't loaded (say a plugin was removed), the agent shows raea's orb. The look itself is kept, so it comes back when the collection does. A look saved before the objects, one of raea's animals (`raea/animals`, 11-14 and earlier), shows the object it maps to: each animal a shape and each tone the material nearest its colour (`src/avatars/objects/table.ts`), the same for everyone.

## Where collections come from

| From | Where | Who sees it |
| --- | --- | --- |
| raea | built in | everyone |
| This computer | `~/.raea/avatars/*.json` (or `$RAEA_AVATARS`) | you, on this computer |
| The workspace | `<workspace>/avatars/*.json` | everyone in the workspace (it's in the workspace's repo) |
| A plugin | `"raea": { "app": { "avatars": ["./avatars/robots.json"] } }` in its package.json | anyone who installs and approves it |

The app reads them when it opens, when you switch workspace, when a plugin changes, and when you press the reload button in **Settings → Agents → Looks**. That page lists every collection and where it came from. If a file has a mistake, the page says which file, where in it, and what's wrong. The avatars in that file that are fine still show.

Each collection id is `owner/name`. The `raea/` owner is reserved for raea. Ids are first come, first served, in this order: raea's own, then this computer's, then the workspace's, then plugins'. If a later file uses an id that's already taken, Settings lists it as a problem. It never replaces the earlier collection.

**Make one with your agent** (in Settings → Agents → Looks) asks your primary to write a collection into this computer's folder. The prompt (`src/avatars/prompt.ts`) includes the whole format and the JSON Schema, so any AI can do it.

## The file

```json
{
  "$schema": "https://raea.io/schemas/avatars-1.json",
  "format": 1,
  "id": "you/robots",
  "name": "Robots",
  "type": "head",
  "author": "You",
  "line": "One line on what they are",
  "tones": "raea",
  "avatars": [{ "id": "bolt", "name": "Bolt", "head": "M24 32 ..." }]
}
```

- `tones` takes one of three values:
  - `"raea"` gives you raea's eight tones. This is the default.
  - `"none"` means your drawing keeps its own colours.
  - A list of your own tones, each `{ "id", "name", "l", "c", "h" }` in OKLCH (lightness 0–1, chroma 0–0.4, hue 0–360).
- `avatars` holds 1 to 64 entries. Each one has an `id` and a `name`, plus whatever its type asks for.
- `docs/avatars.schema.json` is the format as JSON Schema, generated from the same zod definitions the app checks with (`src/avatars/format.ts`). `format.test.ts` fails if the two drift apart; run it with `vitest -u` to rewrite the schema. Point `$schema` at it and your editor will complete and check the file as you type.
- There are working examples in `docs/avatars/`: `robots.json` (a `head` collection) and `sun.json` (an `svg` one).

Draw every look in a **100 × 100 box**, with the chin near y 88. The rig pivots around that point and draws its own marks (thinking dots, a "!", a spark) around x 80–98, y 0–22.

## Type `object`

raea's own (Shane 11-14: "material swatches with grokbot eyes and maybe a few different 3d shapes"). It's for raea's collection, `raea/objects`; its def is only `{ "shape": "orb" | "block" | "pill" | "donut" | "drop" }`, and the material is the look's tone: chrome, glass, brushed metal, clay, iridescent, ceramic, rubber or gold. The look picker calls them Shape and Material (a type's `labels`) and shows each material as raea rendered it (a type's `Swatch`).

**Rendered by raea.** Every shape in every material is a raea composition, `src/avatars/objects/render/objects.tsx`: a studio light (an environment of soft boxes, `render/studio.sh`, and a warm key), no fill, and a fixed camera. Its strip is twelve frames of the light going round the object, so a turn of the strip turns the light, not the object, and the eyes stay facing you. `render/render.sh` renders all 480 frames with `raea render --alpha`, and packs each strip as a WebP at two sizes into `sprites/192` (faces 48 px and up) and `sprites/80` (smaller). Together they're about 1.8 MB. Change the composition, run `render/studio.sh` if the light changed, then `render/render.sh`, and commit the strips with it. Where each shape sits in its picture (its outline, its eyes, its shadow and glint) is measured once in `objects/table.ts`; move the camera and they move too.

**By size.** At 24 px and under it's the shape's silhouette, flat in its material's colour, with its two eyes on the half-pixel grid, so it's sharp in the sidebar's rows: white on a dark colour (obsidian, copper, velvet), near-black on the rest. From 25 px it's the rendered object over a soft contact shadow, with eyes drawn over it in SVG. Each eye is one solid pill, with no whites and no pupil, and the whole pill looks toward the pointer: white on the metals and the darker and stronger colours, near-black where white would wash out (glass, clay, ceramic, pearl, marble, wood). Each eye leans a little, outer top out, and has a lid. Nothing else: no mouth, no ears, no blush.

**What its light says**, besides its eyes (below): thinking, the key light's glint drifts; working, the light turns round it; waiting, it dims and holds still; needing you, an amber rim light pulses round its outline; done, a glint flashes on it. With reduced motion the light holds still and the rim stays lit.

## Type `head`

Path data for each part. raea fills it with the tone's colours, lights it from the top left and moves the layers by depth.

| Field | What |
| --- | --- |
| `head` | the outline |
| `ears` | up to 2, behind the head: `{ d, inner?, tip?, at }`. Each twitches around `at`. |
| `flaps` | up to 2, hanging in front (a dog's ears). They swing around `at`. |
| `patch` | the lighter fur on the face, clipped to the head |
| `eyes` | `{ at: [[x, y], ...], w, h, sclera? }`: pill-shaped eyes w × h, or pupils inside whites of radius `sclera` |
| `nose` | `{ d, fill: "deep" \| "pink" \| "beak" }` |
| `mouth`, `whiskers` | strokes |
| `tongue` | shown when it's pleased |
| `cheeks` | where it blushes when pleased |
| `spec` | the highlight, `[x, y, rx, ry]` |
| `pinkEars` | pink inside the ears instead of the lighter fur |

A head is drawn flat and solid at every size in its tone (head/Solid.tsx): ears, head and a dog's flaps in one fill, so they read as one animal and nothing floats loose of it. Its eyes are the face (Shane 11-14, "a little more like grokbot's, with eyes"): drawn half as big again as the def's `w` × `h`, a little closer and higher (`heroEyes`), so they read at a glance at 16 px and carry what it's doing. Which eyes it wears depends on its tone, for contrast (`eyeStyle`): at 24 px and under, dark ovals on the screen's half-pixel grid, at least 2 x 2.5 px, so they're sharp (white ones only on a dark tone); from 25 px, white ovals with a dark pupil that looks toward the pointer on a tone darker than Butter, and dark ovals with a glint on Snow and Butter, where white would vanish. A frog's whites are its bulbs. From 25 px each eye leans a little, outer top out, and has a lid in its tone that comes down for a state. What's drawn besides grows with the size (`detailOf`): at 24 px and under only the silhouette and its eyes; to 47 px the insides of its ears, its muzzle and its nose; from 48 px a soft light at the top left, a shade under the chin, its mouth, whiskers and blush. Small faces move on the half-pixel grid too and don't breathe or lean (both only shimmer at 16 px); from 40 px the ears swing after a turn of the head. The lit, shaded face is still drawn for a place that asks for it (`icon={false}`). Keep the head, ears and eyes simple enough to read as a silhouette at 16 px, and put each ear's base well inside the head, so it stays joined when it twitches. Small faces also move further in their box than large ones (their nod and jump twice as far at 16 px), so their motion reads at their size.

**What the eyes say.** They blink now and then, sometimes twice, and look toward the pointer (a face that follows it) or glance about. Thinking, they look up and narrow a little; working, they come half shut, focused; waiting, a heavy lid; needing you, they go wide; done, they close into arcs. With lids (a solid face from 25 px) the lid comes down and pushes the pupil ahead of it; without (16 and 24 px, the lit face, an `svg` drawing), the eyes squash by as much instead.

## Type `svg`

Your own drawing, as a string: `"svg": "<svg viewBox=\"0 0 100 100\">...</svg>"`. Anything from Figma, Illustrator or by hand works.

**Moving parts.** Put `data-part` on an element and the rig moves it. raea wraps the element in a group of its own, so the transform you gave the element is kept.

| Part | What the rig does |
| --- | --- |
| `back` | moves opposite the turn (things behind the head) |
| `head`, `face`, `eyes`, `nose` | turn with depth, nearest last |
| `spec` | the highlight, sliding against the turn |
| `ear-0` … `ear-3` | twitch around the `ears` points in the def |
| `eye-0` … `eye-3` | blink around the `eyes` points in the def (default `[[37, 57], [63, 57]]`), and narrow or widen for a state |
| `pupil-0` … | look about inside the eyes |
| `flap-0`, `flap-1` | swing around the `flaps` points |
| `open` / `happy` | the eyes as usual, and as they look when pleased (one shows at a time) |
| `tongue` | shown when pleased |
| `blush` | fades in when pleased |

The whole face also bobs, tilts and squashes for each state, whether or not it names any parts.

**Tone colours.** To draw in the picked tone, use these placeholders as colours: `{base}`, `{light}`, `{shade}`, `{ear}`, `{earDark}`, `{deep}`, `{belly}`, `{bellyShade}`, `{pink}`, `{eye}`, `{swatch}`. For example: `fill="{base}"`, `stop-color="{light}"`. Your own ids and `url(#id)` references are made unique to each face, so two faces on one page never share a gradient.

**Shapes only.** raea doesn't use the page to read the drawing. It reads it into a tree itself (`src/avatars/svg/parse.ts`) and draws only allowed elements and attributes:
- **Refused, with the file named in Settings:**
  - anything that could run or reach outside the drawing: `<script>`, `<foreignObject>`, `<image>`, `<a>`, animation elements, `<style>`, `on*` handlers, and links that don't point inside the drawing
  - a `data-part` the rig doesn't move, or one used twice
  - a placeholder colour that isn't one of the tone's
- **Left out quietly:** what's only unsupported, such as `<title>`, metadata, `class`, editors' own attributes and text. A `style="..."` attribute is read as the attributes it sets.
- **Limits:** 64,000 characters, 1,500 elements and 24 levels of nesting per drawing; 1 MB per file and 64 files per folder.

## Adding a type

A type is code. It lives in the app (`src/avatars`), and you add one with `defineAvatarType`:

```ts
import { z } from "zod"
import { defineAvatarType, FaceSvg, Shadow, Beside, useRig } from "@/avatars"

const def = z.object({ emoji: z.string().max(8) })
const RIG = { eyes: { at: [] } } // made once: the rig restarts when it changes

defineAvatarType<{ emoji: string }>({
  id: "emoji",
  name: "Emoji",
  line: "One emoji, bobbing",
  def, // what one avatar holds in a collection file, beside its id and name
  prepare: (d) => def.parse(d), // optional: turn the checked entry into what Face draws; throw to refuse it
  Face: (p) => {
    const part = useRig(RIG, p) // the shared rig: name your parts and it moves them
    return (
      <FaceSvg size={p.size} state={p.state}>
        <Shadow part={part} id="e" size={p.size} />
        <g ref={part("body")}>
          <text x={50} y={70} fontSize={60} textAnchor="middle">{p.def.emoji}</text>
          <Beside part={part} size={p.size} />
        </g>
      </FaceSvg>
    )
  },
})
```

- A collection with `"type": "emoji"` is checked against `def`, and its JSON Schema picks the new type up automatically.
- `Face` receives the prepared def, the tone (or null), the size, the state, whether to follow the pointer, listen or hold still, `icon` (draw it in the app's flat look, solid, with detail by size: on by default at every size, and a type without a flat drawing may ignore it; `object` picks by size instead), and `box()`, the element it's drawn in. Its root `<svg>` must carry `data-state`, because tests and raea's ui tool read it. `FaceSvg` sets that for you.
- Draw with SVG attributes, not CSS animation. raea's window renders inline SVG with usvg, so the rig writes transforms every frame instead.
- Types run in the page, so they're first-party code, added in the app. Plugins ship collections, which are data. A plugin type would run in a sandboxed frame (EC6), and that's too heavy for a face drawn twenty times in the sidebar. A plugin that needs a new look should ask for it as a type in raea.
