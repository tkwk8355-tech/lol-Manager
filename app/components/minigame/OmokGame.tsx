"use client";

// =============================================================
// 미니게임: 오목 (1대1 온라인 · 관전 가능 · 폰 가능)
// - 방 목록 → 방 입장(빈 자리에 자동 착석, 꽉 차면 관전) → 방장이 '대국 시작'
// - 15 × 15, 흑 먼저 · 5목 이상 승리 · 쌍삼 금지(흑백 모두) · 한 수 30초 · 기권
// - 판이 끝나면 멈춰 있다가 방장이 '다음 판 시작'(흑백 교대)을 눌러야 시작한다
// - 0.5초마다 서버에 살아 있다고 알리고 판을 받아온다. 내가 둔 수는 바로 화면에 그린다.
// - 판돈: 대국 전 방장 · 대국자가 금액을 고르고, 두 대국자가 동의해야 시작된다. 이긴 사람이 합계를 가져간다.
// - 방 목록 아래에 승률 순위(이번 주 / 전체)와 내 전적을 보여준다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import ProfileName from "../ProfileName";
import LiveChat from "./LiveChat";
import styles from "./OmokGame.module.css";
import { useRankPreview } from "./RankPreview";
import {
  BLACK, COLOR_NAME, OMOK_BET_OPTIONS, OMOK_SIZE, STAR_POINTS, TURN_MS, WHITE, cellName, isDoubleThree,
  type Color, type OmokRankRow, type OmokRoomSummary, type OmokRoomView,
} from "@/lib/omokShared";

const API = "/api/minigame/omok";
const SYNC_MS = 500;
const LIST_MS = 2_000;
const SOUND_KEY = "omok-sound";

const STATUS_LABEL: Record<OmokRoomView["status"], string> = { lobby: "대기 중", playing: "대국 중", done: "대국 끝" };
const END_LABEL: Record<NonNullable<OmokRoomView["endReason"]>, string> = {
  five: "5목 완성", resign: "기권", timeout: "시간 초과", left: "상대가 나감", full: "판이 가득 참",
};

const postOmok = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const getCtx = () => (audioCtx ??= new AudioContext());

/** 바둑돌 '딱' 소리: 짧은 노이즈 클릭 + 나무 울림 */
const playStone = () => {
  try {
    const ctx = getCtx();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.04);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.value = 0.9;
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t);
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.18, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(og).connect(ctx.destination);
    o.start(t); o.stop(t + 0.11);
  } catch { /* 무시 */ }
};

const playChime = (win: boolean) => {
  try {
    const ctx = getCtx();
    const t = ctx.currentTime;
    (win ? [523, 659, 784, 1047] : [392, 330, 262]).forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "triangle"; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.11 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.4);
    });
  } catch { /* 무시 */ }
};

// ------------------------------ 메인 ------------------------------

export default function OmokGame() {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const enter = useCallback((id: number) => { setNotice(""); setRoomId(id); }, []);
  const exit = useCallback((message?: string) => { setRoomId(null); setNotice(message ?? ""); }, []);
  return roomId === null ? <RoomList notice={notice} onEnter={enter} /> : <OmokRoom roomId={roomId} onExit={exit} />;
}

// ------------------------------ 방 목록 ------------------------------

