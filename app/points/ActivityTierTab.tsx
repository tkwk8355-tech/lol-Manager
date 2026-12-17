"use client";

// =============================================================
// 포인트 > 활동티어 탭
// - 활동 점수 = 경기 참여(파티 · 내전)로 번 포인트 + 외전(수동 지급) · 생일 보너스 + 운영진 조정
// - 포인트를 써도 줄지 않는다. 등급표 · 포인트 종류는 lib/activityTier.ts
// - 운영진은 사람마다 활동 점수를 더하거나 뺄 수 있다 (포인트는 그대로)
// =============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./ActivityTierTab.module.css";
import {
  ACTIVITY_TIERS, activityTierOf, nextActivityTier,
  type ActivityAdjustLog, type ActivityEarnLog, type ActivityRow,
} from "@/lib/activityTier";

const TYPE_LABEL: Record<string, string> = {
  aram: "칼바람", normal: "일반", flex: "자유랭크", solo: "솔로랭크", scrim: "내전", manual: "외전", birthday: "생일",
};
type DetailTab = "all" | "game" | "bonus" | "adjust";

type SortKey = "rank" | "nickname" | "score" | "aramGames" | "normalGames" | "flexGames" | "soloGames" | "scrimGames" | "gamePoints" | "bonusPoints" | "adjust";

