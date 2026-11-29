import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

// 選択中の項目の位置と大きさに合わせて、背面のハイライトを動かす。
// 最初の 1 回は位置合わせだけにして、項目を切り替えたときだけ動きを付ける。
export function useSlidingIndicator<T extends HTMLElement>(current: string) {
  const containerRef = useRef<T>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const measure = () => {
      const selected = container.querySelector<HTMLElement>('[aria-current="page"]');
      if (selected === null) {
        setStyle({ opacity: 0 });
        return;
      }
      setStyle({
        opacity: 1,
        width: selected.offsetWidth,
        height: selected.offsetHeight,
        transform: `translate(${selected.offsetLeft}px, ${selected.offsetTop}px)`,
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(container);
    return () => observer?.disconnect();
  }, [current]);

  // 位置合わせが一度済んでから動きを有効にする。
  useLayoutEffect(() => {
    if (style.opacity === 1 && !animate) {
      const id = requestAnimationFrame(() => setAnimate(true));
      return () => cancelAnimationFrame(id);
    }
  }, [style.opacity, animate]);

  return { containerRef, style, animate };
}
