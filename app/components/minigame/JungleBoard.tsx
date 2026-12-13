"use client";

// =============================================================
// 보드게임 · 정글 포커 판 화면 (BoardgameGame.tsx 안에서 쓴다) — 규칙은 lib/jungleShared.ts
// - 위: 지금 상황 + 남은 시간 / 가운데: 자리(손패 수 · 앞에 펼친 몬스터) / 건네지는 카드 · 방금 뒤집힌 카드
// - 아래: 내 차례 행동 (건네기: 카드 → 사람 → 말할 몬스터 / 받기: 진짜 · 거짓말 · 몰래 보고 넘기기) + 내 손패
// - 사람은 자리 카드를 눌러서 골라도 되고 아래 버튼으로 골라도 된다.
// =============================================================

import { useEffect, useState } from "react";
import styles from "./JungleBoard.module.css";
import {
  JUNGLE_LOSE_COUNT, JUNGLE_MONSTERS,
  type JungleView,
} from "@/lib/jungleShared";

type Act = (body: Record<string, unknown>) => Promise<boolean>;

const M = JUNGLE_MONSTERS;
/** 받침이 있으면 '이라며', 없으면 '라며' */
const rami = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? "이라며" : "라며";
};

/** 몬스터 카드 앞면 (직접 그린 무늬 + 이모지) */
export function MonsterCard({ kind, size = "md", count, selected, onClick, disabled, title }: {
  kind: number; size?: "sm" | "pc" | "md" | "lg"; count?: number; selected?: boolean; onClick?: () => void; disabled?: boolean; title?: string;
}) {
  const m = M[kind];
  const body = (
    <>
      <span className={styles.cardCorner}>{m.icon}</span>
      <span className={styles.cardArt} aria-hidden>{m.icon}</span>
      <span className={styles.cardName}>{m.short}</span>
      {count !== undefined && <b className={styles.cardCount}>×{count}</b>}
    </>
  );
  const cls = `${styles.card} ${styles[size]} ${selected ? styles.cardOn : ""}`;
  const style = { ["--mc" as string]: m.color, ["--md" as string]: m.deep };
  if (!onClick) return <span className={cls} style={style} title={title ?? m.name}>{body}</span>;
  return (
    <button type="button" className={cls} style={style} onClick={onClick} disabled={disabled} title={title ?? m.name} aria-pressed={selected}>
      {body}
    </button>
  );
}

