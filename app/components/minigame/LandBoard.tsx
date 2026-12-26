"use client";

// =============================================================
// 보드게임 · 지구 한 바퀴 판 화면 (BoardgameGame.tsx 안에서 쓴다) — 규칙 · 가격은 lib/landShared.ts, 그림은 landArt.tsx
// - 28칸이 판 둘레를 돌고, 가운데에서 주사위 · 고르기 · 엽서 · 결과가 나온다. PC는 가로(10×6), 폰은 세로(6×10)
// - 서버는 결과를 한꺼번에 보내므로, 주사위 → 한 칸씩 이동 → 엽서 순서로 보여 준 다음에 돈 · 땅을 새 상태로 바꾼다 (usePlayback)
// - 칸을 누르면 그 나라의 가격표가 가운데에 나온다
// =============================================================

import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./LandBoard.module.css";
import { Building, Die, Globe, PIECE_COLORS, Piece, SpecialIcon } from "./landArt";
import {
  AIRPORT_FEE, AIRPORT_MAX_STEPS, CARD_MS, CELL_COUNT, CONTINENTS, CUSTOMS_RATE, DICE_MS, LAND_CELLS, LAND_DEBT_MS, LAND_PICK_MS, LAND_ROLL_MS, LAND_ROUNDS,
  LEVELS, POSTCARDS, SALARY, SELL_RATE, START_CASH, TAKEOVER_RATE,
  baseTollOf, canBuildAt, cellsOf, continentBonus, costOf, countryAt, eul, sellPriceOf, stepMs, takeoverPriceOf, tollOf,
  type LandView, type SpecialKind,
} from "@/lib/landShared";

type Act = (body: Record<string, unknown>) => Promise<boolean>;

// ------------------------------------------------------------ 칸 위치

/** 둘레를 시계 방향으로 돈 좌표. home 은 우리 집이 놓일 자리 */
const ring = (cols: number, rows: number, home: number) => {
  const at: [number, number][] = [];
  for (let c = 0; c < cols; c++) at.push([c, 0]);
  for (let r = 1; r < rows; r++) at.push([cols - 1, r]);
  for (let c = cols - 2; c >= 0; c--) at.push([c, rows - 1]);
  for (let r = rows - 2; r >= 1; r--) at.push([0, r]);
  return LAND_CELLS.map((_, i) => at[(i + home) % at.length]);
};
const WIDE = ring(10, 6, 18);
const TALL = ring(6, 10, 16);
const place = (cell: number) => ({ "--c": WIDE[cell][0], "--r": WIDE[cell][1], "--tc": TALL[cell][0], "--tr": TALL[cell][1] }) as CSSProperties;

const SPECIAL_INFO: Record<SpecialKind, string> = {
  home: `지나거나 도착하면 용돈 ${SALARY}만을 받아요. 딱 도착하면 내 나라 한 곳에 건물을 지을 수 있어요.`,
  postcard: "엽서 한 장을 뽑아요. 좋은 소식일 수도, 나쁜 소식일 수도 있어요.",
  airport: `${AIRPORT_FEE}만을 내면 1~${AIRPORT_MAX_STEPS}칸 앞 중에서 원하는 칸으로 갈 수 있어요.`,
  storm: "다음에는 주사위를 1개만 굴릴 수 있어요.",
  customs: `가지고 있는 현금의 ${CUSTOMS_RATE * 100}%를 내요.`,
};

// ------------------------------------------------------------ 순서대로 보여 주기

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const positions = (v: LandView) => Object.fromEntries(v.players.map(p => [p.userId, p.pos])) as Record<number, number>;
const lastIdOf = (v: LandView) => Math.max(0, v.roll?.id ?? 0, v.card?.id ?? 0, ...v.moves.map(m => m.id));

