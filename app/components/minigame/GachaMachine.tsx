"use client";

// =============================================================
// 가챠샵: 캡슐 뽑기 기계 그림 (SVG). 카드 썸네일과 확대 화면에서 같이 쓴다.
// - 위: 색 뚜껑(열쇠 구멍) / 가운데: 유리창 안 캡슐 더미 / 아래 판: 금속 손잡이 · 쿠폰 넣는 곳 · 배출구 / 받침 + 바퀴
// - interactive 면 손잡이를 눌러서 돌린다 (angle 은 부모가 누적해서 넘긴다: 한 번에 90°)
// - capsule: 배출구로 떨어지는 중(dropping) / 받침에 놓임(tray, 눌러서 꺼냄)
// =============================================================

import { useId, type Ref } from "react";
import type { GachaBox } from "@/lib/gachaShared";
import styles from "./GachaShop.module.css";

export const CAPSULE_COLORS = ["#ff5c7a", "#ffc93c", "#3fd08a", "#4d8dff", "#a77bff", "#ff8a3d", "#2fd0d6"];

// 창 안 캡슐 더미 (x, y, 반지름, 색, 기울기) — 아래쪽부터 쌓인 모양
const PILE: [number, number, number, number, number][] = [
  [52, 136, 13, 0, 12], [78, 139, 14, 3, -20], [106, 137, 13, 2, 35], [133, 140, 14, 5, -8], [160, 137, 13, 1, 22], [186, 138, 12, 4, -30],
  [64, 113, 13, 6, -15], [92, 115, 14, 1, 28], [120, 112, 13, 4, -32], [147, 116, 14, 0, 10], [174, 113, 13, 3, -18],
  [52, 91, 12, 2, 40], [78, 90, 13, 5, -5], [106, 92, 14, 3, 18], [134, 89, 13, 6, -40], [161, 92, 13, 2, 8], [187, 94, 12, 0, -22],
  [66, 69, 12, 4, 25], [94, 68, 13, 0, -12], [122, 70, 12, 1, 30], [150, 67, 13, 6, -28], [176, 71, 12, 5, 15],
];

type Props = {
  box: GachaBox;
  angle?: number; // 손잡이 각도 (누적)
  progress?: number; // 돌린 칸 수 (손잡이 둘레 표시등)
  steps?: number;
  shakeKey?: number; // 바뀔 때마다 창 안 캡슐이 덜컹
  capsule?: "none" | "dropping" | "tray";
  capColor?: string;
  interactive?: boolean;
  onHandle?: () => void;
  onCapsule?: () => void;
  capsuleRef?: Ref<SVGGElement>;
  className?: string;
};

