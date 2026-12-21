"use client";

// =============================================================
// 콘텐츠 페이지 패치 노트 팝업
// - 날짜와 상관없이 /content 에 들어올 때마다 뜬다.
// - '다시 보지 않기'를 누르면 그 브라우저에서는 이번 패치 노트가 더 안 뜬다 (localStorage).
// - 다음 패치 때는 PATCH_DATE 와 TODAY_NOTES 만 바꾸면 숨긴 사람한테도 새로 뜬다.
//   같은 날 내용을 고쳐서 다시 띄우려면 PATCH_REV 를 올린다.
// =============================================================

import { useEffect, useState } from "react";
import styles from "./PatchNotesModal.module.css";

export const PATCH_DATE = "2026-12-22";
/** 같은 날 내용을 고쳐서 '다시 보지 않기' 한 사람에게도 다시 보여야 할 때 숫자를 올린다 */
const PATCH_REV = 1;

type Note = { icon: string; title: string; lines: string[] };

// 항목마다 설명은 한 줄로 짧게 쓴다
const TODAY_NOTES: Note[] = [
  { icon: "🍉", title: "과일 합치기 긴 판 기록 저장", lines: ["90분 넘게 이어진 판도 이제 기록이 저장돼요."] },
  { icon: "🔍", title: "틀린그림 찾기 그림 추가", lines: ["새 그림 40장 추가, 다른 곳이 1~2개뿐인 그림은 빼고 찾은 곳 재클릭은 헛클릭 아님."] },
];

const HIDE_KEY = `patch-notes-hidden-${PATCH_DATE}-r${PATCH_REV}`;

export default function PatchNotesModal() {
  const [open, setOpen] = useState(false);
  const [hideToday, setHideToday] = useState(false);

  useEffect(() => {
    let hidden = false;
    try { hidden = localStorage.getItem(HIDE_KEY) === "1"; } catch { /* 저장소를 못 쓰면 그냥 띄운다 */ }
    if (!hidden) setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => {
    if (hideToday) { try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* 무시 */ } }
    setOpen(false);
  };

  if (!open) return null;

  const renderNotes = (notes: Note[]) => (
    <ul className={styles.list}>
      {notes.map(n => (
        <li key={n.title}>
          <span className={styles.icon} aria-hidden>{n.icon}</span>
          <div>
            <b>{n.title}</b>
            {n.lines.map(l => <p key={l}>{l}</p>)}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={styles.overlay} onClick={close} role="presentation">
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="patch-title" onClick={e => e.stopPropagation()}>
        <div className={styles.head}>
          <span className={styles.badge}>PATCH</span>
          <h3 id="patch-title">또락실 업데이트 소식</h3>
          <span className={styles.date}>{PATCH_DATE.replaceAll("-", ".")}</span>
          <button type="button" className={styles.x} onClick={close} aria-label="닫기">×</button>
        </div>
        <div className={styles.body}>
          {renderNotes(TODAY_NOTES)}
        </div>
        <div className={styles.foot}>
          <label className={styles.check}>
            <input type="checkbox" checked={hideToday} onChange={e => setHideToday(e.target.checked)} />
            다시 보지 않기
          </label>
          <button type="button" className="btn-primary" onClick={close}>확인</button>
        </div>
      </div>
    </div>
  );
}
