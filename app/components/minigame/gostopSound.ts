// =============================================================
// 고스톱 효과음 (음원 파일 없이 Web Audio로 합성)
// - slap: 패를 담요에 '촥' 내려칠 때 (맞는 패 위에 치면 '촥!' 더 세게 + 패끼리 부딪히는 '딱')
// - flip: 더미에서 뒤집을 때 가벼운 '착'
// - swish: 먹은 패를 가져갈 때 '스윽' + 모으는 '착착'
// - ding: 쪽 · 뻑 · 따닥 같은 이벤트 / 고 · 스톱 / 이겼을 때
// - 한 번 칠 때마다 높이 · 세기를 조금씩 흔들어서 기계 소리처럼 안 들리게 한다.
// - fx: 폭탄 · 싹쓸이 · 고 · 스톱 · 쪽 · 뻑 · 흔들기 · 3뻑 연출 소리 (이모지 연출과 같이 난다)
// - 목소리: public/sound/gostop/<이름>.mp3 가 있으면 효과음과 같이 튼다 (없으면 조용히 넘어간다).
//   이름: bomb, sweep, go1 ~ go5, stop, jjok, ppeok, shake, samppeok
//   고는 그 횟수 파일이 없으면 바로 아래 횟수 파일을 쓴다 (예: 4고 파일이 없으면 3고).
// - 첫 클릭 뒤에 AudioContext를 만든다 (브라우저 자동재생 정책).
// =============================================================

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabled = true;

const audio = () => {
  if (!enabled || typeof window === "undefined") return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      // 컴프레서로 어택을 살리면서 크게 — 찰진 '촥' 느낌의 핵심
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 6;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(comp).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  } catch { return null; }
};

export const setGostopSound = (on: boolean) => { enabled = on; };
export const unlockGostopSound = () => { audio(); };

/** base를 ±spread 비율만큼 흔든다 */
const vary = (base: number, spread: number) => base * (1 + (Math.random() * 2 - 1) * spread);

type NoiseHit = {
  at: number; len: number; gain: number;
  type: BiquadFilterType; freq: number; freqEnd?: number; q?: number; attack?: number;
};

const noiseHit = (c: AudioContext, o: NoiseHit) => {
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = o.type;
  f.Q.value = o.q ?? 0.7;
  f.frequency.setValueAtTime(o.freq, o.at);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, o.at + o.len);
  const g = c.createGain();
  if (o.attack) {
    g.gain.setValueAtTime(0.0001, o.at);
    g.gain.linearRampToValueAtTime(o.gain, o.at + o.attack);
  } else {
    g.gain.setValueAtTime(o.gain, o.at);
  }
  g.gain.exponentialRampToValueAtTime(0.0001, o.at + o.len);
  src.connect(f).connect(g).connect(master!);
  src.start(o.at, Math.random() * 0.8, o.len + 0.03);
};

const thump = (c: AudioContext, at: number, freq: number, gain: number, len = 0.07) => {
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(freq * 0.45, at + len);
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master!);
  o.start(at); o.stop(at + len + 0.02);
};

/**
 * 화투 한 장이 담요에 '촥' 붙는 소리.
 * power = 세기 (1 보통), tone = 높이 배율 (1 보통, 클수록 가볍고 높게)
 */
const snap = (c: AudioContext, at: number, power: number, tone = 1) => {
  const p = vary(power, 0.08), k = vary(tone, 0.05);
  // 1) 딱 — 패 모서리가 닿는 아주 짧은 크랙
  noiseHit(c, { at, len: 0.012, gain: 1.5 * p, type: "highpass", freq: 3000 * k });
  // 2) 촥 — 패 면이 공기를 누르며 내려앉는 몸통 (높은 데서 낮게 쓸려 내려간다)
  noiseHit(c, { at, len: 0.06 + 0.035 * p, gain: 1.15 * p, type: "bandpass", freq: 3400 * k, freqEnd: 850 * k, q: 0.8 });
  // 3) 치익 — 끝에 살짝 남는 고음
  noiseHit(c, { at: at + 0.003, len: 0.085, gain: 0.22 * p, type: "highpass", freq: 6500, attack: 0.004 });
  // 4) 툭 — 담요 아래 바닥이 받는 낮은 소리
  thump(c, at, 135 * k, 0.6 * p);
};

export const sfx = {
  /** 패 치기. hard = 바닥 패와 맞아서 그 위에 세게 칠 때 */
  slap(hard = false) {
    const c = audio(); if (!c) return;
    const t = c.currentTime;
    if (hard) {
      snap(c, t, 1.35, 0.95);
      // 패 위에 패가 부딪히는 '딱'
      noiseHit(c, { at: t + 0.002, len: 0.035, gain: 0.7, type: "bandpass", freq: vary(2300, 0.06), q: 3.5 });
      thump(c, t, 95, 0.5, 0.1);
    } else {
      snap(c, t, 0.85);
    }
  },
  /** 더미에서 뒤집기 — 가벼운 '착' */
  flip() {
    const c = audio(); if (!c) return;
    snap(c, c.currentTime, 0.6, 1.2);
  },
  /** 먹은 패 가져가기 — '스윽' 끌고 와서 '착착' 모은다 */
  swish() {
    const c = audio(); if (!c) return;
    const t = c.currentTime;
    noiseHit(c, { at: t, len: 0.2, gain: 0.35, type: "bandpass", freq: 900, freqEnd: 3600, q: 1.1, attack: 0.05 });
    snap(c, t + 0.19, 0.32, 1.3);
    snap(c, t + 0.25, 0.26, 1.35);
  },
  /** 이벤트 알림 (쪽 · 뻑 · 고 · 승리) */
  ding(kind: "event" | "go" | "win" | "lose" = "event") {
    const c = audio(); if (!c) return;
    const t = c.currentTime;
    const notes = kind === "win" ? [523, 659, 784, 1047] : kind === "lose" ? [392, 330, 262] : kind === "go" ? [587, 880] : [880, 1175];
    notes.forEach((hz, i) => {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.value = hz;
      const g = c.createGain();
      const at = t + i * 0.09;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      o.connect(g).connect(master!);
      o.start(at); o.stop(at + 0.35);
    });
  },
};

