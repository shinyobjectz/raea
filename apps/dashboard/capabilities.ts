// raea cloud's capabilities (sdk/contract, from zoo/routes.json) in the page, as a meta tag the web's has() reads
// (transport.js): a capability the cloud has no route for is hidden. build.ts puts it in dist's index.html, the dev
// server in the page it serves; the desktop's page has none, as raeaDesktop.has answers there.
import { capabilities } from "../../sdk/contract/src/index.ts"

export const withCapabilities = (page: string) => page.replace('<meta charset="utf-8">\n', `<meta charset="utf-8">\n<meta name="raea-capabilities" content="${capabilities("cloud").join(" ")}">\n`)
