import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // libSQL ships native/optional bindings — keep it out of the server bundle.
  serverExternalPackages: ["@libsql/client", "libsql"],
  eslint: { ignoreDuringBuilds: true },
  // Re-opening a screen you saw in the last 30 s is instant (no server round trip to the US and back).
  // Every save calls router.refresh() (src/lib/offline.ts → setAfterWrite), so a saved entry always shows.
  experimental: { staleTimes: { dynamic: 30, static: 180 } },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
