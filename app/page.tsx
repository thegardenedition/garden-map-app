"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import MapCanvas from "@/components/MapCanvas";
import TopBar from "@/components/TopBar";
import FilterChips from "@/components/FilterChips";
import InstallHint from "@/components/InstallHint";
import BottomSheet from "@/components/BottomSheet";
import PlaceList from "@/components/PlaceList";
import PlaceCards from "@/components/PlaceCards";
import PlaceDetailSheet from "@/components/PlaceDetailSheet";
import Sidebar from "@/components/Sidebar";
import { InfoIcon } from "@/lib/icons";
import { useGardenMapStore } from "@/lib/store";
import {
  useBizSearch,
  useParkSearch,
  useNearbySearch,
  useBrowseSearch,
  VIEWPORT_MAX_LEVEL,
  type Viewport,
} from "@/lib/queries";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { fetchNaverHomepage, fetchTourIntro, haversineMeters } from "@/lib/api";
import type { Place } from "@/lib/types";
import { GROUP_LABEL, isSameOperator } from "@/lib/types";

/*
 * [위치 옵션 — 기본값을 쓰면 안 되는 이유]
 * getCurrentPosition 을 옵션 없이 부르면 브라우저 기본값이 적용된다.
 * - enableHighAccuracy: false → Wi-Fi·IP 기반 추정만 쓰고 GPS 를 켜지 않는다. 실내나
 *   데스크톱에서는 수백 m ~ 수 km 오차가 난다. 이 앱은 "반경 5km"를 다루므로 그 오차가
 *   결과를 통째로 바꾼다. 정확도가 떨어진다는 체감의 직접 원인이었다.
 * - timeout: 무한대 → 위치를 못 잡으면 로딩 표시가 영원히 돈다. 사용자는 앱이 멈춘 줄 안다.
 * - maximumAge: 0 → 버튼을 누를 때마다 매번 처음부터 다시 잡는다.
 */
const GEO_OPTS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 30000,
};

// 지도 중심이 기준점에서 이만큼 멀어져야 "이 근처에서 찾기" 버튼을 띄운다. 예전에는 손가락으로
// 살짝만 밀어도 버튼이 튀어나와 지도를 가렸다.
const PAN_THRESHOLD_M = 800;

// [플로팅 버튼 등장·퇴장 — 2026-09-19] "이 근처에서 찾기"·"지도만 보기" 대상 스택·"지도
// 탐색으로 ✕" 등은 전부 조건부 렌더라 예전엔 스냅 등장/소멸했다. 값(보여줄지 말지 판단하는
// 로직)은 그대로 두고, AnimatePresence로 감싸 페이드+살짝 이동만 얹는다.
const FLOAT_FADE_TRANSITION = { duration: 0.18 };

// 실패 이유마다 할 수 있는 일이 다르다. 예전에는 무엇이든 "위치 권한을 확인해주세요" 였는데,
// 실내에서 시간이 초과된 사람에게는 틀린 안내다.
// [정밀 위치가 안 잡힐 때 한 번 더 — 2026-10-21] GEO_OPTS 는 GPS 를 켜고 10초를 기다린다.
// 실내·아이폰에서는 그 안에 못 잡아 곧장 "시간 초과"로 끝나는 일이 잦았다(대표 "현위치가 잘
// 안 잡힌다"). 권한 거부가 아닌 실패라면 Wi-Fi·기지국 기반의 덜 정밀한 위치로 한 번만 다시
// 묻는다 — 반경 5km 검색에는 수백 m 오차여도 아무것도 안 보이는 것보다 낫다.
const GEO_FALLBACK_OPTS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 6000,
  maximumAge: 120000,
};

// [지도를 열 때 자동 위치 — 2027-01-02 대표 「스마트폰 로딩이 미친 속도로 늦어」] 자동 시작은 서버로 11km 칸만
// 보내므로 GPS 정밀도가 필요 없다. GEO_OPTS(GPS 10초)+재시도(6초)를 그대로 쓰면 휴대폰에서 최대 16초 뒤에야
// 화면이 「내 주변」으로 바뀌었다. 최근 위치나 Wi-Fi·기지국 위치로 곧바로 연다. ◎ 버튼은 그대로 정밀 위치.
const GEO_AUTO_OPTS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 5000,
  maximumAge: 600000,
};

function getPositionWithFallback(
  onOk: (pos: GeolocationPosition) => void,
  onErr: (err: GeolocationPositionError) => void
) {
  navigator.geolocation.getCurrentPosition(
    onOk,
    (err) => {
      if (err.code === err.PERMISSION_DENIED) return onErr(err);
      navigator.geolocation.getCurrentPosition(onOk, onErr, GEO_FALLBACK_OPTS);
    },
    GEO_OPTS
  );
}

// 권한 거부 안내는 다시 켜는 곳이 환경마다 달라서 나눈다. 카카오톡·네이버 등 앱 안 브라우저는
// 위치를 아예 막는 경우가 많아 바깥 브라우저로 여는 길을 알려 준다.
function permissionDeniedMessage(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua)) {
    return "앱 안에서 연 화면이라 위치를 쓸 수 없습니다. 오른쪽 위 메뉴에서 「다른 브라우저로 열기」를 눌러 주세요.";
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return "위치 권한이 꺼져 있습니다. 설정 > Safari > 위치에서 「허용」 또는 「묻기」로 바꿔 주세요.";
  }
  return "위치 권한이 꺼져 있습니다. 주소창의 자물쇠 아이콘에서 위치 권한을 허용해 주세요.";
}

// 위치를 찾는 동안 ◎ 자리에 도는 고리. 움직임 줄이기 설정에서는 돌지 않고 흐리게만 보인다.
function LocatingSpinner() {
  return (
    <span
      aria-hidden
      className="h-5 w-5 rounded-full border-2 border-current border-t-transparent opacity-80 motion-safe:animate-spin"
    />
  );
}

