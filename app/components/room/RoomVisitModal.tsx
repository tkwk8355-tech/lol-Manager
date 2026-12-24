"use client";

// =============================================================
// 방꾸미기 > 놀러가기
// - 목록: 다른 클랜원들 (직접 꾸민 방 먼저, 최근 꾸민 순) · 닉네임 검색 · 🎲 아무 방이나
// - 누르면 그 사람 방을 크게 보여준다 (보기만). ‹ › 로 목록 순서대로 옆집 구경
// - 방 아래에서 좋아요를 누르고 방명록에 한마디를 남긴다 (RoomSocial)
// - 키보드: ← → 옆집, Esc 목록으로(목록에서는 닫기)
// - 헤더처럼 backdrop-filter 안에서도 화면 전체에 뜨도록 document.body에 그린다(portal)
// =============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ProfileAvatar from "../ProfileAvatar";
import RoomSocial from "./RoomSocial";
import RoomView from "./RoomView";
import type { RoomData } from "@/lib/roomShared";
import styles from "./RoomVisitModal.module.css";

type Person = {
  userId: number;
  nickname: string;
  frame: string | null;
  icon: string | null;
  decorated: boolean;
  itemCount: number;
  size: number; // 방 한 변 칸 수 (넓히기)
  updatedAt: string | null;
  likes: number;
  notes: number; // 방명록 글 수
};

const sizeText = (p: Person) => (p.size > 8 ? ` · ${p.size}×${p.size}` : "");

type RoomRes = { owner: { userId: number; nickname: string; frame: string; icon?: string }; room: RoomData; rooms?: RoomData[] };

