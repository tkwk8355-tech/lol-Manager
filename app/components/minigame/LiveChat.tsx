"use client";

// =============================================================
// 관전 채팅 (고스톱 · 오목 · 장기 방 화면 — 넓은 화면이면 판 오른쪽, 좁으면 맨 아래)
// - 판 옆에 두면 판이 작아지니 아래에 가로로 길게 둔다. 접었다 펼 수 있다 (접어도 새 메시지 수는 보인다).
// - LIVE_CHAT_POLL_MS 마다 새 메시지만 가져온다 (after = 마지막으로 받은 id)
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import { LIVE_CHAT_MAX_LEN, LIVE_CHAT_POLL_MS, type ChatGame, type LiveChatMessage } from "@/lib/liveChatShared";
import styles from "./LiveChat.module.css";

const API = "/api/minigame/livechat";
const KEEP = 100;

const timeOf = (at: number) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

// side: 화면이 넓으면 판 오른쪽 바깥 여백에 세로로 붙인다 (부모가 position: relative 여야 함). 좁으면 원래처럼 아래.
export default function LiveChat({ game, roomId, side = false }: { game: ChatGame; roomId: number; side?: boolean }) {
  const { user } = useAuth();
  const myId = user?.userId ?? null;
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  const [unread, setUnread] = useState(0);
  const [sending, setSending] = useState(false);
  const lastId = useRef(0);
  const openRef = useRef(open);
  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true); // 맨 아래를 보고 있으면 새 메시지가 오면 따라 내려간다

  useEffect(() => { openRef.current = open; if (open) setUnread(0); }, [open]);

  const add = useCallback((list: LiveChatMessage[]) => {
    const fresh = list.filter(m => m.id > lastId.current);
    if (!fresh.length) return;
    lastId.current = fresh[fresh.length - 1].id;
    setMessages(prev => [...prev, ...fresh].slice(-KEEP));
    if (!openRef.current) setUnread(n => n + fresh.filter(m => m.userId !== myId).length);
  }, [myId]);

  // 새 메시지 가져오기
  useEffect(() => {
    lastId.current = 0;
    setMessages([]);
    let alive = true;
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch(`${API}?game=${game}&room=${roomId}&after=${lastId.current}`, { cache: "no-store" });
        if (res.ok && alive) add((await res.json()).messages ?? []);
      } catch { /* 다음에 다시 */ } finally { busy = false; }
    };
    load();
    const t = setInterval(load, LIVE_CHAT_POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [game, roomId, add]);

  // 맨 아래 따라가기
  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, open]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true); setError("");
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game, room: roomId, text: t }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "보내지 못했어요.");
      setText("");
      stickRef.current = true;
      add([j.message]);
    } catch (err) {
      setError((err as Error).message);
    } finally { setSending(false); }
  };

  return (
    <section className={`ui-card ${styles.box} ${side ? styles.side : ""}`} aria-label="관전 채팅">
      <button type="button" className={styles.head} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span>💬 관전 채팅</span>
        {!open && unread > 0 && <span className={styles.badge}>{unread}</span>}
        <span className={styles.fold}>{open ? "접기 ▾" : "펼치기 ▸"}</span>
      </button>
      {open && (
        <>
          <div
            ref={listRef}
            className={styles.list}
            onScroll={e => { const el = e.currentTarget; stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
          >
            {messages.length === 0 && <p className={styles.empty}>아직 채팅이 없어요. 대국자 · 관전자 누구나 쓸 수 있어요.</p>}
            {messages.map(m => (
              <div key={m.id} className={`${styles.msg} ${m.userId === myId ? styles.mine : ""}`}>
                <span className={styles.time}>{timeOf(m.at)}</span>
                {m.spectator && <span className={styles.tag}>관전</span>}
                <b>{m.nickname}</b>
                <span className={styles.text}>{m.text}</span>
              </div>
            ))}
          </div>
          <form className={styles.form} onSubmit={send}>
            <input
              value={text}
              maxLength={LIVE_CHAT_MAX_LEN}
              placeholder="채팅 입력 (Enter로 보내기)"
              onChange={e => { setText(e.target.value); if (error) setError(""); }}
              onKeyDown={e => e.stopPropagation()} /* 게임 단축키로 넘어가지 않게 */
              aria-label="채팅 입력"
            />
            <button type="submit" className="btn-primary" disabled={sending || !text.trim()}>보내기</button>
          </form>
          {error && <p className={styles.error}>{error}</p>}
        </>
      )}
    </section>
  );
}
