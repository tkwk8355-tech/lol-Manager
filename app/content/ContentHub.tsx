"use client";

// =============================================================
// 콘텐츠: 클랜원끼리 즐기는 미니게임 카드 그리드.
// - 카드마다 아이콘 · 이름 · 설명 · 플레이 버튼. 랭킹이 있는 게임은 TOP 3를 보여준다.
// - 위쪽 메뉴 '콘텐츠' 드롭다운에서 고르는 두 화면: /content/ranked(순위 게임) · /content/together(같이 하기).
//   /content 는 순위 게임 화면과 같다. (화면 안 탭은 없앴다 — 드롭다운으로만 고른다) 꾸미기(방꾸미기)는 같이 하기 아래에 있고, 드롭다운에서 바로 갈 수도 있다.
// - 묶음(group): 랭킹 게임 / 같이 하기 / 꾸미기. 경품뽑기 · 가챠샵(shop)은 목록에 안 보이고,
//   제목 줄 '내 포인트' 오른쪽 카트 버튼을 누르면 뜨는 창에서 고른다.
//   기록 게임은 이번 주(월요일 0시 초기화 · 1~3등 주간 보상), 오목 · 장기는 전체 승률.
// - 새 게임을 만들면 app/content/<이름>/page.tsx를 추가하고 GAMES에 한 줄 넣으면 된다.
//   랭킹이 있으면 rank에 API 주소와 점수 표시 방법을 넣는다.
// =============================================================

import Link from "next/link";
import { useEffect, useState } from "react";
import ProfileName from "../components/ProfileName";
import RoomVisitModal from "../components/room/RoomVisitModal";
import PatchNotesModal from "../components/PatchNotesModal";
import { useIsDesktop } from "../components/minigame/DesktopOnly";
import notice from "../components/minigame/DesktopOnly.module.css";
import styles from "./content.module.css";
import { SPOT_ENABLED } from "@/lib/spotShared";

type RankRow = { userId: number; nickname: string; score?: number; timeMs?: number; winRate?: number; wins?: number; losses?: number };

type Game = {
  href: string;
  title: string;
  desc: string;
  icon: keyof typeof ICONS;
  color: string; // 카드 강조색
  tags: string[];
  pcOnly?: boolean;
  rank?: { api: string; format: (r: RankRow) => string; period?: "week" | "all" }; // 기본은 이번 주
  hidden?: boolean; // 보류 중인 게임은 목록에서 숨긴다
  visit?: boolean; // 플레이 옆에 '놀러가기'(다른 사람 방 구경) 버튼 — 방꾸미기
  soon?: boolean; // 만드는 중인 게임: 카드는 보이지만 들어갈 수 없고 '패치 예정'으로 표시
  group: "ranked" | "together" | "decorate" | "shop";
};

const fmtTime = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(2).padStart(5, "0");
  return `${m}:${s}`;
};

