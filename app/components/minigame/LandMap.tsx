"use client";

// =============================================================
// 보드게임 · 지구 한 바퀴 입체 판 (LandBoard.tsx 안에서 쓴다)
// - 판은 SVG 하나로 그린다. 칸 좌표(gx, gy)를 화면 좌표로 바꾸는 project() 만 PC · 폰이 다르다
//   PC: 10×10 정사각형 판을 비스듬히 돌려 내려다본 모양 (네 모서리 칸이 크다) / 폰: 6×14 판을 앞에서 내려다본 모양 (먼 쪽이 조금 좁다)
// - 칸 · 받침은 기울어지지만 국기 · 글씨 · 건물 · 말은 똑바로 세워서 잘 읽히게 한다
// =============================================================

import type { CSSProperties } from "react";
import styles from "./LandBoard.module.css";
import { Building, Globe, PIECE_COLORS, Piece, SpecialIcon } from "./landArt";
import { CELL_COUNT, CONTINENTS, LAND_CELLS, LEVELS, countryAt, tollOf, type LandView } from "@/lib/landShared";

type Pt = [number, number];
export type LandLayout = {
  id: "wide" | "tall";
  cols: number; rows: number;
  /** 둘레를 시계 방향으로 셌을 때 우리 집이 놓일 자리 */
  home: number;
  corner: number; // 모서리 칸 크기 (보통 칸 = 1)
  view: [number, number, number, number];
  project: (gx: number, gy: number) => Pt;
  rim: number; // 받침이 칸 밖으로 나온 폭 (칸 단위)
  thick: number; slab: number; // 칸 · 받침 두께
  flag: number; flagY: number; build: number; name: number; nameY: number; price: number; priceY: number; icon: number; iconY: number; bigIcon: number;
  pawn: number; pawnY: number; spread: number;
  globe: string;
};

/** 모서리 칸은 다른 칸보다 크다 */
const TX = 58, TY = 32, CORNER = 1.35, SIDE = 8 + CORNER * 2;
export const WIDE: LandLayout = {
  id: "wide", cols: 10, rows: 10, home: 27, corner: CORNER, view: [-672, -66, 1344, 826],
  project: (x, y) => [(x - y) * TX, (x + y) * TY],
  rim: 0.32, thick: 13, slab: 26,
  flag: 36, flagY: -19, build: 34, name: 14.5, nameY: 4, price: 14, priceY: 20, icon: 34, iconY: -14, bigIcon: 56,
  pawn: 50, pawnY: -13, spread: 25,
  globe: `matrix(${TX} ${TY} ${-TX} ${TY} 0 ${SIDE * TY})`,
};
const NEAR = 57, ROW = 48, FAR = 0.87, T_ROWS = 14;
const depth = (y: number) => { const t = y / T_ROWS; return (T_ROWS * ROW * (FAR * t + ((1 - FAR) * t * t) / 2)) / (FAR + (1 - FAR) / 2); };
export const TALL: LandLayout = {
  id: "tall", cols: 6, rows: T_ROWS, home: 19, corner: 1, view: [-180, -20, 360, 726],
  project: (x, y) => [(x - 3) * NEAR * (FAR + ((1 - FAR) * y) / T_ROWS), depth(y)],
  rim: 0.12, thick: 7, slab: 15,
  flag: 21, flagY: -13, build: 21, name: 11.5, nameY: 3, price: 11, priceY: 15.5, icon: 24, iconY: -8, bigIcon: 28,
  pawn: 29, pawnY: -7, spread: 13,
  globe: "matrix(27 0 0 62 0 330)",
};

const ringOf = (l: LandLayout): Pt[] => {
  const at: Pt[] = [];
  for (let c = 0; c < l.cols; c++) at.push([c, 0]);
  for (let r = 1; r < l.rows; r++) at.push([l.cols - 1, r]);
  for (let c = l.cols - 2; c >= 0; c--) at.push([c, l.rows - 1]);
  for (let r = l.rows - 2; r >= 1; r--) at.push([0, r]);
  return LAND_CELLS.map((_, i) => at[(i + l.home) % at.length]);
};
type Rect = [number, number, number, number];
/** 칸이 차지하는 자리 [x0, y0, x1, y1] (모서리 크기 반영) */
const rectsOf = (l: LandLayout): Rect[] => {
  const at = (n: number, count: number) => (n === 0 ? 0 : n === count ? count - 2 + l.corner * 2 : n - 1 + l.corner);
  return ringOf(l).map(([c, r]) => [at(c, l.cols), at(r, l.rows), at(c + 1, l.cols), at(r + 1, l.rows)]);
};
const RECTS = { wide: rectsOf(WIDE), tall: rectsOf(TALL) };
/** 네 모서리 역할을 하는 큰 칸 */
const isBig = (cell: number) => cell % 9 === 0;

