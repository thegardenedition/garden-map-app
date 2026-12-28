/* eslint-disable @typescript-eslint/no-explicit-any -- 네이버 지도 JS SDK는 공식 타입 정의가 없는 전역 스크립트라 any가 불가피하다 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Script from "next/script";
import type { Place, ProjectPin } from "@/lib/types";
import { SUB_DEFS, formatDistance } from "@/lib/types";
import { AD_INFO_EVENT, PARTNER_GUIDE_URL, PIN_INK, PIN_PICKED, RHYTHM_TIP_RATIO, SPONSOR_LABEL, rhythmProjectPinSvg } from "@/lib/icons";

/*
 * [네이버 지도로 전환 — 대표 12-18 「네이버로 정하고 진행해」]
 * 카카오 지도는 바탕색을 바꾸는 공식 기능이 없어서, 대표가 정한 회녹 바탕(네이버 Style Editor
 * 「정원지도 회녹」)을 입히려고 네이버 Maps(GL)로 옮겼다. 핀은 리듬 판(12-16 확정)이다.
 *  - 멀리(줌 12 이하): 가까운 핀을 숫자 묶음으로
 *  - 중간(13~14): 핀만
 *  - 가까이(15 이상): 핀 + 이름
 * 네이버 SDK에는 묶음(클러스터러)이 없어 화면 픽셀 거리로 직접 묶는다(groupPins).
 *
 * [레벨] 앱의 나머지(store·queries·page)는 카카오 레벨(숫자가 클수록 넓게)로 생각한다.
 * 그 파일들을 건드리지 않으려고 이 파일 경계에서만 바꾼다: 카카오 레벨 = 20 − 네이버 줌.
 */

