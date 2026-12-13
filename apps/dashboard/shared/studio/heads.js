// An agent's head as a little pixel icon, in its finish, with its gear and its face (the finishes' colours are copied
// here so the studio doesn't load three.js for a sidebar icon; ../js/avatar.js FINISHES, ../js/gear.js GEAR and
// ../js/face.js FACES are the source).
const FINISHES = {
  graphite: { swatch: "#4b4a52", gear: ["#ff9469", "#f0612e", "#c64a22"] },
  cream: { swatch: "#efe5d3", gear: ["#ff9469", "#f0612e", "#c64a22"] },
  vermilion: { swatch: "#f0612e", gear: ["#6b6a73", "#4b4a52", "#323138"] },
  sage: { swatch: "#9dbb94", gear: ["#6b6a73", "#4b4a52", "#323138"] },
  sky: { swatch: "#a3cbe8", gear: ["#ff9469", "#f0612e", "#c64a22"] },
  butter: { swatch: "#f5d983", gear: ["#9cc3e4", "#6f9fca", "#4f7eaa"] },
  lilac: { swatch: "#c8b3e2", gear: ["#ffe7a0", "#f4c95a", "#d6a538"] },
  blush: { swatch: "#f2b4a8", gear: ["#6b6a73", "#4b4a52", "#323138"] },
}
const GOLD = "#f4c95a", GOLD_D = "#c99a30", LEAF = "#7fbf5e", LEAF_D = "#4f8f3e", CREAM = "#f6f1e6"
// each piece of gear as rects [x, y, w, h, colour] over a head that fills x 1-9, y 2-10 (y -1 is the top row)
const GEARS = {
  headphones: (g, d) => [[0, 4, 1, 3, g], [9, 4, 1, 3, g], [1, 1, 8, 1, g], [2, 0, 6, 1, g], [0, 5, 1, 1, d], [9, 5, 1, 1, d]],
  cap: (g, d) => [[2, 0, 6, 1, g], [1, 1, 8, 2, g], [5, 2, 5, 1, d], [4, 0, 2, 1, d]],
  beanie: (g, d) => [[3, -1, 4, 1, g], [2, 0, 6, 1, g], [1, 1, 8, 1, g], [1, 2, 8, 1, d], [4, -1, 2, 1, d]],
  bow: (g, d) => [[4, 0, 2, 2, g], [8, 0, 2, 2, g], [4, 1, 1, 1, d], [9, 1, 1, 1, d], [6, 0, 2, 2, CREAM]],
  antenna: (g) => [[4, -1, 2, 2, g], [4, 1, 2, 1, "#4b4a52"]],
  party: (g, d) => [[4, -1, 2, 1, CREAM], [4, 0, 2, 1, g], [3, 1, 4, 1, g], [4, 1, 2, 1, CREAM], [3, 1, 1, 1, d]],
  crown: () => [[2, 0, 1, 1, GOLD], [4, -1, 2, 2, GOLD], [7, 0, 1, 1, GOLD], [2, 1, 6, 1, GOLD_D], [4, 1, 2, 1, "#e0402a"]],
  sprout: () => [[4, 0, 1, 2, LEAF_D], [2, -1, 2, 1, LEAF], [3, 0, 1, 1, LEAF], [5, -1, 2, 1, LEAF], [5, 0, 1, 1, LEAF_D]],
  none: () => [],
}
// each face's eyes, on the screen at x 2-8, y 4-8
const E = CREAM, H = "#ff8597"
const FACES = {
  classic: [[3, 5, 1, 2, E], [6, 5, 1, 2, E]],
  dots: [[3, 6, 1, 1, E], [6, 6, 1, 1, E]],
  round: [[2, 5, 2, 2, E], [6, 5, 2, 2, E]],
  arcs: [[2, 6, 1, 1, E], [3, 5, 1, 1, E], [4, 6, 1, 1, E], [5, 6, 1, 1, E], [6, 5, 1, 1, E], [7, 6, 1, 1, E]],
  sleepy: [[2, 6, 2, 1, E], [6, 6, 2, 1, E]],
  sparkle: [[3, 5, 1, 3, E], [2, 6, 3, 1, E], [6, 5, 1, 3, E], [5, 6, 3, 1, E]],
  hearts: [[2, 5, 1, 1, H], [4, 5, 1, 1, H], [2, 6, 3, 1, H], [3, 7, 1, 1, H], [5, 5, 1, 1, H], [7, 5, 1, 1, H], [5, 6, 3, 1, H], [6, 7, 1, 1, H]],
  visor: [[2, 6, 6, 1, E]],
}
const memo = new Map()

/** a CSS url() of the icon; `colour` ([body, gear, gear shade]) paints it outside the finishes (the dashboard's one bot) */
export function head({ finish = "graphite", gear = "headphones", face = "classic", colour = null } = {}) {
  const key = `${finish}.${gear}.${face}.${colour ?? ""}`
  if (memo.has(key)) return memo.get(key)
  const f = colour ? { swatch: colour[0], gear: [null, colour[1], colour[2]] } : FINISHES[finish] ?? FINISHES.graphite
  const rects = [[1, 2, 8, 8, f.swatch], [2, 4, 6, 4, "#17181c"], ...(FACES[face] ?? FACES.classic), ...(GEARS[gear] ?? GEARS.none)(f.gear[1], f.gear[2])]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1 10 12" shape-rendering="crispEdges">${rects.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join("")}</svg>`
  const url = `url('data:image/svg+xml,${encodeURIComponent(svg)}')`
  memo.set(key, url)
  return url
}