const shade = (hex: string, amt: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

/** 작은 캡슐 하나 (창 안 · 배출구) */
const SmallCapsule = ({ id, cx, cy, r, ci, rot = 0 }: { id: string; cx: number; cy: number; r: number; ci: number; rot?: number }) => (
  <g transform={`rotate(${rot} ${cx} ${cy})`}>
    <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-cb)`} />
    <path d={`M${cx - r} ${cy} a${r} ${r} 0 0 1 ${r * 2} 0 z`} fill={`url(#${id}-ct${ci})`} />
    <rect x={cx - r - 0.6} y={cy - 1.6} width={r * 2 + 1.2} height={3.2} rx={1.6} fill={shade(CAPSULE_COLORS[ci], -0.25)} />
    <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-cedge)`} />
    <ellipse cx={cx - r * 0.38} cy={cy - r * 0.5} rx={r * 0.32} ry={r * 0.17} fill="rgba(255,255,255,0.75)" transform={`rotate(-25 ${cx - r * 0.38} ${cy - r * 0.5})`} />
  </g>
);

export default function GachaMachine({
  box, angle = 0, progress = 0, steps = 4, shakeKey = 0, capsule = "none", capColor,
  interactive = false, onHandle, onCapsule, capsuleRef, className,
}: Props) {
  const id = useId().replace(/:/g, "");
  const c = box.color;
  const capIndex = Math.max(0, CAPSULE_COLORS.indexOf(capColor ?? ""));
  const label = "ROOM";

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onHandle?.(); }
  };

  return (
    <svg viewBox="0 0 240 380" className={`${styles.machine} ${className ?? ""}`} role="img" aria-label={`${box.title} 캡슐 기계`}>
      <defs>
        <linearGradient id={`${id}-cap`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(c, 0.35)} /><stop offset="0.55" stopColor={c} /><stop offset="1" stopColor={shade(c, -0.25)} />
        </linearGradient>
        <linearGradient id={`${id}-base`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(c, 0.2)} /><stop offset="0.5" stopColor={c} /><stop offset="1" stopColor={shade(c, -0.3)} />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="rgba(0,0,0,0.16)" /><stop offset="0.12" stopColor="rgba(0,0,0,0)" />
          <stop offset="0.88" stopColor="rgba(0,0,0,0)" /><stop offset="1" stopColor="rgba(0,0,0,0.2)" />
        </linearGradient>
        <linearGradient id={`${id}-body`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.6" stopColor="#eef0f5" /><stop offset="1" stopColor="#d6dae3" />
        </linearGradient>
        <linearGradient id={`${id}-back`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(c, 0.82)} /><stop offset="1" stopColor={shade(c, 0.55)} />
        </linearGradient>
        <linearGradient id={`${id}-glass`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="rgba(255,255,255,0.55)" /><stop offset="0.35" stopColor="rgba(255,255,255,0.08)" />
          <stop offset="0.7" stopColor="rgba(255,255,255,0)" /><stop offset="1" stopColor="rgba(255,255,255,0.18)" />
        </linearGradient>
        <linearGradient id={`${id}-innershadow`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="rgba(0,0,0,0.28)" /><stop offset="0.14" stopColor="rgba(0,0,0,0)" />
        </linearGradient>
        <radialGradient id={`${id}-chrome`} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.45" stopColor="#cfd4dc" /><stop offset="0.8" stopColor="#8d95a3" /><stop offset="1" stopColor="#b9c0cb" />
        </radialGradient>
        <linearGradient id={`${id}-chromeL`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f7f8fa" /><stop offset="0.5" stopColor="#c4cad3" /><stop offset="0.52" stopColor="#aab1bc" /><stop offset="1" stopColor="#dfe3e9" />
        </linearGradient>
        <radialGradient id={`${id}-dial`} cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#dde1e8" />
        </radialGradient>
        <linearGradient id={`${id}-grip`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(c, 0.45)} /><stop offset="0.5" stopColor={c} /><stop offset="1" stopColor={shade(c, -0.35)} />
        </linearGradient>
        <linearGradient id={`${id}-hole`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#0d0f14" /><stop offset="1" stopColor="#2a2f3a" />
        </linearGradient>
        {/* 작은 캡슐: 위(색) · 아래(반투명 흰색) · 가장자리 그늘 */}
        {CAPSULE_COLORS.map((col, i) => (
          <radialGradient key={i} id={`${id}-ct${i}`} cx="0.35" cy="0.2" r="0.95">
            <stop offset="0" stopColor={shade(col, 0.55)} /><stop offset="0.5" stopColor={col} /><stop offset="1" stopColor={shade(col, -0.3)} />
          </radialGradient>
        ))}
        <radialGradient id={`${id}-cb`} cx="0.45" cy="0.75" r="0.7">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.7" stopColor="#e9edf4" /><stop offset="1" stopColor="#b7c0ce" />
        </radialGradient>
        <radialGradient id={`${id}-cedge`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.75" stopColor="rgba(0,0,0,0)" /><stop offset="1" stopColor="rgba(0,0,0,0.22)" />
        </radialGradient>
        <clipPath id={`${id}-win`}><rect x="40" y="56" width="160" height="96" rx="10" /></clipPath>
        <filter id={`${id}-soft`} x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5" /></filter>
      </defs>

      {/* 바닥 그림자 */}
      <ellipse cx="120" cy="366" rx="96" ry="9" fill="rgba(0,0,0,0.35)" filter={`url(#${id}-soft)`} />

      {/* 바퀴 */}
      {[52, 188].map(x => (
        <g key={x}>
          <rect x={x - 11} y="340" width="22" height="10" rx="3" fill={`url(#${id}-chromeL)`} />
          <circle cx={x} cy="356" r="9.5" fill="#1e222b" />
          <circle cx={x} cy="356" r="4" fill={`url(#${id}-chrome)`} />
        </g>
      ))}

      {/* 받침 */}
      <rect x="26" y="262" width="188" height="84" rx="14" fill={`url(#${id}-base)`} />
      <rect x="26" y="262" width="188" height="84" rx="14" fill={`url(#${id}-side)`} />
      <rect x="30" y="265" width="180" height="6" rx="3" fill="rgba(255,255,255,0.35)" />
      <rect x="42" y="282" width="156" height="50" rx="10" fill="rgba(0,0,0,0.1)" stroke="rgba(255,255,255,0.28)" />
      <text x="120" y="316" textAnchor="middle" fontSize="22" fontWeight="900" fill="#fff" letterSpacing="3"
            style={{ paintOrder: "stroke" }} stroke={shade(c, -0.35)} strokeWidth="3">{label}</text>
      <text x="120" y="328" textAnchor="middle" fontSize="7" fontWeight="800" fill="rgba(255,255,255,0.85)" letterSpacing="4">GACHA</text>
      {[58, 182].map(x => <path key={x} d={`M${x} 298 l2.2 4.6 5 .7 -3.6 3.5 .9 5 -4.5 -2.4 -4.5 2.4 .9 -5 -3.6 -3.5 5 -.7z`} fill="rgba(255,255,255,0.75)" />)}

      {/* 가운데 판 */}
      <rect x="28" y="150" width="184" height="118" rx="12" fill={`url(#${id}-body)`} stroke="rgba(0,0,0,0.08)" />
      <rect x="28" y="150" width="184" height="118" rx="12" fill={`url(#${id}-side)`} />
      <rect x="34" y="154" width="172" height="4" rx="2" fill="rgba(255,255,255,0.9)" />

      {/* 손잡이: 금속 테 + 진행 표시등 + 돌아가는 손잡이 */}
      <circle cx="84" cy="204" r="33" fill={`url(#${id}-chrome)`} stroke="rgba(0,0,0,0.18)" />
      <circle cx="84" cy="204" r="27" fill="#a3aab6" />
      {Array.from({ length: steps }, (_, i) => {
        // 왼쪽 위부터 시계 방향 (대각선에 둬야 아래쪽 표시등이 배출구에 가리지 않는다)
        const a = (i / steps) * Math.PI * 2 - Math.PI * 3 / 4;
        const on = i < progress;
        return <circle key={i} cx={84 + Math.cos(a) * 37} cy={204 + Math.sin(a) * 37} r="3"
                       fill={on ? c : "#c8cdd6"} stroke={on ? shade(c, 0.5) : "rgba(0,0,0,0.1)"} className={on ? styles.ledOn : ""} />;
      })}
      <g
        className={`${styles.handle} ${interactive ? styles.handleLive : ""}`}
        style={{ transform: `rotate(${angle}deg)` }}
        onClick={interactive ? onHandle : undefined}
        onKeyDown={interactive ? handleKey : undefined}
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? "손잡이 돌리기" : undefined}
      >
        <circle cx="84" cy="204" r="25" fill={`url(#${id}-dial)`} />
        <rect x="56" y="196" width="56" height="16" rx="8" fill={`url(#${id}-grip)`} stroke={shade(c, -0.4)} strokeWidth="0.8" />
        <rect x="60" y="198" width="48" height="4" rx="2" fill="rgba(255,255,255,0.45)" />
        <circle cx="84" cy="204" r="7" fill={`url(#${id}-chrome)`} stroke="rgba(0,0,0,0.2)" />
        <rect x="80.5" y="203" width="7" height="2" rx="1" fill="rgba(0,0,0,0.35)" />
      </g>

      {/* 쿠폰 넣는 곳 */}
      <rect x="136" y="172" width="56" height="62" rx="9" fill={`url(#${id}-chromeL)`} stroke="rgba(0,0,0,0.15)" />
      <rect x="140" y="176" width="48" height="54" rx="6" fill="none" stroke="rgba(255,255,255,0.7)" />
      <rect x="160" y="182" width="8" height="26" rx="4" fill={`url(#${id}-hole)`} />
      <path d="M164 213 l-4 5 h8z" fill={c} />
      <text x="164" y="227" textAnchor="middle" fontSize="7" fontWeight="900" fill="#5b6270" letterSpacing="0.5">COUPON</text>

      {/* 배출구 */}
      <rect x="78" y="234" width="84" height="30" rx="12" fill={`url(#${id}-chromeL)`} />
      <rect x="83" y="238" width="74" height="22" rx="9" fill={`url(#${id}-hole)`} />
      <rect x="85" y="239" width="70" height="11" rx="5.5" fill="rgba(255,255,255,0.14)" className={capsule === "dropping" ? styles.flapOpen : styles.flap} />
      <rect x="88" y="240" width="40" height="2" rx="1" fill="rgba(255,255,255,0.35)" />

      {/* 유리창 + 캡슐 더미 */}
      <rect x="28" y="40" width="184" height="122" rx="16" fill={`url(#${id}-body)`} stroke="rgba(0,0,0,0.1)" />
      <rect x="28" y="40" width="184" height="122" rx="16" fill={`url(#${id}-side)`} />
      <rect x="40" y="56" width="160" height="96" rx="10" fill={`url(#${id}-back)`} />
      <g clipPath={`url(#${id}-win)`}>
        <g key={shakeKey} className={shakeKey ? styles.pileShake : ""}>
          {PILE.map(([x, y, r, ci, rot], i) => <SmallCapsule key={i} id={id} cx={x} cy={y} r={r} ci={ci} rot={rot} />)}
        </g>
        <rect x="40" y="56" width="160" height="96" fill={`url(#${id}-innershadow)`} />
        <rect x="40" y="56" width="160" height="96" fill={`url(#${id}-glass)`} />
        <path d="M54 58 h22 l-34 92 h-6 v-30z" fill="rgba(255,255,255,0.32)" />
        <path d="M84 58 h7 l-34 92 h-7z" fill="rgba(255,255,255,0.2)" />
        <path d="M188 70 v70" stroke="rgba(255,255,255,0.35)" strokeWidth="3" strokeLinecap="round" />
      </g>
      <rect x="40" y="56" width="160" height="96" rx="10" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth="1.5" />
      <rect x="41.5" y="57.5" width="157" height="93" rx="9" fill="none" stroke="rgba(255,255,255,0.6)" />

      {/* 뚜껑 */}
      <rect x="22" y="20" width="196" height="34" rx="14" fill={`url(#${id}-cap)`} />
      <rect x="22" y="20" width="196" height="34" rx="14" fill={`url(#${id}-side)`} />
      <rect x="34" y="24" width="172" height="8" rx="4" fill="rgba(255,255,255,0.4)" />
      <circle cx="120" cy="39" r="6" fill={`url(#${id}-chrome)`} stroke="rgba(0,0,0,0.2)" />
      <rect x="119" y="36" width="2" height="6" rx="1" fill="#30353f" />

      {/* 배출구로 나온 캡슐 */}
      {capsule !== "none" && capColor && (
        <g
          ref={capsuleRef}
          className={`${styles.outCapsule} ${capsule === "dropping" ? styles.outDrop : styles.outTray}`}
          onClick={capsule === "tray" ? onCapsule : undefined}
          onKeyDown={capsule === "tray" ? (e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCapsule?.(); } }) : undefined}
          role={capsule === "tray" ? "button" : undefined}
          tabIndex={capsule === "tray" ? 0 : undefined}
          aria-label={capsule === "tray" ? "캡슐 꺼내기" : undefined}
        >
          {capsule === "tray" && <circle cx="120" cy="252" r="20" className={styles.outGlow} fill={capColor} />}
          <SmallCapsule id={id} cx={120} cy={252} r={13} ci={capIndex} rot={-18} />
        </g>
      )}
    </svg>
  );
}
