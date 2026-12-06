// raea-indexer: the cloud indexer as a Cloudflare Container (docs/libraries.feature LB6). raea-api binds its
// LibraryIndexer Durable Object (script_name = "raea-indexer") and sends each index job to one of a few of them by
// name; each wakes its container (Dockerfile, server.mjs) on the first request. Nothing outside raea-api reaches it:
// the Worker itself answers 404, so it holds no key and has no public endpoint to guard.
import { Container } from "@cloudflare/containers";

export class LibraryIndexer extends Container {
  defaultPort = 8080;
  /** a ceiling: the server exits a minute after its last job (server.mjs), which stops the container sooner */
  sleepAfter = "30m";
}

export default {
  async fetch(): Promise<Response> {
    return new Response("not found\n", { status: 404 });
  },
};
