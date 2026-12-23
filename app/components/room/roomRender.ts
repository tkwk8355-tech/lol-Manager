// =============================================================
// 방꾸미기: 비스듬한(아이소메트릭) 방 그리기
// - 좌표: 바닥 x(오른쪽 아래로) · y(왼쪽 아래로) · z(위) 단위는 칸
// - 벽: 왼쪽 벽 = x=0 면, 오른쪽 벽 = y=0 면
// - 가구 그림은 roomArt.ts, 여기는 투영 · 벽/바닥 · 정렬 · 클릭 판정
// - 방 크기(한 변 칸 수)는 방마다 다르다(방 넓히기). 캔버스 크기(ROOM_W × ROOM_H)는 기본 크기(ROOM_SIZE칸) 기준으로 고정이고,
//   더 큰 방은 원래 크기로 그린 뒤 캔버스에 맞게 줄인다(K). 공개 함수가 시작할 때 setSize()로 크기를 맞춘다.
// =============================================================

import {
  CATALOG_MAP, ROOM_SIZE, WALL_HEIGHT as WH, clampRoomSize, floorBox, footprint, furnitureImagePath, isDoor, isInsideCage, isWallPlacement,
  type FloorPlacement, type Placement, type RoomData, type WallPlacement,
} from "@/lib/roomShared";
import { ART, WALL_ART, type Painter, type WallPainter } from "./roomArt";

export const TW = 64; // 바닥 한 칸 가로 (화면 px)
export const TH = 32; // 바닥 한 칸 세로
export const ZS = 32; // 높이 1칸
const nativeW = (n: number) => n * TW + 80;
const nativeH = (n: number) => WH * ZS + n * TH + 70;
export const ROOM_W = nativeW(ROOM_SIZE); // 720 (캔버스 논리 크기, 10칸 기준)
export const ROOM_H = nativeH(ROOM_SIZE); // 486

// 지금 그리는 방의 크기 · 원점 · 축소 비율 (공개 함수마다 setSize로 맞춘다)
let N = ROOM_SIZE;
let OX = ROOM_W / 2;
const OY = 26 + WH * ZS;
let K = 1; // 원래 크기 → 캔버스 비율 (기본 크기면 1)
let DX = 0, DY = 0; // 줄인 방을 캔버스 가운데에 두는 여백

const setSize = (size: number) => {
  N = clampRoomSize(size);
  OX = nativeW(N) / 2;
  K = Math.min(ROOM_W / nativeW(N), ROOM_H / nativeH(N));
  DX = (ROOM_W - nativeW(N) * K) / 2;
  DY = (ROOM_H - nativeH(N) * K) / 2;
};
/** 캔버스 좌표 → 원래 크기 좌표 */
const toNative = (sx: number, sy: number) => ({ x: (sx - DX) / K, y: (sy - DY) / K });
/** 면적 · 길이에 맞춰 무늬 개수를 늘린다 (기본 크기 기준 개수) */
const byArea = (count: number) => Math.round(count * (N / ROOM_SIZE) ** 2);
const byLength = (count: number) => Math.round(count * (N / ROOM_SIZE));
const T = 0.16; // 벽 두께
const LINE = "rgba(74, 52, 40, 0.55)";

export type V3 = [number, number, number];
export const iso = (x: number, y: number, z = 0) => ({ x: OX + (x - y) * (TW / 2), y: OY + (x + y) * (TH / 2) - z * ZS });

/** 캔버스 좌표 → 바닥 좌표 (칸, 소수). size = 방 한 변 칸 수 */
export const screenToFloor = (sx: number, sy: number, size = ROOM_SIZE) => {
  setSize(size);
  const q = toNative(sx, sy);
  const a = (q.x - OX) / (TW / 2), b = (q.y - OY) / (TH / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
};

/** 캔버스 좌표 → 벽 위치 (어느 벽, 벽 따라 몇 칸) */
export const screenToWall = (sx: number, size = ROOM_SIZE) => {
  setSize(size);
  const a = ((sx - DX) / K - OX) / (TW / 2);
  return a >= 0 ? { wall: "R" as const, u: a } : { wall: "L" as const, u: -a };
};

// ------------------------------ 색 ------------------------------

export const shade = (hex: string, amount: number) => {
  const n = parseInt(hex.slice(1, 7), 16);
  const t = amount < 0 ? 0 : 255;
  const p = Math.abs(amount);
  const mix = (c: number) => Math.round(c + (t - c) * p);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};

const polyPath = (ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[]) => {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
};

const fillPoly = (ctx: CanvasRenderingContext2D, pts: V3[], fill: string | CanvasGradient, stroke: string | null = LINE, lw = 1.2) => {
  polyPath(ctx, pts.map(p => iso(...p)));
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.lineJoin = "round"; ctx.stroke(); }
};

/** 축에 맞춘 상자: 윗면 · 왼쪽 앞면(+y) · 오른쪽 앞면(+x) */
export const drawBox = (ctx: CanvasRenderingContext2D, x: number, y: number, z: number, w: number, d: number, h: number, color: string, top?: string) => {
  const x2 = x + w, y2 = y + d, z2 = z + h;
  if (h > 0.001) {
    fillPoly(ctx, [[x, y2, z], [x2, y2, z], [x2, y2, z2], [x, y2, z2]], shade(color, -0.04));
    fillPoly(ctx, [[x2, y, z], [x2, y2, z], [x2, y2, z2], [x2, y, z2]], shade(color, -0.2));
  }
  fillPoly(ctx, [[x, y, z2], [x2, y, z2], [x2, y2, z2], [x, y2, z2]], top ?? shade(color, 0.14));
};

/** 벽 면 위에 2D로 그리기: 안에서 (u*S, -z*S) 좌표를 쓴다 */
export const PLANE_S = 40;
// 왼쪽 벽은 u가 화면 오른쪽→왼쪽으로 커져서 글자가 뒤집히므로, 폭 w 안에서 좌우를 한 번 더 뒤집는다
const withWallPlane = (ctx: CanvasRenderingContext2D, wall: "L" | "R", u0: number, out: number, draw: (c: CanvasRenderingContext2D) => void, w = N) => {
  const P = (u: number, z: number): V3 => (wall === "L" ? [out, u0 + u, z] : [u0 + u, out, z]);
  const o = iso(...P(0, 0)), ex = iso(...P(1, 0)), ez = iso(...P(0, 1));
  ctx.save();
  ctx.transform((ex.x - o.x) / PLANE_S, (ex.y - o.y) / PLANE_S, -(ez.x - o.x) / PLANE_S, -(ez.y - o.y) / PLANE_S, o.x, o.y);
  if (wall === "L") { ctx.translate(w * PLANE_S, 0); ctx.scale(-1, 1); }
  draw(ctx);
  ctx.restore();
};

// ------------------------------ PNG 그림 불러오기 ------------------------------
// 가구 · 벽지 · 바닥재 · 벽 장식 PNG를 같이 쓴다. 다 불러와지거나 없다고 판정되면 subscribeSprites로 알린다 (다시 그리기)
// 모든 PNG는 2배 크기: 1칸 = 128px (IMG_PX)
type Sprite = { img: HTMLImageElement; state: "loading" | "ok" | "missing" };
const sprites = new Map<string, Sprite>();
const spriteListeners = new Set<() => void>();
const IMG_PX = 128;

/** PNG가 다 불러와지거나 없다고 판정되면 알려준다 (다시 그리기용). 해제 함수를 돌려준다 */
export const subscribeSprites = (cb: () => void) => {
  spriteListeners.add(cb);
  return () => { spriteListeners.delete(cb); };
};

/** path = public 기준 주소 (예: /furniture/bed_0.png) */
const loadImage = (path: string): Sprite | null => {
  if (typeof Image === "undefined") return null;
  let s = sprites.get(path);
  if (!s) {
    const img = new Image();
    const sp: Sprite = { img, state: "loading" };
    const done = (state: Sprite["state"]) => { sp.state = state; spriteListeners.forEach(f => f()); };
    img.onload = () => done("ok");
    img.onerror = () => done("missing");
    img.src = path;
    sprites.set(path, sp);
    s = sp;
  }
  return s;
};

