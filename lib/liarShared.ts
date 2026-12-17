// =============================================================
// 라이어 게임: 서버 · 화면이 함께 쓰는 상수 · 타입 · 제시어 목록 (lib/liarGame.ts 참고)
// =============================================================

export const LIAR_MIN_PLAYERS = 3;
export const LIAR_MAX_PLAYERS = 8;
export const DESC_MS = 30_000; // 한 사람 설명 시간
export const VOTE_MS = 30_000; // 투표 (채팅으로 토론하면서)
export const GUESS_MS = 15_000; // 들킨 라이어가 제시어 맞히기
export const DESC_MAX_LEN = 60;
export const CHAT_MAX_LEN = 80;
export const LIAR_WIN_SCORE = 10; // 이 점수를 먼저 낸 사람이 최종 우승. 다음 판은 모두 0점부터

export class LiarGameError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// 처음 DB(liar_topics · liar_words)가 비어 있을 때 한 번만 넣는 기본 주제 · 제시어 (lib/db.ts seedLiarTopics).
// 실제 게임은 DB에서 읽는다 (lib/liarTopics.ts). 주제 추가 · 수정은 라이어 게임 화면의 '주제 관리'(운영진)에서.
export const LIAR_WORDS: Record<string, string[]> = {
  "음식": ["김치찌개", "떡볶이", "치킨", "피자", "짜장면", "삼겹살", "라면", "초밥", "햄버거", "비빔밥", "냉면", "순대", "족발", "마라탕", "돈가스", "김밥", "탕수육", "갈비탕", "부대찌개", "샌드위치", "파스타", "카레", "만두", "곱창"],
  "동물": ["호랑이", "고양이", "강아지", "기린", "코끼리", "펭귄", "판다", "토끼", "사자", "원숭이", "돌고래", "상어", "독수리", "거북이", "캥거루", "하마", "여우", "늑대", "다람쥐", "고슴도치", "부엉이", "낙타", "얼룩말", "악어"],
  "직업": ["의사", "경찰", "소방관", "선생님", "요리사", "가수", "프로게이머", "유튜버", "비행기 조종사", "간호사", "변호사", "택배기사", "미용사", "축구선수", "농부", "은행원", "개발자", "기자", "배우", "약사", "군인", "편의점 알바", "택시기사", "웹툰 작가"],
  "장소": ["학교", "병원", "공항", "놀이공원", "PC방", "편의점", "도서관", "찜질방", "노래방", "영화관", "수영장", "지하철", "캠핑장", "동물원", "헬스장", "카페", "교회", "바닷가", "군대", "결혼식장", "시장", "스키장", "목욕탕", "경찰서"],
  "물건": ["우산", "냉장고", "칫솔", "스마트폰", "안경", "마스크", "선풍기", "베개", "지갑", "이어폰", "시계", "가위", "리모컨", "노트북", "전자레인지", "거울", "자전거", "키보드", "마우스", "향수", "헤어드라이어", "볼펜", "충전기", "모자"],
  "스포츠": ["축구", "야구", "농구", "배구", "탁구", "테니스", "골프", "수영", "볼링", "당구", "스키", "태권도", "복싱", "마라톤", "배드민턴", "양궁", "펜싱", "씨름", "스케이트", "클라이밍", "핸드볼", "유도", "서핑", "e스포츠"],
  "과일·채소": ["사과", "바나나", "수박", "딸기", "포도", "귤", "복숭아", "망고", "파인애플", "참외", "키위", "레몬", "감자", "고구마", "당근", "양파", "오이", "토마토", "브로콜리", "옥수수", "버섯", "배추", "마늘", "아보카도"],
  "롤 챔피언": ["아리", "야스오", "리 신", "티모", "럭스", "이즈리얼", "징크스", "가렌", "다리우스", "블리츠크랭크", "쓰레쉬", "제드", "카타리나", "베인", "애쉬", "마스터 이", "말파이트", "아무무", "케이틀린", "요네", "세트", "카이사", "피오라", "트페"],
  "나라": ["미국", "일본", "중국", "프랑스", "영국", "이탈리아", "브라질", "호주", "캐나다", "독일", "스페인", "베트남", "태국", "인도", "이집트", "멕시코", "러시아", "스위스", "필리핀", "튀르키예", "뉴질랜드", "그리스", "몽골", "아르헨티나"],
};
export type LiarCategoryChoice = string; // DB 주제 이름 중 하나 또는 "random"
/** 게임에 쓸 수 있는 주제 → 제시어 목록 (DB에서 읽은 것, 제시어 2개 이상인 주제만) */
export type LiarTopicMap = Record<string, string[]>;
export const isCategoryChoice = (v: unknown, topics: LiarTopicMap): v is string => v === "random" || (typeof v === "string" && Object.prototype.hasOwnProperty.call(topics, v));

