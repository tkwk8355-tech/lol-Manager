import { NextRequest, NextResponse } from "next/server";
import { isAdminRole, requireAuth } from "@/lib/auth";
import { LiarGameError } from "@/lib/liarShared";
import {
  addLiarTopic, addLiarWords, deleteLiarTopic, deleteLiarWord, listLiarTopicSummaries, listLiarTopicsAdmin, renameLiarTopic,
} from "@/lib/liarTopics";

// =============================================================
// 라이어 게임 주제 · 제시어 (DB)
// GET                → { topics: [{ name, count }] }  게임에 쓸 수 있는 주제 (누구나)
// GET ?all=1         → { topics: LiarTopicAdmin[] }   모든 주제 + 제시어 (운영진)
// POST (운영진)       { action: addTopic, name } | { action: renameTopic, id, name } | { action: deleteTopic, id }
//                    | { action: addWords, id, words: "쉼표나 줄바꿈으로 구분" } | { action: deleteWord, id }
//                    → 바뀐 뒤의 { topics: LiarTopicAdmin[] } 를 돌려준다
// =============================================================

export const dynamic = "force-dynamic";

const toErrorResponse = (err: unknown) => {
  if (err instanceof LiarGameError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error("[minigame/liar/topics]", err);
  return NextResponse.json({ error: "서버 오류" }, { status: 500 });
};

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  try {
    if (req.nextUrl.searchParams.get("all") === "1") {
      if (!isAdminRole(auth.session.role)) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
      return NextResponse.json({ topics: await listLiarTopicsAdmin() });
    }
    return NextResponse.json({ topics: await listLiarTopicSummaries() });
  } catch (err) {
    return toErrorResponse(err);
  }
}

type Body = { action?: unknown; id?: unknown; name?: unknown; words?: unknown };

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;
  if (!isAdminRole(auth.session.role)) return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
  const id = Number(body.id);
  const needId = body.action !== "addTopic";
  if (needId && !(Number.isInteger(id) && id > 0)) return NextResponse.json({ error: "id 필수" }, { status: 400 });

  try {
    let note: string | undefined;
    switch (body.action) {
      case "addTopic": await addLiarTopic(body.name); break;
      case "renameTopic": await renameLiarTopic(id, body.name); break;
      case "deleteTopic": await deleteLiarTopic(id); break;
      case "addWords": {
        const { added, skipped } = await addLiarWords(id, body.words);
        note = `${added}개 추가${skipped ? ` · 이미 있는 ${skipped}개는 건너뜀` : ""}`;
        break;
      }
      case "deleteWord": await deleteLiarWord(id); break;
      default: return NextResponse.json({ error: "알 수 없는 요청" }, { status: 400 });
    }
    return NextResponse.json({ topics: await listLiarTopicsAdmin(), note });
  } catch (err) {
    return toErrorResponse(err);
  }
}