function RoomList({ notice, onEnter }: { notice: string; onEnter: (id: number) => void }) {
  const [rooms, setRooms] = useState<OmokRoomSummary[]>([]);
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
    try { onEnter((await postOmok(body)).room.id); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className={styles.page}>
      <div className={styles.listHead}>
        <div>
          <h2 className={styles.title}><span className={styles.titleStones}><i className={styles.b} /><i className={styles.w} /></span> 오목</h2>
          <p className={styles.sub}>
            1대1 오목이에요. 흑이 먼저 두고, 가로·세로·대각선으로 5개를 먼저 이으면 이겨요.
            쌍삼(3-3)은 금지, 한 수에 {TURN_MS / 1000}초예요. 빈 자리가 없으면 관전으로 들어가요. 폰에서도 할 수 있어요.
          </p>
        </div>
        <form className={styles.createForm} onSubmit={e => { e.preventDefault(); run({ action: "create", name }); }}>
          <input className={styles.input} placeholder="방 이름 (선택)" value={name} maxLength={30} onChange={e => setName(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>+ 방 만들기</button>
        </form>
      </div>
      {error && <div className={styles.error}>{error}</div>}
      {rooms.length === 0 && <p className="ui-empty">열린 방이 없어요. 방을 만들고 상대를 불러 보세요.</p>}
      <div className={styles.roomList}>
        {rooms.map(r => (
          <div key={r.id} className={`ui-card ${styles.roomRow}`}>
            <div className={styles.roomMain}>
              <span className={styles.roomName}>{r.name}</span>
              <span className={styles.roomMeta}>
                <i className={styles.dotB} /> {r.black ?? "빈 자리"} <span className={styles.vs}>vs</span> <i className={styles.dotW} /> {r.white ?? "빈 자리"}
                <span className={styles.sep}>·</span> {r.memberCount}명
                {r.bet > 0 && <span className={styles.betTag}>판돈 {r.bet}P</span>}
              </span>
            </div>
            <span className={`${styles.badge} ${styles[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            <button className="btn-secondary" disabled={busy} onClick={() => run({ action: "join", roomId: r.id })}>
              {r.black && r.white ? "관전" : "입장"}
            </button>
          </div>
        ))}
      </div>
      <RankPanel />
    </div>
  );
}

// ------------------------------ 순위 ------------------------------

type RankResponse = {
  ranking: OmokRankRow[];
  me: (OmokRankRow & { rank: number | null }) | null;
  minGames: number;
};

function RankPanel() {
  const { user } = useAuth();
  const period = "all"; // 승률은 전체 기록 하나로만 본다
  const [data, setData] = useState<RankResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    fetch(`${API}?period=${period}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(j => { if (alive) setData(j); })
      .catch(() => { if (alive) { setData(null); setFailed(true); } });
    return () => { alive = false; };
  }, [period]);

  const me = data?.me;
  const { shown: shownRank, more: rankMore } = useRankPreview(data?.ranking ?? [], period);
  return (
    <section className={`ui-card ${styles.rank}`}>
      <div className={styles.rankHead}>
        <h3>🏆 오목 순위 <small>전체 승률 순</small></h3>
      </div>

      {me && (
        <div className={styles.myRecord}>
          <span>내 전적</span>
          <b>{me.wins}승 {me.losses}패{me.draws ? ` ${me.draws}무` : ""}</b>
          <span>승률 {me.winRate}%</span>
          <span className={styles.myRank}>{me.rank ? `${me.rank}위` : `${data!.minGames}판부터 순위에 올라가요 (${me.games}/${data!.minGames})`}</span>
        </div>
      )}

      {failed && <p className="ui-empty">순위를 불러오지 못했어요.</p>}
      {data && data.ranking.length === 0 && (
        <p className="ui-empty">아직 순위에 오른 사람이 없어요. {data.minGames}판 이상 두면 올라가요.</p>
      )}
      {data && data.ranking.length > 0 && (
        <ol className={styles.rankList}>
          {shownRank.map((r, i) => (
            <li key={r.userId} className={r.userId === user?.userId ? styles.rankMe : ""}>
              <span className={`${styles.rankNo} ${i < 3 ? styles[`top${i + 1}`] : ""}`}>{i + 1}</span>
              <span className={styles.rankName}><ProfileName userId={r.userId} nickname={r.nickname} size={20} /></span>
              <span className={styles.rankRecord}>{r.wins}승 {r.losses}패{r.draws ? ` ${r.draws}무` : ""}</span>
              <span className={styles.rankRate}>
                <b>{r.winRate}%</b>
                <i className={styles.rateBar}><i style={{ width: `${r.winRate}%` }} /></i>
              </span>
            </li>
          ))}
        </ol>
      )}
      {rankMore}
      {data && <p className={styles.help}>{data.minGames}판 이상 둔 사람만 순위에 올라가요 · 같은 승률이면 승수가 많은 순 · 나가면 패배로 기록돼요.</p>}
    </section>
  );
}

// ------------------------------ 대국실 ------------------------------

function OmokRoom({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [view, setView] = useState<OmokRoomView | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const [pending, setPending] = useState<number | null>(null); // 서버 응답 전에 먼저 그린 내 수
  const [sound, setSound] = useState(true);
  const [, setTick] = useState(0);
  const offsetRef = useRef(0);
  const prevRef = useRef<{ moveCount: number; status: string } | null>(null);
  const soundRef = useRef(true);
  const touchRef = useRef(false); // 터치면 한 번 눌러 미리 보고, 같은 칸을 한 번 더 눌러 둔다

  useEffect(() => {
    try { const s = localStorage.getItem(SOUND_KEY); if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; } } catch { /* 무시 */ }
  }, []);

  const apply = useCallback((room: OmokRoomView) => {
    offsetRef.current = room.serverNow - Date.now();
    const prev = prevRef.current;
    if (prev && soundRef.current) {
      if (room.moveCount > prev.moveCount) playStone();
      if (prev.status === "playing" && room.status === "done") {
        const myColor = room.seats[BLACK] === myId ? BLACK : room.seats[WHITE] === myId ? WHITE : null;
        setTimeout(() => playChime(!myColor || room.winner === myColor), 120);
      }
    }
    prevRef.current = { moveCount: room.moveCount, status: room.status };
    setView(room);
  }, [myId]);

  // 0.5초마다 동기화
  useEffect(() => {
    let running = true;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        const json = await postOmok({ action: "sync", roomId });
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

  const act = async (body: Record<string, unknown>) => {
    setError("");
    try { apply((await postOmok({ ...body, roomId })).room); } catch (err) { setError((err as Error).message); }
  };

  const myColor: Color | null = !view ? null : view.seats[BLACK] === myId ? BLACK : view.seats[WHITE] === myId ? WHITE : null;
  const myTurn = !!view && view.status === "playing" && myColor === view.turn && pending === null;

  const place = async (idx: number) => {
    if (!view || !myTurn || view.board[idx] !== 0) return;
    if (isDoubleThree(view.board, idx, myColor!)) { setError("쌍삼(3-3)은 둘 수 없어요."); return; }
    try { getCtx().resume(); } catch { /* 무시 */ }
    setError("");
    setPending(idx);
    if (soundRef.current) playStone();
    prevRef.current = prevRef.current && { ...prevRef.current, moveCount: prevRef.current.moveCount + 1 }; // 내 돌 소리 중복 방지
    try {
      apply((await postOmok({ action: "place", roomId, idx })).room);
    } catch (err) {
      setError((err as Error).message);
      if (prevRef.current) prevRef.current.moveCount--;
    } finally {
      setPending(null);
    }
  };

  const leave = async () => {
    await postOmok({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });

  if (!view) return <div className={styles.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const now = Date.now() + offsetRef.current;
  const isHost = view.hostId === myId;
  const memberOf = (id: number | null) => (id === null ? null : view.members.find(m => m.userId === id) ?? null);
  const spectators = view.members.filter(m => m.userId !== view.seats[BLACK] && m.userId !== view.seats[WHITE]);
  const left = Math.max(0, view.turnEndsAt - now);
  const winLine = new Set(view.winLine ?? []);
  const canSeat = view.status !== "playing";
  const board = pending !== null ? view.board.map((v, i) => (i === pending ? myColor! : v)) : view.board;
  const forbiddenHover = hover !== null && myTurn && board[hover] === 0 && isDoubleThree(board, hover, myColor!);

  // 준비: 방장이 아닌 대국자는 '준비 완료'를 눌러야 방장이 시작할 수 있다 (판돈이 있으면 준비 = 판돈 동의)
  const seatedIds = [view.seats[BLACK], view.seats[WHITE]].filter((v): v is number => v !== null);
  const readyList = view.ready ?? [];
  const readyWaiting = seatedIds.filter(id => id !== view.hostId && !readyList.includes(id));
  const iReady = myId !== null && readyList.includes(myId);
  const showReadyBtn = canSeat && !view.starting && !!myColor && !isHost;
  const nickOf = (id: number) => memberOf(id)?.nickname ?? "";
  const canEditBet = view.status !== "playing" && !view.starting && (isHost || !!myColor);

  let headline = "";
  if (view.starting) headline = "판돈을 걷는 중…";
  else if (view.status === "lobby") {
    headline = !(view.seats[BLACK] && view.seats[WHITE]) ? "상대를 기다리는 중…"
      : readyWaiting.length ? (myId !== null && readyWaiting.includes(myId) ? "‘준비 완료’를 눌러 주세요" : `${readyWaiting.map(nickOf).join(", ")} 님의 준비 완료를 기다리는 중…`)
      : isHost ? "모두 준비됐어요. ‘대국 시작’을 눌러 주세요." : "준비 완료! 방장이 시작하길 기다리는 중…";
  }
  else if (view.status === "playing") headline = myColor ? (view.turn === myColor ? "내 차례예요!" : "상대가 생각 중…") : `${COLOR_NAME[view.turn]} 차례`;
  else if (view.winner) {
    const w = memberOf(view.seats[view.winner]);
    headline = myColor ? (view.winner === myColor ? "이겼어요! 🎉" : "졌어요") : `${w?.nickname ?? COLOR_NAME[view.winner]} 승리`;
    headline += ` · ${END_LABEL[view.endReason!]}`;
  } else headline = "무승부";

  // ---- 판 (SVG) ----
  const CELL = 40, PAD = 28, SIZE_PX = PAD * 2 + CELL * (OMOK_SIZE - 1);
  const pos = (i: number) => PAD + i * CELL;

  const seatCard = (color: Color) => {
    const m = memberOf(view.seats[color]);
    const active = view.status === "playing" && view.turn === color;
    const mine = myColor === color;
    return (
      <div className={`${styles.seat} ${active ? styles.seatActive : ""} ${view.status === "done" && view.winner === color ? styles.seatWin : ""}`}>
        <i className={color === BLACK ? styles.stoneB : styles.stoneW} />
        <div className={styles.seatMain}>
          <small>{COLOR_NAME[color]}{mine ? " · 나" : ""}</small>
          {m ? <ProfileName userId={m.userId} nickname={m.nickname} size={22} suffix={m.userId === view.hostId ? " 👑" : ""} /> : <span className={styles.empty}>빈 자리</span>}
          {m && m.wins > 0 && <em className={styles.wins}>{m.wins}승</em>}
          {m && canSeat && m.userId !== view.hostId && (
            <span className={readyList.includes(m.userId) ? styles.agreeOk : styles.agreeWait}>{readyList.includes(m.userId) ? "✓ 준비 완료" : "… 준비 전"}</span>
          )}
        </div>
        {active && (
          <div className={styles.timer}>
            <b className={left < 10_000 ? styles.hurry : ""}>{Math.ceil(left / 1000)}</b>
            <span className={styles.timerBar}><i style={{ width: `${(left / TURN_MS) * 100}%` }} /></span>
          </div>
        )}
        {canSeat && !m && <button className="btn-secondary" onClick={() => act({ action: "sit", color })}>앉기</button>}
        {canSeat && mine && <button className={`btn-secondary ${styles.small}`} onClick={() => act({ action: "sit", color: null })}>일어나기</button>}
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <div className={styles.roomBar}>
        <button className="btn-secondary" onClick={leave}>← 나가기</button>
        <span className={styles.roomTitle}>{view.name}</span>
        <span className={`${styles.badge} ${styles[view.status]}`}>{STATUS_LABEL[view.status]}</span>
        <span className={styles.spacer} />
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>
      {error && <div className={styles.error}>{error}</div>}

      {/* 넓은 화면이면 채팅은 판 오른쪽 바깥 여백에 붙는다 (판 위치·크기는 그대로) */}
      <div className={styles.playArea}>
      <div className={styles.layout}>
        <div className={styles.boardWrap}>
          <svg
            viewBox={`0 0 ${SIZE_PX} ${SIZE_PX}`}
            className={`${styles.board} ${myTurn ? styles.boardLive : ""}`}
            onMouseLeave={() => { if (!touchRef.current) setHover(null); }}
            onPointerDown={e => { touchRef.current = e.pointerType !== "mouse"; }}
          >
            <defs>
              <radialGradient id="omok-b" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#6a6a6a" /><stop offset="45%" stopColor="#202020" /><stop offset="100%" stopColor="#050505" />
              </radialGradient>
              <radialGradient id="omok-w" cx="35%" cy="30%" r="75%">
                <stop offset="0%" stopColor="#ffffff" /><stop offset="70%" stopColor="#e9e6df" /><stop offset="100%" stopColor="#b9b4a8" />
              </radialGradient>
              <filter id="omok-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="1.5" dy="2.5" stdDeviation="1.6" floodOpacity="0.45" />
              </filter>
            </defs>
            <rect x="0" y="0" width={SIZE_PX} height={SIZE_PX} rx="10" className={styles.wood} />
            {Array.from({ length: OMOK_SIZE }, (_, i) => (
              <g key={i} className={styles.grid}>
                <line x1={pos(0)} y1={pos(i)} x2={pos(OMOK_SIZE - 1)} y2={pos(i)} />
                <line x1={pos(i)} y1={pos(0)} x2={pos(i)} y2={pos(OMOK_SIZE - 1)} />
              </g>
            ))}
            {STAR_POINTS.map(([x, y]) => <circle key={`${x}-${y}`} cx={pos(x)} cy={pos(y)} r={4} className={styles.star} />)}

            {board.map((v, i) => {
              const x = pos(i % OMOK_SIZE), y = pos(Math.floor(i / OMOK_SIZE));
              return (
                <g key={i}>
                  {v !== 0 && (
                    <circle cx={x} cy={y} r={CELL * 0.45} fill={v === BLACK ? "url(#omok-b)" : "url(#omok-w)"} filter="url(#omok-shadow)"
                            className={`${i === view.lastMove || i === pending ? styles.drop : ""} ${winLine.has(i) ? styles.winStone : ""}`} />
                  )}
                  {v === 0 && hover === i && myTurn && (
                    forbiddenHover
                      ? <g className={styles.forbid}><line x1={x - 9} y1={y - 9} x2={x + 9} y2={y + 9} /><line x1={x + 9} y1={y - 9} x2={x - 9} y2={y + 9} /></g>
                      : <circle cx={x} cy={y} r={CELL * 0.45} fill={myColor === BLACK ? "url(#omok-b)" : "url(#omok-w)"} opacity={0.45} />
                  )}
                  <rect
                    x={x - CELL / 2} y={y - CELL / 2} width={CELL} height={CELL} fill="transparent"
                    onMouseEnter={() => { if (!touchRef.current) setHover(i); }}
                    onClick={() => { if (touchRef.current && hover !== i) { setHover(i); return; } place(i); }}
                    style={{ cursor: myTurn && v === 0 ? "pointer" : "default" }}
                  />
                </g>
              );
            })}
            {view.lastMove !== null && view.board[view.lastMove] !== 0 && (
              <circle cx={pos(view.lastMove % OMOK_SIZE)} cy={pos(Math.floor(view.lastMove / OMOK_SIZE))} r={5}
                      className={view.board[view.lastMove] === BLACK ? styles.lastOnB : styles.lastOnW} pointerEvents="none" />
            )}
            {view.winLine && view.winLine.length > 1 && (
              <line
                x1={pos(view.winLine[0] % OMOK_SIZE)} y1={pos(Math.floor(view.winLine[0] / OMOK_SIZE))}
                x2={pos(view.winLine[view.winLine.length - 1] % OMOK_SIZE)} y2={pos(Math.floor(view.winLine[view.winLine.length - 1] / OMOK_SIZE))}
                className={styles.winLine} pointerEvents="none"
              />
            )}
          </svg>
        </div>

        <aside className={styles.side}>
          <div className={`${styles.headline} ${myTurn ? styles.headlineTurn : ""}`}>{headline}</div>
          {seatCard(BLACK)}
          {seatCard(WHITE)}

          <div className={`${styles.betBox} ${view.bet > 0 ? styles.betOn : ""}`}>
            <div className={styles.betHead}>
              <span>💰 판돈</span>
              <b>
                {view.bet === 0 ? "없음"
                  : view.status === "playing" ? `${view.bet}P × 2 = ${view.bet * 2}P 걸림`
                  : `한 사람당 ${view.bet}P`}
              </b>
            </div>
            {canEditBet && (
              <div className={styles.betOptions}>
                {OMOK_BET_OPTIONS.map(v => (
                  <button key={v} type="button" className={v === view.bet ? styles.betPick : ""}
                          onClick={() => v !== view.bet && act({ action: "bet", bet: v })}>
                    {v === 0 ? "없음" : `${v}P`}
                  </button>
                ))}
              </div>
            )}
            {view.bet > 0 && view.status !== "playing" && (
              <>
                <div className={styles.betAgree}>
                  {([BLACK, WHITE] as const).map(c => {
                    const m = memberOf(view.seats[c]);
                    if (!m) return <span key={c} className={styles.empty}>{COLOR_NAME[c]} 빈 자리</span>;
                    const ok = view.betAgreed.includes(m.userId);
                    return <span key={c} className={ok ? styles.agreeOk : styles.agreeWait}>{ok ? "✓" : "…"} {m.nickname}</span>;
                  })}
                </div>
                <small className={styles.betNote}>‘준비 완료’를 누르면 판돈에 동의한 걸로 쳐요. 시작할 때 두 사람 모두 {view.bet}P씩 빠지고, 이긴 사람이 {view.bet * 2}P를 가져가요. 무승부면 돌려받아요.</small>
              </>
            )}
          </div>

          <div className={styles.actions}>
            {showReadyBtn && (
              <button className={iReady ? "btn-secondary" : "btn-primary"} onClick={() => act({ action: "ready", ready: !iReady })}>
                {iReady ? "준비 취소" : `✓ 준비 완료${view.bet > 0 ? ` (판돈 ${view.bet}P)` : ""}`}
              </button>
            )}
            {isHost && view.status === "lobby" && (
              <button className="btn-primary" disabled={!view.seats[BLACK] || !view.seats[WHITE] || readyWaiting.length > 0 || view.starting}
                      onClick={() => act({ action: "start" })}>
                ▶ 대국 시작{view.bet > 0 ? ` (판돈 ${view.bet}P)` : ""}
              </button>
            )}
            {view.status === "done" && isHost && readyWaiting.length > 0 && view.seats[BLACK] && view.seats[WHITE] && (
              <small className={styles.betNote}>{readyWaiting.map(nickOf).join(", ")} 님이 ‘준비 완료’를 누르면 다음 판을 시작할 수 있어요.</small>
            )}
            {view.status === "done" && isHost && (
              <button className="btn-primary" disabled={!view.seats[BLACK] || !view.seats[WHITE] || readyWaiting.length > 0 || view.starting}
                      onClick={() => act({ action: "rematch" })}>
                ▶ 다음 판 시작 (흑백 교대){view.bet > 0 ? ` · ${view.bet}P` : ""}
              </button>
            )}
            {view.status === "done" && !isHost && (
              <small className={styles.betNote}>
                {view.seats[BLACK] && view.seats[WHITE] ? "대국자가 ‘준비 완료’를 누르고 방장이 ‘다음 판 시작’을 누르면 흑백을 바꿔서 시작해요." : "다음 판을 하려면 흑·백 자리에 두 명이 앉아야 해요."}
              </small>
            )}
            {view.status === "playing" && myColor && (
              <button className="btn-secondary" onClick={() => { if (confirm("정말 기권할까요?")) act({ action: "resign" }); }}>🏳️ 기권</button>
            )}
          </div>

          <div className={styles.info}>
            <span>수 {view.moveCount}{view.lastMove !== null ? ` · 마지막 ${cellName(view.lastMove)}` : ""}</span>
            {forbiddenHover && <span className={styles.forbidText}>✕ 쌍삼 자리예요</span>}
            {!forbiddenHover && myTurn && touchRef.current && hover !== null && <span>같은 칸을 한 번 더 누르면 둬요</span>}
          </div>

          <div className={styles.spectators}>
            <small>관전 {spectators.length}명</small>
            <div className={styles.specList}>
              {spectators.map(m => (
                <span key={m.userId} className={styles.specChip}>
                  <ProfileName userId={m.userId} nickname={m.nickname} size={18} suffix={m.userId === view.hostId ? " 👑" : ""} />
                </span>
              ))}
            </div>
          </div>
          <p className={styles.help}>흑 먼저 · 5목 이상 승리 · 쌍삼 금지 · 한 수 {TURN_MS / 1000}초 · 대국이 끝나면 자리를 바꿀 수 있어요. 대국 중에 나가거나 15초 넘게 끊기면 패배로 기록돼요.</p>
        </aside>
      </div>
      <LiveChat game="omok" roomId={roomId} side />
      </div>
    </div>
  );
}
