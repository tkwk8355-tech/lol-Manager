"use client";

// =============================================================
// 가챠샵: 캡슐 뽑기 기계 (가구 · 콜라보 가구 · LCK 가구 · 인형 뽑기)
// - 위 지갑 옆에서 가챠권(쿠폰)을 포인트로 묶음 구매: GACHA_TICKET_PACKS (1장 30P · 5장 130P · 10장 250P)
// 흐름: [돌려보기] → 카드 속 기계가 화면 가운데로 확대
//       → 손잡이를 눌러서 돌린다 (한 번에 90°, TURNS번 = 한 바퀴. 표시등이 하나씩 켜짐 · 창 안 캡슐 덜컹)
//       → 한 바퀴 다 돌면 배출구로 캡슐이 툭 → 받침의 캡슐을 누르면 꺼내져서 화면 가운데로 커짐
//       → 캡슐을 누르면 비틀려 열리고 쪽지 → 결과 카드
// - 열린 뽑기(isBoxOpen): 한 바퀴를 다 돌리면 POST /api/minigame/gacha { box } 로 쿠폰을 쓰고,
//   받은 가구를 결과 카드에 그림과 함께 보여 준다. 실패하면 손잡이를 되돌리고 오류를 보여 준다.
//   쿠폰이 없으면 { box, pay: "points" } 로 보내서 GACHA_POINT_PRICE 포인트를 내고 돌린다 (버튼에 가격을 적어 둔다).
// - 안 열린 뽑기(GACHA_TEST_MODE): 서버를 부르지 않아 쿠폰이 빠지지 않고, 결과는 '패치 예정'만 나온다.
// - 가구 뽑기 카드에는 '나올 수 있는 가구' 미리보기 (각 가구의 _0 그림 · 이름)를 접었다 펼 수 있게 둔다
// - 소리는 오른쪽 위 🔊 로 끄고 켤 수 있다 (localStorage)
// =============================================================

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GACHA_BOXES, GACHA_COST, GACHA_ENABLED, GACHA_FREE_TEST, GACHA_POINT_PRICE, GACHA_TEST_MODE, GACHA_TICKET_PACKS, isBoxOpen, type GachaBox, type GachaBoxKey, type GachaPrize } from "@/lib/gachaShared";
import { furnitureImagePath, gachaFurniture } from "@/lib/roomShared";
import GachaMachine, { CAPSULE_COLORS } from "./GachaMachine";
import GachaCapsule from "./GachaCapsule";
import styles from "./GachaShop.module.css";

const API = "/api/minigame/gacha";
const TURNS = 4; // 손잡이를 몇 번 눌러야 한 바퀴인지
const DROP_MS = 800; // 배출구로 떨어지는 시간
const ZOOM_MS = 550;
const SOUND_KEY = "gacha-sound";

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ------------------------------ 소리 ------------------------------

let audioCtx: AudioContext | null = null;
const ctx = () => (audioCtx ??= new AudioContext());

/** 톱니 '드르륵' (손잡이 한 칸) */
const playRatchet = () => {
  try {
    const a = ctx(), t = a.currentTime;
    for (let i = 0; i < 4; i++) {
      const len = Math.floor(a.sampleRate * 0.012);
      const buf = a.createBuffer(1, len, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let j = 0; j < len; j++) d[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / len, 3);
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1800 + i * 200; bp.Q.value = 3;
      const g = a.createGain(); g.gain.value = 0.35;
      src.connect(bp).connect(g).connect(a.destination);
      src.start(t + i * 0.045);
    }
  } catch { /* 무시 */ }
};

/** 캡슐이 떨어지는 '덜컹 · 통' */
const playDrop = () => {
  try {
    const a = ctx(), t = a.currentTime;
    [0, 0.32, 0.5].forEach((dt, i) => {
      const o = a.createOscillator(); o.type = "sine";
      o.frequency.setValueAtTime(i === 0 ? 180 : 420 - i * 60, t + dt);
      o.frequency.exponentialRampToValueAtTime(i === 0 ? 70 : 200, t + dt + 0.12);
      const g = a.createGain();
      g.gain.setValueAtTime(i === 0 ? 0.35 : 0.18 / i, t + dt);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.16);
      o.connect(g).connect(a.destination); o.start(t + dt); o.stop(t + dt + 0.18);
    });
  } catch { /* 무시 */ }
};

