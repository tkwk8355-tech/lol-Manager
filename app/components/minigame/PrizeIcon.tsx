// =============================================================
// 경품뽑기 경품 그림 (SVG, 64 × 64)
// 1등 배달 쿠폰 · 2등 커피 · 3등 500P 코인 더미 · 4등 150P 코인 · 5등 가챠 캡슐
// 브랜드 로고는 쓰지 않고 직접 그린 그림만 쓴다.
// =============================================================

type Props = { rank: number; size?: number | string; className?: string };

export default function PrizeIcon({ rank, size = 48, className }: Props) {
  const common = { width: size, height: size, viewBox: "0 0 64 64", className, "aria-hidden": true } as const;
  const id = `pz${rank}`;
  switch (rank) {
    case 1: // 배달 쿠폰: 민트색 쿠폰 + 배달 오토바이
      return (
        <svg {...common}>
          <defs>
            <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5ff0d6" /><stop offset="1" stopColor="#14b8a6" /></linearGradient>
          </defs>
          <path d="M6 16h52v10a6 6 0 0 0 0 12v10H6V38a6 6 0 0 0 0-12z" fill={`url(#${id}a)`} />
          <path d="M6 16h52v10a6 6 0 0 0 0 12v10H6V38a6 6 0 0 0 0-12z" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.5" />
          <path d="M44 18v28" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" strokeDasharray="3 3" />
          {/* 오토바이 */}
          <circle cx="16" cy="38" r="4" fill="#0f3d38" /><circle cx="16" cy="38" r="1.6" fill="#fff" />
          <circle cx="33" cy="38" r="4" fill="#0f3d38" /><circle cx="33" cy="38" r="1.6" fill="#fff" />
          <path d="M14 34h10l3-6h5l3 6" fill="none" stroke="#0f3d38" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="12" y="23" width="10" height="9" rx="1.5" fill="#fff" />
          <path d="M14 27.5h6" stroke="#14b8a6" strokeWidth="1.5" />
          <circle cx="29" cy="24" r="3" fill="#0f3d38" />
          <text x="51" y="35" textAnchor="middle" fontSize="9" fontWeight="900" fill="#fff" transform="rotate(-90 51 32)">3만원</text>
        </svg>
      );
    case 2: // 커피: 테이크아웃 컵 + 김
      return (
        <svg {...common}>
          <path d="M26 10c-2 3 2 5 0 8M33 8c-2 3 2 5 0 8M40 10c-2 3 2 5 0 8" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="2" strokeLinecap="round" />
          <path d="M17 24h30l-4 32a3 3 0 0 1-3 2.6H24a3 3 0 0 1-3-2.6z" fill="#f4ede1" />
          <path d="M19.5 36h25l-1.3 11H20.8z" fill="#8b5a3c" />
          <circle cx="32" cy="41.5" r="3.4" fill="#f4ede1" />
          <path d="M30.5 41.5c1-1.6 2-1.6 3 0" fill="none" stroke="#8b5a3c" strokeWidth="1.2" />
          <rect x="14" y="19" width="36" height="6" rx="2.5" fill="#d6c9b5" />
          <rect x="19" y="15" width="26" height="5" rx="2" fill="#e8ddcc" />
        </svg>
      );
    case 3: // 500P: 금화 더미
      return (
        <svg {...common}>
          <defs>
            <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#e09a2c" /></linearGradient>
          </defs>
          {[48, 42, 36].map((y, k) => (
            <g key={k}>
              <ellipse cx={20 + k * 2} cy={y + 4} rx="13" ry="4.5" fill="#b8741c" />
              <ellipse cx={20 + k * 2} cy={y} rx="13" ry="4.5" fill={`url(#${id}g)`} />
            </g>
          ))}
          <circle cx="42" cy="30" r="15" fill="#b8741c" />
          <circle cx="42" cy="28" r="15" fill={`url(#${id}g)`} />
          <circle cx="42" cy="28" r="11" fill="none" stroke="#fff3c4" strokeOpacity=".8" strokeWidth="1.5" />
          <text x="42" y="32" textAnchor="middle" fontSize="11" fontWeight="900" fill="#8a4f0c">500</text>
          <path d="M52 12l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z" fill="#fff" />
        </svg>
      );
    case 4: // 150P: 코인 하나
      return (
        <svg {...common}>
          <defs>
            <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a8f0cf" /><stop offset="1" stopColor="#2fa67a" /></linearGradient>
          </defs>
          <circle cx="32" cy="35" r="20" fill="#1f7a58" />
          <circle cx="32" cy="32" r="20" fill={`url(#${id}g)`} />
          <circle cx="32" cy="32" r="15" fill="none" stroke="#eafff5" strokeOpacity=".8" strokeWidth="1.8" />
          <text x="32" y="30" textAnchor="middle" fontSize="12" fontWeight="900" fill="#0f4d36">150</text>
          <text x="32" y="41" textAnchor="middle" fontSize="8" fontWeight="900" fill="#0f4d36">POINT</text>
          <path d="M50 12l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z" fill="#fff" />
        </svg>
      );
    default: // 5등 가챠 캡슐
      return (
        <svg {...common}>
          <defs>
            <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#d9b8ff" /><stop offset="1" stopColor="#8b5cf6" /></linearGradient>
          </defs>
          <path d="M12 32a20 20 0 0 1 40 0z" fill={`url(#${id}t)`} />
          <path d="M12 32a20 20 0 0 0 40 0z" fill="#f6f2ff" />
          <rect x="10" y="30" width="44" height="4" rx="2" fill="#6d3fd1" />
          <ellipse cx="24" cy="21" rx="5" ry="3" fill="#fff" fillOpacity=".55" transform="rotate(-30 24 21)" />
          <path d="M28 44l4-4 4 4-4 4z" fill="#c9a8ff" />
          <path d="M53 10l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5zM9 46l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" fill="#fff" />
        </svg>
      );
  }
}
