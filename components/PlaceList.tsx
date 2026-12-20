"use client";

import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Place } from "@/lib/types";
import { SUB_DEFS, formatDistance, isBusinessVerified, isSameOperator } from "@/lib/types";
import { CategoryIcon, SAME_OPERATOR_SHORT, SponsorTag, VerifiedTag, visibleProjectCount } from "@/lib/icons";
import EmptyState from "./EmptyState";

// [리스트 가상화] 뷰포트에 보이는 행만 렌더링해 결과가 수백~수천 건이어도 DOM 노드 수를 상수로 유지한다.
const ROW_HEIGHT = 78;

export default function PlaceList({
  places,
  onSelect,
  hasSearched,
  searchTerm,
  filterLabel,
  onClearFilter,
  numbered = false,
}: {
  places: Place[];
  onSelect: (place: Place) => void;
  hasSearched: boolean;
  searchTerm?: string; // 검색 모드일 때만 — 결과 없음 안내가 실제 원인을 말하게
  filterLabel?: string | null;
  onClearFilter?: () => void;
  numbered?: boolean; // 카드·지도 핀과 같은 번호(01…, 앞 40곳)
}) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: places.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 6,
  });

  if (!hasSearched) {
    return <EmptyState title="검색어를 입력해주세요" body="예: 조경, 잔디, 수목원, 공원" />;
  }
  if (places.length === 0) {
    // 12-20 점검: 「전국」 + 검색어 + 분류 필터로 0건인데 「이 지역에는 없다」고 말하던 것을 바로잡는다.
    const what = searchTerm ? `「${searchTerm}」` : "이 지도 안";
    return (
      <EmptyState
        title={`${what}${filterLabel ? `에서 ${filterLabel}` : ""} 결과가 없어요`}
        body={filterLabel ? `${filterLabel} 필터를 끄면 다른 분류까지 찾아요.` : searchTerm ? "다른 말로 찾거나 지역을 넓혀 보세요." : "지도를 옮기거나 축소해 보세요."}
        action={filterLabel && onClearFilter ? { label: `${filterLabel} 필터 끄기`, onClick: onClearFilter } : undefined}
      />
    );
  }

  return (
    <div ref={parentRef} className="thin-scroll flex-1 overflow-y-auto">
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((row) => {
          const place = places[row.index];
          const subLabel = SUB_DEFS[place.categoryDepth1]?.find((s) => s.id === place.categoryDepth2);
          const icon = (
            <CategoryIcon
              group={place.categoryDepth1}
              sub={place.categoryDepth2}
              size={12}
            />
          );
          const tel = place.contact?.match(/\+?[0-9][0-9-]{6,}/)?.[0];
          return (
            <div
              key={place.placeId}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: row.size,
                transform: `translateY(${row.start}px)`,
              }}
              className="flex items-center border-b border-[var(--line)] pr-4"
            >
            <button
              onClick={() => onSelect(place)}
              className="flex h-full min-w-0 flex-1 flex-col items-start justify-center pl-6 pr-3 text-left transition-colors duration-150 active:bg-[#efece4]"
            >
              <div className="mb-1 flex items-center gap-1.5">
                {numbered && row.index < 40 && (
                  <span className="tp-num text-[12px] text-[var(--color-accent)]">{String(row.index + 1).padStart(2, "0")}</span>
                )}
                <span className="tp-meta inline-flex items-center gap-1 text-[var(--fg-2)]">
                  {icon}
                  {subLabel?.label ?? ""}
                  {visibleProjectCount(place) > 0 && <span>· 프로젝트 {visibleProjectCount(place)}</span>}
                  {place.partner && <SponsorTag className="ml-1" />}
                  {isBusinessVerified(place) && <VerifiedTag className="ml-1" />}
                  {isSameOperator(place) && <span className="ml-1 whitespace-nowrap">· {SAME_OPERATOR_SHORT}</span>}
                </span>
                {place.distanceM != null && (
                  <span className="text-[12px] tabular-nums text-[var(--fg-2)]">· 
                    {formatDistance(place.distanceM)}
                  </span>
                )}
              </div>
              <div className="tp-name w-full truncate text-[18px] text-[var(--fg)]">{place.placeName}</div>
              <div className="mt-0.5 w-full truncate text-[13px] leading-[1.45] text-[var(--fg-2)]">{place.address}</div>
            </button>
            {/* 12-20 점검: 목록에서도 상세를 열지 않고 바로 전화 */}
            {tel && (
              <a href={`tel:${tel}`} aria-label={`${place.placeName} 전화`} className="flex h-11 flex-shrink-0 items-center px-2 text-[14px] font-semibold text-[var(--fg)] underline decoration-[var(--line)] underline-offset-4 hover:decoration-[var(--fg)]">
                전화
              </a>
            )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
