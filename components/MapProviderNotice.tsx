// 네이버 Maps 약관 제7조⑤(이용자 동의) — 이용약관 제11조⑤ 시행(2027-01-19) 전까지 화면 안내로 채운다. 총괄 12-19.
export default function MapProviderNotice({ dark = false }: { dark?: boolean }) {
  return (
    <p className={`text-[11px] leading-snug ${dark ? "text-white/60" : "text-[#5b6660]"}`} style={{ wordBreak: "keep-all" }}>
      이 지도는 네이버 지도를 사용합니다. 지도를 이용하면 접속 정보 일부가 네이버에 제공될 수 있어요.{" "}
      <a
        href="https://www.magazinegreen.co.kr/privacy-policy"
        target="_top"
        className={`font-semibold underline underline-offset-2 ${dark ? "text-white/85" : "text-[var(--color-deep-blue)]"}`}
      >
        자세히 보기
      </a>
    </p>
  );
}
