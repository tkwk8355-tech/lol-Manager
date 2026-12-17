"use client";

import { usePathname } from "next/navigation";
import { useAuth, type Role } from "./AuthProvider";

// 권한별로 들어갈 수 있는 페이지 (메뉴와 같은 기준). 밖으로 나가면 각자 시작 페이지로 보낸다.
// - 일반 클랜원(member): 콘텐츠(/content/...) · 포인트 현황(/points, 현황만 보임) · 내전(/scrim, 관람 계정과 같은 권한)
// - 주장(captain): 이벤트(/event/...)만
// 메뉴만 숨기면 홈 바로가기나 주소 직접 입력으로 다른 페이지가 열려서, 여기서 한 번 더 막는다.
const HOME_BY_ROLE: Partial<Record<Role, string>> = { member: "/content", captain: "/event" };
const EXTRA_BY_ROLE: Partial<Record<Role, string[]>> = { member: ["/points", "/scrim"] }; // 시작 페이지 말고 더 들어갈 수 있는 곳
export const homeFor = (role: Role | undefined) => (role && HOME_BY_ROLE[role]) || "/";
const allowedPath = (role: Role, pathname: string) => {
  const home = HOME_BY_ROLE[role];
  if (!home) return true;
  const ok = [home, ...(EXTRA_BY_ROLE[role] ?? [])];
  return ok.some(p => pathname === p || pathname.startsWith(p + "/"));
};

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading, openAuthModal } = useAuth();
  const pathname = usePathname();

  if (loading) {
    return (
      <div className="auth-gate-loading" role="status">
        <span className="spin" aria-hidden="true" />
        불러오는 중...
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center",
        justifyContent: "center", minHeight: "60vh", gap: 20,
      }}>
        <div style={{ fontSize: 48 }}>⚔️</div>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>또간집 클랜 관리 프로그램</h2>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 14 }}>
          로그인 후 이용할 수 있습니다.
        </p>
        <button
          className="auth-login-btn"
          style={{ padding: "12px 32px", fontSize: 15, borderRadius: 10 }}
          onClick={() => openAuthModal("login")}
        >
          로그인
        </button>
      </div>
    );
  }

  if (user.scrimOnly && !pathname.startsWith("/scrim")) {
    window.location.replace("/scrim");
    return null;
  }

  if (!user.scrimOnly && !allowedPath(user.role, pathname)) {
    window.location.replace(homeFor(user.role));
    return null;
  }

  return <>{children}</>;
}