const GAMES: Game[] = [
  {
    href: "/content/aim", group: "ranked", title: "에임 연습", icon: "target", color: "#ff7a6b", pcOnly: true,
    desc: "30초 동안 과녁 맞히기 · 정중앙 보너스", tags: ["혼자", "30초", "PC"],
    rank: { api: "/api/minigame/aim", format: r => `${(r.score ?? 0).toLocaleString()}점` },
  },
  {
    href: "/content/tetris", group: "ranked", title: "테트리스 40줄", icon: "blocks", color: "#b18cff", pcOnly: true,
    desc: "40줄을 누가 제일 빨리 지우나", tags: ["혼자", "스프린트", "PC"],
    rank: { api: "/api/minigame/tetris", format: r => fmtTime(r.timeMs ?? 0) },
  },
  {
    href: "/content/apple", group: "ranked", title: "사과게임", icon: "apple", color: "#5fd38d",
    desc: "합이 10이 되게 사과 묶기 · 2분", tags: ["혼자", "2분", "폰 가능"],
    rank: { api: "/api/minigame/apple", format: r => `${(r.score ?? 0).toLocaleString()}개` },
  },
  {
    href: "/content/bamboo", group: "ranked", title: "죽림고수", icon: "arrows", color: "#a3d65c",
    desc: "대나무숲에서 쏟아지는 화살 피하며 오래 버티기", tags: ["혼자", "생존", "폰 가능"],
    rank: { api: "/api/minigame/bamboo", format: r => `${((r.timeMs ?? 0) / 1000).toFixed(2)}초` },
  },
  {
    href: "/content/memory", group: "ranked", title: "카드 짝 맞추기", icon: "cards", color: "#c8aa6e",
    desc: "챔피언 카드 12쌍 빨리 맞추기", tags: ["혼자", "스피드", "폰 가능"],
    rank: { api: "/api/minigame/memory", format: r => fmtTime(r.timeMs ?? 0) },
  },
  {
    href: "/content/sichuan", group: "ranked", title: "사천성", icon: "tiles", color: "#7fd8a3",
    desc: "1단계부터 8단계까지 가장 빨리 깨기", tags: ["혼자", "8단계", "폰 가능"],
    rank: { api: "/api/minigame/sichuan", format: r => fmtTime(r.timeMs ?? 0) },
  },
  {
    href: "/content/crossy", group: "ranked", title: "길건너기", icon: "road", color: "#ffb84d",
    desc: "차 · 기차 피하고 통나무 타며 가장 멀리 가기", tags: ["혼자", "거리", "폰 가능"],
    rank: { api: "/api/minigame/crossy", format: r => `${(r.score ?? 0).toLocaleString()}칸` },
  },
  {
    href: "/content/suika", group: "ranked", title: "수박게임", icon: "melon", color: "#4fc26a",
    desc: "같은 과일 합쳐서 수박까지 · 누적 점수", tags: ["혼자", "점수", "폰 가능"],
    rank: { api: "/api/minigame/suika", format: r => `${(r.score ?? 0).toLocaleString()}점` },
  },
  {
    href: "/content/blockblast", group: "ranked", title: "블록블라스트", icon: "blast", color: "#6b8cff",
    desc: "8×8 판에 블록 놓고 줄 지우기 · 콤보 · 퍼펙트", tags: ["혼자", "점수", "폰 가능"],
    rank: { api: "/api/minigame/blockblast", format: r => `${(r.score ?? 0).toLocaleString()}점` },
  },
  {
    href: "/content/minesweeper", group: "ranked", title: "지뢰찾기", icon: "mine", color: "#4dd0e1",
    desc: "중급 16×16 · 지뢰 40개 가장 빨리 다 찾기", tags: ["혼자", "스피드", "폰 가능"],
    rank: { api: "/api/minigame/minesweeper", format: r => fmtTime(r.timeMs ?? 0) },
  },
  {
    // 공개 전(SPOT_ENABLED = false)에는 카드만 보이고 '패치 예정'으로 막는다
    href: "/content/spot", group: "ranked", title: "틀린그림 찾기", soon: !SPOT_ENABLED, icon: "magnifier", color: "#ffd666",
    desc: "그림 3장 · 다른 곳 빨리 찾기 · 헛클릭 5번이면 사망", tags: SPOT_ENABLED ? ["혼자", "스피드", "폰 가능"] : ["혼자", "스피드", "패치 예정"],
    rank: SPOT_ENABLED ? { api: "/api/minigame/spot", format: r => fmtTime(r.timeMs ?? 0) } : undefined,
  },
  {
    href: "/content/defense", group: "ranked", title: "협곡 수비대", icon: "shield", color: "#f5b53a", soon: true,
    desc: "챔피언 랜덤 소환 · 3마리 합성 · 50라운드 웨이브 디펜스", tags: ["혼자", "디펜스", "패치 예정"],
  },
  {
    href: "/content/omok", group: "together", title: "오목", icon: "stones", color: "#e0a94a",
    desc: "1대1 오목 · 쌍삼 금지 · 한 수 30초 · 포인트 걸기 · 승률 순위", tags: ["1대1", "판돈", "폰 가능"],
    rank: { api: "/api/minigame/omok", period: "all", format: r => `${r.winRate ?? 0}% (${r.wins ?? 0}승 ${r.losses ?? 0}패)` },
  },
  {
    href: "/content/janggi", group: "together", title: "장기", icon: "janggi", color: "#d4553f",
    desc: "1대1 장기 · 상차림 고르기 · 한 수 60초 · 포인트 걸기 · 승률 순위", tags: ["1대1", "판돈", "폰 가능"],
    rank: { api: "/api/minigame/janggi", period: "all", format: r => `${r.winRate ?? 0}% (${r.wins ?? 0}승 ${r.losses ?? 0}패)` },
  },
  {
    href: "/content/liar", group: "together", title: "라이어 게임", icon: "liar", color: "#a993ff",
    desc: "라이어 1명만 제시어를 몰라요 · 힌트 한마디씩 → 투표", tags: ["3~8명", "채팅", "폰 가능"],
  },
  {
    href: "/content/wordchain", group: "together", title: "끝말잇기", icon: "wordchain", color: "#2fbfa9",
    desc: "끝 글자로 이어 말하기 · 시간 안에 못 하면 탈락 · 정한 승수 먼저 채우면 우승", tags: ["2~6명", "채팅", "폰 가능"],
  },
  {
    href: "/content/gostop", group: "together", title: "고스톱", icon: "hwatu", color: "#e2453a",
    desc: "클랜원과 1대1 맞고 · 점당 0.5P · 컴퓨터 연습도 가능", tags: ["1대1", "점당 0.5P", "폰 가능"],
  },
  {
    href: "/content/boardgame", group: "together", title: "보드게임", icon: "boardgame", color: "#e5b22b",
    desc: "방 만들 때 게임 고르기 · 스플렌더 (보석 모아 15점 먼저!) · 정글 포커 (몬스터 카드 블러핑) · 도둑 잡기 (야시장 추리) · 지구 한 바퀴 (나라 사기)", tags: ["2~6명", "스플렌더", "정글 포커", "도둑 잡기", "지구 한 바퀴", "폰 가능"],
  },
  {
    href: "/content/room", group: "decorate", title: "방꾸미기", icon: "sofa", color: "#ff8fc0", visit: true,
    desc: "포인트로 가구 · 프로필 아이콘 · 테두리 사서 내 방 꾸미기", tags: ["포인트", "폰 가능"],
  },
  {
    href: "/content/lottery", group: "shop", title: "경품뽑기", icon: "ticket", color: "#ff6b7d",
    desc: "400칸 중 한 칸 · 1등 배민쿠폰 3만원", tags: ["100P", "폰 가능"],
  },
  {
    href: "/content/gacha", group: "shop", title: "가챠샵", icon: "capsule", color: "#b48cf2",
    desc: "가챠 쿠폰으로 가구 · 콜라보 · LCK 가구 · 인형 뽑기", tags: ["쿠폰 1장", "가챠권 구매", "폰 가능"],
  },
];

