"use client";

// =============================================================
// 화투 한 장 (고스톱 · 섯다 공용). id가 null이면 뒷면.
// 크기는 부모가 --cw(카드 폭) CSS 변수로 정한다. 비율은 화투 그대로 (180 × 277).
// =============================================================

import { card, cardImg } from "@/lib/hwatuCards";
import styles from "./Hwatu.module.css";

type Props = {
  id: number | null;
  onClick?: () => void;
  disabled?: boolean;
  glow?: boolean; // 낼 수 있는 패 · 방금 먹은 패 강조
  dim?: boolean;
  lift?: boolean; // 손패에서 살짝 올라온 상태
  className?: string;
  title?: string;
  track?: boolean; // 고스톱: 움직임 애니메이션용으로 data-cid 를 붙인다
};

export default function HwatuCard({ id, onClick, disabled, glow, dim, lift, className = "", title, track }: Props) {
  const cls = `${styles.card} ${id === null ? styles.back : ""} ${glow ? styles.glow : ""} ${dim ? styles.dim : ""} ${lift ? styles.lift : ""} ${className}`;
  const label = title ?? (id === null ? "뒷면" : card(id).name);
  const cid = track && id !== null ? { "data-cid": id } : {};
  const face = id === null ? null : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={cardImg(id)} alt="" draggable={false} />
  );
  if (onClick) {
    return (
      <button type="button" className={`${cls} ${styles.btn}`} onClick={onClick} disabled={disabled} aria-label={label} title={label} {...cid}>
        {face}
      </button>
    );
  }
  return <span className={cls} role="img" aria-label={label} title={label} {...cid}>{face}</span>;
}
