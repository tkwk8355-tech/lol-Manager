// =============================================================
// 틀린그림 찾기: 서버/화면이 함께 쓰는 규칙
// - 서버가 준 시드로 장면(들판 · 바다 · 밤 도시 · 눈 마을 · 우주)을 만들고, 오른쪽 그림에서 5군데를 바꾼다.
//   한 판의 5라운드는 서로 다른 장면 5종이 섞인 순서로 나오고, 물체 위치 · 수 · 색 · 하늘은 매번 새로 정해진다.
// - 그림 3장을 다 클리어한 시간이 기록. 헛클릭은 연필 5자루 — 5번째 헛클릭이면 사망(기록 없음).
// - 그림 좌표는 600 × 450 기준. 판정 원(diff)도 같은 좌표.
// - 장면 만들기는 정수 난수 + 사칙연산만 써서 브라우저 · 서버 결과가 같다 (서버가 클릭을 다시 따라가 확인).
// - 지금 게임은 그림 파일 방식(lib/spotPhotos.ts · public/spot)을 쓴다. 코드로 그리는 장면은 예비로 남겨 둠.
//   그림마다 다른 곳 수가 다르고, 한 라운드는 최대 5군데(SPOT_MAX_FIND)를 찾으면 통과.
// =============================================================

import { SPOT_PHOTOS, type SpotPhoto } from "./spotPhotos";

/** 틀린그림 찾기 공개 여부. 보류 중이라 false (true 로 바꾸면 콘텐츠 카드 · 페이지 · 게임 시작이 다시 열린다) */
export const SPOT_ENABLED = true;

export const SPOT_W = 600;
export const SPOT_H = 450;
export const SPOT_ROUNDS = 3;
export const SPOT_DIFFS = 5;
/** 헛클릭 기회 (연필 수). 이만큼 헛클릭하면 사망 */
export const SPOT_MAX_MISS = 5;
export const SPOT_HIT_TOLERANCE = 8; // 판정 원보다 이만큼 바깥까지 인정
export const SPOT_COUNTDOWN_MS = 2_100;

export type SpotTheme = "meadow" | "sea" | "night" | "winter" | "space";
export const SPOT_THEMES: readonly SpotTheme[] = ["meadow", "sea", "night", "winter", "space"];
export type SpotKind =
  | "tree" | "pine" | "house" | "cloud" | "sun" | "moon" | "flower" | "mushroom" | "balloon" | "bird"
  | "rock" | "fish" | "boat" | "star" | "seaweed" | "building" | "lamp"
  | "snowman" | "snowflake" | "gift" | "planet" | "rocket" | "ufo";

export type SpotObj = {
  kind: SpotKind;
  x: number; y: number; // 땅에 선 것은 아래 가운데, 떠 있는 것은 가운데
  s: number; // 크기
  h: number; // 건물 높이 (다른 것은 0)
  c: number; // 색 번호
  v: number; // 세부 모양 (사과 · 창문 · 깃발 등)
  flip: boolean;
  layer: number;
  win: number[]; // 건물 창문 불 (1 = 켜짐)
};

export type SpotScene = { theme: SpotTheme; bg: number[]; objs: SpotObj[] };
export type SpotDiff = { x: number; y: number; r: number; type: string };
export type SpotRound = { left: SpotScene; right: SpotScene; diffs: SpotDiff[] };

