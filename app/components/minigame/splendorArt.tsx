"use client";

// =============================================================
// 보드게임 · 스플렌더 카드 그림 (직접 그린 SVG 풍경 · 인물)
// - 카드마다 번호로 정해진 풍경: 1단계 광산 · 산 / 2단계 운반 · 장인 / 3단계 도시 · 궁전
// - 보너스 보석 색이 그림 곳곳(하늘빛 · 반짝임)에 살짝 섞인다
// - 귀족 타일은 상반신 실루엣 (모자 · 왕관 모양이 귀족마다 다름)
// - 0.25초마다 화면이 다시 그려지므로 memo 로 감싸 둔다
// =============================================================

import { memo } from "react";
import { GEMS, type Gem, type SplendorCard, type SplendorNoble } from "@/lib/splendorShared";

const TINT: Record<Gem, string> = { white: "#eef2f7", blue: "#3b74d8", green: "#2ea862", red: "#d9443c", black: "#3a3a44" };

const rng = (seed: number) => {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
};

const SKIES: [string, string][] = [
  ["#f7c99c", "#9cc0e4"], // 새벽
  ["#8ec5ff", "#eaf5ff"], // 낮
  ["#f19a6b", "#5b5f9e"], // 저녁
  ["#dce7f2", "#a7bfd9"], // 흐림 · 눈
];

type Scene = (r: () => number, tint: string, id: string) => JSX.Element;

