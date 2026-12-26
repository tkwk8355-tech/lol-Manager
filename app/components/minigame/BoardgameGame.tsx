"use client";

// =============================================================
// 미니게임: 보드게임 (온라인 · 폰 가능)
// - 방 목록 → 방 만들기(어떤 보드게임을 할지 고르기) → 방장 말고 모두 '준비 완료' → 방장이 시작
// - 지금 고를 수 있는 보드게임: 스플렌더 (2~4명, SplendorBoard.tsx) · 정글 포커 (3~6명, JungleBoard.tsx)
//   · 도둑 잡기 (2~5명, MysteryBoard.tsx) · 지구 한 바퀴 (2~4명, LandBoard.tsx) — 뒤의 둘은 새로고침해도 나가지지 않고 15초 안에 돌아오면 이어진다
// - 0.6초마다 서버에 살아 있다고 알리고 방 상태를 받아온다. 채팅은 언제나 쓸 수 있다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import styles from "./BoardgameGame.module.css";
import SplendorBoard from "./SplendorBoard";
import JungleBoard from "./JungleBoard";
import MysteryBoard, { MysteryRules } from "./MysteryBoard";
import LandBoard, { LandRules } from "./LandBoard";
import {
  BOARD_GAMES, CHAT_MAX_LEN, TURN_MS, boardGameInfo, youtubeUrl,
  type BoardGameId, type BoardgameRoomSummary, type BoardgameRoomView, type BoardgameStatus,
} from "@/lib/boardgameShared";
import { MAX_RESERVED, MAX_TOKENS, TAKE_TWO_MIN, WIN_POINTS } from "@/lib/splendorShared";
import { JUNGLE_COPIES, JUNGLE_GIVE_MS, JUNGLE_LOSE_COUNT, JUNGLE_MONSTERS, JUNGLE_RESPOND_MS } from "@/lib/jungleShared";
import { MYSTERY_TURN_MS } from "@/lib/mysteryShared";
import { LAND_ROLL_MS } from "@/lib/landShared";

const API = "/api/minigame/boardgame";
const SYNC_MS = 600;
const LIST_MS = 2_000;
/** 도둑 잡기 · 지구 한 바퀴: 게임 중 새로고침했을 때 돌아올 방 번호 (이 탭에서만) */
const RESUME_KEY = "boardgame-resume-room";
const setResume = (roomId: number | null) => {
  try { if (roomId === null) sessionStorage.removeItem(RESUME_KEY); else sessionStorage.setItem(RESUME_KEY, String(roomId)); } catch { /* 무시 */ }
};

const STATUS_LABEL: Record<BoardgameStatus, string> = { lobby: "대기 중", playing: "게임 중", done: "게임 끝" };

const post = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

export default function BoardgameGame() {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let saved = 0;
    try { saved = Number(sessionStorage.getItem(RESUME_KEY)); } catch { /* 무시 */ }
    if (saved > 0) setRoomId(saved);
  }, []);
  const enter = useCallback((id: number) => { setNotice(""); setRoomId(id); }, []);
  const exit = useCallback((message?: string) => { setResume(null); setRoomId(null); setNotice(message ?? ""); }, []);
  return roomId === null ? <RoomList notice={notice} onEnter={enter} /> : <BoardgameRoom roomId={roomId} onExit={exit} />;
}

// ------------------------------ 방 목록 ------------------------------

