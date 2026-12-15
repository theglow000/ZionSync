export const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The commit this build came from, so an open tab can tell a newer
  // release is live and reload (src/lib/updateCheck.js). Not a secret.
  env: {
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || "",
  },
  // NOTE: MONGODB_URI must NOT be listed here. Next inlines `env` values into
  // any bundle that references them, so one client-side reference would ship
  // the Atlas credential to every visitor. Server code reads process.env
  // directly (see src/lib/mongodb.js).

  // No other site may show ZionSync inside a frame (clickjacking).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