/** 산 능선 (점 여러 개를 이은 다각형) */
const ridge = (r: () => number, base: number, height: number, peaks: number) => {
  const pts: string[] = ["0,100", `0,${base}`];
  for (let i = 1; i <= peaks * 2; i++) {
    const x = (i / (peaks * 2)) * 100;
    const y = i % 2 ? base - height * (0.55 + r() * 0.45) : base - height * (0.1 + r() * 0.25);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  pts.push("100,100");
  return pts.join(" ");
};

// ---------------- 1단계: 광산 · 산
const T1: Scene[] = [
  // 눈 덮인 산
  (r, tint) => (
    <>
      <polygon points={ridge(r, 62, 40, 3)} fill="#8fa3bb" />
      <polygon points={ridge(r, 70, 30, 4)} fill="#d9e3ee" />
      <polygon points={ridge(r, 82, 14, 5)} fill="#f4f8fc" />
      <path d="M58 84 l8 -6 l10 0 l6 6z" fill="#5b4a3a" />
      <circle cx="70" cy="80" r="1.6" fill={tint} />
    </>
  ),
  // 강이 흐르는 골짜기
  (r) => (
    <>
      <polygon points={ridge(r, 58, 22, 3)} fill="#7aa0a8" />
      <polygon points={ridge(r, 70, 16, 3)} fill="#86b36a" />
      <rect y="74" width="100" height="26" fill="#6f9d52" />
      <path d="M40 100 C46 88 30 84 42 74 L52 74 C44 84 60 88 56 100z" fill="#7fc6e0" />
      <path d="M30 80 h40 M34 80 v6 M66 80 v6" stroke="#6a4a2c" strokeWidth="1.6" />
    </>
  ),
  // 광산 입구
  (r, tint) => (
    <>
      <polygon points={ridge(r, 50, 18, 2)} fill="#8a6b4f" />
      <rect y="50" width="100" height="50" fill="#9a7a58" />
      <path d="M32 100 V62 Q50 44 68 62 V100z" fill="#2b2119" />
      <path d="M30 100 V62 Q50 40 70 62 V100" fill="none" stroke="#5a3d22" strokeWidth="4" />
      <path d="M42 100 L48 70 M58 100 L52 70" stroke="#b9a58c" strokeWidth="1.4" />
      <circle cx="50" cy="66" r="6" fill={tint} opacity=".35" />
      <circle cx="50" cy="66" r="2" fill="#ffd36b" />
    </>
  ),
  // 계단식 채석장
  (r) => (
    <>
      {[0, 1, 2, 3, 4].map(i => (
        <path key={i} d={`M0 ${40 + i * 13} Q50 ${32 + i * 13 + r() * 6} 100 ${40 + i * 13} V100 H0z`} fill={["#d9b77a", "#c9a063", "#b98c50", "#a77a42", "#946a36"][i]} />
      ))}
      <rect x="62" y="56" width="5" height="3" fill="#6a4a2c" />
      <rect x="28" y="71" width="5" height="3" fill="#6a4a2c" />
    </>
  ),
];

// ---------------- 2단계: 운반 · 장인
const T2: Scene[] = [
  // 바다 위 범선
  (r) => (
    <>
      <circle cx={70 + r() * 10} cy="34" r="9" fill="#fff3c4" opacity=".9" />
      <rect y="66" width="100" height="34" fill="#3d7fae" />
      <path d="M0 74 q10 -3 20 0 t20 0 t20 0 t20 0 t20 0" stroke="#9fd0ee" strokeWidth="1" fill="none" />
      <path d="M28 70 h44 l-6 10 h-32z" fill="#6b4226" />
      <path d="M50 70 V30 M38 70 V40" stroke="#4a2c16" strokeWidth="1.6" />
      <path d="M51 32 Q66 46 51 64z M39 42 Q50 52 39 64z" fill="#f4ecd8" />
    </>
  ),
  // 사막 낙타 행렬
  (r, tint) => (
    <>
      <circle cx="26" cy="32" r="8" fill="#fff0c9" />
      <path d={`M0 72 Q30 ${58 + r() * 6} 60 70 T100 66 V100 H0z`} fill="#e3b46e" />
      <path d="M0 84 Q40 74 100 84 V100 H0z" fill="#cf9a52" />
      {[0, 1].map(i => (
        <g key={i} transform={`translate(${44 + i * 22} ${70 - i * 2})`} fill="#5a3a20">
          <path d="M0 0 q3 -8 7 -2 q3 -6 7 0 l4 -6 l2 2 l-3 6 v8 h-2 v-6 h-10 v6 h-2z" />
        </g>
      ))}
      <circle cx="52" cy="66" r="1.4" fill={tint} />
    </>
  ),
  // 보석 세공 공방
  (_r, tint) => (
    <>
      <rect width="100" height="100" fill="#3a2a1e" />
      <circle cx="40" cy="40" r="34" fill="#ffcf7a" opacity=".22" />
      <rect y="70" width="100" height="30" fill="#6b4a2e" />
      <path d="M24 30 h20 l-4 8 h-12z" fill="#c99a3c" />
      <path d="M34 38 v4" stroke="#c99a3c" strokeWidth="1.4" />
      <path d="M50 58 l8 -6 h10 l8 6 l-13 12z" fill={tint} stroke="#fff" strokeOpacity=".5" strokeWidth=".8" />
      <path d="M50 58 h26 M58 52 l5 18 l5 -18" stroke="#fff" strokeOpacity=".45" strokeWidth=".6" fill="none" />
      <circle cx="70" cy="50" r="1.6" fill="#fff" />
    </>
  ),
  // 항구 마을
  (r) => (
    <>
      <rect y="72" width="100" height="28" fill="#4a86a8" />
      {[0, 1, 2, 3, 4].map(i => {
        const h = 14 + r() * 14;
        return <g key={i}><rect x={i * 20 + 1} y={72 - h} width="18" height={h} fill={["#e6c9a0", "#d79a6b", "#f0e0c0", "#c8836a", "#e9d2a8"][i]} /><path d={`M${i * 20} ${72 - h} l10 -8 l10 8z`} fill="#8a3e2c" /></g>;
      })}
      <path d="M70 78 h22 l-3 6 h-16z" fill="#5a3a20" /><path d="M80 78 V56" stroke="#4a2c16" strokeWidth="1.2" />
    </>
  ),
];

// ---------------- 3단계: 도시 · 궁전
const T3: Scene[] = [
  // 탑과 둥근 지붕이 있는 도시
  (r, tint) => (
    <>
      {[0, 1, 2, 3, 4, 5].map(i => {
        const h = 22 + r() * 30;
        return <rect key={i} x={i * 17} y={84 - h} width="16" height={h} fill={["#c9b394", "#b89e7c", "#d8c6a8", "#a98d6c", "#c4ab88", "#b5997a"][i]} />;
      })}
      <rect x="40" y="30" width="20" height="54" fill="#e3d4ba" />
      <ellipse cx="50" cy="30" rx="10" ry="9" fill={tint} />
      <path d="M50 21 v-6" stroke="#c99a3c" strokeWidth="1.4" />
      <rect y="84" width="100" height="16" fill="#7a6650" />
    </>
  ),
  // 궁전 정문 계단
  (_r, tint) => (
    <>
      <rect x="10" y="30" width="80" height="50" fill="#efe3cc" />
      <path d="M6 30 L50 12 L94 30z" fill="#c9b08a" />
      {[0, 1, 2, 3, 4].map(i => <rect key={i} x={18 + i * 15} y="34" width="5" height="44" fill="#d9c8a8" />)}
      <path d="M42 80 V56 Q50 48 58 56 V80z" fill="#5a3a20" />
      <circle cx="50" cy="22" r="3" fill={tint} />
      {[0, 1, 2].map(i => <rect key={i} x={30 - i * 8} y={80 + i * 6} width={40 + i * 16} height="6" fill={["#d4c3a3", "#c4b291", "#b3a07f"][i]} />)}
    </>
  ),
  // 좁은 골목
  (r) => (
    <>
      <path d="M0 0 L36 30 V86 L0 100z" fill="#b07a52" />
      <path d="M100 0 L64 30 V86 L100 100z" fill="#c99a6b" />
      <path d="M36 86 L64 86 L100 100 H0z" fill="#8a7a66" />
      {[0, 1, 2].map(i => <rect key={i} x={8 + i * 9} y={30 + i * 6 + r() * 4} width="5" height="9" fill="#ffd98a" opacity=".85" />)}
      {[0, 1, 2].map(i => <rect key={i} x={84 - i * 9} y={30 + i * 6 + r() * 4} width="5" height="9" fill="#ffd98a" opacity=".85" />)}
    </>
  ),
  // 언덕 위 성
  (r, tint) => (
    <>
      <path d={`M0 76 Q50 ${50 + r() * 6} 100 76 V100 H0z`} fill="#6f9a52" />
      <rect x="30" y="40" width="40" height="26" fill="#d9ccb4" />
      <rect x="24" y="30" width="12" height="36" fill="#cbbda2" />
      <rect x="64" y="30" width="12" height="36" fill="#cbbda2" />
      <path d="M24 30 l6 -10 l6 10z M64 30 l6 -10 l6 10z" fill="#8a3e2c" />
      <path d="M70 20 v-8 l8 3 l-8 3" fill={tint} stroke="#4a2c16" strokeWidth=".8" />
      <path d="M45 66 V54 Q50 48 55 54 V66z" fill="#5a3a20" />
    </>
  ),
];

const SCENES: Record<number, Scene[]> = { 1: T1, 2: T2, 3: T3 };

export const CardArt = memo(function CardArt({ card }: { card: SplendorCard }) {
  const r = rng(card.id * 7 + 3);
  const [top, bottom] = SKIES[(card.id * 5) % SKIES.length];
  const scene = SCENES[card.tier][card.id % 4];
  const id = `sk${card.id}`;
  const tint = TINT[card.bonus];
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={top} /><stop offset="1" stopColor={bottom} /></linearGradient>
        <radialGradient id={`${id}v`} cx="50%" cy="45%" r="75%"><stop offset=".6" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".35" /></radialGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${id})`} />
      <rect width="100" height="100" fill={tint} opacity=".12" />
      {scene(r, tint, id)}
      <rect width="100" height="100" fill={`url(#${id}v)`} />
    </svg>
  );
});