// 선 아이콘 (24 × 24)
const ICONS = {
  target: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>,
  blocks: <><rect x="3" y="12" width="6" height="6" rx="1" /><rect x="9" y="12" width="6" height="6" rx="1" /><rect x="15" y="12" width="6" height="6" rx="1" /><rect x="9" y="6" width="6" height="6" rx="1" /></>,
  apple: <><path d="M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z" /><path d="M10 2c1 .5 2 2 2 5" /></>,
  arrows: <><path d="M4 20 15 9" /><path d="m15 9 1-4 4-1-1 4z" /><path d="M4 20l1.5-3.5M4 20l3.5-1.5" /><path d="M10 21 21 10" opacity=".45" /></>,
  stones: <><path d="M3 8h18M3 16h18M8 3v18M16 3v18" opacity=".45" /><circle cx="8" cy="8" r="3.2" fill="currentColor" /><circle cx="16" cy="16" r="3.2" /></>,
  janggi: <><path d="M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8z" /><path d="M8.5 9h7M12 7v10M9 13l3-2.5 3 2.5" /></>,
  liar: <><path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 3.5V16H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" /><path d="M10 9.2a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6.9v.3" /><circle cx="12" cy="13.6" r=".4" fill="currentColor" /></>,
  hwatu: <><rect x="4" y="3" width="11" height="17" rx="1.6" transform="rotate(-8 9.5 11.5)" /><rect x="9.5" y="4" width="11" height="17" rx="1.6" /><circle cx="15" cy="10" r="2.6" /><path d="M11.5 17.5c1.5-1.6 3.5-2.2 7-1.5" /></>,
  cards: <><rect x="2.5" y="5" width="11" height="15" rx="2" transform="rotate(-10 8 12.5)" /><rect x="10.5" y="4" width="11" height="15" rx="2" transform="rotate(8 16 11.5)" /><path d="m16 9.5 1.6 2-1.6 2-1.6-2z" /></>,
  tiles: <><rect x="3" y="3" width="8" height="10" rx="1.5" /><rect x="13" y="11" width="8" height="10" rx="1.5" /><path d="M7 13v4h10" strokeDasharray="2 2" /></>,
  road: <><path d="M5 21 9 3M19 21 15 3" /><path d="M12 5v2M12 11v2M12 17v2" /></>,
  blast: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><path d="M15 15l4 4M19 15l-4 4" /></>,
  wordchain: <><rect x="2.5" y="7" width="8" height="10" rx="2" /><rect x="13.5" y="7" width="8" height="10" rx="2" /><path d="M10.5 12h3" /><path d="M5 10.5h3M5 13.5h2M16 10.5h3M16 13.5h2" /></>,
  melon: <><path d="M3 9a9 9 0 0 0 18 0z" /><path d="M5.5 9a6.5 6.5 0 0 0 13 0" /><circle cx="9" cy="12" r=".6" fill="currentColor" /><circle cx="12" cy="13.5" r=".6" fill="currentColor" /><circle cx="15" cy="12" r=".6" fill="currentColor" /></>,
  mine: <><circle cx="12" cy="12" r="6" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" /><circle cx="10" cy="10" r="1.2" fill="currentColor" /></>,
  magnifier: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /><path d="M8 10.5h5" /></>,
  capsule: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><circle cx="12" cy="12" r="2.5" /></>,
  ticket: <><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" /><path d="M14 6v12" strokeDasharray="2 2" /></>,
  boardgame: <><path d="M7 3h10l4.5 6L12 21.5 2.5 9z" /><path d="M2.5 9h19M7 3l5 6 5-6M12 9v12.5" opacity=".55" /></>,
  shield: <><path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z" /><path d="M12 7v10M8.5 10.5 12 7l3.5 3.5" /></>,
  sofa: <><path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3" /><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z" /><path d="M4 18v2M20 18v2" /></>,
};

