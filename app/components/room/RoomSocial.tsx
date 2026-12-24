"use client";

// =============================================================
// 방꾸미기 > 좋아요 · 방명록 (놀러가기 · 프로필 팝업 · 내 방 꾸미기에서 같이 사용)
// - 남의 방: 좋아요 누르기/취소 + 한마디 남기기. 내 방: 받은 좋아요 수 + 방명록 (답글처럼 직접 남길 수도 있다)
// - 다른 사람 방으로 바뀔 때는 key={ownerId}로 새로 만든다
// =============================================================

import { useEffect, useState } from "react";
import { useAuth } from "../AuthProvider";
import ProfileName from "../ProfileName";
import { GUESTBOOK_MAX_LEN, hasVisibleText, type GuestbookEntry, type RoomSocial as Social } from "@/lib/roomSocialShared";
import styles from "./RoomSocial.module.css";

const API = "/api/room/social";

const call = async (url: string, body?: unknown) => {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok || !json) throw new Error(json?.error ?? "요청에 실패했어요.");
  return json;
};

const ago = (at: number) => {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}일 전` : new Date(at).toLocaleDateString("ko-KR");
};

type Props = {
  ownerId: number;
  ownerName: string;
  /** 숫자가 바뀔 때마다 (놀러가기 목록과 맞추기) */
  onCounts?: (ownerId: number, likes: number, total: number) => void;
};

export default function RoomSocial({ ownerId, ownerName, onCounts }: Props) {
  const { user } = useAuth();
  const mine = user?.userId === ownerId;
  const [data, setData] = useState<Social | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    call(`${API}?userId=${ownerId}`)
      .then((j: Social) => { if (alive) setData(j); })
      .catch(e => { if (alive) setLoadError(e.message); });
    return () => { alive = false; };
  }, [ownerId]);

  const likes = data?.likes, total = data?.total;
  useEffect(() => {
    if (likes !== undefined && total !== undefined) onCounts?.(ownerId, likes, total);
  }, [ownerId, likes, total, onCounts]);

  /** 한 번에 하나씩 처리하고, 실패하면 안내를 보여준다 */
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const toggleLike = () => run(async () => {
    const j = await call(API, { action: "like", userId: ownerId, on: !data?.liked });
    setData(d => d && { ...d, likes: j.likes, liked: j.liked });
  });

  const write = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasVisibleText(text)) return;
    run(async () => {
      const j = await call(API, { action: "write", userId: ownerId, message: text });
      setText("");
      setData(d => d && { ...d, total: j.total, entries: [j.entry, ...d.entries] });
    });
  };

  const remove = (g: GuestbookEntry) => {
    if (!window.confirm("이 한마디를 지울까요?")) return;
    run(async () => {
      const j = await call(API, { action: "delete", id: g.id });
      setData(d => d && { ...d, total: j.total, entries: d.entries.filter(x => x.id !== g.id) });
    });
  };

  const more = () => run(async () => {
    const last = data?.entries[data.entries.length - 1];
    const j: Social = await call(`${API}?userId=${ownerId}${last ? `&before=${last.id}` : ""}`);
    setData(d => d && { ...j, entries: [...d.entries, ...j.entries] });
  });

  if (!data) return <p className={styles.empty} role="status">{loadError || "방명록을 불러오는 중…"}</p>;

  return (
    <section className={styles.box} aria-label={`${ownerName}님 방의 좋아요와 방명록`}>
      <div className={styles.head}>
        <h4>💬 방명록 <span>{data.total}</span></h4>
        {mine ? (
          <span className={styles.likeCount}>❤️ 받은 좋아요 <b>{data.likes}</b></span>
        ) : (
          <button type="button" className={`${styles.like}${data.liked ? ` ${styles.liked}` : ""}`} onClick={toggleLike} disabled={busy} aria-pressed={data.liked}>
            <span aria-hidden>{data.liked ? "❤️" : "🤍"}</span> 좋아요 <b>{data.likes}</b>
          </button>
        )}
      </div>

      <form className={styles.form} onSubmit={write}>
        <input
          value={text}
          maxLength={GUESTBOOK_MAX_LEN}
          placeholder={mine ? "내 방명록에 한마디 남기기" : "한마디 남기기"}
          aria-label="방명록 한마디"
          onChange={e => { setText(e.target.value); if (error) setError(""); }}
          onKeyDown={e => { // ← → Esc 가 옆집 이동 · 창 닫기로 넘어가지 않게
            e.stopPropagation();
            if (e.key === "Escape" && !e.nativeEvent.isComposing) e.currentTarget.blur();
          }}
        />
        <span className={styles.len}>{text.length}/{GUESTBOOK_MAX_LEN}</span>
        <button type="submit" className="btn-primary" disabled={busy || !hasVisibleText(text)}>남기기</button>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}

      {data.entries.length === 0 && !data.hasMore ? (
        <p className={styles.empty}>{mine ? "아직 받은 한마디가 없어요." : "아직 한마디가 없어요. 첫 한마디를 남겨 보세요!"}</p>
      ) : (
        <ul className={styles.list}>
          {data.entries.map(g => (
            <li key={g.id}>
              <div className={styles.meta}>
                <b><ProfileName userId={g.userId} nickname={g.nickname} size={24} /></b>
                {g.userId === ownerId && <span className={styles.tag}>집주인</span>}
                <time dateTime={new Date(g.at).toISOString()} title={new Date(g.at).toLocaleString("ko-KR")}>{ago(g.at)}</time>
                {g.canDelete && (
                  <button type="button" className={styles.del} onClick={() => remove(g)} disabled={busy} aria-label={`${g.nickname}님의 한마디 지우기`}>삭제</button>
                )}
              </div>
              <p>{g.message}</p>
            </li>
          ))}
        </ul>
      )}
      {data.hasMore && <button type="button" className={`btn-secondary ${styles.more}`} onClick={more} disabled={busy}>더 보기</button>}
    </section>
  );
}
