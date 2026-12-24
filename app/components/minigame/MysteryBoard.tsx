"use client";

// =============================================================
// 보드게임 · 비법 도둑 판 화면 (BoardgameGame.tsx 안에서 쓴다) — 규칙은 lib/mysteryShared.ts, 그림은 mysteryArt.tsx
// - 위: 지금 누가 무엇을 해야 하는지 + 남은 시간, 탐정 자리
// - PC: 추리 기록 | 야시장 지도 + 손패 · 행동 | 추리 수첩.  폰: 지도 / 수첩 / 기록 탭 + 아래에 손패 · 행동
// - 수첩: 확실한 칸은 서버가 준 정보로 자동 표시, 나머지는 눌러서 X → ? → O (이 브라우저에 판마다 저장)
// - 정답 · 남의 손패 · 남이 본 카드는 서버가 아예 보내지 않는다. 여기서 가리는 것은 없다.
// =============================================================

import { useEffect, useMemo, useState } from "react";
import styles from "./MysteryBoard.module.css";
import { CARD_TONE, CardArt } from "./mysteryArt";
import {
  ALLEYS, CARETAKER_ID, CARETAKER_NAME, KIND_LABEL, MYSTERY_CARDS, MYSTERY_SHOW_MS, MYSTERY_TURN_MS, PEOPLE, PLACES, TOOLS,
  autoNotes, cardName, distancesFrom, reachable,
  type MysteryLogView, type MysteryView,
} from "@/lib/mysteryShared";

type Act = (body: Record<string, unknown>) => Promise<boolean>;
type NameOf = (id: number) => string;
/** 'ㄹ' 말고 받침이 있으면 '으로', 아니면 '로' */
const euro = (word: string) => {
  const c = (word.charCodeAt(word.length - 1) - 0xac00) % 28;
  return c > 0 && c !== 8 ? "으로" : "로";
};

const SEAT_COLORS = ["#ffb84a", "#6fd3ff", "#ff8fb8", "#9be36d", "#c3a5ff", "#c9d2de"];

// ------------------------------------------------------------ 카드

function Card({ id, size = "md", selected, onClick, disabled, note }: {
  id: number; size?: "sm" | "md" | "lg"; selected?: boolean; onClick?: () => void; disabled?: boolean; note?: string;
}) {
  const c = MYSTERY_CARDS[id];
  const cls = `${styles.card} ${styles[size]} ${styles[c.kind]} ${selected ? styles.cardOn : ""}`;
  const body = (
    <>
      <span className={styles.cardPic} style={{ background: CARD_TONE[id] }}><CardArt id={id} /></span>
      <span className={styles.cardName}>{c.name}</span>
      {note && <span className={styles.cardNote}>{note}</span>}
    </>
  );
  const title = `${KIND_LABEL[c.kind]} · ${c.name}${c.kind === "person" ? ` (${c.desc})` : ""}`;
  return onClick
    ? <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-pressed={!!selected} title={title}>{body}</button>
    : <span className={cls} title={title}>{body}</span>;
}

function Picker({ label, cards, value, onPick }: { label: string; cards: number[]; value: number | null; onPick: (id: number) => void }) {
  return (
    <div className={styles.pick}>
      <span className={styles.pickLabel}>{label}</span>
      <div className={styles.pickRow}>{cards.map(c => <Card key={c} id={c} size="sm" selected={value === c} onClick={() => onPick(c)} />)}</div>
    </div>
  );
}

// ------------------------------------------------------------ 지도

