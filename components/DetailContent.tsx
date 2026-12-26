"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import type { Place, Region } from "@/lib/types";
import { SUB_DEFS } from "@/lib/types";
import { CategoryIcon, InfoIcon, OWNER_EDIT_OPEN, SponsorTag, projectLimit } from "@/lib/icons";
import { fetchNaverHomepage, fetchTourIntro, kakaoDirLink } from "@/lib/api";
import { kakaoPlaceLink } from "@/lib/shareLink";
import { useProjectWorks } from "@/lib/queries";
import { cityDistrict, leadWork, recordSummary, workThumb } from "./record";
import ShareButton from "./ShareButton";

import LeadModal from "./LeadModal";

/*
 * [리드 폼 개시일 게이트 — 2026-09-16 세션 간 합의]
 * mg-biz 리드 접수는 개인정보처리방침 개정(신규 항목: 정원 유형·예산대 등) 시행일인
 * 2026-09-23 이후에만 열 수 있다 — 그 전에 접수하면 구 방침 아래에서 신규 항목을 걷는
 * 셈이 된다. 날짜만 비교해 자동으로 열리게 해서, 그날 별도 배포 없이도 켜진다.
 * 그 전까지는 버튼 모양은 그대로 두고 onClick만 비워, 지금과 같은 화면을 유지한다.
 */
const LEAD_FORM_LIVE_AT = new Date("2026-09-23T00:00:00+09:00").getTime();

/*
 * [문의 입구 스위치 — 2026-10-21 대표 지시]
 * "정원지도에서 전문가 견적 연결은 후순위. 대표가 오픈하라고 하면 오픈한다." 지도 앱의 유일한
 * 문의 입구(아래 「정원전문가 찾기」 버튼 → LeadModal / 채널그린 목록 링크)를 지우지 않고 숨긴다.
 * 다시 열 때는 Vercel 환경변수 NEXT_PUBLIC_LEAD_ENTRY_OPEN=1 을 넣고 재배포하거나, 이 줄의
 * 기본값을 바꾼다. 폼·mg-biz 워커는 그대로다.
 */
const LEAD_ENTRY_OPEN = process.env.NEXT_PUBLIC_LEAD_ENTRY_OPEN === "1";

// [href를 주면 값 자체가 하이퍼링크가 된다 — 2026-09-10]
// 홈페이지 URL을 여기 텍스트로만 보여줬더니 링크처럼 보이는데 눌러도 아무 반응이 없었다
// (실제 이동은 아래 별도 "홈페이지" 버튼에서만 됐다). value를 <a>로 바꿔 그 자리에서 바로
// 눌러 이동할 수 있게 한다. href가 없으면(정보 자체가 없을 때) 예전처럼 일반 텍스트로 둔다.
function InfoRow({
  label,
  value,
  muted,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | null;
  muted?: boolean;
  href?: string | null;
}) {
  if (!value) return null; // 값 없는 줄은 「—」로 자리만 차지해 표 리듬을 끊는다
  return (
    <div className="flex min-w-0 items-baseline gap-3 py-[5px] text-[14px] leading-[1.5]">
      {/* 12-20: 줄마다 붙던 회색 아이콘·가로줄은 뺐다 — 라벨과 여백이 이미 말한다. */}
      <span className="tp-meta w-16 flex-shrink-0 text-[var(--fg-2)]">{label}</span>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 flex-1 break-words text-[var(--fg)] underline decoration-[var(--line)] underline-offset-4"
        >
          {value}
        </a>
      ) : (
        <span className={`min-w-0 flex-1 break-words ${muted ? "text-[var(--fg-2)]" : "text-[var(--fg)]"}`}>{value || "—"}</span>
      )}
    </div>
  );
}

