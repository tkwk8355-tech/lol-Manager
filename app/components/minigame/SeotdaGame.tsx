"use client";

// =============================================================
// 미니게임: 섯다 (두 장 섯다 · 컴퓨터 1~3명)
// - 규칙 · 족보 · 컴퓨터 판단은 lib/seotdaEngine.ts.
// - 칩은 연습용 가짜 돈이고 이 브라우저에만 저장한다 (클랜 포인트와 상관없음). 다 잃으면 다시 10만 칩.
// =============================================================

import { useEffect, useRef, useState } from "react";
import ui from "./AimGame.module.css";
import styles from "./SeotdaGame.module.css";
import HwatuCard from "./HwatuCard";
import { act, aiAct, costOf, legalActs, newRound, rankHand, toCall, type Act, type SdState } from "@/lib/seotdaEngine";

const CHIPS_KEY = "seotda-chips";
const START_CHIPS = 100_000;
const ANTE = 1_000;
const AI_MS = 750;
const AI_NAMES = ["철수", "영희", "타짜"];
const AI_FACES = ["🧔", "👩", "🕶️"];

const won = (n: number) => `${n.toLocaleString()}`;

const RANK_TABLE: [string, string][] = [
  ["38광땡", "3월 광 + 8월 광"],
  ["13 · 18광땡", "1월 광 + 3 · 8월 광"],
  ["땡", "장땡(10) > 9땡 > … > 1땡"],
  ["알리", "1 + 2"],
  ["독사", "1 + 4"],
  ["구삥", "1 + 9"],
  ["장삥", "1 + 10"],
  ["장사", "4 + 10"],
  ["세륙", "4 + 6"],
  ["끗", "두 장 합의 끝자리 · 갑오(9) > … > 망통(0)"],
];
const SPECIAL_TABLE: [string, string][] = [
  ["땡잡이", "3광 + 7열끗 · 1~9땡을 잡음, 아니면 망통"],
  ["암행어사", "4열끗 + 7열끗 · 13 · 18광땡을 잡음, 아니면 1끗"],
  ["구사", "4 + 9 · 상대가 알리 이하면 재경기"],
  ["멍텅구리구사", "4열끗 + 9열끗 · 상대가 9땡 이하면 재경기"],
];

