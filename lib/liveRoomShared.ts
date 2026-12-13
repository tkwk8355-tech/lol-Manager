// 상단 알림 띠(대기 중인 같이 하기 게임 방)에서 서버 · 화면이 함께 쓰는 타입
export type LiveGame = "omok" | "janggi" | "liar" | "gostop" | "wordchain" | "boardgame";

export type LiveRoom = {
  key: string; // 게임-방번호
  game: LiveGame;
  href: string;
  name: string;
  host: string;
  count: number;
  max: number;
  bet?: number; // 오목 · 장기 판돈
};

export const LIVE_GAME_LABEL: Record<LiveGame, { icon: string; label: string }> = {
  omok: { icon: "⚫", label: "오목" },
  janggi: { icon: "🐘", label: "장기" },
  liar: { icon: "🤥", label: "라이어 게임" },
  gostop: { icon: "🎴", label: "고스톱" },
  wordchain: { icon: "🔤", label: "끝말잇기" },
  boardgame: { icon: "🎲", label: "보드게임" },
};