export const PALETTES: Record<string, string[]> = {
  tree: ["#2e9e4f", "#88c057", "#d98c2b", "#1f6f8b", "#c0392b"],
  pine: ["#1f6b3a", "#3a9d5d", "#2b4f7a", "#7a6a2b"],
  roof: ["#c0392b", "#2e86de", "#27ae60", "#8e44ad", "#e67e22"],
  flower: ["#ff5d73", "#ffd23f", "#7b6cff", "#3bc9db", "#ffffff"],
  mushroom: ["#e74c3c", "#f39c12", "#9b59b6", "#3498db"],
  balloon: ["#ff5d73", "#ffd23f", "#3bc9db", "#7b6cff", "#2ecc71"],
  fish: ["#ff8c42", "#ffd23f", "#ff5d73", "#3bc9db", "#c77dff"],
  boat: ["#c0392b", "#2e86de", "#f1c40f", "#27ae60"],
  star: ["#fff6b0", "#ff8c42", "#7bdcff", "#ff7bd5"],
  building: ["#2c3e50", "#3d3a63", "#4a3b52", "#22313f", "#3b4a3f"],
  lamp: ["#ffd76b", "#7bdcff", "#ff8c8c"],
  sun: ["#ffd23f", "#ff9f43", "#ff6b6b"],
  bird: ["#2d3436"],
  rock: ["#8a8f98", "#a0826d", "#6c7a89"],
  cloud: ["#ffffff"],
  moon: ["#fff3c4"],
  seaweed: ["#2ecc71", "#16a085", "#a3cb38"],
  snowman: ["#e74c3c", "#3498db", "#2ecc71", "#f1c40f"],
  snowflake: ["#ffffff"],
  gift: ["#e74c3c", "#2e86de", "#27ae60", "#f1c40f", "#9b59b6"],
  planet: ["#ff9f43", "#54a0ff", "#ff6b6b", "#1dd1a1", "#c8a2ff"],
  rocket: ["#e74c3c", "#3498db", "#f1c40f", "#2ecc71"],
  ufo: ["#7bdcff", "#a3ff7b", "#ff7bd5"],
};

// ------------------------------ 난수 ------------------------------

const mix = (a: number, b: number) => {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) | 0;
};
type Rng = { int: (n: number) => number; range: (a: number, b: number) => number };
const makeRng = (seed: number): Rng => {
  let s = seed | 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  return { int: n => next() % n, range: (a, b) => a + (next() % (b - a + 1)) };
};

// ------------------------------ 모양 범위 ------------------------------

/** 물체가 차지하는 원 (판정 · 겹침 확인용) */
export const boundsOf = (o: SpotObj): { cx: number; cy: number; r: number } => {
  const s = o.s;
  switch (o.kind) {
    case "tree": return { cx: o.x, cy: o.y - s * 0.95, r: s * 0.85 };
    case "pine": return { cx: o.x, cy: o.y - s, r: s };
    case "house": return { cx: o.x, cy: o.y - s * 0.8, r: s * 0.95 };
    case "cloud": return { cx: o.x, cy: o.y, r: s * 1.1 };
    case "sun": return { cx: o.x, cy: o.y, r: s * 1.2 };
    case "moon": return { cx: o.x, cy: o.y, r: s };
    case "flower": return { cx: o.x, cy: o.y - s * 1.2, r: s * 0.95 };
    case "mushroom": return { cx: o.x, cy: o.y - s * 0.7, r: s * 0.85 };
    case "balloon": return { cx: o.x, cy: o.y + s * 0.2, r: s * 0.95 };
    case "bird": return { cx: o.x, cy: o.y, r: s * 0.9 };
    case "rock": return { cx: o.x, cy: o.y - s * 0.35, r: s * 0.7 };
    case "fish": return { cx: o.x, cy: o.y, r: s * 0.95 };
    case "boat": return { cx: o.x, cy: o.y - s * 0.6, r: s * 1.2 };
    case "star": return { cx: o.x, cy: o.y, r: s };
    case "seaweed": return { cx: o.x, cy: o.y - s, r: s * 0.85 };
    case "building": return { cx: o.x, cy: o.y - o.h / 2, r: Math.max(o.s, o.h) / 2 };
    case "lamp": return { cx: o.x, cy: o.y - s * 1.3, r: s * 0.9 };
    case "snowman": return { cx: o.x, cy: o.y - s * 1.1, r: s * 1.05 };
    case "snowflake": return { cx: o.x, cy: o.y, r: s };
    case "gift": return { cx: o.x, cy: o.y - s * 0.55, r: s * 0.8 };
    case "planet": return { cx: o.x, cy: o.y, r: s * 1.3 };
    case "rocket": return { cx: o.x, cy: o.y, r: s * 1.15 };
    case "ufo": return { cx: o.x, cy: o.y, r: s * 1.1 };
  }
};

