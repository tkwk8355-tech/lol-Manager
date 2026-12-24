"use client";

// =============================================================
// 방꾸미기 (콘텐츠 > 방꾸미기)
// - 왼쪽: 내 방. 가구를 끌어서 옮기고, 선택하면 회전 · 보관
// - 오른쪽: 가구 / 벽지·바닥 / 프로필(아이콘 · 테두리) — 가진 건 놓기·적용·착용, 없는 건 포인트로 구매
// - 배치는 [저장]을 눌러야 반영. 아이콘 · 테두리는 고르면 바로 반영
// - [🚪 놀러가기]: 다른 클랜원 방 구경 (RoomVisitModal)
// - 방 아래: 내가 받은 좋아요 수와 방명록 (RoomSocial)
// - 가구는 R(회전)을 누를 때마다 4방향으로 돈다 (벽 쪽을 보면 뒷모습)
// - [📐 방 넓히기]: 포인트로 가로 · 세로 EXPAND_STEP(2)칸씩 (서버에서 차감 · 크기 저장). 방마다 따로
// - [➕ 옆방 추가]: 포인트로 방을 하나 더 (최대 MAX_ROOMS개). 메인 방 ↔ 새 방에 문이 자동으로 달린다
// - [🏘️ 전체보기]: 방이 2개 이상이면 모든 방을 붙여서 한눈에 (HouseView). 방을 누르면 그 방 꾸미기로. 가구를 놓거나 바꾸면 지금 방으로 돌아온다
//   문을 더블클릭하거나 선택 후 [들어가기]를 누르면 그 방으로 넘어간다. 가구 개수는 모든 방 합계로 센다
// =============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import ProfileAvatar from "../ProfileAvatar";
import HouseView from "./HouseView";
import RoomSocial from "./RoomSocial";
import RoomVisitModal from "./RoomVisitModal";
import {
  CATALOG, CATALOG_MAP, EXPAND_PRICE, EXPAND_STEP, FREE_FOR_NOW, MAX_COPIES, MAX_ROOMS, ROOM_ADD_PRICE, ROOM_MAX_SIZE, availableCount, canPlace, findDoorSpot, findExitSpot, findFreeSpot, footprint, moveItem, growRoomItems,
  FREE_FURNITURE_COPIES, canBuyMore, isDoor, isOnceOnly, isWallPlacement, priceOf,
  type CatalogItem, type Placement, type RoomData, type Rotation,
} from "@/lib/roomShared";
import { ROOM_H, ROOM_W, drawItemPreview, drawRoom, drawSurfacePreview, hitItem, screenToFloor, screenToWall } from "./roomRender";
import { useSpritesVersion } from "./useSpritesVersion";
import styles from "./RoomEditor.module.css";

type Owned = Record<string, number>;
type Res = { owner: { userId: number; nickname: string; role: string; frame: string; icon: string }; room: RoomData; rooms?: RoomData[]; owned: Owned; points: number | null };
type Tab = "furniture" | "dolls" | "surface" | "profile";
type Drag = { index: number; sx: number; sy: number; offX: number; offY: number; moved: boolean; ghost: Placement | null; ok: boolean; items?: Placement[] };

// 인형(gacha: "dolls")은 따로 "인형" 탭에서 보여 준다
const FURNITURE = CATALOG.filter(c => (c.cat === "floor" || c.cat === "rug" || c.cat === "wall") && c.gacha !== "dolls");
const DOLLS = CATALOG.filter(c => c.gacha === "dolls");
const DOOR_ITEM = CATALOG_MAP.door;
const EXIT_ITEM = CATALOG_MAP.exitmat;
const roomName = (i: number) => (i === 0 ? "메인 방" : `방 ${i + 1}`);
const ROOM_FADE_MS = 160;
const SURFACES = CATALOG.filter(c => c.cat === "wallpaper" || c.cat === "flooring");
const FRAMES = CATALOG.filter(c => c.cat === "frame");
const ICONS = CATALOG.filter(c => c.cat === "icon");

