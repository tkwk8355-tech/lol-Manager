// =============================================================
// 방꾸미기: 서버/화면이 함께 쓰는 상품 목록과 배치 규칙
// - 가구 그림은 app/components/room/roomArt.ts (key로 연결)
// - 가구(바닥 가구 · 러그 · 벽 장식)는 누구나 종류마다 FREE_FURNITURE_COPIES개씩 가진 것으로 치고, 더 놓으려면 하나에 EXTRA_FURNITURE_PRICE.
//   (그래서 가구의 price 칸은 지금 쓰지 않는다)
// - 벽지 · 바닥 · 테두리 · 아이콘은 price가 가격. 0이면 기본 제공(1개).
// - 새 상품: 여기 CATALOG에 한 줄 + (가구/벽 장식이면) roomArt.ts에 그림 함수 추가
// - 가챠 가구(gacha 칸이 있는 것): 무료 2개가 없고 상점에서 살 수 없다. 가챠샵에서 뽑은 만큼만(user_items) 쓴다.
//   그림은 public/furniture/{gacha}/ 폴더 (예: 콜라보 가구 → public/furniture/collabor/bed_h_0.png,
//   가구 뽑기(민트 우드) → public/furniture/gagu/bed_g_0.png)
// - 인형(gacha: "dolls")만 예외: 인형 뽑기에서 뽑거나, 방꾸미기 '인형' 탭에서 DOLL_PRICE 포인트로 하나씩 살 수 있다
// =============================================================

/** 테스트 기간: true면 모든 상품 무료 (가격은 CATALOG에 그대로 두고, 끝나면 false로)
 *  2026-11 테스트 끝: 그때 방에 놓여 있던 유료 가구는 소유로 넣어 줬다 (db.ts giftTestPeriodItems) */
export const FREE_FOR_NOW = false;
/** 가구는 종류마다 이만큼 누구나 가진 것으로 친다 (모든 방 합계) */
export const FREE_FURNITURE_COPIES = 2;
/** 가구를 무료 개수보다 더 놓고 싶을 때 하나 사는 가격 (종류 상관없이 같음) */
export const EXTRA_FURNITURE_PRICE = 10; // 2026-11-29 50 → 10
/** 인형(gacha: "dolls")을 뽑지 않고 포인트로 살 때 하나 가격 */
export const DOLL_PRICE = 100;

export const ROOM_SIZE = 10; // 기본 바닥 10 × 10칸 (2026-12-04 8 → 10, 그 전에 넓히기에 쓴 포인트는 lib/db.ts에서 환불)
export const ROOM_MAX_SIZE = 16; // 넓히기로 갈 수 있는 최대 크기 (16 × 16)
/** 방 넓히기 1번에 늘어나는 칸 수 (가로 · 세로 각각). 2026-12-04 1 → 2 */
export const EXPAND_STEP = 2;
/** 방 넓히기 1번(가로 · 세로 EXPAND_STEP칸씩) 가격. 무료 기간(FREE_FOR_NOW)과 관계없이 받는다. 방마다 따로 넓힌다 */
export const EXPAND_PRICE = 50;
/** 옆방 추가 가격 (무료 기간과 관계없이). 추가하면 두 방에 서로 이어지는 문이 생긴다 */
export const ROOM_ADD_PRICE = 300;
export const MAX_ROOMS = 4; // 메인 방 포함 최대 방 개수
/** 저장된 방 크기 → 허용 범위 안의 정수 (이상하면 기본 크기) */
export const clampRoomSize = (n: unknown): number =>
  typeof n === "number" && Number.isInteger(n) && n >= ROOM_SIZE && n <= ROOM_MAX_SIZE ? n : ROOM_SIZE;
export const WALL_HEIGHT = 3; // 벽 높이 (칸)
export const MAX_ROOM_ITEMS = 60;
export const MAX_COPIES = 4; // 가구 · 벽 장식은 같은 것을 4개까지

/** 가챠 가구 묶음 = public/furniture/ 아래 폴더 이름. collabor: 콜라보 가구 뽑기(한교동 등), gagu: 가구 뽑기, lck: LCK 가구 뽑기, dolls: 인형 뽑기 (lib/gachaShared.ts GACHA_BOXES 의 set) */
export type GachaFurnitureSet = "collabor" | "gagu" | "lck" | "dolls" | "new";

export type ItemCat = "floor" | "rug" | "wall" | "door" | "wallpaper" | "flooring" | "frame" | "icon";

export type CatalogItem = {
  key: string;
  name: string;
  cat: ItemCat;
  price: number;
  /** floor/rug: 가로 w × 세로 d 칸, h = 높이(선택 표시용). wall: 폭 w, 바닥에서 z ~ z+h
   *  바닥 가구 w · d는 1보다 작은 소수도 된다 (인형 0.6). 자리(x, y)는 그래도 정수 칸이고, 그 칸 한가운데에 놓인다 (floorBox) */
  w?: number;
  d?: number;
  h?: number;
  z?: number;
  /** icon: 프로필 동그라미 안에 들어갈 이모지 */
  emoji?: string;
  /** 가챠 가구: 어느 가구 묶음인지 (= 그림 폴더 · lib/gachaShared.ts GACHA_BOXES 의 set). 있으면 뽑아야만 쓸 수 있다 */
  gacha?: GachaFurnitureSet;
  /** 특정 클랜원 전용 가구: 계정 닉네임(users.nickname)이 맞는 사람에게만 보인다. 상점 · 가챠에서 못 얻음 */
  exclusive?: string;
  /** 그림 폴더 (gacha가 아닌 가구도 public/furniture/{art}/ 에서 찾는다) */
  art?: GachaFurnitureSet;
  /** 철창: 안에 인형을 놓을 수 있다. 앞쪽 창살 그림 {key}_{r}_front.png 를 인형 위에 덧그린다 */
  cage?: boolean;
};

