"use client";

// =============================================================
// 보드게임 · 스플렌더 판 화면 (BoardgameGame.tsx 안에서 쓴다)
// - 위: 귀족 / 가운데: 3·2·1단계 덱 + 펼쳐진 카드 4장씩 / 오른쪽: 은행 토큰
// - 아래: 행동 줄(고른 것에 따라 가져오기 · 구매 · 찜하기) + 내 토큰 · 보너스 · 찜한 카드
// - 옆: 다른 사람들 점수 · 토큰 · 보너스
// - 보석을 누르면 고르기(다른 색 3개 / 같은 색을 한 번 더 누르면 2개), 카드를 누르면 구매 · 찜하기
// =============================================================

import { useEffect, useMemo, useState } from "react";
import styles from "./SplendorBoard.module.css";
import { CardArt, NoblePortrait } from "./splendorArt";
import { SPLENDOR_CARD_NAMES } from "@/lib/splendorCardNames";

const IMG = "/boardgame/splendor";
import {
  GEMS, GEM_LABEL, MAX_RESERVED, MAX_TOKENS, TAKE_TWO_MIN, TIERS, TOKEN_COLORS, WIN_POINTS,
  paymentFor, takeProblem, tokenTotal,
  type Gem, type Gems, type SplendorCard, type SplendorNoble, type SplendorPlayerView, type SplendorView, type Tier, type TokenColor, type Tokens,
} from "@/lib/splendorShared";

type Act = (body: Record<string, unknown>) => Promise<boolean>;

type Pick =
  | { kind: "none" }
  | { kind: "gems"; gems: Gem[] }
  | { kind: "card"; card: SplendorCard; from: "board" | "reserved" }
  | { kind: "deck"; tier: Tier };

// ------------------------------------------------------------ 작은 조각들