function usePlayback(view: LandView) {
  const [shown, setShown] = useState(view);
  const [pos, setPos] = useState(() => positions(view));
  const [dice, setDice] = useState<{ values: number[]; rolling: boolean }>({ values: view.roll?.dice ?? [], rolling: false });
  const [card, setCard] = useState(view.card);
  const [playing, setPlaying] = useState(false);
  const latest = useRef(view);
  const seen = useRef({ key: view.gameKey, id: lastIdOf(view) });
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    latest.current = view;
    if (running.current) return;
    const settle = (v: LandView) => { setShown(v); setPos(positions(v)); setCard(v.card); setDice({ values: v.roll?.dice ?? [], rolling: false }); };
    const play = async () => {
      running.current = true;
      for (;;) {
        const v = latest.current;
        if (v.gameKey !== seen.current.key) seen.current = { key: v.gameKey, id: lastIdOf(v) }; // 새 판
        const events = [
          ...(v.roll ? [{ id: v.roll.id, kind: "roll" as const, dice: v.roll.dice }] : []),
          ...(v.card ? [{ id: v.card.id, kind: "card" as const, card: v.card }] : []),
          ...v.moves.map(m => ({ id: m.id, kind: "move" as const, move: m })),
        ].filter(e => e.id > seen.current.id).sort((a, b) => a.id - b.id);
        const e = events[0];
        if (!e || events.length > 9 || document.hidden) { // 할 일이 없거나 많이 밀렸으면 바로 지금 상태로
          seen.current.id = lastIdOf(v);
          settle(v);
          break;
        }
        setPlaying(true);
        seen.current.id = e.id;
        if (e.kind === "roll") {
          setCard(null);
          setDice({ values: e.dice, rolling: true });
          await wait(DICE_MS - 150);
          setDice({ values: e.dice, rolling: false });
          await wait(150);
        } else if (e.kind === "card") {
          setCard(e.card);
          await wait(CARD_MS);
        } else {
          for (const cell of e.move.path.slice(1)) {
            setPos(prev => ({ ...prev, [e.move.userId]: cell }));
            await wait(stepMs(e.move.path.length - 1));
          }
        }
        if (!mounted.current) break;
      }
      running.current = false;
      setPlaying(false);
    };
    play();
  }, [view]);

  return { shown, pos, dice, card, playing };
}

/** 돈이 바뀌면 잠깐 +/− 를 띄운다 */
function CashDelta({ cash }: { cash: number }) {
  const prev = useRef(cash);
  const [d, setD] = useState<{ n: number; key: number } | null>(null);
  useEffect(() => {
    if (cash === prev.current) return;
    const n = cash - prev.current;
    prev.current = cash;
    setD(x => ({ n, key: (x?.key ?? 0) + 1 }));
    const t = setTimeout(() => setD(null), 2200);
    return () => clearTimeout(t);
  }, [cash]);
  return d ? <em key={d.key} className={`${styles.delta} ${d.n > 0 ? styles.plus : styles.minus}`}>{d.n > 0 ? `+${d.n}` : `−${-d.n}`}</em> : null;
}

