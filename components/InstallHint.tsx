"use client";

import { useEffect, useState } from "react";

// 12-25 홈 화면 앱 설치 안내(대표 지시). 휴대폰 상단 칩 아래 한 줄.
// 두 번째 방문부터, 앱으로 이미 열었거나·iframe(웹플로 /garden-map) 안이거나·✕로 닫았으면 띄우지 않는다.
// 기록은 이 기기 localStorage 에만(방문 횟수·닫음) — 서버로 보내지 않는다.
const VISITS_KEY = "gm-visits";
const DISMISS_KEY = "gm-install-hint";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export default function InstallHint() {
  const [mode, setMode] = useState<"android" | "ios" | null>(null);
  const [evt, setEvt] = useState<InstallEvent | null>(null);

  useEffect(() => {
    let ok = false;
    try {
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      const visits = Number(localStorage.getItem(VISITS_KEY) || 0) + 1;
      localStorage.setItem(VISITS_KEY, String(visits));
      ok = !standalone && window.self === window.top && visits >= 2 && !localStorage.getItem(DISMISS_KEY);
    } catch {
      return; // 저장소를 못 쓰면(사생활 보호 모드 등) 안내하지 않는다
    }
    if (!ok) return;
    // 아이폰·아이패드는 설치 이벤트가 없어 방법을 글로 알려 준다. (iPadOS 사파리는 Mac 으로 보이므로 터치로 가른다)
    const ua = navigator.userAgent;
    // 사파리에만: 카카오톡·네이버·인스타 같은 앱 안 브라우저와 크롬·파이어폭스(iOS)엔 「사파리 공유 버튼」이 없다(디자인 진단 12-26).
    const iosSafari = (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) && !/KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|CriOS|FxiOS|EdgiOS|Whale/i.test(ua);
    if (iosSafari) setMode("ios");
    // shortcut: 브라우저가 이 컴포넌트가 뜨기 전에 이벤트를 쏘면 놓친다 — 그 사람은 다음 방문에 다시 본다.
    const onPrompt = (e: Event) => {
      e.preventDefault(); // 크롬 기본 하단 띠 대신 이 안내 한 곳에서만 묻는다
      setEvt(e as InstallEvent);
      setMode("android");
    };
    const onInstalled = () => setMode(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!mode) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "x");
    } catch {}
    setMode(null);
  };

  return (
    <div role="region" aria-label="홈 화면 앱 설치 안내" className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--color-paper)] pl-6 text-[13px] text-[var(--fg)]">
      <p className="min-w-0 flex-1 py-2 leading-snug [word-break:keep-all]">
        {mode === "android" ? (
          "홈 화면에 두면 앱처럼 바로 열려요"
        ) : (
          <>
            사파리 <b className="font-semibold">공유 버튼</b> → <b className="font-semibold">홈 화면에 추가</b>로 앱처럼 열 수 있어요
          </>
        )}
      </p>
      {mode === "android" && evt && (
        <button
          type="button"
          onClick={async () => {
            await evt.prompt();
            await evt.userChoice;
            dismiss(); // 설치했든 거절했든 한 번 물었으면 다시 띄우지 않는다
          }}
          className="relative h-8 flex-shrink-0 bg-[var(--fg)] px-3 after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] text-[13px] font-semibold text-[var(--color-paper)]"
        >
          홈 화면에 추가
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="설치 안내 닫기" className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[18px] text-[var(--fg-2)]">
        ✕
      </button>
    </div>
  );
}
