"use client";

// =============================================================
// 프로필 동그라미(아이콘 · 테두리) + 이름. 랭킹 목록처럼 여러 사람을 한꺼번에 보여줄 때 쓴다.
// - 같은 화면에서 동시에 그려지는 사람들은 한 번의 요청으로 묶어서 가져온다 (/api/room/profiles).
// - 한 번 가져온 프로필은 1분 동안 다시 묻지 않는다.
// =============================================================

import { useEffect, useState } from "react";
import ProfileAvatar from "./ProfileAvatar";

type Profile = { nickname: string; frame: string | null; icon: string | null };

const CACHE_MS = 60_000;
const cache = new Map<number, { at: number; promise: Promise<Profile | null> }>();
let queue: { id: number; resolve: (p: Profile | null) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

const flush = async () => {
  const batch = queue;
  queue = [];
  timer = null;
  const ids = [...new Set(batch.map(b => b.id))];
  let profiles: Record<string, Profile> = {};
  try {
    const res = await fetch(`/api/room/profiles?ids=${ids.join(",")}`);
    if (res.ok) profiles = (await res.json()).profiles ?? {};
  } catch { /* 못 가져오면 이름만 보여준다 */ }
  batch.forEach(b => b.resolve(profiles[b.id] ?? null));
};

const loadProfile = (id: number) => {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  const promise = new Promise<Profile | null>(resolve => {
    queue.push({ id, resolve });
    timer ??= setTimeout(flush, 20);
  });
  cache.set(id, { at: Date.now(), promise });
  return promise;
};

type Props = { userId: number; nickname: string; size?: number; suffix?: string };

export default function ProfileName({ userId, nickname, size = 24, suffix }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let alive = true;
    loadProfile(userId).then(p => { if (alive) setProfile(p); });
    return () => { alive = false; };
  }, [userId]);
  const name = profile?.nickname || nickname;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0, maxWidth: "100%", verticalAlign: "middle" }}>
      <ProfileAvatar userId={userId} nickname={name} size={size} frame={profile?.frame} icon={profile?.icon} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}{suffix}</span>
    </span>
  );
}