// ---------------- 귀족 초상

const SKIN = ["#f1d2b6", "#e6bd98", "#d6a57c", "#f5dcc6"];
const HAIR = ["#3a2618", "#7a4b2a", "#1f1a17", "#b98a4a"];

export const NoblePortrait = memo(function NoblePortrait({ noble }: { noble: SplendorNoble }) {
  const top = [...GEMS].sort((a, b) => noble.need[b] - noble.need[a])[0];
  const robe = TINT[top] === TINT.white ? "#c9c2b4" : TINT[top];
  const v = noble.id % 5;
  const skin = SKIN[noble.id % SKIN.length];
  const hair = HAIR[(noble.id * 3) % HAIR.length];
  const id = `nb${noble.id}`;
  return (
    <svg viewBox="0 0 60 70" preserveAspectRatio="xMidYMax slice" width="100%" height="100%" aria-hidden>
      <defs>
        <radialGradient id={id} cx="50%" cy="35%" r="70%"><stop offset="0" stopColor="#7a3b3b" /><stop offset="1" stopColor="#2a1416" /></radialGradient>
      </defs>
      <rect width="60" height="70" fill={`url(#${id})`} />
      {/* 어깨 · 옷 */}
      <path d="M6 70 Q8 50 30 48 Q52 50 54 70z" fill={robe} />
      <path d="M22 50 Q30 60 38 50" fill="none" stroke="#f4ecd8" strokeWidth="2.4" />
      {/* 목 · 얼굴 */}
      <rect x="26" y="40" width="8" height="10" fill={skin} />
      {v === 2 || v === 4 ? <path d="M17 30 Q16 52 22 54 L38 54 Q44 52 43 30z" fill={hair} /> : null}
      <ellipse cx="30" cy="32" rx="9" ry="11" fill={skin} />
      <circle cx="26.5" cy="31" r="1" fill="#2a1d14" /><circle cx="33.5" cy="31" r="1" fill="#2a1d14" />
      <path d="M27.5 37.5 q2.5 1.5 5 0" stroke="#9a5a4a" strokeWidth=".9" fill="none" />
      {/* 머리 장식 (귀족마다 다름) */}
      {v === 0 && <path d="M21 24 l3 -8 l3 5 l3 -7 l3 7 l3 -5 l3 8z" fill="#e5b22b" stroke="#8f6406" strokeWidth=".6" />}
      {v === 1 && <><ellipse cx="30" cy="22" rx="15" ry="3.5" fill="#1f1a17" /><path d="M21 22 Q30 10 39 22z" fill="#1f1a17" /><path d="M36 18 q10 -6 12 -14" stroke="#f4ecd8" strokeWidth="2.2" fill="none" /></>}
      {v === 2 && <path d="M20 26 Q30 14 40 26" fill="none" stroke="#e5b22b" strokeWidth="2" />}
      {v === 3 && <><path d="M19 24 Q30 12 41 24 Q30 20 19 24z" fill="#a8322e" /><circle cx="38" cy="19" r="1.6" fill="#f4ecd8" /></>}
      {v === 4 && <path d="M18 30 Q18 14 30 14 Q42 14 42 30 Q36 20 30 20 Q24 20 18 30z" fill="#2a2a36" />}
      {(v === 0 || v === 3) && <path d="M21 26 Q30 18 39 26 L39 30 Q30 23 21 30z" fill={hair} />}
    </svg>
  );
});