/** 캡슐 열리는 '뽁' + 반짝 */
const playPop = () => {
  try {
    const a = ctx(), t = a.currentTime;
    const o = a.createOscillator(); o.type = "triangle";
    o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.08);
    const g = a.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.13);
    [784, 988, 1319].forEach((f, i) => {
      const s = a.createOscillator(); s.type = "sine"; s.frequency.value = f;
      const sg = a.createGain();
      sg.gain.setValueAtTime(0.0001, t + 0.12 + i * 0.08);
      sg.gain.exponentialRampToValueAtTime(0.1, t + 0.13 + i * 0.08);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.5 + i * 0.08);
      s.connect(sg).connect(a.destination); s.start(t + 0.12 + i * 0.08); s.stop(t + 0.55 + i * 0.08);
    });
  } catch { /* 무시 */ }
};

// ------------------------------ 메인 ------------------------------

type Play = { box: GachaBox; origin: DOMRect };

export default function GachaShop() {
  const [coupons, setCoupons] = useState<number | null>(null);
  const [points, setPoints] = useState<number | null>(null); // 내 포인트 (연동 안 된 계정이면 null)
  const [error, setError] = useState("");
  const [buyMsg, setBuyMsg] = useState("");
  const [buying, setBuying] = useState(false);
  const [play, setPlay] = useState<Play | null>(null);
  const cardMachines = useRef<Partial<Record<GachaBoxKey, HTMLDivElement | null>>>({});

  const canPull = (box: GachaBox) => isBoxOpen(box) || GACHA_TEST_MODE;
  const anyOpen = GACHA_BOXES.some(b => isBoxOpen(b));

  useEffect(() => {
    fetch(API)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(j => { setCoupons(j.coupons ?? 0); setPoints(typeof j.points === "number" ? j.points : null); })
      .catch(() => setError("쿠폰 정보를 불러오지 못했어요."));
  }, []);

  /** 가챠권 묶음 구매 */
  const buy = async (count: number, price: number) => {
    if (buying) return;
    if (!window.confirm(`가챠권 ${count}장을 ${price}P에 살까요?`)) return;
    setBuying(true); setError(""); setBuyMsg("");
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "buy", count }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "구매하지 못했어요.");
      setCoupons(j.coupons); setPoints(j.points);
      setBuyMsg(`가챠권 ${count}장을 샀어요! (-${price}P)`);
      window.dispatchEvent(new Event("profile-updated"));
    } catch (e) {
      setError((e as Error).message);
    } finally { setBuying(false); }
  };

  const open = (box: GachaBox) => {
    const el = cardMachines.current[box.key];
    if (!el || !canPull(box)) return;
    try { ctx().resume(); } catch { /* 무시 */ }
    setPlay({ box, origin: el.getBoundingClientRect() });
  };

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>🎰 가챠샵</h2>
          <p className={styles.sub}>
            가챠 쿠폰 {GACHA_COST}장으로 한 번 돌릴 수 있어요. 쿠폰은 <Link href="/content/lottery">경품뽑기</Link>에서 받을 수 있어요.
            쿠폰이 없으면 <b>{GACHA_POINT_PRICE}P</b>로 돌릴 수 있고, 오른쪽에서 가챠권을 묶음으로 살 수도 있어요.
          </p>
        </div>
        <div className={styles.wallet}>
          <span>내 가챠 쿠폰</span>
          <b>{coupons === null ? "…" : `${coupons}장`}</b>
          {points !== null && <small>내 포인트 {points.toLocaleString()}P</small>}
          <div className={styles.buyRow} role="group" aria-label="가챠권 구매">
            {GACHA_TICKET_PACKS.map(p => (
              <button
                key={p.count} type="button" className={styles.buyBtn}
                disabled={buying || points === null || points < p.price}
                title={points === null ? "클랜원 연동 계정만 살 수 있어요" : points < p.price ? "포인트가 부족해요" : ""}
                onClick={() => buy(p.count, p.price)}
              >
                <b>{p.count}장</b><small>{p.price}P</small>
              </button>
            ))}
          </div>
        </div>
      </div>
      {buyMsg && <div className={styles.buyOk}>{buyMsg}</div>}

      {!GACHA_ENABLED && !anyOpen && (
        <div className={styles.notice}>
          🛠️ 가챠샵은 <b>패치 예정</b>이에요.
          {GACHA_TEST_MODE ? " 지금은 미리 돌려볼 수만 있어요 — 쿠폰은 빠지지 않고, 상품도 아직 없어요." : " 가지고 있는 쿠폰은 그대로 남아 있어요."}
        </div>
      )}
      {error && <div className={styles.error}>{error}</div>}

      <div className={styles.grid}>
        {GACHA_BOXES.map(box => {
          const live = isBoxOpen(box);
          const noCoupon = live && !GACHA_FREE_TEST && coupons !== null && coupons < GACHA_COST;
          const canPay = points !== null && points >= GACHA_POINT_PRICE; // 쿠폰이 없을 때 포인트로 돌릴 수 있는지
          return (
          <section key={box.key} className={`ui-card ${styles.card}`} style={{ "--box": box.color } as React.CSSProperties}>
            {!live && <span className={styles.badge}>패치 예정</span>}
            <div
              ref={el => { cardMachines.current[box.key] = el; }}
              className={styles.cardMachine}
              style={{ visibility: play?.box.key === box.key ? "hidden" : undefined }}
              onClick={() => open(box)}
            >
              <GachaMachine box={box} />
            </div>
            <h3>{box.title}</h3>
            <p>{box.desc}</p>
            {box.set && <FurniturePreview set={box.set} />}
            <button type="button" className={`btn-primary ${styles.pull}`} disabled={!canPull(box) || !!play || (noCoupon && !canPay)} onClick={() => open(box)}>
              {live ? (GACHA_FREE_TEST ? "돌리기 (테스트 · 쿠폰 안 씀)"
                : !noCoupon ? `쿠폰 ${GACHA_COST}장으로 돌리기`
                : canPay ? `${GACHA_POINT_PRICE}P로 돌리기 (쿠폰 없음)`
                : points === null ? "쿠폰이 없어요 (포인트는 클랜원 연동 계정만)" : `쿠폰이 없어요 · 포인트 부족 (${GACHA_POINT_PRICE}P)`) : GACHA_TEST_MODE ? "돌려보기 (테스트 · 쿠폰 안 씀)" : `🔒 쿠폰 ${GACHA_COST}장 · 패치 예정`}
            </button>
          </section>
          );
        })}
      </div>

      {play && <PlayOverlay play={play} coupons={coupons} onCoupons={setCoupons} points={points} onPoints={setPoints} onClose={() => setPlay(null)} />}
    </div>
  );
}

