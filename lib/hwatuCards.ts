// =============================================================
// 화투 48장 정의 (고스톱 · 섯다가 같이 쓴다)
// - 카드 번호 id = (월 - 1) * 4 + 순서(0~3). 그림은 public/hwatu/<월 2자리>-<순서+1>.jpg
// - 그림 출처: npm 패키지 "hanafuda" (MIT) 의 화투 이미지를 줄여서 넣었다.
// - 고스톱 보너스 패 2장: id 48 = 보너스 쌍피, 49 = 보너스 삼피 (달 없음 → monthOf 0). 그림은 public/hwatu/bonus-2 · bonus-3.jpg (직접 그림)
// =============================================================

export type CardKind = "gwang" | "yeol" | "tti" | "pi" | "ssangpi" | "sampi";
export type TtiSet = "hong" | "cheong" | "cho" | null; // 홍단 · 청단 · 초단 (비띠는 null)

export type HwatuCard = {
  id: number;
  month: number; // 1~12
  kind: CardKind;
  tti?: TtiSet;
  godori?: boolean; // 고도리 새 (2 · 4 · 8월 열끗)
  biGwang?: boolean; // 비광
  bonus?: boolean; // 보너스 패 (고스톱)
  name: string;
};

export const MONTH_NAME = ["", "송학", "매조", "벚꽃", "흑싸리", "난초", "모란", "홍싸리", "공산", "국화", "단풍", "오동", "비"];

type Def = [CardKind, Partial<Omit<HwatuCard, "id" | "month" | "kind" | "name">>?, string?];
const DEFS: Def[][] = [
  [["gwang", {}, "송학 광"], ["tti", { tti: "hong" }, "송학 홍단"], ["pi"], ["pi"]],
  [["yeol", { godori: true }, "매조 열끗"], ["tti", { tti: "hong" }, "매조 홍단"], ["pi"], ["pi"]],
  [["gwang", {}, "벚꽃 광"], ["tti", { tti: "hong" }, "벚꽃 홍단"], ["pi"], ["pi"]],
  [["yeol", { godori: true }, "흑싸리 열끗"], ["tti", { tti: "cho" }, "흑싸리 초단"], ["pi"], ["pi"]],
  [["yeol", {}, "난초 열끗"], ["tti", { tti: "cho" }, "난초 초단"], ["pi"], ["pi"]],
  [["yeol", {}, "모란 열끗"], ["tti", { tti: "cheong" }, "모란 청단"], ["pi"], ["pi"]],
  [["yeol", {}, "홍싸리 열끗"], ["tti", { tti: "cho" }, "홍싸리 초단"], ["pi"], ["pi"]],
  [["gwang", {}, "공산 광"], ["yeol", { godori: true }, "공산 열끗"], ["pi"], ["pi"]],
  [["yeol", {}, "국화 열끗"], ["tti", { tti: "cheong" }, "국화 청단"], ["pi"], ["pi"]],
  [["yeol", {}, "단풍 열끗"], ["tti", { tti: "cheong" }, "단풍 청단"], ["pi"], ["pi"]],
  [["gwang", {}, "오동 광"], ["ssangpi", {}, "오동 쌍피"], ["pi"], ["pi"]],
  [["gwang", { biGwang: true }, "비광"], ["yeol", {}, "비 열끗"], ["tti", { tti: null }, "비 띠"], ["ssangpi", {}, "비 쌍피"]],
];

export const BONUS_IDS = [48, 49];
export const CARDS: HwatuCard[] = [
  ...DEFS.flatMap((defs, m) =>
    defs.map(([kind, extra, name], i) => ({
      id: m * 4 + i,
      month: m + 1,
      kind,
      ...(extra ?? {}),
      name: name ?? `${MONTH_NAME[m + 1]} ${kind === "pi" ? "피" : kind}`,
    })),
  ),
  { id: 48, month: 0, kind: "ssangpi", bonus: true, name: "보너스 쌍피" },
  { id: 49, month: 0, kind: "sampi", bonus: true, name: "보너스 삼피" },
];

export const card = (id: number) => CARDS[id];
export const isBonus = (id: number) => id >= 48;
export const monthOf = (id: number) => (isBonus(id) ? 0 : Math.floor(id / 4) + 1);
export const cardImg = (id: number) =>
  isBonus(id) ? `/hwatu/bonus-${id === 48 ? 2 : 3}.jpg` : `/hwatu/${String(monthOf(id)).padStart(2, "0")}-${(id % 4) + 1}.jpg`;

/** Fisher–Yates */
export const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
