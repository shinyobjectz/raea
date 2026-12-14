Feature: Whiteboards: feed items you can draw on
  Set by Shane 11-04. A whiteboard is a feed item, not a channel page: boards are usually ephemeral, the visual form of
  a channel's scratch material. Agents make them (ideation of any kind). (A raea gen flow's ComfyUI workflow as a
  board, CF1-CF2, was cut with ComfyUI on 12-13.)

  (An earlier draft made whiteboards a channel page beside saved feeds; Shane moved them into the feed the same day.
  docs/organize.md's "No saved views" stands.)

  What exists (11-04, apps/app branch whiteboards):
    - "whiteboard" is an item type (src/model/types.ts WhiteboardItem: file, plan). Its feed card is an SVG of the scene
      (src/whiteboard/Preview.tsx, exportToSvg); opening it is Excalidraw in the detail view (src/whiteboard/Editor.tsx).
    - src/whiteboard/plan.ts lays a BoardPlan out as Excalidraw element skeletons: sections become frames side by
      side, notes cards stacked in them, refs feed items' posters, links dashed arrows edge to edge.
    - A board is its file in the project (WB2): host/whiteboards.ts reads and writes whiteboards/NAME.excalidraw,
      images beside it as files, saves merged by element id and version; POST /host/whiteboard (read, write, commit).
    - Agents make and change boards with whiteboard_write and read them with whiteboard_read (WB3, src/whiteboard/
      tools.ts and patch.ts); the page answers both, since it has Excalidraw to measure text with.
    - In Chrome, card and editor both work. In raea's window (11-04 late) both draw too, in Excalifont: frames, the
      rough cards, arrows, posters; the editor opens, and closes back to the feed. Each gap it took is under "Gaps".
    - "board" is already taken twice (the task Board view, and the board item type, a deliverable's storyboard), so
      these are always called whiteboards, in code and in the UI.

  Rule: House rules
    Scenario: How the work runs
      Then Excalidraw (MIT) is the published @excalidraw/excalidraw package, unforked, at a pinned version (0.18.1)
      And it runs in raea's own window through Blitz in Bevy, never a WebView; Chrome is the reference
      And a raea gap found on the way is fixed in raea (memory sdk-gaps-are-roadmap), listed under "Gaps" below
      And a whiteboard is a plain .excalidraw file (Excalidraw's own JSON), so it opens in excalidraw.com unchanged

  Rule: Gaps found in raea (11-04)
    Scenario: The platform pieces Excalidraw needed
      Then FontFace was missing from sdk/ui's DOM: new FontFace threw, so the card drew black (added: sdk/ui
        dom/document.ts, faces written as @font-face rules the page loads; bytes as a data URL)
      And drawImage with a canvas as its source did nothing (fixed: sdk/ui canvas/context.ts sends the source canvas's
        own list as a "canvas" op, systems/canvas draw.rs replays it into a pixmap, cached by the list's key under a
        256 MB budget; no pixels come back to JS. Test a_canvas_drawn_on_another_is_its_list_replayed)
      And a canvas's display list grew by a whole scene every frame: a full clear under a transform wasn't seen as
        one (fixed: an opaque or clearing rectangle over the whole bitmap starts the list again)
      And every raster image (canvases, video posters, view textures) drew blank once any page held an SVG <mask>:
        the mask's filtered layer is a solid-only Vello scene, whose resolve returned a 0x0 atlas, so Vello replaced
        its persistent image atlas with a 1x1 one and the page's cached images were never uploaded again
        (fixed: vendor/vello_encoding resolve.rs keeps the atlas; the whiteboard icon has two masks)
      And a canvas image drawn under a transform sampled the wrong place: the pattern was placed with the call's
        transform and tiny-skia applied it again, so Excalidraw's per-element canvases (drawn at 0.5) came out as
        their transparent padding (fixed: systems/canvas draw.rs image(), test image_under_a_scale)
      And Blitz's own loads of the page's origin (an @font-face url, an image, a stylesheet at http://localhost/...)
        went out to the network and failed, so Excalidraw's fonts never loaded (fixed: systems/page-net FileNet
        reads the page's roots as page_fetch does, test own_origin)
      And an SVG image's own @font-face faces were skipped by usvg, so the card's text fell back to serif (fixed:
        vendor/blitz-dom util.rs parse_svg_image adds its data: URL faces, WOFF2 decoded, under their families)
      And a click whose release landed over a stylesheet `pointer-events: none` layer never came: sdk/ui hit-tested
        the release itself and saw only inline styles and Tailwind classes, so Excalidraw's SVGLayer took it and the
        editor's back button did nothing (fixed: runtime/dom sends Blitz's hit target with each pointer event, which
        sdk/ui input.ts uses before its own walk; an older host or sdk works as before)
      And an SVG image's embedded JPEGs were decoded again on every paint, and handed to Vello as a new image each
        time (Blitz parses an inline <svg> again on each relayout): a core kept busy while a card with posters was on
        screen (fixed: vendor/anyrender_svg util.rs cached_raster_image, by the image's bytes, 256 MB budget)
      And Excalidraw's own buttons (zoom, undo, the style panel) never got a click: Servo's Stylo parses only
        `pointer-events: auto | none`, so Excalidraw's `pointer-events: all` under its `none` layers was dropped,
        the buttons inherited `none`, and Blitz's hit went to the canvas below (fixed: vendor/stylo values/specified
        ui.rs, SVG's keywords for Servo too; on HTML they act as auto, as in Chrome)
      And Escape inside the board closed the item: DetailView took any unprevented Escape as "back", and Excalidraw
        doesn't prevent the Escape that ends a selection or a text edit (fixed in apps/app: keys from the whiteboard
        are Excalidraw's)
      And the board's text editor (Excalidraw's <textarea> over a card) took typing, but its text didn't show while
        editing: Excalidraw makes the textarea, sets its value, then places it, and sdk/ui sent a field's value to
        the host only once it was placed; and a value set after it was placed was lost too, since Blitz makes a
        textarea's editor from its text, not its value attribute (fixed: sdk/ui dom/html.ts keeps the value for the
        host node it makes, systems/page ops.rs sets a textarea's text with its value)
      And zoomed in, a frame's name drew past the board's left edge, over the sidebar: Blitz paints a z-index box
        from its stacking context's root, which skipped the overflow clips between them, and Excalidraw's frame
        names are z-index 2 inside its `overflow: hidden` editor (fixed: vendor/blitz-paint render.rs
        hoisted_clips, each clipping box on the child's containing-block chain pushed as a clip, as Chrome does)
      And no keyboard shortcut worked on the board (tools by letter, Shift+1 to fit, Delete): Excalidraw asks
        `instanceof HTMLBRElement` on every keydown, sdk/ui had no such global, and the throw ended each key
        (fixed: sdk/ui dom/media.ts, Chrome's plain per-tag classes: br, p, hr, pre, headings, tables and the like)
      And lines of a board drew in Helvetica beside Excalifont: Excalifont ships as seven unicode-range files and
        fontdb ignores unicode-range, so a text op got whichever file came first and fell back for glyphs it lacked;
        the card's SVG copies (cut down to their own glyphs, same family) made it worse (fixed: systems/canvas
        subsets.rs, each file of a split family kept under an alias, and a text op names, run by run, the file whose
        cmap has its characters, the fullest first)
      And document.fonts never said a face had loaded: addEventListener did nothing and check() always said true, so
        Excalidraw never redrew text it drew in the fallback, and a wait on check() returned at once (fixed: sdk/ui
        dom/document.ts FontFaceSet fires loadingdone for the faces done in a turn, check() is false while a face of
        the font's families is still loading, load() loads them)
      And canvas.read (getImageData, and so every canvas drawn onto another) used the fonts the last shown canvas
        was drawn in, so a board opened from its file drew its first cards in Helvetica, until some shown canvas was
        drawn again; zooming didn't help, since its read-backs came first (fixed: systems/canvas fonts(), which
        runtime/dom points at blitz-dom's font database, read when canvas.read is called)
      And Excalidraw wrapped every card's text too early: the host never sent canvas font advances, so measureText
        measured every font as 0.6 em monospace (fixed: systems/canvas measure.rs, the host call canvas.advances
        gives each character's advance in the face the canvas draws it with, split Excalifont subsets included;
        sdk/ui keeps the ones the font's own family has, and asks again for a stand-in's, so a face loaded later
        takes over. Test advances_are_the_faces_and_say_whose)
      And posters on the board sparkled: an image drawn under half size was sampled bilinearly from the full
        image, which aliases (fixed: systems/canvas draw.rs samples a halved copy, a mip level, as Chrome does;
        test a_checkerboard_halved_is_its_mean)
      And the opacity slider's "100" sat on its "0": Excalidraw places the label from the input's offsetWidth in the
        effect after it mounts, and sdk/ui had no box for an element placed since the last frame's layout (fixed:
        runtime/dom computed.rs layout.now commits what the JS wrote and lays the page out, as a browser does for
        the read; sdk/ui dom/frame.ts forceLayout asks once per change, only for a placed element with no box yet)
      And the slider had no thumb: Blitz painted a range input as its own box only, and stylo knew the thumb as
        ::slider-thumb, not ::-webkit-slider-thumb (fixed: vendor/stylo selector_parser.rs takes Chrome's and
        Firefox's names, vendor/blitz-dom slider_thumb_style, vendor/blitz-paint form_controls.rs draws the page's
        thumb at the value, or Chrome's own where the page styles none)
      And outside the board: a long paragraph in the agent page's conversation is cut off at its right edge instead
        of wrapping (seen 11-04 on a Kimi reply ending "...and one idea-to-step link."; open, not a whiteboard gap)

  Rule: Tasks

    @done
    Scenario: WB0. The board draws in raea's window
      Given the whiteboard fixture "Act one: ideas" in apps/app's mock world
      Then its feed card and its editor render in raea's headless window as in Chrome: the board's strokes (roughjs),
        Excalifont in the card and the editor, posters as images, arrows and frame labels
      And pan, zoom, select, move and type work through raea's input (the window's MCP input tool)
      And both are UI parity screens (blitz/screens.tsv; the suite went 12-13): the card in the feed, and the editor opened
      And each gap above is fixed in raea, not worked around, before this closes
      Status (11-04): done. The UI parity suite's app (apps/app blitz/screens.tsv) passes all four board screens against
        HeadlessChrome 152: 01-feed, the card at the top of the feed (SSIM 0.9936); 24-whiteboard, the editor opened
        (0.9875); 25-flow-board, a ComfyUI flow's board (0.9961); 26-whiteboard-select, a press that selects a frame
        and opens the style panel (0.9886). Input checked in raea's window: Shift+1 fits, letters pick tools, text
        shows while it's typed, the zoom and undo buttons, Escape. Two fixes were the app's, not raea's: Chrome laid
        the card out before Excalifont had loaded (scene.ts fontsIn waits for a loaded Excalifont face), and the
        parity frame build wrote its 280 KB stylesheet over the app's (blitz/vite.config.ts names it artifact.css),
        which left Excalidraw unstyled and its canvases growing past 100,000 px tall. The same suite's 10-watch
        (the ⮌ glyph has no fallback in DOM text) and 17-artifact (a card 2px off in the artifact frame) fail the
        same way before and after this work: not whiteboard gaps.

    @done
    Scenario: WB1. A whiteboard item
      Given an item of type whiteboard
      Then its card is the scene drawn once as an SVG (no live editor in the feed), and opening it opens Excalidraw
        filling the detail view, with the review rail beside it as any item has
      And a link on an element to raea://item/ID opens that item
      And it shows wherever feed items do: Everything, its channel, search, the agents' context
      Status (11-04): done. Card and editor as in WB0; a ref's caption carries its item's raea://item link (the
        poster's own badge sits on its frame's edge, where a click selects the frame, in Chrome too), and hovering
        then clicking it opens that item, in Chrome and in raea's window (src/whiteboard/Editor.tsx onLinkOpen).
        Whiteboards go through the feed's query like any item, and the agents' feed_items lists them.

    Scenario: WB2. A whiteboard is a file in the project's repo
      Given a whiteboard item "Act one: ideas" in project Ides
      Then its scene is whiteboards/act-one-ideas.excalidraw in Ides's repo, committed like the rest
      And images on it are media files in the repo (LFS pointers, bytes in R2), never base64 inside the JSON
      And edits save as they're made, and a version is a commit
      And two saves at once merge elements by id and version, as Excalidraw's collaboration does
      Status (11-04): built and checked in raea's window. The file is written atomically with images under
        NAME.files/, edits save 400 ms after they stop, the card redraws on save, closing the board commits
        (commitRepo; untested on a signed repo yet). host/whiteboards.test.ts (5).

    @needs:WB1 @done
    Scenario: WB3. Agents read and write whiteboards
      Given any agent on the feed's MCP server
      Then whiteboard_write makes or changes a whiteboard from a BoardPlan: sections (notes, flow or refs), notes
        (text, hue, a feed item or a library image) and links, or a patch to one by id
      And agents never place coordinates: the page lays a plan out, deterministically, with text measured in the
        board's own fonts, and people's hand edits beside it survive a patch
      And whiteboard_read gives the board back as its plan plus whatever people added (each element's id, kind,
        text, frame, and what each arrow joins)
      Status (11-04): built and checked in raea's window with Kimi (kimi acp) on its own: asked for a board, it called
        feed_items then whiteboard_write, and the board landed in the project and the feed; asked to read and patch
        it, it called whiteboard_read, then a patch that recoloured a note, added one and removed the link. The
        plan owns its elements (customData.plan) and every one has an id from the plan (labels ID-label, arrows
        FROM->TO), so laying out again replaces rather than adds; a write's elements go one version past the
        file's, plan elements it dropped are deleted, people's drawing is kept. Refs went one poster to a row
        with wrapped captions after Kimi's sentence-long captions overlapped. src/whiteboard/patch.test.ts (6),
        plan.test.ts (3). Limit: a person's move of a plan card is undone by the agent's next write to that board.
