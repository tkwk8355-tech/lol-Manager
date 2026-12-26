// =============================================================
// 보드게임 · 도둑 잡기 그림 (직접 그린 인라인 SVG, 외부 이미지 없음)
// - CARD_ART[카드 번호]: 100×100 칸에 그린 그림. 인물 6 · 도구 6 · 장소 8 (번호는 lib/mysteryShared.ts)
// - 지도(MysteryMap)와 카드(MysteryCard)가 같은 그림을 쓴다.
// - 같은 그림이 화면에 여러 번 나오므로 그라데이션 id 같은 것은 쓰지 않는다.
// =============================================================

import type { ReactNode } from "react";

const INK = "#1c1730"; // 윤곽선
const SKIN = "#f6cfa6";
const SKIN2 = "#e6b384";
const line = { stroke: INK, strokeWidth: 3, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
const thin = { ...line, strokeWidth: 2.2 };

/** 얼굴 공통: 눈 두 개 + 입 */
const Face = ({ y = 50, smile = "M43 60q7 6 14 0" }: { y?: number; smile?: string }) => (
  <>
    <circle cx="41" cy={y} r="2.8" fill={INK} />
    <circle cx="59" cy={y} r="2.8" fill={INK} />
    <path d={smile} fill="none" {...thin} />
  </>
);
const Lantern = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M0-9V-6M0 7v5" {...thin} />
    <ellipse cx="0" cy="0" rx="8" ry="7" fill="#ff7a45" {...thin} />
    <path d="M-3-6q-3 6 0 12M3-6q3 6 0 12" fill="none" stroke="#ffd98a" strokeWidth="1.6" />
  </g>
);

// ------------------------------------------------------------ 인물