function RoomList({ notice, onEnter }: { notice: string; onEnter: (id: number) => void }) {
  const [rooms, setRooms] = useState<BoardgameRoomSummary[]>([]);
  const [name, setName] = useState("");
  const [game, setGame] = useState<BoardGameId>(BOARD_GAMES[0].id);
  const [error, setError] = useState(notice);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setError(notice); }, [notice]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await fetch(API).catch(() => null);
      if (!alive || !res?.ok) return;
      setRooms((await res.json()).rooms ?? []);
    };
    load();
    const t = setInterval(load, LIST_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try { onEnter((await post(body)).room.id); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className={styles.page}>
      <div>
        <h2 className={styles.title}>🎲 보드게임</h2>
        <p className={styles.sub}>방을 만들 때 어떤 보드게임을 할지 골라요. 방장 말고 모두 준비 완료를 누르면 방장이 시작해요. 폰에서도 할 수 있어요.</p>
      </div>

      <form className={`ui-card ${styles.createCard}`} onSubmit={e => { e.preventDefault(); run({ action: "create", name, game }); }}>
        <div className={styles.gamePick} role="radiogroup" aria-label="할 보드게임">
          {BOARD_GAMES.map(g => (
            <button key={g.id} type="button" role="radio" aria-checked={game === g.id} disabled={g.soon}
              className={`${styles.gameOpt} ${game === g.id ? styles.gameOn : ""} ${g.soon ? styles.gameSoon : ""}`} onClick={() => setGame(g.id)}>
              <span className={styles.gameIcon}>{g.icon}</span>
              <span className={styles.gameText}>
                <b>{g.title}</b>
                <small>{g.desc}</small>
                <span className={styles.gameMeta}>{g.soon ? "패치 예정" : `${g.min}~${g.max}명 · ${g.minutes}`}</span>
              </span>
            </button>
          ))}
          <div className={`${styles.gameOpt} ${styles.gameSoon}`} aria-hidden>
            <span className={styles.gameIcon}>➕</span>
            <span className={styles.gameText}><b>다른 보드게임</b><small>곧 더 추가될 예정이에요</small></span>
          </div>
        </div>
        <div className={styles.createRow}>
          <input className={styles.input} placeholder={`방 이름 (선택) — 비우면 '내 이름의 ${boardGameInfo(game).title}'`} value={name} maxLength={30} onChange={e => setName(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>+ 방 만들기</button>
        </div>
      </form>

      {error && <div className={styles.error}>{error}</div>}
      {rooms.length === 0 && <p className="ui-empty">열린 방이 없어요. 방을 만들고 클랜원들을 불러 보세요.</p>}
      <div className={styles.roomList}>
        {rooms.map(r => {
          const info = boardGameInfo(r.game);
          return (
            <div key={r.id} className={`ui-card ${styles.roomRow}`}>
              <span className={styles.roomIcon} aria-hidden>{info.icon}</span>
              <div className={styles.roomMain}>
                <span className={styles.roomName}>{r.name}</span>
                <span className={styles.roomMeta}>{info.title} · 방장 {r.host} · {r.memberCount}/{r.max}명</span>
              </div>
              <span className={`${styles.badge} ${r.status !== "playing" ? styles.badgeWait : ""}`}>{STATUS_LABEL[r.status]}</span>
              <button className="btn-secondary" disabled={busy || r.memberCount >= r.max} onClick={() => run({ action: "join", roomId: r.id })}>
                {r.status === "playing" ? "구경" : "입장"}
              </button>
            </div>
          );
        })}
      </div>

      <div className={`ui-card ${styles.rules}`}>
        <h4>💎 스플렌더 3분 요약</h4>
        <VideoGuide gameId="splendor" />
        <ol>
          <li><b>목표</b>: 보석으로 개발 카드를 사서 점수를 모아요. 누가 <b>{WIN_POINTS}점</b>에 닿으면 그 바퀴 마지막 사람까지 하고 끝, 가장 높은 사람이 이겨요 (같으면 산 카드가 적은 사람).</li>
          <li><b>내 차례엔 한 가지만</b>: ① 서로 다른 색 보석 3개 ② 같은 색 2개 (은행에 그 색이 {TAKE_TWO_MIN}개 이상일 때) ③ 카드 찜하기 ④ 카드 사기</li>
          <li><b>보너스</b>: 산 카드의 보석은 다음 카드부터 그 색을 영구로 1개씩 깎아 줘요. 싼 1단계 카드로 보너스를 쌓고 비싼 카드로 가는 게 기본 흐름이에요.</li>
          <li><b>찜하기</b>: 카드를 찜해 두고 나중에 살 수 있어요 (최대 {MAX_RESERVED}장). 찜하면 아무 색으로나 쓰는 <b>황금</b> 1개를 받아요.</li>
          <li><b>귀족</b>: 보너스가 귀족 타일 조건을 채우면 차례 끝에 자동으로 찾아와요 (+3점).</li>
          <li><b>토큰 한도</b>: 차례가 끝날 때 {MAX_TOKENS}개까지만 들 수 있고, 넘으면 넘은 만큼 돌려줘요. 한 차례 {TURN_MS / 1000}초예요.</li>
        </ol>
      </div>

      {!boardGameInfo("jungle").soon && (
        <div className={`ui-card ${styles.rules}`}>
          <h4>🐺 정글 포커 규칙</h4>
          <p className={styles.monsters}>{JUNGLE_MONSTERS.map(m => <span key={m.name}>{m.icon} {m.name}</span>)}</p>
          <ol>
            <li><b>준비</b>: 정글 몬스터 8종 × {JUNGLE_COPIES}장을 모두에게 똑같이 나눠요. 내 손패는 나만 봐요.</li>
            <li><b>건네기</b>: 내 차례엔 손패 한 장을 엎어서 다른 사람에게 건네며 “이건 ○○!”라고 말해요. <b>거짓말해도 돼요.</b></li>
            <li><b>받으면</b>: ① <b>진짜다</b> / <b>거짓말!</b> 중 하나를 맞히거나 ② 카드를 <b>몰래 보고</b> 아직 안 본 사람에게 넘겨요 (이때도 아무 이름이나 말해요). 넘길 사람이 없으면 꼭 맞혀야 해요.</li>
            <li><b>펼치기</b>: 맞히면 건넨 사람이, 틀리면 받은 사람이 그 카드를 자기 앞에 펼치고 다음 카드를 건네요.</li>
            <li><b>패배</b>: 같은 몬스터가 앞에 <b>{JUNGLE_LOSE_COUNT}장</b> 쌓이거나, 건넬 차례에 손패가 없으면 져요. 진 사람 빼고 모두 승리!</li>
            <li><b>시간</b>: 건네기 {JUNGLE_GIVE_MS / 1000}초 · 답하기 {JUNGLE_RESPOND_MS / 1000}초. 넘기면 아무 카드나 사실대로 건네거나, 아무거나 찍어요.</li>
          </ol>
        </div>
      )}
      <div className={`ui-card ${styles.rules}`}>
        <h4>🏮 도둑 잡기 규칙</h4>
        <MysteryRules />
      </div>
      <div className={`ui-card ${styles.rules}`}>
        <h4>🌏 지구 한 바퀴 규칙</h4>
        <LandRules />
      </div>
      <p className={styles.dim}>클랜 포인트와는 상관없어요. 게임 중에 들어오면 구경하다가 다음 판부터 참여해요.</p>
    </div>
  );
}

// ------------------------------ 방 ------------------------------

function BoardgameRoom({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [view, setView] = useState<BoardgameRoomView | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [, setTick] = useState(0);
  const offsetRef = useRef(0);
  const chatRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const seqRef = useRef(0); // 늦게 온 폴링 응답이 방금 한 행동 결과를 덮어쓰지 않게

  const apply = useCallback((room: BoardgameRoomView) => {
    offsetRef.current = room.serverNow - Date.now();
    setView(room);
  }, []);

  useEffect(() => {
    let running = true;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      const mySeq = seqRef.current;
      try {
        const json = await post({ action: "sync", roomId });
        if (running && mySeq === seqRef.current) apply(json.room);
      } catch (err) {
        const status = (err as { status?: number }).status;
        if ((status === 404 || status === 401) && running) { running = false; onExit((err as Error).message); }
      } finally { busy = false; }
    };
    sync();
    const t = setInterval(sync, SYNC_MS);
    const tick = setInterval(() => setTick(n => n + 1), 250);
    return () => { running = false; clearInterval(t); clearInterval(tick); };
  }, [roomId, apply, onExit]);

  // 도둑 잡기 · 지구 한 바퀴는 게임 중에 새로고침해도 이어서 할 수 있게 나가기를 보내지 않는다 (안 돌아오면 서버가 15초 뒤 내보낸다)
  const keepSeat = (view?.game === "mystery" || view?.game === "land") && view.status === "playing";
  useEffect(() => { if (view) setResume(keepSeat ? roomId : null); }, [view, keepSeat, roomId]);

  useEffect(() => {
    if (keepSeat) return;
    const leave = () => {
      fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave", roomId }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [roomId, keepSeat]);

  const lastChatId = view?.chat[view.chat.length - 1]?.id ?? 0;
  useEffect(() => {
    const el = chatRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lastChatId]);

  const act = useCallback(async (body: Record<string, unknown>) => {
    setError("");
    seqRef.current++;
    try { apply((await post({ ...body, roomId })).room); return true; } catch (err) { setError((err as Error).message); return false; }
  }, [apply, roomId]);

  const sendChat = async () => {
    const text = msg.trim();
    if (!text || sending) return;
    setSending(true);
    if (await act({ action: "chat", text })) setMsg("");
    setSending(false);
  };
  const leave = async () => {
    if (view?.status === "playing" && view.members.find(m => m.userId === myId)?.playing
      && !window.confirm(view.game === "land" ? "게임 중에 나가면 내 나라가 모두 빈 땅이 되고 이번 판에는 다시 참여할 수 없어요. 나갈까요?" : view.game === "mystery" ? "게임 중에 나가면 내 카드가 모두에게 공개되고 이번 판에는 다시 참여할 수 없어요. 나갈까요?" : view.game === "jungle" ? "게임 중에 나가면 내 손패는 버려지고 다시 들어올 수 없어요. 나갈까요?" : "게임 중에 나가면 내 토큰은 은행으로 돌아가고 다시 들어올 수 없어요. 나갈까요?")) return;
    await post({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  if (!view) return <div className={styles.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const info = boardGameInfo(view.game);
  const now = Date.now() + offsetRef.current;
  const isHost = view.hostId === myId;
  const nameOf = (id: number) => view.members.find(m => m.userId === id)?.nickname ?? "나간 사람";
  const between = view.status !== "playing";
  const me = view.members.find(m => m.userId === myId) ?? null;
  const notReady = view.members.filter(m => m.userId !== view.hostId && !m.ready);
  const iReady = !!me?.ready;
  const enough = view.members.length >= info.min;
  const turnLeft = Math.max(0, view.turnEndsAt - now);

  return (
    <div className={styles.page}>
      <div className={styles.roomHead}>
        <button className={`btn-secondary ${styles.backBtn}`} onClick={leave}>← 나가기</button>
        <h2 className={styles.roomTitle}>{info.icon} {view.name}</h2>
        <span className={`${styles.badge} ${between ? styles.badgeWait : ""}`}>{STATUS_LABEL[view.status]}</span>
        <span className={styles.gameTag}>{info.title} · {info.min}~{info.max}명</span>
        <span className={styles.dim}>{view.members.length}/{view.max}명</span>
      </div>
      {error && <div className={styles.error}>{error}</div>}

      {view.status === "lobby" && (
        <div className={styles.lobby}>
          <div className={styles.lobbyArt} aria-hidden>
            {info.art.map((a, i) => <span key={i}>{a}</span>)}
          </div>
          <div className={styles.lobbyText}>
            <b>{info.title}</b>
            <p>{info.desc}</p>
            {info.video && (
              <a className={styles.lobbyVideo} href={youtubeUrl(info.video.id)} target="_blank" rel="noopener noreferrer">
                처음이면 규칙 영상 보기 (유튜브) ↗
              </a>
            )}
            <p className={styles.dim}>{enough ? (notReady.length ? `준비 완료 기다리는 중 (${view.members.length - 1 - notReady.length}/${view.members.length - 1})` : "모두 준비 완료! 방장이 시작해요") : `${info.min}명부터 시작할 수 있어요`}</p>
          </div>
        </div>
      )}

      {view.splendor && view.status !== "lobby" && (
        <SplendorBoard
          view={view.splendor} myId={myId} nameOf={nameOf}
          live={view.status === "playing"} turnLeft={turnLeft} turnMs={view.turnMs || TURN_MS} act={act}
        />
      )}
      {view.jungle && view.status !== "lobby" && (
        <JungleBoard
          view={view.jungle} myId={myId} nameOf={nameOf}
          live={view.status === "playing"} turnLeft={turnLeft} turnMs={view.turnMs || JUNGLE_GIVE_MS} act={act}
        />
      )}
      {view.mystery && view.status !== "lobby" && (
        <MysteryBoard
          view={view.mystery} myId={myId}
          live={view.status === "playing"} turnLeft={turnLeft} turnMs={view.turnMs || MYSTERY_TURN_MS} act={act}
        />
      )}
      {view.land && view.status !== "lobby" && (
        <LandBoard
          view={view.land} myId={myId}
          live={view.status === "playing"} turnLeft={turnLeft} turnMs={view.turnMs || LAND_ROLL_MS} act={act}
        />
      )}
      {view.status === "done" && view.endReason === "tooFew" && <div className={styles.error}>사람이 너무 적어져서 게임이 끝났어요.</div>}

      <div className={styles.bottom}>
        {between && (
          <div className={styles.seats}>
            <div className={styles.seatList}>
              {view.members.map(m => (
                <div key={m.userId} className={`${styles.seat} ${m.userId === myId ? styles.seatMe : ""}`}>
                  <span className={styles.seatName}>{m.nickname}{m.userId === myId ? " (나)" : ""}</span>
                  {m.userId === view.hostId ? <span className={styles.hostTag}>👑 방장</span>
                    : <span className={m.ready ? styles.readyTag : styles.notReadyTag}>{m.ready ? "준비 완료" : "준비 전"}</span>}
                </div>
              ))}
              {Array.from({ length: Math.max(0, view.max - view.members.length) }, (_, i) => <div key={`e${i}`} className={`${styles.seat} ${styles.seatEmpty}`}>빈 자리</div>)}
            </div>
            <div className={styles.readyBar}>
              {isHost ? (
                <>
                  <span className={styles.barHint}>{!enough ? "같이 할 사람을 기다리는 중…" : notReady.length ? `준비 안 한 사람: ${notReady.map(m => m.nickname).join(", ")}` : "모두 준비됐어요!"}</span>
                  <button className="btn-primary" disabled={!enough || notReady.length > 0} onClick={() => act({ action: "start" })}>
                    {view.status === "done" ? "새 게임 시작" : "게임 시작"}
                  </button>
                </>
              ) : (
                <>
                  <span className={styles.barHint}>{iReady ? "준비 완료! 방장이 시작하길 기다리는 중…" : "‘준비 완료’를 눌러 주세요"}</span>
                  <button className={iReady ? "btn-secondary" : "btn-primary"} onClick={() => act({ action: "ready", ready: !iReady })}>
                    {iReady ? "준비 취소" : "✓ 준비 완료"}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <div className={styles.chatBox}>
          <div className={styles.chatTitle}>채팅 · 진행 기록</div>
          <div className={styles.chatList} ref={chatRef} onScroll={e => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}>
            {view.chat.map(c => (
              <div key={c.id} className={`${styles.msg} ${styles[c.kind]} ${c.userId === myId ? styles.mine : ""}`}>
                {c.kind === "system" ? c.text : <><b>{c.nickname}</b> {c.text}</>}
              </div>
            ))}
          </div>
          <form className={styles.chatForm} onSubmit={e => { e.preventDefault(); sendChat(); }}>
            <input className={styles.input} value={msg} maxLength={CHAT_MAX_LEN} placeholder="채팅" onChange={e => setMsg(e.target.value)} />
            <button className="btn-secondary" type="submit" disabled={sending}>보내기</button>
          </form>
        </div>
      </div>
    </div>
  );
}

/** 규칙 설명 유튜브 영상 링크 (영상은 띄우지 않고 링크만) */
function VideoGuide({ gameId }: { gameId: BoardGameId }) {
  const v = boardGameInfo(gameId).video;
  if (!v) return null;
  return (
    <p className={styles.videoLink}>
      📺 처음이면 규칙 영상(약 3분):{" "}
      <a href={youtubeUrl(v.id)} target="_blank" rel="noopener noreferrer">{v.title}</a>
      <span className={styles.dim}> · {v.channel}</span>
    </p>
  );
}
