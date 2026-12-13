"use client";

// =============================================================
// 미니게임: 끝말잇기 (2~6명 · 온라인 · 폰 가능)
// - 방 목록 → 방 만들기(몇 번 이기면 우승인지 고르기) → 방장 말고 모두 '준비 완료' → 방장이 시작
// - 라운드마다 제시어가 나오고, 차례대로 앞 단어 끝 글자로 시작하는 명사(2~5글자)를 말한다. 두음법칙 가능.
// - 시간 안에 못 말하면 탈락, 마지막까지 남은 사람이 라운드 승리. 정한 승수를 먼저 채우면 우승.
// - 0.6초마다 서버에 살아 있다고 알리고 방 상태를 받아온다. 채팅은 언제나 쓸 수 있다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import styles from "./WordchainGame.module.css";
import {
  CHAT_MAX_LEN, DEFAULT_WIN_TARGET, TURN_MIN_MS, TURN_START_MS, TURN_STEP_EVERY, WIN_OPTIONS,
  WORDCHAIN_MAX_PLAYERS, WORDCHAIN_MIN_PLAYERS, WORD_MAX_LEN, WORD_MIN_LEN,
  type WordchainRoomSummary, type WordchainRoomView, type WordchainStatus,
} from "@/lib/wordchainShared";

const API = "/api/minigame/wordchain";
const SYNC_MS = 600;
const LIST_MS = 2_000;

const STATUS_LABEL: Record<WordchainStatus, string> = { lobby: "대기 중", playing: "게임 중", break: "라운드 쉬는 중", done: "게임 끝" };

const post = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

export default function WordchainGame() {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const enter = useCallback((id: number) => { setNotice(""); setRoomId(id); }, []);
  const exit = useCallback((message?: string) => { setRoomId(null); setNotice(message ?? ""); }, []);
  return roomId === null ? <RoomList notice={notice} onEnter={enter} /> : <WordchainRoom roomId={roomId} onExit={exit} />;
}

// ------------------------------ 방 목록 ------------------------------

