"use client";

import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Place, Region } from "@/lib/types";
import DetailContent from "./DetailContent";
import { useSheetPull } from "./useSheetPull";

/*
 * [모달이었다가 — 2026-09-09 → 2026-09-19 되돌림]
 * 09-09에는 배경을 어둡게 하고 탭하면 닫히는 완전한 모달로 만들었다(하나의 대상에 집중하는
 * 화면이라는 이유). 그런데 그 배경(`absolute inset-0`)이 z-[70]으로 화면 전체를 덮어,
 * 장소를 선택한 동안에는 시트가 안 보이는 지도 윗부분까지 포함해 지도 자체를 전혀 만질 수
 * 없었다 — 핀을 하나 눌러 상세를 본 다음, 지도를 손으로 옮겨 다른 곳을 보려면 먼저 이
 * 시트를 닫아야만 했다. 대표 요청(09-19)으로 지도 조작을 막지 않도록 되돌린다 — 딤 처리는
 * 그대로 두되 pointer-events-none으로 만들어 시각 효과만 남기고, 탭해서 닫는 동작은
 * 뺐다(막고 있던 게 이 배경이라 pointer-events-none이면 어차피 클릭도 안 잡힌다). 닫는
 * 길은 ✕ 버튼과 아래로 끌기 두 가지로 충분하다. 리스트 시트가 원래 "비모달"이었던 이유와
 * 같은 이유로, 상세 시트도 지도 탐색을 막지 않는 쪽이 이 앱의 성격에 맞다.
 *
 * [손잡이와 드래그 닫기 — 2026-09-09]
 * 리스트 시트는 손잡이로 끌어올리고 내리는데, 상세 시트는 드래그가 아예 안 돼서 방금 리스트에서
 * 쓰던 조작이 여기서는 안 통했다. 같은 방식(손잡이에서만 드래그 시작)을 그대로 가져온다 —
 * 이러면 DetailContent를 아무리 스크롤해도 시트가 끌려오지 않는다.
 */
/*
 * [펼치기·당겨 닫기 — 디자인 진단 12-27 「바텀시트 불편」]
 * 처음에는 내용 높이만큼(최대 70%) 열린다. 위로 밀면 목록 시트와 같은 윗선(minTopPx)까지 펼쳐지고,
 * 펼친 뒤에는 내용 스크롤. 내용 맨 위에서 아래로 당기면 처음 높이 → 더 당기거나 튕기면 닫힌다.
 * 껍데기는 윗선까지의 높이로 깔고 판만 아래로 밀어 둔다 — 껍데기는 터치를 흘려 지도 조작은 그대로.
 */
