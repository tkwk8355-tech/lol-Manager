"use client";

// =============================================================
// 미니게임: 장기 (1대1 온라인 · 관전 가능 · 폰 가능) — 오목과 같은 흐름
// - 방 목록 → 방 입장(빈 자리에 자동 착석, 꽉 차면 관전) → 방장이 '대국 시작'
// - 시작하면 먼저 상차림(마 · 상 위치)을 각자 고른다. 둘 다 고르면(또는 시간이 다 되면) 대국 시작.
// - 초 먼저 · 기물을 누르면 갈 수 있는 곳이 보이고, 그 칸을 누르면 둔다. 한 수 60초 · 기권 · 한 판 더(초한 교대)
// - 내가 한이면 판을 뒤집어서 내 진영이 항상 아래에 오게 그린다.
// - 판돈: 대국 전 방장 · 대국자가 금액을 고르고, 두 대국자가 동의해야 시작된다. 이긴 사람이 합계를 가져간다.
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import ProfileName from "../ProfileName";
import LiveChat from "./LiveChat";
import styles from "./JanggiGame.module.css";
import { useRankPreview } from "./RankPreview";
import {
  BACK_ROW, CHO, DEFAULT_FORMATION, FORMATIONS, FORMATION_SLOTS, HAN, JANGGI_BET_OPTIONS, JANGGI_COLS, JANGGI_ROWS, KING,
  MAX_MOVES, PIECE_HANGUL, PIECE_HANJA, SETUP_MS, SIDE_NAME, TURN_MS,
  applyMove, idxOf, initialBoard, legalMovesFrom, lostPieces, materialScore, other, sideOf, typeOf,
  type Formation, type JanggiRankRow, type JanggiRoomSummary, type JanggiRoomView, type Piece, type PieceType, type Side,
} from "@/lib/janggiShared";

const API = "/api/minigame/janggi";
const SYNC_MS = 500;
const LIST_MS = 2_000;
const SOUND_KEY = "janggi-sound";
const LABEL_KEY = "janggi-hangul";

const STATUS_LABEL: Record<JanggiRoomView["status"], string> = { lobby: "대기 중", setup: "상차림", playing: "대국 중", done: "대국 끝" };
const END_LABEL: Record<NonNullable<JanggiRoomView["endReason"]>, string> = {
  checkmate: "외통", resign: "기권", timeout: "시간 초과", left: "상대가 나감", stalemate: "둘 수 없음", limit: `${MAX_MOVES}수 · 점수`,
};

const postJanggi = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const getCtx = () => (audioCtx ??= new AudioContext());

/** 나무 기물 '탁' 소리 (잡으면 조금 더 세게) */
const playClack = (capture = false) => {
  try {
    const ctx = getCtx();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 5);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = capture ? 1300 : 1700; bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = capture ? 1.2 : 0.85;
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t);
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(capture ? 300 : 380, t);
    o.frequency.exponentialRampToValueAtTime(capture ? 160 : 220, t + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.22, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(og).connect(ctx.destination);
    o.start(t); o.stop(t + 0.13);
  } catch { /* 무시 */ }
};

const playCheck = () => {
  try {
    const ctx = getCtx();
    const t = ctx.currentTime;
    [880, 660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "square"; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.06, t + i * 0.12 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.11);
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.12);
    });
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

// ------------------------------ 기물 그림 ------------------------------

