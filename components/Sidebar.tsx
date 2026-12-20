"use client";

import { useState } from "react";
import { REGION_LIST, type Region, type Place } from "@/lib/types";
import { useGardenMapStore } from "@/lib/store";
import { getCategorySuggestions } from "@/lib/searchSuggestions";
import FilterChips from "./FilterChips";
import PlaceList from "./PlaceList";
import DetailContent from "./DetailContent";
import SearchSuggestDropdown from "./SearchSuggestDropdown";
import { InfoIcon } from "@/lib/icons";

// [데스크탑 레이아웃] 모바일의 플로팅 상단바+드래그 바텀시트 대신, 검색/필터/리스트가 항상
// 한눈에 보이는 고정 사이드바를 쓴다. 화면 공간이 넉넉한 데스크탑에서 굳이 시트를 접었다 펴게
// 만들 이유가 없고, 실제 지도 데스크탑 앱(카카오맵/네이버맵 PC판)도 이 패턴을 쓴다.
export default function Sidebar({
  onSubmit,
  onNearby,
  locating,
  places,
  hasSearched,
  isLoading,
  isFetching,
  activeGroupLabel,
  selectedPlace,
  region,
  onSelectPlace,
  onClosePlace,
  statusLabel,
  onExitMode,
  onReset,
  canReset,
  onClearGroup,
  exitLabel = "검색 지우기 ✕",
  emptyTerm,
}: {
  onSubmit: (overrideTerm?: string) => void;
  onNearby: () => void;
  locating: boolean;
  places: Place[];
  hasSearched: boolean;
  // [진짜 첫 로딩 vs 갱신 중] isLoading은 데이터가 아예 없는 첫 조회에서만 true다(목록을
  // "검색어를 입력해주세요"로 비울지 판단하는 데 쓴다 — placeholderData로 이전 결과가 떠 있는
  // 동안은 false). isFetching은 갱신 중이면 언제나 true라 "검색 중…" 문구 전용이다. 이 둘을
  // 하나로 합치면 재검색할 때 목록이 이전 결과 대신 빈 안내문으로 순간 바뀌어 버린다.
  isLoading: boolean;
  isFetching: boolean;
  activeGroupLabel: string | null;
  selectedPlace: Place | null;
  region: Region;
  onSelectPlace: (p: Place) => void;
  onClosePlace: () => void;
  statusLabel: string; // "내 주변 · 반경 2km" / "검색 · 전국 · ..." / "지도 탐색 · ..." — 모드 이름이 앞에 붙는다
  // 검색·내 주변 모드일 때만 넘어온다. 필터는 그대로 두고 모드만 벗어난다(초기화와 다르다).
  onExitMode?: () => void;
  onReset?: () => void;
  canReset?: boolean;
  onClearGroup?: () => void; // 분류 필터만 끈다(검색어·지역은 그대로)
  exitLabel?: string;
  emptyTerm?: string; // 결과 0건일 때 안내에 쓰는 검색어
}) {
  const storeRegion = useGardenMapStore((s) => s.region);
  const setRegion = useGardenMapStore((s) => s.setRegion);
  const searchTerm = useGardenMapStore((s) => s.searchTerm);
  const setSearchTerm = useGardenMapStore((s) => s.setSearchTerm);
  const recent = useGardenMapStore((s) => s.recentSearches);
  const [suggestOpen, setSuggestOpen] = useState(false);

  function pick(term: string) {
    setSearchTerm(term);
    setSuggestOpen(false);
    onSubmit(term);
  }

  return (
    <div className="relative z-[var(--z-desktop-sidebar)] flex h-full w-[400px] flex-shrink-0 flex-col border-r border-[var(--fg)] bg-[var(--color-paper)] text-[var(--fg)]">
      <div className="flex-shrink-0 px-6 pb-3.5 pt-6">
        {/* 이 앱을 vercel.app 주소로 직접 열거나 북마크해 들어온 사람은 매거진그린으로
            돌아갈 길이 없었다(GARDEN MAP 배지가 링크가 아니었다). 배지 왼쪽에 브랜드
            링크를 나란히 붙인다 — 기존 배지의 크기·타이포는 그대로 두고 톤만 낮춘다.
            target="_top": 이 앱은 magazinegreen.co.kr/garden-map 에서 iframe 으로도
            열린다. target 없이 두면 iframe 안에서 다시 홈페이지를 여는 꼴이 되어 액자
            속 액자처럼 보인다. _top 은 iframe 이 아닐 때는 그냥 현재 창 이동과 같다. */}
        {/* [C안 12-20] 검은 머리띠·배지 두 개를 걷어내고 휴대폰과 같은 종이색으로. 돌아가는 길은 밑줄 글자 하나. */}
        <a
          href="https://magazinegreen.co.kr"
          target="_top"
          className="tp-meta text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--fg)]"
        >
          ← 매거진그린
        </a>
        <h1 className="tp-title mt-3">정원·조경 지도</h1>
        <p className="mt-1.5 text-[14px] leading-[1.5] text-[var(--fg-2)]">
          조경회사, 조경수·자재, 공원·수목원을 지역과 검색어로 찾습니다.
        </p>
      </div>

      <div className="flex-shrink-0 px-6">
        <div className="relative flex items-center gap-1 border border-[var(--fg)] bg-white p-1">
          <select
            value={storeRegion}
            onChange={(e) => setRegion(e.target.value as Region)}
            className="min-h-[40px] flex-shrink-0 bg-transparent px-2 text-[14px] font-semibold text-[var(--fg)] outline-none"
            style={{ maxWidth: 82 }}
          >
            {REGION_LIST.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onFocus={() => setSuggestOpen(true)}
            onBlur={() => setSuggestOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setSuggestOpen(false);
                onSubmit();
              }
            }}
            placeholder="예: 조경, 잔디, 수목원…"
            className="min-h-[40px] min-w-0 flex-1 border-l border-[var(--line)] bg-transparent pl-3 text-[var(--fg)] outline-none placeholder:text-[var(--fg-2)]"
          />
          <button
            onClick={() => onSubmit()}
            aria-label="검색"
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center bg-[var(--fg)] text-[var(--color-paper)]"
          >
            <InfoIcon name="search" size={20} />
          </button>
          {suggestOpen && (
            <SearchSuggestDropdown
              categories={getCategorySuggestions(searchTerm)}
              recent={searchTerm.trim() ? [] : recent}
              onPick={pick}
              variant="light"
            />
          )}
        </div>
        <button
          onClick={onNearby}
          disabled={locating}
          className="mt-2 flex w-full items-center justify-center gap-1.5 border border-[var(--fg)] py-2.5 text-[14px] font-semibold text-[var(--fg)] transition-colors hover:bg-[var(--fg)] hover:text-[var(--color-paper)] disabled:opacity-50"
        >
          <InfoIcon name="pin" size={18} /> 내 주변에서 찾기
        </button>
      </div>

      <div className="mt-3 flex-shrink-0 px-6">
        <FilterChips onReset={onReset} canReset={canReset} />
      </div>

      {/* 건수 + 지금 무엇을 보는지 + (걸려 있으면) 분류 필터 끄기 — 휴대폰 시트 머리와 같은 줄 */}
      <div className="mt-4 flex flex-shrink-0 items-baseline gap-2 border-b border-[var(--fg)] px-6 pb-3">
        {hasSearched && !isFetching && <span className="tp-num text-[28px] leading-none tracking-[-0.025em]">{places.length}</span>}
        <span className="tp-meta min-w-0 truncate text-[var(--fg-2)]">{isFetching ? "검색 중…" : `${hasSearched ? "곳 · " : ""}${statusLabel}`}</span>
        <span className="ml-auto flex flex-shrink-0 items-baseline gap-3">
          {activeGroupLabel && onClearGroup && (
            <button onClick={onClearGroup} className="tp-meta font-semibold text-[var(--color-accent)]" aria-label={`${activeGroupLabel} 필터 끄기`}>
              {activeGroupLabel}만 ✕
            </button>
          )}
          {onExitMode && (
            <button onClick={onExitMode} className="tp-meta text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4">
              {exitLabel}
            </button>
          )}
        </span>
      </div>

      <div className="flex flex-1 flex-col overflow-hidden">
        {selectedPlace ? (
          <div className="flex-1 overflow-y-auto px-6 pt-5 pb-6">
            <button
              onClick={onClosePlace}
              className="tp-meta mb-4 inline-flex items-center gap-1 text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4"
            >
              ← 목록으로
            </button>
            <DetailContent place={selectedPlace} region={region} />
          </div>
        ) : (
          <PlaceList places={places} numbered hasSearched={hasSearched && !isLoading} onSelect={onSelectPlace} searchTerm={emptyTerm} filterLabel={activeGroupLabel} onClearFilter={onClearGroup} />
        )}
      </div>
    </div>
  );
}
