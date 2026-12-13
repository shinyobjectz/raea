# Storage: sync, footage, proxies, and old video

How raea keeps a project's files on this computer and in raea's cloud, how a person or an agent sees where each file stands,
how footage comes into a project, what the light copies and drafts are, and the SOP for removing old, dead video
files (Shane 11-14, for 0.1.4). The code is `host/storage/` (usage, files, plan, trash, agent), `host/footage.ts`, and
Settings › Storage (`src/settings/Storage.tsx`, `StorageUsage.tsx`, `StorageOld.tsx`).

## Where it stands (11-29)

What follows was written for v2 (11-14), when a project was a Git folder under raea.root. Since v3 (0.1.10):

- **A local workspace's projects and files live in this computer's own raea cloud** (`host/local-cloud/`,
  `~/.raea/local-cloud` or the chosen work folder), not in a Git folder. **A backup copies them to the person's
  storage** when they ask (Settings › This computer › Back up local workspaces; `host/local-cloud/backup.ts`): every
  file by its hash, a database as one whole copy, a manifest naming them, and raea's API keeping which manifest is a
  computer's newest. Restore fetches one into a folder of its own and makes it the work folder at the next start,
  with what was there kept beside it. It is asked for, not scheduled, and it is a copy, not sync: two computers
  don't merge. Settings › Storage counts the folder (usage.ts `local`, since 11-29; before
  that it counted nothing of it).
- **Sync now has no button.** The host still answers `/host/storage` `sync` and `files`, but the one page that
  called them went with Settings' redesign (#115). Making room (the slider) still runs hourly, and only ever finds
  v2's Git folders.
- **A cloud workspace's files are in raea cloud only**; a video played here is downloaded once into
  `~/.raea/cache/cloud-media`, which has no size limit yet.
- Review links and publishing still upload through `host/keep.ts` (`store`), which since 11-29 streams the file,
  sends a big file's parts three at a time and tries a failed part again.

## How cloud sync works

A project is a plain Git repo. Its media (footage, renders, stills, sounds, models: by type, or any file of 4 MB or
more) are Git LFS files: Git holds a small pointer, and the bytes go to raea's storage (R2, through raea-api's LFS
server) when the project is pushed. Its history goes to the person's own Git remote (GitHub, or none).

- **Free** keeps no media in raea's cloud. Everything stays on this computer; Sync now and making room are off.
- **Pro and Team** keep media in raea's cloud (250 GB and 2 TB). The allowance is checked before any bytes move.

