"use client";

import { useEffect, useRef } from "react";
import type { Place } from "@/lib/types";
import { SUB_DEFS, formatDistance } from "@/lib/types";
import { CategoryIcon, InfoIcon, naturalPinColor } from "@/lib/icons";
import { kakaoDirLink } from "@/lib/api";

// shortcut: 카드는 앞에서부터 40장만 그린다(가로 넘기기라 그 뒤는 거의 안 본다). 전부 봐야 하면 「목록」.
const MAX_CARDS = 40;

// 시제품 v7.3 아래 카드 — 모바일 목록 시트가 가장 낮을(peek) 때 세로 목록 대신 옆으로 넘겨 본다.
export default function PlaceCards({
  places,
  onSelect,
  onActiveChange,
}: {
  places: Place[];
  onSelect: (place: Place) => void;
  onActiveChange?: (placeId: string) => void; // 넘길 때마다 지금 카드의 곳 — 지도 핀을 띄운다
}) {
  const shown = places.slice(0, MAX_CARDS);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<string | null>(null);
  const report = () => {
    const el = scrollerRef.current;
    const card = el?.firstElementChild as HTMLElement | null;
    if (!el || !card || !shown.length) return;
    const i = Math.min(Math.max(Math.round(el.scrollLeft / (card.offsetWidth + 8)), 0), shown.length - 1); // 8 = gap-2
    const id = shown[i].placeId;
    if (id !== lastRef.current) {
      lastRef.current = id;
      onActiveChange?.(id);
    }
  };
  useEffect(() => {
    lastRef.current = null;
    report();
  }, [places]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={scrollerRef} onScroll={report} className="no-scrollbar flex flex-1 snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-3" style={{ scrollPaddingInline: 16 }}>
      {shown.map((place, i) => {
        const color = naturalPinColor(place.categoryDepth1, place.categoryDepth2);
        const subLabel = SUB_DEFS[place.categoryDepth1]?.find((s) => s.id === place.categoryDepth2)?.label;
        const region = place.address.split(" ").slice(0, 2).join(" ");
        const tel = place.contact?.match(/\+?[0-9][0-9-]{6,}/)?.[0];
        return (
          <article
            key={place.placeId}
            className="flex w-[calc(100%-40px)] flex-shrink-0 snap-start border border-[#e2e5e3] bg-white"
          >
            {place.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={place.photoUrl} alt="" loading="lazy" className="w-[96px] flex-shrink-0 object-cover" />
            )}
            <div className="flex min-w-0 flex-1 flex-col p-3">
              <button onClick={() => onSelect(place)} className="min-w-0 text-left" aria-label={`${place.placeName} 자세히 보기`}>
                <span className="flex items-center gap-1 text-[11.5px] font-semibold" style={{ color }}>
                  <CategoryIcon group={place.categoryDepth1} sub={place.categoryDepth2} size={12} color={color} />
                  {subLabel}
                  <span className="ml-auto font-normal text-[#8a948e]">
                    {i + 1} / {places.length}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[17px] text-[#111111]" style={{ fontFamily: "'LINE Seed KR', var(--font-sans)", fontWeight: 700 }}>
                  {place.placeName}
                </span>
                <span className="block truncate text-[12.5px] text-[#5b6660]">
                  {region}
                  {place.distanceM != null && ` · ${formatDistance(place.distanceM)}`}
                </span>
              </button>
              <div className="mt-2.5 flex gap-1.5">
                {tel && (
                  <a
                    href={`tel:${tel}`}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 bg-[var(--color-deep-blue)] text-[13px] font-bold text-white"
                  >
                    <InfoIcon name="phone" size={14} />
                    전화
                  </a>
                )}
                <a
                  href={kakaoDirLink(place.placeName, place.coordinates[1], place.coordinates[0])}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex h-10 flex-1 items-center justify-center gap-1.5 text-[13px] font-bold ${
                    tel ? "border border-[#c5ccc7] text-[#111111]" : "bg-[var(--color-deep-blue)] text-white"
                  }`}
                >
                  <InfoIcon name="pin" size={14} />
                  길찾기
                </a>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