const SIDE_COLOR: Record<Side, string> = { 1: "#1f5fb4", 2: "#c3312a" };
const pieceRadius = (t: PieceType) => (t === KING ? 27 : t === 2 || t === 7 ? 18 : 23);
const octagon = (r: number) => {
  const pts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    pts.push(`${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(" ");
};

/** 기물 하나 (0,0 중심). hidden이면 상대가 아직 고르는 중인 '?' 기물 */
function PieceShape({ side, type, hangul, hidden, scale = 1 }: { side: Side; type: PieceType; hangul: boolean; hidden?: boolean; scale?: number }) {
  const r = pieceRadius(type) * scale;
  const label = hidden ? "?" : (hangul ? PIECE_HANGUL : PIECE_HANJA)[side][type];
  return (
    <>
      <polygon points={octagon(r)} className={styles.pieceBody} filter="url(#jg-shadow)" />
      <polygon points={octagon(r * 0.84)} fill="none" stroke={SIDE_COLOR[side]} strokeWidth={1.4 * scale} opacity={0.55} />
      <text
        x={0} y={0} textAnchor="middle" dominantBaseline="central" fill={SIDE_COLOR[side]}
        fontSize={r * (hangul || hidden ? 0.95 : 1.08)} className={styles.pieceText}
      >
        {label}
      </text>
    </>
  );
}

/** 옆 패널용 작은 기물 */
const MiniPiece = ({ side, type, hangul, size = 26 }: { side: Side; type: PieceType; hangul: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="-28 -28 56 56" className={styles.mini} aria-hidden>
    <PieceShape side={side} type={type} hangul={hangul} scale={27 / pieceRadius(type)} />
  </svg>
);

// ------------------------------ 메인 ------------------------------

export default function JanggiGame() {
  const [roomId, setRoomId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const enter = useCallback((id: number) => { setNotice(""); setRoomId(id); }, []);
  const exit = useCallback((message?: string) => { setRoomId(null); setNotice(message ?? ""); }, []);
  return roomId === null ? <RoomList notice={notice} onEnter={enter} /> : <JanggiRoom roomId={roomId} onExit={exit} />;
}

// ------------------------------ 방 목록 ------------------------------

function RoomList({ notice, onEnter }: { notice: string; onEnter: (id: number) => void }) {
  const [rooms, setRooms] = useState<JanggiRoomSummary[]>([]);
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
    try { onEnter((await postJanggi(body)).room.id); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className={styles.page}>
      <div className={styles.listHead}>
        <div>
          <h2 className={styles.title}>
            <span className={styles.titlePieces}><MiniPiece side={CHO} type={KING} hangul={false} size={26} /><MiniPiece side={HAN} type={KING} hangul={false} size={26} /></span>
            장기
          </h2>
          <p className={styles.sub}>
            1대1 장기예요. 시작하면 각자 상차림(마·상 자리)을 고르고, 초가 먼저 둬요. 상대 궁을 외통으로 몰면 이겨요.
            한 수에 {TURN_MS / 1000}초, 포인트를 걸 수도 있어요. 빈 자리가 없으면 관전으로 들어가요. 폰에서도 돼요.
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
                <i className={styles.dotCho} /> {r.cho ?? "빈 자리"} <span className={styles.vs}>vs</span> <i className={styles.dotHan} /> {r.han ?? "빈 자리"}
                <span className={styles.sep}>·</span> {r.memberCount}명
                {r.bet > 0 && <span className={styles.betTag}>판돈 {r.bet}P</span>}
              </span>
            </div>
            <span className={`${styles.badge} ${styles[r.status]}`}>{STATUS_LABEL[r.status]}</span>
            <button className="btn-secondary" disabled={busy} onClick={() => run({ action: "join", roomId: r.id })}>
              {r.cho && r.han ? "관전" : "입장"}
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
  ranking: JanggiRankRow[];
  me: (JanggiRankRow & { rank: number | null }) | null;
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
        <h3>🏆 장기 순위 <small>전체 승률 순</small></h3>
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

function JanggiRoom({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [view, setView] = useState<JanggiRoomView | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState<{ from: number; to: number } | null>(null);
  const [myFormation, setMyFormation] = useState<Formation | null>(null); // 상차림에서 내가 고른 것 (서버는 상대에게 숨긴다)
  const [flash, setFlash] = useState<{ text: string; key: number } | null>(null);
  const [sound, setSound] = useState(true);
  const [hangul, setHangul] = useState(false);
  const [, setTick] = useState(0);
  const offsetRef = useRef(0);
  const prevRef = useRef<{ moveCount: number; status: string; inCheck: Side | null; board: Piece[] } | null>(null);
  const soundRef = useRef(true);

  useEffect(() => {
    try {
      const s = localStorage.getItem(SOUND_KEY);
      if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; }
      setHangul(localStorage.getItem(LABEL_KEY) === "1");
    } catch { /* 무시 */ }
  }, []);

  const showFlash = (text: string) => setFlash({ text, key: Date.now() });
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1400);
    return () => clearTimeout(t);
  }, [flash]);

  const apply = useCallback((room: JanggiRoomView) => {
    offsetRef.current = room.serverNow - Date.now();
    const prev = prevRef.current;
    if (prev) {
      const moved = room.moveCount > prev.moveCount;
      if (moved && soundRef.current && room.lastMove) playClack(prev.board[room.lastMove.to] !== 0);
      if (moved && room.inCheck) { showFlash("장군!"); if (soundRef.current) setTimeout(playCheck, 90); }
      else if (moved && prev.inCheck && !room.inCheck && room.status === "playing") showFlash("멍군!");
      if (prev.status === "setup" && room.status === "playing") showFlash("대국 시작!");
      if (prev.status !== "done" && room.status === "done") {
        const mine = room.seats[CHO] === myId ? CHO : room.seats[HAN] === myId ? HAN : null;
        if (room.endReason === "checkmate") showFlash("외통!");
        if (soundRef.current) setTimeout(() => playChime(!mine || room.winner === mine), 160);
      }
    }
    if (room.status === "lobby" || (prev && prev.status !== "setup" && room.status === "setup")) setMyFormation(null);
    prevRef.current = { moveCount: room.moveCount, status: room.status, inCheck: room.inCheck, board: room.board };
    setView(room);
  }, [myId]);

  useEffect(() => {
    let running = true;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        const json = await postJanggi({ action: "sync", roomId });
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
    try { apply((await postJanggi({ ...body, roomId })).room); } catch (err) { setError((err as Error).message); }
  };

  const mySide: Side | null = !view ? null : view.seats[CHO] === myId ? CHO : view.seats[HAN] === myId ? HAN : null;
  const myTurn = !!view && view.status === "playing" && mySide === view.turn && pending === null;
  useEffect(() => { if (!myTurn) setSelected(null); }, [myTurn]);

  const board: Piece[] = !view ? [] : pending ? applyMove(view.board, pending.from, pending.to) : view.board;
  const legal = selected !== null && myTurn ? legalMovesFrom(board, selected) : [];

  const move = async (from: number, to: number) => {
    if (!view) return;
    try { getCtx().resume(); } catch { /* 무시 */ }
    setError("");
    setSelected(null);
    setPending({ from, to });
    if (soundRef.current) playClack(view.board[to] !== 0);
    // 내 수 소리가 두 번 나지 않게 미리 한 수 센다
    if (prevRef.current) prevRef.current = { ...prevRef.current, moveCount: prevRef.current.moveCount + 1, board: applyMove(view.board, from, to) };
    try {
      apply((await postJanggi({ action: "move", roomId, from, to })).room);
    } catch (err) {
      setError((err as Error).message);
      if (prevRef.current) prevRef.current = { ...prevRef.current, moveCount: prevRef.current.moveCount - 1, board: view.board };
    } finally {
      setPending(null);
    }
  };

  const clickPoint = (idx: number) => {
    if (!myTurn) return;
    if (selected !== null && legal.includes(idx)) { move(selected, idx); return; }
    if (sideOf(board[idx]) === mySide) {
      try { getCtx().resume(); } catch { /* 무시 */ }
      setSelected(selected === idx ? null : idx);
      return;
    }
    setSelected(null);
  };

  const pickFormation = (f: Formation) => {
    setMyFormation(f);
    act({ action: "formation", formation: f });
  };

  const leave = async () => {
    await postJanggi({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });
  const toggleHangul = () => setHangul(h => {
    try { localStorage.setItem(LABEL_KEY, !h ? "1" : "0"); } catch { /* 무시 */ }
    return !h;
  });

  if (!view) return <div className={styles.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const now = Date.now() + offsetRef.current;
  const isHost = view.hostId === myId;
  const memberOf = (id: number | null) => (id === null ? null : view.members.find(m => m.userId === id) ?? null);
  const spectators = view.members.filter(m => m.userId !== view.seats[CHO] && m.userId !== view.seats[HAN]);
  const turnLeft = Math.max(0, view.turnEndsAt - now);
  const setupLeft = Math.max(0, view.setupEndsAt - now);
  const inSetup = view.status === "setup";
  const canSeat = view.status === "lobby" || view.status === "done";

  // 상차림 중에는 미리보기 판: 내 쪽은 내가 고른 상차림, 상대 쪽 마·상 자리는 '?'
  const hiddenCells = new Set<number>();
  let shownBoard = board;
  if (inSetup) {
    const pick = (s: Side) => (s === mySide ? myFormation ?? DEFAULT_FORMATION : DEFAULT_FORMATION);
    shownBoard = initialBoard(pick(CHO), pick(HAN));
    for (const s of [CHO, HAN] as Side[]) {
      if (s !== mySide) FORMATION_SLOTS[s].forEach(x => hiddenCells.add(idxOf(x, BACK_ROW[s])));
    }
  }
  if (view.status === "lobby") shownBoard = initialBoard(DEFAULT_FORMATION, DEFAULT_FORMATION);

  // 판돈
  const seatedIds = [view.seats[CHO], view.seats[HAN]].filter((v): v is number => v !== null);
  // 준비: 방장이 아닌 대국자는 '준비 완료'를 눌러야 방장이 시작할 수 있다 (판돈이 있으면 준비 = 판돈 동의)
  const readyList = view.ready ?? [];
  const readyWaiting = seatedIds.filter(id => id !== view.hostId && !readyList.includes(id));
  const iReady = myId !== null && readyList.includes(myId);
  const showReadyBtn = canSeat && !view.starting && !!mySide && !isHost;
  const nickOf = (id: number) => memberOf(id)?.nickname ?? "";
  const canEditBet = canSeat && !view.starting && (isHost || !!mySide);

  let headline = "";
  if (view.starting) headline = "판돈을 걷는 중…";
  else if (view.status === "lobby") {
    headline = !(view.seats[CHO] && view.seats[HAN]) ? "상대를 기다리는 중…"
      : readyWaiting.length ? (myId !== null && readyWaiting.includes(myId) ? "‘준비 완료’를 눌러 주세요" : `${readyWaiting.map(nickOf).join(", ")} 님의 준비 완료를 기다리는 중…`)
      : isHost ? "모두 준비됐어요. ‘대국 시작’을 눌러 주세요." : "준비 완료! 방장이 시작하길 기다리는 중…";
  } else if (inSetup) {
    headline = !mySide ? "두 사람이 상차림을 고르는 중…"
      : view.formationDone[mySide] ? "상대가 상차림을 고르는 중…" : "상차림을 골라 주세요";
  } else if (view.status === "playing") {
    if (mySide) headline = view.turn === mySide ? (view.inCheck === mySide ? "장군! 궁을 지키세요" : "내 차례예요!") : "상대가 생각 중…";
    else headline = `${SIDE_NAME[view.turn]} 차례${view.inCheck ? " · 장군" : ""}`;
  } else if (view.winner) {
    const w = memberOf(view.seats[view.winner]);
    headline = mySide ? (view.winner === mySide ? "이겼어요! 🎉" : "졌어요") : `${w?.nickname ?? SIDE_NAME[view.winner]} 승리`;
    headline += ` · ${END_LABEL[view.endReason!]}`;
  } else headline = "무승부";

  // ---- 판 (SVG) ----
  const flip = mySide === HAN; // 한이면 뒤집어서 내 진영을 아래로
  const CELL = 64, PAD = 44;
  const W = PAD * 2 + CELL * (JANGGI_COLS - 1), H = PAD * 2 + CELL * (JANGGI_ROWS - 1);
  const px = (x: number) => PAD + (flip ? JANGGI_COLS - 1 - x : x) * CELL;
  const py = (y: number) => PAD + (flip ? JANGGI_ROWS - 1 - y : y) * CELL;
  const cx = (i: number) => px(i % JANGGI_COLS);
  const cy = (i: number) => py(Math.floor(i / JANGGI_COLS));
  const checkedKing = view.status === "playing" && view.inCheck ? board.indexOf(view.inCheck * 10 + KING) : -1;
  const lastMove = pending ?? view.lastMove;

  const seatCard = (side: Side) => {
    const m = memberOf(view.seats[side]);
    const active = view.status === "playing" && view.turn === side;
    const mine = mySide === side;
    const lost = view.status === "playing" || view.status === "done" ? lostPieces(board, other(side)) : [];
    const score = materialScore(board, side);
    return (
      <div className={`${styles.seat} ${active ? styles.seatActive : ""} ${view.status === "done" && view.winner === side ? styles.seatWin : ""}`}>
        <MiniPiece side={side} type={KING} hangul={hangul} size={34} />
        <div className={styles.seatMain}>
          <small>
            {SIDE_NAME[side]}{side === CHO ? " · 먼저" : " · 덤 1.5"}{mine ? " · 나" : ""}
            {(view.status === "playing" || view.status === "done") && <span className={styles.score}> · {score}점</span>}
          </small>
          {m ? <ProfileName userId={m.userId} nickname={m.nickname} size={22} suffix={m.userId === view.hostId ? " 👑" : ""} /> : <span className={styles.empty}>빈 자리</span>}
          {m && m.wins > 0 && <em className={styles.wins}>{m.wins}승</em>}
          {lost.length > 0 && (
            <div className={styles.captured} title="잡은 기물">
              {lost.map((t, i) => <MiniPiece key={i} side={other(side)} type={t} hangul={hangul} size={18} />)}
            </div>
          )}
          {inSetup && <span className={view.formationDone[side] ? styles.agreeOk : styles.agreeWait}>{view.formationDone[side] ? "✓ 상차림 완료" : "… 고르는 중"}</span>}
          {m && canSeat && m.userId !== view.hostId && (
            <span className={readyList.includes(m.userId) ? styles.agreeOk : styles.agreeWait}>{readyList.includes(m.userId) ? "✓ 준비 완료" : "… 준비 전"}</span>
          )}
        </div>
        {active && (
          <div className={styles.timer}>
            <b className={turnLeft < 10_000 ? styles.hurry : ""}>{Math.ceil(turnLeft / 1000)}</b>
            <span className={styles.timerBar}><i style={{ width: `${(turnLeft / TURN_MS) * 100}%` }} /></span>
          </div>
        )}
        {canSeat && !m && <button className="btn-secondary" onClick={() => act({ action: "sit", side })}>앉기</button>}
        {canSeat && mine && <button className={`btn-secondary ${styles.small}`} onClick={() => act({ action: "sit", side: null })}>일어나기</button>}
      </div>
    );
  };

  // 위쪽에 상대(또는 한), 아래쪽에 나(또는 초)
  const bottomSide: Side = flip ? HAN : CHO;

  return (
    <div className={styles.page}>
      <div className={styles.roomBar}>
        <button className="btn-secondary" onClick={leave}>← 나가기</button>
        <span className={styles.roomTitle}>{view.name}</span>
        <span className={`${styles.badge} ${styles[view.status]}`}>{STATUS_LABEL[view.status]}</span>
        <span className={styles.spacer} />
        <button className="btn-secondary" onClick={toggleHangul} title="기물 글자">{hangul ? "한글" : "漢字"}</button>
        <button className="btn-secondary" onClick={toggleSound} title="소리">{sound ? "🔊" : "🔇"}</button>
      </div>
      {error && <div className={styles.error}>{error}</div>}

      {/* 넓은 화면이면 채팅은 판 오른쪽 바깥 여백에 붙는다 (판 위치·크기는 그대로) */}
      <div className={styles.playArea}>
      <div className={styles.layout}>
        <div className={styles.boardWrap}>
          <svg viewBox={`0 0 ${W} ${H}`} className={`${styles.board} ${myTurn ? styles.boardLive : ""}`}>
            <defs>
              <filter id="jg-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow dx="1.2" dy="2.4" stdDeviation="1.6" floodOpacity="0.45" />
              </filter>
            </defs>
            <rect x="0" y="0" width={W} height={H} rx="10" className={styles.wood} />
            <g className={styles.grid}>
              {Array.from({ length: JANGGI_ROWS }, (_, y) => <line key={`h${y}`} x1={px(0)} y1={py(y)} x2={px(8)} y2={py(y)} />)}
              {Array.from({ length: JANGGI_COLS }, (_, x) => <line key={`v${x}`} x1={px(x)} y1={py(0)} x2={px(x)} y2={py(9)} />)}
              {[0, 7].map(y0 => (
                <g key={y0}>
                  <line x1={px(3)} y1={py(y0)} x2={px(5)} y2={py(y0 + 2)} />
                  <line x1={px(5)} y1={py(y0)} x2={px(3)} y2={py(y0 + 2)} />
                </g>
              ))}
            </g>

            {lastMove && (
              <>
                <rect x={cx(lastMove.from) - 12} y={cy(lastMove.from) - 12} width={24} height={24} rx={4} className={styles.lastFrom} />
                <circle cx={cx(lastMove.to)} cy={cy(lastMove.to)} r={31} className={styles.lastTo} />
              </>
            )}

            {shownBoard.map((p, i) => {
              if (!p) return null;
              const side = sideOf(p)!, type = typeOf(p);
              return (
                <g key={`${i}-${p}`} transform={`translate(${cx(i)} ${cy(i)})`}
                   className={`${styles.piece} ${i === selected ? styles.pieceSel : ""} ${i === checkedKing ? styles.pieceCheck : ""} ${lastMove?.to === i ? styles.drop : ""}`}>
                  <PieceShape side={side} type={type} hangul={hangul} hidden={hiddenCells.has(i)} />
                </g>
              );
            })}

            {legal.map(i => (
              board[i]
                ? <circle key={`l${i}`} cx={cx(i)} cy={cy(i)} r={30} className={styles.capRing} pointerEvents="none" />
                : <circle key={`l${i}`} cx={cx(i)} cy={cy(i)} r={9} className={styles.dot} pointerEvents="none" />
            ))}

            {!inSetup && Array.from({ length: JANGGI_COLS * JANGGI_ROWS }, (_, i) => {
              const clickable = myTurn && (legal.includes(i) || sideOf(board[i]) === mySide);
              return (
                <rect key={`c${i}`} x={cx(i) - CELL / 2} y={cy(i) - CELL / 2} width={CELL} height={CELL} fill="transparent"
                      onClick={() => clickPoint(i)} style={{ cursor: clickable ? "pointer" : "default" }} />
              );
            })}

            {flash && (
              <g key={flash.key} className={styles.flash} pointerEvents="none">
                <rect x={W / 2 - 120} y={H / 2 - 44} width={240} height={88} rx={16} />
                <text x={W / 2} y={H / 2} textAnchor="middle" dominantBaseline="central">{flash.text}</text>
              </g>
            )}
          </svg>
        </div>

        <aside className={styles.side}>
          <div className={`${styles.headline} ${myTurn || (inSetup && mySide && !view.formationDone[mySide]) ? styles.headlineTurn : ""}`}>{headline}</div>
          {seatCard(other(bottomSide))}
          {seatCard(bottomSide)}

          {inSetup && (
            <div className={styles.setupBox}>
              <div className={styles.betHead}>
                <span>🐎 상차림</span>
                <b className={setupLeft < 10_000 ? styles.hurry : ""}>{Math.ceil(setupLeft / 1000)}초</b>
              </div>
              <span className={styles.timerBarWide}><i style={{ width: `${(setupLeft / SETUP_MS) * 100}%` }} /></span>
              {mySide ? (
                <>
                  <small className={styles.betNote}>내 쪽에서 봤을 때 왼쪽 → 오른쪽 순서예요. 상대가 고르기 전까지는 바꿀 수 있어요. 시간이 지나면 {DEFAULT_FORMATION}으로 정해져요.</small>
                  <div className={styles.formations}>
                    {FORMATIONS.map(f => (
                      <button key={f} type="button" className={`${styles.formation} ${myFormation === f ? styles.formationPick : ""}`} onClick={() => pickFormation(f)}>
                        <span className={styles.formationPieces}>
                          {[...f].map((ch, i) => <MiniPiece key={i} side={mySide} type={ch === "마" ? 4 : 3} hangul={hangul} size={24} />)}
                        </span>
                        <b>{f}</b>
                      </button>
                    ))}
                  </div>
                </>
              ) : <small className={styles.betNote}>두 대국자가 고르면 바로 대국이 시작돼요.</small>}
            </div>
          )}

          {!inSetup && (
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
                  {JANGGI_BET_OPTIONS.map(v => (
                    <button key={v} type="button" className={v === view.bet ? styles.betPick : ""}
                            onClick={() => v !== view.bet && act({ action: "bet", bet: v })}>
                      {v === 0 ? "없음" : `${v}P`}
                    </button>
                  ))}
                </div>
              )}
              {view.bet > 0 && canSeat && (
                <>
                  <div className={styles.betAgree}>
                    {([CHO, HAN] as const).map(s => {
                      const m = memberOf(view.seats[s]);
                      if (!m) return <span key={s} className={styles.empty}>{SIDE_NAME[s]} 빈 자리</span>;
                      const ok = view.betAgreed.includes(m.userId);
                      return <span key={s} className={ok ? styles.agreeOk : styles.agreeWait}>{ok ? "✓" : "…"} {m.nickname}</span>;
                    })}
                  </div>
                  <small className={styles.betNote}>‘준비 완료’를 누르면 판돈에 동의한 걸로 쳐요. 시작할 때 두 사람 모두 {view.bet}P씩 빠지고, 이긴 사람이 {view.bet * 2}P를 가져가요. 무승부면 돌려받아요.</small>
                </>
              )}
            </div>
          )}

          <div className={styles.actions}>
            {showReadyBtn && (
              <button className={iReady ? "btn-secondary" : "btn-primary"} onClick={() => act({ action: "ready", ready: !iReady })}>
                {iReady ? "준비 취소" : `✓ 준비 완료${view.bet > 0 ? ` (판돈 ${view.bet}P)` : ""}`}
              </button>
            )}
            {isHost && view.status === "lobby" && (
              <button className="btn-primary" disabled={!view.seats[CHO] || !view.seats[HAN] || readyWaiting.length > 0 || view.starting}
                      onClick={() => act({ action: "start" })}>
                ▶ 대국 시작{view.bet > 0 ? ` (판돈 ${view.bet}P)` : ""}
              </button>
            )}
            {view.status === "done" && isHost && view.seats[CHO] && view.seats[HAN] && (
              <button className="btn-primary" disabled={readyWaiting.length > 0 || view.starting} onClick={() => act({ action: "rematch" })}>
                ↻ 한 판 더 (초한 교대){view.bet > 0 ? ` · ${view.bet}P` : ""}
              </button>
            )}
            {view.status === "done" && view.seats[CHO] && view.seats[HAN] && readyWaiting.length > 0 && (
              <small className={styles.betNote}>{readyWaiting.map(nickOf).join(", ")} 님이 ‘준비 완료’를 누르면 방장이 ‘한 판 더’를 시작할 수 있어요.</small>
            )}
            {(view.status === "playing" || inSetup) && mySide && (
              <button className="btn-secondary" onClick={() => { if (confirm("정말 기권할까요?")) act({ action: "resign" }); }}>🏳️ 기권</button>
            )}
          </div>

          <div className={styles.info}>
            <span>수 {view.moveCount} / {MAX_MOVES}</span>
            {view.formations[CHO] && view.formations[HAN] && (
              <span>초 {view.formations[CHO]} · 한 {view.formations[HAN]}</span>
            )}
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
          <p className={styles.help}>
            초 먼저 · 외통이면 승리 · 장군을 받은 채로 둘 수 없어요 · 한 수 {TURN_MS / 1000}초 · {MAX_MOVES}수가 되면 기물 점수(차13 포7 마5 상3 사3 졸2, 한 덤 1.5)로 승부.
            대국 중에 나가거나 15초 넘게 끊기면 패배로 기록돼요.
          </p>
        </aside>
      </div>
      <LiveChat game="janggi" roomId={roomId} side />
      </div>
    </div>
  );
}