/** 건물 창문 칸 (가운데 좌표) */
export const buildingWindows = (o: SpotObj) => {
  const cols = Math.max(2, Math.floor(o.s / 14));
  const rows = Math.max(2, Math.floor((o.h - 16) / 18));
  const gapX = o.s / cols;
  const out: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    out.push({ x: o.x - o.s / 2 + gapX * (c + 0.5), y: o.y - o.h + 14 + r * 18 });
  }
  return out;
};

// ------------------------------ 장면 만들기 ------------------------------

const obj = (kind: SpotKind, x: number, y: number, s: number, c: number, layer: number, extra: Partial<SpotObj> = {}): SpotObj =>
  ({ kind, x, y, s, h: 0, c, v: 0, flip: false, layer, win: [], ...extra });

const sortScene = (objs: SpotObj[]) => objs.sort((a, b) => a.layer - b.layer || a.y - b.y);

/** 다른 물체와 너무 겹치지 않는 자리에 놓는다 (건물은 배경이라 겹쳐도 됨) */
const placeApart = (rng: Rng, objs: SpotObj[], make: (x: number, y: number) => SpotObj, x0: number, x1: number, y0: number, y1: number, tries = 40) => {
  for (let t = 0; t < tries; t++) {
    const o = make(rng.range(x0, x1), rng.range(y0, y1));
    const b = boundsOf(o);
    const clash = objs.some(p => { if (p.kind === "building") return false; const q = boundsOf(p); return Math.hypot(q.cx - b.cx, q.cy - b.cy) < (q.r + b.r) * 0.75; });
    if (!clash) { objs.push(o); return o; }
  }
  return null;
};

const makeMeadow = (rng: Rng): SpotScene => {
  const objs: SpotObj[] = [];
  const P = PALETTES;
  objs.push(obj("sun", rng.range(60, 540), rng.range(45, 75), rng.range(24, 30), rng.int(P.sun.length), 0));
  for (let i = 0, n = rng.range(2, 4); i < n; i++) placeApart(rng, objs, (x, y) => obj("cloud", x, y, rng.range(20, 30), 0, 0), 40, 560, 40, 120);
  for (let i = 0; i < 2; i++) placeApart(rng, objs, (x, y) => obj("bird", x, y, rng.range(10, 13), 0, 0, { flip: rng.int(2) === 1 }), 40, 560, 50, 150);
  if (rng.int(2)) placeApart(rng, objs, (x, y) => obj("balloon", x, y, rng.range(15, 19), rng.int(P.balloon.length), 0), 60, 540, 90, 170);
  for (let i = 0, n = rng.range(1, 3); i < n; i++) placeApart(rng, objs, (x, y) => obj("house", x, y, rng.range(38, 48), rng.int(P.roof.length), 2, { v: rng.int(2) }), 70, 530, 280, 320);
  for (let i = 0, n = rng.range(4, 7); i < n; i++) placeApart(rng, objs, (x, y) => obj(rng.int(3) ? "tree" : "pine", x, y, rng.range(30, 42), rng.int(4), 2, { v: rng.int(2) }), 30, 570, 270, 350);
  for (let i = 0, n = rng.range(7, 11); i < n; i++) placeApart(rng, objs, (x, y) => obj("flower", x, y, rng.range(9, 12), rng.int(P.flower.length), 3), 20, 580, 360, 440);
  for (let i = 0; i < 3; i++) placeApart(rng, objs, (x, y) => obj("mushroom", x, y, rng.range(13, 17), rng.int(P.mushroom.length), 3, { v: rng.int(2) }), 20, 580, 365, 440);
  for (let i = 0; i < 2; i++) placeApart(rng, objs, (x, y) => obj("rock", x, y, rng.range(18, 26), rng.int(P.rock.length), 3), 20, 580, 360, 440);
  return { theme: "meadow", bg: [rng.int(3), rng.range(230, 270), rng.range(250, 300), rng.int(1000)], objs: sortScene(objs) };
};