type Layout = { w: number; h: number; art: number; font: number; at: Record<number, [number, number]>; stream: string; bend: number };
const WIDE: Layout = {
  w: 1000, h: 620, art: 118, font: 23, bend: 26,
  at: { 12: [130, 130], 16: [375, 95], 14: [635, 110], 19: [875, 200], 13: [470, 325], 17: [125, 385], 15: [285, 520], 18: [735, 480] },
  stream: "M-20 300C60 330 70 450 170 440S330 340 470 370 620 610 780 640",
};
const TALL: Layout = {
  w: 600, h: 720, art: 116, font: 27, bend: 18,
  at: { 12: [90, 115], 16: [275, 90], 14: [465, 110], 19: [522, 345], 13: [258, 370], 17: [85, 350], 15: [125, 590], 18: [400, 600] },
  stream: "M-20 300C30 420 130 440 180 420S260 400 330 415 380 500 270 560 240 690 265 740",
};
const alleyPath = (l: Layout, a: number, b: number, i: number) => {
  const [x1, y1] = l.at[a], [x2, y2] = l.at[b];
  const len = Math.hypot(x2 - x1, y2 - y1), k = (i % 2 ? 1 : -1) * l.bend;
  return `M${x1} ${y1}Q${(x1 + x2) / 2 - ((y2 - y1) / len) * k} ${(y1 + y2) / 2 + ((x2 - x1) / len) * k} ${x2} ${y2}`;
};

