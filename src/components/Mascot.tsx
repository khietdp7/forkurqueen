/** Original mascot: a knight wearing a crown that is not quite its own. */
export function Mascot({ size = 40, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        d="M19 57c0-9 6-13 7.500-20.500-3.600 2.700-7.600 3.300-10.300 5.700-1.700 1.500-4.200 1.800-5.900.3-2.300-2-2.600-4.700-1.300-7.300C12.500 28.500 16 21 23.500 17l1-6 6.500 4.300C44.500 15.500 54 26 54 41c0 6.500-1.200 11-2.800 16z"
        fill="var(--violet, #8965f6)"
      />
      <path
        d="M31 15.300C44.500 15.500 54 26 54 41c0 6.500-1.200 11-2.800 16H43c2.500-6 3.800-11 3.300-17.500C45.600 29 40 20 31 15.300z"
        fill="#5a38c4"
      />
      <path
        d="M24.500 25.600c1.500-1.500 4.300-1.500 5.600.3"
        stroke="#1b1330"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="27.300" cy="27.600" r="1.900" fill="#1b1330" />
      <path
        d="M11.500 38.200c2.300.7 4.500.2 6.300-1.300"
        stroke="#1b1330"
        strokeWidth="1.800"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M17 57h36.500a2 2 0 0 1 2 2v2H15v-2a2 2 0 0 1 2-2z" fill="#5a38c4" />
      <g transform="rotate(17 36 12)">
        <path
          d="M25 14.500 23.300 4l6 4.600L35 1.500l5.700 7.100 6-4.600L45 14.500z"
          fill="var(--gold, #f5c451)"
        />
        <path d="M25 14.500h20v3H25z" fill="#c9962c" />
        <circle cx="35" cy="11" r="1.600" fill="#ef7278" />
      </g>
    </svg>
  );
}

/** Deterministic abstract portrait for generated opponents. */
export function Avatar({ seed, name }: { seed: number; name: string }) {
  const hue = (seed * 47) % 360;
  const shape = seed % 4;
  const tilt = ((seed >> 3) % 40) - 20;
  return (
    <svg className="avatar" viewBox="0 0 32 32" role="img" aria-label={`Portrait of ${name}`}>
      <rect width="32" height="32" fill={`hsl(${hue} 34% 30%)`} />
      <path d="M4 32c0-8 5-12 12-12s12 4 12 12z" fill={`hsl(${(hue + 200) % 360} 40% 62%)`} />
      <circle cx="16" cy="14" r="7" fill={`hsl(${(hue + 28) % 360} 45% 78%)`} />
      <g transform={`rotate(${tilt} 16 9)`} fill={`hsl(${(hue + 200) % 360} 45% 42%)`}>
        {shape === 0 && <path d="M8 11c0-7 16-7 16 0-4-3-12-3-16 0z" />}
        {shape === 1 && <path d="M9 9h14l-2-5-3 3-2-4-2 4-3-3z" />}
        {shape === 2 && <path d="M7 10h18v-2h-4V3H11v5H7z" />}
        {shape === 3 && <path d="M9 10C7 3 25 3 23 10l-3-3-4 2-4-2z" />}
      </g>
      <circle cx="13.500" cy="14.500" r="1" fill="#1b1827" />
      <circle cx="18.500" cy="14.500" r="1" fill="#1b1827" />
    </svg>
  );
}
