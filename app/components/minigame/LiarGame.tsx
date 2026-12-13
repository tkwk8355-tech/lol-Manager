"use client";

// =============================================================
// 미니게임: 라이어 게임 (3~8명 · 온라인 · 폰 가능)
// - 방 목록 → 방 입장 → 방장이 주제 · 힌트 바퀴 수 · 바보 모드를 고르고 시작
// - 라이어 1명만 제시어를 모르고 주제만 안다. 차례대로 힌트를 한마디씩 → 투표 → 라이어가 지목되면 제시어 맞히기
// - 점수: 라이어 검거(제시어 못 맞힘) 참여자 +1 · 라이어가 제시어를 맞히면 모두 0 · 라이어 생존 라이어 +2
// - 10점(LIAR_WIN_SCORE)을 먼저 낸 사람이 최종 우승. 다음 판을 시작하면 모두 0점부터
// - 자동 준비: 사람마다 켤 수 있고, 켜 두면 판이 끝날 때마다 준비 완료 상태로 돌아온다 (이 브라우저에 기억)
// - 0.7초마다 서버에 살아 있다고 알리고 방 상태를 받아온다. 채팅은 언제나 쓸 수 있다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import styles from "./LiarGame.module.css";
import {
  CHAT_MAX_LEN, DESC_MAX_LEN, DESC_MS, END_TEXT, GUESS_MS, LIAR_MAX_PLAYERS, LIAR_MIN_PLAYERS, LIAR_WIN_SCORE, VOTE_MS,
  type LiarEndReason, type LiarRoomSummary, type LiarRoomView, type LiarStatus, type LiarTopicSummary,
} from "@/lib/liarShared";
import LiarTopicManager from "./LiarTopicManager";

const API = "/api/minigame/liar";
const SYNC_MS = 700;
const LIST_MS = 2_000;
const AUTO_READY_KEY = "liar:autoReady";

const STATUS_LABEL: Record<LiarStatus, string> = {
  lobby: "대기 중", describe: "힌트 말하는 중", vote: "투표 중", guess: "라이어 정답 맞히는 중", done: "판 끝",
};
// 결과 화면 제목 아래 한 줄 (제목과 겹치지 않게 점수 위주로)
const RESULT_TEXT: Partial<Record<LiarEndReason, string>> = {
  caught: "제시어도 못 맞혔어요. 라이어 빼고 모두 +1점.",
  guessed: "잡히긴 했지만 제시어를 맞혔어요. 이번 판은 모두 0점.",
  wrong: "엉뚱한 사람을 지목했어요. 라이어만 +2점.",
  tie: "표가 갈려서 아무도 지목하지 못했어요. 라이어만 +2점.",
};
const PHASE_MS: Partial<Record<LiarStatus, number>> = { describe: DESC_MS, vote: VOTE_MS, guess: GUESS_MS };

const post = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

export default function LiarGame() {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const enter = useCallback((id: number) => { setNotice(""); setRoomId(id); }, []);
  const exit = useCallback((message?: string) => { setRoomId(null); setNotice(message ?? ""); }, []);
  return roomId === null ? <RoomList notice={notice} onEnter={enter} /> : <LiarRoom roomId={roomId} onExit={exit} />;
}

// ------------------------------ 방 목록 ------------------------------