const poly = (pts: Pt[]) => pts.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ");
const quad = (l: LandLayout, x0: number, y0: number, x1: number, y1: number): Pt[] => [l.project(x0, y0), l.project(x1, y0), l.project(x1, y1), l.project(x0, y1)];
const down = ([x, y]: Pt, h: number): Pt => [x, y + h];
/** 앞에서 보이는 두 옆면 */
const sides = ([, b, c, d]: Pt[], h: number): [Pt[], Pt[]] => [[d, c, down(c, h), down(d, h)], [c, b, down(b, h), down(c, h)]];
/** 칸의 바깥쪽 가장자리 띠 (대륙 색) */
const bandOf = (l: LandLayout, [x0, y0, x1, y1]: Rect, w: number, h: number, g: number): Pt[] => {
  const t = 0.1;
  if (y0 === 0) return quad(l, x0 + g, g, x1 - g, g + t);
  if (x1 === w) return quad(l, x1 - g - t, y0 + g, x1 - g, y1 - g);
  if (y1 === h) return quad(l, x0 + g, y1 - g - t, x1 - g, y1 - g);
  return quad(l, g, y0 + g, g + t, y1 - g);
};

function Art({ x, y, size, children }: { x: number; y: number; size: number; children: React.ReactNode }) {
  return <svg x={x - size / 2} y={y - size} width={size} height={size} viewBox="0 0 64 64" overflow="visible">{children}</svg>;
}

