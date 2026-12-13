import { redirect } from "next/navigation";

// 섯다는 내렸다 (2026-11-30). 예전 주소로 들어오면 콘텐츠 목록으로 보낸다.
export default function SeotdaGamePage() {
  redirect("/content");
}
