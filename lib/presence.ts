// =============================================================
// 지금 접속자 수 (서버 메모리, DB 안 씀)
// - 화면 위 알림 띠(LiveRoomTicker)가 8초마다 /api/minigame/live 를 부를 때 그 사람을 '지금 봄'으로 적는다.
//   탭을 안 보고 있으면(document.hidden) 부르지 않으니, 사이트를 띄워 놓고 보고 있는 클랜원만 센다.
// - ONLINE_MS 안에 한 번이라도 불렀으면 접속 중. 서버를 다시 켜면 0명부터 다시 센다.
// =============================================================

const ONLINE_MS = 30_000;
const g = globalThis as unknown as { __presence?: Map<number, number> };
const seen = (g.__presence ??= new Map<number, number>());

/** 이 사람이 지금 사이트를 보고 있다고 적는다 */
export function touchPresence(userId: number, now = Date.now()) {
  seen.set(userId, now);
}

/** 지금 접속자 수 (오래된 기록은 지운다) */
export function onlineCount(now = Date.now()): number {
  for (const [id, at] of seen) if (now - at > ONLINE_MS) seen.delete(id);
  return seen.size;
}