function MarketMap({ layout: l, className, view, colorOf, nameOf, options, picked, onPick }: {
  layout: Layout; className: string; view: MysteryView; colorOf: NameOf; nameOf: NameOf;
  options: number[]; picked: number | null; onPick: (place: number) => void;
}) {
  const turn = view.players.find(p => p.userId === view.turnUserId);
  const dist = options.length && turn?.place ? distancesFrom(turn.place) : null;
  return (
    <svg viewBox={`0 0 ${l.w} ${l.h}`} className={`${styles.map} ${className}`} role="group" aria-label="야시장 지도">
      <rect width={l.w} height={l.h} rx="26" fill="#1b2148" />
      {Array.from({ length: 34 }, (_, i) => (
        <circle key={i} cx={(i * 197 + 41) % l.w} cy={(i * 113 + 29) % l.h} r={(i % 3) + 1.2} fill={i % 4 ? "#39427c" : "#6a5a86"} />
      ))}
      <path d={l.stream} fill="none" stroke="#162b57" strokeWidth="62" strokeLinecap="round" />
      <path d={l.stream} fill="none" stroke="#234a86" strokeWidth="46" strokeLinecap="round" />
      <path d={l.stream} fill="none" stroke="#4d86c9" strokeWidth="3" strokeDasharray="22 40" strokeLinecap="round" opacity=".7" />
      {ALLEYS.map(([a, b], i) => {
        const d = alleyPath(l, a, b, i);
        return (
          <g key={i} fill="none" strokeLinecap="round">
            <path d={d} stroke="#0f1330" strokeWidth="34" />
            <path d={d} stroke="#6b5570" strokeWidth="26" />
            <path d={d} stroke="#ffcf73" strokeWidth="5" strokeDasharray="1 24" opacity=".9" />
          </g>
        );
      })}
      {PLACES.map(id => {
        const [x, y] = l.at[id];
        const can = options.includes(id);
        const r = l.art / 2;
        const here = view.players.filter(p => p.place === id && !p.gone);
        const w = cardName(id).length * l.font * 0.86 + 26;
        return (
          <g key={id} transform={`translate(${x} ${y})`}
            className={`${styles.spot} ${can ? styles.spotCan : ""} ${picked === id ? styles.spotOn : ""} ${options.length && !can && turn?.place !== id ? styles.spotOff : ""}`}
            {...(can ? {
              role: "button", tabIndex: 0, "aria-label": `${cardName(id)} ${dist?.get(id)}걸음`, "aria-pressed": picked === id, onClick: () => onPick(id),
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(id); } },
            } : {})}>
            <circle r={r + 24} fill="#ffb84a" opacity=".1" />
            <circle r={r + 6} className={styles.spotRing} />
            <circle r={r} fill="#2a2f63" />
            <svg x={-r * 0.8} y={-r * 0.88} width={r * 1.6} height={r * 1.6} viewBox="0 0 100 100"><CardArt id={id} /></svg>
            <g transform={`translate(0 ${r + 6})`}>
              <rect x={-w / 2} y={-l.font * 0.8} width={w} height={l.font * 1.6} rx={l.font * 0.8} className={styles.plaque} />
              <text textAnchor="middle" dominantBaseline="central" fontSize={l.font} className={styles.plaqueText}>{cardName(id)}</text>
            </g>
            {can && (
              <g transform={`translate(${r * 0.8} ${-r * 0.8})`}>
                <circle r={l.font * 0.8} fill="#ffcf5a" stroke="#1c1730" strokeWidth="3" />
                <text textAnchor="middle" dominantBaseline="central" fontSize={l.font * 0.95} fontWeight="900" fill="#2a1c06">{dist?.get(id)}</text>
              </g>
            )}
            {here.map((p, i) => (
              <g key={p.userId} transform={`translate(${(i - (here.length - 1) / 2) * l.font * 1.65} ${-r - 2})`} className={p.userId === view.turnUserId ? styles.pawnTurn : ""}>
                <title>{nameOf(p.userId)}</title>
                <path d={`M${l.font * 0.5} ${l.font * 0.5}l${l.font * 0.45} ${l.font * 0.45}`} stroke="#1c1730" strokeWidth="9" strokeLinecap="round" />
                <circle r={l.font * 0.78} fill={colorOf(p.userId)} stroke="#1c1730" strokeWidth="3.5" />
                <text textAnchor="middle" dominantBaseline="central" fontSize={l.font * 0.85} fontWeight="900" fill="#1c1730">{[...nameOf(p.userId)][0]}</text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

// ------------------------------------------------------------ 수첩

const NEXT_MEMO: Record<string, string> = { "": "X", X: "?", "?": "O", O: "" };
const MEMO_PREFIX = "mystery-memo-";

function useNoteMemo(gameKey: string, myId: number | null) {
  const key = `${MEMO_PREFIX}${myId}-${gameKey}`;
  const [memo, setMemo] = useState<Record<string, string>>({});
  useEffect(() => {
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
      // 지난 판 메모는 치운다
      for (const k of Object.keys(localStorage)) if (k.startsWith(`${MEMO_PREFIX}${myId}-`) && k !== key) localStorage.removeItem(k);
    } catch { /* 저장소를 못 쓰면 이 화면에서만 기억한다 */ }
    setMemo(saved);
  }, [key, myId]);
  const toggle = (cell: string) => {
    const next = { ...memo, [cell]: NEXT_MEMO[memo[cell] ?? ""] };
    if (!next[cell]) delete next[cell];
    setMemo(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 무시 */ }
  };
  return { memo, toggle };
}

function Notebook({ view, myId, nameOf, colorOf }: { view: MysteryView; myId: number | null; nameOf: NameOf; colorOf: NameOf }) {
  const auto = useMemo(() => autoNotes(view, myId), [view, myId]);
  const { memo, toggle } = useNoteMemo(view.gameKey, myId);
  const seats = view.players.map(p => p.userId);
  const MARK: Record<string, string> = { O: "O", X: "✕", "?": "?" };
  return (
    <div className={styles.note}>
      <table>
        <thead>
          <tr>
            <th className={styles.noteTitle}>추리 수첩</th>
            {seats.map(id => (
              <th key={id} title={nameOf(id)}><i style={{ background: colorOf(id) }} /><span>{id === myId ? "나" : id === CARETAKER_ID ? "관리인" : nameOf(id)}</span></th>
            ))}
          </tr>
        </thead>
        {([["인물", PEOPLE], ["도구", TOOLS], ["장소", PLACES]] as const).map(([label, cards]) => (
          <tbody key={label}>
            <tr className={styles.noteKind}><th colSpan={seats.length + 1}>{label}</th></tr>
            {cards.map(c => {
              const open = view.publicCards.includes(c);
              const known = open || seats.some(id => auto[`${c}:${id}`] === "O");
              return (
                <tr key={c} className={known ? styles.noteKnown : ""}>
                  <th><CardArt id={c} /><span>{cardName(c)}</span>{open && <em>공개</em>}</th>
                  {seats.map(id => {
                    const k = `${c}:${id}`;
                    const a = auto[k];
                    if (a) return <td key={id}><span className={a === "O" ? styles.autoO : styles.autoX}>{MARK[a]}</span></td>;
                    const m = memo[k] ?? "";
                    return (
                      <td key={id}>
                        <button type="button" className={`${styles.memo} ${m === "O" ? styles.memoO : m === "?" ? styles.memoQ : ""}`} disabled={myId === null}
                          aria-label={`${cardName(c)} · ${nameOf(id)} 메모 ${m || "없음"}`} onClick={() => toggle(k)}>{MARK[m] ?? ""}</button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      <p className={styles.noteHelp}>테두리 없는 칸은 확실한 정보예요. 점선 칸을 누르면 ✕ → ? → O 메모가 돼요.</p>
    </div>
  );
}

// ------------------------------------------------------------ 기록

function LogItem({ e, myId, nameOf }: { e: MysteryLogView; myId: number | null; nameOf: NameOf }) {
  const who = (id: number) => (id === myId ? "나" : nameOf(id));
  if (e.kind === "leave") return <li className={styles.logItem}><b>{who(e.by)}</b> 나감 <small>공개: {e.cards.map(cardName).join(" · ")}</small></li>;
  const cards = `${cardName(e.person)} · ${cardName(e.tool)} · ${cardName(e.place)}`;
  if (e.kind === "accuse") {
    return <li className={`${styles.logItem} ${styles.logAccuse}`}><b>{who(e.by)}</b> 최종 고발 <small>{cards}</small><span className={e.ok ? styles.ansShown : styles.ansWait}>{e.ok ? "정답!" : "틀림"}</span></li>;
  }
  const shower = e.answers.find(a => a.result === "shown");
  return (
    <li className={styles.logItem}>
      <b>{who(e.by)}</b> 추리 <small>{cards}</small>
      <span className={styles.answers}>
        {e.answers.map((a, i) => (
          <span key={i} className={a.result === "shown" ? styles.ansShown : a.result === "wait" ? styles.ansWait : styles.ansNone}>
            {who(a.userId)} {{ none: "없음", shown: "보여줌", wait: "고르는 중", left: "나감" }[a.result]}
          </span>
        ))}
      </span>
      {e.card !== null && shower && (
        <span className={styles.logSecret}>{shower.userId === myId ? "내가 보여 준 카드" : "내가 본 카드"}: <b>{cardName(e.card)}</b></span>
      )}
    </li>
  );
}

// ------------------------------------------------------------ 규칙

export function MysteryRules({ className }: { className?: string }) {
  return (
    <ol className={className}>
      <li><b>목표</b>: 사라진 비법 소스를 <b>누가 · 무엇으로 · 어디에</b> 숨겼는지 가장 먼저 밝히면 이겨요. 우리는 모두 탐정이고, 카드 속 인물과는 상관없어요.</li>
      <li><b>카드</b>: 종류마다 1장씩 3장이 정답으로 숨겨져요. 나머지는 똑같이 나눠 갖고, 남는 카드는 모두에게 공개해요. 누가 가진 카드는 정답이 아니에요!</li>
      <li><b>이동</b>: 내 차례엔 발걸음(1~3) 안에 있는 <b>다른 장소</b>로 가요.</li>
      <li><b>추리</b>: 도착한 장소에서 인물과 도구를 골라요. 다음 사람부터 맞는 카드가 있는지 답하고, 처음으로 가진 사람이 <b>나에게만</b> 한 장을 보여 줘요. 내 카드를 섞어서 떠봐도 돼요.</li>
      <li><b>최종 고발</b>: 내 차례라면 어디서든 할 수 있어요. 맞으면 승리, 틀리면 차례 없이 반박만 해요. 고발에 실패하지 않은 사람이 한 명 남으면 그 사람이 이겨요.</li>
      <li><b>시간</b>: 한 차례 {MYSTERY_TURN_MS / 1000}초 · 반박 {MYSTERY_SHOW_MS / 1000}초. 둘이 할 때는 차례 없는 ‘{CARETAKER_NAME}’도 카드를 갖고 반박해요.</li>
    </ol>
  );
}

// ------------------------------------------------------------ 판

export default function MysteryBoard({ view, myId: viewerId, live, turnLeft, turnMs, act }: {
  view: MysteryView; myId: number | null; live: boolean; turnLeft: number; turnMs: number; act: Act;
}) {
  const myId = view.myHand ? viewerId : null; // 구경하는 사람은 null
  const nameOf: NameOf = id => view.players.find(p => p.userId === id)?.name ?? "나간 사람";
  const colorOf: NameOf = id => (id === CARETAKER_ID ? SEAT_COLORS[5] : SEAT_COLORS[view.order.filter(x => x !== CARETAKER_ID).indexOf(id)] ?? "#888");
  const [tab, setTab] = useState<"map" | "note" | "log">("map");
  const [rules, setRules] = useState(false);
  const [accusing, setAccusing] = useState(false);
  const [place, setPlace] = useState<number | null>(null);
  const [person, setPerson] = useState<number | null>(null);
  const [tool, setTool] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const playing = live && !view.over;
  const myTurn = playing && myId !== null && view.turnUserId === myId;
  const choosing = playing && !!view.myChoices;
  const me = view.players.find(p => p.userId === myId);
  const turnPlace = view.players.find(p => p.userId === view.turnUserId)?.place ?? null;

  const stepKey = `${view.gameKey}-${view.phase}-${view.turnUserId}-${view.actorId}-${view.log.length}`;
  useEffect(() => { setPlace(null); setPerson(null); setTool(null); setShown(null); setAccusing(false); }, [stepKey]);
  useEffect(() => { if (myTurn && view.phase === "move") setTab("map"); }, [myTurn, view.phase]);

  const send = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    await act(body);
    setBusy(false);
  };

  const options = myTurn && view.phase === "move" && !accusing && turnPlace !== null ? reachable(turnPlace, view.steps) : [];
  const guesses = view.log.filter((e): e is Extract<MysteryLogView, { kind: "guess" }> => e.kind === "guess");
  const last = guesses[guesses.length - 1];
  const lastShower = last?.answers.find(a => a.result === "shown");
  const turnName = view.turnUserId === null ? "" : nameOf(view.turnUserId);

  const status = view.over
    ? view.winner !== null ? `${nameOf(view.winner)} 님 승리!` : "게임이 끝났어요"
    : accusing && myTurn ? "최종 고발! 누가 · 무엇으로 · 어디에 숨겼는지 골라 주세요"
    : choosing ? `${turnName} 님에게 보여 줄 카드를 골라 주세요`
      : view.phase === "show" ? `${nameOf(view.actorId!)} 님이 보여 줄 카드를 고르고 있어요`
        : myTurn
          ? { move: `내 차례! 발걸음 ${view.steps}, 이동할 곳을 골라 주세요`, guess: `${cardName(turnPlace!)}에서 추리할 인물과 도구를 골라 주세요`, after: "차례를 마치거나 최종 고발을 할 수 있어요" }[view.phase]
          : { move: `${turnName} 님이 이동할 곳을 고르고 있어요`, guess: `${turnName} 님이 ${cardName(turnPlace!)}에서 추리하고 있어요`, after: `${turnName} 님이 단서를 정리하고 있어요` }[view.phase];
  const pct = turnMs > 0 ? Math.max(0, Math.min(1, turnLeft / turnMs)) : 0;

  // ---- 방금 추리 결과 한 줄 (추리한 사람 · 보여 준 사람에게만 카드가 온다)
  const lastResult = last && view.phase !== "show" && (
    lastShower
      ? last.card !== null
        ? <div className={styles.reveal} key={last.id}>
            <Card id={last.card} size="md" />
            <p>{last.by === myId ? <><b>{nameOf(lastShower.userId)}</b>{lastShower.userId === CARETAKER_ID ? "이" : " 님이"} 나에게만 보여 줬어요</> : <><b>{nameOf(last.by)}</b> 님에게만 보여 줬어요{last.auto ? " (시간 초과로 자동 선택)" : ""}</>}</p>
          </div>
        : <p className={styles.dim}>{nameOf(lastShower.userId)}{lastShower.userId === CARETAKER_ID ? "이" : " 님이"} {nameOf(last.by)} 님에게 카드 한 장을 보여 줬어요.</p>
      : <p className={styles.nobody}>아무도 반박하지 못했어요!{last.by === myId ? " 내 카드가 아니라면 정답일지도 몰라요." : ""}</p>
  );

  const canAccuse = myTurn && view.phase !== "show";
  const actions = () => {
    if (accusing && canAccuse) {
      const ready = person !== null && tool !== null && place !== null;
      return (
        <div className={`${styles.step} ${styles.accuse}`}>
          <p className={styles.stepTitle}>최종 고발 <small>기회는 한 번! 틀리면 차례가 없어져요</small></p>
          <Picker label="누가" cards={PEOPLE} value={person} onPick={setPerson} />
          <Picker label="무엇으로" cards={TOOLS} value={tool} onPick={setTool} />
          <Picker label="어디에" cards={PLACES} value={place} onPick={setPlace} />
          <div className={styles.go}>
            <button type="button" className="btn-secondary" onClick={() => { setAccusing(false); setPlace(null); }}>취소</button>
            <button type="button" className={styles.danger} disabled={!ready || busy} onClick={() => send({ action: "maccuse", person, tool, place })}>
              {ready ? `${cardName(person)} · ${cardName(tool)} · ${cardName(place)} 고발하기` : "셋을 모두 골라 주세요"}
            </button>
          </div>
        </div>
      );
    }
    if (choosing && last) {
      return (
        <div className={styles.step}>
          <p className={styles.stepTitle}>{turnName} 님의 추리: {cardName(last.person)} · {cardName(last.tool)} · {cardName(last.place)}</p>
          <div className={styles.pickRow}>{view.myChoices!.map(c => <Card key={c} id={c} size="md" selected={shown === c} onClick={() => setShown(c)} />)}</div>
          <div className={styles.go}>
            <button type="button" className="btn-primary" disabled={shown === null || busy} onClick={() => send({ action: "mshow", card: shown })}>
              {shown === null ? "한 장을 골라 주세요" : `${turnName} 님에게만 ‘${cardName(shown)}’ 보여 주기`}
            </button>
          </div>
        </div>
      );
    }
    if (!myTurn) return <div className={styles.step}>{lastResult || <p className={styles.dim}>{me?.failed ? "고발에 실패해서 이제 반박만 해요." : "다른 탐정의 추리를 잘 살펴보세요."}</p>}</div>;
    const accuseBtn = <button type="button" className={styles.accuseBtn} onClick={() => { setAccusing(true); setPlace(null); }}>최종 고발</button>;
    if (view.phase === "move") {
      return (
        <div className={styles.step}>
          <p className={styles.stepTitle}>발걸음 <b className={styles.steps}>{view.steps}</b> <small>지도에서 밝게 빛나는 곳을 눌러도 돼요</small></p>
          <div className={styles.chips}>
            {options.map(p => <button key={p} type="button" className={`${styles.chip} ${place === p ? styles.chipOn : ""}`} aria-pressed={place === p} onClick={() => setPlace(p)}>{cardName(p)}</button>)}
          </div>
          <div className={styles.go}>
            {accuseBtn}
            <button type="button" className="btn-primary" disabled={place === null || busy} onClick={() => send({ action: "mmove", place })}>{place === null ? "장소를 골라 주세요" : `${cardName(place)}${euro(cardName(place))} 이동`}</button>
          </div>
        </div>
      );
    }
    if (view.phase === "guess") {
      const ready = person !== null && tool !== null;
      return (
        <div className={styles.step}>
          <Picker label="누가" cards={PEOPLE} value={person} onPick={setPerson} />
          <Picker label="무엇으로" cards={TOOLS} value={tool} onPick={setTool} />
          <div className={styles.go}>
            {accuseBtn}
            <button type="button" className="btn-primary" disabled={!ready || busy} onClick={() => send({ action: "mguess", person, tool })}>
              {ready ? `${cardName(person)} · ${cardName(tool)} · ${cardName(turnPlace!)} 추리하기` : "인물과 도구를 골라 주세요"}
            </button>
          </div>
        </div>
      );
    }
    if (view.phase === "after") {
      return (
        <div className={styles.step}>
          {lastResult}
          <div className={styles.go}>{accuseBtn}<button type="button" className="btn-primary" disabled={busy} onClick={() => send({ action: "mend" })}>차례 마치기</button></div>
        </div>
      );
    }
    return <div className={styles.step}><p className={styles.dim}>반박을 기다리는 중이에요…</p></div>;
  };

  const mapProps = { view, colorOf, nameOf, options, picked: place, onPick: setPlace };
  return (
    <div className={styles.wrap}>
      <div className={styles.table} data-tab={tab}>
        <div className={styles.string} aria-hidden>{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>
        <div className={styles.top}>
        <div className={styles.head}>
          <b className={`${styles.status} ${myTurn || choosing ? styles.statusMe : ""}`} aria-live="polite">{status}</b>
          {playing && (
            <span className={`${styles.timer} ${turnLeft < 10_000 ? styles.timerLow : ""}`}>
              <i style={{ width: `${pct * 100}%` }} /><span>{Math.ceil(turnLeft / 1000)}초</span>
            </span>
          )}
          <button type="button" className={styles.rulesBtn} aria-expanded={rules} onClick={() => setRules(!rules)}>{rules ? "규칙 닫기" : "규칙 보기"}</button>
        </div>
        {rules && <MysteryRules className={styles.rules} />}

        <div className={styles.seats}>
          {view.players.map(p => (
            <span key={p.userId} className={`${styles.seat} ${p.userId === view.actorId ? styles.seatTurn : ""} ${p.gone ? styles.seatGone : ""}`}>
              <i style={{ background: colorOf(p.userId) }} />
              <b>{nameOf(p.userId)}{p.userId === myId ? " (나)" : ""}</b>
              <small>{p.gone ? "나감" : p.failed ? "고발 실패 · 반박만" : `카드 ${p.handCount}장`}</small>
            </span>
          ))}
        </div>

        {view.over && view.solution && (
          <div className={styles.result}>
            <div>
              <h3>{view.winner !== null ? `${nameOf(view.winner)} 님이 비법 도둑을 잡았어요!` : "사람이 부족해서 게임이 끝났어요"}</h3>
              <p>{view.winReason === "last" ? "다른 탐정이 모두 물러나 마지막까지 남았어요." : view.winReason === "accuse" ? "최종 고발이 딱 맞았어요." : ""} 이번 판의 정답이에요.</p>
            </div>
            <div className={styles.answer}>
              <Card id={view.solution.person} size="lg" /><Card id={view.solution.tool} size="lg" /><Card id={view.solution.place} size="lg" />
            </div>
          </div>
        )}

        </div>

        <div className={styles.tabs} role="tablist">
          {([["map", "지도"], ["note", "수첩"], ["log", "기록"]] as const).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? styles.tabOn : ""} onClick={() => setTab(k)}>{t}</button>
          ))}
        </div>

        <div className={styles.mapBox}>
          <MarketMap layout={WIDE} className={styles.wide} {...mapProps} />
          <MarketMap layout={TALL} className={styles.tall} {...mapProps} />
        </div>
        <div className={styles.noteBox}><Notebook view={view} myId={myId} nameOf={nameOf} colorOf={colorOf} /></div>
        <div className={styles.logBox}>
          <h4>추리 기록</h4>
          {view.log.length === 0 && <p className={styles.dim}>아직 추리가 없어요.</p>}
          <ol>{[...view.log].reverse().map(e => <LogItem key={e.id} e={e} myId={myId} nameOf={nameOf} />)}</ol>
        </div>

        <div className={`${styles.dock} ${myTurn || choosing ? styles.dockOn : ""}`}>
          {playing && myId !== null && actions()}
          {playing && myId === null && <p className={styles.dim}>구경 중이에요. 다음 판부터 참여할 수 있어요.</p>}
          <div className={styles.hands}>
            {view.myHand && <div><span className={styles.pickLabel}>내 카드</span><div className={styles.pickRow}>{view.myHand.map(c => <Card key={c} id={c} size="sm" />)}</div></div>}
            {view.publicCards.length > 0 && <div><span className={styles.pickLabel}>공개 카드</span><div className={styles.pickRow}>{view.publicCards.map(c => <Card key={c} id={c} size="sm" />)}</div></div>}
          </div>
        </div>
      </div>
    </div>
  );
}
