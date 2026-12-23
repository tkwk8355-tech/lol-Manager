"use client";

// 방 보기 전용 캔버스 (프로필 팝업 · 놀러가기에서 사용). 꾸미기는 RoomEditor.
// rooms(메인 + 옆방)가 2개 이상이면 집 전체 보기(HouseView)가 먼저 나오고, 방을 누르면 들어간다. 안에서는 문을 눌러 그 방으로 넘어갈 수 있다. 넘어갈 때 살짝 어두워졌다 밝아진다.

import { useEffect, useRef, useState } from "react";
import { isDoor, type RoomData } from "@/lib/roomShared";
import HouseView from "./HouseView";
import { ROOM_H, ROOM_W, drawRoom, hitItem } from "./roomRender";
import { useSpritesVersion } from "./useSpritesVersion";

const FADE_MS = 180;
const HOUSE = -1; // index가 이 값이면 집 전체 보기

const PILL: React.CSSProperties = { padding: "4px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, background: "rgba(0,0,0,0.55)", color: "#fff" };

export default function RoomView({ room, rooms, className }: { room: RoomData; rooms?: RoomData[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const list = rooms && rooms.length ? rooms : [room];
  const [index, setIndex] = useState(list.length > 1 ? HOUSE : 0);
  const [hover, setHover] = useState(-1);
  const spritesVersion = useSpritesVersion();
  const [fading, setFading] = useState(false);
  const house = index === HOUSE && list.length > 1;
  const shown = list[Math.max(0, Math.min(index, list.length - 1))];

  // 다른 사람 방으로 바뀌면 집 전체(방이 하나면 그 방)부터
  useEffect(() => { setIndex(rooms && rooms.length > 1 ? HOUSE : 0); setHover(-1); }, [rooms, room]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const scale = Math.max(0.5, (canvas.clientWidth || ROOM_W) / ROOM_W) * dpr;
      canvas.width = Math.round(ROOM_W * scale);
      canvas.height = Math.round(ROOM_H * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawRoom(ctx, shown, { hover });
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [shown, hover, spritesVersion, house]);

  /** 마우스 위치에 있는 문 번호 (없으면 -1) */
  const doorAt = (e: React.MouseEvent<HTMLCanvasElement>) => { // 포인터 이동 · 클릭 둘 다
    if (list.length < 2) return -1;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * ROOM_W;
    const y = ((e.clientY - rect.top) / rect.height) * ROOM_H;
    const i = hitItem(shown.items, x, y, shown.size);
    const p = shown.items[i];
    return p && isDoor(p) && p.to < list.length ? i : -1;
  };

  const go = (to: number) => {
    if (fading) return;
    setFading(true);
    setHover(-1);
    window.setTimeout(() => { setIndex(to); setFading(false); }, FADE_MS);
  };

  return (
    <div style={{ position: "relative" }}>
      {house ? (
        <div style={{ opacity: fading ? 0.15 : 1, transition: `opacity ${FADE_MS}ms ease` }}>
          <HouseView rooms={list} onEnter={go} className={className} />
        </div>
      ) : <canvas
        ref={ref}
        className={className}
        onPointerMove={e => setHover(doorAt(e))}
        onPointerLeave={() => setHover(-1)}
        onClick={e => {
          const i = doorAt(e);
          const p = shown.items[i];
          if (p && isDoor(p)) go(p.to);
        }}
        style={{
          width: "100%", height: "auto", aspectRatio: `${ROOM_W} / ${ROOM_H}`, display: "block",
          cursor: hover >= 0 ? "pointer" : undefined,
          opacity: fading ? 0.15 : 1, transition: `opacity ${FADE_MS}ms ease`,
        }}
      />}
      {list.length > 1 && (
        <div style={{ position: "absolute", left: 8, top: 8, display: "flex", flexWrap: "wrap", gap: 6, pointerEvents: "none" }}>
          {!house && (
            <button type="button" onClick={() => go(HOUSE)} style={{ ...PILL, border: "none", font: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer", pointerEvents: "auto" }}>
              🏘️ 전체보기
            </button>
          )}
          <span style={PILL}>
            {house ? `방 ${list.length}개 · 방을 누르면 들어가요` : `🚪 ${index === 0 ? "메인 방" : `방 ${index + 1}`} · 문을 누르면 이동`}
          </span>
        </div>
      )}
    </div>
  );
}
