import type { NextConfig } from "next";

// Two build targets:
//   npm run build          -> standalone server (Docker image, `node server.js`)
//   npm run build:static   -> static site in out/ (GitHub Pages). NEXT_PUBLIC_BASE_PATH sets
//                             the sub-path, e.g. /nexus-agent for https://<user>.github.io/nexus-agent/
const isStatic = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = isStatic
  ? {
      output: "export",
      basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : { output: "standalone" };

export default nextConfig;
