# 정원·조경 지도 (Garden Map) — Next.js 프로덕션 앱

magazinegreen.co.kr(Webflow) 배포본과 동일한 백엔드(Cloudflare Worker + Supabase)를 그대로 사용하는
Next.js 14 / TypeScript / Tailwind / Zustand / TanStack Query / Framer Motion 기반 지도 앱입니다.

## 로컬 실행

```bash
npm install
npm run dev
```

http://localhost:3000 에서 확인.

## Vercel 배포 (3분) — ⚠️ 낡은 절차(12-10 이후 쓰지 않음)

> 12-10부터 라이브 지도는 서울 서버 `https://map.magazinegreen.co.kr` 에서 돈다(웹플로 /garden-map iframe). Vercel `garden-map-app` 은 환경변수 0개로 라이브와 무관하다(12-23 확인). 배포는 오류 점검 세션이 서울 서버에서 한다. `NEXT_PUBLIC_*` 는 빌드 때 들어가므로 서울 서버 빌드 환경에 넣는다. 네이버 콘솔 Maps 앱(garden-map-test) Web 서비스 URL에는 `https://map.magazinegreen.co.kr` 가 등록돼 있다(12-23 확인). 아래는 기록용.


1. 이 폴더를 GitHub 저장소로 올립니다.
   ```bash
   git init
   git add .
   git commit -m "init"
   git remote add origin <새로 만든 깃허브 저장소 주소>
   git push -u origin main
   ```
2. https://vercel.com 에서 "Add New... → Project" → 방금 올린 저장소 선택 → Import.
3. 프레임워크는 Next.js로 자동 감지됩니다. 별도 환경변수 설정 없이 바로 "Deploy" 누르면 됩니다
   (API 키들은 코드에 이미 포함되어 있음 — 기존 Webflow 배포본과 동일한 방식).
4. 배포가 끝나면 `https://프로젝트명.vercel.app` 같은 주소가 생깁니다.

## 네이버 리뉴얼(feat/naver-map-renewal) 라이브 전 점검
- 먼저 웹플로 방침 시행 배너(12-26, 디자인 진단 발행)가 라이브인지 확인 → 그다음 [배포 예고] → 5분 → 대표 「예」. 네이버 지도 라이브는 방침 시행(2026-12-26) 뒤, 지도 안내 한 줄(로고 옆) 포함.
- 서울 서버 빌드 환경변수: 네이버 키 2개(`NEXT_PUBLIC_NAVER_MAP_CLIENT_ID`, `NEXT_PUBLIC_NAVER_MAP_STYLE_ID`), `NEXT_PUBLIC_SHOW_PROJECTS=on`. `NEXT_PUBLIC_PARTNER_GUIDE_URL`·`NEXT_PUBLIC_OWNER_EDIT_OPEN`은 총괄·대표 결정 전까지 비움.
- 파트너(`partner`) 값은 03-15 판매 전엔 비어 있어야 한다. `TEMP MOCK`이 코드에 없는지 `grep -rn "TEMP MOCK" app components lib`.
- 총괄 대조(12-20): 광고 표기는 법무 최종본(efa3a50·d36b825 기준) 그대로 / 「사업자 확인」 배지는 화면에서 뺌(대표 12-21) / 「내 주변」은 11km 격자 bbox만 서버로, 공원 거리는 브라우저 안에서 계산, 마지막 본 곳(gm-last-view)은 localStorage에만.
- 채널그린 제외(법무 12-20): `lib/types.ts` 의 `isSameOperator` 가 지금 대장의 채널그린 사업장을 모두 잡는지 확인. 주소 이전·지점으로 새 번호가 생겼으면 목록을 고친다(표시 없이 노출 금지).

## ⚠️ 배포 후 반드시 해야 할 것: 카카오 개발자 콘솔에 새 도메인 등록

카카오맵 JS SDK는 **등록된 도메인에서만** 동작합니다. 지금 쓰는 앱키(b6ccb52c66e30ecdb1b781cf75283988)는
magazinegreen.co.kr 용으로 등록되어 있어서, 그대로 두면 새 Vercel 주소에서는 지도가 "인증 실패"로 안 뜹니다.

1. https://developers.kakao.com → 내 애플리케이션 → 해당 앱 선택
2. 앱 설정 → 플랫폼 → Web 플랫폼에 새 Vercel 도메인 추가
   (예: `https://프로젝트명.vercel.app`, 커스텀 도메인을 쓸 거면 그 주소도 같이 추가)
3. 저장하면 몇 분 안에 적용됩니다.

## Webflow에 iframe으로 임베드하기

Webflow 페이지의 원하는 위치에 Embed 요소를 추가하고 아래 코드를 넣으면 됩니다.

```html
<iframe
  src="https://프로젝트명.vercel.app"
  style="width:100%; height:100vh; border:0;"
  loading="lazy"
></iframe>
```

## 아키텍처 메모

- **지도 렌더링**: Deck.gl 대신 카카오 네이티브 Marker + MarkerClusterer 사용
  (이유는 `components/MapCanvas.tsx` 상단 주석 참고 — 카카오맵은 Deck.gl이 필요로 하는 WebGL 훅을 공개하지 않음).
- **백엔드**: 새로 만들지 않고 기존 Cloudflare Worker(`nongsaro-proxy.chgreena.workers.dev`)와
  Supabase(`wxfvhsmelfffpxcktlnt.supabase.co`)를 그대로 재사용.
- **디자인 토큰**: `app/globals.css`에 딥 블루(#06107D)/네온 옐로우(#E1FC48) 컬러 시스템과
  마이크로 타이포그래피 스케일(`.tp-title`, `.tp-body`, `.tp-caption`, `.tp-cta`) 정의.