const makeSea = (rng: Rng): SpotScene => {
  const objs: SpotObj[] = [];
  const P = PALETTES;
  objs.push(obj("sun", rng.range(60, 540), rng.range(40, 70), rng.range(22, 28), rng.int(P.sun.length), 0));
  for (let i = 0; i < 3; i++) placeApart(rng, objs, (x, y) => obj("cloud", x, y, rng.range(18, 28), 0, 0), 40, 560, 35, 110);
  for (let i = 0; i < 3; i++) placeApart(rng, objs, (x, y) => obj("bird", x, y, rng.range(10, 13), 0, 0, { flip: rng.int(2) === 1 }), 40, 560, 40, 140);
  for (let i = 0, n = rng.range(1, 3); i < n; i++) placeApart(rng, objs, (x, y) => obj("boat", x, y, rng.range(24, 30), rng.int(P.boat.length), 2, { v: rng.int(2), flip: rng.int(2) === 1 }), 60, 540, 190, 200);
  for (let i = 0, n = rng.range(5, 8); i < n; i++) placeApart(rng, objs, (x, y) => obj("fish", x, y, rng.range(15, 21), rng.int(P.fish.length), 3, { flip: rng.int(2) === 1 }), 40, 560, 240, 380);
  for (let i = 0; i < 4; i++) placeApart(rng, objs, (x, y) => obj("seaweed", x, y, rng.range(20, 28), rng.int(P.seaweed.length), 3), 20, 580, 425, 440);
  for (let i = 0; i < 3; i++) placeApart(rng, objs, (x, y) => obj("star", x, y, rng.range(11, 14), rng.int(P.star.length), 3), 30, 570, 405, 435);
  for (let i = 0; i < 2; i++) placeApart(rng, objs, (x, y) => obj("rock", x, y, rng.range(18, 26), rng.int(P.rock.length), 3), 20, 580, 425, 445);
  return { theme: "sea", bg: [rng.int(3), 200, rng.range(400, 420), rng.int(1000)], objs: sortScene(objs) };
};

const makeNight = (rng: Rng): SpotScene => {
  const objs: SpotObj[] = [];
  const P = PALETTES;
  objs.push(obj("moon", rng.range(60, 540), rng.range(45, 70), rng.range(20, 26), 0, 0, { v: rng.int(2) }));
  for (let i = 0, n = rng.range(8, 13); i < n; i++) placeApart(rng, objs, (x, y) => obj("star", x, y, rng.range(6, 9), rng.int(P.star.length), 0), 20, 580, 20, 170);
  if (rng.int(2)) placeApart(rng, objs, (x, y) => obj("cloud", x, y, rng.range(18, 24), 0, 0), 60, 540, 60, 130);
  // 건물은 가로로 이어 세운다
  let x = rng.range(10, 30);
  while (x < 570) {
    const w = rng.range(46, 70);
    const h = rng.range(120, 210);
    const b = obj("building", x + w / 2, 360, w, rng.int(P.building.length), 1, { h });
    const n = buildingWindows(b).length;
    b.win = Array.from({ length: n }, () => (rng.int(5) < 2 ? 1 : 0));
    objs.push(b);
    x += w + rng.range(4, 14);
  }
  for (let i = 0; i < 3; i++) placeApart(rng, objs, (px, py) => obj("lamp", px, py, rng.range(18, 22), rng.int(P.lamp.length), 2, { v: 1 }), 30, 570, 400, 412);
  for (let i = 0; i < 4; i++) placeApart(rng, objs, (px, py) => obj("pine", px, py, rng.range(24, 32), rng.int(P.pine.length), 2), 20, 580, 405, 440);
  return { theme: "night", bg: [rng.int(3), 360, 0, rng.int(1000)], objs: sortScene(objs) };
};

