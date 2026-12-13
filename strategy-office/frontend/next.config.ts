import type { NextConfig } from "next";

// API 서버(FastAPI) 주소. 같은 오리진으로 프록시해 세션 쿠키를 그대로 쓴다.
const API = process.env.SO_API_URL ?? "http://127.0.0.1:8810";

const nextConfig: NextConfig = {
  // 로그인 뒤에서 클라이언트가 API 를 직접 부르는 대시보드라 Cache Components/부분 프리페치 이점이 없고,
  // dev 에서 instant-navigation 검증 경고만 낸다 → 끔.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
};

export default nextConfig;