// 대장은 성인/청소년/어린이/장애인 요금을 따로 준다. 다 있는 곳도, 성인만 있는 곳도 있어서
// 있는 것만 붙여 한 줄로 만든다. 요금 항목이 아예 없으면 무료로 본다(대장의 입장료여부 = N).
const FEE_LABEL: Record<string, string> = { adult: "성인", youth: "청소년", child: "어린이", disabled: "장애인" };
function formatFees(fees: Place["fees"]): string {
  if (!fees) return "무료";
  const parts = (Object.keys(FEE_LABEL) as (keyof NonNullable<Place["fees"]>)[])
    .filter((k) => typeof fees[k] === "number")
    .map((k) => `${FEE_LABEL[k]} ${fees[k]!.toLocaleString()}원`);
  return parts.length ? parts.join(" · ") : "무료";
}

function truncateUrl(url: string, maxLen: number) {
  const display = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return display.length > maxLen ? display.slice(0, maxLen) + "…" : display;
}

// [사업영역 문구 다듬기 — 2026-09-20] 카카오·네이버·D1 대장이 주는 원문은
// "서비스,산업 > 건설,건축 > 엔지니어링 > 조경설계"처럼 최상위 대분류부터 다 들어 있다.
// 사용자에게는 맨 앞 대분류(서비스,산업 / 가정,생활 같은)가 의미가 없고 뒤쪽 2단계가
// 실제로 궁금한 정보라 그것만 남긴다. 구분자도 " > "(내부 분류 표기)에서 " · "로 바꾼다.
function formatBusinessCategory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parts = raw.split(">").map((s) => s.trim()).filter(Boolean);
  return parts.slice(-2).join(" · ") || raw;
}