const makeWinter = (rng: Rng): SpotScene => {
  const objs: SpotObj[] = [];
  const P = PALETTES;
  if (rng.int(2)) objs.push(obj("sun", rng.range(60, 540), rng.range(45, 70), rng.range(20, 26), rng.int(P.sun.length), 0));
  for (let i = 0, n = rng.range(2, 3); i < n; i++) placeApart(rng, objs, (x, y) => obj("cloud", x, y, rng.range(20, 28), 0, 0), 40, 560, 40, 120);
  for (let i = 0, n = rng.range(6, 9); i < n; i++) placeApart(rng, objs, (x, y) => obj("snowflake", x, y, rng.range(7, 10), 0, 0), 20, 580, 30, 220);
  for (let i = 0; i < 2; i++) placeApart(rng, objs, (x, y) => obj("house", x, y, rng.range(38, 48), rng.int(P.roof.length), 2, { v: rng.int(2) }), 70, 530, 280, 320);
  for (let i = 0, n = rng.range(4, 6); i < n; i++) placeApart(rng, objs, (x, y) => obj("pine", x, y, rng.range(26, 36), rng.int(P.pine.length), 2), 25, 575, 270, 345);
  for (let i = 0, n = rng.range(2, 3); i < n; i++) placeApart(rng, objs, (x, y) => obj("snowman", x, y, rng.range(18, 24), rng.int(P.snowman.length), 3, { v: rng.int(2) }), 30, 570, 380, 440);
  for (let i = 0, n = rng.range(2, 4); i < n; i++) placeApart(rng, objs, (x, y) => obj("gift", x, y, rng.range(14, 19), rng.int(P.gift.length), 3, { v: rng.int(2) }), 30, 570, 370, 440);
  if (rng.int(2)) placeApart(rng, objs, (x, y) => obj("lamp", x, y, rng.range(18, 22), rng.int(P.lamp.length), 2, { v: rng.int(2) }), 30, 570, 330, 360);
  return { theme: "winter", bg: [rng.int(3), rng.range(230, 270), 0, rng.int(1000)], objs: sortScene(objs) };
};

const makeSpace = (rng: Rng): SpotScene => {
  const objs: SpotObj[] = [];
  const P = PALETTES;
  for (let i = 0, n = rng.range(2, 3); i < n; i++) placeApart(rng, objs, (x, y) => obj("planet", x, y, rng.range(20, 32), rng.int(P.planet.length), 0, { v: rng.int(2) }), 50, 550, 50, 250);
  for (let i = 0, n = rng.range(9, 13); i < n; i++) placeApart(rng, objs, (x, y) => obj("star", x, y, rng.range(6, 9), rng.int(P.star.length), 0), 20, 580, 20, 300);
  for (let i = 0, n = rng.range(1, 2); i < n; i++) placeApart(rng, objs, (x, y) => obj("ufo", x, y, rng.range(18, 24), rng.int(P.ufo.length), 1, { v: rng.int(2) }), 60, 540, 70, 260);
  for (let i = 0, n = rng.range(1, 2); i < n; i++) placeApart(rng, objs, (x, y) => obj("rocket", x, y, rng.range(20, 26), rng.int(P.rocket.length), 1, { v: rng.int(2), flip: rng.int(2) === 1 }), 60, 540, 90, 300);
  for (let i = 0, n = rng.range(3, 4); i < n; i++) placeApart(rng, objs, (x, y) => obj("rock", x, y, rng.range(18, 28), rng.int(P.rock.length), 3), 20, 580, 385, 445);
  return { theme: "space", bg: [rng.int(3), 370, 0, rng.int(1000)], objs: sortScene(objs) };
};

// ------------------------------ 다른 곳 만들기 ------------------------------

const clone = (o: SpotObj): SpotObj => ({ ...o, win: o.win.slice() });

