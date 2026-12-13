// Bun's build defines process.env.NODE_ENV for the browser (build.ts, build-home.ts); ReUI's Kanban reads it for its
// development-only warnings
declare const process: { env: { NODE_ENV?: string } }