const Svg = ({ children, size = 22 }: { children: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
const Crown = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><path d="M11.56 3.27a.5.5 0 0 1 .88 0l2.95 5.6a1 1 0 0 0 1.52.3l4.27-3.67a.5.5 0 0 1 .8.52l-2.83 10.25a1 1 0 0 1-.96.73H5.81a1 1 0 0 1-.96-.73L2.02 6.02a.5.5 0 0 1 .8-.52l4.27 3.67a1 1 0 0 0 1.52-.3z" /><path d="M5 21h14" /></Svg>
);

type RankState = { rows: RankRow[]; period: "week" | "all" } | null | "error";

// 랭킹 API는 1인 최고 기록 순으로 돌려준다. 기록 게임은 이번 주만(월요일 0시 초기화), 오목 · 장기는 전체.
const loadTop3 = async (api: string, period: "week" | "all"): Promise<RankState> => {
  const res = await fetch(`${api}?period=${period}`).catch(() => null);
  if (!res?.ok) return "error";
  const rows: RankRow[] = ((await res.json()).ranking ?? []).slice(0, 3);
  return { rows, period };
};

function GameCard({ game }: { game: Game }) {
  const [rank, setRank] = useState<RankState>(null);
  const [showVisit, setShowVisit] = useState(false);
  useEffect(() => {
    if (!game.rank) return;
    let alive = true;
    loadTop3(game.rank.api, game.rank.period ?? "week").then(r => { if (alive) setRank(r); });
    return () => { alive = false; };
  }, [game.rank]);

  const playBtn = game.soon ? (
    <span className={`${styles.play} ${styles.soonBtn}`} aria-disabled>패치 예정</span>
  ) : (
    <Link href={game.href} className={styles.play}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M6 3 20 12 6 21Z" /></svg>
      플레이
    </Link>
  );

  return (
    <article className={`${styles.card} ${game.rank ? "" : styles.compact} ${game.soon ? styles.soon : ""}`} style={{ ["--c" as string]: game.color }}>
      <div className={styles.head}>
        {game.soon ? (
          <span className={styles.icon} aria-hidden><Svg size={24}>{ICONS[game.icon]}</Svg></span>
        ) : (
          <Link href={game.href} className={styles.icon} aria-hidden tabIndex={-1}><Svg size={24}>{ICONS[game.icon]}</Svg></Link>
        )}
        <div className={styles.titleBox}>
          {game.soon ? (
            <span className={styles.title}>{game.title}</span>
          ) : (
            <Link href={game.href} className={styles.title}>
              {game.title}
              <svg className={styles.chev} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6" /></svg>
            </Link>
          )}
          <p className={styles.desc}>{game.desc}</p>
        </div>
        {game.rank && playBtn}
      </div>

      {game.rank ? (
        <div className={styles.rank}>
          <div className={styles.rankLabel}>
            <Crown /> TOP 3 <span>{game.rank.period === "all" ? "· 전체 승률" : "· 이번 주"}</span>
          </div>
          {rank === null && [0, 1, 2].map(i => <div key={i} className={`${styles.row} ${styles.skeleton}`} />)}
          {rank === "error" && <p className={styles.none}>랭킹을 불러오지 못했어요.</p>}
          {rank && rank !== "error" && rank.rows.length === 0 && <p className={styles.none}>{rank.period === "week" ? "이번 주 기록이 아직 없어요. 1등 하면 50P!" : "아직 기록이 없어요. 첫 1등이 되어 보세요!"}</p>}
          {rank && rank !== "error" && rank.rows.map((r, i) => (
            <div key={r.userId} className={`${styles.row} ${styles[`r${i + 1}`]}`}>
              <span className={styles.medal}><Crown size={15} /></span>
              <span className={styles.name}><ProfileName userId={r.userId} nickname={r.nickname} size={22} /></span>
              <b className={styles.score}>{game.rank!.format(r)}</b>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.foot}>
          <div className={styles.tags}>{game.tags.map(t => <span key={t}>{t}</span>)}</div>
          <div className={styles.btns}>
            {playBtn}
            {game.visit && (
              <button type="button" className={styles.visit} onClick={() => setShowVisit(true)} title="다른 클랜원 방 구경하기">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M3 10.5 12 3l9 7.5" /><path d="M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9" />
                </svg>
                놀러가기
              </button>
            )}
          </div>
        </div>
      )}
      {showVisit && <RoomVisitModal onClose={() => setShowVisit(false)} />}
    </article>
  );
}

/** 카트 버튼으로 여는 상점 창: 경품뽑기 · 가챠샵 중 골라서 들어간다 */
function ShopModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const items = GAMES.filter(g => g.group === "shop" && !g.hidden);
  return (
    <div className={styles.shopOverlay} onClick={onClose} role="presentation">
      <div className={styles.shopModal} role="dialog" aria-modal="true" aria-labelledby="shop-title" onClick={e => e.stopPropagation()}>
        <div className={styles.shopHead}>
          <h3 id="shop-title">🛒 상점</h3>
          <button type="button" className={styles.shopX} onClick={onClose} aria-label="닫기">×</button>
        </div>
        <p className={styles.shopSub}>포인트 · 쿠폰을 쓰는 곳이에요. 들어갈 곳을 골라 주세요.</p>
        <div className={styles.shopList}>
          {items.map(g => (
            <Link key={g.href} href={g.href} className={styles.shopItem} style={{ ["--c" as string]: g.color }}>
              <span className={styles.icon}><Svg size={26}>{ICONS[g.icon]}</Svg></span>
              <span className={styles.shopText}>
                <b>{g.title}</b>
                <small>{g.desc}</small>
                <span className={styles.tags}>{g.tags.map(t => <span key={t}>{t}</span>)}</span>
              </span>
              <svg className={styles.shopGo} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6" /></svg>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 지금 접속자 수 — 위쪽 알림 띠와 같은 /api/minigame/live 를 10초마다 불러 online 값을 쓴다 (DB 안 씀) */
const useOnlineCount = () => {
  const [online, setOnline] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      const j = await fetch("/api/minigame/live", { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (alive && typeof j?.online === "number") setOnline(j.online);
    };
    load();
    const t = setInterval(load, 10_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return online;
};

/** 내 포인트 (방꾸미기와 같은 /api/room 값). undefined = 불러오는 중, null = 클랜원 명단과 연동 안 됨 */
const useMyPoints = () => {
  const [points, setPoints] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/room").then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive) setPoints(j ? (j.points ?? null) : null); }).catch(() => { if (alive) setPoints(null); });
    load();
    window.addEventListener("profile-updated", load); // 방꾸미기에서 물건을 사면 다시 불러온다
    return () => { alive = false; window.removeEventListener("profile-updated", load); };
  }, []);
  return points;
};

export type ContentTab = "ranked" | "together";

export default function ContentHub({ tab }: { tab: ContentTab }) {
  const desktop = useIsDesktop();
  const points = useMyPoints();
  const online = useOnlineCount();
  const [shopOpen, setShopOpen] = useState(false);
  return (
    <div>
      <PatchNotesModal />
      <div className="ui-page-head">
        <div className={styles.titleRow}>
          <h2>또락실</h2>
          {online !== null && (
            <span className={styles.online} title="지금 사이트를 보고 있는 클랜원 (30초 안에 접속)">
              <i aria-hidden="true" /><span>지금 <b>{online}</b>명 접속 중</span>
            </span>
          )}
        </div>
        <div className={styles.headRight}>
          <Link href="/content/room" className={styles.points} title="방꾸미기에서 포인트 쓰기">
            <span className={styles.pointsLabel}>내 포인트</span>
            <b>{points === undefined ? "…" : points === null ? "연동 안 됨" : `💰 ${points.toLocaleString()}P`}</b>
          </Link>
          <button type="button" className={styles.cart} onClick={() => setShopOpen(true)} title="경품뽑기 · 가챠샵" aria-label="상점 열기 (경품뽑기 · 가챠샵)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" />
              <path d="M2.5 3.5h2.6l2.3 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1l1.7-6.8H6.2" />
            </svg>
            <span>상점</span>
          </button>
        </div>
      </div>
      {desktop === false && (
        <div className={notice.banner}>🖥️ 에임 연습 · 테트리스는 키보드·마우스가 필요해서 PC에서만 할 수 있어요. 사과게임 · 죽림고수 · 카드 짝 맞추기 · 사천성 · 길건너기 · 수박게임 · 블록블라스트 · 경품뽑기 · 오목 · 장기 · 라이어 게임 · 끝말잇기 · 고스톱 · 보드게임 · 방꾸미기는 폰에서도 돼요!</div>
      )}
      {tab === "ranked" ? (
        <section className={`${styles.grid} ${styles.ranked}`}>
          {GAMES.filter(g => g.group === "ranked" && !g.hidden).map(g => <GameCard key={g.href} game={g} />)}
        </section>
      ) : (
        <>
          <section className={`${styles.grid} ${styles.others}`}>
            {GAMES.filter(g => g.group === "together" && !g.hidden).map(g => <GameCard key={g.href} game={g} />)}
          </section>
          <h3 className={styles.section}>🛋️ 꾸미기</h3>
          <section className={`${styles.grid} ${styles.others}`}>
            {GAMES.filter(g => g.group === "decorate" && !g.hidden).map(g => <GameCard key={g.href} game={g} />)}
          </section>
        </>
      )}
      {shopOpen && <ShopModal onClose={() => setShopOpen(false)} />}
    </div>
  );
}
