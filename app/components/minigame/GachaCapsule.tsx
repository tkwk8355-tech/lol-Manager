"use client";

// =============================================================
// 가챠샵: 화면 가운데 큰 캡슐 (SVG)
// - 위: 색 플라스틱(광택 · 가장자리 그늘 · 반사광) + 가운데 띠(이음매) / 아래: 반투명 흰 플라스틱, 안에 접힌 쪽지가 비친다
// - open 이면: 위 반쪽이 살짝 비틀린 뒤 날아가고, 아래 반쪽은 떨어지고, 쪽지가 떠오른다
// =============================================================

import { useId } from "react";
import styles from "./GachaShop.module.css";

const shade = (hex: string, amt: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

export default function GachaCapsule({ color, open }: { color: string; open: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 240 260" className={`${styles.bigCapsule} ${open ? styles.bigOpen : ""}`} aria-hidden>
      <defs>
        <radialGradient id={`${id}-top`} cx="0.33" cy="0.22" r="0.95">
          <stop offset="0" stopColor={shade(color, 0.7)} />
          <stop offset="0.28" stopColor={shade(color, 0.25)} />
          <stop offset="0.65" stopColor={color} />
          <stop offset="1" stopColor={shade(color, -0.38)} />
        </radialGradient>
        <radialGradient id={`${id}-btm`} cx="0.42" cy="0.1" r="1">
          <stop offset="0" stopColor="rgba(255,255,255,0.97)" />
          <stop offset="0.55" stopColor="rgba(236,241,248,0.9)" />
          <stop offset="1" stopColor="rgba(160,172,190,0.95)" />
        </radialGradient>
        <radialGradient id={`${id}-edge`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.72" stopColor="rgba(0,0,0,0)" />
          <stop offset="1" stopColor="rgba(0,0,0,0.28)" />
        </radialGradient>
        <linearGradient id={`${id}-band`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={shade(color, 0.3)} />
          <stop offset="0.45" stopColor={shade(color, -0.12)} />
          <stop offset="1" stopColor={shade(color, -0.42)} />
        </linearGradient>
        <linearGradient id={`${id}-spec`} x1="0" x2="0.6" y1="0" y2="1">
          <stop offset="0" stopColor="rgba(255,255,255,0.95)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
        <linearGradient id={`${id}-paper`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fffdf5" /><stop offset="1" stopColor="#f1e3c0" />
        </linearGradient>
        <filter id={`${id}-blur`} x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="7" /></filter>
        <filter id={`${id}-frost`}><feGaussianBlur stdDeviation="2.2" /></filter>
        <clipPath id={`${id}-lower`}><path d="M28 120 A92 92 0 0 0 212 120 Z" /></clipPath>
      </defs>

      {/* 바닥 그림자 */}
      <ellipse className={styles.bigShadow} cx="120" cy="238" rx="70" ry="11" fill="rgba(0,0,0,0.45)" filter={`url(#${id}-blur)`} />

      {/* 아래 반쪽 (반투명) + 비치는 쪽지 */}
      <g className={styles.bigBottom}>
        <path d="M28 120 A92 92 0 0 0 212 120 Z" fill={`url(#${id}-btm)`} />
        <g clipPath={`url(#${id}-lower)`} filter={`url(#${id}-frost)`} opacity="0.55">
          <path d="M88 128 l46 -6 l20 26 l-14 30 l-44 4 l-18 -28z" fill={`url(#${id}-paper)`} />
          <path d="M100 136 l34 22 M134 128 l-12 46" stroke="rgba(160,130,70,0.35)" strokeWidth="2" />
        </g>
        <path d="M28 120 A92 92 0 0 0 212 120 Z" fill={`url(#${id}-edge)`} />
        <path d="M44 150 A80 80 0 0 0 120 202" stroke="rgba(255,255,255,0.75)" strokeWidth="4" fill="none" strokeLinecap="round" />
        <ellipse cx="168" cy="178" rx="10" ry="5" fill="rgba(255,255,255,0.55)" transform="rotate(-35 168 178)" />
      </g>

      {/* 열리면 떠오르는 쪽지 */}
      <g className={styles.bigNote}>
        <path d="M92 120 l48 -8 l22 28 l-14 32 l-46 4 l-20 -30z" fill={`url(#${id}-paper)`} stroke="rgba(160,130,70,0.35)" />
        <text x="120" y="152" textAnchor="middle" fontSize="30" fontWeight="900" fill="#c98a1b">?</text>
      </g>

      {/* 위 반쪽 (색) + 가운데 띠 */}
      <g className={styles.bigTop}>
        <path d="M28 120 A92 92 0 0 1 212 120 Z" fill={`url(#${id}-top)`} />
        <path d="M28 120 A92 92 0 0 1 212 120 Z" fill={`url(#${id}-edge)`} />
        {/* 큰 반사광 · 작은 반사점 · 윗 테두리 빛 */}
        <path d="M62 86 C70 52 104 36 132 38 C106 48 86 66 78 96 C72 104 58 100 62 86z" fill={`url(#${id}-spec)`} />
        <ellipse cx="150" cy="54" rx="9" ry="5" fill="rgba(255,255,255,0.8)" transform="rotate(20 150 54)" />
        <path d="M160 46 A80 80 0 0 1 196 92" stroke="rgba(255,255,255,0.35)" strokeWidth="3" fill="none" strokeLinecap="round" />
        {/* 이음매 띠 */}
        <rect x="22" y="110" width="196" height="20" rx="10" fill={`url(#${id}-band)`} />
        <rect x="30" y="112" width="180" height="4" rx="2" fill="rgba(255,255,255,0.45)" />
        <rect x="22" y="127" width="196" height="3" rx="1.5" fill="rgba(0,0,0,0.18)" />
        {[60, 90, 150, 180].map(x => <rect key={x} x={x} y="114" width="3" height="12" rx="1.5" fill="rgba(0,0,0,0.12)" />)}
      </g>
    </svg>
  );
}
