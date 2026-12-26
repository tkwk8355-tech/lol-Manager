// =============================================================
// 보드게임 · 지구 한 바퀴 그림 (말 · 건물 · 특수 칸 · 주사위) — 직접 그린 SVG. 국기는 public/boardgame/flags
// =============================================================

import type { SpecialKind } from "@/lib/landShared";

export const PIECE_COLORS = ["#e2473f", "#2478d4", "#eda900", "#8a46c4"];
export const PIECE_NAMES = ["캠핑카", "돛단배", "열기구", "경비행기"];
const INK = "#22304a";
const line = { stroke: INK, strokeWidth: 3, strokeLinejoin: "round", strokeLinecap: "round" } as const;

/** 말 4종: 캠핑카 · 돛단배 · 열기구 · 경비행기 */
export function Piece({ index, className }: { index: number; className?: string }) {
  const c = PIECE_COLORS[index % 4];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      {index % 4 === 0 && (
        <g {...line}>
          <path d="M6 20q0-6 6-6h32q4 0 6 4l7 14q1 2 1 4v10H6z" fill={c} />
          <path d="M6 34h52v12H6z" fill="#fff" />
          <path d="M40 21h6l6 11H40zM13 21h18v11H13z" fill="#bfe6f7" />
          <path d="M16 14V9h16v5" fill="none" />
          <circle cx="19" cy="48" r="7" fill={INK} /><circle cx="46" cy="48" r="7" fill={INK} />
          <circle cx="19" cy="48" r="2" fill="#fff" stroke="none" /><circle cx="46" cy="48" r="2" fill="#fff" stroke="none" />
        </g>
      )}
      {index % 4 === 1 && (
        <g {...line}>
          <path d="M31 6v36" fill="none" />
          <path d="M35 8q18 14 18 30H35z" fill={c} />
          <path d="M27 14Q16 26 12 38h15z" fill="#fff" />
          <path d="M6 43h52q-3 14-14 14H20Q9 57 6 43z" fill={c} />
          <path d="M12 50h40" stroke="#fff" fill="none" />
        </g>
      )}
      {index % 4 === 2 && (
        <g {...line}>
          <path d="M32 4c14 0 22 9 22 19 0 11-12 17-15 22H25C22 40 10 34 10 23 10 13 18 4 32 4z" fill={c} />
          <path d="M32 4c6 0 9 9 9 19 0 10-4 17-5 22h-8c-1-5-5-12-5-22 0-10 3-19 9-19z" fill="#fff" />
          <path d="M26 45v6M38 45v6" fill="none" />
          <path d="M24 51h16l-2 9H26z" fill="#c58a4a" />
        </g>
      )}
      {index % 4 === 3 && (
        <g {...line}>
          <path d="M6 22l8-3 7 10 27-1q10 1 10 7t-10 7H22Q10 42 6 22z" fill={c} />
          <path d="M26 34h16l-8 18h-8z" fill="#fff" />
          <path d="M26 28l5-14h7l3 14z" fill="#fff" />
          <path d="M46 28q5 0 7 4h-9z" fill="#bfe6f7" />
          <path d="M60 24v22" fill="none" />
        </g>
      )}
    </svg>
  );
}

/** 건물 1 카페 · 2 리조트 · 3 전망탑 */
export function Building({ level, className }: { level: number; className?: string }) {
  if (level < 1) return null;
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      {level === 1 && (
        <g {...line}>
          <path d="M9 22h30v20H9z" fill="#fff6e2" />
          <path d="M6 12h36l3 10H3z" fill="#ef6a5b" />
          <path d="M15 12l-2 10M24 12v10M33 12l2 10" stroke="#fff" />
          <path d="M6 12h36l3 10H3z" fill="none" />
          <path d="M14 29h9v13h-9z" fill="#7a4a2b" /><path d="M28 29h7v6h-7z" fill="#bfe6f7" />
        </g>
      )}
      {level === 2 && (
        <g {...line}>
          <path d="M5 20h16v22H5z" fill="#ffd977" />
          <path d="M20 7h20v35H20z" fill="#fff6e2" />
          <path d="M25 14h3M33 14h3M25 21h3M33 21h3M25 28h3M33 28h3M10 27h5M10 34h5" stroke="#2a8fbd" strokeWidth="4" />
          <path d="M27 35h7v7h-7z" fill="#2a8fbd" />
          <path d="M2 43q6-4 11 0t11 0 11 0 11 0" fill="none" stroke="#2a8fbd" />
        </g>
      )}
      {level === 3 && (
        <g {...line}>
          <path d="M24 2v8" fill="none" />
          <path d="M20 22h8l5 21H15z" fill="#fff6e2" />
          <path d="M12 12h24l-4 10H16z" fill="#f3b61f" />
          <path d="M17 16h14" stroke="#fff" />
          <path d="M19 31h10M17 37h14" fill="none" />
          <path d="M8 44h32" fill="none" />
          <circle cx="24" cy="4" r="2" fill="#ef6a5b" />
        </g>
      )}
    </svg>
  );
}