/** 불러온 PNG만 돌려준다. 없거나 아직 불러오는 중이면 null → 코드 그림으로 그린다 (다 오면 다시 그려진다) */
const readyImage = (path: string) => {
  const s = loadImage(path);
  return s?.state === "ok" ? s.img : null;
};

const newCanvas = (w: number, h: number) => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
};

/** 벽지 · 바닥재 PNG를 방 크기만큼 이어 붙인 그림 (이음새 없이 한 번에 그리려고). 방 크기마다 한 번만 만든다 */
const tiledCache = new Map<string, HTMLCanvasElement | null>();
const tiled = (img: HTMLImageElement, w: number, h: number) => {
  const key = `${img.src}|${w}|${h}`;
  if (!tiledCache.has(key)) {
    const c = newCanvas(w, h);
    const g = c?.getContext("2d");
    if (c && g) {
      for (let x = 0; x < w; x += img.naturalWidth) for (let y = 0; y < h; y += img.naturalHeight) g.drawImage(img, x, y);
    }
    tiledCache.set(key, g ? c : null);
  }
  return tiledCache.get(key) ?? null;
};

/** PNG 평균색 (바닥 두께 단면 색으로 쓴다) */
const avgCache = new Map<string, string>();
const avgColor = (img: HTMLImageElement, fallback: string) => {
  if (!avgCache.has(img.src)) {
    const c = newCanvas(1, 1);
    const g = c?.getContext("2d");
    let color = fallback;
    if (g) {
      try {
        g.drawImage(img, 0, 0, 1, 1);
        const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
        color = `#${[r, gr, b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
      } catch { /* 읽을 수 없는 그림이면 기본색 */ }
    }
    avgCache.set(img.src, color);
  }
  return avgCache.get(img.src) ?? fallback;
};

// ------------------------------ 벽지 · 바닥 ------------------------------
// PNG가 있으면 PNG, 없으면 아래 코드 그림. 규칙은 public/wallpaper/README.txt · public/flooring/README.txt
// - 벽지: public/wallpaper/{key}.png = 벽을 정면에서 본 평평한 그림. 높이 384px(벽 3칸, 걸레받이 포함), 폭은 128px(1칸)의 배수.
//   오른쪽 · 왼쪽 벽에 옆으로 이어 붙인다. 왼쪽 벽은 {key}_L.png가 있으면 그걸, 없으면 같은 그림을 살짝 어둡게.
// - 바닥재: public/flooring/{key}.png = 바닥을 위에서 본 평평한 정사각형 그림. 128px(1칸)의 배수. 방 크기만큼 이어 붙인다.
//   그림 오른쪽(→)이 방의 오른쪽 아래 방향(x), 그림 아래쪽(↓)이 왼쪽 아래 방향(y).

type WallStyle = { base: string; left: string; deco?: "stripe" | "dots" | "cloud" | "stars" | "brick" | "panel" | "check"; accent?: string };
const WALLPAPERS: Record<string, WallStyle> = {
  wp_cream: { base: "#f7ecdc", left: "#efe0ca" },
  wp_pink: { base: "#f9d9dc", left: "#f2c9cd", deco: "stripe", accent: "rgba(255,255,255,0.5)" },
  wp_mint: { base: "#d6f0e3", left: "#c6e7d6", deco: "dots", accent: "rgba(255,255,255,0.75)" },
  wp_sky: { base: "#cfe6fb", left: "#bcdaf6", deco: "cloud", accent: "rgba(255,255,255,0.9)" },
  wp_night: { base: "#2c3466", left: "#252c58", deco: "stars", accent: "#ffe9a8" },
  wp_brick: { base: "#c8664f", left: "#b85a45", deco: "brick", accent: "rgba(255,236,220,0.55)" },
  wp_wood: { base: "#c99a6b", left: "#bb8d5f", deco: "panel", accent: "rgba(80,45,20,0.25)" },
  // 아래 다섯은 PNG가 기본. 색은 그림을 불러오기 전에만 보인다
  wp_pocha: { base: "#e03a22", left: "#cf3420" },
  wp_palace: { base: "#f3cfc6", left: "#e9c2b8" },
  wp_rose_ribbon: { base: "#fdf3e2", left: "#f3e7d3" },
  wp_rococo: { base: "#f1d7ca", left: "#e7cabc" },
  wp_crown_ribbon: { base: "#fdf5e6", left: "#f3e9d7" },
  wp_lavender: { base: "#e6ddf7", left: "#dad0f0", deco: "check", accent: "rgba(150,120,210,0.22)" },
};

type FloorStyle = { a: string; b: string; kind: "plank" | "tile" | "carpet" | "marble" | "grass" };
const FLOORS: Record<string, FloorStyle> = {
  fl_wood: { a: "#d8a878", b: "#cf9d6c", kind: "plank" },
  fl_birch: { a: "#efdcc0", b: "#e7d1b1", kind: "plank" },
  fl_pink: { a: "#f6d3da", b: "#efc2cc", kind: "tile" },
  fl_check: { a: "#f4f1ea", b: "#5d6470", kind: "tile" },
  fl_carpet: { a: "#b9bcc3", b: "#b0b3ba", kind: "carpet" },
  fl_dark: { a: "#8a5a3b", b: "#7d5034", kind: "plank" },
  fl_marble: { a: "#f2f1ee", b: "#e6e4df", kind: "marble" },
  fl_pocha: { a: "#4b4043", b: "#443a3d", kind: "tile" },
  fl_palace: { a: "#f3d9c9", b: "#edcfbe", kind: "tile" },
  fl_ivory_rose: { a: "#efd3c5", b: "#e9c9ba", kind: "tile" },
  fl_grass: { a: "#8fcf6e", b: "#82c463", kind: "grass" },
};

// 같은 무늬가 매번 같은 자리에 오도록 고정 난수
const rand = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/** 코드 그림으로 벽 두 면 그리기 (걸레받이까지). PNG 뽑기 · PNG 없을 때 */
const drawWallFaces = (ctx: CanvasRenderingContext2D, wpKey: string) => {
  const st = WALLPAPERS[wpKey] ?? WALLPAPERS.wp_cream;
  // 왼쪽 벽 (x = 0)
  fillPoly(ctx, [[0, 0, 0], [0, N, 0], [0, N, WH], [0, 0, WH]], st.left);
  // 오른쪽 벽 (y = 0)
  fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, 0, WH], [0, 0, WH]], st.base);

  // 무늬 (벽 면을 잘라서)
  const deco = (wall: "L" | "R") => {
    const P = (u: number, z: number): V3 => (wall === "L" ? [0, u, z] : [u, 0, z]);
    ctx.save();
    polyPath(ctx, [P(0, 0), P(N, 0), P(N, WH), P(0, WH)].map(p => iso(...p)));
    ctx.clip();
    ctx.fillStyle = st.accent ?? "#fff";
    ctx.strokeStyle = st.accent ?? "#fff";
    if (st.deco === "stripe") {
      for (let u = 0.25; u < N; u += 0.5) fillPoly(ctx, [P(u, 0), P(u + 0.18, 0), P(u + 0.18, WH), P(u, WH)], st.accent!, null);
    } else if (st.deco === "dots") {
      for (let u = 0.25; u < N; u += 0.5) for (let z = 0.3; z < WH; z += 0.45) {
        const q = iso(...P(u + ((Math.round(z / 0.45) % 2) * 0.25), z));
        ctx.beginPath(); ctx.ellipse(q.x, q.y, 2.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (st.deco === "cloud") {
      for (let i = 0; i < byLength(5); i++) {
        const q = iso(...P(0.8 + i * 1.6 + rand(i + (wall === "L" ? 9 : 0)) * 0.6, 1.4 + rand(i + 3) * 1.2));
        for (const [dx, dy, r] of [[0, 0, 9], [10, -4, 11], [21, 0, 8], [10, 3, 9]]) {
          ctx.beginPath(); ctx.arc(q.x + dx, q.y + dy, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (st.deco === "stars") {
      for (let i = 0; i < byLength(26); i++) {
        const q = iso(...P(rand(i + (wall === "L" ? 50 : 0)) * N, 0.4 + rand(i + 99) * (WH - 0.5)));
        const r = 1 + rand(i + 7) * 1.8;
        ctx.globalAlpha = 0.5 + rand(i + 3) * 0.5;
        ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const m = iso(...P(wall === "R" ? 6.2 : 5.5, 2.3));
      ctx.beginPath(); ctx.arc(m.x, m.y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = WALLPAPERS.wp_night.base;
      ctx.beginPath(); ctx.arc(m.x + 5, m.y - 3, 10, 0, Math.PI * 2); ctx.fill();
    } else if (st.deco === "brick" || st.deco === "panel" || st.deco === "check") {
      withWallPlane(ctx, wall, 0, 0, (c) => {
        const S = PLANE_S;
        c.strokeStyle = st.accent!; c.fillStyle = st.accent!; c.lineWidth = st.deco === "brick" ? 3 : 2;
        if (st.deco === "brick") {
          for (let r = 0; r * 0.25 < WH; r++) {
            const z = r * 0.25;
            c.beginPath(); c.moveTo(0, -z * S); c.lineTo(N * S, -z * S); c.stroke();
            for (let u = (r % 2) * 0.3; u < N; u += 0.6) { c.beginPath(); c.moveTo(u * S, -z * S); c.lineTo(u * S, -(z + 0.25) * S); c.stroke(); }
          }
        } else if (st.deco === "panel") {
          for (let u = 0.5; u < N; u += 0.5) { c.beginPath(); c.moveTo(u * S, 0); c.lineTo(u * S, -WH * S); c.stroke(); }
          c.fillStyle = "rgba(255,255,255,0.1)";
          for (let u = 0; u < N; u += 1) c.fillRect(u * S + 3, -WH * S, 6, WH * S);
        } else {
          for (let u = 0; u < N; u += 0.5) c.fillRect(u * S, -WH * S, 0.25 * S, WH * S);
          for (let z = 0; z < WH; z += 0.5) c.fillRect(0, -(z + 0.25) * S, N * S, 0.25 * S);
        }
      });
    }
    ctx.restore();
  };
  if (st.deco) { deco("L"); deco("R"); }

  // 걸레받이
  fillPoly(ctx, [[0, 0, 0], [0, N, 0], [0, N, 0.18], [0, 0, 0.18]], shade(st.left, -0.25), null);
  fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, 0, 0.18], [0, 0, 0.18]], shade(st.base, -0.25), null);
};

/** 벽지 PNG를 한쪽 벽에 붙이기 */
const drawWallImage = (ctx: CanvasRenderingContext2D, wall: "L" | "R", img: HTMLImageElement, darken: boolean) => {
  const P = (u: number, z: number): V3 => (wall === "L" ? [0, u, z] : [u, 0, z]);
  ctx.save();
  polyPath(ctx, [P(0, 0), P(N, 0), P(N, WH), P(0, WH)].map(p => iso(...p)));
  ctx.clip();
  withWallPlane(ctx, wall, 0, 0, (c) => {
    const S = PLANE_S;
    const strip = tiled(img, N * IMG_PX, img.naturalHeight);
    if (strip) c.drawImage(strip, 0, -WH * S, N * S, WH * S);
    else for (let u = 0; u < N; u += img.naturalWidth / IMG_PX) c.drawImage(img, u * S, -WH * S, (img.naturalWidth / IMG_PX) * S, WH * S);
  });
  if (darken) fillPoly(ctx, [P(0, 0), P(N, 0), P(N, WH), P(0, WH)], "rgba(70,45,20,0.06)", null);
  ctx.restore();
  fillPoly(ctx, [P(0, 0), P(N, 0), P(N, WH), P(0, WH)], "rgba(0,0,0,0)");
};

const drawWalls = (ctx: CanvasRenderingContext2D, wpKey: string) => {
  const img = readyImage(`/wallpaper/${wpKey}.png`);
  if (img) {
    // 왼쪽 벽 전용 그림({key}_L.png)이 있으면 그걸, 없으면 같은 그림을 살짝 어둡게
    const left = readyImage(`/wallpaper/${wpKey}_L.png`);
    drawWallImage(ctx, "L", left ?? img, !left);
    drawWallImage(ctx, "R", img, false);
  }
  else drawWallFaces(ctx, wpKey);
  // 벽 윗면(두께) + 끝 단면
  const cap = "#f4efe8", edge = "#d9d0c4";
  fillPoly(ctx, [[0, 0, WH], [0, N, WH], [-T, N, WH], [-T, -T, WH]], cap);
  fillPoly(ctx, [[0, 0, WH], [N, 0, WH], [N, -T, WH], [-T, -T, WH]], cap);
  fillPoly(ctx, [[0, N, 0], [0, N, WH], [-T, N, WH], [-T, N, 0]], edge);
  fillPoly(ctx, [[N, 0, 0], [N, 0, WH], [N, -T, WH], [N, -T, 0]], shade(edge, -0.1));
};

/** 코드 그림으로 바닥 윗면 그리기 (무늬까지). PNG 뽑기 · PNG 없을 때 */
const drawFloorSurface = (ctx: CanvasRenderingContext2D, flKey: string, outline = true) => {
  const st = FLOORS[flKey] ?? FLOORS.fl_wood;
  fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, N, 0], [0, N, 0]], st.a, outline ? LINE : null);
  ctx.save();
  polyPath(ctx, [[0, 0, 0], [N, 0, 0], [N, N, 0], [0, N, 0]].map(p => iso(...(p as V3))));
  ctx.clip();
  if (st.kind === "tile") {
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if ((x + y) % 2) fillPoly(ctx, [[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]], st.b, null);
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
    for (let i = 1; i < N; i++) {
      let a = iso(i, 0), b = iso(i, N); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      a = iso(0, i); b = iso(N, i); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  } else if (st.kind === "plank") {
    // 판자: y 방향으로 길게, 이음새는 엇갈리게
    for (let i = 0; i < N * 2; i++) {
      const y0 = i / 2;
      if (i % 2) fillPoly(ctx, [[0, y0, 0], [N, y0, 0], [N, y0 + 0.5, 0], [0, y0 + 0.5, 0]], st.b, null);
      ctx.strokeStyle = "rgba(90,55,30,0.18)"; ctx.lineWidth = 1;
      const a = iso(0, y0), b = iso(N, y0);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      for (let x = (i % 4) * 0.75 + 0.6; x < N; x += 3) {
        const p = iso(x, y0), q = iso(x, y0 + 0.5);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    }
  } else if (st.kind === "marble") {
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if ((x + y) % 2) fillPoly(ctx, [[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]], st.b, null);
    ctx.strokeStyle = "rgba(140,140,150,0.28)"; ctx.lineWidth = 1;
    for (let i = 0; i < byArea(26); i++) {
      let x = rand(i) * N, y = rand(i + 40) * N;
      ctx.beginPath();
      let q = iso(x, y); ctx.moveTo(q.x, q.y);
      for (let k = 0; k < 4; k++) { x += (rand(i * 7 + k) - 0.3) * 0.7; y += (rand(i * 11 + k) - 0.5) * 0.5; q = iso(x, y); ctx.lineTo(q.x, q.y); }
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    for (let i = 1; i < N; i++) {
      let a = iso(i, 0), b = iso(i, N); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      a = iso(0, i); b = iso(N, i); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  } else if (st.kind === "grass") {
    ctx.strokeStyle = "rgba(60,130,50,0.45)"; ctx.lineWidth = 1.2;
    for (let i = 0; i < byArea(220); i++) {
      const p = iso(rand(i) * N, rand(i + 300) * N);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 1.5, p.y - 4); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 1.5, p.y - 4); ctx.stroke();
    }
    const petals = ["#ffffff", "#ffe066", "#ffb3c6"];
    for (let i = 0; i < byArea(18); i++) {
      const p = iso(rand(i + 900) * N, rand(i + 700) * N);
      ctx.fillStyle = petals[i % 3];
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -1.6], [0, 1.6]]) { ctx.beginPath(); ctx.arc(p.x + dx, p.y + dy, 1.7, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = "#f4a261"; ctx.beginPath(); ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    for (let i = 0; i < byArea(260); i++) {
      const p = iso(rand(i) * N, rand(i + 500) * N);
      ctx.fillRect(p.x, p.y, 1.5, 1.5);
    }
  }
  ctx.restore();
};

/** 바닥재 PNG를 바닥 윗면에 깔기 */
const drawFloorImage = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, outline = true) => {
  const o = iso(0, 0);
  ctx.save();
  ctx.transform(TW / 2 / IMG_PX, TH / 2 / IMG_PX, -TW / 2 / IMG_PX, TH / 2 / IMG_PX, o.x, o.y);
  const sheet = tiled(img, N * IMG_PX, N * IMG_PX);
  if (sheet) ctx.drawImage(sheet, 0, 0);
  else {
    ctx.beginPath(); ctx.rect(0, 0, N * IMG_PX, N * IMG_PX); ctx.clip();
    for (let x = 0; x < N * IMG_PX; x += img.naturalWidth) for (let y = 0; y < N * IMG_PX; y += img.naturalHeight) ctx.drawImage(img, x, y);
  }
  ctx.restore();
  if (outline) fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, N, 0], [0, N, 0]], "rgba(0,0,0,0)");
};

/** cell = 집 전체 보기의 방 (이웃 방과 이어지게 테두리 · 가려진 단면을 뺀다) */
const drawFloor = (ctx: CanvasRenderingContext2D, flKey: string, cell?: HouseCell) => {
  const img = readyImage(`/flooring/${flKey}.png`);
  const edge = img ? avgColor(img, (FLOORS[flKey] ?? FLOORS.fl_wood).a) : (FLOORS[flKey] ?? FLOORS.fl_wood).a;
  // 바닥 두께 (앞 단면)
  if (!cell?.joinY) fillPoly(ctx, [[0, N, 0], [N, N, 0], [N, N, -0.35], [0, N, -0.35]], shade(edge, -0.3));
  if (!cell?.joinX) fillPoly(ctx, [[N, 0, 0], [N, N, 0], [N, N, -0.35], [N, 0, -0.35]], shade(edge, -0.42));
  if (img) drawFloorImage(ctx, img, !cell);
  else drawFloorSurface(ctx, flKey, !cell);
  // 벽과 닿는 그늘
    ctx.save();
  ctx.globalAlpha = 0.18;
  fillPoly(ctx, [[0, 0, 0], [0.5, 0, 0], [0.5, N, 0], [0, N, 0]], "#3a2a1c", null);
  fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, 0.5, 0], [0, 0.5, 0]], "#3a2a1c", null);
  ctx.restore();
};

// ------------------------------ 가구 ------------------------------

/**
 * 바닥 가구 붓. 가구 그림은 '뒤(ly=0) → 앞(ly=d)' 순서로 그려져 있다.
 * - r 0 · 1: 앞이 보는 사람 쪽이라 그 순서대로 바로 그린다.
 * - r 2 · 3: 앞이 벽 쪽이라 순서가 뒤집힌다 → 상자 · 면 · 원을 모아 두었다가 뒤(x+y 작은 것)부터 정렬해서 그린다.
 *   그림이 ctx를 직접 쓰는 순간(잎사귀 · 전등갓 등)에는 그 전까지 모은 것을 먼저 그려서 원래 겹침 순서를 지킨다.
 */
const makePainter = (ctx: CanvasRenderingContext2D, p: FloorPlacement): { painter: Painter; flush: () => void } => {
  const c = CATALOG_MAP[p.k];
  const lw = c?.w ?? 1, ld = c?.d ?? 1;
  const r = p.r;
  // 가구 기준 좌표 → 방 좌표
  const W = (lx: number, ly: number, z: number): V3 =>
    r === 1 ? [p.x + ly, p.y + lx, z]
    : r === 2 ? [p.x + (lw - lx), p.y + (ld - ly), z]
    : r === 3 ? [p.x + (ld - ly), p.y + (lw - lx), z]
    : [p.x + lx, p.y + ly, z];
  const pt = (lx: number, ly: number, z: number) => iso(...W(lx, ly, z));

  const back = r === 2 || r === 3;
  const queue: { key: number; run: () => void }[] = [];
  const flush = () => { queue.splice(0).sort((a, b) => a.key - b.key).forEach(q => q.run()); };
  const later = (pts: V3[], run: () => void) => {
    if (!back) { run(); return; }
    let sx = 0, sy = 0, sz = 0;
    for (const q of pts) { sx += q[0]; sy += q[1]; sz += q[2]; }
    const n = pts.length || 1;
    queue.push({ key: (sx + sy) / n + (sz / n) * 0.02, run });
  };
  // 그림이 ctx를 직접 만지면 모아 둔 것을 먼저 그린다
  const paintCtx = back
    ? new Proxy(ctx, {
        get(t, k) { flush(); const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; },
        set(t, k, v) { flush(); return Reflect.set(t, k, v, t); },
      })
    : ctx;

  const painter: Painter = {
    ctx: paintCtx, w: lw, d: ld, pt, mirror: r === 1 || r === 2,
    box: (lx, ly, z, w, d, h, color, top) => {
      // 방 좌표에서 축에 맞춘 상자로 바꿔서 그린다 (보이는 면만 그려진다)
      const a = W(lx, ly, z), b = W(lx + w, ly + d, z);
      const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]);
      const bw = Math.abs(b[0] - a[0]), bd = Math.abs(b[1] - a[1]);
      later([[x0 + bw / 2, y0 + bd / 2, z + h / 2]], () => drawBox(ctx, x0, y0, z, bw, bd, h, color, top));
    },
    quad: (pts, fill, stroke = true) => {
      const wp = pts.map(q => W(...q));
      later(wp, () => fillPoly(ctx, wp, fill, stroke ? LINE : null));
    },
    front: (ly, lx, z, w, h, fill, stroke = true) => {
      const wp = [W(lx, ly, z), W(lx + w, ly, z), W(lx + w, ly, z + h), W(lx, ly, z + h)];
      later(wp, () => fillPoly(ctx, wp, fill, stroke ? LINE : null));
    },
    disc: (cx, cy, z, rx, ry, fill, stroke = true) => {
      const pts: V3[] = [];
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; pts.push(W(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, z)); }
      later(pts, () => fillPoly(ctx, pts, fill, stroke ? LINE : null));
    },
    ball: (lx, ly, z, rad, fill) => {
      later([W(lx, ly, z)], () => {
        const q = pt(lx, ly, z);
        ctx.beginPath(); ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
        ctx.fillStyle = fill; ctx.fill();
        ctx.strokeStyle = LINE; ctx.lineWidth = 1.1; ctx.stroke();
      });
    },
  };
  return { painter, flush };
};

const makeWallPainter = (ctx: CanvasRenderingContext2D, p: WallPlacement): WallPainter => {
  const c = CATALOG_MAP[p.k];
  const W = (u: number, out: number, z: number): V3 => (p.wall === "L" ? [out, p.u + u, z] : [p.u + u, out, z]);
  return {
    ctx, w: c?.w ?? 1, z0: c?.z ?? 1, h: c?.h ?? 1, pt: (u, z, out = 0) => iso(...W(u, out, z)),
    rect: (u, z, w, h, fill, stroke = true, out = 0.01) => fillPoly(ctx, [W(u, out, z), W(u + w, out, z), W(u + w, out, z + h), W(u, out, z + h)], fill, stroke ? LINE : null),
    box: (u, out, z, w, d, h, color) =>
      p.wall === "L" ? drawBox(ctx, out, p.u + u, z, d, w, h, color) : drawBox(ctx, p.u + u, out, z, w, d, h, color),
    disc: (cu, cz, r, fill, stroke = true) => {
      const pts: V3[] = [];
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; pts.push(W(cu + Math.cos(a) * r, 0.02, cz + Math.sin(a) * r * 1.0)); }
      fillPoly(ctx, pts, fill, stroke ? LINE : null);
    },
    plane: (draw, out = 0.03) => withWallPlane(ctx, p.wall, p.u, out, draw, c?.w ?? 1),
    S: PLANE_S,
  };
};

/** 앞뒤 순서: 뒤(x+y 작은 것)부터 */
const depthKey = (p: FloorPlacement) => {
  const f = floorBox(p);
  const rugFirst = CATALOG_MAP[p.k]?.cat === "rug" ? -1000 : 0;
  return rugFirst + (f.x0 + f.w / 2) + (f.y0 + f.d / 2);
};

/** 선택/미리보기 테두리용 상자 꼭짓점 (화면) */
export const itemHull = (p: Placement) => {
  const c = CATALOG_MAP[p.k];
  if (isWallPlacement(p)) {
    const w = c?.w ?? 1, z = c?.z ?? 1, h = c?.h ?? 1;
    const W = (u: number, zz: number): V3 => (p.wall === "L" ? [0, p.u + u, zz] : [p.u + u, 0, zz]);
    return [W(0, z), W(w, z), W(w, z + h), W(0, z + h)].map(q => iso(...q));
  }
  const { x0: x, y0: y, w, d } = floorBox(p);
  const h = Math.max(0.1, c?.h ?? 1);
  return ([[x, y, h], [x + w, y, h], [x + w, y, 0], [x + w, y + d, 0], [x, y + d, 0], [x, y + d, h]] as V3[]).map(q => iso(...q));
};

const inPoly = (px: number, py: number, pts: { x: number; y: number }[]) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/** 캔버스 좌표에 있는 가구 번호 (앞에 있는 것 우선, 없으면 -1) */
export const hitItem = (items: Placement[], sx: number, sy: number, size = ROOM_SIZE) => {
  setSize(size);
  const q = toNative(sx, sy);
  const order = drawOrder(items);
  for (let i = order.length - 1; i >= 0; i--) {
    if (inPoly(q.x, q.y, itemHull(items[order[i]]))) return order[i];
  }
  return -1;
};

const drawOrder = (items: Placement[]) => {
  const wall = items.map((p, i) => i).filter(i => isWallPlacement(items[i]));
  const floor = items.map((p, i) => i).filter(i => !isWallPlacement(items[i]));
  floor.sort((a, b) => depthKey(items[a] as FloorPlacement) - depthKey(items[b] as FloorPlacement));
  // 철창 안의 인형은 철창 바로 다음에 그린다 (그 위에 앞쪽 창살을 덧그린다: drawRoom)
  const cages = floor.filter(i => CATALOG_MAP[items[i].k]?.cage);
  if (!cages.length) return [...wall, ...floor];
  const cageOf = new Map<number, number>();
  for (const i of floor) { const c = cages.find(j => j !== i && isInsideCage(items[i], items[j])); if (c !== undefined) cageOf.set(i, c); }
  return [...wall, ...floor.filter(i => !cageOf.has(i)).flatMap(i => [i, ...floor.filter(j => cageOf.get(j) === i)])];
};

/** 방 번호 표 (문 위 · 출구 발판 위). x, y = 표 가운데 화면 좌표 */
const drawRoomTag = (ctx: CanvasRenderingContext2D, x: number, y: number, to: number) => {
  const text = to === 0 ? "메인" : `방 ${to + 1}`;
  ctx.save();
  ctx.font = "bold 10px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = "#fffaf0"; ctx.strokeStyle = LINE; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 8, w, 16, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#5a3e2b"; ctx.fillText(text, x, y + 0.5);
  ctx.restore();
};

/** 출구 발판: 바닥 칸 위 매트 + 바깥(앞쪽)을 가리키는 화살표 + 방 번호 표 */
const drawExitMat = (ctx: CanvasRenderingContext2D, p: FloorPlacement, hot: boolean) => {
  const { x, y } = p;
  const m = 0.1; // 칸 안쪽 여백
  fillPoly(ctx, [[x + m, y + m, 0.03], [x + 1 - m, y + m, 0.03], [x + 1 - m, y + 1 - m, 0.03], [x + m, y + 1 - m, 0.03]], hot ? "#e0a86a" : "#c98a4b");
  fillPoly(ctx, [[x + 0.2, y + 0.2, 0.04], [x + 0.8, y + 0.2, 0.04], [x + 0.8, y + 0.8, 0.04], [x + 0.2, y + 0.8, 0.04]], hot ? "#f2c48c" : "#e3ac6c", null);
  // 화살표: 오른쪽 앞 끝(x 끝 줄)이면 +x, 왼쪽 앞 끝(y 끝 줄)이면 +y 방향 (모서리 칸은 +x)
  const toX = x === N - 1;
  const P = (a: number, b: number): V3 => (toX ? [x + a, y + b, 0.05] : [x + b, y + a, 0.05]);
  fillPoly(ctx, [P(0.32, 0.42), P(0.55, 0.42), P(0.55, 0.3), P(0.78, 0.5), P(0.55, 0.7), P(0.55, 0.58), P(0.32, 0.58)], "#fffaf0", "rgba(90,62,43,0.7)", 1);
  if (typeof p.to === "number") { const c = iso(x + 0.5, y + 0.5, 0.75); drawRoomTag(ctx, c.x, c.y, p.to); }
};

// ------------------------------ 가구 PNG ------------------------------
// public/furniture/{key}_{r}.png. _0 = 기본 방향 (필수), _1 · _2 · _3 = 돌린 방향 (선택). 규칙은 public/furniture/README.txt
// - 2배 크기로 그린다. 폭 = (가로칸 + 깊이칸) × 64 + 32px, 높이는 자유
// - 가구 바닥 마름모의 왼쪽 · 오른쪽 꼭짓점이 그림 양 끝에서 16px 안쪽, 아래 꼭짓점이 그림 아래에서 16px 위
// - _1이 없으면 _0 좌우 반전, _2가 없으면 _0, _3이 없으면 _2(없으면 _0) 좌우 반전
// - PNG가 없으면 roomArt.ts 코드 그림으로 그린다
export const SPRITE_SCALE = 2;
export const SPRITE_PAD = 16;
// 가챠 가구는 public/furniture/{gacha}/ 폴더 (furnitureImagePath)
const loadSprite = (key: string, n: number) => loadImage(furnitureImagePath(key, n));

/** PNG로 그렸으면(또는 불러오는 중이라 비워 뒀으면) true, PNG가 없으면 false */
const drawFloorSprite = (ctx: CanvasRenderingContext2D, p: FloorPlacement) => {
  const front = loadSprite(p.k, 0);
  if (!front || front.state === "missing") return false;
  if (front.state === "loading") return true;
  // 방향별 그림이 있으면 그대로, 없으면 _0/_2를 좌우 반전 (반전하면 그늘 방향도 뒤집힌다)
  const pick = (n: number) => { const s = loadSprite(p.k, n); return s?.state === "ok" ? s.img : null; };
  const base = p.r >= 2 ? pick(2) ?? front.img : front.img;
  const own = p.r === 1 || p.r === 3 ? pick(p.r) : null;
  const img = own ?? base;
  const flip = (p.r === 1 || p.r === 3) && !own;
  const f = footprint(p);
  const sw = img.naturalWidth / SPRITE_SCALE, sh = img.naturalHeight / SPRITE_SCALE, pad = SPRITE_PAD / SPRITE_SCALE;
  // 칸이 1보다 작은 가구(인형 0.6 × 0.6)도 PNG는 1 × 1칸 규격(그림이 칸 가운데)이라 칸 크기 그대로 놓는다 (0.6칸은 칸 한가운데 = floorBox)
  const cw = Math.ceil(f.w), cd = Math.ceil(f.d);
  const left = iso(p.x, p.y + cd).x - pad;
  const bottom = iso(p.x + cw, p.y + cd).y + pad;
  ctx.save();
  if (flip) {
    ctx.translate(left + sw, bottom - sh);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, sw, sh);
  } else {
    ctx.drawImage(img, left, bottom - sh, sw, sh);
  }
  ctx.restore();
  return true;
};

/** 철창 앞쪽 창살 ({key}_{r}_front.png): 안에 든 인형 위에 덧그린다. 자리는 철창 그림과 같다 */
const drawCageFront = (ctx: CanvasRenderingContext2D, p: FloorPlacement) => {
  const img = readyImage(furnitureImagePath(p.k, p.r).replace(/\.png$/, "_front.png"));
  if (!img) return;
  const f = footprint(p), pad = SPRITE_PAD / SPRITE_SCALE;
  const sw = img.naturalWidth / SPRITE_SCALE, sh = img.naturalHeight / SPRITE_SCALE;
  ctx.drawImage(img, iso(p.x, p.y + f.d).x - pad, iso(p.x + f.w, p.y + f.d).y + pad - sh, sw, sh);
};

/** 코드 그림으로 바닥 가구 그리기 (PNG 뽑기 · PNG 없을 때) */
export const drawFloorArt = (ctx: CanvasRenderingContext2D, p: FloorPlacement) => {
  const { painter, flush } = makePainter(ctx, p);
  ART[p.k]?.(painter);
  flush();
};

// ------------------------------ 벽 장식 PNG ------------------------------
// public/walldeco/{key}.png = 벽 장식을 정면에서 본 평평한 그림. 규칙은 public/walldeco/README.txt
// - 크기: (폭칸 × 128 + 32) × (높이칸 × 128 + 32) px. 장식이 차지하는 칸 둘레로 16px 여백
// - 문(door)은 방 번호 표가 붙어서 코드 그림 그대로
export const WALL_PAD = 16;
/** 가챠 벽 장식: 이미 비스듬하게 그려진 그림. {key}_0 = 왼쪽 벽, {key}_1 = 오른쪽 벽 (여백 없이 폭 = 폭칸 × 64px).
 *  벽 칸의 화면 폭에 맞추고 아래 끝을 벽 칸 아래 끝에 맞춘다 */
const drawWallIsoSprite = (ctx: CanvasRenderingContext2D, p: WallPlacement) => {
  const s = loadSprite(p.k, p.wall === "L" ? 0 : 1);
  if (!s || s.state === "missing") return false;
  if (s.state === "loading") return true;
  const hull = itemHull(p);
  const left = Math.min(...hull.map(q => q.x)), right = Math.max(...hull.map(q => q.x)), bottom = Math.max(...hull.map(q => q.y));
  const w = right - left, h = (s.img.naturalHeight / s.img.naturalWidth) * w;
  ctx.drawImage(s.img, left, bottom - h, w, h);
  return true;
};

/** PNG로 그렸으면(또는 불러오는 중이라 비워 뒀으면) true, PNG가 없으면 false */
const drawWallSprite = (ctx: CanvasRenderingContext2D, p: WallPlacement) => {
  if (isDoor(p)) return false;
  if (CATALOG_MAP[p.k]?.gacha) return drawWallIsoSprite(ctx, p);
  const s = loadImage(`/walldeco/${p.k}.png`);
  if (!s || s.state === "missing") return false;
  if (s.state === "loading") return true;
  const c = CATALOG_MAP[p.k];
  const w = c?.w ?? 1, z = c?.z ?? 1, h = c?.h ?? 1, pad = WALL_PAD / IMG_PX;
  withWallPlane(ctx, p.wall, p.u, 0.03, (g) => {
    const S = PLANE_S;
    g.drawImage(s.img, -pad * S, -(z + h + pad) * S, (w + pad * 2) * S, (h + pad * 2) * S);
  }, w);
  return true;
};

const drawItem = (ctx: CanvasRenderingContext2D, p: Placement, hot = false) => {
  if (!isWallPlacement(p) && p.k === "exitmat") { drawExitMat(ctx, p, hot); return; }
  if (isWallPlacement(p)) {
    const W = makeWallPainter(ctx, p);
    if (!drawWallSprite(ctx, p)) WALL_ART[p.k]?.(W);
    if (isDoor(p) && typeof p.to === "number") {
      // 문 위 방 번호 표 (+ 마우스를 올리면 문이 살짝 밝아진다)
      if (hot) W.rect(0.04, 0, W.w - 0.08, W.h - 0.04, "rgba(255,240,200,0.35)", false, 0.035);
      W.plane((c) => {
        const S = W.S, cx = (W.w / 2) * S, cz = -(W.h + 0.32) * S;
        c.fillStyle = "#fffaf0"; c.strokeStyle = LINE; c.lineWidth = 1.5;
        c.beginPath(); c.roundRect(cx - 0.3 * S, cz - 0.16 * S, 0.6 * S, 0.32 * S, 4); c.fill(); c.stroke();
        c.fillStyle = "#5a3e2b"; c.font = `bold ${Math.round(0.24 * S)}px sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(p.to === 0 ? "메인" : `방 ${p.to + 1}`, cx, cz + 1);
      }, 0.04);
    }
    return;
  }
  if (drawFloorSprite(ctx, p)) return;
  drawFloorArt(ctx, p);
};