// ---------------------------------------------------------- 이벤트 연출 소리

export type FxKind = "bomb" | "sweep" | "go" | "stop" | "jjok" | "ppeok" | "shake" | "samppeok";

/** 고정 높이 음 하나 (f2 를 주면 그쪽으로 미끄러진다) */
const tone = (c: AudioContext, at: number, f: number, len: number, gain = 0.25, type: OscillatorType = "triangle", f2?: number, attack = 0.01) => {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, at);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, at + len);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master!);
  o.start(at); o.stop(at + len + 0.05);
};

/** 묵직한 펑 */
const boom = (c: AudioContext, at: number) => {
  tone(c, at, 90, 0.9, 1.1, "sine", 30, 0.005);
  noiseHit(c, { at, len: 0.8, gain: 1.2, type: "lowpass", freq: 1800, freqEnd: 120 });
  noiseHit(c, { at, len: 0.12, gain: 0.8, type: "bandpass", freq: 900, freqEnd: 300, q: 0.6 });
};

// ---------- 목소리 파일 (사용자가 넣어 줄 mp3) ----------
const VOICE_DIR = "/sound/gostop/";
const missingVoice = new Set<string>();
/** 목소리 파일 재생. names 를 앞에서부터 시도해서 처음 있는 파일을 튼다 */
const voice = (names: string | string[], delayMs = 0) => {
  if (!enabled || typeof window === "undefined") return;
  const list = (Array.isArray(names) ? names : [names]).filter(n => !missingVoice.has(n));
  if (!list.length) return;
  const tryAt = (i: number) => {
    if (i >= list.length) return;
    const name = list[i];
    try {
      const a = new Audio(`${VOICE_DIR}${name}.mp3`);
      a.addEventListener("error", () => { missingVoice.add(name); tryAt(i + 1); }, { once: true });
      a.play().catch(() => { /* 재생 막힘 또는 파일 없음 (없으면 error 에서 다음 파일) */ });
    } catch { /* 무시 */ }
  };
  window.setTimeout(() => tryAt(0), delayMs);
};

/** 이벤트 연출 소리. n = 몇 고 (go 만) */
export const fx = (kind: FxKind, n = 1) => {
  const c = audio(); if (!c) return;
  const t = c.currentTime + 0.02;
  switch (kind) {
    case "bomb": // 짧은 심지 치익 → 펑
      noiseHit(c, { at: t, len: 0.25, gain: 0.25, type: "highpass", freq: 4000, freqEnd: 7000 });
      boom(c, t + 0.28);
      voice("bomb");
      break;
    case "sweep": // 빗자루 쓰윽
      noiseHit(c, { at: t, len: 0.85, gain: 0.5, type: "bandpass", freq: 700, freqEnd: 3500, q: 1.1, attack: 0.15 });
      noiseHit(c, { at: t + 0.2, len: 0.6, gain: 0.25, type: "highpass", freq: 3000, freqEnd: 6000, attack: 0.1 });
      voice("sweep", 300);
      break;
    case "go": { // 고 할수록 띵 소리가 한 음씩 늘어난다
      const notes = [587, 740, 880, 1175, 1480, 1760];
      const k = Math.min(Math.max(n, 1), notes.length - 1);
      for (let i = 0; i <= k; i++) tone(c, t + i * 0.1, notes[i], 0.35, 0.24);
      const top = Math.min(Math.max(n, 1), 5);
      voice(Array.from({ length: top }, (_, i) => `go${top - i}`), 150); // 5고 → go5, 없으면 go4, go3 …
      break;
    }
    case "stop": // 두 음 내려가는 띵
      tone(c, t, 880, 0.3, 0.22);
      tone(c, t + 0.12, 587, 0.4, 0.22);
      voice("stop");
      break;
    case "jjok": // 뽀뽀 쪽
      tone(c, t, 500, 0.09, 0.35, "sine", 1500, 0.004);
      noiseHit(c, { at: t, len: 0.04, gain: 0.3, type: "bandpass", freq: 2500 });
      voice("jjok");
      break;
    case "ppeok": // 삐- 버저
      tone(c, t, 140, 0.55, 0.25, "square");
      tone(c, t, 147, 0.55, 0.2, "square");
      voice("ppeok", 100);
      break;
    case "shake": // 3장을 부채꼴로 펼치며 착-착-착
      snap(c, t, 0.7);
      snap(c, t + 0.22, 0.9);
      snap(c, t + 0.44, 1.2);
      voice("shake", 600);
      break;
    case "samppeok": { // 슬롯 다르르륵 → 띠링띠링 잭팟
      for (let i = 0; i < 14; i++) noiseHit(c, { at: t + i * 0.06 * (1 + i * 0.04), len: 0.03, gain: 0.35, type: "bandpass", freq: 2200, q: 4 });
      const e = t + 1.3;
      [1319, 1568, 2093, 1568, 2093, 2637].forEach((f, i) => tone(c, e + i * 0.09, f, 0.3, 0.14, "square"));
      voice("samppeok", 1300);
      break;
    }
  }
};