function RoomList({ notice, onEnter }: { notice: string; onEnter: (id: number) => void }) {
  const [rooms, setRooms] = useState<WordchainRoomSummary[]>([]);
  const [name, setName] = useState("");
  const [winTarget, setWinTarget] = useState<number>(DEFAULT_WIN_TARGET);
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
          <h2 className={styles.title}>🔤 끝말잇기</h2>
          <p className={styles.sub}>
            {WORDCHAIN_MIN_PLAYERS}~{WORDCHAIN_MAX_PLAYERS}명. 앞 사람 단어의 끝 글자로 시작하는 단어를 이어 말해요.
            시간 안에 못 말하면 탈락, 끝까지 남으면 라운드 승리! 정한 승수를 먼저 채우면 우승이에요. 폰에서도 할 수 있어요.
          </p>
        </div>
      </div>

      <form className={`ui-card ${styles.createCard}`} onSubmit={e => { e.preventDefault(); run({ action: "create", name, winTarget }); }}>
        <div className={styles.createRow}>
          <input className={styles.input} placeholder="방 이름 (선택)" value={name} maxLength={30} onChange={e => setName(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>+ 방 만들기</button>
        </div>
        <div className={styles.setRow}>
          <span>🏆 우승 조건</span>
          <div className={styles.chips} role="radiogroup" aria-label="몇 번 이기면 우승">
            {WIN_OPTIONS.map(n => (
              <button key={n} type="button" role="radio" aria-checked={winTarget === n} className={winTarget === n ? styles.on : ""} onClick={() => setWinTarget(n)}>
                {n}승
              </button>
            ))}
          </div>
          <small className={styles.dim}>라운드를 {winTarget}번 먼저 이긴 사람이 우승해요. 방을 만든 뒤에는 바꿀 수 없어요.</small>
        </div>
      </form>

      {error && <div className={styles.error}>{error}</div>}
      {rooms.length === 0 && <p className="ui-empty">열린 방이 없어요. 방을 만들고 클랜원들을 불러 보세요.</p>}
      <div className={styles.roomList}>
        {rooms.map(r => (
          <div key={r.id} className={`ui-card ${styles.roomRow}`}>
            <div className={styles.roomMain}>
              <span className={styles.roomName}>{r.name}</span>
              <span className={styles.roomMeta}>방장 {r.host} · 🏆 {r.winTarget}승 먼저 · {r.memberCount}/{WORDCHAIN_MAX_PLAYERS}명</span>
            </div>
            <span className={`${styles.badge} ${r.status === "lobby" || r.status === "done" ? styles.badgeWait : ""}`}>{STATUS_LABEL[r.status]}</span>
            <button className="btn-secondary" disabled={busy || r.memberCount >= WORDCHAIN_MAX_PLAYERS} onClick={() => run({ action: "join", roomId: r.id })}>
              {r.status === "lobby" || r.status === "done" ? "입장" : "구경"}
            </button>
          </div>
        ))}
      </div>

      <div className={`ui-card ${styles.rules}`}>
        <h4>규칙</h4>
        <ol>
          <li>방장 말고 모두 <b>준비 완료</b>를 누르면 방장이 시작할 수 있어요.</li>
          <li>라운드마다 <b>제시어</b>가 나오고, 정해진 순서대로 앞 단어의 <b>끝 글자로 시작하는 단어</b>를 말해요.</li>
          <li>사전에 있는 <b>명사</b>만, <b>{WORD_MIN_LEN}~{WORD_MAX_LEN}글자</b>, 이번 라운드에 안 나온 단어만 돼요.</li>
          <li><b>두음법칙</b>을 쓸 수 있어요. 예) ‘능력’ 다음엔 ‘력’ 또는 ‘역’으로 시작.</li>
          <li>뒤에 이을 단어가 없는 <b>한방 단어</b>는 쓸 수 없어요.</li>
          <li>제한 시간은 {TURN_START_MS / 1000}초부터, 단어가 {TURN_STEP_EVERY}개 이어질 때마다 1초씩 줄어요 (최소 {TURN_MIN_MS / 1000}초). 틀린 단어는 시간 안에 다시 내면 돼요.</li>
          <li>시간 안에 못 말하면 <b>탈락</b>! 다음 사람이 같은 단어에 이어서 말해요. 마지막까지 남은 사람이 <b>라운드 승리</b>.</li>
          <li>방을 만들 때 정한 승수를 먼저 채우면 <b>최종 우승</b>. 다음 게임은 다시 준비하고 0승부터 시작해요.</li>
        </ol>
        <p className={styles.dim}>클랜 포인트와는 상관없어요. 게임 중에 들어오면 구경하다가 다음 게임부터 참여해요.</p>
      </div>
    </div>
  );
}

// ------------------------------ 방 ------------------------------