export type DrawOpts = {
  selected?: number;
  /** 옮기는 중인 가구 미리보기 */
  ghost?: { p: Placement; ok: boolean; index: number; items?: Placement[] } | null; // items: 옮긴 뒤의 전체 배치 (철창과 함께 움직이는 인형)
  showGrid?: boolean;
  /** 마우스가 올라간 문 (구경할 때 누를 수 있다는 표시) */
  hover?: number;
};

/** 가구 전부를 뒤에서 앞 순서로 그린다 (철창은 안의 인형 위에 앞 창살을 덧그린다) */
const drawItems = (ctx: CanvasRenderingContext2D, items: Placement[], hover = -1, alphaOf: (i: number) => number = () => 1) => {
  let cage = -1; // 지금 인형을 넣고 있는 철창
  const closeCage = () => {
    if (cage < 0) return;
    ctx.save(); ctx.globalAlpha = alphaOf(cage);
    drawCageFront(ctx, items[cage] as FloorPlacement);
    ctx.restore();
    cage = -1;
  };
  for (const i of drawOrder(items)) {
    if (cage >= 0 && !isInsideCage(items[i], items[cage])) closeCage();
    ctx.save();
    ctx.globalAlpha = alphaOf(i);
    drawItem(ctx, items[i], i === hover);
    ctx.restore();
    if (CATALOG_MAP[items[i].k]?.cage) cage = i;
  }
  closeCage();
};

