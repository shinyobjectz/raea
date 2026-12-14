/** the route a request is, by its method and URL (match.js), or null */
export function routeOf<R extends readonly [string, string, ...unknown[]]>(routes: readonly R[], method: string | undefined, url: string): R | null
