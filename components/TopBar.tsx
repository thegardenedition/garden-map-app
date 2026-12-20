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
}: {
  onSubmit: (overrideTerm?: string) => void;
  // [z-index] 이 드롭다운은 topstack 컨테이너(app/page.tsx) 안에 있어서, 바텀시트보다
  // 위에 그려지려면 그 컨테이너 자체의 z-index를 올려야 한다 — 열림/닫힘을 부모에 알린다.
  onSuggestOpenChange?: (open: boolean) => void;
  onOpenList?: () => void;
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
    <div className="relative mx-3 mt-3 flex h-12 items-center gap-0.5 rounded-full border-2 border-[var(--color-deep-blue)] bg-white pl-1 pr-2 shadow-[0_6px_18px_-8px_rgba(0,0,0,0.35)]">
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
        className="tp-body min-h-[44px] min-w-0 flex-1 bg-transparent text-[#111111] outline-none placeholder:text-[#6b6b66]"
      />
      <select
        value={region}
        onChange={(e) => setRegion(e.target.value as typeof region)}
        aria-label="지역"
        className="min-h-[44px] flex-shrink-0 bg-transparent px-1 text-[13px] font-bold text-[#0D0D0D] outline-none"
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
          className="flex min-h-[44px] flex-shrink-0 items-center gap-1 px-2 text-[14px] font-bold text-[var(--color-deep-blue)]"
        >
          <InfoIcon name="list" size={16} />
          목록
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
