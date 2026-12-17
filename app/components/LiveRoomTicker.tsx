"use client";

// =============================================================
// 상단 알림 띠: 같이 하기 게임(오목 · 장기 · 라이어 게임 · 고스톱 · 끝말잇기 · 보드게임)에 사람을 기다리는 방이 있으면
// 헤더 바로 아래에서 전광판처럼 흘러간다. 누르면 그 게임 페이지로 간다.
// - 8초마다 /api/minigame/live 확인 (탭이 안 보일 땐 쉬고, 다시 보이면 바로 확인)
// - 지금 보고 있는 게임 페이지의 방은 빼고 보여준다 (그 페이지 목록에 이미 있으니까)
// - × 로 닫으면 새 방이 생길 때까지 숨긴다 (이 탭에서만)
// - 움직임 줄이기 설정이면 흐르지 않고 가로 스크롤로 보여준다
// =============================================================

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { LIVE_GAME_LABEL, type LiveRoom } from "@/lib/liveRoomShared";
import styles from "./LiveRoomTicker.module.css";

const POLL_MS = 8_000;
const SPEED_PX_PER_SEC = 70;
const DISMISS_KEY = "live-ticker-dismissed";

const roomText = (r: LiveRoom) => {
  const waiting = r.game === "omok" || r.game === "janggi" || r.game === "gostop" ? (r.count < 2 ? "상대 기다리는 중" : "시작 대기 중") : "대기 중";
  return `${r.name} — ${waiting} (${r.count}/${r.max})`;
};

export default function LiveRoomTicker() {
  const { user } = useAuth();
  const pathname = usePathname();
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [duration, setDuration] = useState(20);
  const copyRef = useRef<HTMLDivElement>(null);

  const enabled = !!user && !user.scrimOnly && user.role !== "captain";

  useEffect(() => {
    try { setDismissed(sessionStorage.getItem(DISMISS_KEY)); } catch { /* 무시 */ }
  }, []);

  useEffect(() => {
    if (!enabled) { setRooms([]); return; }
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch("/api/minigame/live", { cache: "no-store" }).catch(() => null);
      if (!alive || !res?.ok) return;
      const json = await res.json().catch(() => null);
      if (alive && json) setRooms(json.rooms ?? []);
    };
    load();
    const t = setInterval(load, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [enabled]);

  const shown = rooms.filter(r => !pathname?.startsWith(r.href));
  const signature = shown.map(r => r.key).sort().join(",");
  const hidden = !enabled || shown.length === 0 || (dismissed !== null && dismissed === signature);

  // 글 길이에 맞춰 흐르는 속도를 일정하게
  useLayoutEffect(() => {
    if (hidden || !copyRef.current) return;
    setDuration(Math.max(12, copyRef.current.scrollWidth / SPEED_PX_PER_SEC));
  }, [hidden, signature, shown.length]);

  if (hidden) return null;

  const dismiss = () => {
    setDismissed(signature);
    try { sessionStorage.setItem(DISMISS_KEY, signature); } catch { /* 무시 */ }
  };

  const items = (copy: number) => shown.map(r => {
    const g = LIVE_GAME_LABEL[r.game];
    return (
      <a key={`${copy}-${r.key}`} href={r.href} className={styles.item} tabIndex={copy === 0 ? 0 : -1}>
        <span className={styles.game}>{g.icon} {g.label}</span>
        <span className={styles.text}>{roomText(r)}</span>
        {!!r.bet && <span className={styles.bet}>판돈 {r.bet}P</span>}
        <span className={styles.go}>참가하기 →</span>
      </a>
    );
  });

  return (
    <div className={styles.bar} role="region" aria-label="대기 중인 게임 방">
      <span className={styles.label}>
        <span className={styles.dot} aria-hidden />
        모집 중 <b>{shown.length}</b>
      </span>
      <div className={styles.viewport}>
        <div className={styles.track} style={{ animationDuration: `${duration}s` }}>
          <div className={styles.copy} ref={copyRef}>{items(0)}</div>
          <div className={styles.copy} aria-hidden>{items(1)}</div>
        </div>
      </div>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="알림 닫기" title="새 방이 생길 때까지 숨기기">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
