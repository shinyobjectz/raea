Feature: Libraries and search: where media lives, how it's indexed, and how it's found
  Shane, 11-04: "how do we create libraries and have agents create libraries and index local, external drives, and
  cloud storage respectively. can libraries have sub libraries or how does it work?" and "make sure turbopuffer is
  connected to help search our own cloud storage we maintain for them and make sure we utilize embeddings and
  thumbnails and tags and gemma embedding 2 correctly".

  Status 11-04: built, tested, measured and deployed; the page and the CLI landed.
    - raea-api (apps/site/api): migrations/0012_libraries.sql (libraries, library_sources, media, media_locations);
      src/library/routes.ts (libraries, sources, files by path and hash, fragments, tags), search.ts (one multi-query),
      the fusion (apps/app host/library/fuse.ts, the one file both indexes rank with), tpuf.ts (turbopuffer). A Free account gets 402
      cloud_libraries_paid on /v1/libraries (raea's admins excepted). test/library.sh passes against
      test/fake-tpuf.mts (real BM25, exact cosine) and, with TPUF=real, against real turbopuffer.
    - The feed's host (apps/app host/library/): embed.ts (EmbeddingGemma 2 through transformers.js 4.3.2 on
      onnxruntime-node, q8), index-file.ts, scan.ts, local.ts (the device's own index, SQLite in ~/.raea/library),
      service.ts (POST /host/library: list, create, sources, files, search, tag, agent requests, approve, deny, pick,
      volumes). test/library-device.sh indexes public samples and finds each by a description, picture, sound and
      words; test/library-local.sh does the same signed out with raea-api out of reach.
    - Free keeps libraries on the device (Shane 11-04: "free accounts still have the usage, it's just all local"):
      a library is made in the local index when raea-api answers 402 or there's no sign-in, and search asks both
      indexes and merges by score, ranked by the same fuse.ts. RAEA_LIBRARY_MODE=local forces it.
    - `raea library list|create|add|files|search|tag|ask` (engine/cli/src/library.ts) for agents with a shell, through
      the feed host. raea.app ships the transformers.js closure (tools/raea-app/natives.sh, darwin-arm64 only, 122 MB);
      the weights download on first index into ~/.raea/models.
    - LB1 measured on real footage (below): weights, MARGIN and label thresholds are set from it.
    - LB6 built (below): cloud and drive sources indexed by the cloud indexer, raea's Modal ingest (raea's
      sdk/cloud/deploy/modal/ingest.py, its image tools/library-index), raea-api's LIBRARY_INDEXER.
      test/library-cloud.sh proves the flow with a fake indexer and fake Drive.
    - raea-api deployed 11-04 (Shane's go): migrations 0012-0013 remote, TURBOPUFFER_API_KEY a secret.
    - Measured on the real service, and built in: every row needs every vector column (so one vector per row, rows
      per modality); full-text attributes aren't filterable unless the schema says so; rank fusion alone ranks a file
      far in three lists over one close in two (so ANN hits count only within MARGIN of their list's best).
    - 11-04 later (Shane: "do the rest"): one namespace per workspace and model (LB2, placed.ts, 0015 library_index;
      a model change fills a new one and swaps when full); sound mode (search's sound: true, the page's sound button,
      `raea library search --sound`: sound rows and their sound labels only); transcripts in the cloud indexer
      (Whisper base then; Whisper large-v3 on Groq only since 12-06: host/library/words.ts); the cloud indexer's
      seconds charged as cloud time (billing/usage.ts index_seconds; jobs wait queued past the included time and the limit); and in the app,
      the cloud switch on a new library and Google Drive files added from a cloud library's page (Google's Picker,
      the Drive session's pick routes).

  What existed before (checked 11-04):
    - The app's libraries are mock data: model/types.ts Library {id, name, storage, files}, Project.libraries links
      them, fixtures.json fills them, shell/LibraryView.tsx lists files and matches on file name only (query.ts).
      A thumbnail is the browser's own <video #t=1> or <img> of the original; nothing is made or kept.
    - No embedder exists. raea-meaning and raea-embed (SigLIP 2) were deleted in the overhaul (8db45c7f); the
      overhaul says cloud search gets its vectors from perception, and perception has no embedding step today.
    - Stills: raea media still / sheet. Labels: systems/vision runs VNClassifyImageRequest on device.
    - Storage: R2 by sha256 per user (0004 blobs, storage.ts). Google Drive is a connection with drive.file
      (raea-platform docs/connections.feature CN7). Neither is indexed.
    - turbopuffer: planned only (nodes.feature ND7, handoff/cloud.md step 4). TURBOPUFFER_API_KEY isn't in
      ~/.raea/env, and no code calls turbopuffer.
    - EmbeddingGemma 2 (google/embeddinggemma-2, Apache-2.0, 740M: 270M text, 170M vision, 300M audio): text, code,
      images, video and audio in one 768-d space, Matryoshka to 512, 256 or 128; video at 1 fps; audio 16 kHz mono;
      8,192 tokens shared across modalities (~280 a still, ~140 a video frame). Text takes task prefixes: a query
      "task: search result | query: ...", a document "title: T | text: ..."; media takes none. Track I (goal.feature) measured it at 1.2 s a
      frame on MPS on 10-15 and dropped it for SigLIP; that was a different runtime and job (every frame at 8 fps).

  Rule: What a library is
    Scenario: A library is a named set of sources
      Then a library belongs to a workspace (never one channel) and has a name and one or more sources
      And a source is one of:
        | kind   | what it points at                                    | who indexes it              |
        | folder | a folder on one node (a Mac's disk, a Linux box)     | that node                   |
        | volume | a folder on an external drive, by volume UUID        | whichever node has it mounted |
        | cloud  | a prefix of the workspace's own raea storage (R2)    | a cloud indexer (LB6)       |
        | drive  | files picked from a connected Google Drive (CN7)     | the cloud indexer, streamed |
      And channels link libraries (Project.libraries, as now); agents in a channel read and search the linked ones

    Scenario: Sub-libraries are folders and overlaps, not a tree of libraries
      Then a library has no parent library. Inside one, its sources' own folders are the structure, and the
        library view browses and filters by path ("path:acme/spring/**")
      And "a sub-library" is a library whose source is a folder inside another library's: "Acme footage" can point
        at /Volumes/T7/Clients/Acme while "All footage" points at /Volumes/T7
      And overlap costs nothing: the index is keyed by content hash, so a file in three libraries is indexed once
        and carries all three in its libraries attribute
      And so: libraries are what you share and link (permissions, a channel's context); folders and searches are
        how you narrow inside one. No second container kind (the same reason organize.md keeps one)

    Scenario: A file is its content, wherever it is
      Then a file is its sha256 (as blobs already are); where it is kept is a list of locations (source + path +
        mtime + last seen), so a take copied to the cloud and still on a drive is one file with two locations
      And a result says where it can be opened now: "on this Mac", "on drive T7 (not plugged in)", "in raea cloud"

  Rule: Making libraries
    Scenario: A person makes one
      Given the person clicks "New library" or drops a folder or a drive on the Libraries list
      Then the desktop app asks macOS for the folder (an open panel; a security-scoped bookmark is kept so it
        survives restarts) and the library is made with that folder as its source, named after it
      And plugging in a drive that holds a known volume source brings that source online and indexes what changed

    Scenario: An agent makes one
      Given an agent says "I'll make a library of the Acme brand assets from ~/Clients/Acme"
      Then it calls the same operation (host /host/library {op: create | add-source | index | search}, and the
        CLI `raea library ...` for agents with a shell), never writing the D1 rows itself
      And a local folder or drive the person hasn't granted before needs the person's yes (a card in the Inbox
        naming the path); cloud and drive sources the workspace already holds don't
      And an agent can make libraries from its own outputs (renders, generated stills) without asking

    Scenario: Where the records live
      Then libraries, sources, files and locations are D1 rows in raea-api (they are workspace state, not part of
        any channel's repo); a desktop signed out keeps the same rows in a local SQLite and syncs on sign-in

  Rule: Indexing a file
    Scenario: The steps, per new hash
      Then 1. hash (sha256, streamed; the key everywhere)
      And 2. probe (raea media probe): kind, duration, size, fps, audio streams
      And 3. segments: video is cut into shots (TransNetV2 per raea-direction), and a shot over 16 s into 16 s
        windows; a still is one segment; audio is cut into 10 s windows at silences; a file of any kind also
        gets one file-level document
      And 4. thumbnails (below), made before embedding so a file is visible in the library within seconds
      And 5. embeddings (below), per segment
      And 6. labels (below), per segment
      And 7. text: file name and folder words, the transcript per segment (made locally, as now), OCR of text in
        frame (Apple Vision)
      And 8. the fragment: everything above for that hash as one JSON file (vectors as base64 f16) uploaded to
        raea storage at <workspace>/index/<sha256>/<model>.json. It is the truth; turbopuffer is rebuilt from it
      And 9. the fragment goes to raea-api, which upserts it to turbopuffer (LB4). Devices never hold the key

    Scenario: What is indexed where
      Then a folder or volume source is indexed by the node that can read it, in the background, at low priority,
        through lane/antsy like any heavy job; only fragments and thumbnails leave the machine, never the media
      And a cloud or drive source is indexed by a cloud indexer next to the bytes (LB6)
      And a file is indexed once per hash per workspace: a second location only adds a location row

    Scenario: Watching for changes
      Then folders are watched with FSEvents (notify on Linux); a volume's mount and unmount set its source
        online or offline; a completed upload to raea storage queues a cloud index job
      And a file gone from every location is deleted from the index (delete_by_filter on its sha256)

  Rule: Thumbnails
    Scenario: What is made
      Then a poster per segment (the middle frame of a shot, WebP, 320 px on the long side) and one filmstrip per
        video (a poster per shot, 160 px, one sprite); a still's 320 px copy; audio's peaks (the 48-bucket set
        LibraryView draws, as JSON) for the file and each window
      And they are stored in raea storage at <workspace>/thumbs/<sha256>/..., by hash, so shared files cost once
      And they make an offline drive and a cloud-only library browsable: the library and search results draw the
        thumbnails, never the original, and the original loads only when opened
    Scenario: What thumbnails are not
      Then embeddings are made from the original frames at the model's own size, never from the 320 px thumbnail

  Rule: Embeddings: EmbeddingGemma 2, used the way it's meant to be
    Scenario: One model, one space
      Then every vector is EmbeddingGemma 2 at 768 dimensions, normalized, stored f16; the model id
        ("embeddinggemma-2@768") is an attribute on every document and part of the fragment's name
      And 768 because the model card puts multimodal recall at 768 or 512; 256 keeps ~95% on video and speech and
        is the lever if vector storage ever matters (it's ~$0.17 a TB of media at 768, raea-platform docs/pricing.md)
      And up to three vectors per segment, all in the same space, each its own row (modality v, a, t):
        | modality | input                                                                 |
        | v        | the segment as video, 1 frame a second, at most 8; or the still         |
        | a        | the segment's sound, 16 kHz mono; no row when it's silent             |
        | t        | "title: FILE NAME | text: folder words. transcript. labels"           |
      And a file-level document is left for later: segments already find files, and results are grouped per file
    Scenario: Queries
      Then a query's words are embedded once as "task: search result | query: WORDS" and searched against all three
        modalities, plus BM25 over the words rows' text, labels and tags
      And an image or clip given as a query ("more like this") is embedded with no prompt and searched against
        v_visual
      And never: a media embedding made with a text prefix, a document embedded as a query, vectors from two
        dimensions or two models in one namespace
    Scenario: Where it runs (Shane 11-04: "deliver it for now locally so it runs on their device")
      Then for now, on the person's device only: the desktop app downloads the weights on first index (never
        bundled), and indexing and query embedding both run there. The Mac runs Core ML on CPU and Neural Engine only,
        checked against the fp32 reference by cosine (≥0.999) before use, as SigLIP had to be (coreml-gpu-siglip);
        MLX is the other candidate. A query needs only the 270M text tower, which stays loaded
      And for files only raea storage or Drive holds (LB6): the same weights in the cloud indexer (Modal ingest).
        Web search with no device awake embeds its query there too, later
      And never mixed in: Gemini Embedding 2 (Google's per-call API) and Workers AI's embeddinggemma-300m are other
        models in other spaces, so their vectors can't be searched beside these
    @done
    Scenario: LB1. Measure before building on it
      Then 11-04, on 25 real files (15 videos: UGC ads, game ads, app recordings and a render; 5 stills; 5 sound clips; client
        footage, kept in ~/films/lb1, never in git) and 54 queries written from their contact sheets: 38 of what's in
        a shot, 5 of a still, 7 of what's said, 4 of a sound. test/library-lb1.sh indexes them on this Mac as the app
        does, against raea-api and the fake turbopuffer, and sweeps the fusion
      And indexing took 316 s for the 25 files (EmbeddingGemma 2 q8 on CPU, peak 6.0 GB), well inside "an hour of
        footage in under an hour"
      And recall (file at rank 1 / in the top 5):
        | setting                                   | R@1   | R@5   | MRR   | shot in top 5 |
        | words only (BM25, no device embedding)    | 0.500 | 0.667 | 0.576 | 0.526         |
        | first guess {v 1, a 0.6, t 1, bm25 1}, MARGIN 0.12 | 0.778 | 0.870 | 0.824 | 0.737 |
        | MARGIN 0.06, same weights                 | 0.833 | 0.907 | 0.872 | 0.842         |
        | no MARGIN (rank alone)                    | 0.648 | 0.833 | 0.741 | 0.711         |
        | chosen: {v 2.5, a 0.6, t 1.5, bm25 0.6}, MARGIN 0.06 | 0.907 | 0.926 | 0.925 | 0.921 |
      And by kind at the chosen setting: shots 0.974, stills 1.0, speech 1.0, sounds 0 (rank 10-18): a described sound
        ("a cannon firing") loses to game videos whose soundtracks are near it; the clips do get the right labels ("an
        explosion" 0.71), so sound-only search is its own mode, not a fusion weight: search's sound: true (the page's
        sound button, raea library search --sound) ranks only the sound rows, by vector and by their sound labels (a
        fragment segment's `sound`, on its sound row)
      And the picture weight sat at the top of the grid; only ratios matter, so it reads "picture counts about four
        times sound and BM25". 54 queries is small: rerun on a larger set before trusting the second decimal
      And labels: a right picture label scored 0.66-0.76 and wrong ones 0.61-0.70; sound sits lower (speech 0.61-0.67,
        music and explosions 0.69-0.75). So labels.ts: picture 0.66, sound 0.65, within 0.02 of the segment's best,
        at most 3. Vocabulary gaps showed: no "fire", no "rock", no "fanfare"
      And not measured: Core ML or MLX against ONNX, and SigLIP 2 as a baseline (raea-embed was deleted in the
        overhaul; ONNX q8 on CPU is fast enough for now)

  Rule: Labels and tags
    Scenario: Two kinds, kept apart
      Then tags are what a person or an agent set ("hero shot", "approved", "#spring"); they are trusted and
        editable, and searched and faceted as written
      And labels are what the indexer guessed: Apple Vision's image classes above 0.3, perception's facts (faces,
        people, text in frame, motion, shot size), and zero-shot labels from a fixed vocabulary of ~500 phrases
        embedded once as queries and matched by cosine to v (or a, for sounds) above the thresholds LB1 set
      And the UI shows labels as suggestions; style labels lie (style-labels-unreliable), so none is shown without
        a measured threshold

  Rule: turbopuffer
    @done
    Scenario: LB2. Namespaces
      Then one namespace per workspace and model, <prefix><owner>.<workspace>.<model> (src/library/tpuf.ts), in
        gcp-us-central1; turbopuffer's own advice is a namespace per set searched together, and nothing is searched
        across workspaces. A workspace id is the owner's own (the app's w-default and the workspaces made on a
        machine), so the owner is part of the name
      And library_index (0015) records which namespaces hold each file (src/library/placed.ts): a file's rows go to
        every workspace whose libraries hold it, each with only that workspace's libraries and paths, are placed from
        its fragment in storage when it joins a workspace, and leave when its last location there goes
      And a model change fills a new namespace from the files' new fragments (MODEL changes, so every file needs
        indexing again); until it holds every file the old one serves, by words, since the query's vector is the new
        model's (search answers {model, rebuilding}); the hourly cron then drops the old namespace and its rows, and
        places any file whose placement failed (maintain). Vector columns can't change in place, hence the swap
      And test/library.sh checks both workspaces' namespaces, the swap and the drop, against the fake and real
        turbopuffer
    Scenario: LB3. The schema
      Then distance_metric cosine_distance; id a string, <sha256 first 40 hex>:<segment>:<modality>
      And attributes (src/library/tpuf.ts SCHEMA):
        | name        | type        | options                                      |
        | vector      | [768]f16    | ann                                          |
        | modality    | string      | filterable (v, a, t)                         |
        | seg         | string      | filterable: <sha40>:<segment>, what fusion groups by |
        | sha256      | string      | filterable                                   |
        | kind        | string      | filterable (video, image, audio)             |
        | libraries   | []string    | filterable                                   |
        | paths       | []string    | glob: "label/path" for each location         |
        | tags        | []string    | full_text_search and filterable (explicitly) |
        | labels      | []string    | full_text_search and filterable (explicitly) |
        | text        | string      | full_text_search, not filterable             |
        | thumb, t0, t1 | string, float | not filterable                           |
        | model       | string      | filterable                                   |
      And where a file can be opened is not stored (it changes with every plug and unplug); results are joined to
        D1's locations by sha256
    Scenario: LB4. Writes through raea-api
      Then POST /v1/index/fragments {workspace, sha256, fragment key}: the Worker checks the caller is a member and
        the fragment is in the workspace's storage, reads it, and upserts its rows (upsert_columns, batched)
      And library membership changes (a source added or removed) patch libraries and paths by sha256 from D1's
        rows, never from the device's word
      And TURBOPUFFER_API_KEY is a wrangler secret; tests use a recorded fake (test/fake-tpuf.mts), as Stripe and
        Google do
    Scenario: LB5. Search
      Then POST /v1/libraries/search {workspace, vector?, words?, libraries?, kind?, tags?, path?} sends one
        multi-query: ANN per modality with the query vector, BM25 on text, labels and tags; fused in the Worker by
        reciprocal rank per segment (weights and MARGIN in fuse.ts, set in LB1), at most 3 segments per file
      And the search language's facets become filters: lib:, kind:, tag:, label:, path: (Glob), taken:
      And a channel searches only its linked libraries (libraries ContainsAny the channel's), an agent the same
      And each result has the segment's time range, its thumbnail URL and where it can be opened now
    @done
    Scenario: LB6b. Indexing on the account's own machines (Shane, 11-08: no cloud compute)
      Then raea's cloud indexer is retired for everyone but raea's admins (ADMIN_USERS keep it to calibrate):
        billing/usage.ts mayIndex holds any other account's job queued with "waiting for one of your computers with
        raea open to index it"
      And the same jobs go to the account's own computers instead (built 11-11, Shane: "Their own Macs", over cloud
        indexing priced into the plans): POST /v1/libraries/jobs/claim (library/jobs.ts) gives a computer the person
        signed in the oldest job of theirs that waits, in one statement so two computers never get the same one, with
        the job's own token and media URL exactly as the cloud indexer gets them; a job's or an agent key's token can't
        claim (403), and another person's computer gets nothing. The desktop's library service (apps/app
        host/library/service.ts claimJobs) claims while it has none of its own files to index and isn't on battery
        (pmset), at start, after its own queue drains and every 5 minutes, and runs each with job.ts's runJob: the
        desktop's indexFile, the fragment handed in, the job reported. Its own files come first: one found mid-way
        stops the claiming after the job in hand. RAEA_LIBRARY_MACHINE_JOBS=0 leaves them to the account's others
      And a Drive or cloud file is found by meaning once any of the account's computers has indexed it; until then it
        is listed and stored, and the library says it is waiting for a computer
      And the job records which computer ran it (library_jobs.runner, migration 0043); raea's indexer's seconds are
        recorded as raea's own cost, never billed, and a computer's aren't recorded at all (test/library-cloud.sh,
        test/library-machine.sh: a non-admin's cloud and Drive files claimed and indexed by this Mac, three of three
        found by meaning, none recorded, one job per claim, the owner's computers only)

    @done
    Scenario: LB6. Cloud indexing for our storage
      Then a cloud source's file (listed by path and sha256, its bytes a blob in the owner's storage) or a drive
        source's (Drive file ids picked in the Drive Picker, POST /v1/libraries/sources/:sid/drive; raea-api
        reads each one's name, type and sha256Checksum from Drive) with no fragment gets a job (0013 library_jobs,
        src/library/jobs.ts): queued when it is both listed and stored, in either order (storage.ts calls afterUpload)
      And raea-api hands queued jobs to the cloud indexer (LIBRARY_INDEXER: Modal ingest's POST /v1/library-jobs, with
        raea's ingest token as LIBRARY_INDEXER_KEY), which answers 202 and runs each as a Modal job of its own, and
        again from the hourly cron when one was never taken or never answered (2 h token, 3 attempts); a file that
        failed isn't retried for a day. The Cloudflare Container it ran in until 12-13 is deleted: the indexer is one
        service
      And each job carries its own token (idx_...), good only for its media, its thumbnail and fragment uploads, the
        fragment's hand-in and its own report, and dead once reported: the indexer holds no raea or Google credential.
        A drive file's bytes are streamed from Drive through GET /v1/libraries/jobs/:id/media and never kept
      And the job (ingest.py library_job, in the image tools/library-index builds: Dockerfile, cloud-build.sh) runs the
        desktop's own indexFile (apps/app host/library/job.ts, bundled) on Node, Ubuntu 24.04 with EmbeddingGemma 2's
        weights baked in, on the GPU when there is one. raea's Linux media verbs refuse B-frame H.264 (canary.2), so
        the image answers probe, still, audio and cuts with ffmpeg (raea-media.sh, on our servers only) until
        raea-media decodes it. What's said is Whisper large-v3 on Groq and nothing else (apps/app
        host/library/words.ts, RAEA_LIBRARY_WORDS=groq, set in the image; without GROQ_API_KEY the job fails): cloud
        transcription is Groq only (12-06, Shane), and a cloud file is found by what's said as well
      And a job's seconds (as the indexer reports them, no more than since it was sent) count as cloud time on the
        owner's account: usage_events index_seconds, added to awake hours (billing/usage.ts), the same kind of cloud
        machine time as a node. Past the included hours and the limit, jobs wait queued with the reason, and go when
        the month turns or the limit is raised (test/library-cloud.sh)
      And a cloud library's page adds Google Drive files: Google's Picker opens in the browser (the Drive session's pick
        routes), the picks come back through the host (drive-picked), go into the library's drive source (made on
        first use) and are queued; the page shows the cloud indexer's jobs (test/library-page.sh, with a spoken clip
        found by its words)

  Rule: Storage access: the API, agents and the explorer (Shane, 11-11)
    # Shane 11-11: "vector search api we should expose with turbo puffer. as well have a subagent create a web explorer
    # of the cloud storage like a search. make sure an agent in ther account can be granted crud over this too and lets
    # also ensure we all the permissioning and access points to this storage are of course safe."
    # Before this, every token (a device's, a web session's) could do everything the account can: billing,
    # connections, publishing, storage. Nothing could be deleted from storage, and with no device to embed the words a
    # search was by words alone.

    Scenario: LB7. Agent keys: an agent granted storage, and nothing else
      Given a person on Pro or Team, signed in on raea.io/account or on a device
      When they make an agent key (POST /v1/agent-keys {name, scopes, libraries?, days?}) with any of files:read
        (list, read, search), files:write (upload, name in a library, rename, tag) and files:delete (take out of a
        library, trash and restore stored bytes)
      Then the key (raea_ak_ and 64 hex) is shown once and kept only as its SHA-256; it lasts 90 days unless set
        otherwise (365 at most), and the list shows each key's name, scopes, libraries, last use and expiry;
        revoking it takes effect on the next request
      And a request with it reaches only the storage and search routes its scopes name (an allow-list,
        agent-keys.ts); billing, connections, publishing, nodes, devices, the account, Git LFS and keys themselves
        answer 403 agent_scope, whatever its scopes
      And a key limited to libraries lists, searches, reads and changes only those libraries' files; any other file
        is 404 to it, and trashing stored bytes needs a key without the limit
      And it is a bearer header only, never a cookie, and an agent key can't make, list or revoke keys
      And every change made with it, and every key made or revoked, goes in the account's storage log (who, what, when)

    Scenario: LB8. Files in storage: create, read, update and delete, with a way back
      Then create is an upload (POST /v1/storage/uploads, as before) and the file named in a cloud library's source
        (POST /v1/libraries/sources/:sid/files upsert)
      And read is the libraries and their files, a file's presigned URL (GET /v1/storage/blobs/:sha256, good an hour),
        and search
      And update is a path renamed or moved (POST /v1/libraries/sources/:sid/files {rename: [{from, to}]}) and tags
      And delete is DELETE /v1/storage/blobs/:sha256, which moves the bytes to the trash: refused (409 in_use, saying
        where) while a library still names the file, a post is going out with it, it's a library file's thumbnail or a
        node's kept render; GET /v1/storage/trash lists it; POST /v1/storage/trash/:sha256/restore brings it back if
        it fits; the cron removes it from R2 after 30 days (oldest first), unless the same file was uploaded again
        meanwhile (an upload asked for and left past its 7 days doesn't count)
      And the trash counts toward the plan until it's gone, as Google Drive's does (11-11, the security review: uncounted,
        trashing and uploading again holds 30 days of uploads in R2 for nothing, 7.5 TB for $15 at 250 GB a day);
        DELETE /v1/storage/trash/:sha256 empties a file from it at once and gives the room back, for a person only,
        never an agent key
      And bytes leave R2 only by a person emptying the trash, the trash's cron, and publishing's own (dropPublished)

    Scenario: LB9. Search by meaning from the API
      Then POST /v1/libraries/search answers an agent key with files:read as it answers a device (LB5), limited to
        the key's libraries, and says how it searched (`by`: "meaning" with a vector, "words" without)
      And words with no vector get their vector from one of the account's own online machines (the host's
        EmbeddingGemma 2, through the relay: no cloud compute, 11-08); with none online the search is by words (BM25)

    Scenario: LB10. The explorer on raea.io/account
      Then the Storage page searches first: one box over the account's cloud libraries (by meaning through an online
        machine of theirs, else by words), the results a grid of thumbnails at the matched moment
      And it browses each library by folder, previews video, images and sound in place, downloads, renames, tags,
        uploads into a cloud library (hashed in the browser, the bytes straight to storage), deletes to the trash and
        restores from it
      And Agent access makes, lists and revokes agent keys, showing a new key once with how to use it
      And Projects shows what each project's media takes, synced through Git LFS (the Storage page's old "By project")
      And it is the account's Storage page (Shane, 11-11: "epxlorer looks good"; it was behind ?explorer=1 until then)

    Scenario: LB11. Every way into storage, checked
      Then each way in, who may use it, and where that's enforced:
        | way in                              | who may use it                                                   | enforced in |
        | a device token or web session       | the account's own devices; raea.io, for a change by cookie (Origin) | index.ts, web.ts |
        | an agent key                        | its scopes and libraries                                         | agent-keys.ts |
        | an index job's token (idx_)         | its job's uploads, its own file's fragment and its own report     | library/jobs.ts |
        | a presigned URL (R2, or /v1/blob)   | whoever holds it: one object, one method, GET for an hour, PUT 6 h | blobs.ts |
        | Git LFS                             | the repository's owner                                           | lfs.ts |
        | the node relay                      | the account's own devices                                        | nodes.ts |
      And a request for another account's file, library, key or trash is answered 404, never with what's there
      And test/storage-access.sh tries each refusal

  Rule: When a plan ends (Shane, 11-11: "file deletion is fine. 30 days")
    # The API security review's finding 7: nothing ended when a plan did, so one $15 month kept 250 GB stored and
    # downloadable for good. raea-platform docs/pricing.md has the costs.

    Scenario: LB12. Read-only, then the trash, then gone
      Given an account whose Pro or Team ends (cancelled at its period's end, or payment failed past Stripe's retries)
      Then from that day its storage is read-only: downloads, Git LFS pulls, search and the explorer work; uploads,
        new library files and agent-key writes are refused (402 plan_ended) with the reason and a link to resubscribe
      And an email that day gives the date its files go, and a second on day 23 gives the size kept and a download of
        everything
      And on day 30 its files go to the trash (LB8's), so the trash's own cron purges them 30 days later
      And resubscribing within those 60 days restores everything, the trash included
      And a Team that ends: each member's files follow the same clock, except a member whose own Pro is live
      And publish-only uploads and a gone file's thumbnails and fragments go with it

  Rule: The order of work
    Scenario: Tasks
      Then LB1 measure EmbeddingGemma 2 (done 11-04)
      And LB2-LB4 raea-api: D1 rows for libraries/sources/files/locations, the fake, the namespace and writes
      And the desktop indexer: raea library CLI and /host/library, hash → probe → shots → thumbs → embed → labels →
        fragment, through lane, then the folder and volume watchers
      And LB5 search in the app: LibraryView and the feed's search bar on /v1/search, thumbnails from storage
      And LB6 cloud indexing (done 11-04 on Cloudflare Containers; on Modal ingest since 12-13)
      And the app's Library model moves off fixtures onto these rows (the mock stays for smoke tests)

  Rule: Open questions for Shane
    Scenario: To decide
      Then 1. The turbopuffer account and TURBOPUFFER_API_KEY (and the $16/month minimum) are yours to open.
      And 2. Decided 11-04 (Shane): local by default. A library made on the Mac stays in its local index, Pro included;
        it goes to the cloud (turbopuffer, searchable from the web and other devices) only when made with cloud on,
        or when it holds a cloud or drive source.
      And 3. Decided 11-04: on-device for now; cloud-only files on raea's own Cloudflare Containers (Shane: "can we
        just use cloudflare?"), never another company's account. Superseded 12-13: the one cloud indexer is raea's
        Modal ingest, as raea cloud's (raea's docs/system/map.md).
