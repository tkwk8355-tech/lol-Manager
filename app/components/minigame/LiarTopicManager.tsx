"use client";

// =============================================================
// 라이어 게임 주제 관리 (운영진 · 부운영진) — 라이어 게임 방 목록 / 방 설정의 '⚙ 주제 관리'에서 연다
// - 왼쪽: 주제 목록 (추가) / 오른쪽: 고른 주제의 제시어 (여러 개 한 번에 추가 · × 로 지우기 · 이름 바꾸기 · 주제 삭제)
// - 저장은 DB(liar_topics · liar_words)에 바로 된다. 재배포 필요 없음.
// - 제시어가 LIAR_TOPIC_MIN_WORDS 개 미만인 주제는 게임에 안 나온다 (목록에 표시)
// =============================================================

import { useCallback, useEffect, useState } from "react";
import { LIAR_TOPIC_MAX_LEN, LIAR_TOPIC_MIN_WORDS, LIAR_WORD_MAX_LEN, type LiarTopicAdmin } from "@/lib/liarShared";
import styles from "./LiarTopicManager.module.css";

const API = "/api/minigame/liar/topics";

export default function LiarTopicManager({ onClose }: { onClose: () => void }) {
  const [topics, setTopics] = useState<LiarTopicAdmin[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newTopic, setNewTopic] = useState("");
  const [newWords, setNewWords] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`${API}?all=1`, { cache: "no-store" })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "불러오지 못했어요."); return j; })
      .then(j => { if (!alive) return; setTopics(j.topics); setSelectedId(j.topics[0]?.id ?? null); })
      .catch(err => alive && setError((err as Error).message));
    return () => { alive = false; };
  }, []);

  // Esc 로 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true); setError(""); setNote("");
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "저장하지 못했어요.");
      setTopics(j.topics);
      if (j.note) setNote(j.note);
      return j.topics as LiarTopicAdmin[];
    } catch (err) {
      setError((err as Error).message);
      return null;
    } finally { setBusy(false); }
  }, []);

  const selected = topics?.find(t => t.id === selectedId) ?? null;

  const addTopic = async () => {
    const name = newTopic.trim();
    if (!name) return;
    const list = await run({ action: "addTopic", name });
    if (list) { setNewTopic(""); setSelectedId(list.find(t => t.name === name.replace(/\s+/g, " "))?.id ?? selectedId); }
  };
  const addWords = async () => {
    if (!selected || !newWords.trim()) return;
    if (await run({ action: "addWords", id: selected.id, words: newWords })) setNewWords("");
  };
  const rename = async () => {
    if (!selected || renaming === null) return;
    if (renaming.trim() === selected.name) { setRenaming(null); return; }
    if (await run({ action: "renameTopic", id: selected.id, name: renaming })) setRenaming(null);
  };
  const removeTopic = async () => {
    if (!selected) return;
    if (!confirm(`'${selected.name}' 주제와 제시어 ${selected.words.length}개를 모두 지울까요?`)) return;
    const list = await run({ action: "deleteTopic", id: selected.id });
    if (list) setSelectedId(list[0]?.id ?? null);
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={`ui-card ${styles.modal}`} role="dialog" aria-modal="true" aria-label="라이어 게임 주제 관리" onClick={e => e.stopPropagation()}>
        <div className={styles.head}>
          <h3>⚙ 라이어 게임 주제 관리</h3>
          <button type="button" className={styles.close} onClick={onClose} aria-label="닫기">✕</button>
        </div>
        <p className={styles.dim}>바로 저장돼요. 제시어가 {LIAR_TOPIC_MIN_WORDS}개보다 적은 주제는 게임에 안 나와요. 진행 중인 판에는 영향 없어요.</p>
        {error && <div className={styles.error}>{error}</div>}
        {note && <div className={styles.note}>{note}</div>}

        {topics === null ? (!error && <p className="ui-empty">불러오는 중…</p>) : (
          <div className={styles.body}>
            {/* ---------- 주제 목록 ---------- */}
            <div className={styles.topicCol}>
              <ul className={styles.topicList}>
                {topics.map(t => (
                  <li key={t.id}>
                    <button type="button" className={`${styles.topicBtn} ${t.id === selectedId ? styles.topicOn : ""}`}
                      onClick={() => { setSelectedId(t.id); setRenaming(null); setNewWords(""); }}>
                      <span className={styles.topicName}>{t.name}</span>
                      <span className={`${styles.count} ${t.words.length < LIAR_TOPIC_MIN_WORDS ? styles.countLow : ""}`}>{t.words.length}</span>
                    </button>
                  </li>
                ))}
                {topics.length === 0 && <li className={styles.dim}>주제가 없어요.</li>}
              </ul>
              <form className={styles.row} onSubmit={e => { e.preventDefault(); addTopic(); }}>
                <input className={styles.input} value={newTopic} maxLength={LIAR_TOPIC_MAX_LEN} placeholder="새 주제 이름" aria-label="새 주제 이름"
                  onChange={e => setNewTopic(e.target.value)} />
                <button type="submit" className="btn-primary" disabled={busy || !newTopic.trim()}>추가</button>
              </form>
            </div>

            {/* ---------- 제시어 ---------- */}
            <div className={styles.wordCol}>
              {!selected ? <p className="ui-empty">왼쪽에서 주제를 고르거나 새로 만들어 주세요.</p> : (
                <>
                  <div className={styles.topicHead}>
                    {renaming === null ? (
                      <>
                        <h4>{selected.name} <small className={styles.dim}>제시어 {selected.words.length}개</small></h4>
                        <button type="button" className="btn-secondary" onClick={() => setRenaming(selected.name)} disabled={busy}>이름 바꾸기</button>
                        <button type="button" className={`btn-secondary ${styles.danger}`} onClick={removeTopic} disabled={busy}>주제 삭제</button>
                      </>
                    ) : (
                      <form className={styles.row} onSubmit={e => { e.preventDefault(); rename(); }}>
                        <input className={styles.input} value={renaming} maxLength={LIAR_TOPIC_MAX_LEN} autoFocus aria-label="주제 이름"
                          onChange={e => setRenaming(e.target.value)} />
                        <button type="submit" className="btn-primary" disabled={busy || !renaming.trim()}>저장</button>
                        <button type="button" className="btn-secondary" onClick={() => setRenaming(null)}>취소</button>
                      </form>
                    )}
                  </div>
                  {selected.words.length < LIAR_TOPIC_MIN_WORDS && (
                    <p className={styles.warn}>제시어가 {LIAR_TOPIC_MIN_WORDS}개 이상이어야 게임에 나와요.</p>
                  )}
                  <div className={styles.words}>
                    {selected.words.map(w => (
                      <span key={w.id} className={styles.word}>
                        {w.word}
                        <button type="button" aria-label={`${w.word} 지우기`} disabled={busy} onClick={() => run({ action: "deleteWord", id: w.id })}>×</button>
                      </span>
                    ))}
                  </div>
                  <form className={styles.addWords} onSubmit={e => { e.preventDefault(); addWords(); }}>
                    <textarea className={styles.input} value={newWords} rows={3} placeholder={`제시어 추가 — 쉼표나 줄바꿈으로 여러 개 (한 개 ${LIAR_WORD_MAX_LEN}자까지)\n예: 탕수육, 짬뽕, 마라샹궈`}
                      aria-label="추가할 제시어" onChange={e => setNewWords(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addWords(); } }} />
                    <button type="submit" className="btn-primary" disabled={busy || !newWords.trim()}>제시어 추가</button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
