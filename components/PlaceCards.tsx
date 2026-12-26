"use client";

import { useEffect, useRef, useState } from "react";
import type { Place } from "@/lib/types";
import { SUB_DEFS, formatDistance } from "@/lib/types";
import { kakaoDirLink } from "@/lib/api";
import { SponsorTag, projectLimit } from "@/lib/icons";
import { useProjectWorks } from "@/lib/queries";
import { leadWork, recordSummary, workThumb } from "./record";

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
  const projectWorks = useProjectWorks();
  const [failed, setFailed] = useState<Set<string>>(() => new Set()); // 못 불러온 작품 사진 — 그 카드는 글자만(디자인 진단 조건 ④)
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<string | null>(null);
  const report = () => {
    const el = scrollerRef.current;
    const card = el?.firstElementChild as HTMLElement | null;
    if (!el || !card || !shown.length) return;
    // 카드 간격은 gap-6(24px) — 예전 「+ 8」은 gap-2 시절 값이라 열째 카드쯤부터 지금 카드와 강조 핀이 어긋났다.
    const step = (card.nextElementSibling as HTMLElement | null)?.offsetLeft != null ? (card.nextElementSibling as HTMLElement).offsetLeft - card.offsetLeft : card.offsetWidth + 24;
    const i = Math.min(Math.max(Math.round(el.scrollLeft / step), 0), shown.length - 1);
    const id = shown[i].placeId;
    if (id !== lastRef.current) {
      lastRef.current = id;
      onActiveChange?.(id);
    }
  };
  const prevIdsRef = useRef<string[]>([]);
  useEffect(() => {
    // 12-26: 순서가 다시 세워져 보던 카드가 뒤로 밀리거나 사라지면 첫 카드로 돌아간다. 브라우저 스냅은 같은 카드를 붙잡고 있어 그 핀이 화면 끝에 남았다.
    const el = scrollerRef.current;
    const prev = prevIdsRef.current;
    const ids = shown.map((p) => p.placeId);
    // 안쪽에 남은 카드는 서로 순서를 지켜 자리가 앞으로만 당겨진다 — 뒤로 밀렸거나 사라졌을 때만 돌아간다(디자인 진단).
    const was = lastRef.current ? prev.indexOf(lastRef.current) : -1;
    const now = lastRef.current ? ids.indexOf(lastRef.current) : -1;
    if (el && was !== -1 && (now === -1 || now > was)) el.scrollTo({ left: 0 });
    prevIdsRef.current = ids;
    lastRef.current = null;
    report();
  }, [places]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={scrollerRef} onScroll={report} className="no-scrollbar flex flex-1 snap-x snap-mandatory gap-6 overflow-x-auto px-6 pb-3" style={{ scrollPaddingInline: 24 }}>
      {shown.map((place) => {
        const subLabel = SUB_DEFS[place.categoryDepth1]?.find((s) => s.id === place.categoryDepth2)?.label;
        const region = place.address.split(" ").slice(0, 2).join(" ");
        const tel = place.contact?.match(/\+?[0-9][0-9-]{6,}/)?.[0];
        const work = leadWork(place, projectWorks.data, projectLimit(place));
        const showWork = work && !failed.has(work.slug) ? work : undefined;
        const meta = showWork ? (place.articles?.length ? `기사 ${place.articles.length}` : "") : recordSummary(place);
        return (
          <article
            key={place.placeId}
            className="flex w-[calc(100%-40px)] flex-shrink-0 snap-start md:w-[calc(50%-36px)] border-t border-[var(--fg)] bg-[var(--color-paper)]"
          >
            {showWork ? (
              // [사례 사진 A — 대표 12-27, 시안 2차] 왼쪽 112px 칸(오른쪽 여백 14 빼고 사진 98px 정사각) + 한 줄 이름. 카드 높이는 그대로라 넘겨도 시트가 들썩이지 않는다.
              <button onClick={() => onSelect(place)} className="w-[112px] flex-shrink-0 pt-3 pr-3.5 text-left" aria-label={`${place.placeName} 작품 ${showWork.title}, 자세히 보기`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 아카이브 사이트의 썸네일(외부 도메인) */}
                <img
                  src={workThumb(showWork.thumbnail)}
                  alt=""
                  loading="lazy"
                  onError={() => setFailed((s) => new Set(s).add(showWork.slug))}
                  className="aspect-square w-full bg-[var(--line)] object-cover"
                />
                <span className="tp-meta mt-1.5 block truncate text-[var(--fg)]">작품 · {showWork.title}</span>
              </button>
            ) : place.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={place.photoUrl} alt="" loading="lazy" className="w-[96px] flex-shrink-0 object-cover" />
            )}
            <div className="flex min-w-0 flex-1 flex-col pb-1 pr-2 pt-3">
              <button onClick={() => onSelect(place)} className="min-w-0 text-left" aria-label={`${place.placeName} 자세히 보기`}>
                <span className="tp-meta flex min-h-[18px] items-baseline gap-2 text-[var(--fg-2)]">
                  {subLabel}
                  {/* 사진이 보이면 작품 이름이 사진 아래 있으니 윗줄은 기사 수만(디자인 진단 12-27) */}
                  {meta && <span>{meta}</span>}
                  {place.partner && <SponsorTag />}
                </span>
                <span className="tp-name mt-2 block truncate text-[22px] tracking-[-0.02em] text-[var(--fg)]">
                  {place.placeName}
                </span>
                <span className="mt-1 block truncate text-[14px] text-[var(--fg-2)]">
                  {region}
                  {place.distanceM != null && ` · ${formatDistance(place.distanceM)}`}
                </span>
              </button>
              <div className="mt-4 flex items-center gap-5">
                {tel && (
                  <a
                    href={`tel:${tel}`}
                    className="flex h-11 items-center justify-center bg-[var(--fg)] px-5 text-[14px] font-semibold text-[var(--color-paper)]"
                  >
                    전화
                  </a>
                )}
                <a
                  href={kakaoDirLink(place.placeName, place.coordinates[1], place.coordinates[0])}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={
                    tel
                      ? "flex h-11 items-center text-[14px] font-semibold text-[var(--fg)] underline decoration-1 underline-offset-[6px]"
                      : "flex h-11 items-center justify-center bg-[var(--fg)] px-5 text-[14px] font-semibold text-[var(--color-paper)]"
                  }
                >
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