const ADDABLE: Record<SpotTheme, { kind: SpotKind; x0: number; x1: number; y0: number; y1: number; s0: number; s1: number; layer: number }[]> = {
  meadow: [
    { kind: "flower", x0: 30, x1: 570, y0: 370, y1: 440, s0: 10, s1: 12, layer: 3 },
    { kind: "bird", x0: 50, x1: 550, y0: 50, y1: 150, s0: 11, s1: 13, layer: 0 },
    { kind: "balloon", x0: 60, x1: 540, y0: 90, y1: 180, s0: 15, s1: 18, layer: 0 },
  ],
  sea: [
    { kind: "fish", x0: 40, x1: 560, y0: 250, y1: 380, s0: 15, s1: 19, layer: 3 },
    { kind: "bird", x0: 50, x1: 550, y0: 45, y1: 140, s0: 11, s1: 13, layer: 0 },
    { kind: "star", x0: 30, x1: 570, y0: 405, y1: 432, s0: 11, s1: 13, layer: 3 },
  ],
  night: [
    { kind: "star", x0: 30, x1: 570, y0: 25, y1: 160, s0: 7, s1: 9, layer: 0 },
  ],
  winter: [
    { kind: "snowflake", x0: 30, x1: 570, y0: 30, y1: 210, s0: 8, s1: 10, layer: 0 },
    { kind: "gift", x0: 30, x1: 570, y0: 375, y1: 440, s0: 14, s1: 17, layer: 3 },
  ],
  space: [
    { kind: "star", x0: 30, x1: 570, y0: 25, y1: 300, s0: 7, s1: 9, layer: 0 },
    { kind: "ufo", x0: 60, x1: 540, y0: 70, y1: 260, s0: 16, s1: 20, layer: 1 },
  ],
};

/** 이 물체에 쓸 수 있는 바꾸기 종류 */
const changesFor = (o: SpotObj): string[] => {
  switch (o.kind) {
    case "tree": return ["remove", "color", "scale", "detail"];
    case "pine": return ["remove", "color", "scale"];
    case "house": return ["color", "detail", "scale"];
    case "cloud": return ["remove", "scale"];
    case "sun": return ["color", "scale"];
    case "moon": return ["detail", "scale"];
    case "flower": return ["remove", "color"];
    case "mushroom": return ["remove", "color", "detail"];
    case "balloon": return ["remove", "color"];
    case "bird": return ["remove", "flip"];
    case "rock": return ["remove", "scale", "color"];
    case "fish": return ["remove", "color", "flip"];
    case "boat": return ["color", "flip", "detail"];
    case "star": return ["remove", "color"];
    case "seaweed": return ["remove", "scale"];
    case "building": return ["window"];
    case "lamp": return ["remove", "detail"];
    case "snowman": return ["remove", "color", "detail", "scale"];
    case "snowflake": return ["remove", "scale"];
    case "gift": return ["remove", "color", "detail"];
    case "planet": return ["color", "detail", "scale"];
    case "rocket": return ["remove", "color", "detail"];
    case "ufo": return ["remove", "color", "detail"];
  }
};

const otherColor = (rng: Rng, o: SpotObj) => {
  const n = (o.kind === "house" ? PALETTES.roof : PALETTES[o.kind] ?? []).length;
  return n < 2 ? o.c : (o.c + 1 + rng.int(n - 1)) % n;
};

