import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  serverExternalPackages: ["@remotion/renderer", "@remotion/bundler"],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  // add_sound_effect reads the library's files on the server, so they ship with the MCP route.
  outputFileTracingIncludes: {
    "/api/mcp": ["./public/sfx/**/*"],
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