declare global {
  interface Window {
    naver: any;
    navermap_authFailure?: () => void;
    gmNaverReady?: () => void;
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID ?? "";
const STYLE_ID = process.env.NEXT_PUBLIC_NAVER_MAP_STYLE_ID ?? "";

const toLevel = (zoom: number) => 20 - zoom;
const toZoom = (level: number) => 20 - level;

// 첫 화면: 서울 남부~경기 북부(데이터가 가장 촘촘한 구간).
// [12-20 첫 화면 배율] 네이버 지도처럼 동네 배율로 연다 — 예전 level 9(휴대폰은 10)는 숫자 원만 가득했다.
// 휴대폰·PC 모두 줌 14(이름까지 보임). 위치는 내 위치가 아니라 업체가 가장 촘촘한 서초 — 위치를 서버에 보내지 않는다.
const SEOUL_METRO = { lat: 37.49, lng: 127.02, level: 6 };
const KOREA_SW = { lat: 33.05, lng: 125.05 };
const KOREA_NE = { lat: 38.62, lng: 129.62 };

// 고른 핀을 시트 위 띠 가운데에 놓을 때, 시트를 못 찾으면 쓰는 대비값(화면 높이 비율).
const SELECTED_PIN_SHEET_VH = 0.3; // 시트를 못 잴 때만 쓰는 어림값(실제 높이는 min(30%, 280px))

const TIER_MID_ZOOM = 13;
const TIER_NEAR_ZOOM = 14; // 12-20: 15→14 — 첫 화면(줌 14)부터 이름이 보이게. 겹치는 이름은 이름표 자리 계산이 숨긴다
// 이 픽셀 안에 들어온 핀은 한 묶음이 된다. 가까울수록 좁게 — 가까이에서는 핀이 다 보여야 한다.
const GROUP_RADIUS_PX = { far: 64, mid: 40, near: 40 } as const; // 닿는 원은 groupPins 가 한 번 더 합친다
const PIN_W = 26;
const PINNED_NUMBERS = 10;
const AD_RING = "#8FB07A"; // 광고 핀 바깥 테(연두) — 대표 12-20 선택
const EMPTY_IDS: string[] = [];
const BRAND = "#0F2E20"; // [12-20] 아주 짙은 초록(대표 지시, 먹색 대체)

function isTouchCapable(): boolean {
  if (typeof window === "undefined") return false;
  return navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// 업체 이름은 바깥 자료라 그대로 HTML에 넣지 않는다.
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

// [핀 전면 개편 12-20 · A+C] 가이드북 번호 점 + 이름 알약. 카드에 있는 곳은 카드와 같은 번호(01·02…),
// 나머지는 작은 먹색 점으로 물러난다. 가까이(near)에서는 점 오른쪽에 이름 알약. 고른 곳만 녹슨 붉은색.
const PIN_CSS = `
.gm-pn{position:relative;display:grid;place-items:center;cursor:pointer;line-height:0}
.gm-dt{position:absolute;display:block;line-height:0;transform-origin:50% 94%;transition:transform 120ms ease-out}
.gm-dt svg{display:block;overflow:visible}
/* [12-24 디자인 점검 ②] 네이버 바탕 글씨(회색·후광)와 구별되게 우리 업체 이름만 진하게 + 종이색 띠 */
.gm-lb{position:absolute;left:calc(50% + var(--r) + 4px);top:var(--hy);transform:translateY(-50%);white-space:nowrap;font:700 12px/1.3 Pretendard,sans-serif;letter-spacing:0;color:${PIN_INK};background:rgba(247,245,240,.94);padding:1px 5px;box-shadow:0 0 0 1px rgba(15,46,32,.16);pointer-events:none}
.gm-on .gm-lb{font:700 14px/1.3 Pretendard,sans-serif;background:${PIN_INK};color:#F7F5F0;padding:5px 12px;border-radius:999px;text-shadow:none}
.gm-lb.gm-lb-l{left:auto;right:calc(50% + var(--r) + 5px)}
/* [대표 12-27 「추천대로」, 디자인 진단] 광고 핀: 사진 원 26 + 테(바깥 34, 고른 핀과 같은 크기) · 겹치면 20. 누르는 영역은 다른 핀처럼 40px, 좌표는 그 가운데. */
.gm-sp{position:relative;display:grid;place-items:center;width:40px;height:40px;cursor:pointer}
/* [대표 12-20 「연두 겹테」] 광고 핀은 그림 없이 테두리로만 — 종이색 얇은 테 + 바깥 연두 테. 연두(AD_RING)는 지도에서 광고에만 쓴다. */
.gm-sp-ph{position:relative;z-index:1;flex:none;width:26px;height:26px;border-radius:50%;box-shadow:0 0 0 2px #F7F5F0,0 0 0 4px ${AD_RING},0 3px 8px 3px rgba(15,46,32,.22);background:${PIN_INK} center/cover no-repeat}
/* 이름표는 보통 핀과 같은 700 글자 + 종이색 띠 */
.gm-sp-tx{position:absolute;left:calc(50% + 21px);top:50%;transform:translateY(-50%);white-space:nowrap;font:700 12px/1.3 Pretendard,sans-serif;color:${PIN_INK};background:rgba(247,245,240,.94);padding:1px 5px;box-shadow:0 0 0 1px rgba(15,46,32,.16);pointer-events:none}
.gm-sp-c .gm-sp-ph{width:20px;height:20px}
/* 사진이 없으면 글자 대신 가운데 흰 점 8px — 업체 핀 속점과 같은 「한 곳」 뜻이라 숫자 빠진 묶음으로 읽히지 않는다 */
.gm-sp-np::after{content:"";position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:#fff}
.gm-tip{display:none;position:absolute;left:50%;bottom:calc(100% + 2px);transform:translateX(-50%);max-width:260px;background:#fff;color:#0F2E20;padding:8px 12px;font:600 14px/1.45 Pretendard,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);white-space:nowrap;pointer-events:none;line-height:1.45}
.gm-tip b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis}
.gm-tip span{display:block;color:#56625A;font-weight:400;font-size:12px;overflow:hidden;text-overflow:ellipsis}
@media (hover:hover) and (pointer:fine){.gm-pn:not(.gm-on):hover .gm-dt{transform:scale(1.2)}.gm-pn:not(.gm-on):hover .gm-tip{display:block}}
/* 고른 핀은 눌린 점(28.8px, 마우스 hover·손가락 gm-press)에서 작아지지 않게 .85 에서 시작 — PC·휴대폰 모두(디자인 진단 12-27·12-29).
   PC 는 고른 핀에 hover 확대를 꺼서 커서 밑에 새로 태어난 핀이 꿀렁이지 않게. 카드 넘김(gm-land 없음)은 .7 그대로 */
.gm-land.gm-in .gm-dt{animation-name:gmPinDropH}
@keyframes gmPinDropH{0%{transform:scale(.85)}100%{transform:none}}
/* [묶음 원 보완 12-20] 외부 지도 스킬(maplibre·mapbox cartography) 기준: 색만으로 구별하지 말고 크기·채움으로 위계를,
   테두리는 얇게, 바닥에 붙은 그림자로 지도 위에 놓인 느낌을. 100곳 이상은 테두리를 굵게. 먹색 채움은 카드 번호 네모(.gm-no)에 양보한다 — 둘이 헷갈리지 않게. */
.gm-cl-hit{position:relative;cursor:pointer}
.gm-cl-n{position:absolute;left:0;right:0;text-align:center;color:#fff;font-weight:800;line-height:1;font-family:Pretendard,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.02em;pointer-events:none}
/* [12-20 애플 검사 ②] 누른 핀은 튀지 않고 곧장 커져 멈춘다 — 튕김은 던진 동작에만 */
/* [12-27 핀 누름 모션] 상자 가운데가 아니라 핀 끝(땅)에서 커지게 .gm-dt 에 건다. 이름표는 핀이 선 뒤 옆에서 붙고,
   땅에 한 번 퍼지는 고리가 「여기」를 짚는다(한 번만). fill 은 backwards — 끝난 뒤 :active·hover 확대를 막지 않게. */
/* 디자인 진단 12-27: 투명·위치 이동 없이 .7(=24/34)→1 — 누른 핀이 그 자리에서 커진다(깜박 없음). 고른 곳이 정말 바뀐 때만 gm-in 을 붙인다. */
.gm-in .gm-dt{animation:gmPinDrop .24s cubic-bezier(.2,.8,.2,1) backwards}
@keyframes gmPinDrop{0%{transform:scale(.7)}100%{transform:none}}
.gm-in .gm-lb{animation:gmLbIn .2s cubic-bezier(.2,.8,.2,1) .1s backwards}
@keyframes gmLbIn{0%{opacity:0;translate:-4px 0}100%{opacity:1;translate:0 0}}
.gm-dt svg{position:relative}
/* 고리는 지도가 도착한 뒤(--ld) 시작한다. 크기는 ease-out, 투명도는 고르게 빠진다. */
.gm-land .gm-dt::before{content:"";position:absolute;left:50%;top:94%;width:30px;height:10px;margin:-5px 0 0 -15px;border:2px solid ${PIN_PICKED};border-radius:50%;opacity:0;pointer-events:none;animation:gmLand .45s cubic-bezier(.2,.8,.2,1) var(--ld,.12s),gmLandFade .45s linear var(--ld,.12s)}
@keyframes gmLand{0%{transform:scale(.3)}100%{transform:scale(1.6)}}
@keyframes gmLandFade{0%{opacity:.8}100%{opacity:0}}
/* [12-20 애플 검사 ①] 손가락이 닿는 순간 반응 */
/* [12-29 애플 검사] 아이폰 사파리·네이버 지도 터치에선 :active 가 안 켜질 수 있어 손이 닿을 때 gm-press 를 직접 붙인다 */
.gm-pn:active .gm-dt,.gm-pn.gm-press .gm-dt{transform:scale(1.2);transition-duration:0s}
.gm-sp .gm-sp-ph{transition:transform 120ms ease-out}
.gm-sp:active .gm-sp-ph,.gm-sp.gm-press .gm-sp-ph{transform:scale(1.08);transition-duration:0s}
@media (prefers-reduced-motion:reduce){.gm-in .gm-dt,.gm-in .gm-lb{animation:none}.gm-land .gm-dt::before{display:none}.gm-dt,.gm-sp .gm-sp-ph{transition:none}}
`;

// 점 지름: 번호 없는 곳 12 · 카드 번호 26(네모 — 동그란 묶음 원과 구별) · 고른 곳 34. 누르는 영역은 최소 28px.
// [12-20 핀 정리] 지도 이름표는 짧게 — 법인 표기를 떼고 12자 넘으면 줄임(전체 이름은 카드·목록·상세에).
function shortName(name: string): string {
  const s = name.replace(/^\s*(\(주\)|㈜|주식회사)\s*|\s*(\(주\)|㈜|주식회사)\s*$/g, "").trim() || name;
  return [...s].length > 12 ? [...s].slice(0, 11).join("") + "…" : s;
}

// [대표 12-26 「물방울 핀으로」, 시안 BVXnR7RUiCdn2vxQxNxs5t] 물방울 핀: viewBox 24×33, 끝 y=31 이 좌표, 머리 가운데 y=11.5.
const DROP_PATH = "M12 31 C12 31 2 19.5 2 11.5 C2 5.7 6.5 1.5 12 1.5 C17.5 1.5 22 5.7 22 11.5 C22 19.5 12 31 12 31 Z";
const DROP_BACK = "#5E7A6B"; // 겹친 핀의 뒤 핀
const dropH = (w: number) => (w * 33) / 24;
function dropSvg(w: number, fill: string, dot: boolean): string {
  return (
    `<svg width="${w}" height="${dropH(w).toFixed(1)}" viewBox="0 0 24 33" aria-hidden="true">` +
    `<ellipse cx="12" cy="31.6" rx="4.5" ry="1.4" fill="rgba(15,46,32,.28)"/>` +
    `<path d="${DROP_PATH}" fill="${fill}" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>` +
    (dot ? `<circle cx="12" cy="11.5" r="3.6" fill="#fff"/>` : "") +
    `</svg>`
  );
}
// 그림 맨 아래가 아니라 물방울 끝(31/33)이 좌표에 오도록 앵커를 잡는다. 누르는 영역은 최소 40px.
function dropBox(w: number) {
  const h = dropH(w);
  const hitW = Math.max(w, 40);
  const hitH = Math.max(Math.ceil(h) + 2, 40);
  const top = hitH - h - 1;
  return { h, hitW, hitH, top, left: (hitW - w) / 2, ax: hitW / 2, ay: top + (h * 31) / 33, headY: top + (h * 11.5) / 33 };
}

function pinHtml(place: Place, opts: { label: boolean | "left"; selected: boolean; enter?: boolean; land?: string }): { html: string; hit: number; ax: number; ay: number } {
  const w = opts.selected ? 34 : 24; // 한 곳 24px · 고른 곳 34px
  const b = dropBox(w);
  const sub = SUB_DEFS[place.categoryDepth1]?.find((s) => s.id === place.categoryDepth2)?.label ?? "";
  const meta = [sub, formatDistance(place.distanceM), place.address].filter(Boolean).join(" · ");
  return {
    html:
      `<div class="gm-pn${opts.selected ? " gm-on" : ""}${opts.enter ? " gm-in" : ""}${opts.land ? " gm-land" : ""}" style="${opts.land ? `--ld:${opts.land};` : ""}width:${b.hitW}px;height:${b.hitH}px;--r:${w / 2}px;--hy:${b.headY.toFixed(1)}px">` +
      `<span class="gm-dt" style="left:${b.left}px;top:${b.top.toFixed(1)}px">${dropSvg(w, opts.selected ? PIN_PICKED : PIN_INK, true)}</span>` +
      (opts.label || opts.selected ? `<span class="gm-lb${opts.label === "left" ? " gm-lb-l" : ""}">${esc(shortName(place.placeName))}</span>` : "") +
      `<span class="gm-tip"><b>${esc(place.placeName)}</b>${meta ? `<span>${esc(meta)}</span>` : ""}</span>` +
      "</div>",
    hit: b.hitH,
    ax: b.ax,
    ay: b.ay,
  };
}

// 광고업체(partner "ad") 사진 핀: 둥근 대표 사진 + 이름·분야. 사진이 없으면 첫 글자 원.
// 숫자 원에 묶지 않고 어느 줌에서든 이름과 함께 보인다(마스터 플랜 파트너 「클러스터 우회」).
// [지난번 본 곳 — 대표 12-20] 마지막으로 본 지도 가운데·줌을 이 기기에만 저장해 다음에 그 자리로 연다.
// 서버로 보내지 않는다(위치정보 아님: 사용자가 본 화면일 뿐). ?lat&lng 링크로 오면 그 링크가 이긴다.
const LAST_VIEW_KEY = "gm-last-view";
const AD_NOTICE_OFF_KEY = "gm-ad-notice-off"; // 「광고 안내 다시 보지 않기」(이 기기만)
function adNoticeOff() {
  try { return localStorage.getItem(AD_NOTICE_OFF_KEY) === "1"; } catch { return false; }
}
function readLastView(): { lat: number; lng: number; z: number } | null {
  try {
    if (/[?&]lat=/.test(window.location.search)) return null;
    const v = JSON.parse(localStorage.getItem(LAST_VIEW_KEY) ?? "null");
    const ok =
      v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.z) &&
      v.lat > KOREA_SW.lat && v.lat < KOREA_NE.lat && v.lng > KOREA_SW.lng && v.lng < KOREA_NE.lng && v.z >= 7 && v.z <= 19;
    return ok ? { lat: v.lat, lng: v.lng, z: v.z } : null;
  } catch {
    return null; // 저장소를 막아 둔 브라우저면 기본 첫 화면
  }
}
function saveLastView(lat: number, lng: number, z: number) {
  try {
    localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({ lat: +lat.toFixed(4), lng: +lng.toFixed(4), z: Math.round(z) }));
  } catch {
    /* 저장 못 해도 지도는 그대로 */
  }
}

const SP_D = 34; // 광고 핀 바깥 지름(사진 26 + 테 4×2)
const SP_S = 28; // 다른 광고 핀·묶음 머리와 겹칠 때 쓰는 작은 원(사진 20 + 테, 이름 없이)
const SP_HIT = 40; // 누르는 영역 — 앵커는 그 가운데
function sponsorPinHtml(place: Place, full: boolean, named: boolean): string {
  const photo = place.photoUrl && /^https:\/\//.test(place.photoUrl) ? place.photoUrl : null; // 바깥 주소는 https 만
  const ph = photo
    ? `<span class="gm-sp-ph" style="background-image:url('${esc(photo).replace(/[()]/g, encodeURIComponent)}')"></span>`
    : `<span class="gm-sp-ph gm-sp-np"></span>`; // 사진이 없으면 글자 없이 먹색 원 + 흰 점(연두 겹테는 그대로)
  // [대표 12-20 「네이버처럼 최소로」] 지도 핀은 사진 모양으로만 구별, 글자 표시는 목록·상세의 작은 「광고」 상자와 화면 읽기용 이름표에만.
  const label = `${SPONSOR_LABEL} ${esc(place.placeName)}`;
  if (!full) return `<div class="gm-sp gm-sp-c" title="${label}" aria-label="${label}">${ph}</div>`;
  // [12-20 「핀 지저분」] 알약 테두리를 걷고 다른 이름표와 같은 12px 글자로 — 광고가 1위 핀보다 세 보이지 않게, 구별은 사진이.
  return `<div class="gm-sp" aria-label="${label}">${ph}${named ? `<span class="gm-sp-tx">${esc(shortName(place.placeName))}</span>` : ""}</div>`; // [대표 12-20 「네이버와 동일」] 네이버 광고 핀처럼 글자 없이 생김새(겹테)로만 구별, 크기는 일반 핀보다 조금 큰 정도
}

const PIN_HALF = 13;
// 개수가 많아도 56px 에서 멈춘다 — 휴대폰에서 원 하나가 화면을 덮지 않게.
// 12-20: 크기는 세 단계만(10 미만·100 미만·그 이상) — 매끈한 비례보다 한눈에 구별된다.
// 이름표 폭(px). 캔버스로 실제 글자를 잰다 — 고정 130px 로 가정하면 짧은 이름은 괜히 숨고 긴 이름은 겹친다.
let measureCtx: CanvasRenderingContext2D | null = null;
function labelWidth(text: string, size: number): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * size;
  measureCtx.font = `700 ${size}px Pretendard, sans-serif`; // 지도 이름표는 모두 700(12-27)
  return Math.ceil(measureCtx.measureText(text).width);
}

