"use client";

// =============================================================
// 미니게임: 경품뽑기 (20 × 20 = 400칸, 한 번에 100P)
// - 칸을 누르면 확인 → 서버가 포인트를 빼고 결과를 알려준다 (경품 자리는 서버만 안다)
// - 오른쪽: 내 포인트 · 경품별 남은 개수 · 내 가챠 쿠폰 · 최근 당첨 (운영진은 전달 대기 · 새 판)
// - 다른 사람이 뽑은 칸도 보이게 4초마다 새로 불러온다
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import PrizeIcon from "./PrizeIcon";
import { ShopArt, SmileStar } from "./LotteryArt";
import ui from "./AimGame.module.css";
import styles from "./LotteryGame.module.css";
import {
  LOTTERY_CELLS, LOTTERY_COST, LOTTERY_GRID, LOTTERY_PRIZES, prizeOf,
  type LotteryPrizeRank, type LotteryState,
} from "@/lib/lotteryShared";

const API = "/api/minigame/lottery";
const POLL_MS = 4_000;
const REVEAL_MS = 900;
const SKIP_CONFIRM_KEY = "lottery-skip-confirm";
// 당첨 꽃가루: 조각마다 방향 · 색 · 지연 (렌더마다 바뀌지 않게 미리 정해 둔다)
const CONFETTI = Array.from({ length: 36 }, (_, i) => {
  const a = (i / 36) * Math.PI * 2 + (i % 3) * 0.2;
  const d = 110 + (i * 37) % 90;
  return {
    x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d * 0.8 - 30),
    r: (i * 47) % 360, c: ["#ffcf40", "#ff6b7d", "#6fc3a1", "#b48cf2", "#7bdcff", "#ffffff"][i % 6], delay: (i % 6) * 25,
  };
});

type Reveal = { idx: number; prize: number | null; error?: string };

const post = async (body: Record<string, unknown>) => {
  const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const json = await res?.json().catch(() => null);
  return { ok: !!res?.ok, status: res?.status ?? 0, json };
};

const prizeLine = (rank: number) => {
  const p = prizeOf(rank);
  if (!p) return "";
  if (p.reward === "points") return `포인트 ${p.points}P가 바로 지급됐어요.`;
  if (p.reward === "gacha") return "가챠 쿠폰 1장이 보관함에 저장됐어요. (사용처는 곧 열려요)";
  return "운영진이 확인 후 전달해 드려요.";
};

