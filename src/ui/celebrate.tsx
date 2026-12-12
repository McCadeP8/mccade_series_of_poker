/**
 * The celebrations, from good to the best there is: confetti (gold for a win,
 * green notes and chips for the money), fireworks for the Player of the Year,
 * and numbers that count up. One canvas each, drawn with requestAnimationFrame
 * and gone when done; nothing at all with reduced motion.
 */
import { useEffect, useRef, useState } from "react";

export const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export type ConfettiKind = "gold" | "money" | "chips" | "poy";

const PALETTES: Record<ConfettiKind, readonly string[]> = {
  gold: ["#f2c14e", "#ffe08a", "#fff6d0", "#d9a521", "#ffffff", "#6fa6ee"],
  money: ["#5fd38a", "#2fa864", "#b8f5cc", "#f2c14e"],
  chips: ["#e04848", "#3f86e0", "#1f1f1f", "#f2f2f2", "#2fa864", "#6a3fbf"],
  poy: ["#f2c14e", "#ffe08a", "#ffffff", "#9fd0ff", "#c9a7ff", "#ff9fd4", "#7fe5ee"],
};

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  color: string;
  shape: "rect" | "chip" | "note" | "star";
  wobble: number;
}

/**
 * Confetti over its parent (position it absolutely). `bursts`: how many waves,
 * `every` ms apart; each wave is `count` pieces from the top (or `from`
 * "cannons", shot up from the bottom corners).
 */
export function Confetti({ kind = "gold", count = 140, bursts = 1, every = 900, from = "top", duration = 6000 }: { kind?: ConfettiKind; count?: number; bursts?: number; every?: number; from?: "top" | "cannons"; duration?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || reducedMotion()) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    };
    size();
    const palette = PALETTES[kind];
    const pieces: Piece[] = [];
    const W = () => canvas.width;
    const H = () => canvas.height;
    const wave = () => {
      for (let i = 0; i < count; i++) {
        const shape: Piece["shape"] = kind === "chips" ? "chip" : kind === "money" ? (Math.random() < 0.45 ? "note" : Math.random() < 0.5 ? "chip" : "rect") : kind === "poy" && Math.random() < 0.18 ? "star" : "rect";
        const left = Math.random() < 0.5;
        const p: Piece =
          from === "cannons"
            ? {
                x: left ? 0 : W(),
                y: H(),
                vx: (left ? 1 : -1) * (4 + Math.random() * 7) * dpr,
                vy: -(12 + Math.random() * 10) * dpr,
                rot: Math.random() * 6.28,
                vr: (Math.random() - 0.5) * 0.3,
                w: (6 + Math.random() * 6) * dpr,
                h: (10 + Math.random() * 8) * dpr,
                color: palette[Math.floor(Math.random() * palette.length)]!,
                shape,
                wobble: Math.random() * 6.28,
              }
            : {
                x: Math.random() * W(),
                y: -Math.random() * H() * 0.4,
                vx: (Math.random() - 0.5) * 3 * dpr,
                vy: (1.5 + Math.random() * 3) * dpr,
                rot: Math.random() * 6.28,
                vr: (Math.random() - 0.5) * 0.25,
                w: (6 + Math.random() * 6) * dpr,
                h: (10 + Math.random() * 8) * dpr,
                color: palette[Math.floor(Math.random() * palette.length)]!,
                shape,
                wobble: Math.random() * 6.28,
              };
        if (shape === "chip") p.w = p.h = (12 + Math.random() * 6) * dpr;
        if (shape === "note") {
          p.w = (26 + Math.random() * 8) * dpr;
          p.h = p.w * 0.45;
        }
        pieces.push(p);
      }
    };
    const timers = Array.from({ length: bursts }, (_, i) => window.setTimeout(wave, i * every));
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = now - start;
      g.clearRect(0, 0, W(), H());
      const fade = t > duration - 1200 ? Math.max(0, (duration - t) / 1200) : 1;
      g.globalAlpha = fade;
      for (const p of pieces) {
        p.vy += (from === "cannons" ? 0.28 : 0.05) * dpr;
        p.vx *= 0.99;
        if (p.vy > 4 * dpr) p.vy *= 0.97;
        p.wobble += 0.08;
        p.x += p.vx + Math.sin(p.wobble) * 0.6 * dpr;
        p.y += p.vy;
        p.rot += p.vr;
        if (p.y > H() + 40) continue;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.color;
        if (p.shape === "chip") {
          // A poker chip, seen turning: an ellipse with edge spots.
          const squash = Math.abs(Math.cos(p.wobble));
          g.scale(1, 0.25 + squash * 0.75);
          g.beginPath();
          g.arc(0, 0, p.w / 2, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "#fff";
          g.lineWidth = p.w * 0.14;
          g.setLineDash([p.w * 0.22, p.w * 0.22]);
          g.beginPath();
          g.arc(0, 0, p.w * 0.36, 0, Math.PI * 2);
          g.stroke();
        } else if (p.shape === "note") {
          g.scale(1, 0.3 + Math.abs(Math.cos(p.wobble)) * 0.7);
          g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          g.strokeStyle = "rgba(0,60,20,0.5)";
          g.lineWidth = dpr;
          g.strokeRect(-p.w / 2 + 2 * dpr, -p.h / 2 + 2 * dpr, p.w - 4 * dpr, p.h - 4 * dpr);
          g.fillStyle = "rgba(0,60,20,0.55)";
          g.beginPath();
          g.arc(0, 0, p.h * 0.28, 0, Math.PI * 2);
          g.fill();
        } else if (p.shape === "star") {
          g.beginPath();
          for (let k = 0; k < 10; k++) {
            const r = k % 2 ? p.w * 0.35 : p.w * 0.8;
            const a = (k / 10) * Math.PI * 2;
            g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          g.closePath();
          g.fill();
        } else {
          g.scale(1, Math.cos(p.wobble));
          g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        g.restore();
      }
      if (t < duration) frame = requestAnimationFrame(draw);
      else g.clearRect(0, 0, W(), H());
    };
    frame = requestAnimationFrame(draw);
    window.addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", size);
    };
  }, [kind, count, bursts, every, from, duration]);
  return <canvas ref={ref} className="celebrate-canvas" aria-hidden="true" />;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/** Fireworks over its parent: shells rise and burst in gold and colour, `shells` of them over `duration` ms. */