export default function PlaceDetailSheet({
  place,
  region,
  onClose,
  minTopPx = 0,
}: {
  place: Place | null;
  region: Region;
  onClose: () => void;
  minTopPx?: number;
}) {
  return (
    <AnimatePresence>
      {place && (
        <>
          <motion.div
            key="backdrop"
            className="pointer-events-none absolute inset-0 z-[var(--z-modal-backdrop)] bg-black/15"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            key="sheet"
            data-gm-detail-sheet
            className="gpu pointer-events-none absolute inset-x-0 bottom-0 z-[var(--z-modal-sheet)]"
            style={{ top: minTopPx }}
            initial={{ y: "105%" }}
            animate={{ y: 0 }}
            exit={{ y: "105%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
          >
            <Panel place={place} region={region} onClose={onClose} />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Panel({ place, region, onClose }: { place: Place; region: Region; onClose: () => void }) {
  const shellRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fullH, setFullH] = useState(0);
  const [needH, setNeedH] = useState(0); // 손잡이 + 내용 전체 높이
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));
  const [expanded, setExpanded] = useState(false);
  const reduce = useReducedMotion();
  const off = useMotionValue(10000);
  const startedExpanded = useRef(false);
  const measureRef = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const inner = innerRef.current;
    if (!shell || !inner) return;
    const measure = () => {
      const f = shell.clientHeight;
      // scrollHeight 는 보이는 높이 아래로 줄지 않아(긴 업체 → 짧은 업체) 안쪽 실제 높이 + 아래 여백(pb-7)으로 잰다.
      const n = (handleRef.current?.offsetHeight ?? 44) + inner.offsetHeight + 28;
      const h = window.innerHeight;
      setFullH(f);
      setNeedH(n);
      setVh(h);
      // 고른 핀 자리 맞추기(MapCanvas)가 읽는 「처음 높이」 윗변 — 판의 변형·등장 움직임과 무관한 값. 화면 그리기 전에 적어 둔다.
      if (shell.parentElement) shell.parentElement.dataset.gmDetailBase = String(Math.max(f - Math.min(n, h * 0.7), 0));
    };
    measureRef.current = measure;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(shell);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  // 열린 채 다른 핀을 고르면: 그리기 전에 새 내용으로 다시 재서 gmDetailBase 를 고친다(MapCanvas 가 옛 값을 읽지 않게, 디자인 진단 12-27).
  useLayoutEffect(() => measureRef.current(), [place.placeId]);
  // 다른 곳을 고르면 처음 높이로
  useEffect(() => setExpanded(false), [place.placeId]);
  // 접히면 내용을 맨 위로(가려진 채 중간부터 보이지 않게)
  useEffect(() => {
    if (!expanded && contentRef.current) contentRef.current.scrollTop = 0;
  }, [expanded]);

  const baseOff = Math.max(fullH - Math.min(needH, vh * 0.7), 0);
  const openOff = Math.max(fullH - needH, 0); // 내용이 짧으면 더 펼칠 곳이 없다
  const canExpand = openOff < baseOff - 1;
  const target = expanded ? openOff : baseOff;
  const releaseV = useRef(0);
  const spring = (velocity: number) => (reduce ? { type: "tween" as const, duration: 0.15 } : { type: "spring" as const, damping: 32, stiffness: 300, velocity });

  useEffect(() => {
    if (!fullH) return;
    if (off.get() > fullH) return off.set(target); // 처음엔 바로 놓는다(들어오는 움직임은 껍데기가 맡음)
    const velocity = releaseV.current;
    releaseV.current = 0;
    const c = animate(off, target, spring(velocity));
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, fullH, off, reduce]);

  const visibleH = useTransform(off, (v) => Math.max(fullH - v, 0));

  function go(next: boolean, v = 0) {
    releaseV.current = v;
    if (next === expanded) {
      releaseV.current = 0;
      animate(off, target, spring(v));
    }
    setExpanded(next);
  }

  function settle(v: number) {
    const at = off.get();
    if (startedExpanded.current) {
      // 펼친 상태에서 시작한 끌기: 손가락이 실제로 처음 높이 + 80 아래까지 간 때만 닫는다. 그 밖에는 펼침/처음 높이.
      if (at > baseOff + 80) return onClose();
      const projected = Math.min(at + (v / 1000) * 0.998 / (1 - 0.998), baseOff);
      return go(Math.abs(projected - openOff) < Math.abs(projected - baseOff), v);
    }
    // 처음 높이에서 시작: 실제 100px 또는 속도 500 아래로면 닫힘(예전과 같은 기준)
    if (at - baseOff > 100 || v > 500) return onClose();
    const projected = at + (v / 1000) * 0.998 / (1 - 0.998);
    go(canExpand && Math.abs(projected - openOff) < Math.abs(projected - baseOff), v);
  }

  useSheetPull(shellRef, {
    y: off,
    mode: () => {
      startedExpanded.current = expanded;
      return expanded ? "top" : "free";
    },
    bounds: () => ({ min: openOff, max: fullH }),
    onRelease: settle,
  });

  return (
    <div ref={shellRef} className="absolute inset-0">
      <motion.div
        className="pointer-events-auto absolute inset-x-0 top-0 flex flex-col border-t border-[var(--fg)] bg-[var(--color-paper)] text-[var(--fg)] shadow-[0_-16px_40px_-12px_rgba(0,0,0,0.18)]"
        style={{ y: off, height: visibleH }}
        // 손가락이 아닌 조작: 접힌 상태에서 휠을 아래로 굴리면 펼친다(접힌 상태는 스크롤이 없다).
        onWheel={(e) => {
          if (!expanded && canExpand && e.deltaY > 0) go(true);
        }}
      >
        <div ref={handleRef} className="relative flex-shrink-0" style={{ minHeight: 44 }}>
          {/* 보이는 막대는 3px, 손가락 닿는 영역은 44px. 막대는 종이 위 3.36:1(--line 은 1.28:1). 더 펼칠 내용이 있을 때만 단추. */}
          <div
            {...(canExpand
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-expanded": expanded,
                  "aria-label": expanded ? "상세 접기" : "상세 펼치기",
                  onClick: () => go(!expanded),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") (e.preventDefault(), go(!expanded));
                    else if (e.key === "ArrowUp") (e.preventDefault(), go(true));
                    else if (e.key === "ArrowDown") (e.preventDefault(), go(false));
                  },
                }
              : {})}
            className="flex cursor-grab items-center justify-center active:cursor-grabbing"
            style={{ touchAction: "none", minHeight: 44 }}
          >
            <div className="h-[3px] w-8 bg-[#7F8881]" />
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="absolute right-3 top-0 flex h-11 items-center px-2 text-[14px] text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4"
          >
            닫기
          </button>
        </div>
        <div
          ref={contentRef}
          className={`min-h-0 flex-1 px-6 pb-7 ${expanded ? "overflow-y-auto [&_.overflow-x-auto]:[touch-action:pan-x_pan-y]" : "overflow-hidden [&_.overflow-x-auto]:[touch-action:pan-x]"}`}
          style={{ touchAction: expanded ? "pan-y" : "pan-x" }}
        >
          <div ref={innerRef}>
            <DetailContent place={place} region={region} />
          </div>
        </div>
      </motion.div>
    </div>
  );
}
