// 취재 기록 도우미 검사 — 실행: node --test components/record.test.ts (Node 24, 타입 제거 실행)
import test from "node:test";
import assert from "node:assert/strict";
import { cityDistrict, hasRecord, leadWork, recordSummary, workThumb } from "./record.ts";

test("hasRecord", () => {
  assert.equal(hasRecord({}), false);
  assert.equal(hasRecord({ articles: [] }), false);
  assert.equal(hasRecord({ articles: [{}] }), true);
  assert.equal(hasRecord({ projectSlugs: ["a"] }), true);
  assert.equal(hasRecord({ editorPick: {} }), true);
});

test("recordSummary", () => {
  assert.equal(recordSummary({ projectSlugs: ["a", "b", "c"], articles: [{}, {}] }), "작품 1 · 기사 2");
  assert.equal(recordSummary({ partner: "ad", projectSlugs: ["a", "b", "c"] }), "작품 3");
  assert.equal(recordSummary({ articles: [{}, {}] }), "기사 2");
  assert.equal(recordSummary({}), "");
  // 선정만 있는 곳도 칩을 통과하므로 요약이 비면 안 된다(최종 검토 5)
  assert.equal(recordSummary({ editorPick: {} }), "편집부 선정");
  assert.equal(recordSummary({ editorPick: {}, articles: [{}] }), "기사 1");
});

test("cityDistrict", () => {
  assert.equal(cityDistrict("경기도 용인시 수지구 ○○로 12"), "경기 용인시 수지구");
  assert.equal(cityDistrict("서울특별시 종로구 평창동 123-4"), "서울 종로구");
  assert.equal(cityDistrict("경기 포천시 ○○면 ○○리 5"), "경기 포천시");
  assert.equal(cityDistrict("서울 종로구"), "서울 종로구");
  assert.equal(cityDistrict("제주"), "제주");
  // 지역이 아닌 값(j-house 「개인 주택」)은 지역처럼 보이지 않게 빈 글자 — 프로젝트 맵 12-26
  assert.equal(cityDistrict("개인 주택"), "");
  assert.equal(cityDistrict(""), "");
  // 아카이브 unmapped 에서 지역이 null·없음으로 올 수 있다(최종 검토 1)
  assert.equal(cityDistrict(null), "");
  assert.equal(cityDistrict(undefined), "");
});

test("leadWork — 사례 사진 A·B 가 쓰는 대표 작품", () => {
  const works = [{ slug: "a", thumbnail: "" }, { slug: "b", thumbnail: "/images/b.jpg" }, { slug: "c", thumbnail: "https://x/c.jpg" }];
  // 보이는 작품(한도 안)에서 사진 있는 첫 편. 한도 밖 작품을 끌어오지 않는다(작품 1편 유지, 대표 12-26).
  assert.equal(leadWork({ projectSlugs: ["b", "c"] }, works, 1)?.slug, "b");
  assert.equal(leadWork({ projectSlugs: ["a", "c"] }, works, 1), undefined);
  assert.equal(leadWork({ projectSlugs: ["a", "c"] }, works, 2)?.slug, "c");
  assert.equal(leadWork({}, works, 1), undefined);
  assert.equal(leadWork({ projectSlugs: ["b"] }, undefined, 1), undefined);
});

test("workThumb", () => {
  assert.equal(workThumb("/images/b.jpg"), "https://projects.magazinegreen.co.kr/images/b.jpg");
  assert.equal(workThumb("https://x/c.jpg"), "https://x/c.jpg");
  assert.equal(workThumb(undefined), "");
});