export default function SeotdaGame() {
  const [opponents, setOpponents] = useState(2);
  const [chips, setChips] = useState<number[]>([START_CHIPS, START_CHIPS, START_CHIPS, START_CHIPS]);
  const [s, setS] = useState<SdState | null>(null);
  const [record, setRecord] = useState({ win: 0, lose: 0 });
  const timer = useRef<number | null>(null);
  const dealerRef = useRef(0);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CHIPS_KEY) ?? "null");
      if (saved && typeof saved.me === "number") {
        setChips(c => [saved.me, ...c.slice(1)]);
        setRecord({ win: saved.win ?? 0, lose: saved.lose ?? 0 });
      }
    } catch { /* 무시 */ }
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  const save = (me: number, rec: { win: number; lose: number }) => {
    try { localStorage.setItem(CHIPS_KEY, JSON.stringify({ me, ...rec })); } catch { /* 무시 */ }
  };

  const names = ["나", ...AI_NAMES.slice(0, opponents)];

  const deal = (carry?: SdState) => {
    if (timer.current) clearTimeout(timer.current);
    // 컴퓨터가 파산하면 새 칩으로 채운다
    const base = chips.slice(0, names.length).map((c, i) => (i > 0 && c < ANTE ? START_CHIPS : c));
    if (carry?.result?.rematch) {
      const live = carry.seats.map((x, i) => i).filter(i => !carry.seats[i].folded);
      setS(newRound(names, carry.seats.map(x => x.chips), ANTE, carry.dealer, carry.pot, live));
      return;
    }
    dealerRef.current = carry?.result?.winners[0] ?? dealerRef.current;
    setS(newRound(names, base, ANTE, dealerRef.current % names.length));
  };

  // 컴퓨터 차례면 잠깐 생각하고 둔다
  useEffect(() => {
    if (!s || s.status !== "betting" || s.turn === 0) return;
    timer.current = window.setTimeout(() => setS(prev => (prev ? act(prev, prev.turn, aiAct(prev, prev.turn)) : prev)), AI_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [s]);

  // 판이 끝나면 칩 · 전적 저장
  const settledRef = useRef<SdState | null>(null);
  useEffect(() => {
    if (!s || s.status !== "over" || settledRef.current === s) return;
    settledRef.current = s;
    const next = chips.slice();
    s.seats.forEach((x, i) => { next[i] = x.chips; });
    setChips(next);
    if (s.result && !s.result.rematch && s.seats[0].total > 0) {
      const iWon = s.result.winners.includes(0);
      const rec = { win: record.win + (iWon ? 1 : 0), lose: record.lose + (iWon ? 0 : 1) };
      setRecord(rec);
      save(next[0], rec);
    } else save(next[0], record);
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps

  const myActs = s ? legalActs(s, 0) : [];
  const doAct = (a: Act) => { if (s && myActs.includes(a)) setS(act(s, 0, a)); };

  const resetChips = () => {
    const next = chips.slice(); next[0] = START_CHIPS;
    setChips(next); save(START_CHIPS, record); setS(null);
  };

  const over = s?.status === "over";
  const broke = (s ? s.seats[0].chips : chips[0]) < ANTE && (!s || over);
  const reveal = (i: number) => i === 0 || over;

  const seatView = (i: number) => {
    const x = s?.seats[i];
    const isWin = over && s?.result?.winners.includes(i);
    const rank = over ? s?.result?.ranks[i]
      : i === 0 && x && !x.folded && x.cards.length === 2 ? rankHand(x.cards[0], x.cards[1]) : null; // 내 패는 미리 보여준다
    return (
      <div key={i} className={`${styles.seat} ${i === 0 ? styles.me : ""} ${s?.turn === i && s.status === "betting" ? styles.turn : ""} ${x?.folded ? styles.folded : ""} ${isWin ? styles.win : ""}`}>
        <div className={styles.seatHead}>
          <span className={styles.face}>{i === 0 ? "😎" : AI_FACES[i - 1]}</span>
          <div className={styles.seatName}>
            <b>{names[i]}{s?.dealer === i && <span className={styles.dealer}>선</span>}</b>
            <span>🪙 {won(x?.chips ?? chips[i])}</span>
          </div>
        </div>
        <div className={styles.cards}>
          {x?.cards.map((c, k) => <HwatuCard key={`${k}-${c}`} id={reveal(i) && (i === 0 || !x.folded) ? c : null} className={styles.dealt} />)}
          {(!x || x.cards.length === 0) && <span className={styles.noCard} />}
        </div>
        <div className={styles.seatFoot}>
          {rank && <span className={styles.rankName}>{rank.name}</span>}
          {x?.last && !(over && rank) ? <span className={styles.bubble}>{x.last}</span> : !rank && <span className={styles.bubbleGhost}>·</span>}
          {!!x?.total && <span className={styles.betTag}>{won(x.total)}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className={ui.page}>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>🀄 섯다</h2>
          <p className={ui.sub}>컴퓨터 1~3명과 두 장 섯다. 한 장 받고 베팅, 한 장 더 받고 베팅! 칩은 연습용이라 포인트는 안 걸려요. (폰에서도 돼요)</p>
        </div>
      </div>

      <div className={ui.layout}>
        <div className={ui.stageCol}>
          <div className={`${ui.stage} ${styles.table}`}>
            <div className={styles.opps} data-n={opponents}>
              {names.slice(1).map((_, k) => seatView(k + 1))}
            </div>

            <div className={styles.center}>
              <div className={styles.pot}>
                <span>판돈</span>
                <b>🪙 {won(s?.pot ?? 0)}</b>
                {s && s.status === "betting" && <small>{s.round === 1 ? "첫 장 베팅" : "두 장 베팅"}{s.currentBet ? ` · 콜 ${won(s.currentBet)}` : ""}</small>}
              </div>
              {over && s?.result && <div className={styles.resultText} key={s.pot + s.result.text}>{s.result.text}</div>}
            </div>

            {seatView(0)}

            <div className={styles.actions}>
              {s && s.status === "betting" ? (
                (["die", toCall(s, 0) > 0 ? "call" : "check", "pping", "half", "ddadang"] as Act[]).map(a => {
                  const ok = myActs.includes(a);
                  const cost = ok ? costOf(s, 0, a) : 0;
                  const label = a === "die" ? "다이" : a === "check" ? "체크" : a === "call" ? "콜" : a === "pping" ? "삥" : a === "half" ? "하프" : "따당";
                  return (
                    <button key={a} type="button" className={`${styles.actBtn} ${styles[a]}`} disabled={!ok} onClick={() => doAct(a)}>
                      <b>{label}</b>
                      <small>{a === "die" || a === "check" ? " " : ok ? (cost >= s.seats[0].chips ? "올인" : won(cost)) : "-"}</small>
                    </button>
                  );
                })
              ) : over ? (
                <>
                  {broke ? (
                    <button type="button" className={`btn-primary ${styles.nextBtn}`} onClick={resetChips}>칩 다시 받기 (10만)</button>
                  ) : (
                    <button type="button" className={`btn-primary ${styles.nextBtn}`} onClick={() => deal(s!)}>
                      {s?.result?.rematch ? "재경기" : "다음 판"} <kbd>Space</kbd>
                    </button>
                  )}
                  <button type="button" className={styles.leaveBtn} onClick={() => setS(null)}>인원 바꾸기</button>
                </>
              ) : null}
            </div>
            {s && s.status === "betting" && s.turn !== 0 && <div className={styles.waiting}>{names[s.turn]} 생각 중…</div>}

            {!s && (
              <div className={ui.overlay}>
                <div className={ui.card}>
                  <div className={ui.bigIcon}>🀄</div>
                  <h3>섯다</h3>
                  <ul className={ui.rules}>
                    <li>기본금 {won(ANTE)} · 한 장 → 베팅 → 한 장 → 베팅</li>
                    <li>다이 · 체크 · 콜 · 삥 · 하프 · 따당</li>
                    <li>내 칩 🪙 {won(chips[0])}</li>
                  </ul>
                  <div className={styles.pickN}>
                    <span>상대</span>
                    {[1, 2, 3].map(n => (
                      <button key={n} type="button" className={opponents === n ? styles.on : ""} onClick={() => setOpponents(n)}>{n}명</button>
                    ))}
                  </div>
                  {broke ? (
                    <button className={`btn-primary ${ui.startBtn}`} onClick={resetChips}>칩 다시 받기 (10만)</button>
                  ) : (
                    <button className={`btn-primary ${ui.startBtn}`} onClick={() => deal()}>시작하기</button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <aside className={`ui-card ${styles.side}`}>
          <h4>내 칩 <small>(이 기기 · 연습용)</small></h4>
          <div className={styles.myChips}>🪙 {won(s ? s.seats[0].chips : chips[0])}</div>
          <p className={styles.small}>전적 {record.win}승 {record.lose}패</p>
          <h4>족보 (센 순서)</h4>
          <ol className={styles.table2}>
            {RANK_TABLE.map(([k, d]) => <li key={k}><b>{k}</b><span>{d}</span></li>)}
          </ol>
          <h4>특수패</h4>
          <ul className={styles.table2}>
            {SPECIAL_TABLE.map(([k, d]) => <li key={k}><b>{k}</b><span>{d}</span></li>)}
          </ul>
          <p className={styles.small}>광: 1 · 3 · 8월 / 열끗은 그림에 동물 · 물건이 있는 패</p>
        </aside>
      </div>
      <SpaceKey onSpace={() => { if (over && !broke && s) deal(s); }} />
    </div>
  );
}

function SpaceKey({ onSpace }: { onSpace: () => void }) {
  const ref = useRef(onSpace);
  ref.current = onSpace;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "BUTTON")) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return null;
}
