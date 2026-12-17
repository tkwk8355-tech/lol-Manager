// =============================================================
// 라이어 게임 주제 · 제시어 (DB: liar_topics · liar_words)
// - 게임은 getLiarTopics()로 읽는다. 자주 안 바뀌니 잠깐 메모리에 담아 두고, 운영진이 고치면 바로 비운다.
// - 제시어가 LIAR_TOPIC_MIN_WORDS 개 미만인 주제는 게임에 안 나온다 (관리 화면에는 보인다).
// - 관리(운영진): app/api/minigame/liar/topics/route.ts → 아래 add/rename/delete 함수
// =============================================================

import { ensureSchema, getPool } from "@/lib/db";
import {
  LIAR_TOPIC_MAX_LEN, LIAR_TOPIC_MIN_WORDS, LIAR_WORD_MAX_LEN, LiarGameError,
  type LiarTopicAdmin, type LiarTopicMap, type LiarTopicSummary,
} from "@/lib/liarShared";

const CACHE_MS = 60_000;
const cache = globalThis as unknown as { _liarTopics?: { at: number; map: LiarTopicMap } };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** 게임용: 주제 → 제시어 (제시어 2개 이상인 주제만, 정렬 순서대로). fresh=true 면 캐시를 무시하고 DB에서 다시 읽는다 */
export async function getLiarTopics(fresh = false): Promise<LiarTopicMap> {
  const hit = cache._liarTopics;
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.map;
  await ensureSchema();
  const [rows] = await getPool().query(
    `SELECT t.name, w.word FROM liar_topics t JOIN liar_words w ON w.topic_id = t.id ORDER BY t.sort_order, t.id, w.id`
  ) as [{ name: string; word: string }[], unknown];
  const all: LiarTopicMap = {};
  for (const r of rows) (all[r.name] ??= []).push(r.word);
  const map: LiarTopicMap = {};
  for (const [name, words] of Object.entries(all)) if (words.length >= LIAR_TOPIC_MIN_WORDS) map[name] = words;
  cache._liarTopics = { at: Date.now(), map };
  return map;
}

const invalidate = () => { cache._liarTopics = undefined; };

/** 화면용 주제 목록 (방 설정 칩) */
export async function listLiarTopicSummaries(): Promise<LiarTopicSummary[]> {
  const map = await getLiarTopics();
  return Object.entries(map).map(([name, words]) => ({ name, count: words.length }));
}

/** 관리용: 모든 주제 (제시어가 모자란 주제 포함) */
export async function listLiarTopicsAdmin(): Promise<LiarTopicAdmin[]> {
  await ensureSchema();
  const pool = getPool();
  const [topics] = await pool.query("SELECT id, name, sort_order FROM liar_topics ORDER BY sort_order, id") as [any[], unknown];
  const [words] = await pool.query("SELECT id, topic_id, word FROM liar_words ORDER BY id") as [any[], unknown];
  const byTopic = new Map<number, { id: number; word: string }[]>();
  for (const w of words) {
    const list = byTopic.get(w.topic_id) ?? [];
    list.push({ id: w.id, word: w.word });
    byTopic.set(w.topic_id, list);
  }
  return topics.map(t => ({ id: t.id, name: t.name, sortOrder: t.sort_order, words: byTopic.get(t.id) ?? [] }));
}

const checkTopicName = (raw: unknown) => {
  const name = clean(raw);
  if (!name) throw new LiarGameError("주제 이름을 적어 주세요.");
  if (name.length > LIAR_TOPIC_MAX_LEN) throw new LiarGameError(`주제 이름은 ${LIAR_TOPIC_MAX_LEN}자까지예요.`);
  if (name === "random") throw new LiarGameError("쓸 수 없는 이름이에요.");
  return name;
};

const isDup = (err: unknown) => (err as { code?: string })?.code === "ER_DUP_ENTRY";

export async function addLiarTopic(rawName: unknown): Promise<number> {
  const name = checkTopicName(rawName);
  await ensureSchema();
  const pool = getPool();
  const [[mx]] = await pool.query("SELECT COALESCE(MAX(sort_order), 0) AS m FROM liar_topics") as [any[], unknown];
  try {
    const [res] = await pool.query("INSERT INTO liar_topics (name, sort_order) VALUES (?, ?)", [name, Number(mx?.m ?? 0) + 10]) as [any, unknown];
    invalidate();
    return res.insertId;
  } catch (err) {
    if (isDup(err)) throw new LiarGameError("이미 있는 주제예요.", 409);
    throw err;
  }
}

export async function renameLiarTopic(id: number, rawName: unknown): Promise<void> {
  const name = checkTopicName(rawName);
  await ensureSchema();
  try {
    const [res] = await getPool().query("UPDATE liar_topics SET name = ? WHERE id = ?", [name, id]) as [any, unknown];
    if (!res.affectedRows) throw new LiarGameError("없는 주제예요.", 404);
  } catch (err) {
    if (isDup(err)) throw new LiarGameError("이미 있는 주제예요.", 409);
    throw err;
  }
  invalidate();
}

export async function deleteLiarTopic(id: number): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM liar_topics WHERE id = ?", [id]); // 제시어는 FK CASCADE 로 같이 지워진다
  invalidate();
}

/** 제시어 여러 개 한 번에 추가 (쉼표 · 줄바꿈으로 구분). 이미 있는 건 건너뛴다. 돌려주는 값: 새로 들어간 개수, 건너뛴 개수 */
export async function addLiarWords(topicId: number, raw: unknown): Promise<{ added: number; skipped: number }> {
  const words = [...new Set(String(raw ?? "").split(/[,\n]/).map(clean).filter(Boolean))];
  if (!words.length) throw new LiarGameError("추가할 제시어를 적어 주세요.");
  const tooLong = words.find(w => w.length > LIAR_WORD_MAX_LEN);
  if (tooLong) throw new LiarGameError(`'${tooLong}' — 제시어는 ${LIAR_WORD_MAX_LEN}자까지예요.`);
  await ensureSchema();
  const pool = getPool();
  const [[topic]] = await pool.query("SELECT id FROM liar_topics WHERE id = ?", [topicId]) as [any[], unknown];
  if (!topic) throw new LiarGameError("없는 주제예요.", 404);
  let added = 0;
  for (const w of words) {
    const [res] = await pool.query("INSERT IGNORE INTO liar_words (topic_id, word) VALUES (?, ?)", [topicId, w]) as [any, unknown];
    added += res.affectedRows ? 1 : 0;
  }
  invalidate();
  return { added, skipped: words.length - added };
}

export async function deleteLiarWord(id: number): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM liar_words WHERE id = ?", [id]);
  invalidate();
}