export const CATALOG: CatalogItem[] = [
  // ---------- 가구 ----------
  { key: "bed", name: "포근한 침대", cat: "floor", price: 0, w: 2, d: 3, h: 1.1 },
  { key: "desk", name: "책상", cat: "floor", price: 0, w: 2, d: 1, h: 1.6 },
  { key: "chair", name: "의자", cat: "floor", price: 0, w: 1, d: 1, h: 1.2 },
  { key: "plant", name: "화분", cat: "floor", price: 0, w: 1, d: 1, h: 1.4 },
  { key: "sofa", name: "소파", cat: "floor", price: 120, w: 2, d: 1, h: 1.0 },
  { key: "armchair", name: "1인 소파", cat: "floor", price: 70, w: 1, d: 1, h: 1.0 },
  { key: "lowtable", name: "좌식 테이블", cat: "floor", price: 50, w: 2, d: 1, h: 0.6 },
  { key: "bookshelf", name: "책장", cat: "floor", price: 80, w: 1, d: 1, h: 2.2 },
  { key: "dresser", name: "서랍장", cat: "floor", price: 70, w: 2, d: 1, h: 1.0 },
  { key: "wardrobe", name: "옷장", cat: "floor", price: 110, w: 2, d: 1, h: 2.4 },
  { key: "fridge", name: "냉장고", cat: "floor", price: 90, w: 1, d: 1, h: 2.1 },
  { key: "counter", name: "주방 싱크대", cat: "floor", price: 100, w: 2, d: 1, h: 1.0 },
  { key: "tv", name: "TV", cat: "floor", price: 130, w: 2, d: 1, h: 1.45 },
  { key: "gamingpc", name: "게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 1.8 },
  { key: "arcade", name: "오락기", cat: "floor", price: 180, w: 1, d: 1, h: 2.0 },
  { key: "floorlamp", name: "스탠드 조명", cat: "floor", price: 40, w: 1, d: 1, h: 2.2 },
  { key: "cushion", name: "방석", cat: "floor", price: 20, w: 1, d: 1, h: 0.25 },
  { key: "cat", name: "고양이", cat: "floor", price: 150, w: 1, d: 1, h: 0.7 },
  { key: "dog", name: "강아지", cat: "floor", price: 150, w: 1, d: 1, h: 0.7 },
  { key: "nightstand", name: "협탁", cat: "floor", price: 30, w: 1, d: 1, h: 1.0 },
  { key: "stool", name: "스툴", cat: "floor", price: 25, w: 1, d: 1, h: 0.6 },
  { key: "beanbag", name: "빈백", cat: "floor", price: 50, w: 1, d: 1, h: 0.7 },
  { key: "teddy", name: "곰인형", cat: "floor", price: 60, w: 1, d: 1, h: 0.8 },
  { key: "cactus", name: "선인장", cat: "floor", price: 30, w: 1, d: 1, h: 1.2 },
  { key: "monstera", name: "몬스테라", cat: "floor", price: 60, w: 1, d: 1, h: 1.9 },
  { key: "speaker", name: "스피커", cat: "floor", price: 50, w: 1, d: 1, h: 1.1 },
  { key: "guitar", name: "기타", cat: "floor", price: 90, w: 1, d: 1, h: 1.6 },
  { key: "washer", name: "세탁기", cat: "floor", price: 90, w: 1, d: 1, h: 3.0 },
  { key: "washer_black", name: "블랙 세탁기", cat: "floor", price: 90, w: 1, d: 1, h: 2.9 },
  // 토끼 슬리퍼 · 쇼핑 카트: 그림은 1 × 1칸 규격 PNG에 0.6배(카트 0.8배)로 칸 가운데에 그려 둔 것 (인형과 같은 방식)
  { key: "slipper_pink", name: "핑크 토끼 슬리퍼", cat: "floor", price: 30, w: 0.6, d: 0.6, h: 0.25 },
  { key: "slipper_white", name: "화이트 토끼 슬리퍼", cat: "floor", price: 30, w: 0.6, d: 0.6, h: 0.25 },
  { key: "slipper_black", name: "블랙 토끼 슬리퍼", cat: "floor", price: 30, w: 0.6, d: 0.6, h: 0.25 },
  { key: "slipper_yellow", name: "옐로 토끼 슬리퍼", cat: "floor", price: 30, w: 0.6, d: 0.6, h: 0.25 },
  { key: "cart", name: "쇼핑 카트", cat: "floor", price: 60, w: 0.8, d: 0.8, h: 0.9 },
  { key: "diningtable", name: "식탁", cat: "floor", price: 100, w: 2, d: 2, h: 1.2 },
  { key: "aquarium", name: "어항", cat: "floor", price: 160, w: 2, d: 1, h: 1.5 },
  { key: "aquarium_h", name: "한교동 어항", cat: "floor", price: 160, w: 2, d: 1, h: 1.5, gacha: "collabor" },
  { key: "cabinet_h", name: "한교동 수납장", cat: "floor", price: 110, w: 2, d: 1, h: 2.1, gacha: "collabor" },
  { key: "doll_h", name: "한교동 인형", cat: "floor", price: 60, w: 1, d: 1, h: 1.9, gacha: "collabor" },
  { key: "scarf_doll_h", name: "한교동 목도리 인형", cat: "floor", price: 60, w: 1, d: 1, h: 1.9, gacha: "collabor" },
  { key: "sofa_h", name: "한교동 소파", cat: "floor", price: 120, w: 2, d: 1, h: 1.4, gacha: "collabor" },
  { key: "armchair_h", name: "한교동 1인 소파", cat: "floor", price: 70, w: 1, d: 1, h: 1.2, gacha: "collabor" },
  { key: "bed_h", name: "한교동 침대", cat: "floor", price: 150, w: 2, d: 3, h: 2.2, gacha: "collabor" },
  { key: "wardrobe_h", name: "한교동 옷장", cat: "floor", price: 110, w: 2, d: 1, h: 3.2, gacha: "collabor" },
  // 콜라보 가구 (_t: 블루 왕자 · 핑크 공주) — 그림은 public/furniture/collabor/
  { key: "desk_blue_t", name: "블루 왕자 게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 2.0, gacha: "collabor" },
  { key: "chair_blue_t", name: "블루 왕자 의자", cat: "floor", price: 70, w: 1, d: 1, h: 2.0, gacha: "collabor" },
  { key: "sofa_blue_t", name: "블루 왕자 소파", cat: "floor", price: 120, w: 2, d: 1, h: 1.2, gacha: "collabor" },
  { key: "lamp_blue_t", name: "블루 왕자 스탠드", cat: "floor", price: 50, w: 1, d: 1, h: 1.4, gacha: "collabor" },
  { key: "doll_blue_t", name: "블루 왕자 인형", cat: "floor", price: 60, w: 1, d: 1, h: 1.1, gacha: "collabor" },
  { key: "bed_blue_t", name: "블루 왕자 침대", cat: "floor", price: 150, w: 2, d: 3, h: 3.1, gacha: "collabor" },
  { key: "desk_pink_t", name: "핑크 공주 게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 1.6, gacha: "collabor" },
  { key: "chair_pink_t", name: "핑크 공주 게이밍 의자", cat: "floor", price: 70, w: 1, d: 1, h: 1.8, gacha: "collabor" },
  { key: "bed_pink_t", name: "핑크 공주 침대", cat: "floor", price: 150, w: 2, d: 3, h: 3.2, gacha: "collabor" },
  { key: "doll_pink_t", name: "핑크 공주 인형", cat: "floor", price: 60, w: 1, d: 1, h: 1.1, gacha: "collabor" },
  { key: "cushion_pink_t", name: "핑크 공주 쿠션", cat: "floor", price: 40, w: 1, d: 1, h: 0.7, gacha: "collabor" },
  // LCK 가구 뽑기 (_l: 젠지 · 한화생명 · T1) — 그림은 public/furniture/lck/
  { key: "chair_geng_l", name: "젠지 게이밍 의자", cat: "floor", price: 70, w: 1, d: 1, h: 2.0, gacha: "lck" },
  { key: "desk_geng_l", name: "젠지 게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 1.7, gacha: "lck" },
  { key: "flag_geng_l", name: "젠지 깃발", cat: "floor", price: 80, w: 1, d: 1, h: 2.7, gacha: "lck" },
  { key: "chair_hle_l", name: "한화생명 게이밍 의자", cat: "floor", price: 70, w: 1, d: 1, h: 2.0, gacha: "lck" },
  { key: "desk_hle_l", name: "한화생명 게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 1.7, gacha: "lck" },
  { key: "flag_hle_l", name: "한화생명 깃발", cat: "floor", price: 80, w: 1, d: 1, h: 2.6, gacha: "lck" },
  { key: "chair_t1_l", name: "T1 게이밍 의자", cat: "floor", price: 70, w: 1, d: 1, h: 2.0, gacha: "lck" },
  { key: "desk_t1_l", name: "T1 게이밍 데스크", cat: "floor", price: 200, w: 2, d: 1, h: 1.7, gacha: "lck" },
  { key: "flag_t1_l", name: "T1 깃발", cat: "floor", price: 80, w: 1, d: 1, h: 2.7, gacha: "lck" },
  // 인형 뽑기 — 그림은 public/furniture/dolls/ (인형은 칸 하나에 0.6배 크기로 그린 그림, h도 0.6배) (여기에 gacha: "dolls" 인형을 추가하면 인형 뽑기가 열린다)
  // 인형은 전부 0.6 × 0.6칸. 자리(x, y)는 정수 칸이고 0.6칸은 그 칸 한가운데를 차지한다 (floorBox).
  // 그림은 1 × 1칸 규격 PNG에 인형을 0.6배로 칸 가운데에 그려 둔 것이라 칸에 그대로 그린다
  { key: "soraka_d", name: "소라카 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.6, gacha: "dolls" },
  { key: "heimerdinger_d", name: "하이머딩거 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.6, gacha: "dolls" },
  { key: "lux_d", name: "럭스 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.6, gacha: "dolls" },
  { key: "lulu_d", name: "룰루 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.72, gacha: "dolls" },
  { key: "twitch_d", name: "럼블 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.66, gacha: "dolls" },
  { key: "teemo_d", name: "티모 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.78, gacha: "dolls" },
  { key: "doghouse_d", name: "핑크 강아지 집", cat: "floor", price: 100, w: 1, d: 1, h: 0.66, gacha: "dolls" },
  { key: "bichon_dress_d", name: "드레스 비숑 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.54, gacha: "dolls" },
  { key: "dog_maltese_d", name: "말티즈 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "dog_poodle_d", name: "푸들 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_black_d", name: "검은 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_white_d", name: "하얀 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_tuxedo_d", name: "턱시도 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_tabby_d", name: "고등어 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_tabby_sad_d", name: "시무룩 고등어 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_tortie_d", name: "카오스 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_himalayan_d", name: "히말라얀 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.48, gacha: "dolls" },
  { key: "cat_ragdoll_d", name: "랙돌 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.42, gacha: "dolls" },
  { key: "doghouse_black_d", name: "블랙 강아지 집", cat: "floor", price: 100, w: 1, d: 1, h: 0.66, gacha: "dolls" },
  { key: "doghouse_brown_d", name: "브라운 강아지 집", cat: "floor", price: 100, w: 1, d: 1, h: 0.66, gacha: "dolls" },
  { key: "doghouse_yellow_d", name: "옐로 강아지 집", cat: "floor", price: 100, w: 1, d: 1, h: 0.66, gacha: "dolls" },
  { key: "pethouse_blue_d", name: "블루 펫 하우스", cat: "floor", price: 100, w: 1, d: 1, h: 0.72, gacha: "dolls" },
  { key: "cattower_black_d", name: "블랙 캣타워", cat: "floor", price: 100, w: 1, d: 1, h: 0.9, gacha: "dolls" },
  { key: "cattower_brown_d", name: "브라운 캣타워", cat: "floor", price: 100, w: 1, d: 1, h: 0.9, gacha: "dolls" },
  { key: "cattower_pink_d", name: "핑크 캣타워", cat: "floor", price: 100, w: 1, d: 1, h: 0.9, gacha: "dolls" },
  { key: "cattower_yellow_d", name: "옐로 캣타워", cat: "floor", price: 100, w: 1, d: 1, h: 1.02, gacha: "dolls" },
  { key: "cat_calico_d", name: "발라당 삼색 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.5, gacha: "dolls" },
  { key: "cat_white_sleep_d", name: "잠자는 하얀 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.4, gacha: "dolls" },
  { key: "cow_d", name: "송아지 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.5, gacha: "dolls" },
  { key: "yuumi_d", name: "유미 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.87, gacha: "dolls" },
  { key: "xayah_d", name: "자야 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.87, gacha: "dolls" },
  { key: "missfortune_d", name: "미스 포츈 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.82, gacha: "dolls" },
  { key: "nidalee_d", name: "니달리 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.95, gacha: "dolls" },
  { key: "ezreal_d", name: "이즈리얼 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.85, gacha: "dolls" },
  { key: "zoe_d", name: "조이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  { key: "pantheon_d", name: "판테온 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 1.01, gacha: "dolls" },
  { key: "jhin_d", name: "진 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  { key: "zac_d", name: "자크 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.97, gacha: "dolls" },
  { key: "ziggs_d", name: "직스 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.77, gacha: "dolls" },
  { key: "alistar_d", name: "알리스타 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.73, gacha: "dolls" },
  { key: "gangplank_d", name: "갱플랭크 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.83, gacha: "dolls" },
  { key: "graves_d", name: "그레이브즈 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.93, gacha: "dolls" },
  { key: "seraphine_d", name: "세라핀 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.74, gacha: "dolls" },
  { key: "ivern_d", name: "아이번 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.83, gacha: "dolls" },
  { key: "amumu_d", name: "아무무 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.96, gacha: "dolls" },
  { key: "illaoi_d", name: "일라오이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.74, gacha: "dolls" },
  { key: "annie_d", name: "애니 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.92, gacha: "dolls" },
  { key: "tibbers_d", name: "티버 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.89, gacha: "dolls" },
  { key: "police_desk_d", name: "경찰 책상 인형", cat: "floor", price: 100, w: 1, d: 1, h: 0.9, gacha: "dolls" },
  { key: "soot_d", name: "까만 먼지 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.5, gacha: "dolls" },
  { key: "prisoner_rope_d", name: "0408 줄다리기 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  { key: "prisoner_sit_d", name: "1108 앉은 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  { key: "prisoner_cards_d", name: "1125 카드 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  { key: "prisoner_cards2_d", name: "1127 카드 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.9, gacha: "dolls" },
  // 가구 뽑기(민트 우드) — 그림은 public/furniture/gagu/
  { key: "armchair_g", name: "민트 우드 1인 소파", cat: "floor", price: 70, w: 1, d: 1, h: 1.1, gacha: "gagu" },
  { key: "bed_g", name: "민트 우드 침대", cat: "floor", price: 150, w: 2, d: 3, h: 1.8, gacha: "gagu" },
  { key: "vanity_g", name: "민트 우드 화장대", cat: "floor", price: 110, w: 2, d: 1, h: 2.6, gacha: "gagu" },
  { key: "nightstand_g", name: "민트 우드 협탁", cat: "floor", price: 40, w: 1, d: 1, h: 1.5, gacha: "gagu" },
  { key: "dresser_g", name: "민트 우드 서랍장", cat: "floor", price: 80, w: 2, d: 1, h: 1.9, gacha: "gagu" },
  { key: "floorlamp_g", name: "민트 우드 스탠드", cat: "floor", price: 50, w: 1, d: 1, h: 2.6, gacha: "gagu" },
  { key: "wardrobe_g", name: "민트 우드 옷장", cat: "floor", price: 110, w: 2, d: 1, h: 2.9, gacha: "gagu" },
  // 가구 뽑기(보노메종) — 그림은 public/furniture/gagu/
  { key: "armchair_b", name: "보노메종 1인 소파", cat: "floor", price: 70, w: 1, d: 1, h: 1.2, gacha: "gagu" },
  { key: "bed_b", name: "보노메종 침대", cat: "floor", price: 150, w: 2, d: 3, h: 1.8, gacha: "gagu" },
  { key: "cabinet_b", name: "보노메종 장식장", cat: "floor", price: 110, w: 2, d: 1, h: 3.0, gacha: "gagu" },
  { key: "chair_b", name: "보노메종 의자", cat: "floor", price: 40, w: 1, d: 1, h: 1.9, gacha: "gagu" },
  { key: "desk_b", name: "보노메종 책상", cat: "floor", price: 90, w: 2, d: 1, h: 1.9, gacha: "gagu" },
  { key: "easel_b", name: "보노메종 꽃 액자 이젤", cat: "floor", price: 50, w: 1, d: 1, h: 1.6, gacha: "gagu" },
  { key: "vanity_b", name: "보노메종 화장대", cat: "floor", price: 110, w: 2, d: 1, h: 2.9, gacha: "gagu" },
  { key: "vending", name: "자판기", cat: "floor", price: 170, w: 1, d: 1, h: 2.2 },
  { key: "trophy", name: "우승 트로피", cat: "floor", price: 140, w: 1, d: 1, h: 1.6 },
  { key: "piano", name: "피아노", cat: "floor", price: 220, w: 2, d: 1, h: 1.35 },
  { key: "xmastree", name: "크리스마스 트리", cat: "floor", price: 120, w: 1, d: 1, h: 2.3 },
  // ---------- 러그 (가구 밑에 깔 수 있음) ----------
  { key: "rug", name: "네모 러그", cat: "rug", price: 0, w: 2, d: 3, h: 0.05 },
  { key: "roundrug", name: "동그라미 러그", cat: "rug", price: 40, w: 2, d: 2, h: 0.05 },
  { key: "heartrug", name: "하트 러그", cat: "rug", price: 50, w: 2, d: 2, h: 0.05 },
  { key: "striperug", name: "줄무늬 러그", cat: "rug", price: 50, w: 3, d: 2, h: 0.05 },
  // ---------- 벽 장식 ----------
  { key: "window", name: "창문", cat: "wall", price: 0, w: 2, z: 0.9, h: 1.3 },
  { key: "picture", name: "풍경 액자", cat: "wall", price: 30, w: 1, z: 1.3, h: 0.8 },
  { key: "poster", name: "별 포스터", cat: "wall", price: 30, w: 1, z: 1.1, h: 1.2 },
  { key: "wallshelf", name: "벽 선반", cat: "wall", price: 40, w: 2, z: 1.7, h: 0.5 },
  { key: "clock", name: "벽시계", cat: "wall", price: 30, w: 1, z: 1.9, h: 0.7 },
  { key: "mirror", name: "거울", cat: "wall", price: 50, w: 1, z: 0.7, h: 1.5 },
  { key: "corkboard", name: "메모 보드", cat: "wall", price: 40, w: 2, z: 1.1, h: 1.0 },
  { key: "clanflag", name: "또간집 깃발", cat: "wall", price: 80, w: 1, z: 1.1, h: 1.4 },
  { key: "neon", name: "GG 네온사인", cat: "wall", price: 120, w: 2, z: 1.6, h: 0.75 },
  { key: "lights", name: "전구 줄조명", cat: "wall", price: 70, w: 3, z: 2.3, h: 0.45 },
  // ---------- 문 (옆방이 있어야 생김. 사는 물건이 아니라 방마다 '다른 방으로 가는 문'을 1개씩 달 수 있다) ----------
  { key: "door", name: "문", cat: "door", price: 0, w: 1, z: 0, h: 2.15 },
  // 출구 발판: 안 보이는 앞쪽 벽 대신, 앞쪽 바닥 끝 칸에 놓는 문 (누르면 그 방으로)
  { key: "exitmat", name: "출구 발판", cat: "door", price: 0, w: 1, d: 1, h: 0.05 },
  // ---------- 벽지 ----------
  { key: "wp_cream", name: "크림 벽지", cat: "wallpaper", price: 0 },
  { key: "wp_pink", name: "핑크 줄무늬", cat: "wallpaper", price: 10 },
  { key: "wp_mint", name: "민트 땡땡이", cat: "wallpaper", price: 10 },
  { key: "wp_sky", name: "하늘 구름", cat: "wallpaper", price: 10 },
  { key: "wp_night", name: "밤하늘", cat: "wallpaper", price: 10 },
  { key: "wp_brick", name: "빨간 벽돌", cat: "wallpaper", price: 10 },
  { key: "wp_wood", name: "나무 패널", cat: "wallpaper", price: 10 },
  { key: "wp_lavender", name: "라벤더 체크", cat: "wallpaper", price: 10 },
  { key: "wp_pocha", name: "포차 천막", cat: "wallpaper", price: 50 },
  { key: "wp_palace", name: "궁전 창문", cat: "wallpaper", price: 50 },
  { key: "wp_rose_ribbon", name: "장미 리본", cat: "wallpaper", price: 50 },
  { key: "wp_rococo", name: "로코코 장미 패널", cat: "wallpaper", price: 50 },
  { key: "wp_crown_ribbon", name: "왕관 리본", cat: "wallpaper", price: 50 },
  // ---------- 바닥 ----------
  { key: "fl_wood", name: "원목 마루", cat: "flooring", price: 0 },
  { key: "fl_birch", name: "밝은 마루", cat: "flooring", price: 10 },
  { key: "fl_pink", name: "핑크 타일", cat: "flooring", price: 10 },
  { key: "fl_check", name: "체크 타일", cat: "flooring", price: 10 },
  { key: "fl_carpet", name: "회색 카펫", cat: "flooring", price: 10 },
  { key: "fl_dark", name: "진한 마루", cat: "flooring", price: 10 },
  { key: "fl_marble", name: "대리석", cat: "flooring", price: 10 },
  { key: "fl_grass", name: "잔디", cat: "flooring", price: 10 },
  { key: "fl_pocha", name: "포차 돌바닥", cat: "flooring", price: 50 },
  { key: "fl_palace", name: "궁전 대리석", cat: "flooring", price: 50 },
  { key: "fl_ivory_rose", name: "아이보리 장밋빛 타일", cat: "flooring", price: 50 },
  // ---------- 프로필 테두리 ----------
  { key: "frame_none", name: "기본", cat: "frame", price: 0 },
  { key: "frame_gold", name: "골드", cat: "frame", price: 150 },
  { key: "frame_sakura", name: "벚꽃", cat: "frame", price: 200 },
  { key: "frame_neon", name: "네온", cat: "frame", price: 250 },
  { key: "frame_rainbow", name: "무지개", cat: "frame", price: 300 },
  { key: "frame_galaxy", name: "은하수", cat: "frame", price: 400 },
  { key: "frame_crown", name: "왕관", cat: "frame", price: 600 },
  { key: "frame_leaf", name: "새싹", cat: "frame", price: 150 },
  { key: "frame_heart", name: "하트", cat: "frame", price: 200 },
  { key: "frame_ice", name: "얼음", cat: "frame", price: 250 },
  { key: "frame_fire", name: "불꽃", cat: "frame", price: 300 },
  { key: "frame_star", name: "별밤", cat: "frame", price: 300 },
  { key: "frame_xmas", name: "크리스마스", cat: "frame", price: 250 },
  { key: "frame_diamond", name: "다이아", cat: "frame", price: 500 },
  { key: "frame_aurora", name: "오로라 (움직임)", cat: "frame", price: 700 },
  // ---------- 프로필 아이콘 (동그라미 안 그림. 기본은 닉네임 첫 글자) ----------
  { key: "icon_letter", name: "닉네임 글자", cat: "icon", price: 0 },
  { key: "icon_cat", name: "고양이", cat: "icon", price: 100, emoji: "🐱" },
  { key: "icon_dog", name: "강아지", cat: "icon", price: 100, emoji: "🐶" },
  { key: "icon_rabbit", name: "토끼", cat: "icon", price: 100, emoji: "🐰" },
  { key: "icon_bear", name: "곰", cat: "icon", price: 100, emoji: "🐻" },
  { key: "icon_fox", name: "여우", cat: "icon", price: 120, emoji: "🦊" },
  { key: "icon_panda", name: "판다", cat: "icon", price: 120, emoji: "🐼" },
  { key: "icon_frog", name: "개구리", cat: "icon", price: 120, emoji: "🐸" },
  { key: "icon_penguin", name: "펭귄", cat: "icon", price: 120, emoji: "🐧" },
  { key: "icon_tiger", name: "호랑이", cat: "icon", price: 150, emoji: "🐯" },
  { key: "icon_chick", name: "병아리", cat: "icon", price: 150, emoji: "🐥" },
  // ---------- 신규 가구 뽑기 (gacha: "new" · 그림은 public/furniture/new/) ----------
  { key: "nw_bath_sakura", name: "벚꽃 욕조", cat: "floor", price: 0, w: 3, d: 2, h: 2.3, gacha: "new" },
  { key: "nw_outdoor_bath", name: "노천 온천탕", cat: "floor", price: 0, w: 3, d: 2, h: 2.15, gacha: "new" },
  { key: "nw_dreamcatcher", name: "핑크 드림캐처", cat: "wall", price: 0, w: 1, z: 1.0, h: 1.75, gacha: "new" },
  { key: "nw_lace_lamp", name: "레이스 스탠드", cat: "floor", price: 0, w: 1, d: 1, h: 2.85, gacha: "new" },
  { key: "nw_feather_lamp", name: "깃털 스탠드", cat: "floor", price: 0, w: 1, d: 1, h: 2.85, gacha: "new" },
  { key: "nw_diamond_rug", name: "핑크 마름모 러그", cat: "rug", price: 0, w: 2, d: 2, h: 0.05, gacha: "new" },
  { key: "nw_pink_wardrobe", name: "핑크 옷장", cat: "floor", price: 0, w: 2, d: 1, h: 2.4, gacha: "new" },
  { key: "nw_garden_pond", name: "노천 연못 정원", cat: "floor", price: 0, w: 3, d: 2, h: 1.9, gacha: "new" },
  { key: "nw_stone_path", name: "돌길 개울", cat: "rug", price: 0, w: 1, d: 3, h: 0.3, gacha: "new" },
  { key: "nw_striped_bed", name: "줄무늬 침대", cat: "floor", price: 0, w: 3, d: 2, h: 2.05, gacha: "new" },
  { key: "nw_gingham_rug", name: "체크 러그", cat: "rug", price: 0, w: 2, d: 2, h: 0.05, gacha: "new" },
  { key: "nw_wood_bath", name: "나무 온천탕", cat: "floor", price: 0, w: 3, d: 2, h: 2.1, gacha: "new" },
  { key: "nw_clawfoot_bath", name: "핑크 클로풋 욕조", cat: "floor", price: 0, w: 3, d: 2, h: 2.45, gacha: "new" },
  { key: "nw_stone_bridge", name: "돌다리", cat: "floor", price: 0, w: 3, d: 2, h: 1.15, gacha: "new" },
  { key: "nw_wood_barrel", name: "나무 온천통", cat: "floor", price: 0, w: 1, d: 1, h: 1.05, gacha: "new" },
  { key: "nw_fluff_round_rug", name: "둥근 털 러그", cat: "rug", price: 0, w: 2, d: 2, h: 0.05, gacha: "new" },
  { key: "nw_fluff_square_rug", name: "사각 털 러그", cat: "rug", price: 0, w: 2, d: 2, h: 0.05, gacha: "new" },
  { key: "nw_onsen_cat", name: "온천 고양이 인형", cat: "floor", price: 100, w: 0.6, d: 0.6, h: 0.7, gacha: "dolls" },
  { key: "nw_bamboo_pool", name: "대나무 온천", cat: "floor", price: 0, w: 3, d: 2, h: 2.15, gacha: "new" },
  { key: "nw_stone_lantern", name: "석등", cat: "floor", price: 0, w: 1, d: 1, h: 1.5, gacha: "new" },
  { key: "nw_kitchen_counter", name: "주방 싱크대", cat: "floor", price: 0, w: 3, d: 2, h: 2.8, gacha: "new" },
  { key: "nw_xmas_tree_train", name: "크리스마스 트리 기차", cat: "floor", price: 0, w: 2, d: 2, h: 1.65, gacha: "new" },
  { key: "nw_princess_vanity", name: "핑크 공주 화장대", cat: "floor", price: 0, w: 2, d: 1, h: 2.4, gacha: "new" },
  { key: "nw_gold_canopy_bed", name: "금장 캐노피 침대", cat: "floor", price: 0, w: 2, d: 3, h: 2.85, gacha: "new" },
  { key: "nw_rose_vanity", name: "장미 화장대", cat: "floor", price: 0, w: 2, d: 1, h: 2.4, gacha: "new" },
  { key: "nw_ribbon_vanity", name: "리본 화장대", cat: "floor", price: 0, w: 2, d: 1, h: 2.2, gacha: "new" },
  { key: "nw_bear_canopy_bed", name: "곰인형 캐노피 침대", cat: "floor", price: 0, w: 2, d: 3, h: 2.55, gacha: "new" },
  { key: "nw_heart_vanity", name: "하트 화장대", cat: "floor", price: 0, w: 2, d: 1, h: 1.95, gacha: "new" },
  // 2026-12-23 추가: 포차 · 노래방 · 공주 시리즈, 철창 · 하울 양탄자 · 혼술상
  { key: "nw_pocha_table1", name: "포차 닭발 테이블", cat: "floor", price: 0, w: 2, d: 2, h: 1.1, gacha: "new" },
  { key: "nw_pocha_table2", name: "포차 오뎅탕 테이블", cat: "floor", price: 0, w: 2, d: 2, h: 1.05, gacha: "new" },
  { key: "nw_pocha_table3", name: "포차 파전 테이블", cat: "floor", price: 0, w: 2, d: 2, h: 1.05, gacha: "new" },
  { key: "nw_pocha_cola_fridge", name: "포차 음료 냉장고", cat: "floor", price: 0, w: 1, d: 1, h: 2.6, gacha: "new" },
  { key: "nw_pocha_beer_fridge", name: "포차 주류 냉장고", cat: "floor", price: 0, w: 1, d: 1, h: 2.15, gacha: "new" },
  { key: "nw_pocha_stall", name: "포차 가판대", cat: "floor", price: 0, w: 3, d: 1, h: 2.85, gacha: "new" },
  { key: "nw_karaoke_sofa", name: "노래방 소파", cat: "floor", price: 0, w: 3, d: 1, h: 1.2, gacha: "new" },
  { key: "nw_karaoke_table1", name: "노래방 안주 테이블", cat: "floor", price: 0, w: 3, d: 2, h: 1.6, gacha: "new" },
  { key: "nw_karaoke_table2", name: "노래방 과일 테이블", cat: "floor", price: 0, w: 3, d: 2, h: 1.5, gacha: "new" },
  { key: "nw_karaoke_table3", name: "노래방 마이크 테이블", cat: "floor", price: 0, w: 3, d: 2, h: 1.05, gacha: "new" },
  { key: "nw_karaoke_purple", name: "노래방 기계 (퍼플)", cat: "floor", price: 0, w: 3, d: 1, h: 2.45, gacha: "new" },
  { key: "nw_karaoke_green", name: "노래방 기계 (그린)", cat: "floor", price: 0, w: 3, d: 1, h: 2.4, gacha: "new" },
  { key: "nw_karaoke_speaker", name: "노래방 스피커", cat: "floor", price: 0, w: 1, d: 1, h: 1.9, gacha: "new" },
  { key: "nw_princess_rug", name: "공주 카펫", cat: "rug", price: 0, w: 3, d: 2, h: 0.05, gacha: "new" },
  { key: "nw_princess_table", name: "공주 티 테이블", cat: "floor", price: 0, w: 2, d: 2, h: 1.95, gacha: "new" },
  { key: "nw_princess_sofa", name: "공주 카우치 소파", cat: "floor", price: 0, w: 2, d: 1, h: 1.35, gacha: "new" },
  { key: "nw_princess_bed", name: "왕관 캐노피 침대", cat: "floor", price: 0, w: 2, d: 3, h: 3.3, gacha: "new" },
  { key: "nw_ivory_vanity", name: "아이보리 로코코 화장대", cat: "floor", price: 0, w: 2, d: 1, h: 2.75, gacha: "new" },
  { key: "nw_jail_cage", name: "철창", cat: "floor", price: 0, w: 3, d: 3, h: 2.65, gacha: "new", cage: true },
  { key: "nw_howl_carpet", name: "하울 양탄자", cat: "rug", price: 0, w: 3, d: 3, h: 0.05, gacha: "new" },
  { key: "nw_solo_drink_table", name: "혼술상", cat: "floor", price: 0, w: 2, d: 1, h: 0.95, gacha: "new" },
  // 벽 장식: _0 = 왼쪽 벽 그림, _1 = 오른쪽 벽 그림 (public/walldeco/README.txt)
  { key: "nw_pocha_door1", name: "포차 천막문", cat: "wall", price: 0, w: 1.5, z: 0, h: 2.6, gacha: "new" },
  { key: "nw_pocha_door2", name: "포차 비 내리는 밤 천막문", cat: "wall", price: 0, w: 1.5, z: 0, h: 2.6, gacha: "new" },
  { key: "nw_pocha_door_clear", name: "포차 투명 천막문", cat: "wall", price: 0, w: 1.5, z: 0, h: 2.6, gacha: "new" },
  { key: "nw_pocha_door_rain", name: "포차 빗방울 천막문", cat: "wall", price: 0, w: 1.5, z: 0, h: 2.2, gacha: "new" },
  { key: "nw_pocha_sign", name: "롤또간집 포차 간판", cat: "wall", price: 0, w: 3, z: 2.0, h: 0.65, gacha: "new" },
  { key: "nw_pocha_lights", name: "포차 줄조명", cat: "wall", price: 0, w: 3, z: 2.2, h: 0.45, gacha: "new" },
  { key: "nw_karaoke_neon", name: "롤또간집 노래방 네온", cat: "wall", price: 0, w: 3, z: 1.6, h: 1.1, gacha: "new" },
  { key: "nw_karaoke_window", name: "노래방 야경 창문", cat: "wall", price: 0, w: 3, z: 0.6, h: 2.1, gacha: "new" },
  { key: "nw_karaoke_window_rain", name: "노래방 비 오는 창문", cat: "wall", price: 0, w: 3, z: 0.6, h: 2.0, gacha: "new" },
  { key: "nw_princess_sconce", name: "공주 벽 조명", cat: "wall", price: 0, w: 1, z: 1.4, h: 0.85, gacha: "new" },
  // ---------- 클랜원 전용 인형 (exclusive: 그 클랜원에게만 보인다 · 그림은 public/furniture/dolls/) ----------
  { key: "optaron_d", name: "옵타론 인형", cat: "floor", price: 0, exclusive: "옵타론", art: "dolls", w: 0.6, d: 0.6, h: 0.9 },
  { key: "optaron_desk_d", name: "옵타론 책상 인형", cat: "floor", price: 0, exclusive: "옵타론", art: "dolls", w: 1, d: 1, h: 0.9 },
  { key: "naeum_d", name: "나욤 인형", cat: "floor", price: 0, exclusive: "나 욤", art: "dolls", w: 0.6, d: 0.6, h: 0.9 },
  { key: "naeum_baton_d", name: "나욤 경봉 인형", cat: "floor", price: 0, exclusive: "나 욤", art: "dolls", w: 0.6, d: 0.6, h: 0.9 },
  { key: "conidong_desk_d", name: "코니똥 책상 인형", cat: "floor", price: 0, exclusive: "코니똥", art: "dolls", w: 1, d: 1, h: 0.9 },
  { key: "conidong_d", name: "코니똥 인형", cat: "floor", price: 0, exclusive: "코니똥", art: "dolls", w: 0.6, d: 0.6, h: 0.9 },
  { key: "takkoya_d", name: "타꼬야 인형", cat: "floor", price: 0, exclusive: "타꼬야", art: "dolls", w: 0.6, d: 0.6, h: 0.9 },
  { key: "takkoya_desk_d", name: "타꼬야 책상 인형", cat: "floor", price: 0, exclusive: "타꼬야", art: "dolls", w: 1, d: 1, h: 0.9 },
  { key: "icon_ghost", name: "유령", cat: "icon", price: 150, emoji: "👻" },
  { key: "icon_alien", name: "외계인", cat: "icon", price: 200, emoji: "👽" },
  { key: "icon_robot", name: "로봇", cat: "icon", price: 200, emoji: "🤖" },
  { key: "icon_unicorn", name: "유니콘", cat: "icon", price: 300, emoji: "🦄" },
  { key: "icon_dragon", name: "용", cat: "icon", price: 400, emoji: "🐲" },
];

export const CATALOG_MAP: Record<string, CatalogItem> = Object.fromEntries(CATALOG.map(i => [i.key, i]));

/** 한 번만 사면 되는 종류 (벽지/바닥/테두리/아이콘) */
export const isOnceOnly = (cat: ItemCat) => cat === "wallpaper" || cat === "flooring" || cat === "frame" || cat === "icon";
/** 방에 놓는 가구 (바닥 가구 · 러그 · 벽 장식). 문은 빼고 */
export const isFurniture = (cat: ItemCat) => cat === "floor" || cat === "rug" || cat === "wall";

// ------------------------------ 방 데이터 ------------------------------

// r: 바라보는 방향 (0 = 왼쪽 아래 · 1 = 오른쪽 아래 · 2 = 오른쪽 위(벽 쪽) · 3 = 왼쪽 위(벽 쪽)). 1 · 3은 가로/세로가 바뀐다
export type Rotation = 0 | 1 | 2 | 3;
/** to: 출구 발판일 때 이어지는 방 번호 */
export type FloorPlacement = { k: string; x: number; y: number; r: Rotation; to?: number };
export const isRotation = (v: unknown): v is Rotation => v === 0 || v === 1 || v === 2 || v === 3;
/** to: 문일 때 이어지는 방 번호 (0 = 메인 방) */
export type WallPlacement = { k: string; wall: "L" | "R"; u: number; to?: number };
export type Placement = FloorPlacement | WallPlacement;

// size: 바닥 한 변 칸 수 (넓히면 커진다). 새 공간은 벽 반대쪽(오른쪽 아래 · 왼쪽 아래)에 생겨서 기존 가구 자리는 그대로
export type RoomData = { wallpaper: string; flooring: string; items: Placement[]; size: number };

export const DEFAULT_ROOM: RoomData = {
  wallpaper: "wp_cream",
  flooring: "fl_wood",
  items: [
    { k: "window", wall: "R", u: 2 },
    { k: "bed", x: 0, y: 0, r: 1 },
    { k: "rug", x: 3, y: 3, r: 0 },
    { k: "desk", x: 6, y: 0, r: 1 },
    { k: "chair", x: 5, y: 0, r: 0 },
    { k: "plant", x: 0, y: 7, r: 0 },
  ],
  size: ROOM_SIZE,
};

export const isWallPlacement = (p: Placement): p is WallPlacement => "wall" in p;
/** 다른 방으로 가는 것: 벽에 단 문 또는 앞쪽 바닥의 출구 발판 */
export const isDoor = (p: Placement): p is Placement & { to: number } =>
  (isWallPlacement(p) ? p.k === "door" : p.k === "exitmat") && typeof p.to === "number";
/** 출구 발판은 앞쪽 바닥 끝 줄에만 (뒤쪽 두 벽은 x = 0, y = 0 쪽이라 앞쪽은 x = size-1, y = size-1 줄) */
export const onFrontEdge = (p: FloorPlacement, size: number) => p.x === size - 1 || p.y === size - 1;

/** 방이 from → to 칸으로 커질 때: 출구 발판은 앞쪽 끝 줄에만 놓을 수 있으니 새 앞쪽 끝 줄로 옮긴다.
 *  (새 공간은 앞쪽에 생기므로 옮긴 자리는 늘 비어 있다. 다른 가구는 그대로) */
export const growRoomItems = (items: Placement[], from: number, to: number): Placement[] => {
  if (!(to > from)) return items;
  return items.map(p => {
    if (isWallPlacement(p) || p.k !== "exitmat") return p;
    if (p.x === from - 1) return { ...p, x: to - 1 };
    if (p.y === from - 1) return { ...p, y: to - 1 };
    return p;
  });
};

/** 새로 만든 옆방: 기본 벽지 · 바닥에 가구 없이, 돌아가는 문만 */
export const newExtraRoom = (backTo = 0): RoomData => ({
  wallpaper: DEFAULT_ROOM.wallpaper,
  flooring: DEFAULT_ROOM.flooring,
  items: [{ k: "door", wall: "L", u: 1, to: backTo }],
  size: ROOM_SIZE,
});

/** 출구 발판 놓을 빈 자리 (앞쪽 끝 줄, 모서리에서 먼 곳부터) */
export const findExitSpot = (items: Placement[], to: number, size = ROOM_SIZE): FloorPlacement | null => {
  const cells: [number, number][] = [];
  for (let i = 0; i < size; i++) cells.push([size - 1, i], [i, size - 1]);
  const mid = (size - 1) / 2;
  cells.sort((a, b) => Math.abs(a[0] + a[1] - (size - 1) - mid) - Math.abs(b[0] + b[1] - (size - 1) - mid)); // 가운데쯤부터
  for (const [x, y] of cells) {
    const p: FloorPlacement = { k: "exitmat", x, y, r: 0, to };
    if (canPlace(items, p, -1, size)) return p;
  }
  return null;
};

/** 문 앞(벽에 붙은 바닥 칸)을 가구가 막고 있는지. 러그는 괜찮다 */
const doorBlocked = (items: Placement[], p: WallPlacement) => items.some(o => {
  if (isWallPlacement(o) || CATALOG_MAP[o.k]?.cat === "rug") return false;
  const f = footprint(o);
  // 오른쪽 벽(R)은 y = 0 줄, 왼쪽 벽(L)은 x = 0 줄이 문 앞이다
  return p.wall === "R"
    ? o.y === 0 && overlap(p.u, p.u + 1, o.x, o.x + f.w)
    : o.x === 0 && overlap(p.u, p.u + 1, o.y, o.y + f.d);
});

/** 문 놓을 빈 벽 자리. 앞이 비어 있는 곳을 먼저 찾고, 없으면 아무 빈 벽 (오른쪽 벽 → 왼쪽 벽 순서) */
export const findDoorSpot = (items: Placement[], to: number, size = ROOM_SIZE): WallPlacement | null => {
  for (const needClear of [true, false]) {
    for (const wall of ["R", "L"] as const) {
      for (let u = 0; u < size; u++) {
        const p: WallPlacement = { k: "door", wall, u, to };
        if (canPlace(items, p, -1, size) && (!needClear || !doorBlocked(items, p))) return p;
      }
    }
  }
  return null;
};

/** 바닥 가구가 차지하는 칸 (회전하면 가로/세로가 바뀜) */
export const footprint = (p: FloorPlacement) => {
  const c = CATALOG_MAP[p.k];
  const w = c?.w ?? 1, d = c?.d ?? 1;
  return p.r % 2 === 1 ? { w: d, d: w } : { w, d };
};

/** 바닥 가구가 실제로 차지하는 사각형. 칸이 1보다 작은 가구(인형 0.6 × 0.6)는 자기 칸 한가운데에 놓인다 */
export const floorBox = (p: FloorPlacement) => {
  const { w, d } = footprint(p);
  return { x0: p.x + (Math.ceil(w) - w) / 2, y0: p.y + (Math.ceil(d) - d) / 2, w, d };
};

const overlap = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** 철창 안에 넣을 수 있는 것: 인형 (인형 뽑기 인형 · 클랜원 전용 인형) */
const fitsInCage = (key: string) => { const c = CATALOG_MAP[key]; return c?.gacha === "dolls" || c?.art === "dolls"; };

/** 인형 p가 철창 cage 안에 통째로 들어가 있는지 */
export const isInsideCage = (p: Placement, cage: Placement): boolean => {
  if (isWallPlacement(p) || isWallPlacement(cage) || !CATALOG_MAP[cage.k]?.cage || !fitsInCage(p.k)) return false;
  const a = floorBox(p), b = floorBox(cage);
  return a.x0 >= b.x0 && a.y0 >= b.y0 && a.x0 + a.w <= b.x0 + b.w && a.y0 + a.d <= b.y0 + b.d;
};

/** index번 가구를 to 자리로 옮긴 결과. 철창을 옮기면 안에 있는 인형도 같이 옮긴다 */
export const moveItem = (items: Placement[], index: number, to: Placement, size = ROOM_SIZE): { items: Placement[]; ok: boolean } => {
  const from = items[index];
  const next = items.slice();
  next[index] = to;
  const moved = [index];
  if (!isWallPlacement(from) && !isWallPlacement(to) && CATALOG_MAP[from.k]?.cage) {
    items.forEach((o, i) => {
      if (i === index || isWallPlacement(o) || !isInsideCage(o, from)) return;
      next[i] = { ...o, x: o.x + to.x - from.x, y: o.y + to.y - from.y };
      moved.push(i);
    });
  }
  return { items: next, ok: moved.every(i => canPlace(next, next[i], i, size)) };
};

/** 이 자리에 놓을 수 있는지 (ignore = 지금 옮기는 가구의 번호, size = 방 한 변 칸 수) */
export const canPlace = (items: Placement[], p: Placement, ignore = -1, size = ROOM_SIZE): boolean => {
  const c = CATALOG_MAP[p.k];
  if (!c) return false;
  if (isWallPlacement(p)) {
    const w = c.w ?? 1;
    if (p.u < 0 || p.u + w > size) return false;
    return items.every((o, i) => {
      if (i === ignore || !isWallPlacement(o) || o.wall !== p.wall) return true;
      return !overlap(p.u, p.u + w, o.u, o.u + (CATALOG_MAP[o.k]?.w ?? 1));
    });
  }
  const { w, d } = footprint(p);
  if (p.x < 0 || p.y < 0 || p.x + w > size || p.y + d > size) return false;
  if (p.k === "exitmat" && !onFrontEdge(p, size)) return false; // 출구 발판은 앞쪽 끝 줄에만
  const b = floorBox(p);
  return items.every((o, i) => {
    if (i === ignore || isWallPlacement(o)) return true;
    // 러그끼리, 가구끼리만 겹치면 안 됨 (러그 위에는 가구를 놓을 수 있다)
    if ((CATALOG_MAP[o.k]?.cat === "rug") !== (c.cat === "rug")) return true;
    if (isInsideCage(p, o) || isInsideCage(o, p)) return true; // 철창 안의 인형
    const f = floorBox(o);
    return !(overlap(b.x0, b.x0 + w, f.x0, f.x0 + f.w) && overlap(b.y0, b.y0 + d, f.y0, f.y0 + f.d));
  });
};

/** 비어 있는 첫 자리 찾기 (새 가구 놓을 때) */
export const findFreeSpot = (items: Placement[], key: string, size = ROOM_SIZE): Placement | null => {
  const c = CATALOG_MAP[key];
  if (!c) return null;
  if (c.cat === "wall" || c.cat === "door") {
    for (const wall of ["R", "L"] as const) {
      for (let u = 0; u < size; u++) {
        const p: WallPlacement = { k: key, wall, u };
        if (canPlace(items, p, -1, size)) return p;
      }
    }
    return null;
  }
  for (const r of [0, 1] as const) {
    for (let s = 0; s < size * 2; s++) {
      for (let x = 0; x <= s; x++) {
        const p: FloorPlacement = { k: key, x, y: s - x, r };
        if (canPlace(items, p, -1, size)) return p;
      }
    }
  }
  return null;
};

/** 가챠 뽑기에서만 나오는 가구인지 */
export const isGachaItem = (key: string) => !!CATALOG_MAP[key]?.gacha;

/** 인형 뽑기 인형인지 (가챠 가구지만 포인트로도 살 수 있다) */
export const isDoll = (item: CatalogItem | undefined) => item?.gacha === "dolls";

/** 가챠 뽑기 하나에서 나올 수 있는 가구 목록 */
/** 가구 뽑기 한 번에 나올 수 있는 가구 목록. 묶음 하나(문자열) 또는 여러 묶음(배열) */
export const gachaFurniture = (box: string | readonly string[]) => {
  const sets: readonly string[] = typeof box === "string" ? [box] : box;
  return CATALOG.filter(c => !!c.gacha && sets.includes(c.gacha));
};

/** 가구 PNG 주소. 가챠 가구는 public/furniture/{gacha}/ 폴더에 있다. n = 방향(0 ~ 3) */
export const furnitureImagePath = (key: string, n: number) => {
  const dir = CATALOG_MAP[key]?.art ?? CATALOG_MAP[key]?.gacha;
  return `/furniture/${dir ? `${dir}/` : ""}${key}_${n}.png`;
};

/** 지금 살 때 내는 가격 (무료 기간이면 0). 가구는 종류 상관없이 추가 1개에 EXTRA_FURNITURE_PRICE.
 *  벽지 · 바닥 · 테두리 · 아이콘은 price (기본 제공은 0이라 살 수 없음), 문은 0. 가챠 가구는 0 (살 수 없음), 인형만 DOLL_PRICE */
export const priceOf = (item: CatalogItem) => {
  if (item.exclusive) return 0; // 클랜원 전용 가구는 살 수 없다 (보이기만 함)
  if (item.gacha) return isDoll(item) ? DOLL_PRICE : 0;
  if (FREE_FOR_NOW) return 0;
  if (isFurniture(item.cat)) return EXTRA_FURNITURE_PRICE;
  if (item.cat === "door") return 0;
  return item.price;
};

/** 더 살 수 있는지: 한 번만 사는 종류는 1개, 가구는 무료 2개 포함 MAX_COPIES개까지 */
export const canBuyMore = (owned: Record<string, number>, key: string) => {
  const c = CATALOG_MAP[key];
  if (!c || c.cat === "door" || c.exclusive || (c.gacha && !isDoll(c))) return false; // 가챠 가구는 가챠샵에서만 (인형은 포인트로도 살 수 있음)
  return availableCount(owned, key) < (isOnceOnly(c.cat) ? 1 : MAX_COPIES);
};

/** 기본 제공 포함, 가진 개수. 무료 기간엔 가구는 MAX_COPIES개, 나머지는 1개씩 다 가진 것으로 본다
 *  기본 제공: 가구는 종류마다 FREE_FURNITURE_COPIES개, 가격 0인 벽지 · 바닥 · 테두리 · 아이콘은 1개 */
export const availableCount = (owned: Record<string, number>, key: string) => {
  const c = CATALOG_MAP[key];
  if (!c || c.cat === "door") return 0; // 문은 상점 물건이 아니다 (validateRoom에서 따로 검사)
  if (c.gacha || c.exclusive) return owned[key] ?? 0; // 클랜원 전용 가구는 loadOwned가 그 클랜원에게만 1개 넣어 준다 // 가챠 가구: 무료 개수 없이 뽑은 만큼만 (무료 기간에도)
  if (FREE_FOR_NOW) return isOnceOnly(c.cat) ? 1 : MAX_COPIES;
  const basic = isFurniture(c.cat) ? FREE_FURNITURE_COPIES : c.price === 0 ? 1 : 0;
  return basic + (owned[key] ?? 0);
};

/** 저장 전 검사: 잘못됐으면 오류 문장, 괜찮으면 정리된 방 데이터
 *  size 는 서버(DB)에 저장된 방 크기 — 화면이 보낸 값은 믿지 않는다
 *  used: 여러 방을 한 번에 검사할 때 방들끼리 나눠 쓰는 가구 개수 (같은 객체를 넘기면 이어서 센다)
 *  index / roomCount: 이 방 번호와 전체 방 개수 (문이 갈 수 있는 방 확인용) */
export const validateRoom = (
  raw: unknown, owned: Record<string, number>, size = ROOM_SIZE,
  opts: { used?: Record<string, number>; index?: number; roomCount?: number } = {},
): { room: RoomData } | { error: string } => {
  if (!raw || typeof raw !== "object") return { error: "잘못된 방 데이터" };
  const index = opts.index ?? 0, roomCount = opts.roomCount ?? 1;
  const label = roomCount > 1 ? `방 ${index + 1}: ` : "";
  const r = raw as Record<string, unknown>;
  const wallpaper = String(r.wallpaper ?? "");
  const flooring = String(r.flooring ?? "");
  if (CATALOG_MAP[wallpaper]?.cat !== "wallpaper" || availableCount(owned, wallpaper) < 1) return { error: `${label}갖고 있지 않은 벽지예요.` };
  if (CATALOG_MAP[flooring]?.cat !== "flooring" || availableCount(owned, flooring) < 1) return { error: `${label}갖고 있지 않은 바닥이에요.` };
  if (!Array.isArray(r.items) || r.items.length > MAX_ROOM_ITEMS) return { error: `${label}가구는 방마다 ${MAX_ROOM_ITEMS}개까지 놓을 수 있어요.` };

  const items: Placement[] = [];
  const used = opts.used ?? {};
  const doorTo = new Set<number>();
  for (const it of r.items as unknown[]) {
    if (!it || typeof it !== "object") return { error: "잘못된 가구 데이터" };
    const o = it as Record<string, unknown>;
    const k = String(o.k ?? "");
    const c = CATALOG_MAP[k];
    if (!c || (c.cat !== "floor" && c.cat !== "rug" && c.cat !== "wall" && c.cat !== "door")) return { error: "없는 가구예요." };
    let p: Placement;
    if (c.cat === "door") {
      // 문 · 출구 발판: 다른 방으로만, 같은 방으로 가는 건 (문이든 발판이든) 하나만
      const to = o.to;
      if (!Number.isInteger(to) || (to as number) < 0 || (to as number) >= roomCount || to === index) return { error: `${label}없는 방으로 가는 문이에요.` };
      if (doorTo.has(to as number)) return { error: `${label}방 ${(to as number) + 1}(으)로 가는 문이 2개예요.` };
      doorTo.add(to as number);
      if (k === "door") {
        if ((o.wall !== "L" && o.wall !== "R") || !Number.isInteger(o.u)) return { error: "잘못된 문 위치" };
        p = { k, wall: o.wall, u: o.u as number, to: to as number };
      } else {
        if (!Number.isInteger(o.x) || !Number.isInteger(o.y) || !isRotation(o.r)) return { error: "잘못된 출구 발판 위치" };
        p = { k, x: o.x as number, y: o.y as number, r: o.r, to: to as number };
      }
    } else {
      used[k] = (used[k] ?? 0) + 1;
      if (used[k] > availableCount(owned, k)) return { error: `${c.name}을(를) 가진 것보다 많이 놓았어요.${roomCount > 1 ? " (모든 방 합계)" : ""}` };
      if (c.cat === "wall") {
        if ((o.wall !== "L" && o.wall !== "R") || !Number.isInteger(o.u)) return { error: "잘못된 벽 장식 위치" };
        p = { k, wall: o.wall, u: o.u as number };
      } else {
        if (!Number.isInteger(o.x) || !Number.isInteger(o.y) || !isRotation(o.r)) return { error: "잘못된 가구 위치" };
        p = { k, x: o.x as number, y: o.y as number, r: o.r };
      }
    }
    if (!canPlace(items, p, -1, size)) return { error: `${label}${c.name} 자리가 겹치거나 방 밖이에요.` };
    items.push(p);
  }
  return { room: { wallpaper, flooring, items, size } };
};

/** DB에서 읽은 JSON → 방 데이터 (깨졌으면 기본 방) */
export const parseRoom = (wallpaper: string | null, flooring: string | null, itemsJson: string | null, size?: unknown): RoomData => {
  try {
    const items = itemsJson ? (JSON.parse(itemsJson) as Placement[]) : DEFAULT_ROOM.items;
    const raw = size === null || size === undefined ? ROOM_SIZE : Number(size);
    const finalSize = clampRoomSize(raw);
    const list = Array.isArray(items) ? items.filter(i => CATALOG_MAP[i?.k]) : [];
    return {
      wallpaper: CATALOG_MAP[wallpaper ?? ""]?.cat === "wallpaper" ? wallpaper! : DEFAULT_ROOM.wallpaper,
      flooring: CATALOG_MAP[flooring ?? ""]?.cat === "flooring" ? flooring! : DEFAULT_ROOM.flooring,
      // 예전 기본 크기(8 · 9칸)로 저장된 방은 새 기본 크기로 읽는다 → 출구 발판도 새 앞쪽 끝 줄로
      items: Number.isInteger(raw) && raw >= 1 && raw < finalSize ? growRoomItems(list, raw, finalSize) : list,
      size: finalSize,
    };
  } catch {
    return { ...DEFAULT_ROOM, size: clampRoomSize(Number(size)) };
  }
};

/** DB의 extra_rooms JSON → 옆방 목록 (방 번호 1부터). 깨진 방은 빈 옆방으로 */
export const parseExtraRooms = (json: string | null): RoomData[] => {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, MAX_ROOMS - 1).map((r: Record<string, unknown> | null) =>
      r && typeof r === "object"
        ? parseRoom(String(r.wallpaper ?? ""), String(r.flooring ?? ""), JSON.stringify(r.items ?? []), r.size)
        : newExtraRoom());
  } catch {
    return [];
  }
};