/** 한 판(시드)의 라운드별 장면 순서: 5종을 한 번씩, 순서는 시드마다 다르게 */
export const themeOrder = (seed: number): SpotTheme[] => {
  const rng = makeRng(mix(seed, 777));
  const order = SPOT_THEMES.slice();
  for (let i = order.length - 1; i > 0; i--) { const j = rng.int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
};

export const makeSpotRound = (seed: number, round: number): SpotRound => {
  const base = mix(seed, round * 104_729 + 3);
  const rng = makeRng(base);
  const theme = themeOrder(seed)[round % SPOT_THEMES.length];
  const make = { meadow: makeMeadow, sea: makeSea, night: makeNight, winter: makeWinter, space: makeSpace }[theme];
  const left = make(rng);
  const right: SpotScene = { theme, bg: left.bg.slice(), objs: left.objs.map(clone) };
  const diffs: SpotDiff[] = [];
  const far = (cx: number, cy: number, r: number) => diffs.every(d => Math.hypot(d.x - cx, d.y - cy) > d.r + r + 10);

  // 뒤에 그려지는 것에 가리지 않는 물체만 후보
  const visible = left.objs.map((o, i) => {
    const b = boundsOf(o);
    return !left.objs.slice(i + 1).some(p => { const q = boundsOf(p); return p.kind !== "building" && Math.hypot(q.cx - b.cx, q.cy - b.cy) < b.r * 0.7; });
  });
  const order = left.objs.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = rng.int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }

  // 한 장면에 '추가' 1군데 (테마에 맞는 것)
  const addOpts = ADDABLE[theme];
  const want = SPOT_DIFFS;
  if (rng.int(3) !== 0) {
    const a = addOpts[rng.int(addOpts.length)];
    for (let t = 0; t < 40; t++) {
      const o = obj(a.kind, rng.range(a.x0, a.x1), rng.range(a.y0, a.y1), rng.range(a.s0, a.s1), rng.int((PALETTES[a.kind] ?? [""]).length), a.layer, { flip: rng.int(2) === 1 });
      const b = boundsOf(o);
      const clash = left.objs.some(p => { if (p.kind === "building") return false; const q = boundsOf(p); return Math.hypot(q.cx - b.cx, q.cy - b.cy) < q.r + b.r + 6; });
      if (clash || !far(b.cx, b.cy, b.r)) continue;
      right.objs.push(o);
      diffs.push({ x: b.cx, y: b.cy, r: Math.max(14, b.r), type: "add" });
      break;
    }
  }

  const usedTypes: string[] = [];
  const usedKinds: SpotKind[] = []; // 같은 종류 물체는 2군데까지 (작은 꽃에만 몰리지 않게)
  for (const i of order) {
    if (diffs.length >= want) break;
    if (!visible[i]) continue;
    const o = left.objs[i];
    if (usedKinds.filter(k => k === o.kind).length >= 2) continue;
    const b = boundsOf(o);
    let opts = changesFor(o);
    // 같은 종류의 바꾸기만 몰리지 않게
    opts = opts.filter(t => usedTypes.filter(u => u === t).length < 2);
    if (!opts.length) continue;
    const type = opts[rng.int(opts.length)];
    const ro = right.objs[i];

    if (type === "window") {
      const wins = buildingWindows(o);
      const k = rng.int(wins.length);
      const w = wins[k];
      if (!far(w.x, w.y, 12)) continue;
      const blocked = left.objs.slice(i + 1).some(p => { if (p.kind === "building") return false; const q = boundsOf(p); return Math.hypot(q.cx - w.x, q.cy - w.y) < q.r + 6; });
      if (blocked) continue;
      ro.win[k] = ro.win[k] ? 0 : 1;
      diffs.push({ x: w.x, y: w.y, r: 13, type });
      usedTypes.push(type);
      usedKinds.push(o.kind);
      continue;
    }
    if (b.r < 9 || !far(b.cx, b.cy, Math.max(14, b.r))) continue;
    if (type === "remove") ro.s = 0; // 크기 0 = 안 그림
    else if (type === "color") { const c = otherColor(rng, o); if (c === o.c) continue; ro.c = c; }
    else if (type === "scale") ro.s = Math.round(o.s * (rng.int(2) ? 1.45 : 0.62));
    else if (type === "flip") ro.flip = !o.flip;
    else if (type === "detail") ro.v = o.v ? 0 : 1;
    const rb = boundsOf(ro.s ? ro : o);
    const r = Math.max(14, b.r, ro.s ? rb.r : 0);
    diffs.push({ x: b.cx, y: b.cy, r: Math.min(r, 60), type });
    usedTypes.push(type);
    usedKinds.push(o.kind);
  }
  right.objs = sortScene(right.objs);
  return { left, right, diffs };
};

// ------------------------------ 클릭 판정 · 서버 확인 ------------------------------

/** 이 클릭으로 찾은 다른 곳 번호 (없으면 -1). found: 이미 찾은 번호들 */
export const hitDiff = (diffs: SpotDiff[], found: Set<number>, x: number, y: number) => {
  let best = -1, bestD = Infinity;
  diffs.forEach((d, i) => {
    if (found.has(i)) return;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist <= d.r + SPOT_HIT_TOLERANCE && dist < bestD) { best = i; bestD = dist; }
  });
  return best;
};

// ------------------------------ 그림 파일 방식 ------------------------------

/** 한 라운드에서 찾아야 하는 최대 수 (그림에 다른 곳이 더 많으면 이만큼만 찾으면 통과) */
export const SPOT_MAX_FIND = 5;
/** 그림 좌표 기준 판정 여유 (그림 한쪽이 보통 887px) */
export const SPOT_PHOTO_TOLERANCE = 14;
/** 판정 네모의 최소 반지름 (작은 곳도 누르기 쉽게) */
const MIN_HALF = 22;