export default function LandMap({ layout: l, view: v, pos, options, picked, look, moverId, moving, onCell }: {
  layout: LandLayout; view: LandView; pos: Record<number, number>; options: number[]; picked: number | null; look: number | null;
  moverId: number | null; moving: boolean; onCell: (cell: number) => void;
}) {
  const rects = RECTS[l.id];
  const w = l.cols - 2 + l.corner * 2, h = l.rows - 2 + l.corner * 2;
  const center = (cell: number) => { const [x0, y0, x1, y1] = rects[cell]; return l.project((x0 + x1) / 2, (y0 + y1) / 2); };
  const order = Array.from({ length: CELL_COUNT }, (_, i) => i).sort((a, b) => center(a)[1] - center(b)[1]);
  const slab = quad(l, -l.rim, -l.rim, w + l.rim, h + l.rim);
  const inner = quad(l, l.corner + 0.06, l.corner + 0.06, w - l.corner - 0.06, h - l.corner - 0.06);
  const pieceOf = (id: number) => v.players.find(p => p.userId === id)?.piece ?? 0;

  const stateOf = (i: number) => {
    const can = options.includes(i);
    return `${can ? styles.can : ""} ${picked === i ? styles.picked : ""} ${options.length && !can ? styles.off : ""} ${look === i ? styles.look : ""}`;
  };

  return (
    <svg viewBox={l.view.join(" ")} className={styles.map} role="group" aria-label="세계 지도 판">
      <defs>
        <pattern id={`airmail-${l.id}`} width="64" height="64" patternUnits="userSpaceOnUse" patternTransform="skewX(-28)">
          <rect width="64" height="64" fill="#fdf8ec" /><rect width="18" height="64" fill="#d8453d" /><rect x="32" width="18" height="64" fill="#2b62ad" />
        </pattern>
      </defs>

      {/* 받침: 옆면은 항공 우편 빗금 */}
      <polygon points={poly(slab.map(p => down(p, l.slab + 16)))} className={styles.ground} />
      {sides(slab, l.slab).map((s, i) => (
        <g key={i}><polygon points={poly(s)} fill={`url(#airmail-${l.id})`} />{i === 1 && <polygon points={poly(s)} fill="#22304a" opacity=".22" />}</g>
      ))}
      <polygon points={poly(slab)} fill="#e9dcc0" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      <polygon points={poly(inner)} fill="#f8f1e1" />
      <g transform={l.globe} className={styles.globe}><svg x="-3.3" y="-3.3" width="6.6" height="6.6" viewBox="0 0 400 400"><Globe /></svg></g>

      {order.map(i => {
        const x = LAND_CELLS[i], country = countryAt(i), land = v.lands[i];
        const [x0, y0, x1, y1] = rects[i];
        const top = quad(l, x0 + 0.03, y0 + 0.03, x1 - 0.03, y1 - 0.03);
        const own = land ? PIECE_COLORS[pieceOf(land.owner)] : null;
        const [front, right] = sides(top, l.thick);
        const label = country
          ? `${x.name}, ${land ? `${v.players.find(p => p.userId === land.owner)?.name} 소유 ${LEVELS[land.level]}, 통행료 ${tollOf(v.lands, i)}만` : `빈 나라, ${country.price}만`}`
          : x.name;
        return (
          <g key={i} role="button" tabIndex={0} aria-label={label} onClick={() => onCell(i)}
            onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCell(i); } }}
            className={`${styles.tile} ${country ? "" : styles[x.kind]} ${stateOf(i)}`}
            style={{ "--own": own ?? "#cdbf9f" } as CSSProperties}>
            <polygon points={poly(front)} className={styles.side} />
            <polygon points={poly(right)} className={styles.side} />
            <polygon points={poly(right)} fill="#22304a" opacity=".2" />
            <polygon points={poly(top)} className={`${styles.top} ${own ? styles.topOwned : ""}`} />
            {country && <polygon points={poly(bandOf(l, rects[i], w, h, 0.03))} fill={CONTINENTS[country.continent].color} />}
          </g>
        );
      })}

      {/* 국기 · 건물 → 글씨 순서로 칸 위에 올린다. 옆 칸 국기에 이름이 가리지 않게 글씨를 맨 나중에 그린다 */}
      {order.map(i => {
        const country = countryAt(i), level = v.lands[i]?.level ?? 0, kind = LAND_CELLS[i].kind;
        const [cx, cy] = center(i);
        const flag = { x: cx - l.flag / 2 - (level > 0 ? l.flag * 0.42 : 0), y: cy + l.flagY - l.flag * 0.375, width: l.flag, height: l.flag * 0.75 };
        return (
          <g key={i} aria-hidden className={`${styles.tile} ${styles.label} ${stateOf(i)}`}>
            {country && <><image href={`/boardgame/flags/${country.flag}.svg`} {...flag} /><rect {...flag} className={styles.flagLine} /></>}
            {level > 0 && (
              <g transform={`translate(${cx + l.build * 0.02} ${cy + l.flagY + l.flag * 0.375 + 1})`}>
                <g key={level} className={styles.building}><svg y={-l.build} width={l.build} height={l.build} viewBox="0 0 48 48" overflow="visible"><Building level={level} /></svg></g>
              </g>
            )}
            {kind !== "country" && <Art x={cx} y={cy + l.iconY + l.icon / 2} size={isBig(i) ? l.bigIcon : l.icon}><SpecialIcon kind={kind} /></Art>}
          </g>
        );
      })}
      {order.map(i => {
        const x = LAND_CELLS[i], country = countryAt(i), land = v.lands[i];
        const [cx, cy] = center(i);
        const toll = land ? tollOf(v.lands, i) : 0;
        return (
          <g key={i} aria-hidden className={`${styles.tile} ${styles.label} ${stateOf(i)}`}>
            {!country && <text x={cx} y={cy + l.iconY + l.icon / 2 + l.name * 0.75} fontSize={l.name * 0.93} className={styles.name}>{x.name}</text>}
            {country && <text x={cx} y={cy + l.nameY} fontSize={l.name} className={styles.name}>{x.name}</text>}
            {country && !land && <text x={cx} y={cy + l.priceY} fontSize={l.price} className={styles.price}>{country.price}만</text>}
            {land && (
              <>
                <text x={cx + l.price * 0.55} y={cy + l.priceY} fontSize={l.price} className={styles.toll}>{toll}만</text>
                <Art x={cx + l.price * 0.55 - (`${toll}`.length * 0.31 + 1.1) * l.price} y={cy + l.priceY + l.price * 0.62} size={l.price * 1.25}><Piece index={pieceOf(land.owner)} /></Art>
              </>
            )}
          </g>
        );
      })}

      {/* 말: 가까운(아래쪽) 말이 앞에 오게 */}
      <g aria-hidden className={styles.pawns}>
        {v.players.filter(p => !p.out).map(p => {
          const cell = pos[p.userId] ?? 0;
          const same = v.players.filter(q => !q.out && (pos[q.userId] ?? 0) === cell);
          const k = same.findIndex(q => q.userId === p.userId) - (same.length - 1) / 2;
          const [x, y] = center(cell);
          const mover = p.userId === moverId;
          return (
            <g key={p.userId} className={styles.pawn} style={{ transform: `translate(${(x + k * l.spread).toFixed(1)}px, ${(y + l.pawnY).toFixed(1)}px)` }}>
              <ellipse cx="0" cy="0" rx={l.pawn * 0.4} ry={l.pawn * 0.15} fill="#22304a" opacity=".35" />
              {mover && <ellipse cx="0" cy="0" rx={l.pawn * 0.5} ry={l.pawn * 0.2} fill="none" stroke={PIECE_COLORS[p.piece]} strokeWidth={l.pawn * 0.07} />}
              <g className={mover ? (moving ? styles.hopFast : styles.hop) : ""}><Art x={0} y={2} size={l.pawn}><Piece index={p.piece} /></Art></g>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