/** 보석 모양 (깎인 면) */
export function GemIcon({ color, size = 16 }: { color: TokenColor; size?: number }) {
  return (
    <svg className={`${styles.gemIcon} ${styles[`g_${color}`]}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {color === "gold"
        ? <path d="M12 2.5 14.6 9l6.9.4-5.3 4.4 1.7 6.7L12 16.8l-5.9 3.7 1.7-6.7L2.5 9.4 9.4 9z" />
        : <><path d="M7 3h10l4.5 6L12 21.5 2.5 9z" /><path className={styles.facet} d="M2.5 9h19M7 3l5 6 5-6M12 9v12.5" /></>}
    </svg>
  );
}

function Token({ color, count, onClick, picked, disabled, small, label }: {
  color: TokenColor; count?: number; onClick?: () => void; picked?: number; disabled?: boolean; small?: boolean; label?: string;
}) {
  // 은행 칩은 남은 개수만큼 쌓아서 보여준다 (최대 7개 높이)
  const layers = small ? 0 : Math.max(0, Math.min(count ?? 1, 7) - 1);
  const body = (
    <>
      {Array.from({ length: layers }, (_, i) => <i key={i} className={styles.chipLayer} style={{ bottom: `${i * 4}px` }} />)}
      <span className={styles.chipTop} style={{ bottom: `${layers * 4}px` }}>
        <span className={styles.tokenFace}><GemIcon color={color} size={small ? 13 : 22} /></span>
      </span>
      {count !== undefined && <b className={styles.tokenCount}>{count}</b>}
      {!!picked && <span className={styles.pickBadge}>{picked > 1 ? `×${picked}` : "✓"}</span>}
    </>
  );
  const cls = `${styles.token} ${styles[`t_${color}`]} ${small ? styles.tokenSmall : ""} ${picked ? styles.tokenPicked : ""} ${count === 0 ? styles.tokenEmpty : ""}`;
  const style = small ? undefined : { ["--stack" as string]: `${layers * 4}px` };
  if (!onClick) return <span className={cls} style={style} title={label ?? GEM_LABEL[color]}>{body}</span>;
  return (
    <button type="button" className={cls} style={style} onClick={onClick} disabled={disabled} title={label ?? GEM_LABEL[color]} aria-label={`${GEM_LABEL[color]} ${count ?? ""}개`}>
      {body}
    </button>
  );
}

function CostList({ cost, bonus, tokens }: { cost: Gems; bonus?: Gems; tokens?: Tokens }) {
  return (
    <div className={styles.costs}>
      {GEMS.filter(g => cost[g] > 0).map(g => {
        const covered = bonus && tokens ? bonus[g] + tokens[g] >= cost[g] : undefined;
        return (
          <span key={g} className={`${styles.cost} ${styles[`t_${g}`]} ${covered === false ? styles.costShort : ""}`}>{cost[g]}</span>
        );
      })}
    </div>
  );
}

/** 카드 그림: public/boardgame/splendor/cards/card_<번호>.jpg (없으면 직접 그린 SVG 풍경) */
function CardPicture({ card }: { card: SplendorCard }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <CardArt card={card} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`${IMG}/cards/card_${card.id}.jpg`} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />;
}

function Card({ card, onClick, selected, affordable, fresh, size }: {
  card: SplendorCard; onClick?: () => void; selected?: boolean; affordable?: boolean; fresh?: boolean; size?: "big" | "mini";
}) {
  const name = SPLENDOR_CARD_NAMES[card.id] ?? "";
  const cls = `${styles.card} ${styles[`tier${card.tier}`]} ${selected ? styles.cardSel : ""} ${affordable ? styles.cardCan : ""} ${fresh ? styles.cardFresh : ""} ${size === "mini" ? styles.cardMini : ""}`;
  const inner = (
    <>
      <div className={styles.cardArt} aria-hidden><CardPicture card={card} /></div>
      <div className={styles.cardTop}>
        <span className={`${styles.cardPts} ${card.points ? "" : styles.cardPtsEmpty}`}>{card.points || ""}</span>
        <span className={styles.cardName}>{name}</span>
        <span className={styles.cardBonus}><GemIcon color={card.bonus} size={size === "mini" ? 13 : 22} /></span>
      </div>
      <CostList cost={card.cost} />
      {affordable && <span className={styles.canTag}>살 수 있음</span>}
    </>
  );
  const label = `${name} — ${card.tier}단계 ${GEM_LABEL[card.bonus]} 카드 ${card.points}점, 가격 ${GEMS.filter(g => card.cost[g]).map(g => `${GEM_LABEL[g]} ${card.cost[g]}`).join(", ")}`;
  return onClick
    ? <button type="button" className={cls} onClick={onClick} aria-label={label} title={name} aria-pressed={selected}>{inner}</button>
    : <div className={cls} aria-label={label} title={name}>{inner}</div>;
}

function CardBack({ tier, count, onClick, selected, small }: { tier: Tier; count?: number; onClick?: () => void; selected?: boolean; small?: boolean }) {
  const cls = `${styles.back} ${styles[`back${tier}`]} ${selected ? styles.cardSel : ""} ${small ? styles.cardMini : ""} ${count === 0 ? styles.backEmpty : ""}`;
  const inner = (
    <>
      <span className={styles.backFrame} aria-hidden style={{ backgroundImage: `url(${IMG}/cards/back_${tier}.jpg)` }} />
      {count !== undefined && <b className={styles.backCount}>{count}</b>}
    </>
  );
  return onClick
    ? <button type="button" className={cls} onClick={onClick} disabled={count === 0} aria-label={`${tier}단계 덱 ${count ?? ""}장`}>{inner}</button>
    : <div className={cls} aria-label={`${tier}단계 카드 (뒷면)`}>{inner}</div>;
}

/** 귀족 초상: public/boardgame/splendor/nobles/noble_<id>.jpg (없으면 직접 그린 실루엣) */
function NoblePicture({ noble }: { noble: SplendorNoble }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <NoblePortrait noble={noble} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/boardgame/splendor/nobles/noble_${noble.id}.jpg`} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />;
}

function Noble({ noble, small }: { noble: SplendorNoble; small?: boolean }) {
  return (
    <div className={`${styles.noble} ${small ? styles.nobleSmall : ""}`} title={`귀족 ${noble.points}점 — 보너스 ${GEMS.filter(g => noble.need[g]).map(g => `${GEM_LABEL[g]} ${noble.need[g]}`).join(" · ")}`}>
      <div className={styles.noblePic}><NoblePicture noble={noble} /></div>
      <div className={styles.nobleSide}>
        <b className={styles.noblePts}>{noble.points}</b>
        <div className={styles.nobleNeeds}>
          {GEMS.filter(g => noble.need[g] > 0).map(g => <span key={g} className={`${styles.need} ${styles[`t_${g}`]}`}>{noble.need[g]}</span>)}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ 판

export default function SplendorBoard({ view, myId, nameOf, live, turnLeft, turnMs, act }: {
  view: SplendorView;
  myId: number | null;
  nameOf: (id: number) => string;
  live: boolean; // 게임 진행 중 (끝난 판은 구경만)
  turnLeft: number;
  turnMs: number;
  act: Act;
}) {
  const [pick, setPick] = useState<Pick>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const meView = view.players.find(p => p.userId === myId) ?? null;
  const myTurn = live && !!meView && view.turnUserId === myId;
  const discarding = myTurn && view.phase === "discard";
  const turnKey = `${view.turnUserId}-${view.phase}-${view.lastMove?.seq ?? 0}`;

  // 차례가 바뀌거나 판이 바뀌면 고른 것을 풀어 준다
  useEffect(() => { setPick({ kind: "none" }); }, [turnKey]);

  const myTokens = meView?.tokens;
  const myBonus = meView?.bonus;
  const canPay = (c: SplendorCard) => !!myTokens && !!myBonus && paymentFor(c, myTokens, myBonus) !== null;

  const run = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    const ok = await act(body);
    setBusy(false);
    if (ok) setPick({ kind: "none" });
  };

  // ---- 은행 보석 누르기: 다른 색 3개 / 같은 색 한 번 더 = 2개
  const clickBank = (g: Gem) => {
    if (!myTurn || view.phase !== "move") return;
    setPick(prev => {
      const cur = prev.kind === "gems" ? prev.gems : [];
      if (cur.length === 2 && cur[0] === cur[1]) return cur[0] === g ? { kind: "none" } : { kind: "gems", gems: [g] };
      if (cur.includes(g)) {
        if (cur.length === 1 && view.bank[g] >= TAKE_TWO_MIN) return { kind: "gems", gems: [g, g] };
        const rest = cur.filter(x => x !== g);
        return rest.length ? { kind: "gems", gems: rest } : { kind: "none" };
      }
      if (cur.length >= 3) return prev;
      return { kind: "gems", gems: [...cur, g] };
    });
  };
  const pickedGems = pick.kind === "gems" ? pick.gems : [];
  const gemProblem = pick.kind === "gems" ? takeProblem(pick.gems, view.bank) : null;
  const afterTake = myTokens ? tokenTotal(myTokens) + pickedGems.length : 0;

  const selectCard = (card: SplendorCard, from: "board" | "reserved") =>
    setPick(prev => (prev.kind === "card" && prev.card.id === card.id ? { kind: "none" } : { kind: "card", card, from }));

  const freshId = view.lastMove?.cardId;
  const others = view.players;
  const reservedFull = (meView?.reserved.length ?? 0) >= MAX_RESERVED;
  const goldLeft = view.bank.gold > 0;
  const pct = turnMs > 0 ? Math.min(100, (turnLeft / turnMs) * 100) : 0;
  const ranked = useMemo(
    () => [...view.players].sort((a, b) => b.points - a.points || a.cardCount - b.cardCount),
    [view.players],
  );

  // ---- 행동 줄 내용
  let bar: React.ReactNode;
  if (!live) {
    bar = <span className={styles.barHint}>게임이 끝났어요. 마지막 판 모습이에요.</span>;
  } else if (!meView) {
    bar = <span className={styles.barHint}>구경 중이에요 · {nameOf(view.turnUserId ?? 0)} 님 차례 · 다음 판부터 참여해요</span>;
  } else if (!myTurn) {
    bar = <span className={styles.barHint}><b>{nameOf(view.turnUserId ?? 0)}</b> 님 차례예요… {view.phase === "discard" ? "(넘친 토큰 돌려주는 중)" : ""}</span>;
  } else if (discarding && myTokens) {
    const over = tokenTotal(myTokens) - MAX_TOKENS;
    bar = (
      <>
        <span className={styles.barTag}>토큰 돌려주기</span>
        <span className={styles.barHint}>토큰이 {MAX_TOKENS}개를 넘었어요. 아래 <b>내 토큰</b>을 눌러 <b>{over}개</b> 더 돌려주세요.</span>
      </>
    );
  } else if (pick.kind === "gems") {
    bar = (
      <>
        <span className={styles.barTag}>보석 가져오기</span>
        <span className={styles.pickRow}>{pick.gems.map((g, i) => <Token key={i} color={g} small />)}</span>
        <span className={styles.barHint}>
          {gemProblem ?? (afterTake > MAX_TOKENS ? `가져가면 ${afterTake}개 → ${afterTake - MAX_TOKENS}개를 돌려줘야 해요` : "좋아요!")}
        </span>
        <span className={styles.barBtns}>
          <button type="button" className={styles.btnGhost} onClick={() => setPick({ kind: "none" })}>취소</button>
          <button type="button" className={styles.btnMain} disabled={!!gemProblem || busy} onClick={() => run({ action: "take", gems: pick.gems })}>가져오기</button>
        </span>
      </>
    );
  } else if (pick.kind === "card" && myTokens && myBonus) {
    const pay = paymentFor(pick.card, myTokens, myBonus);
    const fromBoard = pick.from === "board";
    bar = (
      <>
        <Card card={pick.card} size="mini" />
        <span className={styles.barHint}>
          <b className={styles.pickName}>{SPLENDOR_CARD_NAMES[pick.card.id]}</b>
          {pay
            ? <>낼 보석: {TOKEN_COLORS.some(c => pay[c] > 0)
                ? TOKEN_COLORS.filter(c => pay[c] > 0).map(c => <span key={c} className={styles.payItem}><GemIcon color={c} size={14} />{pay[c]}</span>)
                : <b>공짜! (보너스로 다 깎여요)</b>}</>
            : <>보석이 모자라요. {fromBoard ? (reservedFull ? `찜은 ${MAX_RESERVED}장까지예요.` : `찜해 두면${goldLeft ? " 황금 1개도 받아요" : " 나중에 살 수 있어요"}.`) : ""}</>}
        </span>
        <span className={styles.barBtns}>
          <button type="button" className={styles.btnGhost} onClick={() => setPick({ kind: "none" })}>취소</button>
          {fromBoard && (
            <button type="button" className={styles.btnSub} disabled={reservedFull || busy} onClick={() => run({ action: "reserve", cardId: pick.card.id })}>
              찜하기{goldLeft ? " +🪙" : ""}
            </button>
          )}
          <button type="button" className={styles.btnMain} disabled={!pay || busy} onClick={() => run({ action: "buy", cardId: pick.card.id })}>구매</button>
        </span>
      </>
    );
  } else if (pick.kind === "deck") {
    bar = (
      <>
        <CardBack tier={pick.tier} small />
        <span className={styles.barHint}>{pick.tier}단계 덱 맨 위 카드를 몰래 찜해요. 다른 사람에겐 안 보여요.{goldLeft ? " 황금 1개도 받아요." : ""}</span>
        <span className={styles.barBtns}>
          <button type="button" className={styles.btnGhost} onClick={() => setPick({ kind: "none" })}>취소</button>
          <button type="button" className={styles.btnMain} disabled={reservedFull || busy} onClick={() => run({ action: "reserve", tier: pick.tier })}>
            {reservedFull ? `찜 ${MAX_RESERVED}장 꽉 참` : "덱에서 찜하기"}
          </button>
        </span>
      </>
    );
  } else {
    bar = (
      <>
        <span className={styles.barTag}>내 차례!</span>
        <span className={styles.barHint}>은행 보석을 고르거나, 카드를 눌러 사거나 찜하세요.</span>
        <span className={styles.barBtns}>
          <button type="button" className={styles.btnGhost} disabled={busy} onClick={() => { if (window.confirm("이번 차례에 아무것도 안 하고 넘길까요?")) run({ action: "pass" }); }}>차례 넘기기</button>
        </span>
      </>
    );
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.table}>
        {/* ---------- 상태 줄 ---------- */}
        <div className={styles.status}>
          <span className={styles.round}>{view.round}바퀴</span>
          {view.finalRound && live && <span className={styles.final}>🔔 마지막 바퀴!</span>}
          {view.lastMove && (
            <span className={styles.lastMove} key={view.lastMove.seq}>
              <b>{nameOf(view.lastMove.userId)}</b> {view.lastMove.text}
            </span>
          )}
        </div>

        <div className={styles.main}>
          {/* ---------- 귀족 + 카드 ---------- */}
          <div className={styles.field}>
            <div className={styles.nobles}>
              {view.nobles.map(n => <Noble key={n.id} noble={n} />)}
              {view.nobles.length === 0 && <span className={styles.dim}>남은 귀족이 없어요</span>}
            </div>
            {TIERS.map(t => (
              <div key={t} className={styles.tierRow}>
                <CardBack tier={t} count={view.deckCount[t]} selected={pick.kind === "deck" && pick.tier === t}
                  onClick={myTurn && !discarding ? () => setPick(p => (p.kind === "deck" && p.tier === t ? { kind: "none" } : { kind: "deck", tier: t })) : undefined} />
                {view.board[t].map((c, i) => c ? (
                  <Card key={c.id} card={c} fresh={c.id === freshId}
                    selected={pick.kind === "card" && pick.card.id === c.id}
                    affordable={myTurn && !discarding && canPay(c)}
                    onClick={live && meView && !discarding ? () => selectCard(c, "board") : undefined} />
                ) : <div key={`e${i}`} className={styles.slotEmpty} />)}
              </div>
            ))}
          </div>

          {/* ---------- 은행 ---------- */}
          <div className={styles.bank}>
                        {TOKEN_COLORS.map(c => (
              <Token key={c} color={c} count={view.bank[c]}
                picked={c === "gold" ? 0 : pickedGems.filter(x => x === c).length}
                disabled={c === "gold" || !myTurn || discarding || view.bank[c] === 0}
                label={c === "gold" ? "황금 (찜하면 1개 받아요 · 아무 색으로나 쓸 수 있어요)" : `${GEM_LABEL[c]} — 누르면 고르기 (한 번 더 누르면 2개)`}
                onClick={c === "gold" ? undefined : () => clickBank(c as Gem)} />
            ))}
          </div>
        </div>

        {/* ---------- 행동 줄 + 시간 ---------- */}
        <div className={`${styles.bar} ${myTurn ? styles.barLive : ""}`}>
          {bar}
          {live && <i className={styles.timer} style={{ width: `${pct}%` }} aria-hidden />}
          {live && <span className={styles.timerText}>{Math.ceil(turnLeft / 1000)}초</span>}
        </div>

        {/* ---------- 내 자리 ---------- */}
        {meView && (
          <div className={`${styles.mine} ${myTurn ? styles.mineTurn : ""}`}>
            <div className={styles.mineHead}>
              <b>나</b>
              <span className={styles.bigPts}>{meView.points}<small>/{WIN_POINTS}점</small></span>
              <span className={styles.dim}>토큰 {tokenTotal(meView.tokens)}/{MAX_TOKENS} · 카드 {meView.cardCount}장</span>
              {meView.nobles.map(n => <Noble key={n.id} noble={n} small />)}
            </div>
            <div className={styles.mineBody}>
              <div className={styles.mineGroup}>
                <span className={styles.groupLabel}>내 토큰 {discarding && <em>(눌러서 돌려주기)</em>}</span>
                <div className={styles.tokenRow}>
                  {TOKEN_COLORS.map(c => (
                    <Token key={c} color={c} count={meView.tokens[c]} small
                      disabled={!discarding || meView.tokens[c] === 0 || busy}
                      onClick={discarding ? () => run({ action: "discard", color: c }) : undefined} />
                  ))}
                </div>
              </div>
              <div className={styles.mineGroup}>
                <span className={styles.groupLabel}>보너스 (산 카드)</span>
                <div className={styles.bonusRow}>
                  {GEMS.map(g => <span key={g} className={`${styles.bonusChip} ${styles[`t_${g}`]}`}><GemIcon color={g} size={12} />{meView.bonus[g]}</span>)}
                </div>
              </div>
              <div className={styles.mineGroup}>
                <span className={styles.groupLabel}>찜한 카드 {meView.reserved.length}/{MAX_RESERVED}</span>
                <div className={styles.reservedRow}>
                  {meView.reserved.map((r, i) => r.hidden ? <CardBack key={i} tier={r.tier} small /> : (
                    <Card key={r.card.id} card={r.card} size="mini"
                      selected={pick.kind === "card" && pick.card.id === r.card.id}
                      affordable={myTurn && !discarding && canPay(r.card)}
                      onClick={live && !discarding ? () => selectCard(r.card, "reserved") : undefined} />
                  ))}
                  {meView.reserved.length === 0 && <span className={styles.dim}>없음</span>}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ---------- 사람들 ---------- */}
      <div className={styles.players}>
        {!live && view.winners.length > 0 && (
          <div className={styles.result}>
            <div className={styles.resultTitle}>🏆 {view.winners.map(nameOf).join(", ")} 승리!</div>
            <ol>
              {ranked.map(p => (
                <li key={p.userId} className={view.winners.includes(p.userId) ? styles.win : ""}>
                  <span>{nameOf(p.userId)}{p.gone ? " (나감)" : ""}</span><b>{p.points}점</b><small>카드 {p.cardCount}장</small>
                </li>
              ))}
            </ol>
          </div>
        )}
        {others.map((p, idx) => <PlayerPanel key={p.userId} p={p} idx={idx} name={nameOf(p.userId)} turn={live && view.turnUserId === p.userId} me={p.userId === myId} />)}
      </div>
    </div>
  );
}

function PlayerPanel({ p, idx, name, turn, me }: { p: SplendorPlayerView; idx: number; name: string; turn: boolean; me: boolean }) {
  return (
    <div className={`${styles.pp} ${turn ? styles.ppTurn : ""} ${p.gone ? styles.ppGone : ""} ${me ? styles.ppMe : ""}`}>
      <div className={styles.ppHead}>
        <span className={styles.ppNo}>{idx + 1}</span>
        <span className={styles.ppName} title={name}>{name}{me ? " (나)" : ""}{p.gone ? " · 나감" : ""}</span>
        <b className={styles.ppPts}>{p.points}<small>점</small></b>
      </div>
      <div className={styles.ppRow}>
        {TOKEN_COLORS.map(c => <Token key={c} color={c} count={p.tokens[c]} small />)}
      </div>
      <div className={styles.ppRow}>
        {GEMS.map(g => <span key={g} className={`${styles.bonusChip} ${styles[`t_${g}`]}`} title={`${GEM_LABEL[g]} 보너스`}><GemIcon color={g} size={11} />{p.bonus[g]}</span>)}
      </div>
      <div className={styles.ppFoot}>
        <span>토큰 {tokenTotal(p.tokens)} · 카드 {p.cardCount} · 찜 {p.reserved.length}</span>
        {p.nobles.length > 0 && <span>👑×{p.nobles.length}</span>}
      </div>
    </div>
  );
}