export function SpecialIcon({ kind, className }: { kind: SpecialKind; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      {kind === "home" && (
        <g {...line}>
          <path d="M12 58V12M52 58V12" strokeWidth="6" fill="none" />
          <path d="M8 10h48v18H8z" fill="#ef6a5b" />
          <path d="M20 19h20M34 13l7 6-7 6" stroke="#fff" strokeWidth="4" fill="none" />
          <path d="M12 58h40" strokeWidth="5" stroke="#f3b61f" />
        </g>
      )}
      {kind === "postcard" && (
        <g {...line}>
          <path d="M6 14h52v36H6z" fill="#fff" /><path d="M33 20v24M39 34h13M39 41h13" fill="none" />
          <path d="M43 19h10v9H43z" fill="#ef6a5b" /><path d="M11 43l8-11 5 6 3-3 3 8z" fill="#79c26b" /><circle cx="24" cy="23" r="3" fill="#f3b61f" />
        </g>
      )}
      {kind === "airport" && (
        <g {...line}>
          <path d="M57 9q4 4-2 10L43 30l6 24-5 4-11-20-10 9 1 8-4 3-5-9-9-5 3-4 8 1 9-10L6 20l4-5 24 6L46 10q7-5 11-1z" fill="#fff" />
        </g>
      )}
      {kind === "storm" && (
        <g fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round">
          <path d="M55 17q-14-9-27-3Q12 21 13 35t16 15" /><path d="M9 47q14 9 27 3 16-7 15-21T35 14" /><circle cx="32" cy="32" r="6" fill="#fff" />
        </g>
      )}
      {kind === "island" && (
        <g {...line}>
          <path d="M4 50q7-5 14 0t14 0 14 0 14 0v8H4z" fill="#5fb7e0" />
          <path d="M14 49q18-15 36 0z" fill="#f2d28b" />
          <path d="M31 43q-4-14 3-25" fill="none" stroke="#7a4a2b" strokeWidth="5" />
          <path d="M34 18Q22 8 14 20q10-3 20-2zM34 18q-4 10-14 14 2-11 14-14zM34 18q12-10 20 2-10-3-20-2zM34 18q12 3 13 15-10-4-13-15z" fill="#58b368" />
        </g>
      )}
      {kind === "travel" && (
        <g {...line}>
          <circle cx="31" cy="34" r="20" fill="#7cc7ec" />
          <path d="M20 22q8-5 13 1-1 7-7 7-1 6-6 5-4-7 0-13zM36 37q9-3 11 3-3 8-9 10-4-6-2-13z" fill="#79c26b" />
          <path d="M5 45Q26 60 52 27" fill="none" stroke="#fff" strokeWidth="6" /><path d="M5 45Q26 60 52 27" fill="none" strokeDasharray="3 6" />
          <path d="M44 22l15-13-4 19-5-4z" fill="#ef6a5b" />
        </g>
      )}
      {kind === "bank" && (
        <g {...line}>
          <path d="M12 34q0-14 20-14 8 0 13 3l7-5v10q4 3 5 7h4v9h-5q-3 5-8 7v7h-8v-5H26v5h-8v-8q-6-5-6-16z" fill="#f59ab5" />
          <path d="M12 32q-7-1-6-7" fill="none" /><path d="M27 26h12" fill="none" /><circle cx="47" cy="34" r="1.5" fill={INK} />
          <circle cx="33" cy="11" r="7" fill="#f3b61f" />
        </g>
      )}
      {kind === "customs" && (
        <g {...line}>
          <path d="M9 22h46v32H9z" fill="#c58a4a" /><path d="M24 22v-9h16v9" fill="none" /><path d="M9 36h46" fill="none" />
          <path d="M20 22v32M44 22v32" fill="none" /><path d="M27 31h10v10H27z" fill="#f3b61f" />
        </g>
      )}
    </svg>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[32, 32]], 2: [[19, 19], [45, 45]], 3: [[18, 18], [32, 32], [46, 46]], 4: [[19, 19], [45, 19], [19, 45], [45, 45]],
  5: [[18, 18], [46, 18], [32, 32], [18, 46], [46, 46]], 6: [[19, 16], [45, 16], [19, 32], [45, 32], [19, 48], [45, 48]],
};
/** 주사위 한 면 (정육면체는 LandBoard.tsx 의 Cube) */
export function DieFace({ n }: { n: number }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      <rect x="1" y="1" width="62" height="62" rx="9" fill="#fff" stroke="#c9bfa8" strokeWidth="2" />
      {PIPS[n].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={n === 1 ? 9 : 6} fill={n === 1 ? "#e2473f" : INK} />)}
    </svg>
  );
}

/** 가운데 배경: 위도 · 경도 선만 있는 지구와 점선 항로 */
export function Globe() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="2.5">
      <circle cx="200" cy="200" r="180" /><ellipse cx="200" cy="200" rx="120" ry="180" /><ellipse cx="200" cy="200" rx="50" ry="180" />
      <path d="M20 200h360M44 110q156 46 312 0M44 290q156-46 312 0" />
      <path d="M30 250Q190 20 372 150" strokeWidth="4" strokeDasharray="4 12" strokeLinecap="round" />
    </g>
  );
}
