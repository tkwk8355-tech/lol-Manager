"use client";

// =============================================================
// 미니게임: 고스톱 (맞고)
// - 온라인 1대1: 클랜원끼리 방을 만들어 친다. 점당 0.5P(소수점 버림), 진 사람이 이긴 사람에게 준다 (lib/gostopRoom.ts).
//   두 자리 모두 '준비 완료'를 누르면 바로 시작한다.
//   0.6초마다 서버와 맞추고, 상대가 낸 수도 내 수와 똑같이 세 박자로 움직여 보여준다.
// - 컴퓨터와 연습: 포인트 없이 혼자 친다 (규칙 엔진을 브라우저에서 바로 돌린다).
// - 한 턴을 세 박자로 보여준다: ① 낸 패가 바닥으로 날아가 '탁' → ② 더미에서 뒤집은 패가 바닥으로 '착'
//   → ③ 먹은 패가 먹은 사람 쪽으로 '스윽' (상대 피를 뺏으면 상대 쪽에서 날아온다)
// - 카드 움직임은 FLIP 방식: 그리기 전 위치를 기억했다가 새 위치에서 거꾸로 날아오게 한다 (data-cid).
// =============================================================

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../AuthProvider";
import ui from "./AimGame.module.css";
import styles from "./GostopGame.module.css";
import HwatuCard from "./HwatuCard";
import LiveChat from "./LiveChat";
import { fx, setGostopSound, sfx, unlockGostopSound, type FxKind } from "./gostopSound";
import { card, isBonus, monthOf, MONTH_NAME } from "@/lib/hwatuCards";
import {
  CHONGTONG_POINTS, GUKJIN, aiAction, aiChongtong, aiFlipPick, aiGo, aiGukjin, cardOptions, chongtongMonth, chooseFlip, chooseGukjin, declare,
  declareChongtong, groupOf, newGame, playTurn, playerScore, scoreOf,
  type GsState, type PlayAction, type Side,
} from "@/lib/gostopEngine";
import {
  GOSTOP_MIN_POINTS, GOSTOP_POINT_PER_SCORE, GOSTOP_TURN_MS, gostopPointsFor,
  type GostopRoomSummary, type GostopRoomView,
} from "@/lib/gostopShared";

const API = "/api/minigame/gostop";
const SOUND_KEY = "gostop-sound";
const MOVE_MS = 380; // 카드 한 번 날아가는 시간
const STEP_MS = 470; // 박자 사이
const AI_THINK_MS = 600;
const SYNC_MS = 600;
const LIST_MS = 2_000;

