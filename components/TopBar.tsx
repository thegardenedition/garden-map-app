"use client";

import { useState } from "react";
import { REGION_LIST } from "@/lib/types";
import { useGardenMapStore } from "@/lib/store";
import { getCategorySuggestions } from "@/lib/searchSuggestions";
import SearchSuggestDropdown from "./SearchSuggestDropdown";
import { InfoIcon } from "@/lib/icons";

export default function TopBar({
  onSubmit,
  onSuggestOpenChange,
  onOpenList,
  listOpen = false,
  clearLabel,
  onClear,
}: {
  onSubmit: (overrideTerm?: string) => void;
  // [z-index] 이 드롭다운은 topstack 컨테이너(app/page.tsx) 안에 있어서, 바텀시트보다
  // 위에 그려지려면 그 컨테이너 자체의 z-index를 올려야 한다 — 열림/닫힘을 부모에 알린다.
  onSuggestOpenChange?: (open: boolean) => void;
  onOpenList?: () => void;
  listOpen?: boolean; // 목록이 펼쳐져 있으면 단추가 「지도」로 바뀐다(돌아갈 길)
  clearLabel?: string; // 검색·내 주변 중일 때만 — 검색창 안 ✕
  onClear?: () => void;
}) {
  const region = useGardenMapStore((s) => s.region);
  const setRegion = useGardenMapStore((s) => s.setRegion);
  const searchTerm = useGardenMapStore((s) => s.searchTerm);
  const setSearchTerm = useGardenMapStore((s) => s.setSearchTerm);
  const recent = useGardenMapStore((s) => s.recentSearches);
  const [suggestOpen, setSuggestOpen] = useState(false);

  function setOpen(open: boolean) {
    setSuggestOpen(open);
    onSuggestOpenChange?.(open);
  }

  function pick(term: string) {
    setSearchTerm(term);
    setOpen(false);
    onSubmit(term);
  }

  return (
    <div className="relative flex h-14 items-center gap-0.5 border-b border-[var(--line)] bg-[var(--color-paper)] pl-2 pr-2">
      <button
        onClick={() => onSubmit()}
        aria-label="검색"
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[#111111]"
      >
        <InfoIcon name="search" size={20} />
      </button>
      <input
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            setOpen(false);
            onSubmit();
          }
        }}
        placeholder="조경, 잔디, 수목원 검색"
        className="tp-body min-h-[44px] min-w-0 flex-1 bg-transparent text-[var(--fg)] outline-none placeholder:text-[var(--fg-2)]"
      />
      {clearLabel && onClear && (
        <button onClick={onClear} aria-label={clearLabel} className="flex h-11 flex-shrink-0 items-center gap-1 px-2 text-[13px] text-[var(--fg-2)]">
          {clearLabel === "내 주변 끄기" ? "내 주변" : null}
          <span aria-hidden className="text-[16px] leading-none">✕</span>
        </button>
      )}
      <select
        value={region}
        onChange={(e) => setRegion(e.target.value as typeof region)}
        aria-label="지역"
        className="min-h-[44px] flex-shrink-0 bg-transparent px-1 text-[13px] text-[var(--fg)] outline-none"
        style={{ maxWidth: 72 }}
      >
        {REGION_LIST.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      {onOpenList && (
        <button
          onClick={onOpenList}
          className="flex min-h-[44px] flex-shrink-0 items-center gap-1 px-2 text-[14px] font-semibold text-[var(--fg)]"
        >
          <InfoIcon name={listOpen ? "pin" : "list"} size={16} />
          {listOpen ? "지도" : "목록"}
        </button>
      )}
      {suggestOpen && (
        <SearchSuggestDropdown
          categories={getCategorySuggestions(searchTerm)}
          recent={searchTerm.trim() ? [] : recent}
          onPick={pick}
          variant="light"
        />
      )}
    </div>
  );
}
