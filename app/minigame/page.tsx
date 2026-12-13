import { redirect } from "next/navigation";

// 예전 주소(/minigame)로 들어오면 콘텐츠 목록으로 보낸다. (폭탄돌리기는 삭제됨)
export default function MinigamePage() {
  redirect("/content");
}