export function Fireworks({ shells = 10, duration = 7000 }: { shells?: number; duration?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || reducedMotion()) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    const W = canvas.width;
    const H = canvas.height;
    const colors = ["#f2c14e", "#ffe08a", "#ffffff", "#9fd0ff", "#ff9fd4", "#7fe5ee", "#c9a7ff"];
    const rockets: { x: number; y: number; vy: number; top: number; color: string }[] = [];
    const sparks: Spark[] = [];
    const timers = Array.from({ length: shells }, (_, i) =>
      window.setTimeout(
        () => rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -(9 + Math.random() * 4) * dpr, top: H * (0.15 + Math.random() * 0.3), color: colors[Math.floor(Math.random() * colors.length)]! }),
        (i * (duration - 2500)) / Math.max(1, shells - 1) + Math.random() * 200,
      ),
    );
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      // Trails: fade what's there rather than clearing.
      g.globalCompositeOperation = "destination-out";
      g.fillStyle = "rgba(0,0,0,0.22)";
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "lighter";
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]!;
        r.y += r.vy;
        r.vy *= 0.985;
        g.fillStyle = "#fff6d0";
        g.fillRect(r.x - dpr, r.y, 2 * dpr, 6 * dpr);
        if (r.y <= r.top || r.vy > -2) {
          rockets.splice(i, 1);
          const n = 70 + Math.floor(Math.random() * 40);
          const second = colors[Math.floor(Math.random() * colors.length)]!;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2;
            const sp = (2 + Math.random() * 3.5) * dpr;
            sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color: k % 3 ? r.color : second });
          }
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]!;
        s.vy += 0.045 * dpr;
        s.vx *= 0.985;
        s.vy *= 0.985;
        s.x += s.vx;
        s.y += s.vy;
        s.life -= 0.012;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        g.globalAlpha = Math.min(1, s.life * 1.4);
        g.fillStyle = s.color;
        g.beginPath();
        g.arc(s.x, s.y, 1.6 * dpr, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      if (now - start < duration || sparks.length || rockets.length) frame = requestAnimationFrame(draw);
      else g.clearRect(0, 0, W, H);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [shells, duration]);
  return <canvas ref={ref} className="celebrate-canvas" aria-hidden="true" />;
}

/** A number counting up to `to` over `ms` once `run` is true (at once with reduced motion). */
export function useCountUp(to: number, run = true, ms = 1400): number {
  const [value, setValue] = useState(() => (reducedMotion() ? to : 0));
  useEffect(() => {
    if (!run) return;
    if (reducedMotion()) {
      setValue(to);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      // Fast, then settling: ease out.
      setValue(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, run, ms]);
  return value;
}

/** A number counting up, as text. */
export function CountUp({ value, format, ms = 1400 }: { value: number; format: (n: number) => string; ms?: number }) {
  const shown = useCountUp(value, true, ms);
  return <>{format(shown >= value ? value : shown)}</>;
}
