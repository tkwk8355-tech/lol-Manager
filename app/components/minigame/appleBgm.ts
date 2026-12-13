// =============================================================
// 사과게임 BGM (public/sound/apple-bgm.mp3)
// - 원곡은 5분 23.4초짜리를 한 바퀴 잘라 둔 것. 끝 → 처음이 끊기지 않게 Web Audio 로 반복 지점을 정확히 지정한다
//   (파일은 2초 더 길게 들어 있고, LOOP_START ~ LOOP_START + LOOP_LEN 구간을 돈다. 처음 재생은 0초부터)
// - 페이지를 열면 미리 받아 두고(약 5MB), [시작] 클릭 때 소리를 켠다 (브라우저는 클릭 없이 소리를 못 낸다)
// - 효과음(tetrisSound)과 따로 켜고 끈다
// =============================================================

const SRC = "/sound/apple-bgm.mp3";
const LOOP_START = 0.6; // 초
const LOOP_LEN = 323.4; // 곡 한 바퀴 (초)
const VOLUME = 0.35;
const FADE_IN = 0.8;
const FADE_OUT = 0.7;

let ctx: AudioContext | null = null;
let bufferPromise: Promise<AudioBuffer | null> | null = null;
let current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let wantPlaying = false; // 받아지기 전에 시작을 눌렀으면, 받는 대로 튼다
let enabled = true;

const getCtx = () => {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
};

/** 미리 받아서 풀어 둔다 (여러 번 불러도 한 번만) */
export const preloadAppleBgm = () => {
  if (bufferPromise || typeof window === "undefined") return;
  const c = getCtx();
  if (!c) return;
  bufferPromise = fetch(SRC)
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then(data => c.decodeAudioData(data))
    .catch(err => { console.warn("[apple-bgm] 불러오지 못했어요", err); bufferPromise = null; return null; });
};

const startSource = (buffer: AudioBuffer) => {
  const c = getCtx();
  if (!c || current || !wantPlaying || !enabled) return;
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = LOOP_START;
  src.loopEnd = Math.min(buffer.duration, LOOP_START + LOOP_LEN);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, c.currentTime);
  gain.gain.exponentialRampToValueAtTime(VOLUME, c.currentTime + FADE_IN);
  src.connect(gain).connect(c.destination);
  src.start();
  current = { src, gain };
};

/** 게임 시작 (클릭 안에서 불러야 소리가 난다) */
export const playAppleBgm = () => {
  wantPlaying = true;
  const c = getCtx();
  if (!c || !enabled) return;
  c.resume().catch(() => {});
  preloadAppleBgm();
  bufferPromise?.then(buf => { if (buf) startSource(buf); });
};

/** 게임 끝 · 그만두기: 살짝 줄이면서 멈춘다 */
export const stopAppleBgm = () => {
  wantPlaying = false;
  const c = ctx, cur = current;
  current = null;
  if (!c || !cur) return;
  const t = c.currentTime;
  cur.gain.gain.cancelScheduledValues(t);
  cur.gain.gain.setValueAtTime(Math.max(0.0001, cur.gain.gain.value), t);
  cur.gain.gain.exponentialRampToValueAtTime(0.0001, t + FADE_OUT);
  cur.src.stop(t + FADE_OUT + 0.05);
};

/** BGM 켜기/끄기. 게임 중에 켜면 바로 이어서 튼다 */
export const setAppleBgmEnabled = (on: boolean, inGame: boolean) => {
  enabled = on;
  if (!on) {
    const keep = wantPlaying;
    stopAppleBgm();
    wantPlaying = keep; // 다시 켜면 이어서 틀 수 있게
  } else if (inGame) {
    playAppleBgm();
  }
};
