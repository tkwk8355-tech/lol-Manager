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

export const PATCH_DATE = "2026-12-13";
/** 같은 날 내용을 고쳐서 '다시 보지 않기' 한 사람에게도 다시 보여야 할 때 숫자를 올린다 */
const PATCH_REV = 2;

type Note = { icon: string; title: string; lines: string[] };

// 항목마다 설명은 한 줄로 짧게 쓴다
const TODAY_NOTES: Note[] = [
  { icon: "🔍", title: "틀린그림 찾기 정답 수정", lines: ["다른 곳을 눌러도 안 되던 그림 23장의 정답 위치를 고쳤어요."] },
  { icon: "🛋️", title: "신규 가구 · 인형 추가", lines: ["신규 가구 뽑기에 가구 8종이 추가됐어요.", "인형 뽑기에 새 인형 6종이 들어갔어요."] },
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
