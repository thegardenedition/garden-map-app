// [취재 기록 — 대표 12-26] 목록·카드·칩·상세·핀이 같이 쓰는 계산. 경로 별칭 없이 돌아야 해서(node --test) 구조로만 받는다.

type RecordLike = { projectSlugs?: string[]; articles?: unknown[]; editorPick?: unknown };

/** 편집부가 확인한 작품·기사·선정 중 하나라도 있으면 「작품 있는 곳」. */
export function hasRecord(p: RecordLike): boolean {
  return (p.projectSlugs?.length ?? 0) > 0 || (p.articles?.length ?? 0) > 0 || p.editorPick != null;
}

/** 「작품 1 · 기사 2」. 작품 수는 보이는 만큼만(파트너 전부, 아니면 최대 1 — lib/icons.tsx:92-97 과 같은 규칙). */
export function recordSummary(p: { partner?: string; projectCount?: number; projectSlugs?: string[]; articles?: unknown[]; editorPick?: unknown }): string {
  const works = Math.min(p.projectCount ?? p.projectSlugs?.length ?? 0, p.partner ? Infinity : 1);
  const articles = p.articles?.length ?? 0;
  const line = [works > 0 ? `작품 ${works}` : "", articles > 0 ? `기사 ${articles}` : ""].filter(Boolean).join(" · ");
  return line || (p.editorPick != null ? "편집부 선정" : "");
}

const SIDO: Record<string, string> = {
  서울특별시: "서울", 부산광역시: "부산", 대구광역시: "대구", 인천광역시: "인천", 광주광역시: "광주", 대전광역시: "대전",
  울산광역시: "울산", 세종특별자치시: "세종", 경기도: "경기", 강원도: "강원", 강원특별자치도: "강원", 충청북도: "충북",
  충청남도: "충남", 전라북도: "전북", 전북특별자치도: "전북", 전라남도: "전남", 경상북도: "경북", 경상남도: "경남",
  제주특별자치도: "제주",
};
const SHORT = new Set(Object.values(SIDO));

/** 주택정원 카드용 지역: 시·도 + 시 + 구까지. 번지·도로명·면·리는 버린다. 시·도로 시작하지 않으면(「개인 주택」) 빈 글자. */
export function cityDistrict(location: string | null | undefined): string {
  const [first, ...rest] = (location ?? "").trim().split(/\s+/);
  const sido = SIDO[first] ?? (SHORT.has(first) ? first : null);
  if (!sido) return "";
  const out = [sido];
  const city = rest[0];
  if (city && /[시군구]$/.test(city)) {
    out.push(city);
    if (/시$/.test(city) && rest[1] && /구$/.test(rest[1])) out.push(rest[1]);
  }
  return out.join(" ");
}

const PROJECTS_ORIGIN = "https://projects.magazinegreen.co.kr"; // 아카이브 썸네일 경로가 /images/... 로 와서 붙인다
/** 아카이브 썸네일 주소. 비어 있으면 빈 글자. */
export function workThumb(thumbnail: string | null | undefined): string {
  if (!thumbnail) return "";
  return thumbnail.startsWith("http") ? thumbnail : `${PROJECTS_ORIGIN}${thumbnail}`;
}

/** [사례 사진 A·B — 대표 12-27] 카드·상세 맨 위에 쓸 대표 작품: 보이는 작품(한도 limit 안) 중 사진 있는 첫 편. */
export function leadWork<W extends { slug: string; thumbnail?: string | null }>(p: { projectSlugs?: string[] }, works: W[] | undefined, limit: number): W | undefined {
  if (!works) return undefined;
  for (const slug of (p.projectSlugs ?? []).slice(0, limit)) {
    const w = works.find((x) => x.slug === slug);
    if (w?.thumbnail) return w;
  }
  return undefined;
}