function geoErrorMessage(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return permissionDeniedMessage();
  }
  if (err.code === err.TIMEOUT) {
    return "위치를 잡는 데 시간이 오래 걸립니다. 실내라면 창가로 옮기거나 잠시 후 다시 시도해 주세요.";
  }
  return "위치를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.";
}

// 대표 12-27 「프로젝트 핀은 안 보이게」: 작품은 업체 상세 카드로만 보이고 지도에 따로 핀을 꽂지 않는다(매 렌더 새 배열을 만들지 않게 밖에 둔다).
const NO_PROJECT_PINS: never[] = [];

export default function Page() {
  const isDesktop = useIsDesktop();
  const queryClient = useQueryClient();
  /*
   * [모바일 홈 링크의 하이드레이션 문제]
   * 매거진그린 홈 링크를 상단 스택에 추가한 뒤로 콘솔에 React 하이드레이션 에러(#418)가
   * 뜨기 시작했다. 링크 자체는 정적이라 서버·클라이언트 출력이 다를 이유가 없어야 하는데,
   * useIsDesktop()이 useSyncExternalStore로 브라우저 값을 구독하는 구조라 첫 렌더 직후
   * 트리가 통째로 바뀌는 지점이고, 그 경계 바로 안쪽에 노드를 하나 더 얹은 것만으로 이미
   * 아슬아슬하던 하이드레이션 경계를 건드린 것으로 보인다. 원인을 한 줄로 못 박기보다,
   * 이 링크를 마운트된 뒤에만 그려서 첫 렌더(서버·클라이언트 공통)를 아예 건드리지 않게
   * 만드는 쪽이 확실하다 — 화면에는 마운트 직후 바로 나타나 체감 차이가 없다.
   */
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const region = useGardenMapStore((s) => s.region);
  const searchTerm = useGardenMapStore((s) => s.searchTerm);
  const setSearchTerm = useGardenMapStore((s) => s.setSearchTerm);
  const activeGroup = useGardenMapStore((s) => s.activeGroup);
  const setActiveGroup = useGardenMapStore((s) => s.setActiveGroup);
  const activeSub = useGardenMapStore((s) => s.activeSub);
  const selectedPlaceId = useGardenMapStore((s) => s.selectedPlaceId);
  const selectPlace = useGardenMapStore((s) => s.selectPlace);
  const sheetSnap = useGardenMapStore((s) => s.sheetSnap);
  const setSheetSnap = useGardenMapStore((s) => s.setSheetSnap);
  const resetStore = useGardenMapStore((s) => s.reset);

  const [submittedTerm, setSubmittedTerm] = useState("");
  const [nearbyCoords, setNearbyCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locateCoords, setLocateCoords] = useState<{ lat: number; lng: number } | null>(null);
  // 12-26: 한 번이라도 내 위치를 쓴 뒤엔 탐색 조회를 계속 11km 칸으로만 — 「내 주변」을 나오거나 초기화해도 지도가 아직 내 자리라 화면 범위가 곧 위치다(총괄 검토).
  const [gpsUsed, setGpsUsed] = useState(false);
  const [movedCoords, setMovedCoords] = useState<{ lat: number; lng: number } | null>(null);
  // [지도에서 보기 딥링크] project.magazinegreen.co.kr 상세 페이지의 "지도에서 보기"가
  // ?lat=..&lng=.. 로 이 앱을 연다. useSearchParams()는 Next.js가 정적 렌더링 시 이
  // 페이지 전체를 Suspense로 감싸길 요구하는데, 마운트 시 한 번만 읽으면 되는 이
  // 용도에는 window.location.search를 직접 읽는 쪽이 구조를 안 건드리고 더 간단하다.
  const [urlFocusCoords, setUrlFocusCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [focusTrigger, setFocusTrigger] = useState(0);

  // 값이 없거나 숫자로 못 읽으면 기존 기본 동작(전국 뷰) 그대로다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const lat = parseFloat(params.get("lat") ?? "");
    const lng = parseFloat(params.get("lng") ?? "");
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      setUrlFocusCoords({ lat, lng });
      return;
    }
    // 이미 위치를 허용한 사람만 바로 「내 주변」으로 연다(대표 12-24). 묻기·거부 상태면 허용 창을 띄우지 않는다.
    // 서버로는 handleNearby 경로대로 11km 칸(coarseNearbyBbox)만 간다.
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((st) => {
        if (st.state === "granted") handleNearby(true);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [locating, setLocating] = useState(false);
  // [검색 자동완성 드롭다운이 열려 있는 동안 상단 스택을 바텀시트 위로]
  // 상단 스택(topStackRef가 감싸는 검색바+필터) 전체가 z-mobile-topstack(20)인 하나의
  // positioned 컨테이너다. 바텀시트는 z-bottom-sheet(40) — 자식인 드롭다운의 z-index를
  // 아무리 올려도 부모 stacking context가 20에 갇혀 있어 시트보다 항상 아래에 그려진다.
  // 드롭다운이 열려 있을 때만 컨테이너 z-index를 --z-search-suggest(42)로 올리고,
  // 닫히면 원래 값으로 되돌려 다른 레이어링(예: 필터 팝오버)에 영향이 없게 한다.
  const [searchSuggestOpen, setSearchSuggestOpen] = useState(false);
  // [지도만 보기] 검색·필터가 끝난 뒤에도 상단 스택이 계속 지도 위 공간을 차지해 답답하다는
  // 피드백을 받았다. 상단 스택 전체(배지·검색바·칩)를 잠깐 걷어내는 토글이다. 상태는 그대로
  // 두고 화면에서만 숨기므로, 다시 누르면 검색어·필터가 그대로 남아 있다.
  const [mapUiHidden, setMapUiHidden] = useState(false);
  // [검색 중엔 필터 칩을 접어 둔다] 탐색(browse) 모드에서는 칩이 곧 주된 조작 수단이라 항상
  // 펼쳐 두지만, 검색·내 주변 모드로 들어가면 이미 결과가 있는 상태라 칩을 다시 만질 일이
  // 적다. 모드가 바뀌는 순간에만 자동으로 접고 펴며, 그 안에서는 사용자가 직접 눌러
  // 펼치고 접을 수 있다(기능은 그대로 두고 기본 노출만 줄인다).
  /*
   * [시트가 상단 스택을 덮지 않게]
   * full(90%)로 올리면 시트 윗선이 화면 위 81px 까지 온다. 검색바·필터 칩은 그보다 아래에
   * 있으므로 칩이 통째로 가려졌다 — 필터를 바꾸려면 시트를 도로 내려야 했다. 스택 높이는
   * 소분류 칩이나 홈 링크 때문에 늘었다 줄었다 하므로 상수로 못 박을 수 없다. 실제로 재서
   * 그 아래까지만 올라오게 한다. 못 재면 0 이라 예전과 같이 동작한다.
   */
  const topStackRef = useRef<HTMLDivElement | null>(null);
  const [sheetMinTop, setSheetMinTop] = useState(0);
  // 위치 정확도(m). 브라우저가 알려주는 값으로, 지도 줌과 오차 원을 정하는 데 쓴다.
  const [locateAccuracy, setLocateAccuracy] = useState<number | null>(null);
  // 지도가 멈출 때마다(idle) MapCanvas가 알려주는 현재 화면 영역. 탐색 모드의 조회 범위가 된다.
  const [viewport, setViewport] = useState<Viewport | null>(null);

  // [세 가지 모드는 배타적이다]
  // - 검색: 검색어가 있을 때. 카카오/네이버/자체DB를 합쳐 조회한다.
  // - 내 주변: 위치를 잡았을 때. 반경 5km를 거리순으로.
  // - 탐색: 위 둘 다 아닐 때의 기본값. 지도가 보여주는 것을 그대로 조회한다.
  // 셋이 동시에 켜지면 같은 화면에 두 소스가 겹쳐 중복 마커가 생기므로 반드시 하나만 쓴다.
  const isNearbyMode = Boolean(nearbyCoords) && !submittedTerm;
  const isSearchMode = submittedTerm.length > 0;
  const isBrowseMode = !isNearbyMode && !isSearchMode;
  // 아래 카드(가로 넘기기)가 떠 있는가, 그리고 지금 보고 있는 카드의 곳.
  const [cardPlaceId, setCardPlaceId] = useState<string | null>(null);

  /*
   * [탐색 모드에서는 재검색 버튼을 숨긴다]
   * 탐색 모드는 지도가 멈출 때마다(idle) 화면 영역을 스스로 다시 조회한다. 그 위에 재검색
   * 버튼을 띄우면 두 가지가 어긋난다. 첫째, 이미 갱신된 결과를 두고 "재검색"을 권하니 안내가
   * 거짓이다. 둘째, 버튼을 누르면 화면 전체가 아니라 중심 반경 5km 로 좁혀지므로 결과가
   * 오히려 줄어든다. 사용자는 새로고침을 기대하고 눌렀다가 목록이 짧아지는 걸 본다.
   * 지도가 스스로 갱신하지 않는 검색·내 주변 모드에서만 띄운다.
   */
  const showResearchHere = Boolean(movedCoords) && !isBrowseMode;

  // 모드가 바뀌는 순간에만 칩을 자동으로 접고 편다 — 그 안에서 사용자가 직접 편 상태는
  // 같은 모드에 머무는 동안 건드리지 않는다.

  useEffect(() => {
    const measure = () => {
      const el = topStackRef.current;
      if (el) setSheetMinTop(Math.round(el.getBoundingClientRect().bottom) + 8);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
    // mounted: 홈 링크가 마운트된 다음 순간(아래) 스택 높이가 늘어나므로, 그때 한 번 더
    // 재보지 않으면 시트 윗선이 링크와 겹친다. mapUiHidden·filtersCollapsed 도 스택 높이를
    // 바꾸므로 같이 넣는다.
  }, [showResearchHere, activeGroup, activeSub, mounted, mapUiHidden]);

  const bizQuery = useBizSearch(region, submittedTerm);
  const parkQuery = useParkSearch(submittedTerm);
  const nearbyQuery = useNearbySearch(nearbyCoords, activeGroup);
  const browseQuery = useBrowseSearch(region, activeGroup, activeSub, viewport, isBrowseMode, gpsUsed);

  const rawPlaces = useMemo(() => {
    if (isNearbyMode) return nearbyQuery.data?.places ?? [];
    if (isBrowseMode) return browseQuery.data ?? [];
    return [...(bizQuery.data ?? []), ...(parkQuery.data ?? [])];
  }, [isNearbyMode, isBrowseMode, nearbyQuery.data, browseQuery.data, bizQuery.data, parkQuery.data]);

  // [체감 속도] 로딩 표시는 빠른 조경회사/자재 쿼리 기준으로만 판단한다. 공원 데이터는 뒤에서
  // 채워지며, 다 로드되기를 기다리지 않고 화면을 먼저 보여준다.
  // [진짜 첫 로딩 vs 갱신 중인지] isLoading은 데이터가 아예 없을 때만 true다(placeholderData
  // 덕분에 재검색·필터 전환 중엔 이미 "이전 결과"가 있어 false) — 목록을 빈 안내문으로
  // 되돌릴지 판단하는 데 쓴다. 아래 isFetchingResults는 갱신 중이면 언제나 true라 "검색
  // 중…" 문구 전용이다. 이 둘을 하나로 합치면(예전 버전) 재검색 순간 목록이 이전 결과 대신
  // "검색어를 입력해주세요" 빈 안내문으로 바뀌어 버린다 — placeholderData로 막은 깜빡임이
  // 다른 모습으로 되돌아오는 것이다.
  const isLoading = isNearbyMode
    ? nearbyQuery.isLoading
    : isBrowseMode
    ? browseQuery.isLoading
    : bizQuery.isLoading;
  /*
   * [재검색 중임을 알려야 한다]
   * 검색·내 주변 쿼리에 placeholderData를 넣은 뒤로 isLoading(=isPending && isFetching)은
   * 첫 조회에서만 true다. 두 번째 검색부터는 상태가 이미 "success"(이전 결과를 placeholder로
   * 보여주는 중)라 isPending이 꺼져 있어, isLoading만 보면 새 결과가 오는 동안에도 "검색
   * 중…" 표시 없이 이전 건수만 그대로 보여준다. 재검색 버튼을 눌렀는데 아무 반응이 없어
   * 보이면 사용자는 "안 눌렸나?" 하고 다시 누른다. 탐색(지도 팬)은 원래도 이랬고 지도 자체가
   * 움직이니 괜찮지만, 검색·내 주변은 버튼을 누르는 명시적 동작이라 isFetching으로 갱신
   * 중임을 계속 알려준다.
   */
  const isFetchingResults = isNearbyMode
    ? nearbyQuery.isFetching
    : isBrowseMode
    ? browseQuery.isLoading
    : bizQuery.isFetching;
  // [12-20 지도 개선] 지도를 옮겨 다시 불러오는 동안(이전 결과는 그대로 보이는 중)에도 「불러오는 중」을 알린다.
  const mapBusy = isNearbyMode ? nearbyQuery.isFetching : isBrowseMode ? browseQuery.isFetching : bizQuery.isFetching;
  const loadBar = mapBusy ? <div aria-hidden="true" className="gm-loadbar pointer-events-none absolute inset-x-0 h-0.5 overflow-hidden" /> : null;

  const places: Place[] = useMemo(() => {
    // [법무·대표 12-20] 채널그린은 매거진그린과 같은 사업자 — 「같은 운영사」 표시 없이는 낼 수 없고 대표가 표시를 원치 않아 목록·핀·검색에서 뺀다.
    const list = (rawPlaces ?? []).filter((p) => !isSameOperator(p));
    if (!activeGroup) return list;
    return list.filter((p) => p.categoryDepth1 === activeGroup && (!activeSub || p.categoryDepth2 === activeSub));
  }, [rawPlaces, activeGroup, activeSub]);

  const selectedPlace = places.find((p) => p.placeId === selectedPlaceId) ?? null;
  // 이제 지도를 보고 있는 것만으로도 데이터가 흐르므로(탐색 모드) 항상 "조회한 상태"다.
  // "검색어를 입력해주세요" 빈 화면은 더 이상 기본값이 아니다.
  const hasSearched = isNearbyMode || isSearchMode || isBrowseMode;
  const cardsShown = !isDesktop && (selectedPlaceId ? "peek" : sheetSnap) === "peek" && hasSearched && !isLoading && places.length > 0;
  const canReset = isNearbyMode || isSearchMode || Boolean(activeGroup) || searchTerm.length > 0;

  // [초기화] 스토어에 reset()이 있었지만 어떤 컴포넌트도 호출하지 않는 죽은 코드였다. 그래서
  // 한번 검색하거나 "내 주변"에 들어가면 브라우저 새로고침 말고는 처음 상태로 돌아갈 방법이
  // 없었다. 스토어 상태(지역/검색어/필터/선택)와 이 컴포넌트의 지역 상태(제출된 검색어,
  // 좌표들)를 한꺼번에 되돌린다 — 둘 중 하나만 지우면 유령 상태가 남는다.
  /*
   * [모드에서 빠져나오는 길]
   * 검색·내 주변에 한번 들어가면 나오는 길이 "초기화" 하나뿐이었다. 그런데 초기화는
   * 카테고리 필터와 지역까지 전부 되돌리므로, "검색만 그만두고 지금 필터 그대로 지도를
   * 둘러보고 싶다"는 흔한 요구를 들어줄 방법이 없었다. 특히 내 주변은 한번 찍으면 지도를
   * 옮겨도 그 자리 결과에 묶여 있어서 갇힌 느낌을 준다.
   * 이 핸들러는 모드만 벗기고 필터·지역은 그대로 둔다.
   */
  const exitToBrowse = useCallback(() => {
    setSubmittedTerm("");
    setSearchTerm("");
    setNearbyCoords(null);
    setMovedCoords(null);
  }, [setSearchTerm]);

  const handleReset = useCallback(() => {
    resetStore();
    setSubmittedTerm("");
    setNearbyCoords(null);
    setLocateCoords(null);
    setMovedCoords(null);
    setFocusTrigger((t) => t + 1);
  }, [resetStore]);

  const addRecentSearch = useGardenMapStore((s) => s.addRecentSearch);

  // [자동완성 클릭 경쟁 방지] 자동완성 항목을 고르면 setSearchTerm(term) 직후 곧바로
  // onSubmit()을 호출하는데, 이 함수가 클로저로 캡처한 searchTerm은 아직 리렌더 전이라
  // "이전" 값이다(zustand set()은 store를 즉시 바꾸지만 이 컴포넌트의 리렌더는 다음
  // 사이클에 일어남). overrideTerm을 받아 그 값을 우선하면 이 경쟁을 피할 수 있다.
  function runSearch(overrideTerm?: string) {
    const term = (overrideTerm ?? searchTerm).trim();
    userActedRef.current = true;
    setNearbyCoords(null);
    setLocateCoords(null);
    setMovedCoords(null);
    setSubmittedTerm(term);
    setFocusTrigger((t) => t + 1);
    setSheetSnap("peek");
    if (term) addRecentSearch(term);
  }

  // 자동 시작 위치를 기다리는 동안 사람이 검색·◎를 먼저 했으면 결과를 덮지 않는다.
  const userActedRef = useRef(false);

  // silent: 지도를 열 때 자동으로 부른 경우. 버튼 클릭 이벤트가 들어와도 true 로 읽히지 않게 === true 로만 본다.
  function handleNearby(silent?: unknown) {
    const auto = silent === true;
    if (!auto) userActedRef.current = true;
    if (!navigator.geolocation) {
      alert("위치 확인이 지원되지 않는 브라우저입니다.");
      return;
    }
    setLocating(true);
    const locate = auto
      ? (ok: PositionCallback, fail: PositionErrorCallback) =>
          navigator.geolocation.getCurrentPosition(ok, fail, GEO_AUTO_OPTS)
      : getPositionWithFallback;
    locate(
      (pos) => {
        setLocating(false);
        if (auto && userActedRef.current) return;
        setSubmittedTerm("");
        setLocateCoords(null);
        setMovedCoords(null);
        setGpsUsed(true);
        setLocateAccuracy(pos.coords.accuracy ?? null);
        setNearbyCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setFocusTrigger((t) => t + 1);
        setSheetSnap("peek");
      },
      (err) => {
        setLocating(false);
        if (!auto) alert(geoErrorMessage(err));
      }
    );
  }

  function handleLocateOnly() {
    if (!navigator.geolocation) return;
    userActedRef.current = true;
    // 예전엔 찾는 동안(최대 10초) 버튼에 아무 변화가 없어 눌린 건지조차 알 수 없었다.
    setLocating(true);
    getPositionWithFallback(
      (pos) => {
        setLocating(false);
        setGpsUsed(true);
        setLocateAccuracy(pos.coords.accuracy ?? null);
        setLocateCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setFocusTrigger((t) => t + 1);
      },
      // 예전에는 실패 콜백이 아예 없어서, 권한이 꺼져 있으면 버튼을 눌러도 아무 일도
      // 일어나지 않았다. 사용자는 버튼이 고장난 줄 안다.
      (err) => {
        setLocating(false);
        alert(geoErrorMessage(err));
      }
    );
  }

  /*
   * [지도를 손으로 옮겼을 때]
   * 예전에는 dragend 마다 무조건 재검색 버튼을 띄웠다. 손가락으로 살짝만 밀어도 버튼이
   * 튀어나와서 지도를 가렸다. 기준점에서 충분히 멀어졌을 때만 띄운다.
   */
  const handleUserPan = useCallback(
    (center: { lat: number; lng: number }) => {
      const from = nearbyCoords ?? locateCoords ?? movedCoords;
      if (from && haversineMeters(from.lat, from.lng, center.lat, center.lng) < PAN_THRESHOLD_M) return;
      setMovedCoords(center);
    },
    [nearbyCoords, locateCoords, movedCoords]
  );

  // ["현 위치에서 재검색"] 사용자가 지도를 손으로 끌어서 다른 지역을 보고 있을 때, 그 화면
  // 중심 좌표를 기준으로 반경 검색을 다시 돌린다. GPS 권한이 필요 없어서 handleNearby보다
  // 훨씬 빠르고, 사용자가 "지금 화면에 보이는 이 동네"를 검색하고 싶어할 때 정확히 맞는다.
  const handleResearchHere = useCallback(() => {
    if (!movedCoords) return;
    setSubmittedTerm("");
    setLocateCoords(null);
    setNearbyCoords(movedCoords);
    setMovedCoords(null);
    setFocusTrigger((t) => t + 1);
    setSheetSnap("peek");
  }, [movedCoords, setSheetSnap]);

  // [예측 프리패칭] 마커/리스트 항목을 탭한 순간 상세 패널이 열리기 전에 TanStack Query 캐시를 미리 채운다.
  const onPrefetchPlace = useCallback(
    (place: Place) => {
      if (place.source === "tourapi") {
        queryClient.prefetchQuery({
          queryKey: ["tourIntro", place.placeId],
          queryFn: () => fetchTourIntro(place.placeId.replace("tour-", "")),
          staleTime: 5 * 60_000,
        });
        // [간단 핀] 사람이 직접 등록한 장소라 네이버에서 홈페이지를 찾아 줄 대상이 아니다.
        // 이 가지를 빼면 커스텀 핀을 열 때마다 의미 없는 네이버 검색 쿼터가 소모된다.
      } else if (place.source !== "custom" && !place.homepageDirect) {
        queryClient.prefetchQuery({
          queryKey: ["naverHomepage", place.placeId],
          queryFn: () => fetchNaverHomepage(place.placeName, region),
          staleTime: 5 * 60_000,
        });
      }
    },
    [queryClient, region]
  );

  function handleSelect(p: Place) {
    selectPlace(p.placeId);
    onPrefetchPlace(p);
  }

  const activeGroupLabel = activeGroup ? GROUP_LABEL[activeGroup] : null;
  const isViewportScope = isBrowseMode && Boolean(viewport) && (viewport as Viewport).level <= VIEWPORT_MAX_LEVEL;
  // 반경은 결과에 맞춰 달라지므로(조밀한 곳은 2km, 한적한 곳은 20km) 실제로 쓴 값을 밝힌다.
  // 적게 나왔을 때 그게 고장이 아니라 "그 반경 안에 정말 없다"는 뜻임을 알 수 있어야 한다.
  const nearbyRadiusKm = nearbyQuery.data ? Math.round(nearbyQuery.data.radiusM / 1000) : null;
  /*
   * [지금 어느 모드인지 이름을 붙인다]
   * 세 모드는 배타적이고 결과가 오는 곳이 서로 다른데, 화면에는 범위만 적혀 있어서 지금
   * 무엇을 보고 있는지 알기 어려웠다. "지금 보이는 지도 영역"과 "내 위치 · 반경 2km"가
   * 어떻게 다른지는 코드를 봐야 알 수 있다. 모드 이름을 앞에 세운다.
   */
  // 12-20 점검: 「지도 탐색 · 지금 보이는 영역」 같은 내부 말 대신 사용자가 쓰는 말로, 짧게.
  const statusLabel = isNearbyMode
    ? nearbyRadiusKm
      ? `내 주변 ${nearbyRadiusKm}km`
      : "내 주변 찾는 중"
    : isSearchMode
    ? `「${submittedTerm}」 · ${region}`
    : isViewportScope
    ? "이 지도 안"
    : `${region} · 확대하면 모두 보여요`;
  const exitLabel = isNearbyMode ? "내 주변 끄기 ✕" : "검색 지우기 ✕";
  const clearGroup = activeGroup ? () => setActiveGroup(null) : undefined;
  // 4. 카드 넘기기: 탐색 중엔 지도를 옮기지 않으므로(옮기면 목록이 다시 불려 온다) 화면 가운데에
  //    가까운 곳부터 카드로 세운다 — 첫 카드의 핀이 화면 가장자리에 걸려 잘리지 않게.
  // 12-26 대표 「핀 깜박」: 지도를 조금만 끌어도 전부 다시 세워 카드 순서가 뒤집혔다. 화면 안쪽에 남은 곳은 앞 순서 그대로, 새로 들어오거나 가장자리로 밀린 곳만 가운데 가까운 순으로 뒤에 붙인다.
  const cardOrderRef = useRef<string[]>([]);
  const cardPlaces = useMemo(() => {
    if (!isBrowseMode || !viewport) {
      cardOrderRef.current = [];
      return places;
    }
    const [w, s, e, n] = viewport.bbox;
    const cy = (s + n) / 2;
    const cx = (w + e) / 2;
    const d = (p: Place) => haversineMeters(cy, cx, p.coordinates[1], p.coordinates[0]);
    // 화면 가장자리(사방 15%)에 걸린 곳은 순서를 놓아 준다 — 첫 카드의 강조 핀이 끝에 반쯤 잘리지 않게(총괄 검토).
    const mx = (e - w) * 0.15;
    const my = (n - s) * 0.15;
    const inner = (p: Place) => p.coordinates[0] > w + mx && p.coordinates[0] < e - mx && p.coordinates[1] > s + my && p.coordinates[1] < n - my;
    const byId = new Map(places.map((p) => [p.placeId, p]));
    const kept = cardOrderRef.current.flatMap((id) => byId.get(id) ?? []).filter(inner);
    const keptIds = new Set(kept.map((p) => p.placeId));
    const out = [...kept, ...places.filter((p) => !keptIds.has(p.placeId)).sort((a, b) => d(a) - d(b))];
    cardOrderRef.current = out.map((p) => p.placeId);
    return out;
  }, [places, isBrowseMode, viewport]);

  // 12-26 대표 「핀에 숫자 정신없다」: 핀·카드·목록의 01~10 번호를 뺐다. 지금 카드의 핀만 따로 강조된다(previewPlaceId).

  const mapCanvas = (
    <MapCanvas
      places={places}
      selectedPlaceId={selectedPlaceId}
      previewPlaceId={cardsShown ? cardPlaceId : null}
      previewPan={!isBrowseMode}
      onSelectPlace={selectPlace}
      onPrefetchPlace={onPrefetchPlace}
      focusTrigger={focusTrigger}
      focusCoords={nearbyCoords ?? locateCoords}
      topInset={isDesktop ? 8 : sheetMinTop || 8}
      urlFocus={urlFocusCoords}
      focusAccuracy={locateAccuracy}
      focusRadius={isNearbyMode ? (nearbyQuery.data?.radiusM ?? null) : null}
      isDesktop={isDesktop}
      projectPins={NO_PROJECT_PINS}
      onUserPan={handleUserPan}
      onViewportChange={setViewport}
    />
  );

  if (isDesktop) {
    // [데스크탑] 고정 사이드바 + 지도. 시트를 접었다 펴는 동작이 필요 없어 항상 전체 리스트가 보인다.
    return (
      <div className="relative flex h-[100dvh] w-full overflow-hidden bg-[var(--color-paper)]">
        <Sidebar
          onSubmit={runSearch}
          onNearby={handleNearby}
          locating={locating}
          places={cardPlaces}
          hasSearched={hasSearched}
          isLoading={isLoading}
          isFetching={isFetchingResults}
          activeGroupLabel={activeGroupLabel}
          selectedPlace={selectedPlace}
          region={region}
          onSelectPlace={handleSelect}
          onClosePlace={() => selectPlace(null)}
          statusLabel={statusLabel}
          onExitMode={isBrowseMode ? undefined : exitToBrowse}
          onReset={handleReset}
          canReset={canReset}
          onClearGroup={clearGroup}
          exitLabel={exitLabel}
          emptyTerm={isSearchMode ? submittedTerm : undefined}
        />
        <div className="relative h-full flex-1">
          {mapCanvas}
          {loadBar && <div className="absolute inset-x-0 top-0 z-10">{loadBar}</div>}
          <AnimatePresence>
            {showResearchHere && (
              <motion.div
                key="research-here-desktop"
                className="absolute left-1/2 top-4 z-[var(--z-desktop-float-actions)]"
                style={{ x: "-50%" }}
                initial={{ opacity: 0, y: -8, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.9 }}
                transition={FLOAT_FADE_TRANSITION}
              >
                <button
                  onClick={handleResearchHere}
                  className="bg-[var(--fg)] px-4 py-2.5 text-[14px] font-semibold text-[var(--color-paper)] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.3)]"
                >
                  ⟳ 이 근처에서 찾기
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <button
            onClick={handleLocateOnly}
            disabled={locating}
            aria-busy={locating}
            aria-label={locating ? "현재 위치 찾는 중" : "현재 위치"}
            className="absolute bottom-6 right-6 z-[var(--z-desktop-float-actions)] flex h-12 w-12 items-center justify-center border border-[var(--fg)] bg-[var(--color-paper)] text-[var(--fg)] shadow-[0_6px_16px_-8px_rgba(0,0,0,0.2)]"
          >
            {locating ? <LocatingSpinner /> : <InfoIcon name="locate" size={20} />}
          </button>
        </div>
      </div>
    );
  }

  // [모바일] 지도를 전체 화면으로 쓰고, 검색/필터는 지도 위 플로팅 상단바, 결과는 하단 드래그 시트.
  return (
    <div className="relative mx-auto h-[100dvh] w-full overflow-hidden bg-[var(--color-paper)]">
      {/* 12-20: 지도 아래 끝을 목록 시트 peek(30%) 위에 맞춘다. isolate 로 네이버 로고·축척(z100)이 시트·카드 위로 새어 나오지 않게 가둔다. */}
      <div className="absolute inset-x-0 top-0 bottom-[min(30dvh,280px)] isolate">{mapCanvas}</div>

      {/* [빈 곳으로는 지도를 만질 수 있어야 한다]
          이 상자는 배지·검색바·칩을 세로로 쌓는 껍데기인데, 눈에는 안 보여도 x 12~381,
          y 12~150 의 직사각형 전체가 터치를 가로챘다. 배지 오른쪽 빈자리도, 검색바와 칩
          사이 8px 틈도 전부 그렇다. 그래서 화면 위 138px 띠에서는 지도를 끌 수도, 그 자리
          마커를 누를 수도 없었다 — 지도는 보이는데 반응하지 않으니 고장으로 느껴진다.
          껍데기는 터치를 흘려보내고, 실제 조작이 필요한 자식만 받는다. */}
      <div
        ref={topStackRef}
        data-gm-map-top
        className={`pointer-events-none absolute inset-x-0 top-0 ${
          searchSuggestOpen ? "z-[var(--z-search-suggest)]" : "z-[var(--z-mobile-topstack)]"
        }`}
      >
        {loadBar && <div className="absolute inset-x-0 top-full">{loadBar}</div>}
        <AnimatePresence>
          {!mapUiHidden && (
          <motion.div
            key="topstack-content"
            className="flex flex-col"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={FLOAT_FADE_TRANSITION}
          >
            {/* 데스크탑 사이드바에는 브랜드 배지가 있지만 모바일 상단바에는 아예 없었다 —
                지도를 iframe 밖에서 직접 열거나 북마크한 사람은 매거진그린으로 돌아갈 길이
                없었다. 검색창 위에 작은 링크 하나만 얹는다(기존 플로팅 레이아웃 그대로,
                검색 기능을 가리지 않는다).
                target="_top": 이 앱은 magazinegreen.co.kr/garden-map 에서 iframe 으로도
                열린다. target 없이 두면 iframe 안에서 다시 홈페이지를 여는 꼴이 되어 액자
                속 액자처럼 보인다. _top 은 iframe 이 아닐 때는 그냥 현재 창 이동과 같다.
                mounted 로 감싼 이유는 위 [모바일 홈 링크의 하이드레이션 문제] 참고. */}
            <div className="pointer-events-auto">
              <TopBar
                onSubmit={runSearch}
                onSuggestOpenChange={setSearchSuggestOpen}
                listOpen={sheetSnap === "full"}
                onOpenList={() => setSheetSnap(sheetSnap === "full" ? "peek" : "full")}
                clearLabel={isSearchMode ? "검색 지우기" : isNearbyMode ? "내 주변 끄기" : undefined}
                onClear={exitToBrowse}
              />
            </div>
            {/* [검색 중엔 칩을 접어 둔다] 탐색 모드에서만 칩을 곧바로 펼쳐 보여주고, 검색·내
                주변 모드에서는 작은 토글로 접어서 지도 볼 공간을 늘린다. 눌러서 펼치면 필터
                기능은 그대로 다 쓸 수 있다 — 숨기는 건 기본 노출뿐이다. */}
            {/* 12-20 점검 5: 검색하면 탭이 「필터 ▾」로 바뀌던 것 — 같은 기능이 두 모양이라 탭 하나로 둔다. */}
            <div className="pointer-events-auto">
              <FilterChips onReset={handleReset} canReset={canReset} variant="popover" />
            </div>
            <div className="pointer-events-auto">
              <InstallHint />
            </div>
          </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* [지도만 보기] 검색어·필터는 그대로 두고 상단 스택만 잠깐 걷어낸다. 스택이 사라지든
          말든 항상 같은 자리에 있어야 다시 켜는 길을 잃지 않는다 — topStackRef 바깥의
          독립된 버튼이라 mapUiHidden 이 꺼도 이 버튼만은 계속 보인다. */}

      {/* [재검색은 스택 밖에 띄운다] 예전에는 이 버튼이 상단 스택 안에 있어서, 뜰 때마다 스택이
          한 줄 길어지고 그만큼 지도가 좁아졌다. 홈 링크까지 들어와 스택이 더 길어졌으니 더욱
          그렇다. 지도 위에 겹쳐 띄우면 스택 높이가 변하지 않는다. 데스크톱도 같은 방식이다.
          지도만 보기 중에는 걷어낸 UI를 다시 지도 위에 끌어오는 셈이라 함께 숨긴다. */}
      {/* [두 버튼을 한 줄에 나란히 — 2026-09-11]
          "이 근처에서 찾기"(가운데)와 "지도 탐색으로 ✕"(오른쪽)가 같은 top 에 따로 놓여 있었다.
          내 주변 모드에서 지도를 끌면 둘이 동시에 뜨는데, 360px 폰에서 실측하니 x 115~245 와
          243~348 로 2px 겹쳤고 320px 에서는 크게 겹친다. 한 줄 flex 로 묶어 간격을 보장하고,
          좁으면 줄바꿈되게 한다. 껍데기는 터치를 흘려보내고 버튼만 받는다(상단 스택과 같은 이유). */}
      <AnimatePresence>
        {!mapUiHidden && showResearchHere && (
          <motion.div
            key="mobile-float-actions"
            className="pointer-events-none absolute inset-x-3 z-[var(--z-mobile-float-actions)] flex flex-wrap items-center justify-center gap-2"
            style={{ top: sheetMinTop || 160 }}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={FLOAT_FADE_TRANSITION}
          >
            {showResearchHere && (
              <button
                onClick={handleResearchHere}
                className="pointer-events-auto bg-[var(--fg)] px-4 py-2.5 text-[14px] font-semibold text-[var(--color-paper)] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.3)]"
              >
                ⟳ 이 근처에서 찾기
              </button>
            )}
            {/* 12-20 점검 6: 「검색 지우기 ✕」는 지도 한가운데가 아니라 검색창 안 ✕ 로 옮겼다(TopBar). */}
          </motion.div>
        )}
      </AnimatePresence>


      <BottomSheet
        snap={selectedPlaceId ? "peek" : sheetSnap}
        onSnapChange={setSheetSnap}
        dragHandleLabel="결과 목록 시트"
        minTopPx={sheetMinTop}
        floatingActions={
          // [두 버튼을 한 덩어리로] 예전엔 원형 버튼 두 개가 각자 그림자를 지고 따로 떠 있어
          // 지도 위에 얹힌 장치가 하나 더 있는 것처럼 보였다. 기능은 그대로 두고(따로따로
          // 누른다) 테두리 하나 안에 묶어 그림자 하나·경계 하나로 줄인다.
          // [12-20] 글자를 빼고 44px 아이콘 칸으로 줄였다 — 56×168 상자가 오른쪽 핀(광고 사진 핀 포함)을 가렸다. 이름은 aria-label·title 로.
          <div className="pointer-events-auto flex flex-col border border-[var(--fg)] bg-[var(--color-paper)] text-[var(--fg)] shadow-[0_6px_16px_-8px_rgba(0,0,0,0.2)]">
            <button
              onClick={() => setMapUiHidden((v) => !v)}
              aria-label={mapUiHidden ? "검색·필터 다시 보기" : "지도만 보기"}
              title={mapUiHidden ? "검색·필터 다시 보기" : "지도만 보기"}
              className="grid h-11 w-11 place-items-center"
            >
              <InfoIcon name={mapUiHidden ? "collapse" : "expand"} size={18} />
            </button>
            <button
              onClick={handleNearby}
              disabled={locating}
              aria-label="내 주변에서 찾기"
              title="내 주변에서 찾기"
              className="grid h-11 w-11 place-items-center border-t border-[var(--line)] disabled:opacity-50"
            >
              <InfoIcon name="pin" size={18} />
            </button>
            <button
              onClick={handleLocateOnly}
              disabled={locating}
              aria-busy={locating}
              aria-label={locating ? "현재 위치 찾는 중" : "현재 위치"}
              title="현재 위치"
              className="grid h-11 w-11 place-items-center border-t border-[var(--line)]"
            >
              {locating ? <LocatingSpinner /> : <InfoIcon name="locate" size={20} />}
            </button>
          </div>
        }
      >
        {/* [두 줄을 한 줄로] 손잡이 터치 영역을 44px 로 키운 만큼 목록이 줄어드는데, 상태와
            건수는 원래 따로 있을 이유가 없었다. 합쳐서 그 높이를 되찾는다.
            "지도 탐색으로 ✕"는 위쪽 지도 위 버튼으로 옮겨서 여기서는 뺐다 — 검색만 그만두고
            싶을 때 시트를 열어보지 않아도 바로 눈에 들어오는 자리가 낫다고 판단했다. */}
        <div className="flex flex-shrink-0 items-baseline gap-2 px-6 pb-3">
          {/* [D안 12-20] 건수를 크게 — 지금 몇 곳이 보이는지가 이 시트의 첫 정보다. */}
          {hasSearched && !isFetchingResults && <span className="tp-num flex-shrink-0 text-[30px] leading-none tracking-[-0.025em] text-[var(--fg)]">{places.length}</span>}
          <span className="tp-meta min-w-0 truncate text-[var(--fg-2)]">
            {isFetchingResults ? "검색 중…" : hasSearched ? `곳 · ${statusLabel}` : statusLabel}
          </span>
          {/* 12-20 점검: 분류 필터가 검색에 조용히 따라붙던 것 — 걸려 있으면 붉게 드러내고 한 번에 끈다. */}
          {activeGroupLabel && clearGroup && (
            <button onClick={clearGroup} aria-label={`${activeGroupLabel} 필터 끄기`} className="tp-meta flex-shrink-0 font-semibold text-[var(--color-accent)]">
              {activeGroupLabel}만 ✕
            </button>
          )}
        </div>
        {cardsShown ? (
          <PlaceCards places={cardPlaces} onSelect={handleSelect} onActiveChange={setCardPlaceId} />
        ) : (
          <>
            {/* 12-20 점검 3: 목록도 카드와 같은 순서·번호(01…) — 지도 핀 번호와 한 뜻 */}
            <PlaceList places={cardPlaces} hasSearched={hasSearched && !isLoading} onSelect={handleSelect} searchTerm={isSearchMode ? submittedTerm : undefined} filterLabel={activeGroupLabel} onClearFilter={clearGroup} onClearSearch={exitToBrowse} />
            {/* 12-20 점검 8: 매거진그린으로 나가는 길은 건수 줄이 아니라 목록 맨 아래에. target="_top": iframe 안이면 바깥 창을 바꾼다. */}
            {mounted && (
              <a href="https://magazinegreen.co.kr" target="_top" className="tp-meta flex-shrink-0 px-6 py-3 text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4">
                ← 매거진그린으로
              </a>
            )}
          </>
        )}
      </BottomSheet>

      <PlaceDetailSheet place={selectedPlace} region={region} onClose={() => selectPlace(null)} />
    </div>
  );
}