A file is in one of these states (`host/storage/files.ts`, read from git, git-lfs and the LFS server's own answer):

| state | what it means | what moves it on |
|---|---|---|
| synced | here, committed, and raea's storage holds it | nothing to do |
| upload | committed here; raea's storage hasn't it yet | Sync now |
| uncommitted | new or changed since the last commit | Sync now (commits, then sends) |
| cloud | only in raea's cloud: a pointer here | opening it, Bring back, or a render that names it |
| local | on this computer only (Free, or a project not saved to raea) | saving the project to raea on Pro |
| unchecked | committed, but raea's storage didn't answer (offline, signed out) | ask again when online |

**How a person sees it.** Settings › Storage › Projects: each project's line ("12 GB in raea's cloud · 1.2 GB to upload
· 300 MB not committed") and **Sync now**, which commits the project's changes and pushes; git-lfs sends each new file
to raea's storage. A refused push says why: the plan is full (`over_allowance`), a file is over the 5 GB a single LFS
object can be (`too_large`: keep it linked from a library), the sign-in lapsed, or the Mac is offline. Library ›
Projects › a project's **Large files** line shows the same totals.

**How an agent sees it.** The `storage_status` feed tool returns the same answer: every place raea keeps bytes on
this computer, the cloud's room, and the session project's files with their states. Agents don't sync; the person does.

**More than one computer.** Sync only sends. When raea's cloud has commits this computer doesn't (another computer, or a
collaborator, synced the same project), the push is refused and Sync says so with the code `behind`: "raea's cloud
has changes this computer doesn't". Nothing on this computer is replaced, and the local commit stays. Bring the project up to
date on this computer first (`git pull` in its folder, or ask an agent to), then Sync again; each later Sync fails the
same way until then. raea doesn't pull or merge by itself yet (platform.feature P3, the home device and two copies
converging, isn't built). A file let go on this computer comes back as the commit this computer has; git-lfs never puts a
cloud copy over a newer file written here.

**What never goes.** A commit (Sync now, and every other commit the host makes) never takes a render's frame dump
(`NAME.frames/`) or a half-written file (`*.part`, `.NAME.part.EXT`), wherever they are in the project
(`repo.ts NEVER_COMMITTED`), so neither reaches LFS or raea's cloud.

**Making room.** On a paid plan, a file raea's storage holds, unchanged and unopened for three days, and not named by
the project's code, can leave this computer (its pointer stays) when the slider says raea is over its share, or when the
project is set to Cloud only. It comes back when it's opened. Before raea renders a composition, a draft or a scene's
film, every let-go file the composition (or a file it imports) names comes back first (`bringBackFor`), since raea
reads files from disk and would otherwise render a 130-byte pointer.

## Bringing footage in

Two ways into the project's Source, and one that leaves the files where they are:

1. **Add files** (the keycap at Source's top right, or the `footage_add` tool for an agent). The Mac's own chooser
   picks files or a folder by path, so no bytes pass through the page. Footage, sound and stills go into
   `assets/footage/`; a model, a font or a document into `assets/` itself; anything else is listed as skipped. A dry run says how many clips, how big, and whether each is a **clone** (on the
   same APFS disk: it shares the clip's blocks and takes no space until one of them changes) or a **copy** (from
   another disk: its full size). A copy that would leave the Mac under its reserve (a tenth of the disk, at least
   20 GB) is refused. Then each clip is cloned into the project's `assets/footage/`, its name kept (names are compared
   case-folded, as the Mac's disk does: `A001.MOV` and `a001.mov` from two cards land as `A001.MOV` and `a001-2.mov`).
   Each is written under a hidden `.NAME.part` name and renamed when whole, so a copy that stops never leaves a clip
   that looks complete; a leftover `.part` is never committed, and the dry run lists it after a day. On the next Sync
   on Pro they go to raea's cloud and can leave this computer to make room.
2. **Drop them on the page.** In a browser the drop gives bytes, not paths, so each file is written into `assets/`
   (`/host/attach?into=assets`). raea's window hands the page the dropped files' paths through the engine's
   `app.drops` call (`src/lib/native.ts windowDrops`), and they take the same dry run as Add files; an engine without
   that call takes no drops, and Add files is the way in.
3. **Link** (Library › New library, or `raea library new NAME` then `raea library add LIBRARY PATH`; a folder an agent
   adds waits for the person's yes). The clips stay where they are (a drive, an archive)
   and are searchable; the cloud gets thumbnails and the index, never the clips. Use it for anything over 5 GB a clip
   or anything that shouldn't be copied.

## Proxies, drafts and compression

Everything here is raea's own and is made again when it's wanted; each kind keeps under a limit by itself.

| what | made how | kept where | limit |
|---|---|---|---|
| light copies | thumbs (480 px JPEG), 540-line H.264 videos (0.08 bits a pixel a frame), sounds' peaks, models' levels of detail, on first ask | the proxy store (`~/.raea/feed/media/proxies`) | 4 GB by default (1-64 GB in Settings › General), least recently used first; 256 MB when the disk has under 2 GB free |
| scene films | a timed scene rendered at an average 0.1 bits a pixel a frame from its registered size (about 6.2 Mbit/s at 1080p30, 1.6 at 960x540), one per state of the file | the proxy store, as its `film` kind | the store's limit; an earlier state's film goes when the new one is in |
| drafts | an unsaved edit rendered at draft quality | `renders/drafts` (the newest 24) | by count |
| playback copies | the engine's ProRes 422 copies of long-GOP footage over 1080p, for playing and scrubbing | `~/Library/Caches/raea/mezz` | 20 GB, or free space less 20 GB |

Compression, by what a file is for: files that stay on this computer and aren't final (light copies, drafts, scene films)
are made small; files that leave the Mac (share links, pushed `out/` files, publishing) stay H.264 at the default
bitrate so every browser plays them. Versions made for notes take no `--quality` flag; `--quality master` is for
deliverables only. Measured 11-14 (5 s 1080p30 footage and motion graphics, VMAF against a near-lossless reference),
8-bit HEVC on VideoToolbox would make light copies 29% smaller at VMAF +1.8, drafts 31-51% smaller at VMAF -0.8, and
notes versions 31-39% smaller at equal VMAF; raea encodes HEVC only as Main10 today, so that waits on the engine.

Scene films use an average bitrate, not `--quality draft`: constant quality has no ceiling, and on grain or a
path-traced scene's noise a 3 s 1080p30 film came out 351 Mbit/s at draft quality, seven times the default render, in
a store whose limit would then evict the light copies. An average bitrate is a target, not a ceiling: on 3 s of
1080p30 grain played by a composition, `raea render --kbps 6221` (the film's rate) wrote 15.3 MB (40.9 Mbit/s), against
129.3 MB (345 Mbit/s) at draft and 17.5 MB (46.7 Mbit/s) at the default, so the film is 8.4 times smaller than at draft
but VideoToolbox still runs well over 6.2 Mbit/s on pure noise. (A hard ceiling, VideoToolbox's DataRateLimits, beside
an average or a constant quality, is an engine follow-up.)

Settings › Storage › raea on this computer shows every place by size: projects' files, Git LFS's second copies, the feed's
renders, drafts, light copies by kind (scene films included), playback copies, and raea's holding folder. Sizes are
each file's own: a feed post is an APFS clone of the render it came from, sharing its blocks until either changes, so
the renders and the projects' files can count the same bytes, and moving a render whose clone is still in `out/`
frees little. The dry run's totals say "up to" for that reason.

## The SOP for old, dead video files

Old video piles up in four places: the feed's renders (every post and version, never deleted by the app), a
project's `out/` (every version, and on Pro every pushed version stays in raea's cloud through history), frame
folders and half-written files a render left, and the caches above. The SOP is the same for a person and for an
agent, and **nothing in it deletes a file**.

**Never a candidate:**

- anything mentioned in any text file of any workspace raea reads: every workspace under raea.root (one linked into it
  with a symlink as well), `RAEA_STORAGE_REFS`, and, for a feed render, the workspace that posted it, wherever it is.
  Every file is read whatever its extension or size (feed items and their versions, notes, compositions and other
  code, timelines such as `.otio`, `.fcpxml`, `.edl`, shell and Python scripts), skipping only media and binary files.
  A name counts written out, URL-encoded (`my%20cut.mp4`), with `\u` escapes or HTML entities, in either Unicode form
  (NFC or NFD), and in any case, as the Mac's disk compares names;
- a file a template could name: `out/shot-${i}.mp4`, `f"shot-{i}.mp4"`, `shot-$i.mp4`, `shot-%02d.mp4`,
  `"out/shot-" + i`. One with a fixed start names every file that fits it anywhere; one that starts with its variable
  (`${name}.mp4`, `"out/" + name`) names every such file in its own workspace, since what it names can't be known;
- final work: a name or folder with final, master, deliver, export or approved anywhere in it (`promo_final2`,
  `promoFINAL`, `masters/`);
- in `out/`, anything without an explicit version number (`NAME-v3`, `NAME_v3`, `NAME v3`): `shot-1` and `shot-2` are
  two shots, `spot-15` and `spot-30` two cutdowns, `ep-01` an episode. Of a name's versions, the newest stays; an
  earlier one is a candidate only when a newer version (or the plain `NAME`) is beside it;
- anything opened or changed in the last 7 days, or open in another app now;
- a project's sources: `media/`, `assets/`, `brand/`, `refs/`, `attachments/`, `footage/` (only a half-written `.part`
  file there is listed);
- a feed render whose posting project isn't on this computer now (moved or archived): listed apart, never movable from here.

Every post records the project it came from (`renders/.owners.jsonl`), so its workspace is read. A render posted
before 0.1.4 has no such record: when no workspace raea read names it, it is listed in its own class, "Feed renders
from before 0.1.4", which says that an item in a workspace outside raea.root could still name it. Nothing can see a
name a program builds some other way (from a list it reads, a hash), so the dry run says how many files it read, never
that nothing names a file.

**Steps:**

1. **Dry run.** Settings › Storage › Old and unused › Look (or `storage_plan` for an agent) lists each candidate with
   its path, size, class and why it counts as dead, and says how many files in which workspaces it read, and which
   workspaces that posted renders aren't on this computer. Classes: feed renders no item names (with their manifest and
   words), feed renders from before 0.1.4, earlier versions in `out/`, frame folders (`NAME.frames` anywhere in a
   project, numbered frames in `out/`), half-written `.part` files. Also listed, never moved from here: Git LFS's second copies, media only the cloud's history holds
   (trash those on raea.io › Account › Storage), and the caches (Clear them in Settings › General). The list has an
   id. Nothing moves.
2. **Confirm.** The person ticks what may go and presses **Move to the Trash**. A class shows its first 100 rows;
   its Tick button ticks only the rows on the page, and Show all lists the rest, so nothing goes that the person
   hasn't seen. An agent shows the person the list in
   its reply, and with their yes calls `storage_trash` with the list's id and those paths: that moves nothing, it puts
   the agent's list in Settings › Storage, ticked, for the person to move (or keep).
3. **Move.** The list must be one the host made (it carries the host's own mark; a list written by anything else,
   an agent's shell included, is refused as gone). Then the dry run runs again, and each path must still be one of its
   candidates, in the same class, with the same size and time: so a path is never moved that the dry run wouldn't list
   now (named since, final, a source, the newest version, recently opened), and what goes along with a render is taken
   from that run, never from the list. A file open in another app is refused too. Then it goes to the Trash with macOS's own `trash` (Finder's Put Back
   works), or into raea's holding folder (`~/.raea/trash/<day>/`) where that isn't there. Each move is a line in
   `~/.raea/storage-log.jsonl` (who confirmed it, from which list).
4. **Undo.** Put Back in Finder, or Put back in Settings for the holding folder. Emptying the Trash is the person's.

Agents never `rm` or overwrite a render or a project's file to save space, and never "delete the version before the
last": they follow the steps above.

## Follow-ups (engine and later)

- 8-bit HEVC in raea's VideoToolbox encoder, for light copies, drafts, scene films and old local versions.
- A faster light-copy maker (decode and scale on VideoToolbox, not per-frame RGBA and a CPU resize).
- Scene films at the draft's scale once the timeline SDK's `withDraftScale` is in (they're full size at a light
  copy's bitrate now).
- Make old versions smaller: re-encode replaced, non-final versions to review quality, the original to the Trash,
  through the same dry run and confirmation.
- Dedupe Git LFS's second copies with an APFS clone of the working file (the dry run lists them).
- Finder drops in raea's window (Add footage's dry run would take them), a multipart LFS transfer for clips over 5 GB,
  and a lower default bitrate floor for renders of 720p and below.
- A constant quality with a bitrate ceiling in raea's encoder (VideoToolbox's DataRateLimits beside its Quality), so
  scene films and drafts get draft quality on clean pictures and a bounded size on grain.
- Sync that brings the cloud's newer commits in (fetch, then fast-forward or rebase media-only changes) before it
  sends.
- Physical sizes: count a clone's shared blocks once (the engine can read shared extents), so "up to" can go.
