import type { NextConfig } from "next";
import { version } from "./package.json";
const config: NextConfig = {
  devIndicators: false,
  // Settings show the version; it is written into the bundle when the app is built.
  env: { APP_VERSION: version },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};
export default config;