const clone = (s: GsState): GsState => JSON.parse(JSON.stringify(s));
const won = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n.toLocaleString()}P`);

const post = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "요청 실패"), { status: res.status });
  return json;
};

// ============================================================ 공용: 소리 버튼 · 규칙

function useSoundToggle() {
  const [sound, setSound] = useState(true);
  useEffect(() => {
    try { const on = localStorage.getItem(SOUND_KEY) !== "0"; setSound(on); setGostopSound(on); } catch { /* 무시 */ }
  }, []);
  const toggle = () => setSound(prev => {
    const on = !prev;
    setGostopSound(on);
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
    return on;
  });
  return { sound, toggle };
}

function HeadBar({ title, sub, right }: { title: string; sub: string; right?: ReactNode }) {
  const { sound, toggle } = useSoundToggle();
  const [rulesOpen, setRulesOpen] = useState(false);
  return (
    <>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>{title}</h2>
          <p className={ui.sub}>{sub}</p>
        </div>
        <div className={styles.headBtns}>
          {right}
          <button className={ui.soundBtn} onClick={() => setRulesOpen(o => !o)}>📖 점수 규칙</button>
          <button className={ui.soundBtn} onClick={toggle} aria-label={sound ? "소리 끄기" : "소리 켜기"}>{sound ? "🔊 소리 켜짐" : "🔇 소리 꺼짐"}</button>
        </div>
      </div>
      {rulesOpen && (
        <div className={`ui-card ${styles.rulesBox}`}>
          <ul className={styles.ruleList}>
            <li><b>광</b> 3장 3점 (비광 끼면 2점) · 4장 4점 · 5장 15점</li>
            <li><b>열끗</b> 5장 1점, 한 장마다 +1 · <b>고도리</b> 5점 · <b>국진</b>(9월 열끗)은 먹을 때 열끗/쌍피 선택</li>
            <li><b>띠</b> 5장 1점, 한 장마다 +1 · <b>홍단 · 청단 · 초단</b> 각 3점</li>
            <li><b>피</b> 10장 1점, 한 장마다 +1 (쌍피 2장 · 삼피 3장)</li>
            <li><b>보너스 패</b> 손에서 내면 바로 먹고 더미에서 한 장 가져와 한 번 더 · 더미에서 뒤집히면 먹고 한 장 더 (이어서 뻑이 나면 뻑에 같이 묶여서 뻑 먹는 사람이 가져감)</li>
            <li><b>두 장 중 고르기</b> 낸 패든 뒤집은 패든 바닥 같은 달 2장과 맞으면 먹을 패를 골라요</li>
            <li><b>고</b> 1고 +1 · 2고 +2 · 3고부터 2배씩 · <b>2배</b> 흔들기 · 폭탄 · 피박(상대 피 7장 이하) · 광박 · 멍박(열끗 7장)</li>
            <li><b>피 뺏기</b> 쪽 · 따닥 · 싹쓸이 · 뻑 먹기 · 폭탄 (자뻑은 2장)</li>
            <li><b>총통</b> 처음 받은 패에 같은 달 4장 → {CHONGTONG_POINTS}점 바로 승리 또는 계속 · <b>3뻑</b> 한 사람이 뻑 3번 → 7점 바로 승리</li>
            <li><b>온라인</b> 점당 {GOSTOP_POINT_PER_SCORE}P (소수점 버림, 11점 → 5P) · 둘 다 준비 완료하면 시작 · 진 사람이 이긴 사람에게 · 한 번 고르는 시간 {GOSTOP_TURN_MS / 1000}초 (넘기면 자동) · 판 중에 나가면 패배 (남은 사람이 그때 스톱한 점수, 최소 7점)</li>
          </ul>
        </div>
      )}
    </>
  );
}

// ============================================================ 공용: 이모지 연출

type Burst = { kind: FxKind; n: number; cards?: number[]; key: number };
const BURST_MS: Record<FxKind, number> = { bomb: 1500, sweep: 1500, go: 1400, stop: 1200, jjok: 1100, ppeok: 1400, shake: 1800, samppeok: 2400 };
const BURST_EMOJI: Record<FxKind, string> = { bomb: "💣", sweep: "🧹", go: "🔥", stop: "✋", jjok: "😘", ppeok: "😱", shake: "", samppeok: "🎰" };

function BurstView({ b }: { b: Burst }) {
  if (b.kind === "shake" && b.cards?.length) {
    return (
      <div className={styles.fxLayer} aria-hidden="true">
        <div className={styles.fxFan}>{b.cards.map(id => <HwatuCard key={id} id={id} />)}</div>
        <span className={styles.fxLabel}>흔들어요!</span>
      </div>
    );
  }
  const goSize = b.kind === "go" ? `${64 + Math.min(b.n, 4) * 22}px` : undefined;
  return (
    <div className={styles.fxLayer} aria-hidden="true">
      <span className={`${styles.fxEmoji} ${styles[`fx_${b.kind}`] ?? ""}`} style={goSize ? { fontSize: goSize } : undefined}>{BURST_EMOJI[b.kind]}</span>
      {b.kind === "bomb" && <span className={`${styles.fxEmoji} ${styles.fx_bang}`}>💥</span>}
      {b.kind === "go" && <span className={styles.fxLabel}>{b.n}고!</span>}
      {b.kind === "samppeok" && <span className={`${styles.fxLabel} ${styles.fx_jackpot}`}>3뻑!</span>}
    </div>
  );
}

// ============================================================ 공용: 세 박자 움직임

function useAnimator(setView: (s: GsState) => void) {
  const timers = useRef<number[]>([]);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); }, []);
  const clear = useCallback(() => { timers.current.forEach(clearTimeout); timers.current = []; }, []);
  const say = useCallback((text: string) => setToast({ text, key: Date.now() + Math.random() }), []);
  const [burst, setBurst] = useState<Burst | null>(null);
  /** 이모지 연출 + 소리 (폭탄 · 싹쓸이 · 고 · 스톱 · 쪽 · 뻑 · 흔들기 · 3뻑) */
  const fire = useCallback((kind: FxKind, n = 1, cards?: number[]) => {
    const key = Date.now() + Math.random();
    setBurst({ kind, n, cards, key });
    fx(kind, n);
    window.setTimeout(() => setBurst(b => (b?.key === key ? null : b)), BURST_MS[kind]);
  }, []);
  useEffect(() => () => clear(), [clear]);

  /** 먹는 소리 + 이번 턴 일(쪽 · 뻑 …) 알림. 폭탄 · 흔들기 연출은 패를 낼 때 이미 했다 */
  const takeSound = useCallback((log: NonNullable<GsState["last"]>, skipEvents = 0) => {
    if (log.taken.length || log.stolen.length) sfx.swish();
    const ev = log.events.slice(skipEvents);
    if (log.stolen.length) ev.push(`피 ${log.stolen.length}장 가져옴`);
    if (!ev.length) return;
    const isPpeok = (e: string) => e.startsWith("뻑") && e !== "뻑 먹기";
    const kind: FxKind | null = ev.includes("3뻑") ? "samppeok" : ev.includes("싹쓸이") ? "sweep" : ev.includes("쪽") ? "jjok"
      : ev.some(isPpeok) ? "ppeok" : null;
    // 모션으로 보여주는 일은 글자로 또 띄우지 않는다 (폭탄 · 흔들기는 패를 낼 때 이미 모션이 나왔다)
    const shown = (e: string) => e === "폭탄" || e === "흔들기"
      || (kind === "samppeok" && (e === "3뻑" || isPpeok(e))) || (kind === "sweep" && e === "싹쓸이")
      || (kind === "jjok" && e === "쪽") || (kind === "ppeok" && isPpeok(e));
    const rest = ev.filter(e => !shown(e));
    if (rest.length) say(rest.join(" · "));
    if (kind) later(() => fire(kind), 120);
    else if (rest.some(e => !e.startsWith("피 "))) later(() => sfx.ding(), 120); // 따닥 · 자뻑 · 뻑 먹기 등
  }, [later, say, fire]);

  /** 턴 중간(뒤집은 패로 먹을 패를 고른 뒤)부터 마무리만 보여준다. prev 의 알림은 이미 보여줬으니 새로 생긴 것만 */
  const tail = useCallback((prev: GsState, next: GsState, onDone: () => void) => {
    setView(next);
    if (next.last) later(() => takeSound(next.last!, prev.last?.events.length ?? 0), 60);
    later(onDone, MOVE_MS + 120);
  }, [later, setView, takeSound]);

  /** prev 화면에서 next 로, next.last(턴 기록)를 따라 세 박자로 보여준다. 다 끝나면 onDone */
  const animate = useCallback((prev: GsState, next: GsState, onDone: () => void) => {
    const log = next.last;
    if (!log) { setView(next); onDone(); return; }
    const side = log.side;
    const blank = { ...log, flips: [], flipped: null, drawn: null, taken: [], stolen: [], events: [] };
    const steps: { s: GsState; sound: () => void }[] = [];
    let cur = prev;
    if (log.played.length) {
      const m1 = clone(prev);
      const hand = m1.p[side].hand;
      // 상대 손패는 가려져(-1) 있어서 낸 장수만큼 뺀다
      m1.p[side].hand = hand.some(h => h < 0) ? hand.slice(log.played.length) : hand.filter(h => !log.played.includes(h));
      m1.floor = [...m1.floor, ...log.played];
      m1.last = blank;
      steps.push({ s: m1, sound: () => {
        sfx.slap(log.matched);
        if (log.events.includes("폭탄")) fire("bomb");
        else if (log.shaken?.length) fire("shake", 1, log.shaken);
      } });
      cur = m1;
    }
    if (log.flips.length) {
      const m2 = clone(cur);
      m2.floor = [...m2.floor, ...log.flips];
      m2.deck = m2.deck.slice(log.flips.length);
      m2.last = { ...blank, flips: log.flips, flipped: log.flipped };
      steps.push({ s: m2, sound: () => sfx.flip() });
    }
    steps.push({ s: next, sound: () => takeSound(log) });
    steps.forEach((st, i) => {
      later(() => {
        setView(st.s);
        later(st.sound, i === steps.length - 1 ? 60 : MOVE_MS * 0.7);
        if (i === steps.length - 1) later(onDone, MOVE_MS + 120);
      }, i * STEP_MS);
    });
  }, [later, setView, takeSound, fire]);

  return { animate, tail, later, clear, toast, say, burst, fire };
}

// ============================================================ 공용: 판

type SeatInfo = { name: string; avatar: string; points?: number | null };
type Ask =
  | { type: "pick"; card: number; matches: number[]; shake: boolean }
  | { type: "bomb"; card: number }
  | { type: "shake"; card: number };

const GROUPS = [
  { key: "gwang", label: "광" },
  { key: "yeol", label: "열끗" },
  { key: "tti", label: "띠" },
  { key: "pi", label: "피" },
] as const;

function Captured({ taken, gukjinPi, fresh, who }: { taken: number[]; gukjinPi: boolean; fresh: number[]; who: "me" | "op" }) {
  const sc = scoreOf(taken, gukjinPi);
  const counts = { gwang: sc.gwang, yeol: sc.yeol, tti: sc.tti, pi: sc.pi };
  return (
    <div className={`${styles.captured} ${who === "op" ? styles.capOp : ""}`}>
      {GROUPS.map(g => {
        const ids = taken.filter(id => groupOf(id, gukjinPi) === g.key).sort((a, b) => a - b);
        return (
          <div key={g.key} className={styles.capGroup}>
            <span className={styles.capLabel}>{g.label} <b>{counts[g.key]}</b></span>
            <div className={styles.capCards}>
              {ids.map(id => (
                <span key={id} className={styles.capSlot}>
                  <HwatuCard id={id} glow={fresh.includes(id)} track />
                  {id === GUKJIN && <i className={styles.gukjinTag}>{gukjinPi ? "쌍피" : "열끗"}</i>}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PlayerBar({ seat, score, p, turn, timer, status }: {
  seat: SeatInfo; score: number; p?: GsState["p"][number]; turn: boolean; timer?: number | null; status?: string;
}) {
  return (
    <div className={`${styles.who} ${turn ? styles.whoTurn : ""}`}>
      <span className={styles.avatar}>{seat.avatar}</span>
      <div className={styles.idBox}>
        <b className={styles.pname}>{seat.name}</b>
        {seat.points !== undefined && <span className={styles.ppoints}>💰 {won(seat.points)}</span>}
      </div>
      <span className={styles.scorePill}>{score}점</span>
      {!!p?.go && <span className={styles.badge}>{p.go}고</span>}
      {!!p?.shake && <span className={styles.badge}>흔듦</span>}
      {!!p?.bomb && <span className={styles.badge}>폭탄</span>}
      {turn && timer != null && <span className={`${styles.timer} ${timer <= 10 ? styles.timerLow : ""}`}>⏱ {timer}초</span>}
      {status && <span className={styles.status}>{status}</span>}
    </div>
  );
}

/** 고스톱 판. view 는 항상 내가 0번. canAct = 지금 내가 고를 수 있나 */
function Board({ view, me, op, canAct, dealKey, timer, statusText, toast, burst, onPlay, onFlipPick, onGukjin, onGoStop, onChongtong, children }: {
  view: GsState | null; me: SeatInfo; op: SeatInfo; canAct: boolean; dealKey: number; timer?: number | null; statusText: string;
  toast: { text: string; key: number } | null;
  burst: Burst | null;
  onPlay: (a: PlayAction) => void; onFlipPick: (pick: number) => void; onGukjin: (asPi: boolean) => void; onGoStop: (go: boolean) => void;
  onChongtong: (win: boolean) => void; children?: ReactNode;
}) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const rectsRef = useRef(new Map<number, DOMRect>());
  const dealRef = useRef(dealKey);

  useEffect(() => { if (!canAct) setAsk(null); }, [canAct]);

  // 폭탄: 판이 쿵 흔들린다
  useEffect(() => {
    if (burst?.kind !== "bomb" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => tableRef.current?.animate(
      [{ transform: "none" }, { transform: "translate(-9px, 4px)" }, { transform: "translate(8px, -5px)" }, { transform: "translate(-6px, 3px)" }, { transform: "none" }],
      { duration: 420, easing: "ease-out" },
    ), 300);
    return () => clearTimeout(id);
  }, [burst]);

  // ---------- 카드 움직임 (FLIP) ----------
  useLayoutEffect(() => {
    const root = tableRef.current;
    if (!root) return;
    if (dealRef.current !== dealKey) { dealRef.current = dealKey; rectsRef.current = new Map(); } // 새 판: 더미에서 나눠 준다
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const deckRect = root.querySelector("[data-deck] > *")?.getBoundingClientRect();
    const opRect = (root.querySelector("[data-ophand] > *:last-child") ?? root.querySelector("[data-ophand]"))?.getBoundingClientRect();
    const last = view?.last;
    const fresh = rectsRef.current.size === 0;
    const next = new Map<number, DOMRect>();
    root.querySelectorAll<HTMLElement>("[data-cid]").forEach(el => {
      const id = Number(el.dataset.cid);
      const r = el.getBoundingClientRect();
      next.set(id, r);
      if (reduce) return;
      let from = rectsRef.current.get(id);
      if (!from) from = !fresh && last?.side === 1 && last.played.includes(id) ? opRect : deckRect;
      if (!from || !r.width) return;
      const dx = from.left - r.left, dy = from.top - r.top, sc = from.width / r.width;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && Math.abs(sc - 1) < 0.03) return;
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, transformOrigin: "0 0", zIndex: 30 },
          { transform: "none", transformOrigin: "0 0", zIndex: 30 },
        ],
        { duration: MOVE_MS, easing: "cubic-bezier(.2,.75,.25,1)" },
      );
    });
    rectsRef.current = next;
  }, [view, dealKey]);

  const v = view;
  const meP = v?.p[0], opP = v?.p[1];
  const fresh = v?.last?.taken ?? [];
  const stolen = v?.last?.stolen ?? [];
  const floorGroups = useMemo(() => {
    if (!v) return [];
    const by = new Map<number, number[]>();
    for (const id of v.floor) by.set(monthOf(id), [...(by.get(monthOf(id)) ?? []), id]);
    // 뻑에 묶인 보너스 패는 그 뻑 더미에 같이 보여준다
    for (const [m, ids] of Object.entries(v.ppeokBonus ?? {})) {
      const pile = by.get(Number(m));
      if (pile) by.set(Number(m), [...pile, ...ids]);
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]);
  }, [v]);
  const hoverMonth = hover !== null && !isBonus(hover) ? monthOf(hover) : null;
  const handSorted = meP ? meP.hand.slice().sort((a, b) => a - b) : [];
  const myTurn = canAct && v?.status === "play" && v.turn === 0;

  const clickHand = (id: number) => {
    if (!v || !myTurn || id < 0) return;
    const o = cardOptions(v, 0, id);
    if (o.canBomb) { setAsk({ type: "bomb", card: id }); return; }
    if (o.canShake) { setAsk({ type: "shake", card: id }); return; }
    if (o.needPick) { setAsk({ type: "pick", card: id, matches: o.matches, shake: false }); return; }
    onPlay({ type: "card", card: id });
  };
  const send = (a: PlayAction) => { setAsk(null); onPlay(a); };
  const lastBy = v?.last ? (v.last.side === 0 ? me.name : op.name) : "";

  return (
    <div ref={tableRef} className={`${ui.stage} ${styles.table}`}>
      <div className={styles.seat}>
        <div className={styles.opRow}>
          <PlayerBar seat={op} score={opP ? playerScore(opP).total : 0} p={opP} turn={!!v && v.status !== "over" && v.turn === 1} timer={timer} />
          <span className={styles.opHand} data-ophand>
            {opP?.hand.map((h, i) => <HwatuCard key={i} id={h >= 0 ? h : null} />)}
          </span>
        </div>
        {opP && <Captured taken={opP.taken} gukjinPi={opP.gukjin === "pi"} fresh={v?.last?.side === 1 ? fresh : stolen} who="op" />}
      </div>

      <div className={styles.center}>
        <div className={styles.deckBox}>
          <div className={styles.deck} data-deck>
            <HwatuCard id={null} />
            <span className={styles.deckCount}>{v?.deck.length ?? 0}</span>
          </div>
        </div>
        <div className={styles.floor}>
          {floorGroups.map(([m, ids]) => (
            <div key={m} className={`${styles.pile} ${v?.ppeok[m] !== undefined ? styles.ppeok : ""}`} title={m ? `${m}월 ${MONTH_NAME[m]}${v?.ppeok[m] !== undefined ? " · 뻑" : ""}` : "보너스"}>
              {ids.map(id => (
                <HwatuCard key={id} id={id} track glow={hoverMonth === m || (v?.last?.played.includes(id) ?? false) || (v?.last?.flips.includes(id) ?? false)} />
              ))}
            </div>
          ))}
          {v && floorGroups.length === 0 && <div className={styles.emptyFloor}>바닥이 비었어요</div>}
        </div>
        {v?.last && (v.last.played.length > 0 || v.last.flipped != null) && (
          <div className={styles.lastLine}>
            {lastBy}: {v.last.played.length ? v.last.played.map(id => card(id).name).join(", ") : "폭탄 패"}
            {v.last.flipped != null && <> → 뒤집기 {card(v.last.flipped).name}</>}
            {v.last.taken.length > 0 && <> · {v.last.taken.length}장 먹음</>}
          </div>
        )}
        {!!v?.last?.shaken?.length && (
          <div className={styles.shakeReveal}>
            <span className={styles.shakeLabel}>{lastBy} 흔들기</span>
            <div className={styles.shakeCards}>
              {v.last.shaken.map(id => <HwatuCard key={id} id={id} />)}
            </div>
          </div>
        )}
        {toast && <div key={toast.key} className={styles.toast}>{toast.text}</div>}
        {burst && <BurstView key={burst.key} b={burst} />}
      </div>

      <div className={`${styles.seat} ${styles.mySeat}`}>
        {meP && <Captured taken={meP.taken} gukjinPi={meP.gukjin === "pi"} fresh={v?.last?.side === 0 ? fresh : stolen} who="me" />}
        <PlayerBar seat={me} score={meP ? playerScore(meP).total : 0} p={meP} turn={!!v && v.status !== "over" && v.turn === 0} timer={timer} status={statusText} />
        <div className={styles.hand} style={{ ["--n" as string]: Math.max(6, handSorted.length + (meP?.dummy ? 1 : 0)) }}>
          {handSorted.map((id, i) => {
            if (id < 0) return <HwatuCard key={`h${i}`} id={null} />;
            const has = !!v && (isBonus(id) || v.floor.some(f => monthOf(f) === monthOf(id)));
            return (
              <span key={id} className={styles.handSlot} onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover(h => (h === id ? null : h))}>
                <HwatuCard id={id} track onClick={() => clickHand(id)} disabled={!myTurn} glow={myTurn && has} dim={!myTurn} />
                {myTurn && has && <i className={styles.dot} />}
              </span>
            );
          })}
          {!!meP?.dummy && (
            <button type="button" className={styles.dummyBtn} disabled={!myTurn} onClick={() => send({ type: "dummy" })}>
              💣 폭탄 패<br />뒤집기 ({meP.dummy})
            </button>
          )}
        </div>
      </div>

      {ask && v && (
        <div className={ui.overlay}>
          <div className={ui.card}>
            {ask.type === "pick" && (
              <>
                <h3>어느 패를 먹을까요?</h3>
                <div className={styles.pickRow}>
                  {ask.matches.map(m => (
                    <HwatuCard key={m} id={m} className={styles.pickCard} onClick={() => send({ type: "card", card: ask.card, pick: m, shake: ask.shake })} />
                  ))}
                </div>
              </>
            )}
            {ask.type === "bomb" && (
              <>
                <h3>💣 폭탄!</h3>
                <p className={styles.askText}>{monthOf(ask.card)}월 패 3장을 한꺼번에 내서 바닥 패까지 4장을 먹어요. 피 1장을 뺏고 점수 2배, 대신 폭탄 패 2장(뒤집기만 하는 턴)이 생겨요.</p>
                <div className={styles.askBtns}>
                  <button className="btn-primary" onClick={() => send({ type: "bomb", month: monthOf(ask.card) })}>폭탄</button>
                  <button className={styles.ghost} onClick={() => send({ type: "card", card: ask.card })}>한 장만 내기</button>
                </div>
              </>
            )}
            {ask.type === "shake" && (
              <>
                <h3>흔들까요?</h3>
                <p className={styles.askText}>{monthOf(ask.card)}월 패가 3장 있어요. 흔들면 상대에게 보여주는 대신 이기면 점수 2배!</p>
                <div className={styles.askBtns}>
                  <button className="btn-primary" onClick={() => {
                    const o = cardOptions(v, 0, ask.card);
                    if (o.needPick) setAsk({ type: "pick", card: ask.card, matches: o.matches, shake: true });
                    else send({ type: "card", card: ask.card, shake: true });
                  }}>흔들기</button>
                  <button className={styles.ghost} onClick={() => send({ type: "card", card: ask.card })}>그냥 내기</button>
                </div>
              </>
            )}
            <button className={styles.cancel} onClick={() => setAsk(null)}>취소</button>
          </div>
        </div>
      )}

      {v?.status === "flippick" && v.turn === 0 && canAct && v.pending && (
        <div className={`${ui.overlay} ${styles.softOverlay}`}>
          <div className={ui.card}>
            <div className={styles.pickRow}><HwatuCard id={v.pending.flip} /></div>
            <h3>뒤집은 패로 어느 패를 먹을까요?</h3>
            <p className={styles.askText}>뒤집은 {card(v.pending.flip).name}이(가) 바닥 {monthOf(v.pending.flip)}월 패 2장과 맞았어요.</p>
            <div className={styles.pickRow}>
              {v.pending.matches.map(m => (
                <HwatuCard key={m} id={m} className={styles.pickCard} onClick={() => onFlipPick(m)} />
              ))}
            </div>
          </div>
        </div>
      )}

      {v?.status === "gukjin" && v.turn === 0 && canAct && meP && (
        <div className={`${ui.overlay} ${styles.softOverlay}`}>
          <div className={ui.card}>
            <div className={styles.pickRow}><HwatuCard id={GUKJIN} /></div>
            <h3>국진을 어떻게 쓸까요?</h3>
            <p className={styles.askText}>9월 열끗(국진)은 열끗 1장이나 쌍피(피 2장) 중 하나로 쓸 수 있어요. 이번 판 동안 그대로 가요.</p>
            <div className={styles.askBtns}>
              <button className="btn-primary" onClick={() => onGukjin(false)}>열끗으로<br /><small>지금 열끗 {scoreOf(meP.taken, false).yeol}장</small></button>
              <button className={styles.ghost} onClick={() => onGukjin(true)}>쌍피로<br /><small>지금 피 {scoreOf(meP.taken, false).pi}장</small></button>
            </div>
          </div>
        </div>
      )}

      {v?.status === "gostop" && v.turn === 0 && canAct && meP && (
        <div className={`${ui.overlay} ${styles.softOverlay}`}>
          <div className={ui.card}>
            <div className={ui.scoreLabel}>지금 점수</div>
            <div className={`${ui.score} ${styles.gold}`}>{playerScore(meP).total}점</div>
            <p className={styles.askText}>
              고 하면 {meP.go + 1}고 (+{meP.go + 1}{meP.go + 1 >= 3 ? ` · ×${2 ** (meP.go - 1)}` : ""}) — 대신 상대가 먼저 나면 고박이에요.
            </p>
            <div className={styles.askBtns}>
              <button className={`btn-primary ${styles.goBtn}`} onClick={() => onGoStop(true)}>고!</button>
              <button className={styles.stopBtn} onClick={() => onGoStop(false)}>스톱</button>
            </div>
          </div>
        </div>
      )}

      {v?.status === "chongtong" && v.turn === 0 && canAct && meP && (() => {
        const m = chongtongMonth(meP.hand);
        if (m === null) return null;
        return (
          <div className={`${ui.overlay} ${styles.softOverlay}`}>
            <div className={ui.card}>
              <div className={styles.pickRow}>
                {meP.hand.filter(id => !isBonus(id) && monthOf(id) === m).map(id => <HwatuCard key={id} id={id} />)}
              </div>
              <h3>총통! ({m}월 4장)</h3>
              <p className={styles.askText}>처음 받은 패에 {m}월 패가 4장 다 있어요. {CHONGTONG_POINTS}점으로 바로 이기거나, 그냥 계속 칠 수 있어요.</p>
              <div className={styles.askBtns}>
                <button className={`btn-primary ${styles.goBtn}`} onClick={() => onChongtong(true)}>총통 승리<br /><small>{CHONGTONG_POINTS}점</small></button>
                <button className={styles.stopBtn} onClick={() => onChongtong(false)}>계속 치기</button>
              </div>
            </div>
          </div>
        );
      })()}

      {children}
    </div>
  );
}

// ============================================================ 화면 고르기

type Mode = { kind: "menu" } | { kind: "practice" } | { kind: "room"; id: number };

export default function GostopGame() {
  const [mode, setMode] = useState<Mode>({ kind: "menu" });
  const [notice, setNotice] = useState("");
  const exit = useCallback((message?: string) => { setMode({ kind: "menu" }); setNotice(message ?? ""); }, []);
  if (mode.kind === "practice") return <PracticeGame onExit={() => exit()} />;
  if (mode.kind === "room") return <OnlineGame roomId={mode.id} onExit={exit} />;
  return <RoomList notice={notice} onEnter={id => { setNotice(""); setMode({ kind: "room", id }); }} onPractice={() => setMode({ kind: "practice" })} />;
}

// ============================================================ 방 목록

const ROOM_STATUS: Record<GostopRoomSummary["status"], string> = { lobby: "대기 중", playing: "치는 중", done: "판 끝" };

function RoomList({ notice, onEnter, onPractice }: { notice: string; onEnter: (id: number) => void; onPractice: () => void }) {
  const [rooms, setRooms] = useState<GostopRoomSummary[]>([]);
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
    <div className={ui.page}>
      <div className={styles.listHead}>
        <div>
          <h2 className={ui.title}>🎴 고스톱</h2>
          <p className={ui.sub}>
            클랜원과 1대1 맞고. <b>점당 {GOSTOP_POINT_PER_SCORE}P</b>(소수점 버림), 진 사람이 이긴 사람에게 포인트를 줘요.
            {" "}({GOSTOP_MIN_POINTS}P 이상 있어야 칠 수 있고, 진 사람 포인트가 모자라면 있는 만큼만 줘요) 폰에서도 돼요.
          </p>
        </div>
        <form className={styles.createForm} onSubmit={e => { e.preventDefault(); run({ action: "create", name }); }}>
          <input className={styles.input} placeholder="방 이름 (선택)" value={name} maxLength={30} onChange={e => setName(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>+ 방 만들기</button>
        </form>
      </div>
      {error && <div className={ui.error}>{error}</div>}
      <div className={styles.roomList}>
        <div className={`ui-card ${styles.roomRow} ${styles.practiceRow}`}>
          <div className={styles.roomMain}>
            <span className={styles.roomName}>🤖 컴퓨터와 연습</span>
            <span className={styles.roomMeta}>혼자 연습 · 포인트는 걸리지 않아요</span>
          </div>
          <button className="btn-secondary" onClick={onPractice}>연습하기</button>
        </div>
        {rooms.length === 0 && <p className="ui-empty">열린 방이 없어요. 방을 만들고 상대를 불러 보세요.</p>}
        {rooms.map(r => (
          <div key={r.id} className={`ui-card ${styles.roomRow}`}>
            <div className={styles.roomMain}>
              <span className={styles.roomName}>{r.name}</span>
              <span className={styles.roomMeta}>{r.players.length ? r.players.join(" vs ") : "빈 방"} · {r.memberCount}명</span>
            </div>
            <span className={`${styles.roomBadge} ${r.status === "playing" ? styles.roomBadgeOn : ""}`}>{ROOM_STATUS[r.status]}</span>
            <button className="btn-secondary" disabled={busy} onClick={() => run({ action: "join", roomId: r.id })}>
              {r.seated < 2 && r.status !== "playing" ? "입장" : "구경"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================ 컴퓨터와 연습

function PracticeGame({ onExit }: { onExit: () => void }) {
  const [gs, setGs] = useState<GsState | null>(null);
  const [view, setView] = useState<GsState | null>(null);
  const [busy, setBusy] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [dealKey, setDealKey] = useState(0);
  const firstRef = useRef<Side>(0);
  const { animate, tail, later, clear, toast, say, burst, fire } = useAnimator(setView);

  const start = () => {
    unlockGostopSound();
    clear();
    const s = newGame(firstRef.current);
    setDealKey(k => k + 1);
    setGs(s); setView(s); setShowResult(false);
    setBusy(true);
    later(() => sfx.flip(), MOVE_MS * 0.6);
    if (s.status === "chongtong") later(() => proceed(s), MOVE_MS);
    else if (s.turn === 1) later(() => run(s, aiAction(s)), AI_THINK_MS + 600);
    else later(() => setBusy(false), MOVE_MS);
  };

  const proceed = (s: GsState) => {
    if (s.status === "over") {
      if (s.result?.winner != null) firstRef.current = s.result.winner;
      sfx.ding(s.result?.winner === 0 ? "win" : s.result?.winner === 1 ? "lose" : "event");
      later(() => setShowResult(true), 800);
      setBusy(false);
      return;
    }
    if (s.status === "flippick") {
      if (s.turn === 0) { setBusy(false); return; }
      later(() => {
        const n = chooseFlip(s, aiFlipPick(s));
        tail(s, n, () => { setGs(n); proceed(n); });
      }, AI_THINK_MS);
      return;
    }
    if (s.status === "gukjin") {
      if (s.turn === 0) { setBusy(false); return; }
      later(() => {
        const asPi = aiGukjin(s);
        say(`컴퓨터: 국진 ${asPi ? "쌍피" : "열끗"}`);
        const n = chooseGukjin(s, asPi);
        setGs(n); setView(n);
        later(() => proceed(n), 500);
      }, AI_THINK_MS);
      return;
    }
    if (s.status === "chongtong") {
      if (s.turn === 0) { setBusy(false); return; }
      later(() => {
        const win = aiChongtong(s);
        say(win ? "컴퓨터 총통!" : "컴퓨터: 총통 안 하고 계속");
        sfx.ding("go");
        const n = declareChongtong(s, win);
        setGs(n); setView(n);
        later(() => proceed(n), 500);
      }, AI_THINK_MS);
      return;
    }
    if (s.status === "gostop") {
      if (s.turn === 0) { setBusy(false); return; }
      later(() => {
        const go = aiGo(s);
        fire(go ? "go" : "stop", s.p[1].go + 1);
        const n = declare(s, go);
        setGs(n); setView(n);
        later(() => proceed(n), go ? 700 : 300);
      }, AI_THINK_MS);
      return;
    }
    if (s.turn === 1) { setBusy(true); later(() => run(s, aiAction(s)), AI_THINK_MS); }
    else setBusy(false);
  };

  const run = (prev: GsState, action: PlayAction) => {
    const next = playTurn(prev, action);
    if (next === prev || !next.last) return;
    unlockGostopSound();
    setBusy(true);
    animate(prev, next, () => { setGs(next); proceed(next); });
  };

  const canAct = !!gs && gs.turn === 0 && !busy && gs.status !== "over";
  const status = !gs ? "" : gs.status === "over" ? "판이 끝났어요" : gs.turn === 0 ? (busy ? "…" : "내 차례") : "컴퓨터 차례";

  return (
    <div className={ui.page}>
      <HeadBar title="🎴 고스톱 · 컴퓨터와 연습" sub="포인트 없이 컴퓨터와 1대1. 규칙은 온라인과 똑같아요."
        right={<button className={ui.soundBtn} onClick={() => { clear(); onExit(); }}>← 나가기</button>} />
      <Board
        view={view} canAct={canAct} dealKey={dealKey} statusText={status} toast={toast} burst={burst}
        me={{ name: "나", avatar: "😎" }} op={{ name: "컴퓨터", avatar: "🤖" }}
        onPlay={a => gs && run(gs, a)}
        onFlipPick={pick => {
          if (!gs) return;
          const n = chooseFlip(gs, pick);
          if (n === gs) return;
          setBusy(true);
          tail(gs, n, () => { setGs(n); proceed(n); });
        }}
        onGukjin={asPi => { if (!gs) return; const n = chooseGukjin(gs, asPi); setGs(n); setView(n); setBusy(true); later(() => proceed(n), 250); }}
        onGoStop={go => {
          if (!gs) return;
          fire(go ? "go" : "stop", gs.p[0].go + 1);
          const n = declare(gs, go); setGs(n); setView(n); setBusy(true); later(() => proceed(n), go ? 500 : 200);
        }}
        onChongtong={win => {
          if (!gs) return;
          say(win ? "총통!" : "계속 쳐요"); sfx.ding("go");
          const n = declareChongtong(gs, win); setGs(n); setView(n); setBusy(true); later(() => proceed(n), 300);
        }}
      >
        {!gs && (
          <div className={ui.overlay}>
            <div className={ui.card}>
              <div className={ui.bigIcon}>🤖</div>
              <h3>컴퓨터와 연습</h3>
              <ul className={ui.rules}>
                <li>포인트는 걸리지 않아요</li>
                <li>먼저 <b>7점</b>이 나면 고 · 스톱</li>
                <li>보너스 쌍피 · 삼피 1장씩 들어 있어요</li>
                <li>처음 받은 패에 같은 달 4장이면 <b>총통</b> ({CHONGTONG_POINTS}점 승리 또는 계속) · 뻑 3번이면 <b>3뻑</b> 7점 승리</li>
              </ul>
              <button className={`btn-primary ${ui.startBtn}`} onClick={start}>시작하기</button>
            </div>
          </div>
        )}
        {showResult && gs?.result && (
          <div className={ui.overlay}>
            <div className={ui.card}>
              <div className={ui.bigIcon}>{gs.result.winner === 0 ? "🎉" : gs.result.winner === 1 ? "😵" : "🤝"}</div>
              <h3>{gs.result.winner === 0 ? "이겼어요!" : gs.result.winner === 1 ? "컴퓨터 승" : "나가리"}</h3>
              {gs.result.winner !== null && <div className={`${ui.score} ${styles.gold}`}>{gs.result.total}점</div>}
              <ul className={styles.resultLines}>{gs.result.lines.map(l => <li key={l}>{l}</li>)}</ul>
              <button className={`btn-primary ${ui.startBtn}`} onClick={start}>한 판 더</button>
            </div>
          </div>
        )}
      </Board>
    </div>
  );
}

// ============================================================ 온라인 1대1

function OnlineGame({ roomId, onExit }: { roomId: number; onExit: (message?: string) => void }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [room, setRoom] = useState<GostopRoomView | null>(null);
  const [shown, setShown] = useState<GsState | null>(null);
  const [dealKey, setDealKey] = useState(0);
  const [error, setError] = useState("");
  const [, setTick] = useState(0);
  const [resultOpen, setResultOpen] = useState(false);
  const [shownSeq, setShownSeq] = useState(-1); // 화면이 다 따라잡은 서버 seq
  const { animate, tail, toast, say, burst, fire } = useAnimator(setShown);
  const offsetRef = useRef(0);
  const shownRef = useRef<{ seq: number; turnSeq: number; game: GsState | null }>({ seq: -1, turnSeq: -1, game: null });
  const animatingRef = useRef(false);
  const pendingRef = useRef<GostopRoomView | null>(null);
  const prevStatusRef = useRef<string>("");

  const handle = useCallback((r: GostopRoomView) => {
    offsetRef.current = r.serverNow - Date.now();
    setRoom(r);
    if (animatingRef.current) { pendingRef.current = r; return; }
    const cur = shownRef.current;
    if (r.seq === cur.seq) return;
    const g = r.game;
    const prevG = cur.game;
    shownRef.current = { seq: r.seq, turnSeq: r.turnSeq, game: g };
    // 판이 끝났으면 결과 창
    if (prevStatusRef.current === "playing" && r.status === "done") {
      setTimeout(() => setResultOpen(true), 900);
      const w = r.settle?.winnerSeat;
      setTimeout(() => sfx.ding(w === null || w === undefined || r.mySeat === null ? "event" : w === 0 ? "win" : "lose"), 600);
    }
    if (r.status === "playing") setResultOpen(false);
    prevStatusRef.current = r.status;
    if (!g) { setShown(null); setShownSeq(r.seq); return; }
    if (prevG?.status === "chongtong" && g.status === "play") say("총통 안 하고 계속 쳐요");
    if (!g.last) { // 새 판: 더미에서 나눠 준다
      if (!prevG || prevG.last) { setDealKey(r.turnSeq); sfx.flip(); }
      setShown(g); setShownSeq(r.seq);
      return;
    }
    if (prevG) {
      for (const side of [0, 1] as const) {
        if (g.p[side].go > prevG.p[side].go) fire("go", g.p[side].go);
      }
      // 고/스톱을 고르던 사람이 이긴 채로 끝났으면 스톱
      if (prevG.status === "gostop" && g.status === "over" && g.result?.winner === prevG.turn) {
        fire("stop");
      }
      if (r.auto && cur.turnSeq !== r.turnSeq) say("⏱ 시간 초과 · 자동으로 쳤어요");
    }
    const done = () => {
      animatingRef.current = false;
      setShownSeq(r.seq);
      const p = pendingRef.current;
      pendingRef.current = null;
      if (p) handle(p);
    };
    if (prevG && r.turnSeq === cur.turnSeq + 1) {
      animatingRef.current = true;
      animate(prevG, g, done);
    } else if (prevG?.status === "flippick" && g.status !== "flippick" && r.turnSeq === cur.turnSeq) {
      // 뒤집은 패로 먹을 패를 골랐다: 마무리만 보여준다
      animatingRef.current = true;
      tail(prevG, g, done);
    } else { setShown(g); setShownSeq(r.seq); }
  }, [animate, tail, say, fire]);

  useEffect(() => {
    let running = true;
    let busy = false;
    const sync = async () => {
      if (busy) return;
      busy = true;
      try {
        const json = await post({ action: "sync", roomId });
        if (running) handle(json.room);
      } catch (err) {
        const status = (err as { status?: number }).status;
        if ((status === 404 || status === 401) && running) { running = false; onExit((err as Error).message); }
      } finally { busy = false; }
    };
    sync();
    const t = setInterval(sync, SYNC_MS);
    const tick = setInterval(() => setTick(n => n + 1), 500);
    return () => { running = false; clearInterval(t); clearInterval(tick); };
  }, [roomId, handle, onExit]);

  useEffect(() => {
    const leave = () => {
      fetch(API, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave", roomId }) }).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [roomId]);

  const act = async (body: Record<string, unknown>) => {
    unlockGostopSound();
    setError("");
    try { handle((await post({ ...body, roomId })).room); } catch (err) { setError((err as Error).message); }
  };
  const leave = async () => {
    if (room?.status === "playing" && room.mySeat !== null && !window.confirm("판 중에 나가면 진 걸로 처리돼서 포인트를 잃어요. 나갈까요?")) return;
    await post({ action: "leave", roomId }).catch(() => {});
    onExit();
  };

  if (!room) return <div className={ui.page}><p className="ui-empty">방에 들어가는 중…</p></div>;

  const now = Date.now() + offsetRef.current;
  const [s0, s1] = room.seats;
  const playing = room.status === "playing";
  const g = room.game;
  const animating = animatingRef.current || shownSeq !== room.seq;
  const canAct = playing && room.mySeat !== null && !!g && g.turn === 0 && g.status !== "over" && !animating;
  const timer = playing ? Math.max(0, Math.ceil((room.turnEndsAt - now) / 1000)) : null;
  const status = !playing ? "" : room.mySeat === null ? "구경 중" : g?.turn === 0 ? (animating ? "…" : "내 차례") : `${s1?.nickname ?? "상대"} 차례`;
  const settle = room.settle;
  const iWon = settle?.winnerSeat === 0 && room.mySeat !== null;
  const spectators = room.members.filter(m => m.userId !== s0?.userId && m.userId !== s1?.userId);

  return (
    <div className={ui.page}>
      <HeadBar title={`🎴 ${room.name}`} sub={`점당 ${GOSTOP_POINT_PER_SCORE}P(소수점 버림) · 진 사람이 이긴 사람에게 · 한 번에 ${GOSTOP_TURN_MS / 1000}초 (넘기면 자동)`}
        right={<button className={ui.soundBtn} onClick={leave}>← 나가기</button>} />
      {error && <div className={ui.error}>{error}</div>}
      {/* 넓은 화면이면 채팅은 판 오른쪽 바깥 여백에 붙는다 (판 위치·크기는 그대로) */}
      <div className={styles.playArea}>
      <Board
        view={shown} canAct={canAct} dealKey={dealKey} timer={timer} statusText={status} toast={toast} burst={burst}
        me={{ name: s0?.nickname ?? "빈 자리", avatar: room.mySeat === null ? "👤" : "😎", points: s0?.points ?? null }}
        op={{ name: s1?.nickname ?? "빈 자리", avatar: "🧑", points: s1?.points ?? null }}
        onPlay={a => act({ action: "play", move: a })}
        onFlipPick={pick => act({ action: "flippick", card: pick })}
        onGukjin={asPi => act({ action: "gukjin", asPi })}
        onGoStop={go => act({ action: "gostop", go })}
        onChongtong={win => { say(win ? "총통!" : "계속 쳐요"); sfx.ding("go"); act({ action: "chongtong", win }); }}
      >
        {!playing && !(settle && resultOpen) && (
          <div className={ui.overlay}>
            <div className={`${ui.card} ${styles.lobbyCard}`}>
              <h3>{room.status === "done" ? "다음 판 준비" : "대기실"}</h3>
              <div className={styles.seatsBox}>
                {([0, 1] as const).map(i => {
                  const s = room.seats[i];
                  const mine = s?.userId === myId;
                  return (
                    <div key={i} className={`${styles.seatCard} ${mine ? styles.seatMine : ""}`}>
                      {s ? (
                        <>
                          <b>{s.nickname}{s.userId === room.hostId && <span className={styles.hostTag}>방장</span>}</b>
                          <span>💰 {won(s.points)}</span>
                          <em className={`${styles.readyTag} ${room.ready[i] ? styles.readyOn : ""}`}>{room.ready[i] ? "✔ 준비 완료" : "준비 전"}</em>
                          {mine && !room.ready[i] && <button className={styles.ghost} onClick={() => act({ action: "sit", seat: null })}>일어나기</button>}
                        </>
                      ) : (
                        <>
                          <b className={styles.dimText}>빈 자리</b>
                          {room.mySeat === null && <button className="btn-primary" onClick={() => act({ action: "sit", seat: i })}>앉기</button>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {spectators.length > 0 && <p className={styles.askText}>구경: {spectators.map(m => m.nickname).join(", ")}</p>}
              <p className={styles.askText}>점당 {GOSTOP_POINT_PER_SCORE}P (소수점 버림) · {GOSTOP_MIN_POINTS}P 이상 있어야 칠 수 있어요. 두 사람 모두 준비 완료를 누르면 바로 시작해요. 이긴 사람이 선이에요.</p>
              {room.mySeat !== null ? (
                room.ready[0] ? (
                  <button className={`${styles.ghost} ${ui.startBtn}`} onClick={() => act({ action: "ready", ready: false })}>
                    {!s1 ? "상대를 기다리는 중… (준비 취소)" : "상대 준비를 기다리는 중… (준비 취소)"}
                  </button>
                ) : (
                  <button className={`btn-primary ${ui.startBtn}`} onClick={() => act({ action: "ready", ready: true })}>
                    {room.status === "done" ? "다음 판 준비 완료" : "준비 완료"}
                  </button>
                )
              ) : <p className={styles.dimText}>두 사람이 준비 완료하면 시작해요.</p>}
            </div>
          </div>
        )}
        {room.status === "done" && settle && resultOpen && (
          <div className={ui.overlay}>
            <div className={ui.card}>
              <div className={ui.bigIcon}>{settle.winnerSeat === null ? "🤝" : room.mySeat === null ? "🎴" : iWon ? "🎉" : "😵"}</div>
              <h3>{settle.winnerSeat === null ? "나가리" : `${room.seats[settle.winnerSeat]?.nickname ?? "?"} 승!`}</h3>
              {settle.winnerSeat !== null && <div className={`${ui.score} ${styles.gold}`}>{settle.score}점</div>}
              {settle.winnerSeat !== null && (
                <div className={`${styles.payLine} ${room.mySeat === null ? "" : iWon ? styles.plus : styles.minus}`}>
                  {settle.pending ? "포인트 정산 중…"
                    : room.mySeat === null ? `${settle.paid.toLocaleString()}P 이동`
                    : `${iWon ? "+" : "-"}${settle.paid.toLocaleString()}P`}
                  {!settle.pending && settle.paid < gostopPointsFor(settle.score) && <small> (진 사람 포인트가 모자라서 {settle.paid}P만)</small>}
                </div>
              )}
              <ul className={styles.resultLines}>{settle.lines.map(l => <li key={l}>{l}</li>)}</ul>
              <button className={`btn-primary ${ui.startBtn}`} onClick={() => setResultOpen(false)}>확인</button>
            </div>
          </div>
        )}
      </Board>
      <LiveChat game="gostop" roomId={roomId} side />
      </div>
    </div>
  );
}