function WordchainRoom({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [view, setView] = useState<WordchainRoomView | null>(null);
  const [error, setError] = useState("");
  const [wordError, setWordError] = useState("");
  const [word, setWord] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [, setTick] = useState(0);
  const offsetRef = useRef(0);
  const chatRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const wordRef = useRef<HTMLInputElement>(null);

  const apply = useCallback((room: WordchainRoomView) => {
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
    const tick = setInterval(() => setTick(n => n + 1), 200);
    return () => { running = false; clearInterval(t); clearInterval(tick); };
  }, [roomId, apply, onExit]);

  useEffect(() => {
    const leave = () => {
      fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave", roomId }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [roomId]);

  const lastChatId = view?.chat[view.chat.length - 1]?.id ?? 0;
  useEffect(() => {
    const el = chatRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [lastChatId]);

  const chainKey = view ? `${view.round}-${view.wordCount}` : "";
  const myTurn = !!view && view.status === "playing" && view.turnUserId === myId;
  useEffect(() => {
    if (myTurn) { setWordError(""); wordRef.current?.focus(); }
  }, [myTurn, chainKey]);

  const act = async (body: Record<string, unknown>) => {
    setError("");
    try { apply((await post({ ...body, roomId })).room); return true; } catch (err) { setError((err as Error).message); return false; }
  };

  const sendWord = async () => {
    const text = word.trim();
    if (!text || sending) return;
    setSending(true);
    setWordError("");
    try {
      apply((await post({ action: "word", roomId, word: text })).room);
      setWord("");
    } catch (err) {
      setWordError((err as Error).message);
      wordRef.current?.select();
    } finally { setSending(false); }
  };
  const sendChat = async () => {
    const text = msg.trim();
    if (!text || sending) return;
    setSending(true);
    if (await act({ action: "chat", text })) setMsg("");
    setSending(false);
  };
  const leave = async () => {
    await post({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  if (!view) return <div className={styles.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const now = Date.now() + offsetRef.current;
  const isHost = view.hostId === myId;
  const nameOf = (id: number | null) => (id === null ? "" : view.members.find(m => m.userId === id)?.nickname ?? "나간 사람");
  const inMatch = view.status === "playing" || view.status === "break";
  const between = view.status === "lobby" || view.status === "done";
  const me = view.members.find(m => m.userId === myId) ?? null;
  const notReady = view.members.filter(m => m.userId !== view.hostId && !m.ready);
  const iReady = !!me?.ready;
  const left = Math.max(0, view.turnEndsAt - now);
  const breakLeft = Math.max(0, view.breakEndsAt - now);
  const lastWord = view.chain[view.chain.length - 1]?.word ?? "";
  const memberOf = (id: number) => view.members.find(m => m.userId === id);
  const everyone = view.members.map(m => m.userId);
  // 게임 중: 이번 게임 차례 순서 / 게임 끝: 그 순서 + 새로 들어온 사람 / 대기실: 들어온 순서
  const order = inMatch ? view.order
    : view.status === "done" ? [...view.order.filter(id => memberOf(id)), ...everyone.filter(id => !view.order.includes(id))]
    : everyone;
  const spectators = inMatch ? view.members.filter(m => !view.order.includes(m.userId)) : [];
  const champion = view.status === "done" && view.champions.length > 0;

  // 마지막 단어를 낸 사람 머리 위에 말풍선
  const lastEntry = view.chain[view.chain.length - 1];
  const bubbleUser = inMatch && lastEntry && lastEntry.userId !== null ? lastEntry.userId : null;
  const recent = [...view.chain].reverse().slice(0, 8);

  // 가운데 줄: 내 차례면 단어 입력, 아니면 상황 안내 / 대기실 · 게임 끝이면 준비 · 시작 버튼
  let barText = "";
  if (view.status === "playing") barText = view.turnUserId === myId ? "" : `${nameOf(view.turnUserId)} 님 차례예요…`;
  else if (view.status === "break") barText = `🎉 ${nameOf(view.roundWinnerId)} 님 라운드 승리! 다음 라운드 ${Math.ceil(breakLeft / 1000)}초 후`;

  return (
    <div className={styles.page}>
      <div className={styles.roomHead}>
        <button className={`btn-secondary ${styles.backBtn}`} onClick={leave}>← 나가기</button>
        <h2 className={styles.roomTitle}>{view.name}</h2>
        <span className={`${styles.badge} ${between ? styles.badgeWait : ""}`}>{STATUS_LABEL[view.status]}</span>
        <span className={styles.target}>🏆 {view.winTarget}승 먼저 우승</span>
        <span className={styles.dim}>{view.members.length}/{WORDCHAIN_MAX_PLAYERS}명</span>
      </div>
      {error && <div className={styles.error}>{error}</div>}

      <div className={styles.layout}>
        <div className={styles.stage}>
          {/* ---------- 위: 왼쪽 정보 · 최근 단어 / 가운데 나무 전광판 / 오른쪽 채팅 ---------- */}
          <div className={styles.top}>
            <div className={styles.leftCol}>
              <div className={styles.sideInfo}>
                <div className={styles.infoRow}><span className={styles.infoIcon}>🏆</span><span>{view.winTarget}승 먼저 우승</span></div>
                <div className={styles.infoRow}><span className={styles.infoIcon}>🔁</span><span>{view.round > 0 ? `라운드 ${view.round}` : "라운드 -"}</span></div>
                <div className={styles.infoRow}><span className={styles.infoIcon}>✏️</span><span>{WORD_MIN_LEN}~{WORD_MAX_LEN}글자 명사</span></div>
              </div>
              <div className={styles.recent}>
                <div className={styles.recentHead}>이어진 단어 <b>{view.wordCount}</b></div>
                <ol>
                  {inMatch || view.status === "done" ? recent.map((c, k) => (
                    <li key={`${view.chain.length - k}`} className={k === 0 ? styles.recentNew : ""}>
                      <span className={styles.recentNo}>{c.userId === null ? "제시" : view.chain.length - 1 - k}</span>
                      <b>{c.word}</b>
                      <small>{c.userId === null ? "" : nameOf(c.userId)}</small>
                    </li>
                  )) : <li className={styles.recentEmpty}>게임이 시작되면 여기에 나와요</li>}
                </ol>
              </div>
            </div>

            <div className={styles.boardFrame}>
              <i className={styles.nail} /><i className={styles.nail} /><i className={styles.nail} /><i className={styles.nail} />
              <div className={styles.boardInner}>
                {inMatch ? (
                  <>
                    <div className={styles.boardWord} key={lastWord}>
                      {[...lastWord].map((ch, k, arr) => <span key={k} className={k === arr.length - 1 ? styles.lastChar : ""}>{ch}</span>)}
                    </div>
                    <div className={styles.boardSub}>
                      {view.status === "playing"
                        ? <>다음 글자 {view.nextChars.map((c, k) => <span key={c}>{k > 0 && " · "}<b>{c}</b></span>)}</>
                        : <>라운드 {view.round} 끝</>}
                    </div>
                  </>
                ) : view.status === "done" ? (
                  <>
                    <div className={styles.boardWord}>{champion ? `🏆 ${view.champions.map(nameOf).join(", ")}` : "게임 끝"}</div>
                    <div className={styles.boardSub}>{champion ? `${view.winTarget}승 먼저 달성! 다음 게임은 0승부터` : "사람이 너무 적어져서 끝났어요"}</div>
                  </>
                ) : (
                  <>
                    <div className={styles.boardWord}>끝말잇기</div>
                    <div className={styles.boardSub}>
                      {view.members.length < WORDCHAIN_MIN_PLAYERS ? `${WORDCHAIN_MIN_PLAYERS}명부터 시작할 수 있어요`
                        : notReady.length ? `준비 완료 기다리는 중 (${view.members.length - 1 - notReady.length}/${view.members.length - 1})`
                        : "모두 준비 완료! 방장이 시작해요"}
                    </div>
                  </>
                )}
              </div>
              <div className={styles.boardBar}>
                <i style={{ width: view.status === "playing" ? `${Math.min(100, (left / Math.max(1, view.turnMs)) * 100)}%` : "0%" }} />
                <span>{view.status === "playing" ? `${(left / 1000).toFixed(1)}초` : ""}</span>
              </div>
            </div>

            {/* ---------- 오른쪽 위: 채팅 ---------- */}
            <div className={styles.chatBox}>
              <div className={styles.chatTitle}>채팅 · 진행</div>
              <div className={styles.chatList} ref={chatRef} onScroll={e => {
                const el = e.currentTarget;
                stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
              }}>
                {view.chat.map(c => (
                  <div key={c.id} className={`${styles.msg} ${styles[c.kind]} ${c.userId === myId ? styles.mine : ""}`}>
                    {c.kind === "system" ? c.text : <><b>{c.nickname}{c.kind === "word" ? " 🔤" : ""}</b> {c.text}</>}
                  </div>
                ))}
              </div>
              <form className={styles.chatForm} onSubmit={e => { e.preventDefault(); sendChat(); }}>
                <input className={styles.input} value={msg} maxLength={CHAT_MAX_LEN} placeholder={myTurn ? "단어는 가운데 칸에 적어 주세요" : "채팅"} onChange={e => setMsg(e.target.value)} />
                <button className="btn-secondary" type="submit" disabled={sending}>보내기</button>
              </form>
            </div>
          </div>

          {/* ---------- 가운데: 입력 줄 ---------- */}
          <div className={styles.barWrap}>
            {myTurn ? (
              <form className={`${styles.wordBar} ${styles.wordBarLive}`} onSubmit={e => { e.preventDefault(); sendWord(); }}>
                <span className={styles.barTag}>내 차례!</span>
                <input
                  ref={wordRef} className={styles.barInput} value={word} maxLength={WORD_MAX_LEN + 2} autoComplete="off" enterKeyHint="send"
                  placeholder={`${view.nextChars.map(c => `‘${c}’`).join(" 또는 ")}(으)로 시작하는 단어`}
                  onChange={e => { setWord(e.target.value); if (wordError) setWordError(""); }}
                />
                <button className={styles.barBtn} type="submit" disabled={sending}>내기</button>
              </form>
            ) : between ? (
              <div className={styles.wordBar}>
                <span className={`${styles.barTag} ${styles.barTagIdle}`}>{view.status === "done" ? "다음 게임" : "대기실"}</span>
                {isHost ? (
                  <>
                    <span className={styles.barHint}>{notReady.length ? `준비 안 한 사람: ${notReady.map(m => m.nickname).join(", ")}` : view.members.length < WORDCHAIN_MIN_PLAYERS ? "같이 할 사람을 기다리는 중…" : "모두 준비됐어요!"}</span>
                    <button className={styles.barBtn} disabled={view.members.length < WORDCHAIN_MIN_PLAYERS || notReady.length > 0} onClick={() => act({ action: "start" })}>
                      {view.status === "done" ? "새 게임 시작" : "게임 시작"}
                    </button>
                  </>
                ) : (
                  <>
                    <span className={styles.barHint}>{iReady ? "준비 완료! 방장이 시작하길 기다리는 중…" : "‘준비 완료’를 눌러 주세요"}</span>
                    <button className={`${styles.barBtn} ${iReady ? styles.barBtnOff : ""}`} onClick={() => act({ action: "ready", ready: !iReady })}>
                      {iReady ? "준비 취소" : "✓ 준비 완료"}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className={styles.wordBar}>
                <span className={`${styles.barTag} ${styles.barTagIdle}`}>{view.status === "break" ? "쉬는 시간" : "기다리는 중"}</span>
                <span className={styles.barHint}>{barText}</span>
              </div>
            )}
            {myTurn && wordError && <div className={styles.wordError}>{wordError}</div>}
          </div>

          {/* ---------- 아래: 받침대 위 캐릭터 ---------- */}
          <div className={styles.podiums} style={{ ["--n" as string]: Math.max(order.length, 1) }}>
            {order.map(id => {
              const m = memberOf(id);
              if (!m) return null;
              const isTurn = view.status === "playing" && view.turnUserId === id;
              const out = inMatch && m.playing && !m.alive;
              const isChamp = view.status === "done" && view.champions.includes(id);
              const mine = id === myId;
              return (
                <div key={id} className={`${styles.podium} ${isTurn ? styles.podiumTurn : ""} ${out ? styles.podiumOut : ""} ${isChamp ? styles.podiumChamp : ""}`}>
                  <div className={styles.headArea}>
                    {isTurn && <span className={styles.turnTimer}>{(left / 1000).toFixed(1)}초</span>}
                    {bubbleUser === id && !isTurn && <span className={styles.bubble} key={lastWord}>{lastWord}</span>}
                    {isChamp && <span className={styles.crown}>👑</span>}
                    <Blob hue={hueOf(id)} out={out} happy={isChamp || (view.status === "break" && view.roundWinnerId === id)} talking={isTurn} />
                  </div>
                  <div className={styles.pillar}>
                    <div className={`${styles.cap} ${mine ? styles.capMe : ""}`}>{mine ? "나" : id === view.hostId ? "방장" : ""}</div>
                    <div className={styles.pName} title={m.nickname}>{m.nickname}</div>
                    <div className={styles.counter}>
                      <b>{String(m.wins).padStart(2, "0")}</b><span>/{view.winTarget}승</span>
                    </div>
                    <div className={styles.dots}>
                      {view.winTarget <= 10 && Array.from({ length: view.winTarget }, (_, k) => <i key={k} className={k < m.wins ? styles.dotOn : ""} />)}
                    </div>
                    {between && id !== view.hostId && <div className={m.ready ? styles.readyTag : styles.notReadyTag}>{m.ready ? "준비 완료" : "준비 전"}</div>}
                    {between && id === view.hostId && <div className={styles.hostTag}>👑 방장</div>}
                    {out && <div className={styles.outTag}>탈락</div>}
                  </div>
                </div>
              );
            })}
          </div>
          {spectators.length > 0 && <p className={styles.spec}>구경 중: {spectators.map(m => m.nickname).join(", ")} (다음 게임부터 참여)</p>}
        </div>

      </div>
    </div>
  );
}

// ------------------------------ 캐릭터 (말랑한 떡) ------------------------------

const HUES = [48, 200, 330, 140, 270, 20]; // 노랑 · 하늘 · 분홍 · 연두 · 보라 · 주황
const hueOf = (userId: number) => HUES[Math.abs(userId) % HUES.length];

function Blob({ hue, out, happy, talking }: { hue: number; out: boolean; happy: boolean; talking: boolean }) {
  return (
    <svg className={`${styles.blob} ${talking ? styles.blobTalk : ""} ${happy ? styles.blobHappy : ""}`} viewBox="0 0 100 90" aria-hidden>
      <defs>
        <radialGradient id={`bl-${hue}`} cx="40%" cy="30%" r="75%">
          <stop offset="0%" stopColor={`hsl(${hue} 100% 88%)`} />
          <stop offset="70%" stopColor={`hsl(${hue} 85% 66%)`} />
          <stop offset="100%" stopColor={`hsl(${hue} 70% 55%)`} />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="84" rx="30" ry="5" fill="rgba(0,0,0,.15)" />
      <path d="M50 8 C76 8 92 34 92 58 C92 76 76 84 50 84 C24 84 8 76 8 58 C8 34 24 8 50 8Z" fill={out ? "#c9ccd1" : `url(#bl-${hue})`} />
      <path d="M50 2 C52 6 52 10 50 12 C48 10 48 6 50 2Z" fill={out ? "#b5b8bd" : `hsl(${hue} 70% 55%)`} />
      {out ? (
        <g stroke="#555" strokeWidth="3" strokeLinecap="round">
          <path d="M33 44 l8 8 M41 44 l-8 8 M59 44 l8 8 M67 44 l-8 8" />
          <path d="M42 66 q8 -5 16 0" fill="none" />
        </g>
      ) : (
        <g>
          {happy
            ? <g stroke="#3a2a1c" strokeWidth="3.2" strokeLinecap="round" fill="none"><path d="M32 50 q5 -7 10 0" /><path d="M58 50 q5 -7 10 0" /></g>
            : <g fill="#3a2a1c"><ellipse cx="37" cy="49" rx="4.2" ry="5.5" /><ellipse cx="63" cy="49" rx="4.2" ry="5.5" /><circle cx="38.5" cy="47" r="1.5" fill="#fff" /><circle cx="64.5" cy="47" r="1.5" fill="#fff" /></g>}
          <ellipse cx="27" cy="60" rx="6" ry="3.5" fill="#ff8fa0" opacity=".55" />
          <ellipse cx="73" cy="60" rx="6" ry="3.5" fill="#ff8fa0" opacity=".55" />
          {talking
            ? <ellipse className={styles.mouth} cx="50" cy="62" rx="5" ry="4" fill="#7a2b2b" />
            : <path d="M44 60 q6 6 12 0" stroke="#3a2a1c" strokeWidth="2.6" strokeLinecap="round" fill="none" />}
        </g>
      )}
    </svg>
  );
}