const Flag = ({ code, className }: { code: string; className?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={`/boardgame/flags/${code}.svg`} alt="" className={className} draggable={false} />
);

// ------------------------------------------------------------ 규칙

export function LandRules({ className }: { className?: string }) {
  return (
    <ol className={className}>
      <li><b>목표</b>: {START_CASH}만을 들고 세계를 돌며 나라를 사요. {LAND_ROUNDS}라운드가 끝났을 때 <b>재산(현금 + 투자한 돈)</b>이 가장 많거나, 모두 파산하고 혼자 남으면 이겨요.</li>
      <li><b>주사위</b>: 1개만 굴릴지 2개 굴릴지 내가 골라요. 2개가 같은 눈이면 한 번 더 굴려요 (한 차례에 한 번).</li>
      <li><b>나라</b>: 빈 나라는 살 수 있고, 내 나라에 다시 오면 {LEVELS.slice(1).join(" → ")} 순서로 한 단계씩 지어요. 남의 나라에 가면 통행료를 내요.</li>
      <li><b>사들이기</b>: 통행료를 낸 다음, 주인이 투자한 돈의 {TAKEOVER_RATE}배를 주고 그 나라를 가져올 수 있어요. 전망탑이 있는 나라는 안 돼요.</li>
      <li><b>대륙</b>: 한 대륙 4개국 중 3곳을 가지면 통행료 1.5배, 4곳을 모두 가지면 2배예요.</li>
      <li><b>특별한 칸</b>: 우리 집(용돈 {SALARY}만) · 환승 공항({AIRPORT_FEE}만 내고 1~{AIRPORT_MAX_STEPS}칸 골라 가기) · 엽서 · 태풍(다음엔 주사위 1개) · 세관(현금의 {CUSTOMS_RATE * 100}%)</li>
      <li><b>돈이 모자라면</b>: 투자한 돈의 {SELL_RATE * 100}%를 받고 나라를 팔아 갚아요. 다 팔아도 모자라면 파산이에요.</li>
      <li><b>시간</b>: 굴리기 {LAND_ROLL_MS / 1000}초 · 고르기 {LAND_PICK_MS / 1000}초 · 돈 마련하기 {LAND_DEBT_MS / 1000}초. 넘기면 주사위는 대신 굴리고, 사기와 짓기는 안 한 것으로 해요.</li>
    </ol>
  );
}

// ------------------------------------------------------------ 가격표

function PriceTable({ cell, view }: { cell: number; view: LandView }) {
  const x = LAND_CELLS[cell];
  if (x.kind !== "country") {
    return (
      <div className={styles.info}>
        <div className={styles.infoHead}><SpecialIcon kind={x.kind} className={styles.infoIcon} /><b>{x.name}</b></div>
        <p>{SPECIAL_INFO[x.kind]}</p>
      </div>
    );
  }
  const land = view.lands[cell];
  const bonus = land ? continentBonus(view.lands, land.owner, x.continent) : 1;
  return (
    <div className={styles.info}>
      <div className={styles.infoHead}>
        <Flag code={x.flag} className={styles.infoFlag} />
        <b>{x.name}</b>
        <span className={styles.contTag} style={{ background: CONTINENTS[x.continent].color }}>{CONTINENTS[x.continent].name}</span>
      </div>
      <table>
        <thead><tr><th>단계</th><th>드는 돈</th><th>통행료</th></tr></thead>
        <tbody>
          {LEVELS.map((name, i) => (
            <tr key={name} className={land?.level === i ? styles.rowOn : ""}><th>{name}</th><td>{costOf(cell, i)}만</td><td>{baseTollOf(cell, i)}만</td></tr>
          ))}
        </tbody>
      </table>
      {land && <p>주인 {view.players.find(p => p.userId === land.owner)?.name}{bonus > 1 ? ` · 대륙 보너스 ${bonus}배` : ""} · 지금 통행료 <b>{tollOf(view.lands, cell)}만</b></p>}
    </div>
  );
}

// ------------------------------------------------------------ 판

export default function LandBoard({ view, myId, live, turnLeft, turnMs, act }: {
  view: LandView; myId: number | null; live: boolean; turnLeft: number; turnMs: number; act: Act;
}) {
  const { shown: v, pos, dice, card, playing } = usePlayback(view);
  const [picked, setPicked] = useState<number | null>(null);
  const [look, setLook] = useState<number | null>(null);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);

  const nameOf = (id: number | null) => v.players.find(p => p.userId === id)?.name ?? "나간 사람";
  const colorOf = (id: number) => PIECE_COLORS[v.players.find(p => p.userId === id)?.piece ?? 0];
  const me = v.players.find(p => p.userId === myId) ?? null;
  const turn = v.players.find(p => p.userId === v.turnUserId) ?? null;
  const on = live && !v.over;
  const myTurn = on && !!me && !me.out && v.turnUserId === myId && !playing;

  const stepKey = `${v.gameKey}-${v.turnUserId}-${v.phase}-${v.roll?.id}-${Object.keys(v.lands).length}`;
  useEffect(() => { setPicked(null); setLook(null); }, [stepKey]);

  const send = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    await act(body);
    setBusy(false);
  };

  // 지금 고를 수 있는 칸
  const options: number[] = !myTurn || !me ? []
    : v.phase === "home" ? cellsOf(v.lands, me.userId).filter(c => canBuildAt(v.lands, me.userId, me.cash, c))
      : v.phase === "airport" ? Array.from({ length: AIRPORT_MAX_STEPS }, (_, i) => (me.pos + i + 1) % CELL_COUNT)
        : v.phase === "debt" ? cellsOf(v.lands, me.userId) : [];
  const clickCell = (cell: number) => {
    if (options.includes(cell)) setPicked(cell);
    else setLook(look === cell ? null : cell);
  };

  const who = turn ? `${turn.name} 님` : "";
  const here = turn ? LAND_CELLS[turn.pos].name : "";
  const status = v.over ? "여행 끝!"
    : playing ? `${nameOf(view.roll?.userId ?? view.turnUserId)} 님 이동 중`
      : myTurn ? { roll: "내 차례! 주사위를 굴려요", buy: `${eul(here)} 살까요?`, build: `${here}에 건물을 지을까요?`, takeover: `${eul(here)} 사들일까요?`, home: "우리 집 도착! 어디에 지을까요?", airport: "어디로 환승할까요?", debt: "나라를 팔아 돈을 마련해요" }[v.phase]
        : { roll: `${who} 차례`, buy: `${who}이 ${eul(here)} 살지 고민 중`, build: `${who}이 건물을 지을지 고민 중`, takeover: `${who}이 ${eul(here)} 사들일지 고민 중`, home: `${who}이 지을 곳을 고르는 중`, airport: `${who}이 환승할 곳을 고르는 중`, debt: `${who}이 돈을 마련하는 중` }[v.phase];

  const yesNo = (yes: string, no: string, detail: React.ReactNode) => (
    <>
      {detail}
      <div className={styles.go}>
        <button type="button" className={styles.ghost} disabled={busy} onClick={() => send({ action: "lanswer", yes: false })}>{no}</button>
        <button type="button" className={styles.main} disabled={busy} onClick={() => send({ action: "lanswer", yes: true })}>{yes}</button>
      </div>
    </>
  );

  const actions = () => {
    if (!myTurn || !me) return null;
    const cell = me.pos, l = v.lands[cell];
    switch (v.phase) {
      case "roll":
        return (
          <>
            <div className={styles.go}>
              <button type="button" className={styles.main} disabled={busy} onClick={() => send({ action: "lroll", dice: 1 })}>1개 굴리기<small>1~6칸</small></button>
              <button type="button" className={styles.main} disabled={busy || me.oneDie} onClick={() => send({ action: "lroll", dice: 2 })}>2개 굴리기<small>2~12칸</small></button>
            </div>
            {me.oneDie && <p className={styles.hint}>먹구름 때문에 이번에는 1개만 굴릴 수 있어요.</p>}
          </>
        );
      case "buy": return yesNo(`사기 −${costOf(cell, 0)}만`, "지나가기", <PriceTable cell={cell} view={v} />);
      case "build":
        return l && yesNo(`${LEVELS[l.level + 1]} 짓기 −${costOf(cell, l.level + 1)}만`, "안 짓기", (
          <p className={styles.change}><Building level={l.level + 1} className={styles.bigBuilding} /><span>통행료 {baseTollOf(cell, l.level)}만 <b>→ {baseTollOf(cell, l.level + 1)}만</b></span></p>
        ));
      case "takeover":
        return l && yesNo(`사들이기 −${takeoverPriceOf(cell, l.level)}만`, "안 하기", <PriceTable cell={cell} view={v} />);
      case "home": case "airport": {
        const p = picked;
        return (
          <>
            <div className={styles.chips}>
              {options.map(c => (
                <button key={c} type="button" className={`${styles.chip} ${p === c ? styles.chipOn : ""}`} aria-pressed={p === c} onClick={() => setPicked(c)}>
                  {countryAt(c) && <Flag code={countryAt(c)!.flag} />}{LAND_CELLS[c].name}
                  {v.phase === "home" && <small>{LEVELS[v.lands[c].level + 1]} {costOf(c, v.lands[c].level + 1)}만</small>}
                </button>
              ))}
            </div>
            <div className={styles.go}>
              <button type="button" className={styles.ghost} disabled={busy} onClick={() => send({ action: "lpick", cell: null })}>{v.phase === "home" ? "안 짓기" : "안 타기"}</button>
              <button type="button" className={styles.main} disabled={busy || p === null} onClick={() => send({ action: "lpick", cell: p })}>
                {p === null ? "칸을 골라 주세요" : v.phase === "home" ? `${LAND_CELLS[p].name}에 짓기` : `출발 −${AIRPORT_FEE}만`}
              </button>
            </div>
          </>
        );
      }
      case "debt":
        return (
          <>
            <p className={styles.hint}>{v.debt?.reason} <b>{v.debt?.amount}만</b> 중 <b>{(v.debt?.amount ?? 0) - me.cash}만</b>이 모자라요.</p>
            <div className={styles.chips}>
              {options.map(c => (
                <button key={c} type="button" className={`${styles.chip} ${picked === c ? styles.chipOn : ""}`} aria-pressed={picked === c} onClick={() => setPicked(c)}>
                  <Flag code={countryAt(c)!.flag} />{LAND_CELLS[c].name}<small>+{sellPriceOf(c, v.lands[c].level)}만</small>
                </button>
              ))}
            </div>
            <div className={styles.go}>
              <button type="button" className={styles.main} disabled={busy || picked === null} onClick={() => send({ action: "lsell", cell: picked })}>
                {picked === null ? "팔 나라를 골라 주세요" : `${LAND_CELLS[picked].name} 팔기 +${sellPriceOf(picked, v.lands[picked].level)}만`}
              </button>
            </div>
          </>
        );
    }
  };

  const rank = [...v.players].sort((a, b) => Number(!!a.out) - Number(!!b.out) || b.worth - a.worth);
  const pct = turnMs > 0 ? Math.max(0, Math.min(1, turnLeft / turnMs)) : 0;
  const showLook = look !== null && !(myTurn && (v.phase === "buy" || v.phase === "takeover"));

  return (
    <div className={styles.wrap}>
      <div className={styles.seats}>
        {v.players.map(p => (
          <div key={p.userId} className={`${styles.seat} ${p.userId === v.turnUserId ? styles.seatTurn : ""} ${p.out ? styles.seatOut : ""}`} style={{ "--who": PIECE_COLORS[p.piece] } as CSSProperties}>
            <Piece index={p.piece} className={styles.seatPiece} />
            <div className={styles.seatText}>
              <b>{p.name}{p.userId === myId ? " (나)" : ""}</b>
              {p.out ? <small>{p.out === "bankrupt" ? "파산" : "나감"}</small> : <small>재산 {p.worth}만<span className={styles.count}> · {cellsOf(v.lands, p.userId).length}개국</span></small>}
              {(p.oneDie || p.coupon) && !p.out && <small className={styles.tags}>{p.oneDie && <i>주사위 1개</i>}{p.coupon && <i>통행료 반값</i>}</small>}
            </div>
            {!p.out && <span className={styles.cash}>{p.cash}<small>만</small><CashDelta cash={p.cash} /></span>}
          </div>
        ))}
      </div>

      <div className={styles.frame}>
        <div className={styles.board}>
          {LAND_CELLS.map((x, i) => {
            const land = v.lands[i];
            const can = options.includes(i);
            const owner = land ? v.players.find(p => p.userId === land.owner) : null;
            return (
              <button key={i} type="button" onClick={() => clickCell(i)}
                className={`${styles.cell} ${x.kind !== "country" ? `${styles.special} ${styles[x.kind]}` : ""} ${can ? styles.can : ""} ${picked === i ? styles.picked : ""} ${options.length && !can ? styles.off : ""} ${look === i ? styles.look : ""}`}
                style={{ ...place(i), ...(x.kind === "country" ? { "--cont": CONTINENTS[x.continent].color } : {}), ...(land ? { "--own": colorOf(land.owner) } : {}) } as CSSProperties}
                aria-label={x.kind === "country" ? `${x.name}, ${land ? `${owner?.name} 소유 ${LEVELS[land.level]}, 통행료 ${tollOf(v.lands, i)}만` : `빈 나라, ${x.price}만`}` : x.name}>
                {x.kind === "country" ? (
                  <>
                    <span className={styles.pic}><Flag code={x.flag} />{land && land.level > 0 && <Building level={land.level} className={styles.building} />}</span>
                    <span className={styles.name}>{x.name}</span>
                    {land && owner
                      ? <span className={styles.owned}><Piece index={owner.piece} />{tollOf(v.lands, i)}만</span>
                      : <span className={styles.price}>{x.price}만</span>}
                  </>
                ) : (
                  <><SpecialIcon kind={x.kind} className={styles.specialIcon} /><span className={styles.name}>{x.name}</span></>
                )}
              </button>
            );
          })}

          {/* 말 */}
          <div className={styles.pawns} aria-hidden>
            {v.players.filter(p => !p.out).map(p => {
              const same = v.players.filter(q => !q.out && pos[q.userId] === pos[p.userId]);
              const k = same.findIndex(q => q.userId === p.userId) - (same.length - 1) / 2;
              return (
                <span key={p.userId} className={`${styles.pawn} ${p.userId === (playing ? view.roll?.userId : v.turnUserId) ? styles.pawnTurn : ""}`} style={{ ...place(pos[p.userId] ?? 0), "--k": k } as CSSProperties}>
                  <Piece index={p.piece} />
                </span>
              );
            })}
          </div>

          <div className={styles.center}>
            <Globe className={styles.globe} />
            <div className={styles.head}>
              <span className={styles.round}>{v.round}<small> / {LAND_ROUNDS} 라운드</small></span>
              <button type="button" className={styles.rulesBtn} aria-expanded={rules} onClick={() => setRules(!rules)}>{rules ? "닫기" : "규칙"}</button>
            </div>
            {rules ? <LandRules className={styles.rules} /> : (
              <div className={styles.stage}>
                <b className={`${styles.status} ${myTurn ? styles.statusMe : ""}`} aria-live="polite">{status}</b>
                {on && !playing && (
                  <span className={`${styles.timer} ${turnLeft < 8_000 ? styles.timerLow : ""}`}><i style={{ width: `${pct * 100}%` }} /><span>{Math.ceil(turnLeft / 1000)}초</span></span>
                )}
                {v.over ? (
                  <ol className={styles.result}>
                    {rank.map(p => (
                      <li key={p.userId} className={v.winners.includes(p.userId) ? styles.win : ""}>
                        <Piece index={p.piece} /><b>{p.name}</b>
                        <span>{p.out === "bankrupt" ? "파산" : p.out === "left" ? "나감" : `${p.worth}만`}</span>
                      </li>
                    ))}
                  </ol>
                ) : showLook ? (
                  <><PriceTable cell={look!} view={v} />{!myTurn && <button type="button" className={styles.ghost} onClick={() => setLook(null)}>닫기</button>}</>
                ) : card ? (
                  <div className={styles.card} key={card.id}>
                    <i aria-hidden />
                    <b>{POSTCARDS[card.index].title}</b>
                    <p>{POSTCARDS[card.index].text}</p>
                  </div>
                ) : dice.values.length > 0 && !(myTurn && (v.phase === "buy" || v.phase === "takeover" || v.phase === "debt")) ? (
                  <div className={`${styles.dice} ${dice.rolling ? styles.rolling : ""}`}>
                    {dice.values.map((n, i) => <Die key={i} n={n} />)}
                  </div>
                ) : null}
                {actions()}
                {myTurn && v.phase !== "roll" && v.again && <p className={styles.hint}>같은 눈! 이번 일이 끝나면 한 번 더 굴려요.</p>}
                {on && !me && <p className={styles.hint}>구경 중이에요. 다음 판부터 참여할 수 있어요.</p>}
                {on && me?.out === "bankrupt" && <p className={styles.hint}>파산했어요. 끝까지 구경할 수 있어요.</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