// 주제 관리 (운영진)
export const LIAR_TOPIC_MAX_LEN = 20;
export const LIAR_WORD_MAX_LEN = 20;
export const LIAR_TOPIC_MIN_WORDS = 2; // 바보 모드는 서로 다른 단어 2개가 필요해서, 제시어 2개 미만인 주제는 게임에 안 나온다
/** 화면용 주제 목록 (GET /api/minigame/liar/topics) */
export type LiarTopicSummary = { name: string; count: number };
/** 관리용 (운영진) */
export type LiarTopicAdmin = { id: number; name: string; sortOrder: number; words: { id: number; word: string }[] };

export type LiarStatus = "lobby" | "describe" | "vote" | "guess" | "done";
export type LiarSettings = { category: LiarCategoryChoice; rounds: 1 | 2; fool: boolean };

export type LiarEndReason =
  | "caught" // 라이어를 찾았고 라이어가 제시어를 못 맞힘
  | "guessed" // 라이어를 찾았지만 제시어를 맞힘
  | "wrong" // 엉뚱한 사람을 지목
  | "tie" // 표가 갈림
  | "liarLeft" // 라이어가 나감
  | "tooFew"; // 사람이 너무 적어짐

export type LiarChat = { id: number; userId: number | null; nickname: string; text: string; at: number; kind: "chat" | "desc" | "system" };
export type LiarDesc = { userId: number; text: string; round: number; timeout?: boolean };

export type LiarRoomSummary = { id: number; name: string; host: string; status: LiarStatus; memberCount: number };

export type LiarRoomView = {
  id: number;
  name: string;
  hostId: number;
  status: LiarStatus;
  settings: LiarSettings;
  members: { userId: number; nickname: string; score: number; ready: boolean; autoReady: boolean }[]; // ready: 준비 완료 (방장은 안 눌러도 됨) · autoReady: 판이 끝나면 자동으로 준비 완료
  players: number[]; // 이번 판에 참여하는 사람 (말하는 순서)
  turnUserId: number | null; // 설명 차례
  round: number;
  phaseEndsAt: number;
  category: string | null;
  /** 나에게 보이는 제시어 (라이어면 null, 바보 모드 라이어는 다른 단어) */
  myWord: string | null;
  iAmLiar: boolean; // 바보 모드면 끝날 때까지 false
  descs: LiarDesc[];
  votedIds: number[]; // 투표를 마친 사람 (누구에게 했는지는 끝나고 공개)
  myVote: number | null;
  accusedId: number | null;
  chat: LiarChat[];
  /** LIAR_WIN_SCORE 를 넘겨 최종 우승한 사람 (같은 판에 여럿이 넘기면 최고 점수인 사람들). 다음 판을 시작하면 비워진다 */
  champions: number[];
  result: null | {
    liarId: number;
    liarWon: boolean;
    reason: LiarEndReason;
    word: string;
    liarWord: string | null; // 바보 모드에서 라이어가 받은 단어
    guess: string | null;
    votes: { voter: number; target: number }[];
  };
  serverNow: number;
};

export const END_TEXT: Record<LiarEndReason, string> = {
  caught: "라이어 검거! 제시어도 못 맞혔어요 · 참여자 모두 +1",
  guessed: "라이어는 잡았지만 제시어를 맞혔어요 · 모두 0점",
  wrong: "엉뚱한 사람을 지목했어요 · 라이어 생존 +2",
  tie: "표가 갈려서 아무도 지목 못 했어요 · 라이어 생존 +2",
  liarLeft: "라이어가 나갔어요",
  tooFew: "사람이 너무 적어져서 판이 끝났어요",
};

/** 정답 비교: 띄어쓰기 · 대소문자 무시 */
export const sameWord = (a: string, b: string) => a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();