export default function LotteryGame() {
  const { isAdmin } = useAuth();
  const [state, setState] = useState<LotteryState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [confirmIdx, setConfirmIdx] = useState<number | null>(null);
  const [skipConfirm, setSkipConfirm] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [fresh, setFresh] = useState<number | null>(null); // 방금 내가 뽑은 칸 (반짝임)
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const res = await fetch(API).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (res?.ok && json) { setState(json); setLoadError(""); }
    else if (!res?.ok) setLoadError(json?.error ?? "경품뽑기를 불러오지 못했어요. 로그인 상태를 확인해 주세요.");
  }, []);

  useEffect(() => {
    try { setSkipConfirm(sessionStorage.getItem(SKIP_CONFIRM_KEY) === "1"); } catch { /* 무시 */ }
    load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible" && !busyRef.current) load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const drawnMap = new Map<number, [number, string]>();
  for (const [idx, prize, nick] of state?.drawn ?? []) drawnMap.set(idx, [prize, nick]);
  const drawnBlanks = (state?.drawn ?? []).filter(d => d[1] === 0).length;
  const totalPrizes = LOTTERY_PRIZES.reduce((s, p) => s + p.count, 0);
  const blanksLeft = LOTTERY_CELLS - totalPrizes - drawnBlanks;
  const cellsLeft = LOTTERY_CELLS - (state?.drawn.length ?? 0);
  const myPoints = state?.me.points ?? null;
  const canAfford = myPoints !== null && myPoints >= LOTTERY_COST;

  const draw = async (idx: number) => {
    if (!state || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setConfirmIdx(null);
    setReveal({ idx, prize: null });
    const started = performance.now();
    const { ok, json } = await post({ action: "draw", boardId: state.boardId, idx });
    // 결과가 너무 빨리 나오면 심심하니 뒤집는 연출 시간은 채운다
    const wait = Math.max(0, REVEAL_MS - (performance.now() - started));
    await new Promise(r => setTimeout(r, wait));
    if (ok && json) {
      setState(json.state);
      setReveal({ idx, prize: json.prize });
      setFresh(idx);
    } else {
      setReveal({ idx, prize: null, error: json?.error ?? "뽑기에 실패했어요." });
      load();
    }
    busyRef.current = false;
    setBusy(false);
  };

  const pick = (idx: number) => {
    if (!state || busy || state.closed || drawnMap.has(idx)) return;
    if (skipConfirm && canAfford) { draw(idx); return; }
    setConfirmIdx(idx);
  };

  const toggleSkip = (on: boolean) => {
    setSkipConfirm(on);
    try { sessionStorage.setItem(SKIP_CONFIRM_KEY, on ? "1" : "0"); } catch { /* 무시 */ }
  };

  const adminReset = async () => {
    if (!window.confirm("지금 판을 닫고 새 판(경품 21개 다시 배치)을 시작할까요?")) return;
    const { ok, json } = await post({ action: "reset" });
    if (ok && json) setState(json.state); else window.alert(json?.error ?? "실패했어요.");
  };
  const adminDeliver = async (winId: number) => {
    const { ok, json } = await post({ action: "deliver", winId });
    if (ok && json) setState(json.state); else window.alert(json?.error ?? "실패했어요.");
  };

  const hoverInfo = hover !== null ? drawnMap.get(hover) : undefined;

  return (
    <div className={ui.page}>
      <div className={ui.head}>
        <div>
          <h2 className={ui.title}>🎟️ 경품뽑기</h2>
          <p className={ui.sub}>400칸 중 한 칸을 골라 뽑아요. 한 번에 <b>{LOTTERY_COST}P</b>가 차감되고, 경품 21개 말고는 꽝이에요.</p>
        </div>
      </div>

      <div className={styles.layout}>
        <div className={`${ui.stage} ${styles.stage}`}>
          {/* 문방구 뽑기판 */}
          <div className={styles.poster}>
            <div className={styles.posterHead}>
              <div className={styles.titleArea}>
                <ShopArt className={styles.shop} />
                <h3 className={styles.posterTitle}><span>추억의</span><em>뽑기</em></h3>
              </div>
              <table className={styles.prizeTable}>
                <tbody>
                  {LOTTERY_PRIZES.map(p => {
                    const left = state?.remaining[p.rank as LotteryPrizeRank] ?? p.count;
                    return (
                      <tr key={p.rank} className={left === 0 ? styles.trGone : ""}>
                        <th>{p.rank}등</th>
                        <td>{p.name}</td>
                        <td className={styles.tdLeft}>{left}/{p.count}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className={styles.boardHead}>
              <span>{state ? `제 ${state.boardNo}회` : " "}</span>
              <span className={styles.hoverInfo}>
                {hover === null ? `남은 칸 ${cellsLeft} / ${LOTTERY_CELLS}`
                  : hoverInfo ? `${hover + 1}번 · ${hoverInfo[1]} · ${hoverInfo[0] ? `${hoverInfo[0]}등` : "꽝"}`
                  : `${hover + 1}번 · 아직 안 뽑힘`}
              </span>
            </div>
            <div className={styles.grid} style={{ gridTemplateColumns: `repeat(${LOTTERY_GRID}, 1fr)` }} onMouseLeave={() => setHover(null)}>
              <span className={styles.shine} aria-hidden />
              {Array.from({ length: LOTTERY_CELLS }, (_, i) => {
                const d = drawnMap.get(i);
                const prize = d?.[0] ?? 0;
                const p = prize ? prizeOf(prize) : null;
                return (
                  <button
                    key={i}
                    type="button"
                    className={`${styles.cell} ${d ? (prize ? styles.win : styles.blank) : styles.closedCell} ${fresh === i ? styles.fresh : ""} ${confirmIdx === i || reveal?.idx === i ? styles.picked : ""}`}
                    style={p ? { ["--prize" as string]: p.color } : undefined}
                    onClick={() => pick(i)}
                    onMouseEnter={() => setHover(i)}
                    disabled={!state || state.closed || !!d}
                    aria-label={d ? `${i + 1}번 ${prize ? `${prize}등` : "꽝"} (${d[1]})` : `${i + 1}번 칸 뽑기`}
                  >
                    {d ? (prize ? <PrizeIcon rank={prize} size="92%" /> : <span className={styles.blankText}>꽝</span>) : null}
                  </button>
                );
              })}
            </div>
            <SmileStar className={styles.mascot} />
          </div>
          {state?.closed && <div className={styles.closedNote}>이번 판은 끝났어요. 운영진이 새 판을 열면 다시 뽑을 수 있어요.</div>}
          {loadError && !state && <div className={styles.closedNote}>{loadError}</div>}

          {/* 확인 */}
          {confirmIdx !== null && state && (
            <div className={ui.overlay} onClick={() => setConfirmIdx(null)}>
              <div className={`${ui.card} ${styles.modal}`} onClick={e => e.stopPropagation()}>
                <div className={styles.ticketBig}><span>{confirmIdx + 1}</span></div>
                <h3>{confirmIdx + 1}번 칸을 뽑을까요?</h3>
                {myPoints === null ? (
                  <p className={ui.errorText}>클랜원 명단과 연동된 계정만 뽑을 수 있어요. 운영진에게 연동을 요청해 주세요.</p>
                ) : (
                  <p className={styles.costLine}>
                    <b>{LOTTERY_COST}P</b> 차감 · 보유 {myPoints.toLocaleString()}P → {Math.max(0, myPoints - LOTTERY_COST).toLocaleString()}P
                  </p>
                )}
                {myPoints !== null && !canAfford && <p className={ui.errorText}>포인트가 부족해요.</p>}
                <div className={styles.modalBtns}>
                  <button className="btn-secondary" onClick={() => setConfirmIdx(null)}>취소</button>
                  <button className={`btn-primary ${styles.drawBtn}`} disabled={!canAfford} onClick={() => draw(confirmIdx)}>뽑기</button>
                </div>
                <label className={styles.skip}>
                  <input type="checkbox" checked={skipConfirm} onChange={e => toggleSkip(e.target.checked)} />
                  이번 접속 동안 다시 묻지 않기
                </label>
              </div>
            </div>
          )}

          {/* 결과 */}
          {reveal && (
            <div className={ui.overlay} onClick={() => { if (!busy) setReveal(null); }}>
              <div className={`${ui.card} ${styles.modal}`} onClick={e => e.stopPropagation()}>
                {reveal.error ? (
                  <>
                    <h3>뽑지 못했어요</h3>
                    <p className={ui.errorText}>{reveal.error}</p>
                    <button className="btn-primary" onClick={() => setReveal(null)}>확인</button>
                  </>
                ) : reveal.prize === null ? (
                  <>
                    <div className={`${styles.ticketBig} ${styles.spin}`}><span>{reveal.idx + 1}</span></div>
                    <h3>두근두근…</h3>
                  </>
                ) : reveal.prize === 0 ? (
                  <>
                    <div className={`${styles.ticketBig} ${styles.lose}`}><span>꽝</span></div>
                    <h3>아쉽지만 꽝!</h3>
                    <p className={styles.costLine}>남은 포인트 {(state?.me.points ?? 0).toLocaleString()}P</p>
                    <button className="btn-primary" onClick={() => setReveal(null)}>확인</button>
                  </>
                ) : (
                  <div className={styles.winWrap} style={{ ["--prize" as string]: prizeOf(reveal.prize)?.color }}>
                    <div className={`${styles.rays} ${reveal.prize === 1 ? styles.raysGold : ""}`} aria-hidden />
                    <div className={styles.confetti} aria-hidden>
                      {CONFETTI.map((p, i) => (
                        <i key={i} style={{ ["--x" as string]: `${p.x}px`, ["--y" as string]: `${p.y}px`, ["--r" as string]: `${p.r}deg`, background: p.c, animationDelay: `${p.delay}ms` }} />
                      ))}
                    </div>
                    <div className={styles.winIcon}><PrizeIcon rank={reveal.prize} size={112} /></div>
                    <div className={styles.ribbon}>{reveal.prize}등 당첨!</div>
                    <h3 className={styles.winName}>{prizeOf(reveal.prize)?.name}</h3>
                    <p className={styles.costLine}>{prizeLine(reveal.prize)}</p>
                    <button className={`btn-primary ${styles.winBtn}`} onClick={() => setReveal(null)}>받기</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 오른쪽: 경품 · 남은 개수 */}
        <aside className={`ui-card ${styles.side}`}>
          <div className={styles.myPoints}>
            <span>내 포인트</span>
            <b>{myPoints === null ? (state ? "연동 안 됨" : "-") : `${myPoints.toLocaleString()}P`}</b>
            <small>한 번에 {LOTTERY_COST}P · {myPoints !== null ? `${Math.floor(myPoints / LOTTERY_COST)}번 뽑을 수 있어요` : "클랜원 연동 필요"}</small>
          </div>

          <div className={styles.prizeHead}><b>🎁 경품</b><span>남은 개수</span></div>
          {LOTTERY_PRIZES.filter(p => p.rank === 1).map(p => {
            const left = state?.remaining[p.rank as LotteryPrizeRank] ?? p.count;
            return (
              <div key={p.rank} className={`${styles.hero} ${left === 0 ? styles.soldOut : ""}`} style={{ ["--prize" as string]: p.color }}>
                <span className={styles.heroShine} aria-hidden />
                <PrizeIcon rank={p.rank} size={66} className={styles.heroIcon} />
                <div className={styles.heroText}>
                  <span className={styles.rankChip}>1등</span>
                  <b>{p.name}</b>
                  <span className={styles.leftLine}>남은 <b>{left}</b> / {p.count}</span>
                </div>
                {left === 0 && <span className={styles.stamp}>소진</span>}
              </div>
            );
          })}
          <div className={styles.prizeGrid}>
            {LOTTERY_PRIZES.filter(p => p.rank !== 1).map(p => {
              const left = state?.remaining[p.rank as LotteryPrizeRank] ?? p.count;
              return (
                <div key={p.rank} className={`${styles.prizeCard} ${left === 0 ? styles.soldOut : ""}`} style={{ ["--prize" as string]: p.color }}>
                  <span className={styles.rankChip}>{p.rank}등</span>
                  <PrizeIcon rank={p.rank} size={46} className={styles.cardIcon} />
                  <b className={styles.cardName}>{p.name}</b>
                  <span className={styles.leftLine}>남은 <b>{left}</b> / {p.count}</span>
                  <span className={styles.dots}>
                    {Array.from({ length: p.count }, (_, k) => <i key={k} className={k < left ? styles.on : ""} />)}
                  </span>
                  {left === 0 && <span className={styles.stamp}>소진</span>}
                </div>
              );
            })}
          </div>
          <div className={styles.blankRow}>
            <span>꽝</span>
            <span className={styles.leftLine}>남은 <b>{blanksLeft}</b> / {LOTTERY_CELLS - totalPrizes}</span>
          </div>

          <div className={styles.coupon}>
            <PrizeIcon rank={5} size={38} className={styles.couponIcon} />
            <span>내 가챠 쿠폰</span>
            <b>{state?.me.gacha ?? 0}장</b>
            <small>보관 중 · 사용처는 곧 열려요</small>
          </div>

          {state && state.me.wins.length > 0 && (
            <div className={styles.listBox}>
              <div className={styles.listTitle}>내 당첨</div>
              <ul className={styles.list}>
                {state.me.wins.slice(0, 5).map(w => (
                  <li key={w.id}>
                    <PrizeIcon rank={w.rank} size={22} className={styles.listIcon} /><span className={styles.badge} style={{ ["--prize" as string]: prizeOf(w.rank)?.color }}>{w.rank}등</span>
                    <span className={styles.wName}>{prizeOf(w.rank)?.name}</span>
                    <span className={w.status === "pending" ? styles.pending : styles.done}>{w.status === "pending" ? "전달 대기" : prizeOf(w.rank)?.reward === "gacha" ? "보관함 저장" : "지급 완료"}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={styles.listBox}>
            <div className={styles.listTitle}>최근 당첨</div>
            {state && state.recent.length > 0 ? (
              <ul className={styles.list}>
                {state.recent.map(w => (
                  <li key={w.id}>
                    <PrizeIcon rank={w.rank} size={22} className={styles.listIcon} /><span className={styles.badge} style={{ ["--prize" as string]: prizeOf(w.rank)?.color }}>{w.rank}등</span>
                    <span className={styles.wName}>{w.nickname}</span>
                    <span className={styles.wPrize}>{prizeOf(w.rank)?.name}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={styles.empty}>아직 당첨자가 없어요.</p>}
          </div>

          {isAdmin && state && (
            <div className={styles.listBox}>
              <div className={styles.listTitle}>운영진 · 전달 대기 (1 · 2등)</div>
              {state.pending && state.pending.length > 0 ? (
                <ul className={styles.list}>
                  {state.pending.map(w => (
                    <li key={w.id}>
                      <PrizeIcon rank={w.rank} size={22} className={styles.listIcon} /><span className={styles.badge} style={{ ["--prize" as string]: prizeOf(w.rank)?.color }}>{w.rank}등</span>
                      <span className={styles.wName}>{w.nickname}</span>
                      <button className={styles.deliverBtn} onClick={() => adminDeliver(w.id)}>전달 완료</button>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.empty}>전달할 경품이 없어요.</p>}
              <button className={styles.resetBtn} onClick={adminReset}>새 판 시작</button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
