"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { homeFor } from "./AuthGate";
import ThemeToggle from "./ThemeToggle";
import ProfileAvatar from "./ProfileAvatar";
import ProfileModal from "./ProfileModal";
import styles from "./SiteHeader.module.css";

// =============================================================
// 상단 메뉴
// - '클랜'(클랜원 관리 · 지인 관리)과 '또락실'(/content · 순위 게임 · 같이 하기 · 방꾸미기)는 드롭다운으로 묶는다.
//   콘텐츠 하위 게임 페이지(/content/...)에서도 '콘텐츠'가 켜져 있다. 드롭다운 항목에는 한 줄 설명(desc)을 붙일 수 있다.
// - 포인트 · 캘린더는 묶음 밖 단독 메뉴로 둔다.
// - 넓은 화면: 가로 메뉴 + 드롭다운 / 좁은 화면(960px 이하): 햄버거 → 펼침 메뉴
// - 새 미니게임은 app/content/page.tsx의 GAMES에 한 줄 추가하면 된다.
// - 오른쪽 위: 테마 전환 · 프로필(누르면 프로필 팝업: 방 구경 · 비밀번호 변경 · 로그아웃)
// =============================================================

type NavLink = { href: string; icon: string; label: string; desc?: string; scrimOnly?: boolean };
type NavGroup = { key: string; icon: string; label: string; match?: string; children: NavLink[] };
type NavEntry = NavLink | NavGroup;

const isGroup = (e: NavEntry): e is NavGroup => "children" in e;

const isActive = (pathname: string | null, href: string) =>
  !!pathname && (pathname === href || (href !== "/" && pathname.startsWith(href + "/")));

const groupActive = (pathname: string | null, g: NavGroup) =>
  g.children.some((c) => isActive(pathname, c.href)) || (!!g.match && isActive(pathname, g.match));

// 가로 메뉴 앞에 붙는 선 아이콘 (메뉴 href 또는 그룹 key로 찾는다)
const NAV_ICON: Record<string, string> = {
  "/": "M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V10z",
  "/party": "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14",
  "/scrim": "M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l-2 2 2 2M8 17l-2 2",
  "/event": "M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  "/points": "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 18V6",
  "/calendar": "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  clan: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  content: "M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.4 2l1.1-1.5a2 2 0 0 1 1.6-.8h3.8a2 2 0 0 1 1.6.8l1.1 1.5A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5z",
};

const NavIcon = ({ id }: { id: string }) =>
  NAV_ICON[id] ? (
    <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={NAV_ICON[id]} />
    </svg>
  ) : null;