export const drawRoom = (ctx: CanvasRenderingContext2D, room: RoomData, opts: DrawOpts = {}) => {
  ctx.clearRect(0, 0, ROOM_W, ROOM_H);
  setSize(room.size);
  ctx.save();
  ctx.translate(DX, DY);
  ctx.scale(K, K);
  drawWalls(ctx, room.wallpaper);
  drawFloor(ctx, room.flooring);

  if (opts.showGrid) {
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    for (let i = 1; i < N; i++) {
      let a = iso(i, 0), b = iso(i, N); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      a = iso(0, i); b = iso(N, i); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  const items = opts.ghost?.items?.slice() ?? room.items.map((p, i) => (opts.ghost && opts.ghost.index === i ? opts.ghost.p : p));
  if (opts.ghost && opts.ghost.index < 0) items.push(opts.ghost.p);
  const ghostIndex = opts.ghost ? (opts.ghost.index < 0 ? items.length - 1 : opts.ghost.index) : -1;

  // 옮기는 가구가 차지할 바닥 칸 표시
  if (opts.ghost && !isWallPlacement(opts.ghost.p)) {
    const { x0, y0, w: fw, d: fd } = floorBox(opts.ghost.p);
    fillPoly(ctx, [[x0, y0, 0.01], [x0 + fw, y0, 0.01], [x0 + fw, y0 + fd, 0.01], [x0, y0 + fd, 0.01]],
      opts.ghost.ok ? "rgba(80,200,120,0.35)" : "rgba(255,90,90,0.4)", opts.ghost.ok ? "rgba(40,150,80,0.9)" : "rgba(200,40,40,0.9)", 1.5);
  }

  drawItems(ctx, items, opts.hover, i => (i === ghostIndex ? (opts.ghost!.ok ? 0.85 : 0.55) : 1));

  // 선택 테두리
  const sel = opts.ghost ? ghostIndex : opts.selected ?? -1;
  if (sel >= 0 && items[sel]) {
    const hull = itemHull(items[sel]);
    ctx.save();
    polyPath(ctx, hull);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = opts.ghost && !opts.ghost.ok ? "#ff5a5a" : "#3d8bff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore(); // 축소 원래대로
};
/** 상점 미리보기용: 가구 하나만 가운데에 그린다 */
export const drawItemPreview = (ctx: CanvasRenderingContext2D, key: string, size: number) => {
  const c = CATALOG_MAP[key];
  if (!c) return;
  setSize(ROOM_SIZE);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  if (c.cat === "wall" || key === "door") {
    const p: WallPlacement = { k: key, wall: "R", u: 0 };
    const w = c.w ?? 1, z = c.z ?? 1, h = c.h ?? 1;
    const a = iso(0, 0, z), b = iso(w, 0, z + h);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const s = Math.min(1.6, (size * 0.75) / Math.max(w * TW * 0.6, h * ZS + w * TH / 2));
    ctx.translate(size / 2, size / 2); ctx.scale(s, s); ctx.translate(-cx, -cy);
    drawItem(ctx, p);
  } else {
    const p: FloorPlacement = key === "exitmat" ? { k: key, x: N - 1, y: 0, r: 0 } : { k: key, x: 0, y: 0, r: 0 }; // 발판은 화살표가 그려지게 앞쪽 끝 칸
    const w = c.w ?? 1, d = c.d ?? 1, h = c.h ?? 1;
    const top = iso(p.x, p.y, h).y, bottom = iso(p.x + w, p.y + d, 0).y;
    const left = iso(p.x, p.y + d).x, right = iso(p.x + w, p.y).x;
    const s = Math.min(1.5, (size * 0.8) / Math.max(right - left, bottom - top));
    ctx.translate(size / 2, size / 2); ctx.scale(s, s); ctx.translate(-(left + right) / 2, -(top + bottom) / 2);
    drawItem(ctx, p);
  }
  ctx.restore();
};

/** 벽지/바닥 미리보기: 작은 방 모서리 */
export const drawSurfacePreview = (ctx: CanvasRenderingContext2D, key: string, size: number) => {
  const c = CATALOG_MAP[key];
  setSize(ROOM_SIZE);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  const s = size / ROOM_W * 1.05;
  ctx.translate(size / 2, size / 2); ctx.scale(s, s); ctx.translate(-ROOM_W / 2, -ROOM_H / 2);
  drawWalls(ctx, c?.cat === "wallpaper" ? key : "wp_cream");
  drawFloor(ctx, c?.cat === "flooring" ? key : "fl_wood");
  ctx.restore();
};

// ------------------------------ 집 전체 보기 ------------------------------
// 방(최대 4개)을 2 × 2로 붙여 집 한 채처럼 그린다. 캔버스 크기는 방 하나일 때와 같다 (ROOM_W × ROOM_H).
// - 네 방의 모서리가 집 한가운데(0, 0)에서 만난다: 메인 = 뒤, 방 2 = 오른쪽, 방 3 = 왼쪽, 방 4 = 앞
//   → 방 크기가 달라도 늘 붙어 있고, 남는 자리는 바깥쪽 잔디 마당이 된다
// - 방 사이 벽은 뒤쪽 방을 가리지 않게 낮게 자르고 드나드는 틈을 낸다. 그 벽의 장식과 문 · 출구 발판은 여기서는 그리지 않는다
const INNER_WALL = 1.6; // 방 사이 벽 높이 (칸)
const GAP = 1; // 드나드는 틈의 절반 폭 (칸)
const YARD = 1.5; // 집 둘레 마당 (칸)
const GROUND_Z = -0.35; // 마당 높이 (방 바닥 두께만큼 아래)

/** wallL · wallR = 바깥벽 길이 (뒤쪽 모서리부터 몇 칸). 그 뒤로 방 끝까지는 낮은 방 사이 벽이고 gapL · gapR = 틈 가운데 (null = 전부 바깥벽). joinX · joinY = 앞쪽 변이 옆방 바닥으로 다 이어지는지 */
type HouseCell = { x: number; y: number; size: number; wallL: number; wallR: number; gapL: number | null; gapR: number | null; joinX: boolean; joinY: boolean };
const houseCells = (rooms: RoomData[]): HouseCell[] => {
  const s = rooms.slice(0, 4).map(r => clampRoomSize(r.size));
  const covers = (i: number, by: number) => s[by] !== undefined && s[by] >= s[i];
  // 방 2 · 3이 메인 방보다 크면 메인 방 뒤로 튀어나온 만큼은 바깥벽이다. 방 4는 앞쪽이라 두 벽 다 낮다
  const all: HouseCell[] = [
    { x: -s[0], y: -s[0], size: s[0], wallL: s[0], wallR: s[0], gapL: null, gapR: null, joinX: covers(0, 1), joinY: covers(0, 2) },
    { x: 0, y: -s[1], size: s[1], wallL: Math.max(0, s[1] - s[0]), wallR: s[1], gapL: s[1] - Math.min(s[0], s[1]) / 2, gapR: null, joinX: false, joinY: covers(1, 3) },
    { x: -s[2], y: 0, size: s[2], wallL: s[2], wallR: Math.max(0, s[2] - s[0]), gapL: null, gapR: s[2] - Math.min(s[0], s[2]) / 2, joinX: covers(2, 3), joinY: false },
    { x: 0, y: 0, size: s[3], wallL: 0, wallR: 0, gapL: Math.min(s[2], s[3]) / 2, gapR: Math.min(s[1], s[3]) / 2, joinX: false, joinY: false },
  ];
  return all.slice(0, s.length);
};

/** 집 가운데 기준 화면 좌표 */
const housePt = (x: number, y: number, z = 0) => ({ x: (x - y) * (TW / 2), y: (x + y) * (TH / 2) - z * ZS });

/** 마당 범위와, 집이 캔버스에 꽉 차게 맞추는 비율 */
const houseFit = (cells: HouseCell[]) => {
  const x0 = Math.min(...cells.map(c => c.x)) - YARD, x1 = Math.max(...cells.map(c => c.x + c.size)) + YARD;
  const y0 = Math.min(...cells.map(c => c.y)) - YARD, y1 = Math.max(...cells.map(c => c.y + c.size)) + YARD;
  const left = housePt(x0, y1).x, right = housePt(x1, y0).x;
  const top = Math.min(housePt(x0, y0).y, ...cells.map(c => housePt(c.x, c.y, WH + 0.2).y)), bottom = housePt(x1, y1, GROUND_Z - 0.4).y;
  const m = 12;
  const k = Math.min((ROOM_W - m * 2) / (right - left), (ROOM_H - m * 2) / (bottom - top));
  return { x0, x1, y0, y1, k, dx: ROOM_W / 2 - ((left + right) / 2) * k, dy: ROOM_H / 2 - ((top + bottom) / 2) * k };
};

/** 집 전체 보기에서 캔버스 좌표에 있는 방 번호 (바닥이나 벽, 없으면 -1) */
export const hitHouse = (rooms: RoomData[], sx: number, sy: number) => {
  const cells = houseCells(rooms), f = houseFit(cells);
  const x = (sx - f.dx) / f.k, y = (sy - f.dy) / f.k;
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i], e = c.size;
    const faces: V3[][] = [
      [[0, 0, 0], [e, 0, 0], [e, e, 0], [0, e, 0]],
      [[0, 0, 0], [0, c.wallL, 0], [0, c.wallL, WH], [0, 0, WH]],
      [[0, 0, 0], [c.wallR, 0, 0], [c.wallR, 0, WH], [0, 0, WH]],
    ];
    if (faces.some(face => inPoly(x, y, face.map(([a, b, z]) => housePt(c.x + a, c.y + b, z))))) return i;
  }
  return -1;
};

/** 집 안 한 방의 벽: 바깥벽은 원래 높이, 방 사이 벽은 낮게 (틈을 내고). 벽지는 아래쪽부터 그 높이만큼 보인다 */
const drawHouseWalls = (ctx: CanvasRenderingContext2D, wpKey: string, c: HouseCell) => {
  const cap = "#f4efe8", edge = "#d9d0c4";
  const img = readyImage(`/wallpaper/${wpKey}.png`);
  const leftImg = readyImage(`/wallpaper/${wpKey}_L.png`);
  for (const wall of ["L", "R"] as const) {
    const full = wall === "L" ? c.wallL : c.wallR, gap = wall === "L" ? c.gapL : c.gapR;
    // u = 벽을 따라, t = 벽 바깥쪽으로 들어간 깊이
    const P = (u: number, t: number, z: number): V3 => (wall === "L" ? [-t, u, z] : [u, -t, z]);
    const parts: [number, number, number][] = [];
    if (full) parts.push([0, full, WH]);
    if (gap !== null) {
      parts.push([full, gap - GAP, INNER_WALL], [gap + GAP, c.size, INNER_WALL]);
      fillPoly(ctx, [P(gap - GAP, 0, 0), P(gap + GAP, 0, 0), P(gap + GAP, T, 0), P(gap - GAP, T, 0)], "#b98d62", null); // 문지방
    }
    for (const [a, b, h] of parts) {
      const face = [P(a, 0, 0), P(b, 0, 0), P(b, 0, h), P(a, 0, h)];
      ctx.save();
      polyPath(ctx, face.map(p => iso(...p)));
      ctx.clip();
      if (img) drawWallImage(ctx, wall, wall === "L" ? leftImg ?? img : img, wall === "L" && !leftImg);
      else drawWallFaces(ctx, wpKey);
      ctx.restore();
      if (h < WH) fillPoly(ctx, face, "rgba(0,0,0,0)");
      const back = a === 0 ? -T : a; // 두 벽이 만나는 뒤쪽 모서리까지
      fillPoly(ctx, [P(a, 0, h), P(b, 0, h), P(b, T, h), P(back, T, h)], cap);
      // 앞쪽 끝 단면: 같은 높이의 벽이 옆방으로 이어지면 안 보인다
      const joined = b === c.size && h === WH && (wall === "L" ? c.joinY : c.joinX);
      if (!joined) fillPoly(ctx, [P(b, 0, 0), P(b, 0, h), P(b, T, h), P(b, T, 0)], wall === "L" ? edge : shade(edge, -0.1));
    }
  }
  // 뒤쪽 모서리에서 두 벽 높이가 다르면 높은 벽의 모서리 단면이 보인다
  const hL = c.wallL ? WH : INNER_WALL, hR = c.wallR ? WH : INNER_WALL;
  if (hR > hL) fillPoly(ctx, [[-T, 0, hL], [0, 0, hL], [0, 0, hR], [-T, 0, hR]], edge);
  if (hL > hR) fillPoly(ctx, [[0, -T, hR], [0, 0, hR], [0, 0, hL], [0, -T, hL]], shade(edge, -0.1));
};

const drawYard = (ctx: CanvasRenderingContext2D, f: ReturnType<typeof houseFit>) => {
  const poly = (pts: V3[], fill: string) => { polyPath(ctx, pts.map(p => housePt(...p))); ctx.fillStyle = fill; ctx.fill(); };
  const { x0, x1, y0, y1 } = f, z = GROUND_Z, low = z - 0.4;
  poly([[x0, y1, z], [x1, y1, z], [x1, y1, low], [x0, y1, low]], "#7a5a3c");
  poly([[x1, y0, z], [x1, y1, z], [x1, y1, low], [x1, y0, low]], "#664a30");
  poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], "#8fcf6e");
  const spot = (i: number) => housePt(x0 + 0.2 + rand(i) * (x1 - x0 - 0.4), y0 + 0.2 + rand(i + 300) * (y1 - y0 - 0.4), z);
  ctx.strokeStyle = "rgba(60,130,50,0.5)"; ctx.lineWidth = 1.6;
  const n = Math.round((x1 - x0) * (y1 - y0) * 1.4);
  for (let i = 0; i < n; i++) {
    const p = spot(i);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 2.5, p.y - 6); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 2.5, p.y - 6); ctx.stroke();
  }
  const petals = ["#ffffff", "#ffe066", "#ffb3c6"];
  for (let i = 0; i < n / 8; i++) {
    const p = spot(i + 5000);
    ctx.fillStyle = petals[i % 3];
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -2.4], [0, 2.4]]) { ctx.beginPath(); ctx.arc(p.x + dx, p.y + dy, 2.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = "#f4a261"; ctx.beginPath(); ctx.arc(p.x, p.y, 1.9, 0, Math.PI * 2); ctx.fill();
  }
};

