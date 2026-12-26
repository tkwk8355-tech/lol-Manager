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

export const PATCH_DATE = "2026-12-26";
/** 같은 날 내용을 고쳐서 '다시 보지 않기' 한 사람에게도 다시 보여야 할 때 숫자를 올린다 */
const PATCH_REV = 2;

type Note = { icon: string; title: string; lines: string[] };

// 항목마다 설명은 한 줄로 짧게 쓴다
const TODAY_NOTES: Note[] = [
  { icon: "🌏", title: "보드게임 지구 한 바퀴 추가", lines: ["주사위로 세계를 돌며 나라를 사고 건물을 올려 통행료를 받는 2~4명 게임이에요."] },
  { icon: "🏮", title: "보드게임 도둑 잡기 추가", lines: ["사라진 비법 소스를 누가 · 무엇으로 · 어디에 숨겼는지 밝히는 2~5명 추리 게임이에요."] },
  { icon: "💌", title: "방꾸미기 좋아요 · 방명록", lines: ["놀러 간 방에 좋아요를 누르고 방명록에 한마디를 남길 수 있어요."] },
  { icon: "🎰", title: "신규 가구 뽑기 가구 추가", lines: ["포차 · 노래방 · 공주 시리즈와 철창 · 하울 양탄자 · 혼술상까지 31종이 새로 나와요."] },
  { icon: "🏠", title: "방꾸미기 벽지 · 바닥 추가", lines: ["새 벽지 5종과 바닥 3종을 50P에 살 수 있어요."] },
  { icon: "🏘️", title: "방 전체보기", lines: ["방이 2개 이상이면 모든 방을 집 한 채처럼 한눈에 볼 수 있고, 방을 누르면 들어가요."] },
  { icon: "🔒", title: "철창에 인형 넣기", lines: ["철창 안에 인형을 놓을 수 있고, 철창을 옮기면 인형도 같이 움직여요."] },
  { icon: "🪶", title: "핑크 드림캐처 표시 수정", lines: ["벽에 달아도 보이지 않던 문제를 고쳤어요."] },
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
