import type { MetadataRoute } from "next";

// 12-25 홈 화면 앱(PWA, 대표 지시): 휴대폰 「홈 화면에 추가」로 앱처럼 깔린다. 오프라인·알림은 넣지 않았다.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "정원·조경 지도 | 매거진그린",
    short_name: "정원 지도",
    description: "조경회사·조경수/자재·공원/수목원을 지역과 검색어로 한 번에 찾는 지도",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F7F5F0",
    theme_color: "#F7F5F0",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
