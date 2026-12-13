import { NextRequest, NextResponse } from "next/server";
import { getPool, ensureSchema } from "@/lib/db";
import { createSessionToken, verifyPassword, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/lib/auth";
import { resolvePartyIdentity } from "@/lib/party";

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await req.json().catch(() => ({}));
    const uname = String(username || "").trim();
    const pw = String(password || "");
    if (!uname || !pw) {
      return NextResponse.json({ error: "아이디와 비밀번호를 입력하세요." }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();
    const [rows] = await pool.query(
      "SELECT id, username, password, nickname, role, scrim_only, status, token_version FROM users WHERE username = ?",
      [uname]
    ) as [any[], any];
    const user = rows[0];

    if (!user || !verifyPassword(pw, user.password)) {
      return NextResponse.json({ error: "아이디 또는 비밀번호가 올바르지 않습니다." }, { status: 401 });
    }
    if (user.status === "pending") {
      return NextResponse.json({ error: "승인 대기 중인 계정입니다. 운영진에게 승인을 요청하세요." }, { status: 403 });
    }
    // 외출 중(권한 '외출')인 클랜원은 로그인할 수 없다. 운영진이 권한을 되돌리면 다시 로그인된다.
    if (user.role === "away") {
      return NextResponse.json({ error: "외출 중인 계정이라 로그인할 수 없어요. 복귀하려면 운영진에게 말해 주세요." }, { status: 403 });
    }

    const token = createSessionToken({
      userId: user.id,
      username: user.username,
      nickname: user.nickname,
      role: user.role,
      scrimOnly: !!user.scrim_only,
      tv: Number(user.token_version ?? 0),
    });

    const identity = await resolvePartyIdentity(user.id).catch(() => null);
    const res = NextResponse.json({
      user: {
        userId: user.id, username: user.username, nickname: user.nickname, role: user.role,
        scrimOnly: !!user.scrim_only,
        linkedRiotId: identity?.displayName ?? null,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(undefined, req));
    return res;
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "로그인 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
