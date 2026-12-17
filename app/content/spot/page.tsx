"use client";

import Link from "next/link";
import SpotGame from "../../components/minigame/SpotGame";
import { SPOT_ENABLED } from "@/lib/spotShared";

// 틀린그림 찾기는 누르기만 하면 돼서 폰에서도 할 수 있다 (세로 화면이면 그림을 위아래로)
// 지금은 보류 중 (lib/spotShared.ts 의 SPOT_ENABLED)
export default function SpotGamePage() {
  if (!SPOT_ENABLED) {
    return (
      <div style={{ padding: "60px 20px", textAlign: "center" }}>
        <h2>🔍 틀린그림 찾기</h2>
        <p style={{ color: "var(--muted)" }}>패치 예정이에요. 조금만 기다려 주세요!</p>
        <Link href="/content" className="btn-primary" style={{ display: "inline-block", marginTop: 12 }}>또락실로 돌아가기</Link>
      </div>
    );
  }
  return <SpotGame />;
}
