"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { MotionValue } from "framer-motion";

/*
 * [시트 몸통 끌기 — 디자인 진단 12-27 「바텀시트 불편」]
 * 손잡이(44px)만이 아니라 시트 내용 위에서도 세로로 밀면 시트가 따라오게 한다.
 * - "free": 처음 10px 움직인 뒤 방향을 정한다. 세로면 시트, 가로면 카드 넘기기(브라우저) 그대로.
 *   이 모드의 내용 칸은 touch-action: pan-x 라 브라우저가 세로를 가져가지 않는다.
 * - "top": 내용이 스크롤되는 상태(펼친 목록·펼친 상세). 손가락이 닿은 스크롤 칸이 맨 위이고
 *   첫 움직임이 아래쪽일 때만 시트를 끈다. 브라우저 스크롤이 먼저 시작되면 되돌릴 수 없어(pointercancel),
 *   4px 안에 정하고 preventDefault 한다 — 그 밖에는 목록 스크롤만(예전 「목록을 밀면 시트가 딸려 옴」 방지).
 * 손가락은 1:1, 놓을 때 속도를 onRelease 로 넘긴다. 끌기 뒤의 click 은 삼켜서 카드·전화가 잘못 눌리지 않게 한다.
 */
export type PullMode = "free" | "top" | "off";

const LOCK_PX = 10;
const TOP_LOCK_PX = 4;

function scrollerAtTop(target: EventTarget | null, root: HTMLElement) {
  for (let el = target as HTMLElement | null; el && el !== root.parentElement; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) return el.scrollTop <= 0;
  }
  return true;
}

export function useSheetPull(
  ref: RefObject<HTMLElement | null>,
  opts: {
    y: MotionValue<number>;
    mode: () => PullMode;
    bounds: () => { min: number; max: number };
    onRelease: (velocityY: number) => void;
  },
) {
  const o = useRef(opts);
  o.current = opts;

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let st: {
      x0: number; y0: number; base: number; lockDy: number; mode: PullMode;
      state: "wait" | "sheet" | "none"; samples: { t: number; y: number }[]; top: boolean; maxMove: number;
    } | null = null;
    let swallowClickUntil = 0;

    const begin = (x: number, yy: number, target: EventTarget | null) => {
      const mode = o.current.mode();
      if (mode === "off") return;
      st = { x0: x, y0: yy, base: 0, lockDy: 0, mode, state: "wait", samples: [], top: scrollerAtTop(target, root), maxMove: 0 };
    };

    // 돌려주는 값: 이 움직임을 시트가 가져갔는가(터치면 preventDefault)
    const move = (x: number, yy: number): boolean => {
      if (!st || st.state === "none") return false;
      const dx = x - st.x0;
      const dy = yy - st.y0;
      st.maxMove = Math.max(st.maxMove, Math.hypot(dx, dy));
      if (st.state === "wait") {
        if (st.mode === "top") {
          // 3~4px 뒤에 정한다(브라우저가 스크롤을 잡기 전). 1px 흔들림으로 누르기를 빼앗지 않게.
          if (Math.hypot(dx, dy) < TOP_LOCK_PX) return false;
          st.state = st.top && dy > 0 && Math.abs(dy) >= Math.abs(dx) ? "sheet" : "none";
        } else {
          if (Math.hypot(dx, dy) < LOCK_PX) return false;
          st.state = Math.abs(dy) > Math.abs(dx) ? "sheet" : "none";
        }
        if (st.state === "none") return false;
        st.lockDy = dy; // 정하는 데 쓴 만큼 튀지 않게
        // 움직이는 중에 잡으면 그 자리에서 멈추고 거기서부터 따라온다(set 은 진행 중 애니메이션을 멈추지 않는다)
        o.current.y.stop();
        st.base = o.current.y.get();
      }
      const { min, max } = o.current.bounds();
      let next = st.base + (dy - st.lockDy);
      // 한계 밖은 고무줄처럼 덜 따라온다(손잡이 dragElastic 0.15 와 비슷한 느낌)
      if (next < min) next = min - (min - next) * 0.15;
      if (next > max) next = max + (next - max) * 0.15;
      o.current.y.set(next);
      const t = performance.now();
      st.samples.push({ t, y: yy });
      while (st.samples.length > 2 && t - st.samples[0].t > 100) st.samples.shift();
      return true;
    };

    const end = (cancelled = false) => {
      if (st?.state === "sheet") {
        const s = st.samples;
        const a = s[0];
        const b = s[s.length - 1];
        const now = performance.now();
        // 멈췄다 놓으면(마지막 움직임 뒤 80ms 넘게) 속도 0 — 옛 속도로 튀지 않게. 취소도 0.
        const v = !cancelled && a && b && b.t > a.t && now - b.t <= 80 ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
        if (st.maxMove >= LOCK_PX) swallowClickUntil = now + 400;
        o.current.onRelease(v);
      }
      st = null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return (st = null), undefined;
      begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!st || e.touches.length !== 1) return;
      if (move(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
    };
    // 마우스(PC 미리보기·시험용). 터치는 위 touch 이벤트가 맡는다.
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      begin(e.clientX, e.clientY, e.target);
      const mv = (ev: PointerEvent) => move(ev.clientX, ev.clientY);
      const up = () => {
        window.removeEventListener("pointermove", mv);
        window.removeEventListener("pointerup", up);
        end();
      };
      window.addEventListener("pointermove", mv);
      window.addEventListener("pointerup", up);
    };
    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < swallowClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    const onTouchEnd = () => end();
    const onTouchCancel = () => end(true);
    root.addEventListener("touchend", onTouchEnd);
    root.addEventListener("touchcancel", onTouchCancel);
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("click", onClickCapture, true);
    return () => {
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchCancel);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("click", onClickCapture, true);
    };
  }, [ref]);
}