/** 집 전체 그리기. hover = 마우스가 올라간 방 번호 */
export const drawHouse = (ctx: CanvasRenderingContext2D, rooms: RoomData[], hover = -1) => {
  const cells = houseCells(rooms), f = houseFit(cells);
  ctx.clearRect(0, 0, ROOM_W, ROOM_H);
  ctx.save();
  ctx.translate(f.dx, f.dy);
  ctx.scale(f.k, f.k);
  drawYard(ctx, f);
  cells.forEach((c, i) => {
    const room = rooms[i], at = housePt(c.x, c.y);
    ctx.save();
    setSize(c.size);
    ctx.translate(at.x - OX, at.y - OY); // 방 그리기 좌표(iso)의 뒤쪽 모서리를 집 안 자리로
    drawHouseWalls(ctx, room.wallpaper, c);
    drawFloor(ctx, room.flooring, c);
    if (i === hover) fillPoly(ctx, [[0, 0, 0], [N, 0, 0], [N, N, 0], [0, N, 0]], "rgba(255,255,255,0.28)", "#3d8bff", 5);
    drawItems(ctx, room.items.filter(p => !isDoor(p) && (!isWallPlacement(p) || p.u + (CATALOG_MAP[p.k]?.w ?? 1) <= (p.wall === "L" ? c.wallL : c.wallR))));
    ctx.restore();
  });
  ctx.restore();

  // 방 이름표: 가구를 덜 가리게 각 방의 바깥쪽 모서리에 (글자 크기는 늘 같다)
  ctx.save();
  ctx.font = "bold 13px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  cells.forEach((c, i) => {
    const e = c.size;
    const p = [housePt(c.x, c.y, WH), housePt(c.x + e, c.y), housePt(c.x, c.y + e), housePt(c.x + e, c.y + e)][i];
    const text = i === 0 ? "메인 방" : `방 ${i + 1}`;
    const w = ctx.measureText(text).width + 18, h = 22;
    const x = Math.max(w / 2 + 4, Math.min(ROOM_W - w / 2 - 4, p.x * f.k + f.dx));
    const y = Math.max(h / 2 + 4, Math.min(ROOM_H - h / 2 - 4, p.y * f.k + f.dy + (i === 0 ? -4 : 8)));
    ctx.fillStyle = i === hover ? "#3d8bff" : "#fffaf0"; ctx.strokeStyle = LINE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 11); ctx.fill(); ctx.stroke();
    ctx.fillStyle = i === hover ? "#ffffff" : "#5a3e2b"; ctx.fillText(text, x, y + 0.5);
  });
  ctx.restore();
};