export default function ActivityTierTab({ isAdmin }: { isAdmin: boolean }) {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<string>("");
  const [editing, setEditing] = useState<ActivityRow | null>(null);
  const [detail, setDetail] = useState<{ row: ActivityRow; tab: DetailTab } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "score", desc: true });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/points/activity");
      const json = await res.json();
      if (res.ok) setRows(json.members ?? []);
    } catch {}
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const ranked = useMemo(() => rows.map((r, i) => ({ ...r, rank: i + 1, tier: activityTierOf(r.score) })), [rows]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of ranked) c[r.tier.label] = (c[r.tier.label] ?? 0) + 1;
    return c;
  }, [ranked]);
  const q = search.trim().toLowerCase();
  const list = ranked
    .filter(r => (!q || r.nickname.toLowerCase().includes(q)) && (!tierFilter || r.tier.label === tierFilter))
    .sort((a, b) => {
      const d = sort.key === "nickname" ? a.nickname.localeCompare(b.nickname, "ko") : a[sort.key] - b[sort.key];
      return (sort.desc ? -d : d) || a.rank - b.rank;
    });
  const sortBy = (key: SortKey) =>
    setSort(prev => (prev.key === key ? { key, desc: !prev.desc } : { key, desc: key !== "nickname" && key !== "rank" }));
  const Th = ({ k, label, className }: { k: SortKey; label: string; className?: string }) => (
    <th className={className} aria-sort={sort.key === k ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button type="button" className={`${styles.sortBtn} ${sort.key === k ? styles.sortOn : ""}`} onClick={() => sortBy(k)}>
        {label}<span aria-hidden>{sort.key === k ? (sort.desc ? "▼" : "▲") : "↕"}</span>
      </button>
    </th>
  );

  if (loading) return <p className="ui-empty">불러오는 중...</p>;

  return (
    <div className={styles.wrap}>
      <div className={`ui-card ${styles.intro}`}>
        <div>
          <b>활동티어</b>
          <p><em>경기 참여(파티 · 내전)</em>와 <em>외전 · 생일 보너스</em>로 번 포인트로 정해지는 등급이에요. 상점 · 경품뽑기 · 방꾸미기에 포인트를 써도 등급은 내려가지 않아요.
            (외전은 사유에 '외전'이 들어간 수동 지급이에요. 다른 수동 지급, 이벤트, 미니게임 보상, 판돈은 들어가지 않아요.)</p>
        </div>
        <div className={styles.tierBar} role="group" aria-label="등급으로 거르기">
          {[...ACTIVITY_TIERS].reverse().map(t => (
            <button key={t.label} type="button"
              className={`${styles.tierChip} ${tierFilter === t.label ? styles.tierOn : ""}`}
              style={{ ["--c" as string]: t.color }}
              onClick={() => setTierFilter(f => (f === t.label ? "" : t.label))}
              title={`${t.name} · ${t.min.toLocaleString()}점 이상`}>
              <b>{t.label}</b>
              <small>{t.min.toLocaleString()}+</small>
              <span>{counts[t.label] ?? 0}명</span>
            </button>
          ))}
        </div>
      </div>

      <div className={styles.toolbar}>
        <input className="ui-input" placeholder="클랜원 검색" value={search} onChange={e => setSearch(e.target.value)} />
        {tierFilter && <button type="button" className="btn-secondary" onClick={() => setTierFilter("")}>등급 거르기 해제</button>}
        <span className={styles.count}>판수는 칼바람(증바람 포함) · 일반 · 자유랭크 · 솔로랭크 · 내전 · 칸 제목을 누르면 정렬 · {list.length}명</span>
      </div>

      <div className={styles.tableWrap}>
        <table className={`ui-table ${styles.table}`}>
          <thead>
            <tr>
              <Th k="rank" label="#" />
              <Th k="nickname" label="클랜원" className={styles.left} />
              <Th k="score" label="티어" />
              <Th k="score" label="활동 점수" />
              <th className={styles.hideSm}>다음 등급까지</th>
              <Th k="aramGames" label="칼바람" />
              <Th k="normalGames" label="일반" />
              <Th k="flexGames" label="자랭" />
              <Th k="soloGames" label="솔랭" />
              <Th k="scrimGames" label="내전" />
              <Th k="gamePoints" label="경기 적립" className={styles.hideSm} />
              <Th k="bonusPoints" label="외전·생일" className={styles.hideSm} />
              <Th k="adjust" label="조정" className={styles.hideSm} />
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {list.map(r => {
              const next = nextActivityTier(r.score);
              return (
                <tr key={r.id}>
                  <td className={styles.rank}>{r.rank}</td>
                  <td className={styles.left}>
                    {isAdmin
                      ? <button type="button" className={styles.linkBtn} onClick={() => setDetail({ row: r, tab: "all" })} title="점수 내역 보기"><b>{r.nickname}</b></button>
                      : <b>{r.nickname}</b>}
                  </td>
                  <td><span className={styles.badge} style={{ ["--c" as string]: r.tier.color }} title={r.tier.name}>{r.tier.label}</span></td>
                  <td className={styles.score}>
                    {isAdmin
                      ? <button type="button" className={styles.linkBtn} onClick={() => setDetail({ row: r, tab: "all" })} title="점수 내역 보기">{r.score.toLocaleString()}</button>
                      : r.score.toLocaleString()}
                  </td>
                  <td className={`${styles.dim} ${styles.hideSm}`}>{next ? <>{next.tier.label}까지 {next.left.toLocaleString()}</> : "최고 등급"}</td>
                  <td className={r.aramGames ? "" : styles.dim}>{r.aramGames.toLocaleString()}</td>
                  <td className={r.normalGames ? "" : styles.dim}>{r.normalGames.toLocaleString()}</td>
                  <td className={r.flexGames ? "" : styles.dim}>{r.flexGames.toLocaleString()}</td>
                  <td className={r.soloGames ? "" : styles.dim}>{r.soloGames.toLocaleString()}</td>
                  <td className={r.scrimGames ? "" : styles.dim}>{r.scrimGames.toLocaleString()}</td>
                  <td className={styles.hideSm}>{r.gamePoints.toLocaleString()}</td>
                  <td className={`${styles.hideSm} ${r.bonusPoints ? "" : styles.dim}`}>{r.bonusPoints.toLocaleString()}</td>
                  <td className={`${styles.hideSm} ${r.adjust > 0 ? styles.plus : r.adjust < 0 ? styles.minus : styles.dim}`}>
                    {isAdmin && r.adjust
                      ? <button type="button" className={`${styles.linkBtn} ${r.adjust > 0 ? styles.plus : styles.minus}`} onClick={() => setDetail({ row: r, tab: "adjust" })} title="조정 내역 보기">
                          {r.adjust > 0 ? `+${r.adjust}` : r.adjust}
                        </button>
                      : r.adjust > 0 ? `+${r.adjust}` : r.adjust || "-"}
                  </td>
                  {isAdmin && <td><button type="button" className={styles.adjBtn} onClick={() => setEditing(r)}>조정</button></td>}
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={isAdmin ? 14 : 13} className="ui-empty">검색 결과가 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && <AdjustModal row={editing} onClose={() => setEditing(null)} onChanged={load} />}
      {detail && (
        <DetailModal row={detail.row} initialTab={detail.tab} onClose={() => setDetail(null)}
          onAdjust={() => { setEditing(detail.row); setDetail(null); }} />
      )}
    </div>
  );
}

function AdjustModal({ row, onClose, onChanged }: { row: ActivityRow; onClose: () => void; onChanged: () => void }) {
  const [logs, setLogs] = useState<ActivityAdjustLog[]>([]);
  const [delta, setDelta] = useState("");
  const [comment, setComment] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const loadLogs = useCallback(async () => {
    const res = await fetch(`/api/points/activity?memberId=${row.id}`).catch(() => null);
    if (res?.ok) setLogs((await res.json()).logs ?? []);
  }, [row.id]);
  useEffect(() => { loadLogs(); }, [loadLogs]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const n = Math.trunc(Number(delta));
  const after = Math.max(0, row.score + (Number.isFinite(n) ? n : 0));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!n || !comment.trim()) { setMsg("점수(0 말고)와 사유를 입력하세요."); return; }
    setBusy(true); setMsg("");
    const res = await fetch("/api/points/activity", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: row.id, delta: n, comment }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setMsg((await res?.json().catch(() => null))?.error ?? "실패"); return; }
    setDelta(""); setComment(""); setMsg("반영됐어요.");
    loadLogs(); onChanged();
  };
  const cancel = async (id: number) => {
    if (!confirm("이 조정을 취소할까요?")) return;
    const res = await fetch(`/api/points/activity?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) { loadLogs(); onChanged(); }
  };

  const tierNow = activityTierOf(row.score);
  const tierAfter = activityTierOf(after);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div className="modal-head">
          <span>활동 점수 조정 · {row.nickname}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className={styles.modalNow}>
          지금 <b>{row.score.toLocaleString()}점</b>
          <span className={styles.badge} style={{ ["--c" as string]: tierNow.color }}>{tierNow.label}</span>
          {n ? <> → <b>{after.toLocaleString()}점</b><span className={styles.badge} style={{ ["--c" as string]: tierAfter.color }}>{tierAfter.label}</span></> : null}
        </div>
        <p className={styles.modalNote}>포인트(잔액)는 바뀌지 않고 활동 점수만 바뀌어요. 빼려면 앞에 - 를 붙이세요.</p>
        <form className={styles.form} onSubmit={submit}>
          <input className="ui-input" inputMode="numeric" placeholder="예: 100 또는 -50" value={delta} onChange={e => setDelta(e.target.value.replace(/[^\d-]/g, ""))} />
          <input className="ui-input" placeholder="사유 (예: 예전 기록 보정)" value={comment} maxLength={255} onChange={e => setComment(e.target.value)} />
          <button className="btn-primary" type="submit" disabled={busy}>{busy ? "처리 중..." : "반영"}</button>
        </form>
        {msg && <div className={styles.msg}>{msg}</div>}
        <div className={styles.logTitle}>조정 내역</div>
        <div className={styles.logs}>
          {logs.length === 0 && <p className={styles.dim}>아직 없어요.</p>}
          {logs.map(l => (
            <div key={l.id} className={styles.log}>
              <b className={l.delta > 0 ? styles.plus : styles.minus}>{l.delta > 0 ? `+${l.delta}` : l.delta}</b>
              <span className={styles.logText}>{l.comment}<small>{l.createdAt}{l.givenBy ? ` · ${l.givenBy}` : ""}</small></span>
              <button type="button" className={styles.logDel} onClick={() => cancel(l.id)} title="취소">✕</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 점수 내역 팝업: 활동 점수가 무엇으로 들어갔는지 (경기 · 외전 · 생일 적립 기록 + 운영진 조정) */
function DetailModal({ row, initialTab, onClose, onAdjust }: {
  row: ActivityRow; initialTab: DetailTab; onClose: () => void; onAdjust: () => void;
}) {
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [earned, setEarned] = useState<ActivityEarnLog[] | null>(null);
  const [adjusts, setAdjusts] = useState<ActivityAdjustLog[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/points/activity?memberId=${row.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(json => { if (alive && json) { setEarned(json.earned ?? []); setAdjusts(json.logs ?? []); } })
      .catch(() => { if (alive) setEarned([]); });
    return () => { alive = false; };
  }, [row.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tier = activityTierOf(row.score);
  const games = (earned ?? []).filter(l => l.kind === "game");
  const bonus = (earned ?? []).filter(l => l.kind === "bonus");
  const shown = tab === "game" ? games : tab === "bonus" ? bonus : tab === "all" ? (earned ?? []) : [];
  // 전체 탭: 적립 기록 + 조정을 날짜순으로 섞어서
  type Item = { key: string; at: string; earn?: ActivityEarnLog; adj?: ActivityAdjustLog };
  const items: Item[] = tab === "all"
    ? [...shown.map(l => ({ key: `e${l.id}`, at: l.createdAt, earn: l })), ...adjusts.map(l => ({ key: `a${l.id}`, at: l.createdAt, adj: l }))]
        .sort((x, y) => y.at.localeCompare(x.at))
    : tab === "adjust"
      ? adjusts.map(l => ({ key: `a${l.id}`, at: l.createdAt, adj: l }))
      : shown.map(l => ({ key: `e${l.id}`, at: l.createdAt, earn: l }));
  const tabs: { key: DetailTab; label: string; value: number }[] = [
    { key: "all", label: "전체", value: row.score },
    { key: "game", label: "경기", value: row.gamePoints },
    { key: "bonus", label: "외전·생일", value: row.bonusPoints },
    { key: "adjust", label: "조정", value: row.adjust },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="modal-head">
          <span>활동 점수 내역 · {row.nickname}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className={styles.modalNow}>
          <span className={styles.badge} style={{ ["--c" as string]: tier.color }}>{tier.label}</span>
          <b>{row.score.toLocaleString()}점</b>
          <span className={styles.dim}>= 경기 {row.gamePoints.toLocaleString()} + 외전·생일 {row.bonusPoints.toLocaleString()} {row.adjust >= 0 ? "+" : "−"} 조정 {Math.abs(row.adjust).toLocaleString()}</span>
        </div>
        <div className={styles.detailTabs} role="tablist">
          {tabs.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
              className={`${styles.detailTab} ${tab === t.key ? styles.detailTabOn : ""}`} onClick={() => setTab(t.key)}>
              {t.label}<small>{t.key === "adjust" && t.value > 0 ? "+" : ""}{t.value.toLocaleString()}</small>
            </button>
          ))}
        </div>

        <div className={styles.logs} style={{ maxHeight: 360 }}>
          {earned === null && <p className={styles.dim}>불러오는 중...</p>}
          {earned !== null && items.length === 0 && <p className={styles.dim}>{tab === "adjust" ? "조정 내역이 없어요." : "기록이 없어요."}</p>}
          {items.map(({ key, earn, adj }) => earn ? (
            <div key={key} className={styles.log}>
              <b className={styles.plus}>+{earn.points}</b>
              <span className={styles.logText}>
                <span className={styles.kindTag} data-kind={earn.kind}>{TYPE_LABEL[earn.type] ?? earn.type}</span>
                {earn.comment || "-"}
                <small>{earn.createdAt}{earn.games ? ` · ${earn.games}판` : ""}</small>
              </span>
            </div>
          ) : adj ? (
            <div key={key} className={styles.log}>
              <b className={adj.delta > 0 ? styles.plus : styles.minus}>{adj.delta > 0 ? `+${adj.delta}` : adj.delta}</b>
              <span className={styles.logText}>
                <span className={styles.kindTag} data-kind="adjust">조정</span>
                {adj.comment}
                <small>{adj.createdAt}{adj.givenBy ? ` · ${adj.givenBy}` : ""}</small>
              </span>
            </div>
          ) : null)}
        </div>
        {earned !== null && earned.length >= 1000 && tab !== "adjust" && <p className={styles.dim}>최근 1000건까지만 보여요.</p>}
        <div className={styles.detailFoot}>
          <button type="button" className="btn-secondary" onClick={onClose}>닫기</button>
          <button type="button" className="btn-primary" onClick={onAdjust}>조정하기</button>
        </div>
      </div>
    </div>
  );
}
