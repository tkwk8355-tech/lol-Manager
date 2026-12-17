"use client";

import { useEffect, useState } from "react";
import { subscribeSprites } from "./roomRender";

/** 가구 PNG가 불러와질 때마다 1씩 커지는 숫자. 그리는 useEffect 의존성에 넣으면 PNG가 오면 다시 그린다 */
export const useSpritesVersion = () => {
  const [version, setVersion] = useState(0);
  useEffect(() => subscribeSprites(() => setVersion(v => v + 1)), []);
  return version;
};
