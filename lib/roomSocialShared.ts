// =============================================================
// 방꾸미기 > 좋아요 · 방명록 규칙과 타입 (화면과 서버가 같이 사용)
// =============================================================

/** 방명록 한마디 최대 글자 수 */
export const GUESTBOOK_MAX_LEN = 100;
/** 방명록 한 번에 보여주는 개수 (더 보기) */
export const GUESTBOOK_PAGE = 10;
/** 한마디를 남긴 뒤 다시 남길 수 있을 때까지 (초). 어느 집에 남기든 같이 센다 */
export const GUESTBOOK_COOLDOWN_SEC = 10;

export type GuestbookEntry = {
  id: number;
  userId: number; // 글쓴이
  nickname: string;
  message: string;
  at: number; // 남긴 시각 (ms)
  canDelete: boolean; // 글쓴이 · 집주인 · 운영진
};

export type RoomSocial = {
  likes: number;
  liked: boolean; // 내가 눌렀는지
  total: number; // 방명록 글 수
  entries: GuestbookEntry[]; // 최신순
  hasMore: boolean;
};

/** 한 줄로 정리: 줄바꿈 · 연속 공백은 한 칸으로, 글자 방향을 뒤집는 특수문자는 뺀다 */
export const cleanGuestbookText = (raw: unknown) =>
  (typeof raw === "string" ? raw : "").replace(/[\u202A-\u202E\u2066-\u2069]/g, "").replace(/[\s\u0000-\u001F\u007F]+/g, " ").trim();

/** 눈에 보이는 글자가 하나라도 있는지 (폭 없는 문자만 있는 빈 글 막기) */
export const hasVisibleText = (text: string) => /[^\s\p{C}\u115F\u1160\u3164\uFFA0\uFE0F]/u.test(text);