// ------------------------------ 나올 수 있는 가구 미리보기 ------------------------------

function FurniturePreview({ set }: { set: Parameters<typeof gachaFurniture>[0] }) {
  const list = gachaFurniture(set);
  if (!list.length) return null;
  return (
    <details className={styles.preview}>
      <summary>나올 수 있는 가구 {list.length}종 미리보기</summary>
      <ul className={styles.previewGrid}>
        {list.map(c => (
          <li key={c.key} title={c.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={furnitureImagePath(c.key, 0)} alt="" loading="lazy" />
            <span>{c.name}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ------------------------------ 확대 화면 ------------------------------

type Stage = "turning" | "dropping" | "tray" | "lifted" | "opened";

function PlayOverlay({ play, coupons, onCoupons, points, onPoints, onClose }: {
  play: Play; coupons: number | null; onCoupons: (n: number) => void; points: number | null; onPoints: (n: number) => void; onClose: () => void;
}) {
  const { box, origin } = play;
  const live = isBoxOpen(box); // 진짜로 쿠폰을 쓰고 상품을 받는 뽑기
  const payPoints = live && !GACHA_FREE_TEST && (coupons ?? 0) < GACHA_COST; // 이번 판은 쿠폰 대신 포인트로
  const [stage, setStage] = useState<Stage>("turning");
  const [pulling, setPulling] = useState(false); // 서버에 뽑기 요청 중
  const [prize, setPrize] = useState<GachaPrize | null>(null);
  const [err, setErr] = useState("");
  const [clicks, setClicks] = useState(0);
  const [color, setColor] = useState(() => CAPSULE_COLORS[Math.floor(Math.random() * CAPSULE_COLORS.length)]);
  const [closing, setClosing] = useState(false);
  const [sound, setSound] = useState(true);
  const soundRef = useRef(true);
  const machineRef = useRef<HTMLDivElement>(null);
  const capWrapRef = useRef<HTMLDivElement>(null);
  const trayCapRef = useRef<SVGGElement>(null);
  const liftFrom = useRef<DOMRect | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };

  useEffect(() => {
    try { const s = localStorage.getItem(SOUND_KEY); if (s !== null) { setSound(s === "1"); soundRef.current = s === "1"; } } catch { /* 무시 */ }
    const list = timers.current;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { list.forEach(clearTimeout); document.body.style.overflow = prev; };
  }, []);

  const sfx = (fn: () => void) => { if (soundRef.current) fn(); };

  // 카드 속 기계 자리에서 화면 가운데로 커지며 등장 (FLIP)
  const flipFrom = (el: HTMLElement, from: DOMRect, ms: number) => {
    if (reducedMotion()) return;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    el.style.transition = "none";
    el.style.transform = `translate(${dx}px, ${dy}px) scale(${from.width / to.width})`;
    el.getBoundingClientRect();
    requestAnimationFrame(() => {
      el.style.transition = `transform ${ms}ms cubic-bezier(.2, .85, .25, 1)`;
      el.style.transform = "";
    });
  };

  useLayoutEffect(() => {
    if (machineRef.current) flipFrom(machineRef.current, origin, ZOOM_MS);
  }, [origin]);

  // 받침의 캡슐 자리에서 화면 가운데 큰 캡슐로
  useLayoutEffect(() => {
    if (stage === "lifted" && capWrapRef.current && liftFrom.current) flipFrom(capWrapRef.current, liftFrom.current, 600);
  }, [stage]);

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    const el = machineRef.current;
    if (el && !reducedMotion()) {
      const to = el.getBoundingClientRect();
      const dx = origin.left + origin.width / 2 - (to.left + to.width / 2);
      const dy = origin.top + origin.height / 2 - (to.top + to.height / 2);
      el.style.transition = `transform ${ZOOM_MS - 150}ms cubic-bezier(.5, 0, .75, 0)`;
      el.style.transform = `translate(${dx}px, ${dy}px) scale(${origin.width / to.width})`;
      later(onClose, ZOOM_MS - 150);
    } else onClose();
  }, [closing, onClose, origin]);

  const drop = () => {
    later(() => { setStage("dropping"); sfx(playDrop); }, reducedMotion() ? 0 : 380);
    later(() => setStage("tray"), reducedMotion() ? 0 : 380 + DROP_MS);
  };

  const turn = () => {
    if (stage !== "turning" || clicks >= TURNS || pulling) return;
    const next = clicks + 1;
    setClicks(next);
    setErr("");
    sfx(playRatchet);
    if (next < TURNS) return;
    if (!live) { drop(); return; }
    // 한 바퀴 다 돌림 → 쿠폰을 쓰고 상품을 받아 둔다. 실패하면 손잡이를 되돌리고 오류 표시
    setPulling(true);
    fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payPoints ? { box: box.key, pay: "points" } : { box: box.key }) })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "뽑기에 실패했어요.");
        return j as { remaining: number; prize: GachaPrize | null; points: number | null };
      })
      .then(j => { setPrize(j.prize); onCoupons(j.remaining); if (typeof j.points === "number") onPoints(j.points); drop(); })
      .catch((e: Error) => { setErr(e.message); setClicks(0); })
      .finally(() => setPulling(false));
  };

  const takeCapsule = () => {
    if (stage !== "tray") return;
    liftFrom.current = trayCapRef.current?.getBoundingClientRect() ?? null;
    setStage("lifted");
  };

  const openCapsule = () => {
    if (stage !== "lifted") return;
    sfx(playPop);
    setStage("opened");
  };

  const again = () => {
    setColor(CAPSULE_COLORS[Math.floor(Math.random() * CAPSULE_COLORS.length)]);
    setClicks(0);
    setPrize(null);
    setErr("");
    setStage("turning");
  };
  const hasCoupon = (coupons ?? 0) >= GACHA_COST;
  const canAgain = !live || GACHA_FREE_TEST || hasCoupon || (points !== null && points >= GACHA_POINT_PRICE);
  const againLabel = !canAgain ? "쿠폰 · 포인트가 없어요" : !live || GACHA_FREE_TEST || hasCoupon ? "한 번 더" : `${GACHA_POINT_PRICE}P로 한 번 더`;

  const toggleSound = () => setSound(s => {
    soundRef.current = !s;
    try { localStorage.setItem(SOUND_KEY, !s ? "1" : "0"); } catch { /* 무시 */ }
    return !s;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if ((e.key === "Enter" || e.key === " ") && stage === "lifted") { e.preventDefault(); openCapsule(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const hint =
    stage === "turning" ? (pulling ? "뽑는 중…" : clicks === 0 ? "손잡이를 눌러서 돌려 주세요" : `드르륵… 조금만 더! (${clicks}/${TURNS})`)
    : stage === "dropping" ? "덜컹!"
    : stage === "tray" ? "나온 캡슐을 눌러서 꺼내 보세요"
    : stage === "lifted" ? "캡슐을 눌러서 열어 보세요"
    : "";

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={`${styles.overlay} ${closing ? styles.overlayOut : ""}`} role="dialog" aria-modal="true" aria-label={`${box.title} 돌리기`}
         style={{ "--box": box.color } as React.CSSProperties}
         onMouseDown={e => { if (e.target === e.currentTarget && stage !== "dropping") close(); }}>
      <div className={styles.overlayBar}>
        <b>{box.title}</b>
        {(!live || GACHA_FREE_TEST) && <span className={styles.testTag}>테스트 · 쿠폰 안 씀</span>}
        {live && !GACHA_FREE_TEST && coupons !== null && (
          <span className={styles.testTag}>{payPoints ? `쿠폰 없음 · 이번 판 ${GACHA_POINT_PRICE}P` : `남은 쿠폰 ${coupons}장`}</span>
        )}
        <span className={styles.spacer} />
        <button type="button" className={styles.iconBtn} onClick={toggleSound} aria-label={sound ? "소리 끄기" : "소리 켜기"}>{sound ? "🔊" : "🔇"}</button>
        <button type="button" className={styles.iconBtn} onClick={close} aria-label="닫기">✕</button>
      </div>

      <div className={styles.stageArea} onMouseDown={e => { if (e.target === e.currentTarget && stage !== "dropping") close(); }}>
        <div ref={machineRef} className={`${styles.bigMachine} ${stage === "lifted" || stage === "opened" ? styles.bigMachineDim : ""}`}>
          <GachaMachine
            box={box}
            angle={clicks * (360 / TURNS)}
            progress={clicks}
            steps={TURNS}
            shakeKey={clicks}
            interactive={stage === "turning" && !pulling}
            onHandle={turn}
            capsule={stage === "dropping" ? "dropping" : stage === "tray" ? "tray" : "none"}
            capColor={color}
            onCapsule={takeCapsule}
            capsuleRef={trayCapRef}
          />
        </div>

        {(stage === "lifted" || stage === "opened") && (
          <div className={styles.capStage}>
            <div ref={capWrapRef} className={styles.capWrap}>
              <button type="button" className={styles.capBtn} onClick={openCapsule} disabled={stage === "opened"} aria-label="캡슐 열기">
                <GachaCapsule color={color} open={stage === "opened"} />
              </button>
            </div>
            {stage === "opened" && (
              <div className={styles.prize}>
                <span className={styles.burst} aria-hidden />
                {prize ? (
                  <div className={styles.prizeCard}>
                    <small>{box.title}</small>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={styles.prizeImg} src={furnitureImagePath(prize.key, 0)} alt="" />
                    <b>{prize.name}</b>
                    <span>방꾸미기에 들어갔어요! (가진 개수 {prize.count}개)</span>
                  </div>
                ) : (
                  <div className={styles.prizeCard}>
                    <small>{box.title}</small>
                    <b>🛠️ 패치 예정</b>
                    <span>상품은 패치 후에 공개돼요!</span>
                  </div>
                )}
                <div className={styles.prizeActions}>
                  <button type="button" className="btn-primary" onClick={again} disabled={!canAgain}>{againLabel}</button>
                  {prize && <Link href="/content/room" className="btn-secondary">방꾸미기로</Link>}
                  <button type="button" className="btn-secondary" onClick={close}>닫기</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {err && <div className={`${styles.error} ${styles.overlayError}`} role="alert">{err}</div>}
      <p className={styles.hint} aria-live="polite">{hint}</p>
    </div>,
    document.body
  );
}