const post = async (body: unknown) => {
  const res = await fetch("/api/room", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(json?.error ?? "요청에 실패했어요.");
  return json;
};

/** 상점 카드 그림 */
function Thumb({ item }: { item: CatalogItem }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const spritesVersion = useSpritesVersion();
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = 76;
    c.width = size * dpr; c.height = size * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (item.cat === "wallpaper" || item.cat === "flooring") drawSurfacePreview(ctx, item.key, size);
    else drawItemPreview(ctx, item.key, size);
  }, [item, spritesVersion]);
  return <canvas ref={ref} className={styles.thumb} />;
}

export default function RoomEditor() {
  const { user, loading, openAuthModal } = useAuth();
  const [data, setData] = useState<Res | null>(null);
  const [showVisit, setShowVisit] = useState(false); // 놀러가기 창
  const visitOpenRef = useRef(false);
  visitOpenRef.current = showVisit;
  const [rooms, setRooms] = useState<RoomData[] | null>(null); // [메인, 옆방...]
  const [cur, setCur] = useState(0); // 지금 꾸미는 방 번호
  const [house, setHouse] = useState(false); // 집 전체 보기
  const [fading, setFading] = useState(false);
  const room = rooms?.[cur] ?? null;
  /** 지금 방만 바꾸기 */
  const curRef = useRef(0);
  curRef.current = cur;
  const setRoom = (fn: (r: RoomData) => RoomData) => {
    setHouse(false);
    setRooms(list => (list ? list.map((r, i) => (i === curRef.current ? fn(r) : r)) : list));
  };
  const [saved, setSaved] = useState("");
  const [selected, setSelected] = useState(-1);
  const [tab, setTab] = useState<Tab>("furniture");
  const [msg, setMsg] = useState<{ text: string; kind: "ok" | "err" } | null>(null);
  const [pendingBuy, setPendingBuy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const roomRef = useRef<RoomData | null>(null);
  const selectedRef = useRef(-1);
  const dragRef = useRef<Drag | null>(null);
  roomRef.current = room;
  selectedRef.current = selected;

  const dirty = !!rooms && JSON.stringify(rooms) !== saved;

  // ---------- 불러오기 ----------
  const userId = user?.userId;
  useEffect(() => {
    if (!userId) return;
    fetch("/api/room")
      .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j as Res; })
      .then(j => { const list = j.rooms?.length ? j.rooms : [j.room]; setData(j); setRooms(list); setSaved(JSON.stringify(list)); })
      .catch(e => setError(e.message || "불러오지 못했어요."));
  }, [userId]);

  const flash = (text: string, kind: "ok" | "err" = "ok") => {
    setMsg({ text, kind });
    window.setTimeout(() => setMsg(m => (m?.text === text ? null : m)), 2600);
  };

  // 저장 안 하고 나가려 하면 확인
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  // ---------- 그리기 ----------
  const draw = useCallback(() => {
    const canvas = canvasRef.current, r = roomRef.current;
    if (!canvas || !r) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const scale = Math.max(0.5, (canvas.clientWidth || ROOM_W) / ROOM_W) * dpr;
    const pw = Math.round(ROOM_W * scale);
    if (canvas.width !== pw) { canvas.width = pw; canvas.height = Math.round(ROOM_H * scale); }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const d = dragRef.current;
    drawRoom(ctx, r, {
      selected: selectedRef.current,
      ghost: d?.moved && d.ghost ? { p: d.ghost, ok: d.ok, index: d.index, items: d.items } : null,
      showGrid: !!d?.moved,
    });
  }, []);

  const spritesVersion = useSpritesVersion();
  useEffect(() => { draw(); }, [room, selected, draw, spritesVersion]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw, room === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- 배치 바꾸기 ----------
  const updateItems = (fn: (items: Placement[]) => Placement[]) => setRoom(r => ({ ...r, items: fn(r.items.slice()) }));

  /** 다른 방으로 넘어가기 (살짝 어두워졌다 밝아진다) */
  const goRoom = (to: number) => {
    if (!rooms || (to === curRef.current && !house) || to < 0 || to >= rooms.length || fading) return;
    setFading(true);
    setSelected(-1);
    window.setTimeout(() => { setCur(to); setHouse(false); setFading(false); }, ROOM_FADE_MS);
  };

  const showHouse = () => {
    if (house || fading) return;
    setFading(true);
    setSelected(-1);
    window.setTimeout(() => { setHouse(true); setFading(false); }, ROOM_FADE_MS);
  };

  /** 이 방 앞쪽 바닥 끝에 to번 방으로 가는 출구 발판 놓기 (안 보이는 앞쪽 벽 대신) */
  const placeExit = (to: number) => {
    const r = roomRef.current;
    if (!r) return;
    const spot = findExitSpot(r.items, to, r.size);
    if (!spot) { flash("앞쪽 바닥 끝 칸이 꽉 찼어요. 가구를 옮기거나 보관해 주세요.", "err"); return; }
    updateItems(items => [...items, spot]);
    setSelected(r.items.length);
  };

  /** 이 방에 to번 방으로 가는 문 달기 */
  const placeDoor = (to: number) => {
    const r = roomRef.current;
    if (!r) return;
    const spot = findDoorSpot(r.items, to, r.size);
    if (!spot) { flash("문을 달 빈 벽이 없어요. 벽 장식을 옮기거나 보관해 주세요.", "err"); return; }
    updateItems(items => [...items, spot]);
    setSelected(r.items.length);
  };

  const rotateSelected = () => {
    const r = roomRef.current, i = selectedRef.current;
    if (!r || i < 0) return;
    const p = r.items[i];
    if (isWallPlacement(p) || isDoor(p)) return; // 출구 발판은 화살표가 자리(앞쪽 끝)를 따라가서 돌릴 필요 없음
    // 4방향으로 차례대로: 왼쪽 아래 → 오른쪽 아래 → 오른쪽 위 → 왼쪽 위. 자리가 좁으면 그다음 방향을 시도한다
    for (let step = 1; step <= 3; step++) {
      const np = { ...p, r: ((p.r + step) % 4) as Rotation };
      // 돌렸을 때 방 밖으로 나가면 안쪽으로 당겨 본다
      const f = footprint(np);
      np.x = Math.min(np.x, Math.floor(r.size - f.w)); np.y = Math.min(np.y, Math.floor(r.size - f.d)); // floor: 0.6칸 인형도 정수 칸에
      if (canPlace(r.items, np, i, r.size)) {
        updateItems(items => { items[i] = np; return items; });
        return;
      }
    }
    flash("자리가 좁아서 돌릴 수 없어요.", "err");
  };

  const removeSelected = () => {
    const i = selectedRef.current;
    if (i < 0) return;
    updateItems(items => { items.splice(i, 1); return items; });
    setSelected(-1);
  };

  const placeNew = (key: string) => {
    const r = roomRef.current;
    if (!r) return;
    const spot = findFreeSpot(r.items, key, r.size);
    if (!spot) { flash("빈 자리가 없어요. 다른 가구를 옮기거나 보관해 주세요.", "err"); return; }
    updateItems(items => [...items, spot]);
    setSelected(r.items.length);
  };

  // ---------- 마우스/터치 ----------
  const toRoom = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * ROOM_W, y: ((e.clientY - rect.top) / rect.height) * ROOM_H };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = roomRef.current;
    if (!r || e.button > 0) return;
    const { x, y } = toRoom(e);
    const idx = hitItem(r.items, x, y, r.size);
    setSelected(idx);
    selectedRef.current = idx;
    if (idx < 0) { draw(); return; }
    const p = r.items[idx];
    let offX = 0, offY = 0;
    if (isWallPlacement(p)) offX = screenToWall(x, r.size).u - p.u;
    else { const f = screenToFloor(x, y, r.size); offX = f.x - p.x; offY = f.y - p.y; }
    dragRef.current = { index: idx, sx: e.clientX, sy: e.clientY, offX, offY, moved: false, ghost: null, ok: true };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current, r = roomRef.current;
    if (!d || !r) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    const { x, y } = toRoom(e);
    const p = r.items[d.index];
    const c = CATALOG_MAP[p.k];
    if (isWallPlacement(p)) {
      const sw = screenToWall(x, r.size);
      const w = c?.w ?? 1;
      const off = sw.wall === p.wall ? d.offX : w / 2;
      const u = Math.max(0, Math.min(Math.floor(r.size - w), Math.round(sw.u - off)));
      d.ghost = { ...p, wall: sw.wall, u }; // ...p: 문은 어느 방으로 가는지(to)도 같이 옮긴다
    } else {
      const f = screenToFloor(x, y, r.size);
      const fp = footprint(p);
      const nx = Math.max(0, Math.min(Math.floor(r.size - fp.w), Math.round(f.x - d.offX)));
      const ny = Math.max(0, Math.min(Math.floor(r.size - fp.d), Math.round(f.y - d.offY)));
      d.ghost = { ...p, x: nx, y: ny };
    }
    const next = moveItem(r.items, d.index, d.ghost, r.size); // 철창은 안에 있는 인형까지 같이
    d.ok = next.ok; d.items = next.items;
    draw();
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.moved && d.ghost) {
      if (d.ok) { const g = d.ghost, size = roomRef.current?.size; updateItems(items => moveItem(items, d.index, g, size).items); }
      else flash("그 자리엔 놓을 수 없어요.", "err");
    }
    draw();
  };

  // 키보드: R 회전 · Delete 보관 · Esc 선택 해제
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (visitOpenRef.current) return; // 놀러가기 창이 열려 있으면 뒤의 내 방은 건드리지 않는다
      if (selectedRef.current < 0) return;
      if (e.code === "KeyR") { e.preventDefault(); rotateSelected(); }
      else if (e.code === "Delete" || e.code === "Backspace") { e.preventDefault(); removeSelected(); }
      else if (e.code === "Escape") setSelected(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- 서버 ----------
  const buy = async (item: CatalogItem) => {
    if (pendingBuy !== item.key) {
      setPendingBuy(item.key);
      window.setTimeout(() => setPendingBuy(k => (k === item.key ? null : k)), 3000);
      return;
    }
    setPendingBuy(null); setBusy(true);
    try {
      const j = await post({ action: "buy", key: item.key });
      setData(d => (d ? { ...d, owned: j.owned, points: j.points } : d));
      flash(`${item.name}을(를) 샀어요! (-${priceOf(item)}P)`);
    } catch (e) {
      flash((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  /** 방 넓히기: 가로 · 세로 EXPAND_STEP칸 (EXPAND_PRICE 포인트). 배치 중이던 건 그대로 두고 크기만 바꾼다 (출구 발판만 새 앞쪽 끝 줄로) */
  const expand = async () => {
    const r = roomRef.current;
    if (!r || r.size >= ROOM_MAX_SIZE) return;
    const next = Math.min(r.size + EXPAND_STEP, ROOM_MAX_SIZE);
    if (!window.confirm(`방을 ${next} × ${next}칸으로 넓힐까요?\n${EXPAND_PRICE}P가 빠지고, 되돌릴 수 없어요.`)) return;
    setBusy(true);
    try {
      const j = await post({ action: "expand", roomIndex: curRef.current });
      const at = j.roomIndex as number;
      const grow = (x: RoomData): RoomData => ({ ...x, size: j.size, items: growRoomItems(x.items, x.size, j.size) });
      setRooms(list => (list ? list.map((x, i) => (i === at ? grow(x) : x)) : list));
      setSaved(s => JSON.stringify((JSON.parse(s) as RoomData[]).map((x, i) => (i === at ? grow(x) : x))));
      setData(d => (d ? { ...d, points: j.points } : d));
      window.dispatchEvent(new Event("profile-updated"));
      flash(`방이 ${j.size} × ${j.size}칸으로 넓어졌어요! (-${EXPAND_PRICE}P)`);
    } catch (e) {
      flash((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  /** 옆방 추가 (ROOM_ADD_PRICE 포인트). 서버가 메인 방 ↔ 새 방 문까지 달아서 방 목록을 통째로 돌려준다 */
  const addRoom = async () => {
    if (!rooms || rooms.length >= MAX_ROOMS) return;
    if (dirty) { flash("저장하지 않은 변경이 있어요. 먼저 저장해 주세요.", "err"); return; }
    if (!window.confirm(`옆방(방 ${rooms.length + 1})을 만들까요?\n${ROOM_ADD_PRICE}P가 빠지고, 되돌릴 수 없어요.\n메인 방과 새 방에 서로 오가는 문이 생겨요.`)) return;
    setBusy(true);
    try {
      const j = await post({ action: "addRoom" });
      setRooms(j.rooms); setSaved(JSON.stringify(j.rooms));
      setData(d => (d ? { ...d, points: j.points } : d));
      window.dispatchEvent(new Event("profile-updated"));
      flash(j.doorPlaced
        ? `${roomName(j.roomIndex)}이(가) 생겼어요! 문을 눌러 넘어가 보세요. (-${ROOM_ADD_PRICE}P)`
        : `${roomName(j.roomIndex)}이(가) 생겼어요! 메인 방 벽이 꽉 차서 문은 직접 달아 주세요. (-${ROOM_ADD_PRICE}P)`);
      setSelected(-1);
      setHouse(false);
      setCur(j.roomIndex); // 새 방으로 바로 이동
    } catch (e) {
      flash((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!rooms) return;
    setBusy(true);
    try {
      const j = await post({ action: "save", rooms });
      setRooms(j.rooms); setSaved(JSON.stringify(j.rooms));
      flash("방을 저장했어요.");
    } catch (e) {
      flash((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  const equip = async (kind: "frame" | "icon", key: string) => {
    setBusy(true);
    try {
      await post({ action: kind, key });
      setData(d => (d ? { ...d, owner: { ...d.owner, [kind]: key } } : d));
      window.dispatchEvent(new Event("profile-updated"));
      flash(kind === "frame" ? "프로필 테두리를 바꿨어요." : "프로필 아이콘을 바꿨어요.");
    } catch (e) {
      flash((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  // ---------- 화면 ----------
  if (loading) return null;
  if (!user) {
    return (
      <div className={`ui-card ${styles.guest}`}>
        <div className={styles.guestIcon}>🛋️</div>
        <h2>방꾸미기</h2>
        <p>로그인하면 내 방을 꾸밀 수 있어요.</p>
        <button className="btn-primary" onClick={() => openAuthModal("login")}>로그인</button>
      </div>
    );
  }
  if (error) return <div className={`ui-card ${styles.guest}`}><p>{error}</p></div>;
  if (!data || !rooms || !room) return <div className={styles.loading}>방을 불러오는 중…</div>;

  const owned = data.owned;
  const linked = data.points !== null;
  // 가구는 모든 방에 놓은 것을 합쳐서 센다 (서버도 합계로 검사)
  const placed = (key: string) => rooms.reduce((n, r) => n + r.items.filter(i => i.k === key).length, 0);
  const doorTargets = rooms.map((_, i) => i).filter(i => i !== cur && !room.items.some(p => isDoor(p) && p.to === i));
  const sel = selected >= 0 ? room.items[selected] : null;
  const selItem = sel ? CATALOG_MAP[sel.k] : null;

  const buyButton = (item: CatalogItem) => {
    const maxed = !canBuyMore(owned, item.key); // 가구는 무료 2개까지 합쳐서 MAX_COPIES개
    const price = priceOf(item);
    if (price === 0 || maxed) return null;
    const short = linked && (data.points ?? 0) < price;
    return (
      <button
        className={`${styles.buyBtn}${pendingBuy === item.key ? ` ${styles.confirm}` : ""}`}
        disabled={busy || !linked || short}
        title={!linked ? "클랜원 명단과 연동된 계정만 살 수 있어요" : short ? "포인트가 부족해요" : ""}
        onClick={() => buy(item)}
      >
        {pendingBuy === item.key ? `확인 (${price}P)` : `💰 ${price}P`}
      </button>
    );
  };

  return (
    <div className={styles.page}>
      <div className="ui-page-head">
        <div>
          <h2>🛋️ 방꾸미기</h2>
          <p>포인트로 가구와 프로필 아이콘 · 테두리를 사서 내 방을 꾸며 보세요. 프로필을 누르면 다른 사람에게 이 방이 보여요.</p>
        </div>
        <div className={styles.headRight}>
          <button className="btn-secondary" onClick={() => setShowVisit(true)}>🚪 놀러가기</button>
          <span className={styles.points}>{linked ? `💰 ${(data.points ?? 0).toLocaleString()}P` : "포인트 연동 안 됨"}</span>
          <button className="btn-secondary" disabled={!dirty || busy} onClick={() => { setRooms(JSON.parse(saved)); setSelected(-1); }}>되돌리기</button>
          <button className="btn-primary" disabled={!dirty || busy} onClick={save}>{dirty ? "저장" : "저장됨"}</button>
        </div>
      </div>

      {showVisit && <RoomVisitModal onClose={() => setShowVisit(false)} />}
      {FREE_FOR_NOW && <div className={styles.freeNotice}>🎁 지금은 테스트 기간이라 모든 가구 · 프로필이 무료예요. 마음껏 꾸며 보세요!</div>}
      {!FREE_FOR_NOW && !linked && (
        <div className={styles.notice}>클랜원 명단과 연동되지 않은 계정이라 포인트로 살 수 없어요. 기본 가구로 꾸미는 건 가능해요. (연동은 운영진에게 요청)</div>
      )}

      <div className={styles.layout}>
        <div className={styles.stageCol}>
          <div className={styles.roomTabs}>
            {rooms.length > 1 && (
              <button className={house ? styles.roomTabOn : ""} onClick={showHouse}>🏘️ 전체보기</button>
            )}
            {rooms.map((r, i) => (
              <button key={i} className={i === cur && !house ? styles.roomTabOn : ""} onClick={() => goRoom(i)}>
                {i === 0 ? "🏠" : "🚪"} {roomName(i)} <small>{r.size}×{r.size}</small>
              </button>
            ))}
            {rooms.length < MAX_ROOMS && (
              <button
                className={styles.roomTabAdd}
                disabled={busy || !linked || (data.points ?? 0) < ROOM_ADD_PRICE}
                title={!linked ? "클랜원 명단과 연동된 계정만 만들 수 있어요" : (data.points ?? 0) < ROOM_ADD_PRICE ? "포인트가 부족해요" : dirty ? "먼저 저장해 주세요" : ""}
                onClick={addRoom}
              >
                ➕ 옆방 추가 · 💰 {ROOM_ADD_PRICE}P
              </button>
            )}
          </div>
          <div className={styles.stage}>
            {house && <HouseView rooms={rooms} onEnter={goRoom} className={`${styles.canvas}${fading ? ` ${styles.canvasFade}` : ""}`} />}
            <canvas
              style={house ? { display: "none" } : undefined}
              ref={canvasRef}
              className={`${styles.canvas}${fading ? ` ${styles.canvasFade}` : ""}`}
              onDoubleClick={() => { const p = sel; if (p && isDoor(p)) goRoom(p.to); }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onContextMenu={e => e.preventDefault()}
            />
            {sel && selItem && (
              <div className={styles.toolbar}>
                <b>{isDoor(sel) ? `${roomName(sel.to)}(으)로 가는 ${sel.k === "exitmat" ? "출구 발판" : "문"}` : selItem.name}</b>
                {isDoor(sel) && <button onClick={() => goRoom(sel.to)}>🚪 {roomName(sel.to)}(으)로 들어가기</button>}
                {!isWallPlacement(sel) && !isDoor(sel) && <button onClick={rotateSelected}>↻ 회전 <kbd>R</kbd></button>}
                <button onClick={removeSelected}>📦 보관 <kbd>Del</kbd></button>
                <button onClick={() => setSelected(-1)} aria-label="선택 해제">✕</button>
              </div>
            )}
            {msg && <div className={`${styles.toast} ${msg.kind === "err" ? styles.toastErr : ""}`}>{msg.text}</div>}
          </div>
          {!house && <div className={styles.expandBar}>
            <span>📐 {rooms.length > 1 ? `${roomName(cur)} 크기` : "방 크기"} <b>{room.size} × {room.size}</b></span>
            {room.size < ROOM_MAX_SIZE ? (
              <button
                className="btn-secondary"
                disabled={busy || !linked || (data.points ?? 0) < EXPAND_PRICE}
                title={!linked ? "클랜원 명단과 연동된 계정만 넓힐 수 있어요" : (data.points ?? 0) < EXPAND_PRICE ? "포인트가 부족해요" : ""}
                onClick={expand}
              >
                방 넓히기 → {Math.min(room.size + EXPAND_STEP, ROOM_MAX_SIZE)} × {Math.min(room.size + EXPAND_STEP, ROOM_MAX_SIZE)} · 💰 {EXPAND_PRICE}P
              </button>
            ) : (
              <span className={styles.expandMax}>최대 크기예요</span>
            )}
          </div>}
          <p className={styles.hint}>{house ? "방을 누르면 들어가서 꾸밀 수 있어요 · 방 사이 벽은 낮게 보여줘서, 그 벽의 장식은 방에 들어가야 보여요" : <>가구를 눌러 선택 · 끌어서 옮기기 · R 로 4방향 회전 · 벽 장식은 벽을 따라 옮겨져요 · 러그 위엔 가구를 올릴 수 있어요{rooms.length > 1 ? " · 문 · 출구 발판을 더블클릭하면 그 방으로 넘어가요 (출구 발판은 앞쪽 바닥 끝 칸에만)" : ""}</>}</p>
          <div className={`ui-card ${styles.social}`}>
            <RoomSocial ownerId={data.owner.userId} ownerName={data.owner.nickname} />
          </div>
        </div>

        <aside className={`ui-card ${styles.panel}`}>
          <div className={styles.tabs}>
            <button className={tab === "furniture" ? styles.on : ""} onClick={() => setTab("furniture")}>가구</button>
            <button className={tab === "dolls" ? styles.on : ""} onClick={() => setTab("dolls")}>인형</button>
            <button className={tab === "surface" ? styles.on : ""} onClick={() => setTab("surface")}>벽지 · 바닥</button>
            <button className={tab === "profile" ? styles.on : ""} onClick={() => setTab("profile")}>프로필</button>
          </div>

          {tab === "furniture" && (
            <div className={styles.grid}>
              {doorTargets.flatMap(to => [
                <div key={`door${to}`} className={styles.card}>
                  <Thumb item={DOOR_ITEM} />
                  <div className={styles.cardName}>{roomName(to)}(으)로 가는 문</div>
                  <div className={styles.cardMeta}>뒤쪽 벽에 · 무료</div>
                  <div className={styles.cardBtns}>
                    <button className={styles.placeBtn} onClick={() => placeDoor(to)}>달기</button>
                  </div>
                </div>,
                <div key={`exit${to}`} className={styles.card}>
                  <Thumb item={EXIT_ITEM} />
                  <div className={styles.cardName}>{roomName(to)}(으)로 가는 출구 발판</div>
                  <div className={styles.cardMeta}>앞쪽 바닥 끝에 · 무료</div>
                  <div className={styles.cardBtns}>
                    <button className={styles.placeBtn} onClick={() => placeExit(to)}>놓기</button>
                  </div>
                </div>,
              ])}
              {FURNITURE.filter(item => !item.exclusive || availableCount(owned, item.key) > 0).map(item => {
                const avail = availableCount(owned, item.key);
                const left = avail - placed(item.key);
                if (item.gacha || item.exclusive) {
                  // 가챠 가구: 가챠샵에서 뽑은 만큼만. 아직 없으면 어디서 얻는지 알려 준다
                  return (
                    <div key={item.key} className={styles.card}>
                      <Thumb item={item} />
                      <div className={styles.cardName}>{item.name}</div>
                      <div className={styles.cardMeta}>{item.exclusive ? `🔒 ${item.exclusive} 전용` : "🎰 가챠"} · {avail > 0 ? `가진 ${avail} · 남음 ${left}` : "가챠샵에서 뽑을 수 있어요"}</div>
                      <div className={styles.cardBtns}>
                        {left > 0 && <button className={styles.placeBtn} onClick={() => placeNew(item.key)}>놓기</button>}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={item.key} className={styles.card}>
                    <Thumb item={item} />
                    <div className={styles.cardName}>{item.name}</div>
                    <div className={styles.cardMeta}>{FREE_FOR_NOW ? `무료 · 남음 ${left}` : `무료 ${FREE_FURNITURE_COPIES}${avail > FREE_FURNITURE_COPIES ? ` + 구매 ${avail - FREE_FURNITURE_COPIES}` : ""} · 남음 ${left}`}</div>
                    <div className={styles.cardBtns}>
                      {left > 0 && <button className={styles.placeBtn} onClick={() => placeNew(item.key)}>놓기</button>}
                      {buyButton(item)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "dolls" && (
            <div className={styles.grid}>
              {DOLLS.map(item => {
                // 인형: 인형 뽑기에서 뽑거나 포인트로 산 만큼만 놓을 수 있다 (무료 개수 없음)
                const avail = availableCount(owned, item.key);
                const left = avail - placed(item.key);
                return (
                  <div key={item.key} className={styles.card}>
                    <Thumb item={item} />
                    <div className={styles.cardName}>{item.name}</div>
                    <div className={styles.cardMeta}>{avail > 0 ? `가진 ${avail} · 남음 ${left}` : `인형 뽑기 또는 ${priceOf(item)}P`}</div>
                    <div className={styles.cardBtns}>
                      {left > 0 && <button className={styles.placeBtn} onClick={() => placeNew(item.key)}>놓기</button>}
                      {buyButton(item)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "surface" && (
            <div className={styles.grid}>
              {SURFACES.map(item => {
                const have = availableCount(owned, item.key) > 0;
                const active = room.wallpaper === item.key || room.flooring === item.key;
                return (
                  <div key={item.key} className={`${styles.card}${active ? ` ${styles.active}` : ""}`}>
                    <Thumb item={item} />
                    <div className={styles.cardName}>{item.name}</div>
                    <div className={styles.cardMeta}>{item.cat === "wallpaper" ? "벽지" : "바닥"}{!have && ` · ${priceOf(item)}P`}</div>
                    <div className={styles.cardBtns}>
                      {have && !active && (
                        <button className={styles.placeBtn} onClick={() => setRoom(r => ({ ...r, [item.cat === "wallpaper" ? "wallpaper" : "flooring"]: item.key }))}>적용</button>
                      )}
                      {active && <span className={styles.using}>사용 중</span>}
                      {buyButton(item)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "profile" && (
            <div className={styles.scroll}>
              <div className={styles.profilePreview}>
                <ProfileAvatar userId={data.owner.userId} nickname={data.owner.nickname} size={64} frame={data.owner.frame} icon={data.owner.icon} />
                <div><b>{data.owner.nickname}</b><span>지금 내 프로필</span></div>
              </div>
              {([["아이콘", ICONS, "icon"], ["테두리", FRAMES, "frame"]] as const).map(([title, list, kind]) => (
                <section key={kind}>
                  <h4 className={styles.sectionTitle}>{title}</h4>
                  <div className={styles.grid}>
                    {list.map(item => {
                      const have = availableCount(owned, item.key) > 0;
                      const active = data.owner[kind] === item.key;
                      return (
                        <div key={item.key} className={`${styles.card}${active ? ` ${styles.active}` : ""}`}>
                          <div className={styles.framePreview}>
                            <ProfileAvatar
                              userId={data.owner.userId} nickname={data.owner.nickname} size={52}
                              frame={kind === "frame" ? item.key : data.owner.frame}
                              icon={kind === "icon" ? item.key : data.owner.icon}
                            />
                          </div>
                          <div className={styles.cardName}>{item.name}</div>
                          <div className={styles.cardMeta}>{FREE_FOR_NOW ? "무료" : item.price === 0 ? "기본" : have ? "보유" : `${item.price}P`}</div>
                          <div className={styles.cardBtns}>
                            {have && !active && <button className={styles.placeBtn} disabled={busy} onClick={() => equip(kind, item.key)}>착용</button>}
                            {active && <span className={styles.using}>착용 중</span>}
                            {buyButton(item)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
