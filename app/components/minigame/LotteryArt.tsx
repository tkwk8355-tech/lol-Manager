// =============================================================
// 경품뽑기 판 장식: 문방구 그림 · 웃는 별 (직접 그린 SVG)
// =============================================================

export function ShopArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden>
      {/* 가게 */}
      <rect x="8" y="34" width="70" height="50" fill="#fff8e6" stroke="#1d2b6b" strokeWidth="2.5" />
      <path d="M4 22h78l-4 16H8z" fill="#e8343f" stroke="#1d2b6b" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M17 22l-3 16M30 22l-2 16M43 22v16M56 22l2 16M69 22l3 16" stroke="#fff" strokeWidth="3" />
      <rect x="20" y="6" width="44" height="17" rx="3" fill="#fff" stroke="#1d2b6b" strokeWidth="2.5" />
      <text x="42" y="19" textAnchor="middle" fontSize="11" fontWeight="900" fill="#e8343f">문방구</text>
      <rect x="16" y="46" width="22" height="20" fill="#9fdcff" stroke="#1d2b6b" strokeWidth="2" />
      <path d="M27 46v20M16 56h22" stroke="#1d2b6b" strokeWidth="1.5" />
      <rect x="48" y="46" width="22" height="38" fill="#ffd34d" stroke="#1d2b6b" strokeWidth="2" />
      <circle cx="65" cy="66" r="1.8" fill="#1d2b6b" />
      {/* 뽑기 기계 */}
      <rect x="86" y="44" width="28" height="40" rx="4" fill="#3fa9f5" stroke="#1d2b6b" strokeWidth="2.5" />
      <circle cx="100" cy="56" r="9" fill="#e9f6ff" stroke="#1d2b6b" strokeWidth="2" />
      <circle cx="96" cy="55" r="3" fill="#ff6b7d" /><circle cx="103" cy="59" r="3" fill="#ffd34d" /><circle cx="102" cy="52" r="2.6" fill="#6fc3a1" />
      <rect x="94" y="70" width="12" height="8" rx="2" fill="#1d2b6b" />
    </svg>
  );
}

export function SmileStar({ className }: { className?: string }) {
  // 남색 동그라미 + 노란 물결 테두리 + 웃는 별
  const bumps = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return <circle key={i} cx={100 + Math.cos(a) * 88} cy={100 + Math.sin(a) * 88} r="16" fill="#ffe23a" />;
  });
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden>
      {bumps}
      <circle cx="100" cy="100" r="88" fill="#ffe23a" />
      <circle cx="100" cy="100" r="78" fill="#1d2b8f" />
      <path
        d="M100 28l20 44 47 4-36 31 11 46-42-25-42 25 11-46-36-31 47-4z"
        fill="#ffe23a" stroke="#f0b400" strokeWidth="4" strokeLinejoin="round"
      />
      <ellipse cx="86" cy="96" rx="5" ry="8" fill="#1d2b6b" />
      <ellipse cx="114" cy="96" rx="5" ry="8" fill="#1d2b6b" />
      <circle cx="88" cy="93" r="1.8" fill="#fff" /><circle cx="116" cy="93" r="1.8" fill="#fff" />
      <path d="M84 114q16 14 32 0" fill="none" stroke="#1d2b6b" strokeWidth="4" strokeLinecap="round" />
      <ellipse cx="74" cy="112" rx="7" ry="4.5" fill="#ff8fa0" opacity=".8" />
      <ellipse cx="126" cy="112" rx="7" ry="4.5" fill="#ff8fa0" opacity=".8" />
    </svg>
  );
}