const Chevron = () => (
  <svg className={styles.chev} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export default function SiteHeader() {
  const { user, loading, openAuthModal } = useAuth();
  const [showProfile, setShowProfile] = useState(false);
  const [frame, setFrame] = useState<string | null>(null);
  const [icon, setIcon] = useState<string | null>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerGroups, setDrawerGroups] = useState<Set<string>>(new Set());
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();

  const isStaff = user?.role === "admin" || user?.role === "subadmin";
  const allNav: NavEntry[] = [
    { href: "/",       icon: "🏠", label: "홈" },
    { href: "/party",  icon: "🛡️", label: "파티모집" },
    { href: "/scrim",  icon: "⚔️", label: "내전 관리", scrimOnly: true },
    { href: "/event",  icon: "🎉", label: "이벤트" },
    {
      key: "content", icon: "🎮", label: "또락실", match: "/content",
      children: [
        { href: "/content/ranked",   icon: "🏆", label: "순위 게임", desc: "테트리스 · 사과게임 등 기록 게임 · 주간 보상" },
        { href: "/content/together", icon: "🎮", label: "같이 하기", desc: "라이어 · 오목 · 끝말잇기 · 고스톱 등 온라인 방" },
        { href: "/content/room",     icon: "🛋️", label: "방꾸미기", desc: "포인트로 가구 · 프로필 꾸미기 · 놀러가기" },
      ],
    },
    { href: "/points", icon: "💰", label: "포인트" },
    { href: "/calendar", icon: "📅", label: "캘린더" },
    {
      key: "clan", icon: "👥", label: "클랜",
      children: [
        { href: "/userInfo", icon: "👥", label: isStaff ? "클랜원 관리" : "클랜원" },
        { href: "/friends",  icon: "🤝", label: "지인 관리" },
      ],
    },
  ];

  // 권한별로 보이는 메뉴만 남긴다 (빈 그룹은 숨김)
  const allow = (l: NavLink) =>
    !user ? false
    : user.scrimOnly ? !!l.scrimOnly
    : user.role === "captain" ? l.href === "/event"
    : user.role === "member" ? l.href === "/content" || l.href.startsWith("/content/") || l.href === "/points" || l.href === "/scrim" // 일반 클랜원은 콘텐츠 · 포인트 현황 · 내전(관람 권한)
    : true;
  const nav: NavEntry[] = allNav
    .map((e) => (isGroup(e) ? { ...e, children: e.children.filter(allow) } : e))
    .filter((e) => (isGroup(e) ? e.children.length > 0 : allow(e)));

  // 프로필 테두리 · 아이콘 (방꾸미기에서 바꾸면 'profile-updated' 이벤트로 다시 불러온다)
  const userId = user?.userId;
  useEffect(() => {
    if (!userId) { setFrame(null); setIcon(null); return; }
    const load = () => fetch("/api/room").then(r => (r.ok ? r.json() : null))
      .then(j => { setFrame(j?.owner?.frame ?? null); setIcon(j?.owner?.icon ?? null); }).catch(() => {});
    load();
    window.addEventListener("profile-updated", load);
    return () => window.removeEventListener("profile-updated", load);
  }, [userId]);

  // 페이지가 바뀌면 메뉴를 닫는다
  useEffect(() => { setOpenGroup(null); setDrawerOpen(false); }, [pathname]);

  // 드롭다운: 바깥 클릭 / Esc로 닫기
  useEffect(() => {
    if (!openGroup && !drawerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenGroup(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpenGroup(null); setDrawerOpen(false); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [openGroup, drawerOpen]);

  // 펼침 메뉴가 열려 있는 동안 뒤 페이지 스크롤 막기
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [drawerOpen]);

  // 펼침 메뉴를 열 때 지금 보고 있는 페이지의 그룹은 펼쳐 둔다
  const toggleDrawer = () => {
    if (!drawerOpen) {
      setDrawerGroups(new Set(nav.filter(isGroup).filter((g) => groupActive(pathname, g)).map((g) => g.key)));
    }
    setDrawerOpen((v) => !v);
  };
  const toggleDrawerGroup = (key: string) =>
    setDrawerGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });

  const brandHref = user?.scrimOnly ? "/scrim" : homeFor(user?.role);

  return (
    <header className="site-header">
      {/* 좁은 화면용 로고 (넓은 화면에선 자리만 차지하고 숨긴다 → 메뉴 가운데 정렬 유지) */}
      <a href={brandHref} className={`site-brand ${styles.brandSide}`} aria-label="또간집 홈">
        <img src="/logo-ttoganjip.png" alt="또간집" className={styles.brandImg} />
      </a>

      {/* ---------- 넓은 화면: 가로 메뉴 (붓글씨 로고는 '홈' 바로 왼쪽) ---------- */}
      <nav className={styles.nav} ref={navRef}>
        <a href={brandHref} className={styles.brandNav} aria-label="또간집 홈">
          <img src="/logo-ttoganjip.png" alt="또간집" className={styles.brandImg} />
        </a>
        {nav.map((item) =>
          isGroup(item) ? (
            <div
              key={item.key}
              className={`${styles.group} ${openGroup === item.key ? styles.open : ""}`}
              onMouseEnter={() => setOpenGroup(item.key)}
              onMouseLeave={() => setOpenGroup((g) => (g === item.key ? null : g))}
            >
              <button
                type="button"
                className={`site-nav-item ${styles.groupBtn}${groupActive(pathname, item) ? " active" : ""}`}
                aria-expanded={openGroup === item.key}
                aria-haspopup="menu"
                onClick={() => setOpenGroup((g) => (g === item.key ? null : item.key))}
              >
                <NavIcon id={item.key} />
                <span className="sni-label">{item.label}</span>
                <Chevron />
              </button>
              {openGroup === item.key && (
                <div className={styles.menu} role="menu">
                  <div className={styles.menuInner}>
                    {item.children.map((c) => (
                      <a key={c.href} href={c.href} role="menuitem"
                         className={`${styles.menuItem}${isActive(pathname, c.href) ? ` ${styles.active}` : ""}`}>
                        <span className={styles.menuIcon}>{c.icon}</span>
                        {c.desc ? (
                          <span className={styles.menuText}><b>{c.label}</b><small>{c.desc}</small></span>
                        ) : c.label}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <a key={item.href} href={item.href}
               className={`site-nav-item${isActive(pathname, item.href) ? " active" : ""}`}>
              <NavIcon id={item.href} />
              <span className="sni-label">{item.label}</span>
            </a>
          )
        )}
      </nav>

      <div className="site-auth">
        <ThemeToggle />
        {loading ? null : user ? (
          <button type="button" title="내 프로필" aria-label={`${user.nickname} · 내 프로필`} onClick={() => setShowProfile(true)}
                  className={`${styles.profile}${showProfile ? ` ${styles.profileOn}` : ""}`}>
            <ProfileAvatar userId={user.userId} nickname={user.nickname} frame={frame} icon={icon} />
            <span className={styles.profileName}>{user.nickname}</span>
          </button>
        ) : (
          <button className="auth-login-btn" onClick={() => openAuthModal("login")}>로그인</button>
        )}
      </div>

      {/* ---------- 좁은 화면: 햄버거 ---------- */}
      {nav.length > 0 && (
        <button type="button" className={styles.burger} onClick={toggleDrawer}
                aria-label={drawerOpen ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={drawerOpen}>
          {drawerOpen ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          )}
        </button>
      )}

      {drawerOpen && (
        <nav className={styles.drawer}>
          {nav.map((item) => {
            if (!isGroup(item)) {
              return (
                <a key={item.href} href={item.href}
                   className={`${styles.dItem}${isActive(pathname, item.href) ? ` ${styles.active}` : ""}`}>
                  <span className={styles.dIcon}>{item.icon}</span>{item.label}
                </a>
              );
            }
            const expanded = drawerGroups.has(item.key);
            return (
              <div key={item.key} className={expanded ? styles.open : ""}>
                <button type="button" aria-expanded={expanded} onClick={() => toggleDrawerGroup(item.key)}
                        className={`${styles.dItem}${groupActive(pathname, item) ? ` ${styles.groupOn}` : ""}`}>
                  <span className={styles.dIcon}>{item.icon}</span>{item.label}
                  <Chevron />
                </button>
                {expanded && (
                  <div className={styles.dSub}>
                    {item.children.map((c) => (
                      <a key={c.href} href={c.href}
                         className={`${styles.dItem}${isActive(pathname, c.href) ? ` ${styles.active}` : ""}`}>
                        <span className={styles.dIcon}>{c.icon}</span>{c.label}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      )}

      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
    </header>
  );
}
