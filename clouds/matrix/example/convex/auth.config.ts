import type { AuthConfig } from "convex/server";

export default {
  providers: [
    {
      type: "customJwt",
      issuer: process.env.SIGN_IN!,
      jwks: process.env.SIGN_IN_KEYS!,
      algorithm: "RS256",
    },
  ],
} satisfies AuthConfig;
