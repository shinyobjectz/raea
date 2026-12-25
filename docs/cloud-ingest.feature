@spec
Feature: raea cloud: a synced folder is pictured, understood, embedded and organized for the person
  Shane, 2026-11-24: "when i have a data sync, we should auto index/tag and relate them to the appropriate folders or
  have an ai agent or our [check model] api if available otherwise use their subscription agent and tag or
  auto-organize the assets or files or folders so we can help understand what purpose they are for and predict what
  they mean/do. also make sure we embed all the assets based on embedding type. this will mean if we have a client
  library, we want to relate a client based folder to that library, or if disorganized we go file by file."
  Later that day: "we should be able to pick a folder from a sync location and have all content when syncing
  auto-tagged and organized for the user", "make sure thumbnails are also generated correctly", and of the models:
  "isn't it running the models in modal?"

  Today (11-24) a sync lists its folder through Composio and adds each file as a link item, all in one flat folder,
  named and typed from its name and mime type only. Search embeds words (Workers AI's bge-small) and nothing else; no
  file is tagged; pictures came from drive.google.com in the viewer's browser, so a viewer signed out of Google saw
  none. The first real client demo is the agency's: workspace agency, its Main library's "raea test — the agency
  samples (Nov 2026)" Drive folder (54 files: 47 videos, 6 documents, 1 picture) and three client libraries (client D,
  client E, client B), each with a Drive folder of its own.

  Background:
    Given a workspace with Google Drive (or Box, Dropbox, Frame.io, Slack) connected through Composio
    And raea never moves, renames or deletes anything in the tool: organizing happens in raea's library only

  Rule: a folder is picked, and its shape comes with it
    Scenario: IG1. A sync is a folder picked from the tool's own list
      When the person adds a sync and picks a folder from Drive's list (syncadd.js)
      Then the sync keeps the folder's id and its name; a folder typed as its id or its Drive link works the same,
        and is named for the folder on its first run (built 11-24: sync-run.ts driveId, NAME)
    Scenario: IG2. Subfolders come in as folders
      Given the picked folder holds subfolders ("Raw/Angle 1", "Finals")
      Then each becomes a library folder under the sync's folder, with the same name and nesting, and each file lands
        in its own folder. A file moved between subfolders in the tool moves in raea on the next run
      And Drive folder IDs keep same-named siblings separate and keep a renamed folder linked to its selections
      And a partial listing cannot establish that a missing file was deleted or verify a pasted child link
      And if a complete search cannot uniquely resolve a typed Drive name, the person picks by link or ID

  Rule: every file has a picture anyone who can see the library sees
    Scenario: IG3. A synced file's picture is kept by raea
      When a run lists a file that has a picture in its tool (Drive's thumbnailLink; Box's and Dropbox's thumbnails)
      Then raea fetches it once at 640 px and keeps it in the workspace's own store (items.thumb, the API's signed
        thumb_src), 60 a run, a failed fetch tried again on the next run (built 11-24 for Drive)
      And the library's card shows it, with a play mark on a video; a tool's page address is never put in a <video>
    Scenario: IG4. A file with no picture in its tool gets one made
      Given a video, PDF or document the tool has no picture of
      Then a frame (a video's at 10% of its length), a first page or a typeset title card is made on the workspace's server (IG8) and
        kept the same way

  Rule: every file is understood
    Scenario: IG5. Each new file is read by its kind
      When a run brings files in
      Then each is read once per version (its tool's modified time or checksum): a picture by its picture; a video by
        its picture, frames at 10/50/90% and its words (transcribed); a document by its text (Drive exports Docs as
        text, PDFs are read); a sound by its words or, with none, what it sounds like
      And what it says about the file is kept on the item: a one-line description, tags (its kind: raw footage, b-roll,
        a final cut, a brief, a script, a logo, a voiceover, a reference; its subject; its client or brand; its format,
        9x16 or 16x9; its length), and for each tag who said it and why
    Scenario: IG6. raea's model reads first; the workspace's agent when there's none
      (built 11-24 with raea's model as a vision model on OpenRouter, tagger.ts: description, role, client, tags with
      why, on the item and its turbopuffer rows)
      Given the workspace's plan has raea's model (on the plan's pool)
      Then the files are read by it, batched, the spend on the pool
      Otherwise they are read by the workspace's own connected agent on raea cloud's box (Claude Code on its Claude, or
        Antigravity on its Google AI plan), as a background job that never takes a project's turn
      And with neither, files are tagged from their names, folders and types alone, and the library says how to get more
    Scenario: IG7. A person's correction wins
      When someone removes or changes a tag, or moves a file to another folder
      Then raea never puts it back, and the next files like it are read with that correction in the prompt

  Rule: every file is embedded by its kind, once, into turbopuffer (Enterprise)
    Scenario: IG8. raea's own library indexer runs on the workspace's server and writes to turbopuffer
      Then each file is indexed by the desktop's own indexer (apps/app host/library/index-file.ts, in the cloud
        indexer's image: EmbeddingGemma 2 for pictures, shots, sound and words, TransNetV2 cuts, Whisper; a document's
        text in windows), as a job there (deploy/host/library.py, any length), so a desktop's and the cloud's vectors
        compare; EmbeddingGemma 2 uses q8 on CPU by default, or fp16 on CUDA 13 when deployed with RAEA_INDEX_GPU=L4
      And its rows go to turbopuffer in raea-api's layout, one namespace a workspace (raea-cloud-<workspace>.
        embeddinggemma-2@768), a row per segment and modality, replaced when the file is indexed again
      And only an Enterprise workspace is indexed in the cloud (raea cloud is Enterprise only, Shane 11-24); the raea
        app's Pro and Team plans embed on their own computers and keep their index in turbopuffer through raea-api,
        Free on the Mac
      (built 11-24: index-run.ts, sdk/cloud/deploy/host/indexer/ cloud.ts, cloud-cli.ts, cloud-server.ts)
    Scenario: IG9. Search finds a file by what's in it
      (built 11-24: search.ts deep, turbopuffer's nearest segments, a hit's at {t0, t1})
      When the person searches "girl laughing on a street corner, vertical"
      Then the words are matched against pictures and frames (SigLIP's text tower), descriptions and transcripts, and
        tags, fused into one ranking; a hit says where in a video it is

  Rule: the files are organized for the person
    Scenario: IG10. A shared folder can be useful to more than one identity
      Given a workspace sync in Main and an identity without a dedicated library
      Then its picker shows eligible shared folders and any libraries for that identity
      And a folder name or matching file tags can suggest a folder, with a reason
      And a signed-in administrator can save or remove a folder shortcut on the identity page
      And an incomplete or disconnected sync suspends its shortcut until the folder is verified again
      And saving changes the order of choices, leaving storage, file ownership, access and project selections unchanged
      And another identity can save the same folder independently
    Scenario: IG10a. Review and project execution respect the same sources
      Given a project using a workflow with library access
      When the person selects a whole shared library
      Then unassigned files start unchecked unless the identity remembers a choice for that version
      And a folder selection can suggest footage from that folder and its children
      And the project uses the selected versions only, checked against current access and location
      And an unavailable selection requires review before another file can replace it
    Scenario: IG10b. A project with older folder or file choices can be run again
      Given a project with folders or specific files and no recorded versions
      When the next authorized run prepares its sources
      Then a file added to the selected folder since project creation, a missing chosen file or an incomplete sync blocks capture
      And otherwise it records the current eligible versions and capture time, excluding future arrivals
      And a selection including a whole library stays live
      And forks, replays and follow-ups check both projects' access before copying sources
    Scenario: IG10c. Only strong local tag evidence can assign an identity
      Given a shared local folder with at least four eligible indexed files
      When at least 60 percent clearly identify one identity with a single destination library
      Then a new automatic relationship can assign only the files with an unambiguous match
      And connected files, manual choices, project sources and remembered corrections stay unchanged
      And undo clears only assignments that the rule recorded making and that remain eligible
    Scenario: IG11. A disorganized local folder is sorted file by file
      Given a local folder of files with no useful subfolders
      Then raea proposes folders by identity and kind, with each file's place and reason
      And accepting a subset moves only those files, and accepting an empty list moves none
      And accepting the full proposal enables the same sorting for future local files
      And connected files stay on their provider paths, grouped by purpose in source review

  Rule: the person can see it working
    Scenario: IG12. The left panel says what a sync is doing
      Then a sync bringing files in turns in the left panel, on its row and its library's (built 11-24), then says
        "Reading 12 of 54" while files are read, and its card shows the tags as they come
    Scenario: IG13. Proven on the agency's demo
      When the agency's four Drive syncs run from empty
      Then every file has a picture, a description and tags; the three client folders are related to their client
        libraries; a search for a shot finds it by what's in it; and the run says its time and what it cost

  Rule: every video has a light copy to watch and cut from
    Scenario: IG14. A video's proxy is made once, from the download its index already makes
      (built 12-02: raea-platform index-run.ts submitProxy/proxyDue, sdk/cloud/deploy/host/library.py)
      Given a video in a library, uploaded or synced from Drive
      Then raea makes a 540p proxy of it on the workspace's server (540 lines on the short side and never more than the original,
        H.264 CRF 28 with a keyframe every second, AAC 96 kbps, faststart) from the same address its index job
        fetches, so a synced file is downloaded through its tool once for both
      And the proxy is kept in R2 by the original's SHA-256, written through a ticket for the workspace's proxies
        alone (the job holds no raea credential), so footage kept twice is made once
      And an original already that light (H.264 in MP4, 540 lines or fewer, under 2.5 Mbps) is its own proxy
      And a library indexed before proxies gets them a few at a time, 8 running a workspace

    Scenario: IG15. People watch the proxy
      When a person opens a video in the library
      Then it plays from its proxy: no copy of a Drive original through its tool, and no 4K HEVC in the browser
      And its original stays one click away (Open)

    Scenario: IG16. Agents look and cut from proxies, and finish from originals
      When an agent searches its libraries for footage
      Then it finds videos by what's in them (what's seen, heard and said, with the seconds where) and by name
      And each video comes with its proxy, whose times are the original's, to fetch, watch, transcribe and rough-cut
      And the original (an upload's link, or a synced file through library_original) is fetched only for the master
      And drafts on the farm read clip copies at the size they're drawn (CR36); masters read the originals