// [12-26 물방울 묶음] 2~4곳은 24px 핀을 8px씩 겹쳐(최대 3개, 뒤 핀은 속점 없이), 5곳부터는 핀 머리에 숫자.
// 크기 세 단계 28·34·44(디자인 진단 12-26). 묶음 가운데가 좌표에 온다.
const stackCount = (count: number) => Math.min(count, 3);
const clusterSize = (count: number) => (count <= 4 ? 24 + 8 * (stackCount(count) - 1) : count < 10 ? 28 : count < 100 ? 34 : 44);
const clusterPinW = (count: number) => (count <= 4 ? 24 : clusterSize(count));

// 1~999는 그대로, 1,000부터 「1.2천」 — 소수 첫째 자리 아래는 버려서 실제보다 많아 보이지 않게, 「1.0천」은 「1천」.
export function countLabel(n: number): string {
  if (n < 1000) return String(n);
  const t = Math.floor(n / 100) / 10;
  return `${Number.isInteger(t) ? t.toFixed(0) : t.toFixed(1)}천`;
}

function clusterHtml(count: number): { html: string; hit: number; ax: number; ay: number } {
  const label = `업체 ${count.toLocaleString("ko-KR")}곳, 눌러서 펼치기`;
  if (count <= 4) {
    const k = stackCount(count);
    const gw = clusterSize(count);
    const b = dropBox(24);
    const hitW = Math.max(gw, 44);
    const x0 = (hitW - gw) / 2;
    let pins = "";
    for (let i = 0; i < k; i++) pins += `<span class="gm-dt" style="left:${x0 + 8 * i}px;top:${b.top.toFixed(1)}px">${dropSvg(24, i === k - 1 ? PIN_INK : DROP_BACK, i === k - 1)}</span>`;
    return { html: `<div class="gm-cl-hit" role="button" aria-label="${label}" title="${label}" style="width:${hitW}px;height:${b.hitH}px">${pins}</div>`, hit: b.hitH, ax: hitW / 2, ay: b.ay };
  }
  const w = clusterSize(count);
  const b = dropBox(w);
  const hitW = Math.max(w, 44);
  const text = countLabel(count);
  const fs = count >= 1000 ? 13 : w === 44 ? 15 : w === 34 ? 14 : 13;
  return {
    html:
      `<div class="gm-cl-hit" role="button" aria-label="${label}" title="${label}" style="width:${hitW}px;height:${b.hitH}px">` +
      `<span class="gm-dt" style="left:${(hitW - w) / 2}px;top:${b.top.toFixed(1)}px">${dropSvg(w, PIN_INK, false)}</span>` +
      `<span class="gm-cl-n" style="top:${(b.headY - fs / 2).toFixed(1)}px;font-size:${fs}px">${text}</span></div>`,
    hit: b.hitH,
    ax: hitW / 2,
    ay: b.ay,
  };
}

export interface PinGroup<T> {
  x: number;
  y: number;
  members: T[];
}

// [12-20 지도 개선] 세계 픽셀 격자 칸으로 묶는다. 예전엔 「먼저 온 핀이 기준점」이라 지도를 조금만 끌어도
// 묶음 위치·숫자가 튀었다. 격자는 줌이 같으면 칸이 고정이라 끌어도 그대로다. 원은 무리의 가운데(평균)에 둔다.
export function groupPins<T>(points: { item: T; x: number; y: number }[], radius: number): PinGroup<T>[] {
  const cells = new Map<string, { sx: number; sy: number; members: T[] }>();
  for (const p of points) {
    const k = `${Math.floor(p.x / radius)}:${Math.floor(p.y / radius)}`;
    const c = cells.get(k);
    if (c) {
      c.sx += p.x;
      c.sy += p.y;
      c.members.push(p.item);
    } else cells.set(k, { sx: p.x, sy: p.y, members: [p.item] });
  }
  const groups: PinGroup<T>[] = [...cells.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, c]) => ({ x: c.sx / c.members.length, y: c.sy / c.members.length, members: c.members }));
  // 숫자 원은 개수만큼 커지므로, 원이 이웃(원이나 핀)과 닿으면 큰 쪽으로 합친다. 더 닿는 게 없을 때까지.
  const half = (g: PinGroup<T>) => (g.members.length > 1 ? clusterSize(g.members.length) / 2 : PIN_HALF);
  // 물방울은 끝이 좌표라 머리는 위에 있다 — 머리 가운데(높이의 59% 위)끼리 거리를 잰다.
  const headUp = (g: PinGroup<T>) => dropH(g.members.length > 1 ? clusterPinW(g.members.length) : 24) * 0.59;
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length && !merged; j++) {
        const a = groups[i];
        const b = groups[j];
        if (Math.hypot(a.x - b.x, a.y - headUp(a) - (b.y - headUp(b))) >= half(a) + half(b) + 2) continue;
        const [big, small] = a.members.length >= b.members.length ? [a, b] : [b, a];
        const n = big.members.length + small.members.length;
        big.x = (big.x * big.members.length + small.x * small.members.length) / n;
        big.y = (big.y * big.members.length + small.y * small.members.length) / n;
        big.members.push(...small.members);
        groups.splice(groups.indexOf(small), 1);
        merged = true;
      }
    }
  }
  return groups;
}

export interface MapCanvasHandle {
  panTo: (lng: number, lat: number, level?: number) => void;
}