const Dallae = () => (
  <>
    <path d="M14 100c2-20 16-28 36-28s34 8 36 28z" fill="#fff3e2" {...line} />
    <path d="M32 74l4 26h28l4-26-9 8H41z" fill="#e2412f" {...line} />
    <circle cx="50" cy="16" r="10" fill="#4a2a20" {...line} />
    <path d="M26 52c-3-24 10-34 24-34s27 10 24 34l-5 8H31z" fill="#4a2a20" {...line} />
    <path d="M30 46c0-12 40-12 40 0v8c0 14-10 22-20 22s-20-8-20-22z" fill={SKIN} {...line} />
    <path d="M25 42c2-18 14-22 25-22s23 4 25 22c-16-8-34-8-50 0z" fill="#e2412f" {...line} />
    <circle cx="38" cy="32" r="2.6" fill="#fff" /><circle cx="50" cy="28" r="2.6" fill="#fff" /><circle cx="62" cy="32" r="2.6" fill="#fff" />
    <Face y={52} smile="M42 61q8 8 16 0" />
    <circle cx="35" cy="59" r="3.4" fill="#ff9d8a" /><circle cx="65" cy="59" r="3.4" fill="#ff9d8a" />
    <path d="M84 96V58" {...line} strokeWidth={5} />
    <path d="M75 48h18c0 12-4 15-9 15s-9-3-9-15z" fill="#c9d2de" {...line} />
    <path d="M78 48q6-6 12 0" fill="#ff5b3d" {...thin} />
  </>
);
const Musoe = () => (
  <>
    <path d="M10 100c2-20 18-28 40-28s38 8 40 28z" fill="#5a7388" {...line} />
    <path d="M34 74v26M66 74v26" {...line} />
    <path d="M28 46c0-16 44-16 44 0v10c0 14-10 20-22 20s-22-6-22-20z" fill={SKIN2} {...line} />
    <path d="M27 54c-2 20 9 30 23 30s25-10 23-30c-5 6-9 7-13 5-6-3-14-3-20 0-4 2-8 1-13-5z" fill="#b9bec9" {...line} />
    <path d="M43 67q7 4 14 0" fill="none" {...thin} />
    <circle cx="42" cy="49" r="2.8" fill={INK} /><circle cx="60" cy="49" r="2.8" fill={INK} />
    <path d="M27 40c0-18 10-24 23-24s23 6 23 24z" fill="#3e4654" {...line} />
    <path d="M24 34h52" {...line} strokeWidth={6} />
    <circle cx="39" cy="34" r="9" fill="#ffb84a" {...line} /><circle cx="61" cy="34" r="9" fill="#ffb84a" {...line} />
    <path d="M35 32l4-3M57 32l4-3" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    <g transform="translate(50 92)"><circle r="6" fill="#e0a94a" {...thin} /><circle r="2" fill={INK} /></g>
  </>
);
const Gureum = () => (
  <>
    <path d="M16 100c2-18 16-26 34-26s32 8 34 26z" fill="#8fd6ff" {...line} />
    <path d="M50 76v24" {...thin} />
    <path d="M24 60c-12-2-13-18-3-21-3-13 10-20 18-14 5-11 21-10 24 0 10-4 20 5 15 15 9 5 6 19-4 20z" fill="#ffb3d9" {...line} />
    <path d="M32 48c4-9 32-9 36 0v6c0 14-8 21-18 21s-18-7-18-21z" fill={SKIN} {...line} />
    <path d="M31 50c4-11 14-6 19-10 5 5 14 0 19 10" fill="#ffb3d9" {...line} />
    <Face y={56} smile="M45 64q5 5 10 0" />
    <circle cx="37" cy="62" r="3.2" fill="#ff9dbb" /><circle cx="63" cy="62" r="3.2" fill="#ff9dbb" />
    <path d="M86 98l-3-28" {...line} />
    <path d="M74 68c-6-3-4-12 2-12 1-8 13-8 14 0 7 1 7 11 0 13-5 3-11 3-16-1z" fill="#fff0a8" {...line} />
  </>
);
const Byeolbam = () => (
  <>
    <path d="M12 100c0-30 8-84 38-88 30 4 38 58 38 88z" fill="#5b3fa8" {...line} />
    <path d="M30 52c0-20 10-26 20-26s20 6 20 26-8 25-20 25-20-5-20-25z" fill="#2a1b57" {...line} />
    <path d="M34 50c0-13 8-17 16-17s16 4 16 17c0 16-7 23-16 23s-16-7-16-23z" fill={SKIN} {...line} />
    <path d="M34 48c2-13 9-15 16-15s14 2 16 15c-9-1-14-5-16-10-3 5-8 9-16 10z" fill="#e8e4ff" {...thin} />
    <path d="M38 54q4-3 7 0M55 54q4-3 7 0" fill="none" {...thin} />
    <path d="M45 64q5 3 10 0" fill="none" {...thin} />
    <path d="M50 14l2 5 5 .5-4 3.5 1.2 5-4.2-2.7-4.2 2.7 1.2-5-4-3.5 5-.5z" fill="#ffd866" {...thin} strokeWidth={1.4} />
    <circle cx="24" cy="70" r="1.8" fill="#ffd866" /><circle cx="77" cy="64" r="1.8" fill="#ffd866" /><circle cx="20" cy="88" r="1.5" fill="#fff" />
    <circle cx="50" cy="88" r="13" fill="#9be8ff" {...line} />
    <path d="M42 86q3-7 9-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
  </>
);
const Hanchi = () => (
  <>
    <path d="M12 100c2-20 18-27 38-27s36 7 38 27z" fill="#3f8f7a" {...line} />
    <path d="M36 75l14 14 14-14" fill="#ffe9c4" {...line} />
    <path d="M22 86h12v9H22zM66 86h12v9H66z" fill="#2f6f5e" {...thin} />
    <path d="M30 44h40v12c0 13-9 20-20 20s-20-7-20-20z" fill={SKIN2} {...line} />
    <path d="M36 64c4 10 24 10 28 0" fill="none" stroke="#8d6748" strokeWidth="3.5" strokeDasharray="1 4" strokeLinecap="round" />
    <Face y={52} smile="M44 61h12" />
    <path d="M30 34c2-16 10-20 20-20s18 4 20 20z" fill="#e6d36a" {...line} />
    <path d="M14 46c4-10 14-14 36-14s32 4 36 14c-10-4-22-5-36-5s-26 1-36 5z" fill="#cdb84a" {...line} />
    <path d="M62 20v8a4 4 0 0 1-8 0" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
  </>
);
const Momo = () => (
  <>
    <path d="M12 100c2-20 18-27 38-27s36 7 38 27z" fill="#26233f" {...line} />
    <path d="M38 74l12 26 12-26z" fill="#fff" {...line} />
    <path d="M50 82l-12-6v12zM50 82l12-6v12z" fill="#e23b6d" {...thin} />
    <path d="M31 40h38v15c0 14-9 21-19 21s-19-7-19-21z" fill={SKIN} {...line} />
    <Face y={51} smile="M44 66q6 4 12 0" />
    <circle cx="59" cy="51" r="7.5" fill="none" stroke="#e0a94a" strokeWidth="2.8" />
    <path d="M66 55l4 14" stroke="#e0a94a" strokeWidth="2" />
    <path d="M50 60c-4-3-10 2-13-2 1 6 9 7 13 4 4 3 12 2 13-4-3 4-9-1-13 2z" fill="#3a2436" {...thin} strokeWidth={1.4} />
    <path d="M33 10h34l-3 28H36z" fill="#26233f" {...line} />
    <path d="M35 28h30l-1 9H36z" fill="#e23b6d" {...thin} />
    <path d="M20 40c10-5 50-5 60 0-10 6-50 6-60 0z" fill="#26233f" {...line} />
    <path d="M78 96l12-26" {...line} strokeWidth={5} /><path d="M88 74l2-4" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
    <path d="M90 52v8M86 56h8" stroke="#ffd866" strokeWidth="2.6" strokeLinecap="round" />
  </>
);