function RoomList({ notice, onEnter }: { notice: string; onEnter: (id: number) => void }) {
  const { isAdmin } = useAuth();
  const [manageOpen, setManageOpen] = useState(false);
  const [rooms, setRooms] = useState<LiarRoomSummary[]>([]);
  const [name, setName] = useState("");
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
      <div className={styles.listHead}>
        <div>
          <h2 className={styles.title}>🤥 라이어 게임</h2>
          <p className={styles.sub}>
            {LIAR_MIN_PLAYERS}~{LIAR_MAX_PLAYERS}명. 주제와 제시어가 정해지면 라이어 1명만 제시어를 몰라요.
            차례대로 제시어 힌트를 한마디씩 채팅으로 말하고, 다 끝나면 라이어가 누군지 투표해요. <b>{LIAR_WIN_SCORE}점</b>을 먼저 내면 우승! 폰에서도 할 수 있어요.
          </p>
        </div>
        <form className={styles.createForm} onSubmit={e => { e.preventDefault(); run({ action: "create", name }); }}>
          <input className={styles.input} placeholder="방 이름 (선택)" value={name} maxLength={30} onChange={e => setName(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>+ 방 만들기</button>
          {isAdmin && <button className="btn-secondary" type="button" onClick={() => setManageOpen(true)}>⚙ 주제 관리</button>}
        </form>
      </div>
      {manageOpen && <LiarTopicManager onClose={() => setManageOpen(false)} />}
      {error && <div className={styles.error}>{error}</div>}
      {rooms.length === 0 && <p className="ui-empty">열린 방이 없어요. 방을 만들고 클랜원들을 불러 보세요.</p>}
      <div className={styles.roomList}>
        {rooms.map(r => (
          <div key={r.id} className={`ui-card ${styles.roomRow}`}>
            <div className={styles.roomMain}>
              <span className={styles.roomName}>{r.name}</span>
              <span className={styles.roomMeta}>방장 {r.host} · {r.memberCount}/{LIAR_MAX_PLAYERS}명</span>
            </div>
            <span className={`${styles.badge} ${r.status === "lobby" ? styles.badgeWait : ""}`}>{STATUS_LABEL[r.status]}</span>
            <button className="btn-secondary" disabled={busy || r.memberCount >= LIAR_MAX_PLAYERS} onClick={() => run({ action: "join", roomId: r.id })}>
              {r.status === "lobby" || r.status === "done" ? "입장" : "구경"}
            </button>
          </div>
        ))}
      </div>
      <div className={`ui-card ${styles.rules}`}>
        <h4>규칙</h4>
        <ol>
          <li>방장이 시작하면 주제가 정해지고, 라이어를 뺀 모두에게 같은 제시어가 보여요. 라이어는 주제만 알아요.</li>
          <li>정해진 순서대로 한 사람씩 {DESC_MS / 1000}초 안에 제시어 힌트를 한마디 적어요. 제시어를 그대로 말하면 안 돼요.</li>
          <li>힌트가 다 돌면 {VOTE_MS / 1000}초 동안 라이어라고 생각하는 사람에게 투표해요. 가장 많이 받은 사람이 지목돼요.</li>
          <li>지목된 사람이 라이어면, 라이어는 {GUESS_MS / 1000}초 안에 제시어를 맞혀 볼 수 있어요.</li>
        </ol>
        <h4>점수</h4>
        <ul>
          <li><b>라이어 검거</b> (제시어도 못 맞힘) → 참여자 모두 <b>+1</b></li>
          <li><b>라이어가 제시어를 맞힘</b> → 모두 <b>0점</b></li>
          <li><b>라이어 생존</b> (엉뚱한 사람 지목 · 표가 갈림) → 라이어만 <b>+2</b></li>
          <li><b>힌트 시간 초과</b> → 그 사람만 <b>-1</b> (0점 아래로는 안 내려가요)</li>
          <li><b>{LIAR_WIN_SCORE}점</b>을 먼저 낸 사람이 <b>최종 우승</b> (같은 판에 여럿이 넘기면 점수가 가장 높은 사람) → 다음 판은 모두 0점부터</li>
        </ul>
        <p className={styles.dim}>점수는 방 안에서만 쌓여요. (클랜 포인트와는 상관없어요)</p>
      </div>
    </div>
  );
}

// ------------------------------ 방 ------------------------------

function LiarRoom({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user, isAdmin } = useAuth();
  const myId = user?.userId ?? null;
  const [view, setView] = useState<LiarRoomView | null>(null);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [guess, setGuess] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [, setTick] = useState(0);
  const offsetRef = useRef(0);
  const chatRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const hintRef = useRef<HTMLInputElement>(null);
  const [topics, setTopics] = useState<LiarTopicSummary[]>([]);
  const [manageOpen, setManageOpen] = useState(false);

  const apply = useCallback((room: LiarRoomView) => {
    offsetRef.current = room.serverNow - Date.now();
    setView(room);
  }, []);

  useEffect(() => {
    let running = true;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        const json = await post({ action: "sync", roomId });
        if (running) apply(json.room);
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

  useEffect(() => {
    const leave = () => {
      fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave", roomId }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [roomId]);

  // 주제 목록 (DB) — 대기실로 돌아올 때마다 다시 받아서 운영진이 새로 추가한 주제가 바로 보이게
  const lobbyLike = view?.status === "lobby" || view?.status === "done";
  const loadTopics = useCallback(() => {
    fetch(`${API}/topics`, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (j?.topics) setTopics(j.topics); })
      .catch(() => {});
  }, []);
  useEffect(() => { if (lobbyLike) loadTopics(); }, [lobbyLike, loadTopics]);

  // 채팅은 맨 아래를 보고 있을 때만 따라 내려간다
  const lastChatId = view?.chat[view.chat.length - 1]?.id ?? 0;
  useEffect(() => {
    const el = chatRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lastChatId]);

  const myTurn = !!view && view.status === "describe" && view.turnUserId === myId;
  useEffect(() => { if (myTurn) hintRef.current?.focus(); }, [myTurn]);

  const act = async (body: Record<string, unknown>) => {
    setError("");
    try { apply((await post({ ...body, roomId })).room); return true; } catch (err) { setError((err as Error).message); return false; }
  };

  const sendChat = async () => {
    const text = msg.trim();
    if (!text || sending) return;
    setSending(true);
    if (await act({ action: "chat", text })) setMsg("");
    setSending(false);
  };
  const sendHint = async () => {
    const text = hint.trim();
    if (!text) return;
    if (await act({ action: "describe", text })) setHint("");
  };
  const sendGuess = async () => {
    const text = guess.trim();
    if (!text) return;
    if (await act({ action: "guess", text })) setGuess("");
  };
  const leave = async () => {
    await post({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  // 자동 준비: 사람마다 켜고 끄며, 이 브라우저에 기억해 두었다가 다른 방에 들어가도 그대로 켠다
  const myAutoReady = view?.members.find(m => m.userId === myId)?.autoReady === true;
  const autoSyncedRef = useRef(false);
  useEffect(() => {
    if (!view || autoSyncedRef.current || myId === null) return;
    autoSyncedRef.current = true;
    let saved = false;
    try { saved = localStorage.getItem(AUTO_READY_KEY) === "1"; } catch {}
    if (saved && !myAutoReady && view.hostId !== myId) post({ action: "autoReady", roomId, ready: true }).then(j => apply(j.room)).catch(() => {});
  }, [view, myAutoReady, myId, roomId, apply]);
  const toggleAutoReady = async (on: boolean) => {
    try { localStorage.setItem(AUTO_READY_KEY, on ? "1" : "0"); } catch {}
    await act({ action: "autoReady", ready: on });
  };

  if (!view) return <div className={styles.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const now = Date.now() + offsetRef.current;
  const isHost = view.hostId === myId;
  const nameOf = (id: number | null) => (id === null ? "" : view.members.find(m => m.userId === id)?.nickname ?? "나간 사람");
  const inGame = view.status === "describe" || view.status === "vote" || view.status === "guess";
  const playing = myId !== null && view.players.includes(myId);
  const left = Math.max(0, view.phaseEndsAt - now);
  const total = PHASE_MS[view.status] ?? 1;
  const r = view.status === "done" ? view.result : null;
  const voteCount = (id: number) => r?.votes.filter(v => v.target === id).length ?? 0;
  const order = inGame || view.status === "done" ? view.players : view.members.map(m => m.userId);
  const scoreOf = (id: number) => view.members.find(m => m.userId === id)?.score ?? 0;
  const iAmAccusedLiar = view.status === "guess" && view.accusedId === myId;
  const champions = view.champions ?? [];
  const leader = Math.max(0, ...view.members.map(m => m.score));
  // 준비: 방장을 뺀 모두가 준비 완료를 눌러야 시작할 수 있다
  const readyOf = (id: number) => view.members.find(m => m.userId === id)?.ready === true;
  const notReady = view.members.filter(m => m.userId !== view.hostId && !m.ready);
  const iReady = myId !== null && readyOf(myId);
  const canReady = view.status === "lobby" || view.status === "done";
  // 이번 판에서 얻은 점수 (결과 화면): 검거 → 라이어 빼고 +1, 라이어 생존 → 라이어 +2
  const gainOf = (id: number) => {
    if (!r || !view.players.includes(id)) return 0;
    if (r.reason === "caught") return id === r.liarId ? 0 : 1;
    if (r.reason === "wrong" || r.reason === "tie") return id === r.liarId ? 2 : 0;
    return 0;
  };
  // 빨간 조명: 라이어가 걸렸을 때 · 라이어가 이겼을 때 · 내가 라이어일 때
  const redStage = view.status === "guess" || (r?.liarWon ?? false) || (inGame && view.iAmLiar);
  const stampOf = (id: number) => {
    if (view.status === "guess" && view.accusedId === id) return "라이어";
    if (!r || r.liarId !== id) return null;
    return r.reason === "caught" ? "검거" : r.reason === "guessed" ? "정답" : r.reason === "wrong" || r.reason === "tie" ? "생존" : "라이어";
  };
  const doneTitle = !r ? "" : r.reason === "caught" ? "🚔 라이어 검거!" : r.reason === "guessed" ? "🎯 라이어 역전!"
    : r.liarWon ? "🤥 라이어 생존!" : "판이 끝났어요";
  const spectators = view.members.filter(m => !view.players.includes(m.userId));

  return (
    <div className={styles.page}>
      <div className={styles.roomHead}>
        <button className={`btn-secondary ${styles.backBtn}`} onClick={leave}>← 나가기</button>
        <h2 className={styles.roomTitle}>{view.name}</h2>
        <span className={`${styles.badge} ${view.status === "lobby" ? styles.badgeWait : ""}`}>
          {STATUS_LABEL[view.status]}{view.status === "describe" && view.settings.rounds === 2 ? ` ${view.round}/2바퀴` : ""}
        </span>
        <span className={styles.dim}>{view.members.length}/{LIAR_MAX_PLAYERS}명 · <b>{LIAR_WIN_SCORE}점</b> 먼저 내면 우승 · 지금 1등 {leader}점</span>
      </div>
      {error && <div className={styles.error}>{error}</div>}

      {champions.length > 0 && (
        <div className={styles.champion}>
          <span>🏆 최종 우승</span>
          <b>{champions.map(nameOf).join(", ")}</b>
          <em>{myId !== null && champions.includes(myId) ? "내가 이겼어요! " : ""}{scoreOf(champions[0])}점으로 {LIAR_WIN_SCORE}점을 먼저 넘겼어요. 다음 판은 모두 0점부터 시작해요.</em>
        </div>
      )}

      <div className={styles.layout}>
        <div className={styles.main}>
          <section className={`${styles.stage} ${redStage ? styles.stageRed : ""}`}>
            <div className={styles.lamp} aria-hidden="true" />

            {/* ---------- 가운데: 지금 가장 중요한 한 가지 ---------- */}
            <div className={styles.case}>
              {view.status === "lobby" && (
                <>
                  <small className={styles.caseTag}>대기실</small>
                  <div className={`${styles.caseBig} ${styles.caseWait}`}>
                    {view.members.length < LIAR_MIN_PLAYERS ? `${LIAR_MIN_PLAYERS}명부터 시작할 수 있어요`
                      : notReady.length ? (isHost ? `준비 완료 기다리는 중 (${view.members.length - 1 - notReady.length}/${view.members.length - 1})` : iReady ? "준비 완료! 방장이 시작하길 기다리는 중" : "‘준비 완료’를 눌러 주세요")
                      : isHost ? "모두 준비됐어요. 시작!" : "방장이 시작하길 기다리는 중"}
                  </div>
                  <p className={styles.caseSub}>설정은 방장만 바꿀 수 있어요. 아래에서 주제와 규칙을 확인하세요.</p>
                </>
              )}
              {(inGame || view.status === "done") && !playing && view.status !== "done" && (
                <>
                  <small className={styles.caseTag}>구경 중</small>
                  <div className={`${styles.caseBig} ${styles.caseWait}`}>다음 판부터 참여해요</div>
                </>
              )}
              {(view.status === "describe" || view.status === "vote") && playing && (
                view.iAmLiar ? (
                  <>
                    <small className={styles.caseTag}>사건 주제 · {view.category}</small>
                    <div className={`${styles.caseBig} ${styles.red}`}>🤥 당신은 라이어!</div>
                    <p className={styles.caseSub}>들키지 않게 남들 힌트에 맞춰 말하고, 제시어를 추리하세요.</p>
                  </>
                ) : (
                  <>
                    <small className={styles.caseTag}>사건 주제 · {view.category}</small>
                    <div className={styles.caseBig}>{view.myWord}</div>
                    <p className={styles.caseSub}>제시어는 직접 말하지 말고, 라이어만 모르게 힌트를 주세요.</p>
                  </>
                )
              )}
              {view.status === "guess" && (
                <>
                  <small className={styles.caseTag}>지목된 용의자</small>
                  <div className={`${styles.caseBig} ${styles.red}`}>🤥 {nameOf(view.accusedId)}</div>
                  <p className={styles.caseSub}>
                    라이어가 맞아요! {GUESS_MS / 1000}초 안에 제시어를 맞히면 역전이에요.
                    {playing && !view.iAmLiar && view.myWord && <> (내 제시어: <b>{view.myWord}</b>)</>}
                  </p>
                </>
              )}
              {view.status === "done" && r && (
                <>
                  <small className={styles.caseTag}>{r.liarWon ? "반전" : "사건 종결"}</small>
                  <div className={`${styles.caseBig} ${r.liarWon ? styles.red : ""}`}>{doneTitle}</div>
                  <p className={styles.caseSub}>
                    라이어는 <b className={styles.redText}>{nameOf(r.liarId)}</b> 님이었어요.{r.liarId === myId && " 바로 나!"} {RESULT_TEXT[r.reason] ?? END_TEXT[r.reason]}
                  </p>
                  <div className={styles.verdict}>
                    <div><span>제시어</span><b>{r.word}</b></div>
                    {r.liarWord && <div><span>라이어가 받은 단어</span><b>{r.liarWord}</b></div>}
                    {r.guess && (
                      <div><span>라이어의 답</span>
                        <b className={r.reason === "guessed" ? styles.yes : styles.redText}>{r.guess} {r.reason === "guessed" ? "✓" : "✗"}</b>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* ---------- 진행 막대 ---------- */}
            {inGame && (
              <div className={styles.phase}>
                <div className={styles.phaseText}>
                  <span className={styles.phaseMsg}>
                    {view.status === "describe" && <>💬 <b>{nameOf(view.turnUserId)}</b> 님 힌트 차례</>}
                    {view.status === "vote" && <>🗳️ 라이어라고 생각하는 사람에게 투표하세요 ({view.votedIds.length}/{view.players.length})</>}
                    {view.status === "guess" && <>🎯 <b>{nameOf(view.accusedId)}</b> 님이 제시어를 맞히는 중</>}
                  </span>
                  <span className={styles.timer}>{Math.ceil(left / 1000)}초</span>
                </div>
                <div className={styles.bar}><i style={{ width: `${Math.min(100, (left / total) * 100)}%` }} /></div>
              </div>
            )}

            {myTurn && (
              <form className={styles.bigInput} onSubmit={e => { e.preventDefault(); sendHint(); }}>
                <input ref={hintRef} className={styles.input} value={hint} maxLength={DESC_MAX_LEN} placeholder="내 차례! 힌트를 한마디 적어 주세요" onChange={e => setHint(e.target.value)} />
                <button className="btn-primary" type="submit">말하기</button>
              </form>
            )}
            {iAmAccusedLiar && (
              <form className={`${styles.bigInput} ${styles.guessInput}`} onSubmit={e => { e.preventDefault(); sendGuess(); }}>
                <input className={styles.input} value={guess} maxLength={30} placeholder="들켰어요! 제시어가 뭘까요?" autoFocus onChange={e => setGuess(e.target.value)} />
                <button className="btn-primary" type="submit">정답 제출</button>
              </form>
            )}

            {/* ---------- 용의자 줄 (참가자) ---------- */}
            <div className={styles.lineup}>
              {order.map((id, i) => {
                const descs = view.descs.filter(d => d.userId === id);
                const isTurn = view.status === "describe" && view.turnUserId === id;
                const canVote = view.status === "vote" && playing && id !== myId;
                const voted = view.votedIds.includes(id);
                const stamp = stampOf(id);
                const dimmed = view.status === "guess" && view.accusedId !== id;
                const gain = gainOf(id);
                const turnAt = view.status === "describe" ? view.players.indexOf(view.turnUserId ?? -1) : -1;
                return (
                  <div key={id} className={[
                    styles.suspect, isTurn && styles.now, view.myVote === id && styles.myPick, stamp && styles.accused, dimmed && styles.dimmed,
                  ].filter(Boolean).join(" ")}>
                    <div className={styles.sHead}>
                      <span className={styles.plate}>{inGame || view.status === "done" ? `No.${i + 1}` : "대기"}</span>
                      <span className={styles.sScore}>
                        {champions.includes(id) && "🏆 "}<b>{scoreOf(id)}</b> / {LIAR_WIN_SCORE}점
                        {gain > 0 && <em className={styles.yes}> +{gain}</em>}
                      </span>
                    </div>
                    <div className={styles.sName} title={nameOf(id)}>{nameOf(id)}</div>
                    <div className={styles.tags}>
                      {id === myId && <span className={styles.me}>나</span>}
                      {id === view.hostId && <span className={styles.host}>방장</span>}
                      {canReady && id !== view.hostId && (readyOf(id) ? <span className={styles.ready}>준비 완료</span> : <span className={styles.notReady}>준비 전</span>)}
                      {canReady && id !== view.hostId && view.members.find(m => m.userId === id)?.autoReady && <span className={styles.host}>자동 준비</span>}
                      {view.status === "vote" && voted && <span className={styles.voted}>투표 완료</span>}
                      {view.status === "done" && voteCount(id) > 0 && <span className={styles.votes}>{voteCount(id)}표</span>}
                    </div>
                    {descs.length > 0 && (
                      <div className={styles.stmts}>
                        {descs.map((d, k) => <div key={k} className={`${styles.stmt} ${d.timeout ? styles.timeout : ""}`}>{d.timeout ? "시간 초과" : d.text}</div>)}
                      </div>
                    )}
                    {isTurn && <div className={styles.waiting}>✍️ 적는 중…</div>}
                    {!isTurn && view.status === "describe" && turnAt >= 0 && i === (turnAt + 1) % view.players.length && <div className={styles.waiting}>다음 차례</div>}
                    {canVote && (
                      <button className={`${view.myVote === id ? "btn-primary" : "btn-secondary"} ${styles.voteBtn}`} onClick={() => act({ action: "vote", target: id })}>
                        {view.myVote === id ? "✓ 투표함" : "이 사람이 라이어"}
                      </button>
                    )}
                    {stamp && <span className={styles.stamp}>{stamp}</span>}
                  </div>
                );
              })}
            </div>
            {(inGame || view.status === "done") && spectators.length > 0 && (
              <p className={styles.spectators}>구경 중: {spectators.map(m => m.nickname).join(", ")}</p>
            )}
          </section>

          {manageOpen && <LiarTopicManager onClose={() => { setManageOpen(false); loadTopics(); }} />}
          {/* ---------- 대기실 · 판 끝: 게임 설정 + 준비 ---------- */}
          {canReady && (
            <section className={styles.settings}>
              <div className={styles.setHead}>
                <h3>게임 설정</h3>
                <span className={styles.dim}>{isHost ? "방장이라 바꿀 수 있어요" : "방장만 바꿀 수 있어요"}</span>
              </div>
              <div className={styles.setRow}>
                <span>주제</span>
                <div className={styles.chips}>
                  {["random", ...topics.map(t => t.name), ...(view.settings.category !== "random" && !topics.some(t => t.name === view.settings.category) ? [view.settings.category] : [])].map(c => (
                    <button key={c} type="button" disabled={!isHost} className={view.settings.category === c ? styles.on : ""}
                      onClick={() => act({ action: "settings", category: c })}>{c === "random" ? "🎲 랜덤" : c}</button>
                  ))}
                  {isAdmin && <button type="button" className={styles.manageChip} onClick={() => setManageOpen(true)}>⚙ 주제 관리</button>}
                </div>
              </div>
              <div className={styles.setRow}>
                <span>힌트</span>
                <div className={styles.chips}>
                  {[1, 2].map(n => (
                    <button key={n} type="button" disabled={!isHost} className={view.settings.rounds === n ? styles.on : ""}
                      onClick={() => act({ action: "settings", rounds: n })}>{n}바퀴</button>
                  ))}
                </div>
              </div>
              <div className={styles.setRow}>
                <span>바보 모드</span>
                <div className={styles.chips}>
                  <button type="button" disabled={!isHost} className={!view.settings.fool ? styles.on : ""} onClick={() => act({ action: "settings", fool: false })}>끄기</button>
                  <button type="button" disabled={!isHost} className={view.settings.fool ? styles.on : ""} onClick={() => act({ action: "settings", fool: true })}>켜기</button>
                  <small className={styles.dim}>켜면 라이어도 비슷한 단어를 받고, 자기가 라이어인 줄 몰라요.</small>
                </div>
              </div>
              <div className={styles.setFoot}>
                {isHost ? (
                  <>
                    <button className={`btn-primary ${styles.startBtn}`} disabled={view.members.length < LIAR_MIN_PLAYERS || notReady.length > 0} onClick={() => act({ action: "start" })}>
                      {champions.length ? "새 게임 시작 · 0점부터" : view.status === "done" ? "다음 판 시작" : "게임 시작"} ({view.members.length}명)
                    </button>
                    {notReady.length > 0 && <p className={styles.dim}>준비 안 한 사람: {notReady.map(m => m.nickname).join(", ")}</p>}
                  </>
                ) : (
                  <>
                    <button className={`${iReady ? "btn-secondary" : "btn-primary"} ${styles.startBtn}`} onClick={() => act({ action: "ready", ready: !iReady })}>
                      {iReady ? "준비 취소" : "✓ 준비 완료"}
                    </button>
                    <label className={styles.autoReady}>
                      <input type="checkbox" checked={myAutoReady} onChange={e => toggleAutoReady(e.target.checked)} />
                      <span>
                        <b>자동 준비</b>
                        <small>켜 두면 판이 끝날 때마다 준비 완료를 대신 눌러 줘요.</small>
                      </span>
                    </label>
                  </>
                )}
              </div>
            </section>
          )}
        </div>

        {/* ---------- 채팅 ---------- */}
        <div className={`ui-card ${styles.chatBox}`}>
          <div className={styles.chatHead}>채팅</div>
          <div className={styles.chatList} ref={chatRef} onScroll={e => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}>
            {view.chat.map(c => (
              <div key={c.id} className={`${styles.msg} ${styles[c.kind]} ${c.userId === myId ? styles.mine : ""}`}>
                {c.kind === "system" ? c.text : <><b>{c.nickname}{c.kind === "desc" ? " 💬" : ""}</b> {c.text}</>}
              </div>
            ))}
          </div>
          <form className={styles.chatForm} onSubmit={e => { e.preventDefault(); sendChat(); }}>
            <input className={styles.input} value={msg} maxLength={CHAT_MAX_LEN} placeholder={myTurn ? "힌트는 위 칸에 적어 주세요" : "채팅"} onChange={e => setMsg(e.target.value)} />
            <button className="btn-secondary" type="submit" disabled={sending}>보내기</button>
          </form>
        </div>
      </div>
    </div>
  );
}