export default function DetailContent({ place, region }: { place: Place; region: Region }) {
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const leadFormLive = Date.now() >= LEAD_FORM_LIVE_AT;
  const tel = place.contact?.match(/\+?[0-9][0-9-]{6,}/)?.[0]; // 카드(PlaceCards)와 같은 규칙

  // [예측 프리패칭과 연동] MapCanvas/리스트에서 이미 queryClient.prefetchQuery를 호출해두므로
  // 이 useQuery는 대부분 캐시 히트로 즉시 렌더링된다.
  const tourInfo = useQuery({
    queryKey: ["tourIntro", place.placeId],
    queryFn: () => fetchTourIntro(place.placeId.replace("tour-", "")),
    enabled: place.source === "tourapi",
    staleTime: 5 * 60_000,
  });

  const naverHomepage = useQuery({
    queryKey: ["naverHomepage", place.placeId],
    queryFn: () => fetchNaverHomepage(place.placeName, region),
    enabled: place.source === "kakao" && !place.homepageDirect,
    staleTime: 5 * 60_000,
  });

  const subDef = SUB_DEFS[place.categoryDepth1]?.find((s) => s.id === place.categoryDepth2);
  // [아카이브 연동 12-20] 이 업체가 한 프로젝트 — 짝은 프로젝트 맵 세션의 placeId 표(projectSlugs), 제목·주소는 아카이브 핀 목록에서.
  // [취재 기록 12-26] 좌표 없는 작품(주택정원)도 상세 카드에는 나온다(지도 작품 핀은 대표 12-27 지시로 없음).
  const projectWorks = useProjectWorks();
  const summary = recordSummary(place);
  const projects = (place.projectSlugs ?? []).slice(0, projectLimit(place)).flatMap((slug) => projectWorks.data?.find((p) => p.slug === slug) ?? []);
  const pickSlug = place.editorPick?.projectSlug;
  // 선정작이 카드 한도 밖이면 선정 줄에 링크만(작품 1편 유지, 대표 12-26)
  const pickWork = pickSlug && !projects.some((p) => p.slug === pickSlug) ? projectWorks.data?.find((p) => p.slug === pickSlug) : undefined;
  // [사례 사진 B — 대표 12-27, 시안 2차] 대표 작품 사진을 상세 맨 위에. 못 불러오면 사진 칸 없이 지금 상세로 돌아가고,
  // 아래 「작품 · 기사」에서는 같은 작품 사진을 다시 넣지 않는다.
  const lead = leadWork(place, projectWorks.data, projectLimit(place));
  const [leadFailed, setLeadFailed] = useState<string | null>(null);
  const showLead = lead && leadFailed !== lead.slug ? lead : undefined;
  const cardProjects = showLead ? projects.filter((p) => p.slug !== showLead.slug) : projects;

  return (
    <div>
      {showLead && (
        // 높이는 화면의 24%, 낮은 화면(700 미만)은 18% — 이름·주소·단추가 첫 화면에 남게(디자인 진단 조건 ①).
        <figure className="-mx-6 mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- 아카이브 사이트의 썸네일(외부 도메인) */}
          <img src={workThumb(showLead.thumbnail)} alt="" onError={() => setLeadFailed(showLead.slug)} className="h-[24dvh] w-full bg-[var(--line)] object-cover [@media(max-height:699px)]:h-[18dvh]" />
          {/* 띠는 사진 아래 — 사진을 가리지 않게(디자인 진단 12-27) */}
          <figcaption className="flex h-11 items-center justify-between gap-3 border-b border-[var(--line)] px-6">
            <span className="min-w-0 truncate text-[14px] font-semibold text-[var(--fg)]">작품 · {showLead.title}</span>
            <a href={showLead.url} target="_top" className="flex h-11 flex-shrink-0 items-center text-[13px] text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4">
              작품 보기 →
            </a>
          </figcaption>
        </figure>
      )}
      {/* [C안 가이드북 12-20] 머리말 한 줄(분야 — 구) → 명조 이름 → 짧은 먹줄 → 정보. 상자·알약 없이 글자와 여백으로만. */}
      <p className="tp-meta flex items-baseline gap-2 text-[var(--fg-2)]">
        <span className="font-semibold text-[var(--color-accent)]">{(place.categoryDepth2 && subDef?.label) || "정원"}</span>
        <span aria-hidden="true">—</span>
        <span>{place.address.split(" ")[1] ?? ""}</span>
      </p>
      <h3 className="tp-title mt-2 break-words text-[var(--fg)]">{place.placeName}</h3>
      {/* [대표 12-20] 네이버 상세처럼 이름 바로 아래 한 줄 */}
      {place.partner && <SponsorTag className="mt-2" info />}
      <div aria-hidden="true" className="my-4 h-px w-8 bg-[var(--fg)]" />
      {/* [전화·길찾기 — 12-20 대표 지시] 카드와 같은 두 칸. 결정 직전 화면에서 전화가 사라지던 문제. 번호가 없으면 길찾기만 꽉 채운다. */}
      {/* [디자인 진단 12-27] 단추를 이름·짧은 먹줄 바로 아래로 — 정보 줄 수가 업체마다 달라 단추가 첫 화면 밖으로 밀리던 것. 긴 먹줄은 단추와 정보 사이. */}
      <div className="flex items-center gap-6">
        {tel && (
          <a
            href={`tel:${tel}`}
            className="flex h-12 items-center justify-center bg-[var(--fg)] px-6 text-[14px] font-semibold text-[var(--color-paper)]"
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
              ? "flex h-12 items-center text-[14px] font-semibold text-[var(--fg)] underline decoration-1 underline-offset-[6px]"
              : "flex h-12 items-center justify-center bg-[var(--fg)] px-6 text-[14px] font-semibold text-[var(--color-paper)]"
          }
        >
          길찾기
        </a>
      </div>
      <div aria-hidden="true" className="mb-3 mt-6 h-px bg-[var(--fg)]" />

      <p className="flex items-baseline gap-3 py-[5px] text-[14px] leading-[1.5]">
        <span className="tp-meta w-16 flex-shrink-0 text-[var(--fg-2)]">주소</span>
        <span className="min-w-0 flex-1 break-words [text-wrap:pretty] [word-break:keep-all]">{place.address}</span>
      </p>
      {summary && (
        <div className="flex items-baseline gap-3 py-[5px] text-[14px] leading-[1.5]">
          <span className="tp-meta w-16 flex-shrink-0 text-[var(--fg-2)]">작품 · 기사</span>
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{summary}</span>
          </div>
        </div>
      )}

      {place.source === "registry" ? (
        /* [대장 출처] 한국수목원정원관리원이 직접 관리하는 값이라 외부에 다시 물어볼 필요가 없다.
           투어API가 주지 않는 입장료·반려동물 동반 여부를 여기서만 보여줄 수 있다. */
        <div>
          <InfoRow icon={<InfoIcon name="phone" />} label="전화" value={place.contact} muted={!place.contact} />
          <InfoRow icon={<InfoIcon name="fee" />} label="입장료" value={formatFees(place.fees)} />
          <InfoRow icon={<InfoIcon name="closedDay" />} label="휴관일" value={place.restdate ?? null} muted={!place.restdate} />
          <InfoRow icon={<InfoIcon name="pet" />} label="반려동물" value={place.petAllowed ? "동반 가능" : "동반 불가"} muted={!place.petAllowed} />
          {place.species?.some(Boolean) && (
            <InfoRow icon={<InfoIcon name="species" />} label="대표수종" value={place.species.filter(Boolean).join(" / ")} />
          )}
          <InfoRow
            icon={<InfoIcon name="link" />}
            label="홈페이지"
            value={place.homepageDirect ? truncateUrl(place.homepageDirect, 30) : null}
            muted={!place.homepageDirect}
            href={place.homepageDirect}
          />
          <InfoRow icon={<InfoIcon name="pin" />} label="출처" value="한국수목원정원관리원" />
        </div>
      ) : place.source === "tourapi" ? (
        <div>
          <InfoRow icon={<InfoIcon name="phone" />} label="전화" value={place.contact || tourInfo.data?.tel || null} muted={!place.contact && !tourInfo.data?.tel} />
          <InfoRow icon={<InfoIcon name="clock" />} label="이용시간" value={tourInfo.data?.usetime ?? null} muted={!tourInfo.data?.usetime} />
          <InfoRow icon={<InfoIcon name="closedDay" />} label="쉬는날" value={tourInfo.data?.restdate ?? null} muted={!tourInfo.data?.restdate} />
          <InfoRow icon={<InfoIcon name="parking" />} label="주차" value={tourInfo.data?.parking ?? null} muted={!tourInfo.data?.parking} />
        </div>
      ) : place.source === "citypark" ? (
        /* [전국도시공원정보표준데이터] 국토교통부/지자체가 매년 갱신하는 법정 도시공원 대장.
           TourAPI·한국수목원정원관리원 대장에 없는 동네 근린공원·어린이공원까지 커버한다.
           입장료·홈페이지 개념이 없는 대신, 법정 공원구분과 실제 보유시설을 보여준다. */
        <div>
          <InfoRow icon={<InfoIcon name="tag" />} label="공원구분" value={place.parkKind ?? null} muted={!place.parkKind} />
          <InfoRow
            icon={<InfoIcon name="area" />}
            label="면적"
            value={place.parkArea ? `${Math.round(place.parkArea).toLocaleString()}㎡` : null}
            muted={!place.parkArea}
          />
          <InfoRow
            icon={<InfoIcon name="facility" />}
            label="보유시설"
            value={place.parkFacilities?.length ? place.parkFacilities.join(" · ") : null}
            muted={!place.parkFacilities?.length}
          />
          <InfoRow icon={<InfoIcon name="phone" />} label="전화" value={place.contact} muted={!place.contact} />
          <InfoRow icon={<InfoIcon name="pin" />} label="관리기관" value={place.institution ?? "국토교통부·지자체"} />
          <InfoRow icon={<InfoIcon name="note" />} label="출처" value="전국도시공원정보표준데이터(공공데이터포털)" />
        </div>
      ) : place.source === "custom" ? (
        /* [간단 핀] "가든 핀 등록 도구"로 사람이 직접 넣은 장소라 연락처/홈페이지를 외부에서
           보완할 방법이 없다 — 등록할 때 남긴 메모와 사진이 정보의 전부다. */
        <div>
          {place.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- 관리자가 붙여넣는 임의의
            // 외부 URL이라 next/image의 도메인 화이트리스트에 걸린다. 원본을 그대로 보여줄
            // 뿐이라 최적화가 필요 없다.
            <img
              src={place.photoUrl}
              alt={place.placeName}
              loading="lazy"
              className="mb-2.5 h-40 w-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          )}
          <InfoRow icon={<InfoIcon name="note" />} label="메모" value={place.note ?? null} muted={!place.note} />
          <InfoRow icon={<InfoIcon name="pin" />} label="출처" value="가든 핀 등록 도구" />
        </div>
      ) : (
        <div>
          {place.description && (
            <p className="mb-2 text-pretty text-[14px] leading-relaxed text-[var(--fg-2)]">{place.description}</p>
          )}
          <InfoRow icon={<InfoIcon name="phone" />} label="전화" value={place.contact} muted={!place.contact} />
          <InfoRow
            icon={<InfoIcon name="tag" />}
            label="사업영역"
            value={formatBusinessCategory(place.businessCategory)}
            muted={!place.businessCategory}
          />
          <InfoRow
            icon={<InfoIcon name="link" />}
            label="홈페이지"
            value={
              place.homepageDirect
                ? truncateUrl(place.homepageDirect, 30)
                : naverHomepage.isLoading
                  ? "확인 중…"
                  : naverHomepage.data
                    ? truncateUrl(naverHomepage.data, 30)
                    : null
            }
            muted={!place.homepageDirect && !naverHomepage.data}
            href={place.homepageDirect || naverHomepage.data}
          />
          <InfoRow icon={<InfoIcon name="pin" />} label="정보 제공" value={place.homepage ? "카카오맵" : "네이버"} />
        </div>
      )}

      {/* [대표 12-20 「프로젝트 아카이브 카드」] 이 업체가 한 프로젝트를 사진 카드로 — 아카이브(projects.magazinegreen.co.kr)에 있는 것만. 가로로 넘겨 본다. 대표 12-24: 맨 아래 → 이름·연락처 바로 아래. */}
      {/* [취재 기록 — 대표 12-26] 편집부가 확인한 것만: 선정 → 작품 사진(한도 projectLimit) → 업체가 나온 기사(전부). 표시·순서는 돈과 무관. */}
      {/* 맨 위 대표 사진으로 작품을 이미 보였으면 남는 것(선정·다른 작품·기사)이 있을 때만 — 빈 제목 방지(총괄 12-27 발견). */}
      {(place.editorPick || cardProjects.length > 0 || (place.articles?.length ?? 0) > 0) && (
        <section className="mt-8" aria-label="작품 · 기사">
          {/* 대표 12-27: 제목 「작품 · 기사」, 「매거진그린 편집부」 표시 뺌(업체 등재 작품까지 편집부 취재로 읽혀서). */}
          <h4 className="mb-3 text-[14px] font-bold text-[var(--fg)]">작품 · 기사</h4>
          {place.editorPick && (
            <p className="mb-3 text-[14px] leading-[1.5] text-[var(--fg)] [word-break:keep-all]">
              <span className="font-semibold">편집부 선정</span>
              {place.editorPick.reason && <span className="text-[var(--fg-2)]"> — {place.editorPick.reason}</span>}
              {pickWork && (
                <a href={pickWork.url} target="_top" className="ml-2 inline-block py-1 underline decoration-[var(--line)] underline-offset-4">
                  작품 보기 →
                </a>
              )}
            </p>
          )}
          {cardProjects.length > 0 && (
          <ul className="no-scrollbar -mx-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-6 pb-1" style={{ scrollPaddingInline: 24 }}>
            {cardProjects.map((p) => (
              <li key={p.slug} className="w-[200px] flex-shrink-0 snap-start">
                <a href={p.url} target="_top" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 아카이브 사이트의 썸네일(외부 도메인) */}
                  <img
                    src={workThumb(p.thumbnail)}
                    alt=""
                    loading="lazy"
                    className="aspect-[4/3] w-full bg-[var(--line)] object-cover"
                  />
                  <span className="mt-2 block truncate text-[14px] font-semibold text-[var(--fg)]">{p.title}</span>
                  <span className="tp-meta block truncate text-[var(--fg-2)]">{[p.category, typeof p.lat !== "number" ? cityDistrict(p.location) : p.location].filter(Boolean).join(" · ")}</span>
                </a>
              </li>
            ))}
          </ul>
          )}
          {(place.articles?.length ?? 0) > 0 && (
            <ul className="mt-4 border-t border-[var(--line)]" aria-label="이 업체가 나온 기사">
              {place.articles!.map((a) => (
                <li key={a.url} className="border-b border-[var(--line)]">
                  <a href={a.url} target="_top" className="flex items-baseline justify-between gap-3 py-3 text-[14px] leading-[1.45] text-[var(--fg)]">
                    <span className="min-w-0 [word-break:keep-all]">{a.title}</span>
                    {a.sponsored && <span className="tp-meta flex-shrink-0 text-[var(--fg-2)]">협찬</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
        {(place.homepageDirect || naverHomepage.data) && (
          <a
            className="py-2 text-[14px] text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4"
            href={place.homepageDirect || naverHomepage.data!}
            target="_blank"
            rel="noopener noreferrer"
          >
            홈페이지
          </a>
        )}
        {/* [카카오맵에서 보기 — 2026-09-20] place.homepage는 업체 홈페이지가 아니라 카카오
            응답의 place_url(카카오맵 상세 페이지)이다. 지금까지는 "출처가 카카오다"를
            판별하는 용도로만 쓰고 링크로는 안 보여줬는데, 그 페이지에 이미 쌓인 리뷰·사진·
            영업시간을 사용자가 바로 볼 수 있게 버튼으로 노출한다. registry·tourapi·custom·
            네이버 단독 결과는 이 값이 없어 버튼 자체가 안 뜬다. */}
        {place.homepage && (
          <a
            className="py-2 text-[14px] text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4"
            href={place.homepage}
            target="_blank"
            rel="noopener noreferrer"
          >
            카카오맵에서 보기
          </a>
        )}
        <ShareButton
          title={place.placeName}
          text={place.address}
          url={kakaoPlaceLink(place.placeName, place.coordinates[1], place.coordinates[0])}
        />
      </div>

      {OWNER_EDIT_OPEN && (
        <a
          href={`mailto:info@magazinegreen.co.kr?subject=${encodeURIComponent(`[정원 지도] 업체 정보 수정 요청 — ${place.placeName}`)}`}
          className="mt-4 inline-block py-2 text-[12px] text-[var(--fg-2)] underline decoration-[var(--line)] underline-offset-4"
        >
          이 업체 대표님이세요? 정보 수정 요청 →
        </a>
      )}

      {/* [Sticky CTA] 네온 옐로우 배경 + 딥 블루 텍스트, 탭 시 scale 0.95 햅틱 애니메이션.
          [잠정 링크 — 2026-09-19] mg-biz 리드 폼(LEAD_FORM_LIVE_AT)이 뜨기 전까지는 리드
          모달 대신 채널그린 정원작가 리스트로 바로 보낸다. 개인정보를 우리 쪽에서 받는 게
          아니라 외부 링크일 뿐이라 리드 폼의 방침 개정 게이트와는 무관하다. 폼이 열리면
          원래 문구·동작으로 자동 전환된다(별도 배포 불필요).
          LEAD_ENTRY_OPEN 이 꺼져 있으면(기본) 어디에서도 보이지 않는다. */}
      {!LEAD_ENTRY_OPEN ? null : leadFormLive ? (
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={() => setLeadModalOpen(true)}
          className="tp-cta sticky bottom-0 mt-5 w-full bg-[var(--fg)] py-3.5 text-[var(--color-paper)]"
        >
          믿을 수 있는 정원전문가 찾기
        </motion.button>
      ) : (
        <motion.a
          whileTap={{ scale: 0.95 }}
          href="https://chgreen.co.kr/gardend/gd_list.html"
          target="_blank"
          rel="noopener noreferrer"
          className="tp-cta sticky bottom-0 mt-5 block w-full bg-[var(--fg)] py-3.5 text-center text-[var(--color-paper)]"
        >
          나만의 정원전문가 찾기 ↗
        </motion.a>
      )}

      {LEAD_ENTRY_OPEN && leadFormLive && leadModalOpen && <LeadModal place={place} onClose={() => setLeadModalOpen(false)} />}
    </div>
  );
}