// ------------------------------------------------------------ 도구

const FakeKey = () => (
  <g transform="rotate(-38 50 50)">
    <circle cx="26" cy="50" r="18" fill="#e9b949" {...line} /><circle cx="26" cy="50" r="7.5" fill={INK} />
    <path d="M43 44h45v12h-6v9h-9v-9h-6v7h-8v-7H43z" fill="#e9b949" {...line} />
    <path d="M55 43l5 6-5 3 4 5" fill="none" {...thin} />
    <path d="M15 42q4-6 10-6" fill="none" stroke="#fff3c4" strokeWidth="3" strokeLinecap="round" />
  </g>
);
const SmokeBomb = () => (
  <>
    <path d="M14 44c-8-2-7-14 2-14 0-11 15-14 19-5 7-7 19-2 17 7 9 0 10 12 2 14z" fill="#d8dcec" {...line} />
    <path d="M64 26c-6-1-5-10 1-10 1-7 11-8 13-2 6-2 11 4 8 9-2 4-6 4-22 3z" fill="#b9bfd6" {...line} />
    <circle cx="54" cy="66" r="25" fill="#454c78" {...line} />
    <path d="M46 34h16v10H46z" fill="#8a93bd" {...line} />
    <path d="M30 66h48" stroke="#ff7a45" strokeWidth="8" /><path d="M29.5 61.500h49M29.5 70.500h49" {...thin} />
    <path d="M40 54q4-7 11-8" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
  </>
);
const LongLine = () => (
  <>
    <path d="M66 40c26-6 28 20 10 22S62 84 80 82" fill="none" stroke="#8fe3ff" strokeWidth="3.6" strokeLinecap="round" />
    <path d="M80 78v10a6 6 0 0 1-12 0" fill="none" stroke="#e6ebf5" strokeWidth="4" strokeLinecap="round" />
    <path d="M16 24h48v10H16zM16 72h48v10H16z" fill="#c9814a" {...line} />
    <path d="M23 34h34v38H23z" fill="#8fe3ff" {...line} />
    <path d="M23 42h34M23 49h34M23 56h34M23 63h34" stroke="#3a8bab" strokeWidth="2.4" />
    <path d="M40 14v10M40 82v8" {...line} strokeWidth={5} />
  </>
);
const SleepCandy = () => (
  <>
    <path d="M28 58L8 46l4 14-6 12 24-4zM72 48l20-12-2 14 8 10-24-2z" fill="#ffb3d9" {...line} />
    <circle cx="50" cy="55" r="24" fill="#8b6be0" {...line} />
    <path d="M31 42c12 4 30 4 38 0M27 58c14 5 34 5 47 0M36 74c8 2 20 2 28 0" fill="none" stroke="#c9b5ff" strokeWidth="4" />
    <circle cx="50" cy="55" r="24" fill="none" {...line} />
    <path d="M55 44a12 12 0 1 0 6 18 10 10 0 0 1-6-18z" fill="#ffe08a" {...thin} />
    <path d="M70 14h12L70 27h12M54 8h8l-8 9h8" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
  </>
);
const Mask = () => (
  <>
    <path d="M22 46C8 60 10 78 6 88M78 46c14 14 12 32 16 42" fill="none" stroke="#e23b6d" strokeWidth="4" strokeLinecap="round" />
    <path d="M14 34c12 2 22-6 36-6s24 8 36 6c2 26-10 40-23 40-7 0-9-7-13-7s-6 7-13 7C24 74 12 60 14 34z" fill="#fff1dc" {...line} />
    <path d="M24 46c6-5 14-3 18 5-6 5-15 4-18-5zM76 46c-6-5-14-3-18 5 6 5 15 4 18-5z" fill={INK} />
    <path d="M50 28v14M40 32l4 8M60 32l-4 8" stroke="#e23b6d" strokeWidth="4" strokeLinecap="round" />
    <circle cx="24" cy="60" r="4" fill="#ff9d8a" /><circle cx="76" cy="60" r="4" fill="#ff9d8a" />
    <path d="M50 26c-6-6-4-14 0-20 4 6 6 14 0 20z" fill="#ffb84a" {...thin} />
  </>
);
const Drone = () => (
  <>
    <path d="M24 34l18 16M76 34L58 50M26 74l16-12M74 74L58 62" {...line} strokeWidth={5} />
    <ellipse cx="22" cy="30" rx="18" ry="5" fill="#9be8ff" {...thin} /><ellipse cx="78" cy="30" rx="18" ry="5" fill="#9be8ff" {...thin} />
    <ellipse cx="22" cy="76" rx="16" ry="5" fill="#9be8ff" {...thin} /><ellipse cx="78" cy="76" rx="16" ry="5" fill="#9be8ff" {...thin} />
    <rect x="32" y="40" width="36" height="30" rx="11" fill="#ff8f4a" {...line} />
    <circle cx="50" cy="56" r="8.5" fill="#fff" {...thin} /><circle cx="50" cy="56" r="4" fill={INK} /><circle cx="52" cy="54" r="1.4" fill="#fff" />
    <path d="M50 40V28" {...line} /><circle cx="50" cy="25" r="4" fill="#ff4d5e" {...thin} />
  </>
);

