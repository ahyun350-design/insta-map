const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Isolate from a stray ~/package-lock.json that Next otherwise treats as workspace root.
  outputFileTracingRoot: path.join(__dirname),
  turbopack: {
    root: path.join(__dirname),
  },
  allowedDevOrigins: ['192.168.0.60'],
  async headers() {
    return [
      {
        source: '/map/glyphs/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
    ];
  },
  // App Router 클라이언트 라우터 캐시 — 뒤로가기 시 dynamic 세그먼트를 잠시 재사용
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
}
module.exports = nextConfig
