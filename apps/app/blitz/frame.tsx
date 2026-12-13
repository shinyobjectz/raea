// The artifact page (artifact.html, src/artifacts/frame.ts) on the Blitz page, as an <iframe>'s document there
// (docs/blitz-bevy.feature B5c iframes 3): @raea/ui's DOM, then the <div id="root"> artifact.html's body holds (the
// frame's JS doesn't read the document Blitz parsed), then the artifact's own modules. raea-page has set the frame's
// URL, parent and origin by the time they run.
import "@raea/ui/dom-globals"
import "./frame-root"
import "../src/artifacts/frame"
// the e2e build's probe (blitz/frame-e2e.ts); nothing otherwise
import "frame-probe"