// ------------------------------------------------------------ 장소

const SkewerAlley = () => (
  <>
    <path d="M18 40h64v46H18z" fill="#7a4326" {...line} />
    <path d="M26 44h48v18H26z" fill="#ffcf73" {...thin} />
    <path d="M10 24h80l6 18H4z" fill="#e2412f" {...line} />
    <path d="M26 24l-5 18h15l2-18zM62 24l2 18h15l-5-18z" fill="#fff3e2" {...thin} />
    <path d="M12 66h76v10H12z" fill="#4b5163" {...line} />
    {[30, 46, 62].map(x => (
      <g key={x}><path d={`M${x} 82L${x + 8} 48`} {...thin} />
        <rect x={x + 1} y="51" width="11" height="7" rx="3" fill="#c25a2a" {...thin} /><rect x={x - 1} y="59" width="11" height="6" rx="3" fill="#5fae57" {...thin} /></g>
    ))}
    <Lantern x={12} y={54} s={0.8} /><Lantern x={88} y={54} s={0.8} />
  </>
);
const LanternBridge = () => (
  <>
    <path d="M4 82c12-5 20 5 32 0s20 5 32 0 18 4 28 0v12H4z" fill="#3a7fc4" {...line} />
    <path d="M4 70C18 44 34 38 50 38s32 6 46 32v10H80C76 64 62 58 50 58S24 64 20 80H4z" fill="#c7553a" {...line} />
    <path d="M10 54C22 32 36 26 50 26s28 6 40 28M22 40v14M36 30v12M50 26v12M64 30v12M78 40v14" fill="none" {...line} />
    <Lantern x={22} y={24} /><Lantern x={50} y={12} s={0.9} /><Lantern x={78} y={24} />
  </>
);
const FortuneTent = () => (
  <>
    <path d="M50 12L10 48l6 40h68l6-40z" fill="#6a48c4" {...line} />
    <path d="M50 12L32 88H16l-6-40zM50 12l18 76h16l6-40z" fill="#4c3296" {...line} />
    <path d="M50 44L36 88h28z" fill="#ffd27a" {...line} />
    <circle cx="50" cy="74" r="7.5" fill="#9be8ff" {...thin} /><path d="M43 84h14" {...line} />
    <path d="M50 12V3" {...line} /><path d="M50 2l12 4-12 5z" fill="#ff6b9a" {...thin} />
    <path d="M24 56l1.5 4 4 .3-3 2.7 1 4-3.5-2.3-3.5 2.3 1-4-3-2.7 4-.3zM76 56l1.5 4 4 .3-3 2.7 1 4-3.5-2.3-3.5 2.3 1-4-3-2.7 4-.3z" fill="#ffd866" />
  </>
);
const JunkShed = () => (
  <>
    <path d="M12 40h64v48H12z" fill="#6d7f92" {...line} />
    <path d="M6 42L44 16l38 26z" fill="#a4502f" {...line} />
    <path d="M22 52v36M66 52v36" {...thin} opacity=".4" />
    <path d="M30 54h28v34H30z" fill="#2c3344" {...line} /><path d="M30 64h28M30 74h28" {...thin} stroke="#5b667f" />
    <g fill="#e0a94a" {...thin}><circle cx="78" cy="78" r="12" strokeDasharray="5 3.5" strokeWidth={6} stroke="#e0a94a" fill="none" /><circle cx="78" cy="78" r="10" /><circle cx="78" cy="78" r="3.5" fill={INK} /></g>
    <path d="M8 88c0-10 16-10 16 0z" fill="#c9d2de" {...line} />
    <circle cx="44" cy="33" r="5" fill="#ffd27a" {...thin} />
  </>
);
const CandyCart = () => (
  <>
    <path d="M22 48V20M78 48V20" {...line} />
    <path d="M12 22c0-16 76-16 76 0z" fill="#ff9dcb" {...line} /><path d="M37 11l-4 11h34l-4-11z" fill="#fff" {...thin} />
    <path d="M16 50h68l-6 28H22z" fill="#7cc8f0" {...line} /><path d="M20 62h60" stroke="#fff" strokeWidth="5" />
    <path d="M38 50l4-12M62 50l-3-12" {...thin} />
    <path d="M34 40c-6-2-4-10 2-10 2-6 12-5 12 1 6 2 4 10-2 10z" fill="#ffc4e4" {...thin} /><path d="M54 40c-6-2-4-10 2-10 2-6 12-5 12 1 6 2 4 10-2 10z" fill="#fff0a8" {...thin} />
    <circle cx="34" cy="82" r="10" fill="#ffd27a" {...line} /><circle cx="66" cy="82" r="10" fill="#ffd27a" {...line} />
    <path d="M34 72v20M24 82h20M66 72v20M56 82h20" {...thin} strokeWidth={1.6} />
  </>
);
const FishPond = () => (
  <>
    <ellipse cx="50" cy="64" rx="45" ry="26" fill="#6fa35a" {...line} />
    <ellipse cx="50" cy="63" rx="37" ry="19" fill="#3a8fd0" {...line} />
    <path d="M26 60q6-4 12 0M60 74q6-4 12 0" fill="none" stroke="#bfe8ff" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M44 66c6-8 17-8 22-1l8-5v12l-8-5c-6 7-16 6-22-1z" fill="#ff8f4a" {...thin} /><circle cx="51" cy="65" r="1.6" fill={INK} />
    <path d="M14 88L74 12" {...line} strokeWidth={4.5} /><path d="M74 12c8 14 4 28 4 40" fill="none" stroke="#e6f4ff" strokeWidth="2" />
    <circle cx="78" cy="53" r="4" fill="#ff4d5e" {...thin} />
    <path d="M86 50V28M92 52V36" stroke="#4d7a3c" strokeWidth="3" strokeLinecap="round" /><path d="M86 30v-8M92 38v-7" stroke="#8a5a2e" strokeWidth="5" strokeLinecap="round" />
  </>
);
const MagicStage = () => (
  <>
    <path d="M10 18h80v56H10z" fill="#2b1f52" {...line} />
    <path d="M50 20L30 74h40z" fill="#ffe9a8" opacity=".55" />
    <path d="M10 18h26c2 24-6 42-20 56h-6zM90 18H64c-2 24 6 42 20 56h6z" fill="#d6315f" {...line} />
    <path d="M18 20c2 20-1 36-6 46M82 20c-2 20 1 36 6 46" fill="none" stroke="#8c1c3c" strokeWidth="2.6" />
    <path d="M6 10h88v13c-8 7-14 7-22 0-8 7-14 7-22 0-8 7-14 7-22 0-8 7-14 7-22 0z" fill="#ff5b82" {...line} />
    <path d="M4 74h92v14H4z" fill="#a5683c" {...line} />
    <path d="M42 48h16l-2 18H44z" fill="#26233f" {...thin} /><path d="M36 67c6-3 22-3 28 0-6 4-22 4-28 0z" fill="#26233f" {...thin} />
    <circle cx="20" cy="81" r="3" fill="#ffd866" /><circle cx="40" cy="81" r="3" fill="#ffd866" /><circle cx="60" cy="81" r="3" fill="#ffd866" /><circle cx="80" cy="81" r="3" fill="#ffd866" />
  </>
);
const RooftopBar = () => (
  <>
    <path d="M14 60h72v32H14z" fill="#66597f" {...line} />
    <path d="M22 68h10v9H22zM45 68h10v9H45zM68 68h10v9H68z" fill="#ffd27a" {...thin} />
    <path d="M8 54h84v8H8z" fill="#8d7fae" {...line} />
    <path d="M24 36h52v18H24z" fill="#ffe3a3" {...line} />
    <path d="M18 36c4-16 16-22 32-22s28 6 32 22z" fill="#ff8a34" {...line} />
    <path d="M50 14v22M34 18l-4 18M66 18l4 18" fill="none" {...thin} />
    <path d="M32 46h36" {...line} /><path d="M40 45v-6M47 45v-4M58 45v-6" stroke="#4f9e63" strokeWidth="4" strokeLinecap="round" />
    <Lantern x={14} y={46} s={0.75} /><Lantern x={86} y={46} s={0.75} />
  </>
);

export const CARD_ART: (() => ReactNode)[] = [
  Dallae, Musoe, Gureum, Byeolbam, Hanchi, Momo,
  FakeKey, SmokeBomb, LongLine, SleepCandy, Mask, Drone,
  SkewerAlley, LanternBridge, FortuneTent, JunkShed, CandyCart, FishPond, MagicStage, RooftopBar,
];

/** 카드 그림 바탕색 */
export const CARD_TONE = [
  "#ffb08f", "#a9bccd", "#cfeaff", "#c2b0ff", "#b9e0c4", "#ffb9cd",
  "#86b8a8", "#8ea6d8", "#7ab0a0", "#a8c5ea", "#93b89a", "#a7b3e0",
  "#4b3a5e", "#33426e", "#443a70", "#3d4a66", "#4a4378", "#2f4a63", "#4a3560", "#3c3a66",
];

export function CardArt({ id, className }: { id: number; className?: string }) {
  const Art = CARD_ART[id];
  return <svg viewBox="0 0 100 100" className={className} aria-hidden focusable="false">{Art ? <Art /> : null}</svg>;
}