function CardBack({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return <span className={`${styles.card} ${styles.back} ${styles[size]}`} aria-label="엎어 둔 카드"><span className={styles.backMark}>?</span></span>;
}

/** 말할 몬스터 고르기 (8종) */
function ClaimPicker({ value, onPick }: { value: number | null; onPick: (k: number) => void }) {
  return (
    <div className={styles.claims}>
      {M.map((m, k) => (
        <button key={k} type="button" className={`${styles.claimBtn} ${value === k ? styles.claimOn : ""}`} style={{ ["--mc" as string]: m.color }} onClick={() => onPick(k)}>
          <span>{m.icon}</span>{m.short}
        </button>
      ))}
    </div>
  );
}

export default function JungleBoard({ view, myId, nameOf, live, turnLeft, turnMs, act }: {
  view: JungleView; myId: number | null; nameOf: (id: number) => string; live: boolean; turnLeft: number; turnMs: number; act: Act;
}) {
  const f = view.flight;
  const meTurn = live && view.turnUserId === myId;
  const giving = meTurn && view.phase === "give";
  const answering = meTurn && view.phase === "respond" && !!f && !f.peeked;
  const passing = meTurn && view.phase === "respond" && !!f && f.peeked;

  const [card, setCard] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [claim, setClaim] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const stepKey = `${view.phase}-${view.turnUserId}-${f?.chain.length ?? 0}-${f?.peeked ?? false}-${view.reveal?.seq ?? 0}`;
  useEffect(() => { setCard(null); setTarget(null); setClaim(null); }, [stepKey]);

  const send = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    await act(body);
    setBusy(false);
  };

  // 지금 고를 수 있는 사람
  const alive = view.players.filter(p => !p.gone).map(p => p.userId);
  const targets = giving ? alive.filter(id => id !== myId)
    : passing && f ? alive.filter(id => id !== myId && !f.chain.includes(id)) : [];
  const picking = giving ? card !== null : passing;

  const pct = turnMs > 0 ? Math.max(0, Math.min(1, turnLeft / turnMs)) : 0;
  const statusText = view.over
    ? view.loser !== null ? `💀 ${nameOf(view.loser)} 님 패배!` : "게임이 끝났어요."
    : view.phase === "give"
      ? `${view.giver === myId ? "내가" : `${nameOf(view.giver)} 님이`} 카드를 건넬 차례`
      : f ? `${f.to === myId ? "내가" : `${nameOf(f.to)} 님이`} ${nameOf(f.from)} 님 카드에 답할 차례` : "";

  const r = view.reveal;
  const myHand = view.myHand;
  const handTotal = myHand ? myHand.reduce((a, b) => a + b, 0) : 0;

  // 자리 배치: 나는 아래, 나머지는 내 다음 사람부터 시계 방향으로 왼쪽 → 위(왼→오) → 오른쪽
  const meIdx = myId !== null ? view.order.indexOf(myId) : -1;
  const bottomId = meIdx >= 0 ? view.order[meIdx] : view.order[0];
  const start = view.order.indexOf(bottomId);
  const others = Array.from({ length: view.order.length - 1 }, (_, i) => view.order[(start + 1 + i) % view.order.length]);
  const side = others.length >= 3;
  const leftId = side ? others[0] : null;
  const rightId = side ? others[others.length - 1] : null;
  const topIds = side ? others.slice(1, -1) : others;
  const revealed = Array.from({ length: M.length }, (_, k) => view.players.reduce((a, p) => a + p.pile[k], 0));

  const seat = (id: number, pos: "top" | "left" | "right" | "bottom") => {
    const p = view.players.find(x => x.userId === id)!;
    const isGiver = view.phase === "give" && view.giver === id && !view.over;
    const isTo = view.phase === "respond" && f?.to === id && !view.over;
    const isFrom = view.phase === "respond" && f?.from === id && !view.over;
    const saw = !!f && f.chain.includes(id) && view.phase === "respond";
    const canPick = picking && targets.includes(id);
    const lost = view.loser === id;
    const danger = Math.max(...p.pile) >= JUNGLE_LOSE_COUNT - 1;
    const inner = (
      <>
        <div className={styles.seatHead}>
          <span className={styles.seatName}>{nameOf(id)}{id === myId ? " (나)" : ""}</span>
          <span className={styles.handInfo} title="손패"><span className={styles.miniBack} aria-hidden /><b>{p.handCount}</b></span>
          {isGiver && <span className={`${styles.tag} ${styles.tagTurn}`}>건네는 중</span>}
          {isTo && <span className={`${styles.tag} ${styles.tagTurn}`}>받는 중</span>}
          {isFrom && <span className={styles.tag}>건넴</span>}
          {saw && !isFrom && <span className={styles.tag} title="이 카드를 봤어요">👁 봤음</span>}
          {p.gone && <span className={styles.tag}>나감</span>}
          {lost && <span className={`${styles.tag} ${styles.tagLose}`}>패배</span>}
          {danger && !lost && <span className={styles.warn}>⚠ 위험</span>}
          {canPick && <span className={`${styles.tag} ${styles.tagPick}`}>{target === id ? "✓ 고름" : "여기 건네기"}</span>}
        </div>
        <div className={styles.pile}>
          {p.pile.every(n => n === 0) && <span className={styles.pileEmpty}>펼친 카드 없음</span>}
          {p.pile.map((n, k) => n > 0 && (
            <span key={k} className={`${styles.stack} ${n >= JUNGLE_LOSE_COUNT - 1 ? styles.stackHot : ""}`} style={{ ["--n" as string]: n }} title={`${M[k].name} ${n}장`}>
              {Array.from({ length: n }, (_, i) => <span key={i} className={styles.stackCard} style={{ ["--i" as string]: i }}><MonsterCard kind={k} size="pc" /></span>)}
              <b className={styles.stackCount}>{n}</b>
            </span>
          ))}
        </div>
      </>
    );
    const cls = `${styles.seat} ${styles[`pos_${pos}`]} ${isGiver || isTo ? styles.seatTurn : ""} ${id === myId ? styles.seatMe : ""} ${p.gone ? styles.seatGone : ""} ${lost ? styles.seatLost : ""} ${canPick ? styles.seatPick : ""} ${target === id ? styles.seatPicked : ""}`;
    return canPick
      ? <button key={id} type="button" className={cls} onClick={() => setTarget(id)} aria-pressed={target === id}>{inner}</button>
      : <div key={id} className={cls}>{inner}</div>;
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.table}>
        <div className={styles.top}>{topIds.map(id => seat(id, "top"))}</div>
        {leftId !== null && <div className={styles.left}>{seat(leftId, "left")}</div>}
        {rightId !== null && <div className={styles.right}>{seat(rightId, "right")}</div>}

        {/* 가운데: 상황 · 몬스터 안내판 · 오가는 카드 / 방금 뒤집힌 카드 */}
        <div className={styles.center}>
          <div className={styles.status}>
            <b className={styles.statusText}>{statusText}</b>
            {live && !view.over && (
              <span className={`${styles.timer} ${turnLeft < 10_000 ? styles.timerLow : ""}`}>
                <i style={{ width: `${pct * 100}%` }} />
                <span>{Math.ceil(turnLeft / 1000)}초</span>
              </span>
            )}
          </div>
          <div className={styles.centerRow}>
            <div className={styles.guide} aria-label="몬스터 안내판 (펼쳐진 장수)">
              {M.map((m, k) => (
                <span key={k} className={styles.guideCell} style={{ ["--mc" as string]: m.color, ["--md" as string]: m.deep }} title={`${m.name} · 펼쳐진 카드 ${revealed[k]}/8`}>
                  <span className={styles.guideIcon}>{m.icon}</span>
                  <span className={styles.guideName}>{m.short}</span>
                  <b className={styles.guideCount}>{revealed[k]}/8</b>
                </span>
              ))}
            </div>
            <div className={styles.play}>
              {f && view.phase === "respond" && !view.over && (
                <div className={styles.flight} key={`f${f.chain.length}`}>
                  <div className={styles.chain}>
                    {f.chain.map(id => <span key={id}>{nameOf(id)}</span>)}
                    <span className={styles.chainTo}>{nameOf(f.to)}</span>
                  </div>
                  <div className={styles.flightCard}>
                    <CardBack size="lg" />
                    <div className={styles.bubble} style={{ ["--mc" as string]: M[f.claim].color }}>
                      <small>{nameOf(f.from)}:</small>
                      “이건 <b>{M[f.claim].icon} {M[f.claim].short}</b>!”
                    </div>
                  </div>
                  {f.card !== null && (
                    <div className={styles.secret}>
                      🤫 내가 본 진짜 카드: <MonsterCard kind={f.card} size="sm" /><b>{M[f.card].short}</b>
                      {f.card === f.claim ? <span className={styles.truth}>진짜</span> : <span className={styles.lie}>거짓말</span>}
                    </div>
                  )}
                </div>
              )}
              {r && (view.phase === "give" || view.over) && (
                <div className={styles.reveal} key={`r${r.seq}`}>
                  <div className={styles.revealCard}><MonsterCard kind={r.card} size="lg" /></div>
                  <div className={styles.revealText}>
                    <p>{nameOf(r.from)} 님: “이건 {M[r.claim].short}!” → {nameOf(r.to)} 님: <b>{r.saidTrue ? "“진짜다!”" : "“거짓말!”"}</b>{r.timeout ? " (시간 초과)" : ""}</p>
                    <p className={styles.revealVerdict}>
                      실제로는 <b>{M[r.card].icon} {M[r.card].short}</b> · {r.card === r.claim ? "진짜였어요" : "거짓말이었어요"} →{" "}
                      <b className={styles.revealLoser}>{nameOf(r.loser)}</b> 님이 펼쳐요
                    </p>
                  </div>
                </div>
              )}
              {!f && !r && !view.over && <p className={styles.dim}>첫 카드를 기다리는 중…</p>}
            </div>
          </div>
        </div>

        <div className={styles.bottom}>
          {seat(bottomId, "bottom")}
          {/* 내 행동 */}
          {live && !view.over && myHand && (
            <div className={`${styles.action} ${meTurn ? styles.actionOn : ""}`}>
              <div className={styles.handHead}>내 손패 <b>{handTotal}</b>장</div>
              <div className={styles.hand}>
                {handTotal === 0 && <span className={styles.dim}>손패가 없어요. 건넬 차례가 오면 져요!</span>}
                {myHand.map((n, k) => n > 0 && (
                  <MonsterCard key={k} kind={k} count={n} selected={giving && card === k} disabled={!giving}
                    onClick={giving ? () => setCard(k) : undefined} />
                ))}
              </div>
              {giving && (
                <>
                  <div className={styles.step}><span>1</span> 위 손패에서 건넬 카드를 골라요 {card !== null && <em>→ {M[card].icon} {M[card].short}</em>}</div>
                  <div className={styles.step}><span>2</span> 누구에게? <small>(위 자리를 눌러도 돼요)</small></div>
                  <div className={styles.targets}>
                    {targets.map(id => (
                      <button key={id} type="button" className={`${styles.targetBtn} ${target === id ? styles.targetOn : ""}`} onClick={() => setTarget(id)} disabled={card === null}>
                        {nameOf(id)}
                      </button>
                    ))}
                  </div>
                  <div className={styles.step}><span>3</span> 뭐라고 말할까요? <small>(거짓말해도 돼요)</small></div>
                  <ClaimPicker value={claim} onPick={setClaim} />
                  <div className={styles.go}>
                    <button className="btn-primary" disabled={busy || card === null || target === null || claim === null}
                      onClick={() => send({ action: "jgive", card, to: target, claim })}>
                      {card !== null && target !== null && claim !== null ? `${nameOf(target)} 님에게 “${M[claim].short}”${rami(M[claim].short)} 건네기` : "건네기"}
                    </button>
                  </div>
                </>
              )}

              {answering && f && (
                <>
                  <div className={styles.ask}>
                    {nameOf(f.from)} 님이 “<b>{M[f.claim].icon} {M[f.claim].short}</b>”라고 했어요. 진짜일까요?
                  </div>
                  <div className={styles.answers}>
                    <button className={`${styles.answer} ${styles.ansTrue}`} disabled={busy} onClick={() => send({ action: "jguess", saidTrue: true })}>
                      ⭕ 진짜다<small>정말 {M[f.claim].short}야</small>
                    </button>
                    <button className={`${styles.answer} ${styles.ansLie}`} disabled={busy} onClick={() => send({ action: "jguess", saidTrue: false })}>
                      ❌ 거짓말!<small>{M[f.claim].short} 아니야</small>
                    </button>
                    <button className={`${styles.answer} ${styles.ansPass}`} disabled={busy || !f.canPass} onClick={() => send({ action: "jpeek" })}
                      title={f.canPass ? "" : "카드를 안 본 사람이 없어서 넘길 수 없어요"}>
                      👀 몰래 보고 넘기기<small>{f.canPass ? "보고 나면 꼭 넘겨야 해요" : "넘길 사람이 없어요"}</small>
                    </button>
                  </div>
                </>
              )}

              {passing && f && (
                <>
                  <div className={styles.ask}>
                    카드를 몰래 봤어요: {f.card !== null && <><MonsterCard kind={f.card} size="sm" /><b>{M[f.card].short}</b></>}. 아직 안 본 사람에게 넘겨요.
                  </div>
                  <div className={styles.step}><span>1</span> 누구에게?</div>
                  <div className={styles.targets}>
                    {targets.map(id => (
                      <button key={id} type="button" className={`${styles.targetBtn} ${target === id ? styles.targetOn : ""}`} onClick={() => setTarget(id)}>{nameOf(id)}</button>
                    ))}
                  </div>
                  <div className={styles.step}><span>2</span> 뭐라고 말할까요? <small>(앞사람과 달라도 돼요)</small></div>
                  <ClaimPicker value={claim} onPick={setClaim} />
                  <div className={styles.go}>
                    <button className="btn-primary" disabled={busy || target === null || claim === null}
                      onClick={() => send({ action: "jpass", to: target, claim })}>
                      {target !== null && claim !== null ? `${nameOf(target)} 님에게 “${M[claim].short}”${rami(M[claim].short)} 넘기기` : "넘기기"}
                    </button>
                  </div>
                </>
              )}

              {!meTurn && <p className={styles.waitText}>다른 사람 차례예요. 채팅으로 떠보세요 😏</p>}

            </div>
          )}
        </div>
      </div>

      {live && !view.over && !myHand && <p className={styles.dim}>구경 중이에요. 다음 판부터 참여할 수 있어요.</p>}
    </div>
  );
}