export default function MapCanvas({
  places,
  selectedPlaceId,
  previewPlaceId = null,
  numbered = EMPTY_IDS,
  previewPan = false,
  onSelectPlace,
  onPrefetchPlace,
  focusTrigger,
  focusCoords,
  topInset = 8,
  focusAccuracy,
  focusRadius,
  urlFocus,
  isDesktop = false,
  projectPins = [],
  onUserPan,
  onViewportChange,
}: {
  places: Place[];
  selectedPlaceId: string | null;
  previewPlaceId?: string | null; // 아래 카드에서 지금 보고 있는 곳 — 고른 핀과 같은 모양으로 띄운다
  numbered?: string[]; // 아래 카드 순서(placeId). 이 곳들의 핀에 카드와 같은 번호를 단다
  previewPan?: boolean; // 핀이 위 막대·아래 시트에 가려 있으면 지도를 살짝 민다(탐색 모드는 끈다: 밀면 목록이 다시 불려 카드가 바뀐다)
  onSelectPlace: (id: string) => void;
  onPrefetchPlace?: (place: Place) => void;
  focusTrigger: number; // 값이 바뀔 때마다 이동(검색 완료 또는 위치 확인 신호)
  focusCoords?: { lat: number; lng: number } | null; // 있으면 첫 결과 대신 이 좌표로 이동
  topInset?: number; // 휴대폰은 검색바·분류가 지도 위를 덮는다 — 그 아래부터 지도 위 단추를 둔다
  focusAccuracy?: number | null; // 브라우저가 알려준 위치 오차(m). 오차 원 크기에 쓴다.
  focusRadius?: number | null; // 반경 검색 중이면 그 반경(m). 지도를 이 범위에 맞춘다.
  urlFocus?: { lat: number; lng: number } | null; // 주소의 ?lat&lng. 지도가 만들어진 뒤 한 번만 그 좌표로 연다.
  isDesktop?: boolean; // 데스크탑에서는 Ctrl+스크롤로만 확대/축소(웹플로 페이지 안 임베드라 페이지 스크롤과 다툰다)
  projectPins?: ProjectPin[];
  onUserPan?: (center: { lat: number; lng: number }) => void; // 손으로 끌어 옮겼을 때만
  onViewportChange?: (viewport: { bbox: [number, number, number, number]; level: number }) => void;
}) {
  const numberOf = useMemo(() => new Map(numbered.map((id, i) => [id, i + 1])), [numbered]);
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const selectedMarkerRef = useRef<any>(null);
  const lastPreviewDrawnRef = useRef<string | null>(null); // 카드 핀으로 마지막에 그린 곳 — 같은 곳을 다시 그릴 땐 움직이지 않는다
  const previewMarkerRef = useRef<any>(null);
  const previewSideRef = useRef<true | "left">(true);
  const selectedSideRef = useRef<true | "left">(true); // 고른 핀 이름표 방향 — 끌고 난 뒤 다시 잰다
  // 지금 카드 핀의 이름표가 지도 오른쪽 끝을 넘으면 왼쪽에 단다 — 끝에 걸린 핀의 이름이 잘리지 않게(디자인 진단 12-26).
  const previewLabelSide = (place: Place): true | "left" => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    const div = mapDivRef.current;
    const b = map?.getBounds();
    if (!N || !map || !div || !b) return true;
    const proj = map.getProjection();
    const x = proj.fromCoordToOffset(new N.LatLng(place.coordinates[1], place.coordinates[0])).x - proj.fromCoordToOffset(new N.LatLng(b.getNE().lat(), b.getSW().lng())).x;
    return x + 22 + labelWidth(shortName(place.placeName), 14) + 24 > div.clientWidth - 8 ? "left" : true;
  };
  const projectMarkersRef = useRef<any[]>([]);
  const userMarkerRef = useRef<any>(null);
  const accuracyCircleRef = useRef<any>(null);
  const searchCircleRef = useRef<any>(null);
  const hintRef = useRef<HTMLDivElement | null>(null);
  const adBtnRef = useRef<HTMLButtonElement | null>(null); // 「광고 안내 ✕」
  const [adSheet, setAdSheet] = useState<0 | 1 | 2>(0); // 0 닫힘 · 1 안내창 · 2 「광고 알아보기」 펼침
  // 상세의 「광고ⓘ」를 누르면 같은 안내창을 설명 펼친 채로 연다(네이버와 같은 동작).
  useEffect(() => {
    const open = () => setAdSheet(2);
    window.addEventListener(AD_INFO_EVENT, open);
    return () => window.removeEventListener(AD_INFO_EVENT, open);
  }, []);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDesktopRef = useRef(isDesktop);
  const onUserPanRef = useRef(onUserPan);
  const onViewportChangeRef = useRef(onViewportChange);
  const onSelectPlaceRef = useRef(onSelectPlace);
  const onPrefetchPlaceRef = useRef(onPrefetchPlace);
  const lastAnimatedSelectionRef = useRef<string | null>(null);
  // 12-20 점검 1: 상세를 열기 전 지도 위치. 닫을 때 돌아간다 — 안 그러면 확대된 화면 기준으로 목록이 다시 불려 903곳이 3곳이 된다.
  const savedViewRef = useRef<{ center: any; zoom: number } | null>(null);
  // 12-20 점검 2: 검색을 누른 순간엔 결과가 아직 없다. 결과가 바뀌어 오면 그때 전체가 들어오게 맞춘다.
  const pendingFitRef = useRef<{ placesAt: Place[]; until: number } | null>(null);
  const lastFitAtRef = useRef(0); // 맞추기(애니메이션) 직후 카드 핀 밀기(panBy)가 끼어들면 확대가 끊긴다
  const appliedUrlFocusRef = useRef<string | null>(null);
  // 이미 받아 둔 스크립트(페이지 안 이동)면 처음부터 준비된 것으로 본다.
  const [sdkReady, setSdkReady] = useState(() => typeof window !== "undefined" && Boolean(window.naver?.maps?.jsContentLoaded));
  const [mapReady, setMapReady] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
  // 지도가 멈출 때마다(idle) 올려서 핀 묶음을 다시 계산하게 한다.
  const [viewTick, setViewTick] = useState(0);

  useEffect(() => {
    isDesktopRef.current = isDesktop;
    onUserPanRef.current = onUserPan;
    onViewportChangeRef.current = onViewportChange;
    onSelectPlaceRef.current = onSelectPlace;
    onPrefetchPlaceRef.current = onPrefetchPlace;
  });

  useEffect(() => {
    if (document.getElementById("gm-pin-styles")) return;
    const style = document.createElement("style");
    style.id = "gm-pin-styles";
    style.textContent = PIN_CSS;
    document.head.appendChild(style);
  }, []);

  useEffect(() => {
    window.navermap_authFailure = () => setAuthFailed(true);
    // maps.js 가 로드돼도 gl 하위 모듈은 그 뒤에 따로 받는다. 다 받은 뒤 부르는 callback 을 기다린다.
    window.gmNaverReady = () => setSdkReady(true);
  }, []);

  // 데스크톱(마우스): 그냥 스크롤은 페이지 몫이라 지도는 Ctrl+스크롤·확대 단추로만 확대한다.
  useEffect(() => {
    mapRef.current?.setOptions({ scrollWheel: !(isDesktop && !isTouchCapable()) });
  }, [isDesktop, mapReady]);

  // 지도 만들기
  useEffect(() => {
    if (!sdkReady || !mapDivRef.current || mapRef.current) return;
    const N = window.naver.maps;
    const onDesktop = isDesktopRef.current;
    const lastView = readLastView();
    const map = new N.Map(mapDivRef.current, {
      gl: true,
      ...(STYLE_ID ? { customStyleId: STYLE_ID } : {}),
      center: new N.LatLng(lastView?.lat ?? SEOUL_METRO.lat, lastView?.lng ?? SEOUL_METRO.lng),
      zoom: lastView?.z ?? toZoom(SEOUL_METRO.level),
      // 국토 밖(북한·중국·일본)이 화면을 채우지 않게: 가장 넓게 봐도 대한민국까지만.
      // 12-25: 휴대폰은 7보다 못 넓혀 전국 검색 결과(제주~속초)가 화면 밖에 걸렸다 — 5까지 열고, 위 검색줄·아래 여백만큼 바깥을 조금 허용한다.
      maxBounds: onDesktop
        ? new N.LatLngBounds(new N.LatLng(KOREA_SW.lat, KOREA_SW.lng), new N.LatLng(KOREA_NE.lat, KOREA_NE.lng))
        : new N.LatLngBounds(new N.LatLng(KOREA_SW.lat - 0.75, KOREA_SW.lng - 0.65), new N.LatLng(KOREA_NE.lat + 0.8, KOREA_NE.lng + 0.68)),
      minZoom: onDesktop ? 7 : 5,
      scaleControl: true,
      logoControl: true,
      // 12-20: 오른쪽 아래는 지도 버튼 3단이 차지한다 — 로고·축척·안내는 왼쪽 아래에 모은다.
      scaleControlOptions: { position: N.Position.BOTTOM_LEFT },
      logoControlOptions: { position: N.Position.BOTTOM_LEFT },
      mapDataControl: false,
      // [12-24 디자인 점검 ④] 네이버 +/− 는 오른쪽 가운데, ◎는 오른쪽 아래라 따로 놀았다 — PC는 아래 우리 단추로 한 묶음.
      zoomControl: false,
      scrollWheel: !(onDesktop && !isTouchCapable()),
    });
    mapRef.current = map;
    // 네이버 Maps 약관 제7조⑤ 이용자 동의 안내 — 이용약관 제11조⑤ 시행(2027-01-19) 전까지. 대표 12-19: 로고 옆에 작게 한 줄.
    const providerNotice = new N.CustomControl(
      // 법무 12-20: 「제공」은 제3자 제공으로 읽혀 「네이버가 직접 수집」으로. 24px 터치 영역, 방침의 지도 단락(id="map-provider", 디자인 진단 12-20)으로.
      // 긴 문구는 휴대폰 폭에서 로고 옆에 다 안 들어가 560px 미만은 짧은 판(법무 기준 380px보다 넓게 잡음).
      `<a href="https://www.magazinegreen.co.kr/privacy-policy#map-provider" target="_top" aria-label="이 지도는 네이버 지도를 사용합니다. 지도를 열면 네이버가 접속 정보 일부를 직접 수집합니다. 매거진그린은 이 정보를 받지 않습니다. 개인정보처리방침에서 자세히 보기" style="display:block;margin:0 0 3px 4px;padding:5px 6px;background:rgba(255,255,255,.94);color:#4f5a54;font-size:10px;line-height:14px;text-decoration:underline;text-underline-offset:2px;white-space:nowrap">${window.innerWidth < 560 ? "네이버가 접속 정보 직접 수집 · 안내" : "네이버 지도 사용 · 지도를 열면 네이버가 접속 정보를 직접 수집해요 · 안내"}</a>`,
      { position: N.Position.BOTTOM_LEFT }
    );
    N.Event.once(map, "init", () => providerNotice.setMap(map)); // 컨트롤은 init 뒤에 붙여야 그려진다

    const emitViewport = () => {
      const b = map.getBounds();
      if (!b) return;
      const sw = b.getSW();
      const ne = b.getNE();
      onViewportChangeRef.current?.({ bbox: [sw.lng(), sw.lat(), ne.lng(), ne.lat()], level: toLevel(map.getZoom()) });
      setViewTick((t) => t + 1);
    };
    const listeners = [
      N.Event.addListener(map, "idle", emitViewport),
      N.Event.addListener(map, "idle", () => saveLastView(map.getCenter().lat(), map.getCenter().lng(), map.getZoom())),
      N.Event.addListener(map, "dragend", () => {
        savedViewRef.current = null; // 손으로 옮겼으면 닫을 때 되돌리지 않는다
        pendingFitRef.current = null; // 검색 결과 맞추기도 그만
        const c = map.getCenter();
        onUserPanRef.current?.({ lat: c.lat(), lng: c.lng() });
      }),
    ];

    const div = mapDivRef.current;
    const onWheel = (e: WheelEvent) => {
      if (!isDesktopRef.current || isTouchCapable()) return;
      if (!e.ctrlKey) {
        // 그냥 스크롤은 페이지로 흘려보내고 안내만 잠깐 보여 준다.
        if (hintRef.current) {
          hintRef.current.style.opacity = "1";
          if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
          hintTimerRef.current = setTimeout(() => {
            if (hintRef.current) hintRef.current.style.opacity = "0";
          }, 1100);
        }
        return;
      }
      e.preventDefault();
      map.setZoom(map.getZoom() + (e.deltaY < 0 ? 1 : -1), !prefersReducedMotion());
    };
    div.addEventListener("wheel", onWheel, { passive: false });

    setMapReady(true);
    emitViewport();

    const markers = markersRef.current;
    return () => {
      div.removeEventListener("wheel", onWheel);
      N.Event.removeListener(listeners);
      markers.forEach((m) => m.setMap(null));
      markers.clear();
      for (const r of [selectedMarkerRef, previewMarkerRef, userMarkerRef, accuracyCircleRef, searchCircleRef]) {
        r.current?.setMap(null);
        r.current = null;
      }
      projectMarkersRef.current.forEach((m) => m.setMap(null));
      projectMarkersRef.current = [];
      map.destroy();
      mapRef.current = null;
    };
  }, [sdkReady]);

  // [핀 그리기] 지도가 멈출 때마다·자료가 바뀔 때마다 화면 픽셀로 다시 묶는다.
  // 같은 열쇠(핀 id 또는 묶음 구성)는 마커를 다시 만들지 않아 화면이 깜박이지 않는다.
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    if (!N || !map) return;
    const zoom = map.getZoom();
    const tier = zoom < TIER_MID_ZOOM ? "far" : zoom < TIER_NEAR_ZOOM ? "mid" : "near";
    const proj = map.getProjection();
    // 세계 픽셀(지도를 끌어도 같은 곳은 같은 값). fromCoordToOffset 은 화면 기준이라 끌 때마다 격자가 밀린다.
    // 화면 1px 당 세계 좌표 비율을 두 점(가운데·북동 모서리)으로 잰다 — 2^줌 으로 가정하면 SDK 내부 배율과 어긋난다.
    const c0 = map.getCenter();
    const c1 = map.getBounds().getNE();
    const ws =
      Math.hypot(proj.fromCoordToOffset(c1).x - proj.fromCoordToOffset(c0).x, proj.fromCoordToOffset(c1).y - proj.fromCoordToOffset(c0).y) /
        Math.hypot(proj.fromCoordToPoint(c1).x - proj.fromCoordToPoint(c0).x, proj.fromCoordToPoint(c1).y - proj.fromCoordToPoint(c0).y) || Math.pow(2, zoom);
    const toW = (lat: number, lng: number) => {
      const p = proj.fromCoordToPoint(new N.LatLng(lat, lng));
      return { x: p.x * ws, y: p.y * ws };
    };
    const points: { item: Place; x: number; y: number }[] = [];
    for (const place of places) {
      // 고른 핀(없으면 지금 카드 핀)은 따로 그린다. 상세가 열리면 카드 핀은 안 그려지니 그 곳은 여기서 그대로 그린다(디자인 진단 12-27).
      if (place.placeId === (selectedPlaceId ?? previewPlaceId)) continue;
      const [lng, lat] = place.coordinates;
      if (!lat || !lng) continue;
      const o = toW(lat, lng);
      points.push({ item: place, x: o.x, y: o.y });
    }
    // [12-20 지도 개선] 고른 핀·카드 핀(이름표 포함) 밑에 깔리는 묶음·핀은 잠깐 비킨다 — 「01」 밑에 「151」이 비치지 않게.
    const covers: { x0: number; x1: number; y0: number; y1: number }[] = [];
    for (const id of [selectedPlaceId ?? previewPlaceId]) {
      const sp = id ? places.find((p) => p.placeId === id) : null;
      if (!sp) continue;
      const o = toW(sp.coordinates[1], sp.coordinates[0]);
      const lw = labelWidth(shortName(sp.placeName), 14) + 24;
      // 고른 핀도 끝에 서 있으면 이름표가 왼쪽에 붙는다. 지도가 움직이는 동안은 어긋나도 멈춘 뒤 다시 그릴 때 맞는다.
      const left = previewLabelSide(sp) === "left";
      covers.push({ x0: o.x - 30 - (left ? lw : 0), x1: o.x + 30 + (left ? 0 : lw), y0: o.y - 50, y1: o.y + 8 });
    }
    // 목록 앞 번호(01~10)는 묶지 않는다 — 넓게 볼 때 숫자 원 속에 들어가 목록과 지도가 끊겼다.
    // 40개를 다 빼면 한 동네에 번호 핀이 겹겹이 쌓여, 목록 첫 화면에 보이는 만큼만 뺀다.
    const pinned = (p: { item: Place }) => p.item.partner || (numberOf.get(p.item.placeId) ?? 99) <= PINNED_NUMBERS;
    const groups = [
      ...groupPins(points.filter((p) => !pinned(p)), GROUP_RADIUS_PX[tier]),
      ...points.filter(pinned).map((p) => ({ x: p.x, y: p.y, members: [p.item] })),
    ].filter((g) => !covers.some((c) => g.x > c.x0 && g.x < c.x1 && g.y > c.y0 && g.y < c.y1));
    // [12-24 디자인 점검 ①] 번호 핀은 묶지 않아서, 같은 건물 두 곳이면 04가 05를 덮었다. 앞 번호 자리를 두고
    // 뒤 번호를 오른쪽으로 30px씩 비켜 놓는다(네모 26px + 틈). 좌표는 그대로, 그리는 자리만 옮긴다.
    const shiftX = new Map<PinGroup<Place>, number>();
    const numbered = groups
      .filter((g) => g.members.length === 1 && !g.members[0].partner && numberOf.has(g.members[0].placeId))
      .sort((a, b) => numberOf.get(a.members[0].placeId)! - numberOf.get(b.members[0].placeId)!);
    const placedNum: { x: number; y: number }[] = [];
    for (const g of numbered) {
      let dx = 0;
      while (dx < 150 && placedNum.some((p) => Math.abs(p.x - (g.x + dx)) < 28 && Math.abs(p.y - g.y) < 28)) dx += 30;
      if (dx) {
        shiftX.set(g, dx);
        g.x += dx;
      }
      placedNum.push({ x: g.x, y: g.y });
    }
    const singles = groups.filter((g) => g.members.length === 1);
    // 광고 핀끼리 겹치면: 앞 순번(목록 번호 → placeId)은 사진+이름, 겹치는 뒤 순번은 작은 사진 원만.
    type Box = { x0: number; x1: number; y0: number; y1: number };
    const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    // [디자인 진단 12-27] 먼 축척에서 광고(z 90)가 묶음(z 2) 숫자를 덮지 않게: 묶음 머리와 겹치면 작은 원으로, 그래도 겹치면 묶음을 옆으로 비킨다.
    const clusters = groups.filter((g) => g.members.length > 1);
    const headBox = (g: PinGroup<Place>): Box => {
      const w = clusterSize(g.members.length);
      return { x0: g.x - w / 2, x1: g.x + w / 2, y0: g.y - dropH(clusterPinW(g.members.length)), y1: g.y };
    };
    const clusterHeads = clusters.map(headBox);
    const adFull = new Map<PinGroup<Place>, { full: boolean; rank: number }>();
    const adBoxes: Box[] = [];
    singles
      .filter((g) => g.members[0].partner)
      .sort((a, b) => (numberOf.get(a.members[0].placeId) ?? 999) - (numberOf.get(b.members[0].placeId) ?? 999) || (a.members[0].placeId < b.members[0].placeId ? -1 : 1))
      .forEach((g, rank) => {
        const fullBox = { x0: g.x - (SP_D / 2 + 5), x1: g.x + (SP_D / 2 + 5) + (isDesktopRef.current ? labelWidth(shortName(g.members[0].placeName), 12) + 16 + 4 : 0), y0: g.y - (SP_D / 2 + 5), y1: g.y + (SP_D / 2 + 5) };
        const full = !adBoxes.some((b) => overlaps(b, fullBox)) && !clusterHeads.some((b) => overlaps(b, fullBox));
        adFull.set(g, { full, rank });
        adBoxes.push(full ? fullBox : { x0: g.x - (SP_S / 2 + 5), x1: g.x + (SP_S / 2 + 5), y0: g.y - (SP_S / 2 + 5), y1: g.y + (SP_S / 2 + 5) });
      });
    for (const c of clusters) {
      // 오른쪽 → 왼쪽으로 8px씩, 최대 40px까지(디자인 진단 12-27: 64px 는 전국 축척에서 90km 쯤 떨어져 보였다).
      // 광고뿐 아니라 다른 묶음 머리와도 닿지 않는 자리만. 좌표는 그대로, 그리는 자리만 옮긴다.
      const blocked = () => adBoxes.some((b) => overlaps(b, headBox(c))) || clusters.some((o) => o !== c && overlaps(headBox(o), headBox(c)));
      if (!adBoxes.some((b) => overlaps(b, headBox(c)))) continue;
      const x = c.x;
      for (let k = 1; k <= 10 && blocked(); k++) c.x = x + (k % 2 ? 1 : -1) * 8 * Math.ceil(k / 2);
      if (blocked()) c.x = x; // 끝내 자리가 없으면 원래 자리(광고 아래에 깔림)
    }
    // [디자인 진단 12-27] 광고 때문에 옆 업체를 못 찾으면 안 된다 — 광고와 겹치는 한 곳 핀은 32px 이상 비킨다.
    // 광고 이름표가 오른쪽이라 왼쪽 먼저, 막히면 오른쪽. 좌표는 그대로, 그리는 자리만 옮긴다(번호 핀 shiftX 와 같은 방식).
    const pinBox = (x: number, y: number): Box => ({ x0: x - 12, x1: x + 12, y0: y - 33, y1: y });
    for (const g of singles) {
      if (g.members[0].partner || !adBoxes.some((b) => overlaps(b, pinBox(g.x, g.y)))) continue;
      const dx = [-32, 32, -40, 40, -48, 48].find((d) => !adBoxes.some((b) => overlaps(b, pinBox(g.x + d, g.y))));
      if (dx == null) continue;
      g.x += dx;
      shiftX.set(g, (shiftX.get(g) ?? 0) + dx);
    }
    // 이름표 자리: 실제 글자 폭을 재서 오른쪽 → 막히면 왼쪽 → 그래도 막히면 없음. 번호 붙은 곳부터 자리를 잡는다.
    const labelSide = new Map<PinGroup<Place>, true | "left">();
    // [12-20 핀 정리] 휴대폰은 카드가 이름을 맡는다 — 지도 이름표는 PC에서만(휴대폰은 고른 핀만).
    if (tier === "near" && isDesktopRef.current) {
      const taken: { x0: number; x1: number; y0: number; y1: number }[] = singles.map((s) => ({ x0: s.x - 12, x1: s.x + 12, y0: s.y - 32, y1: s.y + 2 }));
      taken.push(...adBoxes); // 광고 핀 자리는 다른 이름표가 피한다
      const hits = (r: { x0: number; x1: number; y0: number; y1: number }) =>
        taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0) || covers.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0);
      const order = [...singles].filter((s) => !s.members[0].partner).sort((a, b) => (numberOf.has(b.members[0].placeId) ? 1 : 0) - (numberOf.has(a.members[0].placeId) ? 1 : 0));
      for (const s of order) {
        const w = labelWidth(shortName(s.members[0].placeName), 12) + 16; // 띠 안쪽 여백·굵은 글자 몫
        const right = { x0: s.x + 14, x1: s.x + 14 + w, y0: s.y - 30, y1: s.y - 8 };
        const left = { x0: s.x - 14 - w, x1: s.x - 14, y0: s.y - 30, y1: s.y - 8 };
        const self = taken.findIndex((t) => t.x0 === s.x - 12 && t.y0 === s.y - 32);
        const mine = taken.splice(self, 1)[0]; // 제 점과는 겹쳐도 된다
        if (!hits(right)) {
          labelSide.set(s, true);
          taken.push(right);
        } else if (!hits(left)) {
          labelSide.set(s, "left");
          taken.push(left);
        }
        taken.push(mine);
      }
    }

    const want = new Map<string, { html: string; ax: number; ay: number; z: number; pos: any; onClick: () => void }>();
    // [디자인 진단 12-27] 「광고 안내」는 광고가 지금 화면 안에 있을 때만 — 불러온 목록 전체가 아니라. 고른 곳·지금 카드인 광고도 센다.
    const vsw = map.getBounds().getSW();
    const vne = map.getBounds().getNE();
    const adInView = places.some(({ partner, coordinates: [lng, lat] }) => partner && lat >= vsw.lat() && lat <= vne.lat() && lng >= vsw.lng() && lng <= vne.lng());
    if (adBtnRef.current) adBtnRef.current.hidden = !adInView || adNoticeOff();
    for (const g of groups) {
      if (g.members.length > 1) {
        const n = g.members.length;
        const pos = proj.fromPointToCoord(new N.Point(g.x / ws, g.y / ws)); // 무리의 가운데
        const c = clusterHtml(n);
        const members = g.members;
        want.set(`g:${g.members[0].placeId}:${n}`, {
          html: c.html,
          ax: c.ax,
          ay: c.ay,
          z: 2,
          pos,
          // 누르면 무조건 두 단계가 아니라, 이 묶음의 곳들이 딱 다 들어오게 확대한다.
          onClick: () => {
            const lats = members.map((m) => m.coordinates[1]);
            const lngs = members.map((m) => m.coordinates[0]);
            const b = new N.LatLngBounds(new N.LatLng(Math.min(...lats), Math.min(...lngs)), new N.LatLng(Math.max(...lats), Math.max(...lngs)));
            const z0 = map.getZoom();
            map.fitBounds(b, { top: 72, right: 56, bottom: 72, left: 56 });
            if (map.getZoom() <= z0) map.setZoom(Math.min(z0 + 1, 19)); // 한 점에 몰려 있어도 최소 한 단계는 들어간다
          },
        });
        continue;
      }
      const place = g.members[0];
      if (place.partner) {
        const { full, rank } = adFull.get(g) ?? { full: true, rank: 0 };
        // [대표 12-20] 휴대폰은 광고 핀도 이름 없이 사진만 — 이름은 카드가 맡는다.
        want.set(`s:${place.placeId}:${full ? 1 : 0}:${isDesktopRef.current ? 1 : 0}`, {
          html: sponsorPinHtml(place, full, isDesktopRef.current),
          ax: SP_HIT / 2,
          ay: SP_HIT / 2,
          z: 90 - Math.min(rank, 29), // 번호 핀(50~59) 위, 고른 핀(100) 아래, 앞 순번이 위
          pos: new N.LatLng(place.coordinates[1], place.coordinates[0]),
          onClick: () => {
            onSelectPlaceRef.current(place.placeId);
            onPrefetchPlaceRef.current?.(place);
          },
        });
        continue;
      }
      const label = labelSide.get(g) ?? false;
      const n0 = numberOf.get(place.placeId);
      const n = n0 && n0 <= PINNED_NUMBERS ? n0 : undefined; // 목록 첫 화면(01~10)만 번호, 나머지는 점으로 물러난다
      const pin = pinHtml(place, { label, selected: false });
      const dx = shiftX.get(g) ?? 0;
      want.set(`p:${place.placeId}:${label === "left" ? 2 : label ? 1 : 0}:${n ?? 0}:${dx}`, {
        html: pin.html,
        ax: pin.ax - dx,
        ay: pin.ay,
        z: n ? 60 - n : 3, // 겹치면 앞 번호가 위
        pos: new N.LatLng(place.coordinates[1], place.coordinates[0]),
        onClick: () => {
          onSelectPlaceRef.current(place.placeId);
          onPrefetchPlaceRef.current?.(place);
        },
      });
    }

    const markers = markersRef.current;
    for (const [key, m] of markers) {
      if (want.has(key)) continue;
      m.setMap(null);
      markers.delete(key);
    }
    for (const [key, w] of want) {
      if (markers.has(key)) continue;
      const m = new N.Marker({ map, position: w.pos, icon: { content: w.html, anchor: new N.Point(w.ax, w.ay) }, zIndex: w.z });
      N.Event.addListener(m, "click", w.onClick);
      markers.set(key, m);
    }
  }, [places, selectedPlaceId, previewPlaceId, viewTick, mapReady, numberOf]);

  // 프로젝트 게시글 핀: 묶지 않고 항상 따로 얹는다. 누르면 게시글을 새 탭으로 연다.
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    if (!N || !map) return;
    projectMarkersRef.current.forEach((m) => m.setMap(null));
    projectMarkersRef.current = [];
    const h = Math.round((PIN_W * 46) / 36);
    for (const pin of projectPins) {
      if (!pin.lat || !pin.lng) continue;
      const m = new N.Marker({
        map,
        position: new N.LatLng(pin.lat, pin.lng),
        icon: {
          content: `<div class="gm-pn">${rhythmProjectPinSvg(PIN_W)}</div>`,
          anchor: new N.Point(PIN_W / 2, Math.round(h * RHYTHM_TIP_RATIO)),
        },
        zIndex: 4,
      });
      N.Event.addListener(m, "click", () => window.open(pin.url, "_blank", "noopener,noreferrer"));
      projectMarkersRef.current.push(m);
    }
  }, [projectPins, mapReady]);

  // 검색 완료 또는 위치 확인 시 이동: focusCoords가 있으면(내 주변/현재 위치) 그쪽 우선
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    if (!N || !map) return;
    const anim = { duration: prefersReducedMotion() ? 0 : 500 };

    if (focusCoords) {
      const loc = new N.LatLng(focusCoords.lat, focusCoords.lng);
      const acc = typeof focusAccuracy === "number" ? focusAccuracy : null;
      const radius = typeof focusRadius === "number" && focusRadius > 0 ? focusRadius : null;
      if (radius) {
        // 반경으로 찾았으면 그 범위를 그대로 보여 준다(목록에 있는데 화면 밖인 곳이 없게).
        const dLat = radius / 111320;
        const dLng = radius / (111320 * Math.max(Math.cos((focusCoords.lat * Math.PI) / 180), 0.01));
        map.fitBounds(
          new N.LatLngBounds(
            new N.LatLng(focusCoords.lat - dLat, focusCoords.lng - dLng),
            new N.LatLng(focusCoords.lat + dLat, focusCoords.lng + dLng)
          )
        );
      } else {
        // 현재 위치만 보기: 오차가 클수록 덜 당긴다(거친 값은 거칠게 보여 주는 게 정직하다).
        const level = acc === null ? 6 : acc <= 200 ? 5 : acc <= 1000 ? 6 : acc <= 5000 ? 7 : 8;
        map.morph(loc, toZoom(level), anim);
      }

      searchCircleRef.current?.setMap(null);
      searchCircleRef.current = radius
        ? new N.Circle({ map, center: loc, radius, strokeWeight: 2, strokeColor: BRAND, strokeOpacity: 0.35, fillColor: BRAND, fillOpacity: 0.04 })
        : null;
      accuracyCircleRef.current?.setMap(null);
      accuracyCircleRef.current =
        acc !== null && acc > 100
          ? new N.Circle({ map, center: loc, radius: acc, strokeWeight: 1, strokeColor: BRAND, strokeOpacity: 0.45, strokeStyle: "shortdash", fillColor: BRAND, fillOpacity: 0.07 })
          : null;
      userMarkerRef.current?.setMap(null);
      userMarkerRef.current = new N.Marker({
        map,
        position: loc,
        icon: {
          content: `<div style="width:18px;height:18px;border-radius:50%;background:${BRAND};box-shadow:0 0 0 3px #fff,0 1px 6px rgba(0,0,0,.3)"></div>`,
          anchor: new N.Point(9, 9),
        },
        zIndex: 5,
      });
      return;
    }
    pendingFitRef.current = { placesAt: places, until: Date.now() + 10000 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTrigger]);

  // 검색 결과가 도착하면 결과 전체가 한 화면에 들어오게(예전엔 첫 곳 하나로만 날아가 나머지가 안 보였다).
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    const p = pendingFitRef.current;
    if (!N || !map || !p) return;
    if (Date.now() > p.until) return void (pendingFitRef.current = null);
    if (places === p.placesAt || places.length === 0) return;
    // 결과가 여러 번에 나눠 도착할 수 있다(자체 DB → 카카오·네이버 합치기). 10초 동안은 올 때마다 다시 맞춘다.
    p.placesAt = places;
    const pts = places.filter((x) => x.coordinates[0] && x.coordinates[1]);
    if (pts.length === 0) return;
    if (pts.length === 1) {
      map.morph(new N.LatLng(pts[0].coordinates[1], pts[0].coordinates[0]), toZoom(4), { duration: prefersReducedMotion() ? 0 : 500 });
      return;
    }
    const b = new N.LatLngBounds(new N.LatLng(pts[0].coordinates[1], pts[0].coordinates[0]), new N.LatLng(pts[0].coordinates[1], pts[0].coordinates[0]));
    for (const x of pts) b.extend(new N.LatLng(x.coordinates[1], x.coordinates[0]));
    const mapDiv = mapDivRef.current;
    const topEl = document.querySelector<HTMLElement>("[data-gm-map-top]");
    const top = mapDiv && topEl ? Math.max(topEl.getBoundingClientRect().bottom - mapDiv.getBoundingClientRect().top, 0) : 0;
    lastFitAtRef.current = Date.now();
    // [12-24 정밀검토 ①] 32·40px 여백이면 가장자리 번호 핀(26px)·묶음 원이 필터 줄 밑·화면 끝에 반쯤 걸렸다.
    map.fitBounds(b, { top: top + 52, right: 88, bottom: 52, left: 56 });
  }, [places]);

  // 주소 링크(?lat&lng)로 열기: 지도 준비와 좌표가 모두 갖춰지면 한 번만.
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    if (!mapReady || !N || !map || !urlFocus) return;
    const key = `${urlFocus.lat},${urlFocus.lng}`;
    if (appliedUrlFocusRef.current === key) return;
    appliedUrlFocusRef.current = key;
    map.setCenter(new N.LatLng(urlFocus.lat, urlFocus.lng));
    map.setZoom(toZoom(5), false);
  }, [mapReady, urlFocus]);

  // 고른 장소: 단풍색 큰 핀 + 이름 띠. 모바일에서는 위쪽 묶음과 상세 시트 사이 띠 가운데로 옮긴다.
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    if (!N || !map) return;
    if (!selectedPlaceId) {
      lastAnimatedSelectionRef.current = null;
      selectedMarkerRef.current?.setMap(null);
      selectedMarkerRef.current = null;
      const v = savedViewRef.current;
      savedViewRef.current = null;
      if (v) map.morph(v.center, v.zoom, { duration: prefersReducedMotion() ? 0 : 400 });
      return;
    }
    const place = places.find((p) => p.placeId === selectedPlaceId);
    if (!place) return; // 아직 자료에 없다 — 다음 places 갱신 때 다시
    // 자료가 새로 와도(뷰포트 재조회) 같은 선택이면 다시 튀지 않는다.
    if (lastAnimatedSelectionRef.current === selectedPlaceId && selectedMarkerRef.current) return;
    if (!lastAnimatedSelectionRef.current && !savedViewRef.current) savedViewRef.current = { center: map.getCenter(), zoom: map.getZoom() };
    lastAnimatedSelectionRef.current = selectedPlaceId;

    selectedMarkerRef.current?.setMap(null);
    // 지금 카드 핀으로 이미 서 있던 곳이면 핀·이름표는 그대로, 고리만(디자인 진단 12-27).
    const enter = lastPreviewDrawnRef.current !== selectedPlaceId;
    lastPreviewDrawnRef.current = selectedPlaceId; // 상세를 연 채 A→B→A 로 골라도 A 가 다시 커지게
    const pos = new N.LatLng(place.coordinates[1], place.coordinates[0]);
    let target = pos;
    // 땅 고리는 직접 고른 핀에만 — 카드 넘길 때마다 퍼지면 시끄럽다. 지도가 움직이면 도착(500ms) 즈음에 퍼진다.
    const put = (ld: string, label: true | "left" = true) => {
      selectedSideRef.current = label;
      const sel = pinHtml(place, { label, selected: true, enter, land: ld });
      selectedMarkerRef.current = new N.Marker({
        map,
        position: pos,
        icon: { content: sel.html, anchor: new N.Point(sel.ax, sel.ay) },
        zIndex: 100,
      });
    };
    const h = pinHtml(place, { label: true, selected: true }).hit; // 가운데 고정이라 위로 반 지름, 아래로 반 지름 — 높이 전체로 잡아 넉넉히 본다

    const targetZoom = toZoom(4);
    const mapDiv = mapDivRef.current;
    const H = mapDiv?.clientHeight;
    if (!isDesktopRef.current && mapDiv && H) {
      const mapRect = mapDiv.getBoundingClientRect();
      const topEl = document.querySelector<HTMLElement>("[data-gm-map-top]");
      const sheetEl = document.querySelector<HTMLElement>("[data-gm-detail-sheet]");
      const topPx = topEl ? Math.min(Math.max(topEl.getBoundingClientRect().bottom - mapRect.top, 0), H) : 0;
      // 지도가 화면보다 짧을 수 있어(12-20 모바일) 시트 윗변을 지도 좌표로 옮겨 잰다. offsetTop 은 등장 애니메이션 변형을 무시한다.
      const sheetParent = sheetEl?.offsetParent as HTMLElement | null;
      // 상세 껍데기는 윗선(minTop)까지 깔리고 판만 밀려 있다 — 「처음 높이」 윗변은 껍데기가 적어 둔 gmDetailBase 를 더한다(12-27 바텀시트).
      const base = sheetEl?.dataset.gmDetailBase;
      const sheetTop = sheetEl && sheetParent && base ? sheetParent.getBoundingClientRect().top + sheetEl.offsetTop + Number(base) - mapRect.top : H * (1 - SELECTED_PIN_SHEET_VH);
      const bandBottom = Math.max(Math.min(sheetTop, H), topPx);
      const shiftPx = H / 2 - (topPx + bandBottom) / 2;
      const proj = map.getProjection();
      const b = map.getBounds();
      // 이미 가까이 보고 있고 핀이 띠 안에 다 들어오면 지도를 움직이지 않는다.
      if (map.getZoom() >= TIER_NEAR_ZOOM && b) {
        const nw = proj.fromCoordToOffset(new N.LatLng(b.getNE().lat(), b.getSW().lng()));
        const tip = proj.fromCoordToOffset(target);
        const x = tip.x - nw.x;
        const y = tip.y - nw.y;
        // 12-20: 시트 윗변에 딱 붙은 핀은 가려 보인다 — 끝이 시트에서 40px 넘게 떨어져 있어야 그대로 둔다.
        if (x >= 24 && x <= mapDiv.clientWidth - 24 && y - h >= topPx + 8 && y <= bandBottom - 40) return put(".12s", previewLabelSide(place)); // 지도가 안 움직이니 화면 끝이면 이름표를 왼쪽에
      }
      // 화면 가운데에서 띠 가운데까지의 거리(shiftPx)만큼 중심을 아래로 옮긴다. 지금 줌의 좌표계라 배율을 맞춘다.
      const endZoom = Math.max(targetZoom, map.getZoom());
      const o = proj.fromCoordToOffset(target);
      const k = Math.pow(2, map.getZoom() - endZoom);
      target = proj.fromOffsetToCoord(new N.Point(o.x, o.y + shiftPx * k));
    }
    put(".42s");
    map.morph(target, Math.max(targetZoom, map.getZoom()), { duration: prefersReducedMotion() ? 0 : 500 });
  }, [selectedPlaceId, places]);

  // 카드 넘기기: 지금 카드의 곳을 고른 핀 모양으로 띄운다. 가려 있으면(previewPan) 확대는 그대로 두고 띠 가운데로 민다.
  useEffect(() => {
    const N = window.naver?.maps;
    const map = mapRef.current;
    previewMarkerRef.current?.setMap(null);
    previewMarkerRef.current = null;
    if (!N || !map || !previewPlaceId || selectedPlaceId) {
      if (!selectedPlaceId) lastPreviewDrawnRef.current = null;
      return;
    }
    const place = places.find((p) => p.placeId === previewPlaceId);
    if (!place) return;
    const enter = lastPreviewDrawnRef.current !== previewPlaceId; // places·numberOf 가 바뀌어 다시 그릴 땐 움직이지 않는다
    lastPreviewDrawnRef.current = previewPlaceId;
    const pos = new N.LatLng(place.coordinates[1], place.coordinates[0]);
    previewSideRef.current = previewLabelSide(place);
    const pv = pinHtml(place, { label: previewSideRef.current, selected: true, enter });
    const h = pv.hit;
    previewMarkerRef.current = new N.Marker({
      map,
      position: pos,
      icon: { content: pv.html, anchor: new N.Point(pv.ax, pv.ay) },
      zIndex: 100,
      clickable: false,
    });
    const mapDiv = mapDivRef.current;
    const b = map.getBounds();
    if (!previewPan || !mapDiv || !b) return;
    if (Date.now() - lastFitAtRef.current < 2000) return; // 결과 전체를 막 맞췄다 — 첫 카드 핀도 그 안에 있다
    const mapRect = mapDiv.getBoundingClientRect();
    const topEl = document.querySelector<HTMLElement>("[data-gm-map-top]");
    const sheetEl = document.querySelector<HTMLElement>("[data-gm-sheet]");
    const topPx = topEl ? Math.max(topEl.getBoundingClientRect().bottom - mapRect.top, 0) : 0;
    const bottomPx = sheetEl ? Math.min(sheetEl.getBoundingClientRect().top - mapRect.top, mapDiv.clientHeight) : mapDiv.clientHeight;
    const proj = map.getProjection();
    const nw = proj.fromCoordToOffset(new N.LatLng(b.getNE().lat(), b.getSW().lng()));
    const tip = proj.fromCoordToOffset(pos);
    const x = tip.x - nw.x;
    const y = tip.y - nw.y;
    if (x >= 24 && x <= mapDiv.clientWidth - 24 && y - h >= topPx + 8 && y <= bottomPx - 40) return;
    map.panBy(new N.Point(x - mapDiv.clientWidth / 2, y - (topPx + bottomPx + h) / 2));
  }, [previewPlaceId, previewPan, selectedPlaceId, places, mapReady, numberOf]);

  // 손가락이 핀에 닿는 순간 눌림 표시(gm-press). 떼거나, 취소되거나, 10px 넘게 끌면(지도 이동) 뗀다.
  // 캡처 단계에서 들어서 지도가 터치를 가져가도 먼저 받는다. 누르기 판정·선택은 네이버 클릭 그대로.
  useEffect(() => {
    const div = mapDivRef.current;
    if (!div) return;
    let el: HTMLElement | null = null;
    let x0 = 0;
    let y0 = 0;
    const clear = () => {
      el?.classList.remove("gm-press");
      el = null;
    };
    const down = (e: PointerEvent) => {
      clear();
      if (!e.isPrimary) return;
      el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>(".gm-pn, .gm-sp") ?? null;
      if (!el) return;
      x0 = e.clientX;
      y0 = e.clientY;
      el.classList.add("gm-press");
    };
    const move = (e: PointerEvent) => {
      if (el && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) clear();
    };
    div.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", clear, true);
    window.addEventListener("pointercancel", clear, true);
    return () => {
      div.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", clear, true);
      window.removeEventListener("pointercancel", clear, true);
    };
  }, []);

  // 끌고 난 뒤 이름표 방향만 다시 잰다(지도를 다시 옮기지는 않는다).
  useEffect(() => {
    const N = window.naver?.maps;
    if (!N) return;
    // 카드 핀과 고른 핀 둘 다(디자인 진단 12-27). enter·land 없이 바꿔 다시 움직이지 않는다
    for (const [m, id, ref] of [[previewMarkerRef.current, previewPlaceId, previewSideRef], [selectedMarkerRef.current, selectedPlaceId, selectedSideRef]] as const) {
      const place = m && id ? places.find((p) => p.placeId === id) : null;
      if (!place) continue;
      const side = previewLabelSide(place);
      if (side === ref.current) continue;
      ref.current = side;
      const pv = pinHtml(place, { label: side, selected: true });
      m.setIcon({ content: pv.html, anchor: new N.Point(pv.ax, pv.ay) });
    }
  }, [viewTick]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {CLIENT_ID ? (
        <Script
          src={`https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(CLIENT_ID)}&submodules=gl&callback=gmNaverReady`}
          strategy="afterInteractive"
        />
      ) : null}
      {isDesktop && mapReady ? (
        // page.tsx 의 ◎(bottom-6 right-6, 48px) 바로 위에 붙인다 — 테두리 1px 겹쳐 한 상자로 보이게.
        <div className="absolute bottom-[71px] right-6 z-[5] flex flex-col border border-[var(--fg)] bg-[var(--color-paper)] text-[var(--fg)]">
          {([["확대", 1, "M12 6v12M6 12h12"], ["축소", -1, "M6 12h12"]] as const).map(([label, d, path], i) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              title={label}
              onClick={() => {
                const map = mapRef.current;
                if (map) map.setZoom(map.getZoom() + d, !prefersReducedMotion());
              }}
              className={`grid h-12 w-[46px] place-items-center ${i ? "border-t border-[var(--line)]" : ""}`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d={path} /></svg>
            </button>
          ))}
        </div>
      ) : null}
      {/* isolate: 네이버 로고·안내 줄(z-index 100)이 광고 안내창 같은 우리 창 위로 올라오지 않게 지도 안에 가둔다 */}
      <div ref={mapDivRef} className="absolute inset-0 isolate h-full w-full" style={{ touchAction: "none", background: "#eef1ee" }} />
      {!CLIENT_ID || authFailed ? (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-[14px] text-[#5b6660]">
          {authFailed
            ? "지도 인증에 실패했습니다. 네이버 콘솔에 이 주소가 등록돼 있는지 확인해 주세요."
            : "지도 키(NEXT_PUBLIC_NAVER_MAP_CLIENT_ID)가 없습니다."}
        </div>
      ) : null}
      {/* [광고 안내 — 대표 12-20 「네이버처럼」] 광고(사진) 핀이 화면에 있을 때만 왼쪽 위에 작은 「광고 안내 ✕」. 누르면 아래 안내창. */}
      <button
        ref={adBtnRef}
        type="button"
        hidden
        onClick={() => setAdSheet(1)}
        style={{ top: topInset }}
        // [12-20 다듬기] 오른쪽 지도 단추들과 같은 재질(종이색·가는 테·모서리 0) — 지도 글자 위에서도 읽히게 반투명을 걷음. 보이는 크기는 작게, 누르는 영역은 위아래 8px 더.
        className="absolute left-3 z-[5] h-7 items-center gap-1.5 border border-[var(--line)] bg-[var(--color-paper)] px-2.5 text-[12px] text-[var(--fg-2)] shadow-[0_1px_2px_rgba(15,46,32,0.10)] before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] [&:not([hidden])]:inline-flex"
      >
        광고 안내
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
      </button>
      {adSheet > 0 && createPortal(
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/30" onClick={() => setAdSheet(0)}>
          <div role="dialog" aria-label="광고 정보 안내" className="w-full max-w-[480px] bg-[var(--color-paper)] px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between text-[14px] font-bold text-[var(--fg)]">
              광고 정보 안내
              <button type="button" aria-label="닫기" onClick={() => setAdSheet(0)} className="grid h-8 w-8 place-items-center text-[var(--fg-2)]">✕</button>
            </div>
            <div className="divide-y divide-[var(--line)] border border-[var(--line)] text-[14px] text-[var(--fg)]">
              <button type="button" onClick={() => setAdSheet(adSheet === 2 ? 1 : 2)} className="flex w-full items-center gap-2 px-3 py-3 text-left">ⓘ 광고 알아보기</button>
              {adSheet === 2 && (
                // 법무 세션 권고 문안(12-20)
                <p className="px-3 py-3 text-[12px] leading-[1.5] text-[var(--fg-2)]">
                  연두색 테두리 핀은 매거진그린에 광고비를 내고 실린 업체예요. 그래서 묶음 원에 들어가지 않고 늘 보여요.
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  try { localStorage.setItem(AD_NOTICE_OFF_KEY, "1"); } catch { /* 저장 못 하면 이번만 닫힘 */ }
                  if (adBtnRef.current) adBtnRef.current.hidden = true;
                  setAdSheet(0);
                }}
                className="flex w-full items-center gap-2 px-3 py-3 text-left"
              >
                광고 안내 다시 보지 않기
              </button>
              {PARTNER_GUIDE_URL && (
                <a href={PARTNER_GUIDE_URL} target="_top" className="flex w-full items-center justify-between px-3 py-3 text-[var(--fg-2)]">
                  우리 업체도 알리고 싶다면 <span aria-hidden>→</span>
                </a>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
      <div
        ref={hintRef}
        className="pointer-events-none absolute left-1/2 top-1/2 z-[var(--z-desktop-hint)] -translate-x-1/2 -translate-y-1/2 bg-black/70 px-4 py-2 text-[13px] font-bold text-white opacity-0 transition-opacity duration-200"
      >
        Ctrl 키를 누르고 스크롤하면 확대/축소됩니다
      </div>
    </>
  );
}
