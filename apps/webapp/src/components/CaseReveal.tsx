/**
 * Case-opening animation.
 *
 * Design intent: the moment of opening the case is THE one piece of motion
 * in the whole app. Everything else stays quiet (per our design guide).
 *
 * Mechanic: the server already told us WHAT was won before this component
 * mounts. We render a horizontal strip of possible prizes, scroll it so the
 * winning tile lands under the center marker, with spring easing. Haptic
 * tick on every tile that passes the marker; `notify("success")` on stop.
 *
 * If the user closes the app mid-animation, state is preserved on the server
 * (the round id is already stored); next open restores the result instantly.
 */
import { useEffect, useRef } from "react";
import { motion, useAnimate } from "framer-motion";
import { haptic } from "../lib/telegram";

type Tile = { label: string; emphasis?: boolean };

type Props = {
  tiles: Tile[];          // the strip of possible outcomes to show
  winningIndex: number;   // which tile should land under the marker
  onDone: () => void;
};

const TILE_W = 96; // px — match CSS

export function CaseReveal({ tiles, winningIndex, onDone }: Props) {
  const [scope, animate] = useAnimate();
  const lastTick = useRef<number>(-1);

  useEffect(() => {
    const target = -(winningIndex * TILE_W);
    // Add a wind-up: scroll past the target and settle back with spring.
    const windUp = target - TILE_W * 3;

    (async () => {
      await animate(
        scope.current,
        { x: windUp },
        { duration: 2.4, ease: [0.22, 1, 0.36, 1] },
      );
      // Spring settle
      await animate(
        scope.current,
        { x: target },
        { type: "spring", stiffness: 70, damping: 14, mass: 1.1 },
      );
      haptic.notify("success");
      onDone();
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // During motion, tick haptic each time a new tile crosses the center.
  useEffect(() => {
    const el = scope.current as HTMLDivElement | null;
    if (!el) return;
    let raf = 0;
    const loop = () => {
      const rect = el.getBoundingClientRect();
      const containerCenter = window.innerWidth / 2;
      const offset = containerCenter - rect.left;
      const idx = Math.floor(offset / TILE_W);
      if (idx !== lastTick.current && idx >= 0 && idx < tiles.length) {
        lastTick.current = idx;
        haptic.selection();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="case-reveal">
      <div className="case-reveal__marker" aria-hidden />
      <motion.div ref={scope} className="case-reveal__strip" style={{ x: 0 }}>
        {tiles.map((t, i) => (
          <div key={i} className={`case-reveal__tile${t.emphasis ? " is-rare" : ""}`}>
            <span>{t.label}</span>
          </div>
        ))}
      </motion.div>
    </div>
  );
}