const ago = (iso: string | null) => {
  if (!iso) return "";
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "방금 꾸밈";
  if (min < 60) return `${min}분 전 꾸밈`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전 꾸밈`;
  const d = Math.floor(h / 24);
  return d < 30 ? `${d}일 전 꾸밈` : `${Math.floor(d / 30)}달 전 꾸밈`;
};

export default function RoomVisitModal({ onClose }: { onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [visiting, setVisiting] = useState<number | null>(null); // 지금 보고 있는 사람 userId
  const [rooms, setRooms] = useState<Record<number, RoomRes | "error">>({});

  useEffect(() => {
    fetch("/api/room/visit")
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setPeople(j.people ?? []); })
      .catch(e => setError(e.message || "목록을 불러오지 못했어요."));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people ?? []).filter(p => !q || p.nickname.toLowerCase().includes(q));
  }, [people, query]);

  // 방은 한 번 불러오면 이 창이 열려 있는 동안 다시 묻지 않는다
  const requested = useRef(new Set<number>());
  const loadRoom = useCallback((userId: number) => {
    if (requested.current.has(userId)) return;
    requested.current.add(userId);
    fetch(`/api/room?userId=${userId}`)
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j as RoomRes; })
      .then(j => setRooms(p => ({ ...p, [userId]: j })))
      .catch(() => { requested.current.delete(userId); setRooms(p => ({ ...p, [userId]: "error" })); });
  }, []);

  const visit = useCallback((userId: number) => { setVisiting(userId); loadRoom(userId); }, [loadRoom]);

  // 옆집: 지금 목록(검색 결과) 순서대로, 끝에서는 처음으로
  const list = filtered.some(p => p.userId === visiting) ? filtered : people ?? [];
  const idx = list.findIndex(p => p.userId === visiting);
  const step = useCallback((d: number) => {
    if (idx < 0 || list.length < 2) return;
    visit(list[(idx + d + list.length) % list.length].userId);
  }, [idx, list, visit]);

  // 방에서 좋아요 · 방명록이 바뀌면 목록 숫자도 맞춘다
  const onCounts = useCallback((userId: number, likes: number, notes: number) => {
    setPeople(list => list && list.map(p => (p.userId === userId ? { ...p, likes, notes } : p)));
  }, []);

  const randomVisit = () => {
    const pool = (people ?? []).filter(p => p.decorated && p.userId !== visiting);
    const from = pool.length ? pool : (people ?? []).filter(p => p.userId !== visiting);
    if (from.length) visit(from[Math.floor(Math.random() * from.length)].userId);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { if (visiting !== null) setVisiting(null); else onClose(); }
      if (visiting !== null && e.key === "ArrowLeft") step(-1);
      if (visiting !== null && e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [visiting, step, onClose]);

  if (typeof document === "undefined") return null;

  const person = visiting !== null ? (people ?? []).find(p => p.userId === visiting) : undefined;
  const roomRes = visiting !== null ? rooms[visiting] : undefined;

  return createPortal(
    <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label="놀러가기">
        <button className={styles.close} onClick={onClose} aria-label="닫기">×</button>

        {visiting === null || !person ? (
          <>
            <div className={styles.head}>
              <h3>🚪 놀러가기</h3>
              <p>다른 클랜원의 방을 구경하고, 좋아요와 한마디를 남겨 보세요.</p>
            </div>
            <div className={styles.tools}>
              <input className={styles.search} placeholder="닉네임 검색" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
              <button className="btn-secondary" onClick={randomVisit} disabled={!people?.length}>🎲 아무 방이나</button>
            </div>
            {error && <p className={styles.empty}>{error}</p>}
            {!error && !people && <p className={styles.empty}>불러오는 중…</p>}
            {people && filtered.length === 0 && <p className={styles.empty}>{query ? "검색 결과가 없어요." : "아직 구경할 방이 없어요."}</p>}
            <div className={styles.grid}>
              {filtered.map(p => (
                <button key={p.userId} type="button" className={styles.person} onClick={() => visit(p.userId)}>
                  <ProfileAvatar userId={p.userId} nickname={p.nickname} size={40} frame={p.frame} icon={p.icon} />
                  <span className={styles.personMain}>
                    <b>{p.nickname}</b>
                    <small>{p.decorated ? `가구 ${p.itemCount}개${sizeText(p)} · ${ago(p.updatedAt)}` : `아직 기본 방${sizeText(p)}`}</small>
                    <small className={styles.counts} aria-label={`좋아요 ${p.likes}개, 방명록 ${p.notes}개`}>❤️ {p.likes} · 💬 {p.notes}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className={styles.visitBar}>
              <button className="btn-secondary" onClick={() => setVisiting(null)}>← 목록</button>
              <span className={styles.visitWho}>
                <ProfileAvatar userId={person.userId} nickname={person.nickname} size={32} frame={person.frame} icon={person.icon} />
                <b>{person.nickname}</b>님의 방
              </span>
            </div>
            <div className={styles.stage}>
              {roomRes && roomRes !== "error"
                ? <RoomView room={roomRes.room} rooms={roomRes.rooms} />
                : <div className={styles.stageEmpty}>{roomRes === "error" ? "방을 불러오지 못했어요." : "방에 가는 중…"}</div>}
              {list.length > 1 && (
                <>
                  <button className={`${styles.arrow} ${styles.left}`} onClick={() => step(-1)} aria-label="이전 방">‹</button>
                  <button className={`${styles.arrow} ${styles.right}`} onClick={() => step(1)} aria-label="다음 방">›</button>
                </>
              )}
            </div>
            <div className={styles.visitFoot}>
              <span>{idx >= 0 ? `${idx + 1} / ${list.length}` : ""}</span>
              <span>{person.decorated ? `가구 ${person.itemCount}개${sizeText(person)} · ${ago(person.updatedAt)}` : `아직 기본 방이에요${sizeText(person)}`}</span>
              <button className="btn-secondary" onClick={randomVisit}>🎲 다른 방</button>
            </div>
            <RoomSocial key={person.userId} ownerId={person.userId} ownerName={person.nickname} onCounts={onCounts} />
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
