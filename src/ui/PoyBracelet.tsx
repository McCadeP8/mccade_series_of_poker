/**
 * The Player of the Year bracelet: a heavy gold band with the winner's name
 * engraved on its back, and on the front a medallion: a ring of diamonds, a
 * blue enamel face with "Player of the Year" around it, a gold star and the
 * year. A shine passes over it now and then and the diamonds twinkle (both off
 * for reduced motion). Drawn in SVG, so it's sharp at any size.
 *
 * `event` is an event's bracelet, the same family but plainer: a gold face
 * with the event's number, twelve small stones, no star and no blue enamel. So
 * the Player of the Year's is plainly the grander of the two.
 */
import { useId } from "react";

export function PoyBracelet({ year, name, size = 260, title, event }: { year: number; name?: string; size?: number; title?: string; event?: number }) {
  const poy = event === undefined;
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (s: string) => `poyb-${raw}-${s}`;
  const url = (s: string) => `url(#${id(s)})`;
  const cx = 150;
  const cy = 150;
  // The diamonds around the medallion, and the sunburst on its face.
  const stoneCount = poy ? 20 : 12;
  const stones = Array.from({ length: stoneCount }, (_, i) => {
    const a = (i / stoneCount) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + Math.cos(a) * 63, y: cy + Math.sin(a) * 63, i };
  });
  const rays = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);
  const sparkles = [
    { x: 92, y: 98, s: 1, d: 0 },
    { x: 214, y: 112, s: 0.8, d: 1.1 },
    { x: 196, y: 205, s: 1.2, d: 2.3 },
    { x: 104, y: 196, s: 0.7, d: 1.7 },
    { x: 268, y: 92, s: 0.9, d: 0.6 },
  ];
  const engraved = (name ?? "").toUpperCase();
  return (
    <svg className="poy-bracelet" viewBox="0 0 300 250" width={size} height={(size * 250) / 300} role="img" aria-label={title ?? `${poy ? `${year} Player of the Year` : `${year} event #${event}`} bracelet${name ? `, ${name}` : ""}`}>
      <defs>
        <linearGradient id={id("band")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff4b8" />
          <stop offset="0.35" stopColor="#f0c04a" />
          <stop offset="0.7" stopColor="#b9821c" />
          <stop offset="1" stopColor="#6e4a08" />
        </linearGradient>
        <linearGradient id={id("bandBack")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#c9952a" />
          <stop offset="1" stopColor="#5a3c06" />
        </linearGradient>
        <radialGradient id={id("rim")} cx="0.38" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#fffbe0" />
          <stop offset="0.35" stopColor="#f6cf5c" />
          <stop offset="0.75" stopColor="#b47c16" />
          <stop offset="1" stopColor="#6a4606" />
        </radialGradient>
        <radialGradient id={id("face")} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor={poy ? "#2c4fa8" : "#fff0b0"} />
          <stop offset="0.6" stopColor={poy ? "#14286a" : "#e2ad38"} />
          <stop offset="1" stopColor={poy ? "#070f2e" : "#9a6a12"} />
        </radialGradient>
        <radialGradient id={id("stone")} cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#dff1ff" />
          <stop offset="1" stopColor="#7fa6c8" />
        </radialGradient>
        <linearGradient id={id("star")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6c4" />
          <stop offset="0.5" stopColor="#f2c14e" />
          <stop offset="1" stopColor="#a8720f" />
        </linearGradient>
        <linearGradient id={id("shine")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.65" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={id("medal")}>
          <circle cx={cx} cy={cy} r="72" />
        </clipPath>
        <path id={id("arc")} d="M 38 104 A 112 41 0 0 1 262 104" />
        <path id={id("ring")} d={`M ${cx - 41} ${cy} A 41 41 0 1 1 ${cx + 41} ${cy}`} />
        <path id={id("ringLow")} d={`M ${cx - 44} ${cy} A 44 44 0 0 0 ${cx + 44} ${cy}`} />
        <filter id={id("glow")} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* The band: the back half (with the name engraved), then the medallion in front. */}
      <ellipse cx={cx} cy="104" rx="118" ry="46" fill="none" stroke={url("bandBack")} strokeWidth="24" />
      <ellipse cx={cx} cy="104" rx="118" ry="46" fill="none" stroke="#000" strokeOpacity="0.25" strokeWidth="24" strokeDasharray="13 3" />
      <ellipse cx={cx} cy="104" rx="118" ry="46" fill="none" stroke={url("band")} strokeWidth="16" />
      <ellipse cx={cx} cy="104" rx="118" ry="46" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="2" transform="translate(0 -6)" />
      {engraved && (
        <text className="poy-bracelet-engraving" fontSize="10" fontWeight="800" letterSpacing="2.5" fill="#4a3000" fillOpacity="0.8" textAnchor="middle">
          <textPath href={`#${id("arc")}`} startOffset="50%">
            {engraved}
          </textPath>
        </text>
      )}

      <g filter={url("glow")}>
        <circle cx={cx} cy={cy} r="72" fill={url("rim")} stroke="#5a3a04" strokeWidth="1.5" />
      </g>
      {stones.map((s) => (
        <g key={s.i}>
          <circle cx={s.x} cy={s.y} r="5.2" fill="#8a5c0c" />
          <circle className="poy-bracelet-stone" cx={s.x} cy={s.y} r={poy ? 4.2 : 3.2} fill={url("stone")} style={{ animationDelay: `${(s.i % 5) * 0.45}s` }} />
        </g>
      ))}
      <circle cx={cx} cy={cy} r="56" fill="#c58f22" stroke="#6a4606" strokeWidth="1.5" />
      <circle cx={cx} cy={cy} r="51" fill={url("face")} />
      {rays.map((a, i) => (
        <line key={i} x1={cx} y1={cy} x2={cx + Math.cos(a) * 51} y2={cy + Math.sin(a) * 51} stroke={poy ? "#9fb8ff" : "#fff6d0"} strokeOpacity={poy ? 0.12 : 0.25} strokeWidth="1.5" />
      ))}
      <text fontSize={poy ? 9 : 7.5} fontWeight="900" letterSpacing={poy ? 1.6 : 1.1} fill={poy ? "#f6d27a" : "#4a3000"} textAnchor="middle">
        <textPath href={`#${id("ring")}`} startOffset="50%">
          {poy ? "PLAYER OF THE YEAR" : "MCCADE'S SERIES OF POKER"}
        </textPath>
      </text>
      <text fontSize="7" fontWeight="800" letterSpacing="2" fill={poy ? "#f6d27a" : "#4a3000"} fillOpacity="0.75" textAnchor="middle">
        <textPath href={`#${id("ringLow")}`} startOffset="50%">
          ♠ ♥ ♦ ♣
        </textPath>
      </text>
      {!poy && (
        <text x={cx} y={cy + 4} fontSize="26" fontWeight="900" fill="#3a2600" textAnchor="middle">
          {event > 0 ? `#${event}` : "♠"}
        </text>
      )}
      {poy && <polygon
        points={Array.from({ length: 10 }, (_, i) => {
          const r = i % 2 ? 7.5 : 18;
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          return `${cx + Math.cos(a) * r},${cy - 8 + Math.sin(a) * r}`;
        }).join(" ")}
        fill={url("star")}
        stroke="#7a5208"
        strokeWidth="0.8"
      />}
      <text x={cx} y={cy + (poy ? 26 : 24)} fontSize={poy ? 16 : 12} fontWeight="900" fill={poy ? "#ffe08a" : "#3a2600"} textAnchor="middle" letterSpacing="1">
        {year}
      </text>

      {/* The shine across the medallion. */}
      <g clipPath={url("medal")}>
        <rect className="poy-bracelet-shine" x={cx - 140} y={cy - 80} width="60" height="160" fill={url("shine")} transform={`rotate(20 ${cx} ${cy})`} />
      </g>
      {sparkles.map((p, i) => (
        <path
          key={i}
          className="poy-bracelet-sparkle"
          d="M0,-9 L2,-2 L9,0 L2,2 L0,9 L-2,2 L-9,0 L-2,-2 Z"
          fill="#fff"
          transform={`translate(${p.x} ${p.y}) scale(${p.s})`}
          style={{ animationDelay: `${p.d}s` }}
        />
      ))}
    </svg>
  );
}
