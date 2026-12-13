// =============================================================
// 가챠샵: 서버/화면이 함께 쓰는 설정
// - 경품뽑기 5등 등으로 받은 가챠 쿠폰(gacha_coupons)을 쓰는 곳. 한 번 뽑을 때 쿠폰 1장.
// - 지금은 패치 예정이라 GACHA_ENABLED = false (서버는 막음). 화면은 GACHA_TEST_MODE 로 연출만 돌려볼 수 있다.
//   열 때: 각 뽑기의 보상 목록 · 뽑기 로직을 lib/gacha.ts 에 넣고 GACHA_ENABLED 를 true 로.
// - 뽑기마다 open: true 면 GACHA_ENABLED 와 관계없이 그 뽑기만 진짜로 돌아간다 (쿠폰을 쓰고 상품을 준다).
//   지금 열린 것: 콜라보 가구 뽑기 (lib/roomShared.ts 에서 gacha: "collabor" 인 가구 중 하나, 그림은 public/furniture/collabor/)
//               가구 뽑기 (gacha: "gagu" 인 민트 우드 · 보노메종 가구 중 하나, 그림은 public/furniture/gagu/)
//               LCK 가구 뽑기 (gacha: "lck", 그림은 public/furniture/lck/)
//               인형 뽑기 (gacha: "dolls", 그림은 public/furniture/dolls/) — CATALOG 에 인형이 하나라도 있어야 열린다
// - 쿠폰이 없으면 GACHA_POINT_PRICE 포인트를 내고 한 번 돌릴 수 있다 (클랜원 연동 계정만. 쿠폰이 있으면 쿠폰부터 쓴다)
// - 가챠권(쿠폰)은 포인트로 묶음 구매할 수 있다: GACHA_TICKET_PACKS (1장 30P · 5장 130P · 10장 250P)
// - 2026-12-04 FPS 뽑기(총 아이템) 삭제
// - 가구 뽑기는 set 에 가구 묶음(= CATALOG 의 gacha 값 · 그림 폴더 이름)을 적는다. 새 가구는 CATALOG 에 그 값을 붙이면 자동으로 들어간다.
// =============================================================

export const GACHA_ENABLED = false;
export const GACHA_COST = 1; // 한 번 뽑을 때 쓰는 쿠폰 수 (오픈 후)
// 패치 전 연출 테스트: 손잡이 돌리기 → 캡슐 → 열기까지 해볼 수 있다.
// 서버를 부르지 않아서 쿠폰이 빠지지 않고, 캡슐 안에는 '패치 예정'만 나온다. 오픈할 때 false 로.
export const GACHA_TEST_MODE = false;
// 열린 뽑기(open) 테스트: true 면 쿠폰을 쓰지 않고(0장이어도) 상품만 진짜로 지급한다.
// 누구나 무제한으로 뽑을 수 있으니 실제로 열 때(배포 전) 꼭 false 로.
export const GACHA_FREE_TEST = false; // 2026-12-04 테스트 끝 (켜면 쿠폰 없이 무제한으로 뽑힌다)
/** 가챠권(쿠폰) 묶음 구매: 장수 → 가격 (포인트). 2026-12-04 */
export const GACHA_TICKET_PACKS = [
  { count: 1, price: 30 },
  { count: 5, price: 130 },
  { count: 10, price: 250 },
] as const;
export const ticketPackOf = (count: unknown) => GACHA_TICKET_PACKS.find(p => p.count === count) ?? null;
/** 쿠폰이 없을 때 포인트로 한 번 돌리는 가격 (= 가챠권 1장 값) */
export const GACHA_POINT_PRICE: number = GACHA_TICKET_PACKS[0].price;

import { gachaFurniture, type GachaFurnitureSet } from "@/lib/roomShared";

export type GachaBoxKey = "furniture" | "han" | "lck" | "dolls";

export type GachaBox = {
  key: GachaBoxKey;
  title: string;
  desc: string;
  color: string;
  /** true 면 GACHA_ENABLED 가 false 여도 이 뽑기는 진짜로 돌아간다 */
  open?: boolean;
  /** 가구 뽑기: 나오는 가구 묶음 (lib/roomShared.ts CATALOG 의 gacha 값 = public/furniture/ 아래 폴더) */
  set?: GachaFurnitureSet;
};

/** 가챠 가구 뽑기 결과 */
export type GachaPrize = { key: string; name: string; count: number };

export const GACHA_BOXES: readonly GachaBox[] = [
  { key: "furniture", title: "가구 뽑기", desc: "민트 우드 · 보노메종 가구가 하나 나와요. 뽑은 가구는 방꾸미기에서 바로 놓을 수 있어요.", color: "#ff8fc0", open: true, set: "gagu" },
  // key "han" 은 API 호환용으로 그대로 둔다 (그림 폴더 · 가구 묶음은 collabor)
  { key: "han", title: "콜라보 가구 뽑기", desc: "한교동 · 블루 왕자 · 핑크 공주 가구가 하나 나와요. 뽑은 가구는 방꾸미기에서 바로 놓을 수 있어요.", color: "#3fb8c4", open: true, set: "collabor" },
  { key: "lck", title: "LCK 가구 뽑기", desc: "젠지 · 한화생명 · T1 가구가 하나 나와요. 뽑은 가구는 방꾸미기에서 바로 놓을 수 있어요.", color: "#d4a531", open: true, set: "lck" },
  // 인형 뽑기: dolls 인형이 CATALOG 에 생기면 자동으로 열린다 (그 전에는 '패치 예정')
  { key: "dolls", title: "인형 뽑기", desc: "귀여운 인형이 하나 나와요. 뽑은 인형은 방꾸미기에서 바로 놓을 수 있어요.", color: "#b48cff", open: gachaFurniture("dolls").length > 0, set: "dolls" },
];

/** 지금 쿠폰을 쓰고 진짜로 뽑을 수 있는 뽑기인지 */
export const isBoxOpen = (box: GachaBox | undefined) => !!box && (GACHA_ENABLED || !!box.open);

export const isGachaBox = (v: unknown): v is GachaBoxKey => GACHA_BOXES.some(b => b.key === v);
