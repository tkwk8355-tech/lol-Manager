"use client";

// 집 전체 보기: 모든 방을 붙여 한 화면에 보여주고, 방을 누르면 onEnter(방 번호). 그리기는 roomRender.ts drawHouse

import { useEffect, useRef, useState } from "react";
import type { RoomData } from "@/lib/roomShared";
import { ROOM_H, ROOM_W, drawHouse, hitHouse } from "./roomRender";
import { useSpritesVersion } from "./useSpritesVersion";

export default function HouseView({ rooms, onEnter, className }: { rooms: RoomData[]; onEnter: (index: number) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(-1);
  const spritesVersion = useSpritesVersion();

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
      drawHouse(ctx, rooms, hover);
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [rooms, hover, spritesVersion]);

  const roomAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return hitHouse(rooms, ((e.clientX - rect.left) / rect.width) * ROOM_W, ((e.clientY - rect.top) / rect.height) * ROOM_H);
  };

  return (
    <canvas
      ref={ref}
      className={className}
      aria-label="집 전체 보기"
      onPointerMove={e => setHover(roomAt(e))}
      onPointerLeave={() => setHover(-1)}
      onClick={e => { const i = roomAt(e); if (i >= 0) onEnter(i); }}
      style={{ width: "100%", height: "auto", aspectRatio: `${ROOM_W} / ${ROOM_H}`, display: "block", cursor: hover >= 0 ? "pointer" : "default" }}
    />
  );
}