export type SpotBox = { x: number; y: number; w: number; h: number };
export type SpotPhotoRound = { photo: SpotPhoto; diffs: SpotBox[]; need: number };

/** 다른 곳이 5곳 미만인 그림은 안 나온다 → 모든 그림이 5곳 찾기로 같다 (파일·정답은 그대로 둠) */
export const SPOT_MIN_DIFFS = 5;
/** 게임에 나오는 그림 목록 */
export const SPOT_POOL: SpotPhoto[] = SPOT_PHOTOS.filter(p => p.diffs.length >= SPOT_MIN_DIFFS);

/** 한 판(시드)의 라운드별 그림 순서: 겹치지 않게 섞어서 앞에서부터 */
export const photoOrder = (seed: number): number[] => {
  const rng = makeRng(mix(seed, 9_173));
  const order = SPOT_POOL.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = rng.int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
};

export const makePhotoRound = (seed: number, round: number): SpotPhotoRound => {
  const order = photoOrder(seed);
  const photo = SPOT_POOL[order[round % order.length]];
  const diffs = photo.diffs.map(([x, y, w, h]) => ({ x, y, w, h }));
  return { photo, diffs, need: Math.min(SPOT_MAX_FIND, diffs.length) };
};

/** 누른 곳이 맞은 정답 번호 (없으면 -1). 여러 개면 가운데가 가장 가까운 것 */
export const hitBox = (diffs: SpotBox[], found: Set<number>, x: number, y: number) => {
  let best = -1, bestD = Infinity;
  diffs.forEach((d, i) => {
    if (found.has(i)) return;
    const hw = Math.max(d.w / 2, MIN_HALF) + SPOT_PHOTO_TOLERANCE;
    const hh = Math.max(d.h / 2, MIN_HALF) + SPOT_PHOTO_TOLERANCE;
    if (Math.abs(x - d.x) > hw || Math.abs(y - d.y) > hh) return;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist < bestD) { best = i; bestD = dist; }
  });
  return best;
};

/** 이미 찾은 곳을 다시 누른 클릭인지 — 헛클릭으로 세지 않는다 */
export const inFoundBox = (diffs: SpotBox[], found: Set<number>, x: number, y: number) =>
  diffs.some((d, i) => found.has(i)
    && Math.abs(x - d.x) <= Math.max(d.w / 2, MIN_HALF) + SPOT_PHOTO_TOLERANCE
    && Math.abs(y - d.y) <= Math.max(d.h / 2, MIN_HALF) + SPOT_PHOTO_TOLERANCE);

/**
 * 서버 확인용: 라운드마다 클릭을 처음부터 따라가 찾아야 할 곳(최대 5군데)을 다 찾았는지.
 * rounds[r] = [[x, y], ...] (클릭 순서대로, 그림 픽셀 좌표). 맞으면 { misses, finds }, 아니면 null
 */
export const replaySpot = (seed: number, rounds: unknown): { misses: number; finds: number } | null => {
  if (!Array.isArray(rounds) || rounds.length !== SPOT_ROUNDS) return null;
  let misses = 0, finds = 0;
  for (let r = 0; r < SPOT_ROUNDS; r++) {
    const clicks = rounds[r];
    if (!Array.isArray(clicks) || clicks.length > 300) return null;
    const { diffs, need } = makePhotoRound(seed, r);
    const found = new Set<number>();
    for (const c of clicks) {
      if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return null;
      if (found.size >= need) return null; // 다 찾은 뒤의 클릭은 있을 수 없다
      const hit = hitBox(diffs, found, c[0], c[1]);
      if (hit >= 0) found.add(hit); else if (inFoundBox(diffs, found, c[0], c[1])) continue; else if (++misses >= SPOT_MAX_MISS) return null; // 사망한 판은 기록 없음
    }
    if (found.size < need) return null;
    finds += need;
  }
  return { misses, finds };
};
