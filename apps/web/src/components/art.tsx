// Drawn for CLIMACT: the reed hall of the southern marshes (mudhif), seen along its arches, and a mark made from one arch.

const gate = (centre: number, base: number, half: number, height: number) =>
  `M${centre - half} ${base}C${centre - half * 1.04} ${base - height * 0.72} ${centre - half * 0.5} ${base - height} ${centre} ${base - height}S${centre + half * 1.04} ${base - height * 0.72} ${centre + half} ${base}`;

const colours = ['#8f6412', '#a97614', '#c48a18', '#dc9f20', '#f4b62f'];
/** From the near arch to the far one. */
const arches = Array.from({ length: 9 }, (_, n) => {
  const size = 0.8 ** n;
  return { half: 268 * size, height: 372 * size, base: 236 + 184 * size, width: Math.max(3, 34 * size), colour: colours[Math.min(4, Math.floor(n / 2))]! };
});

export function ReedHall({ className }: { className?: string }) {
  const far = arches.at(-1)!;
  const [near] = arches;
  return (
    <svg viewBox="0 0 600 420" aria-hidden="true" className={className}>
      <defs>
        <clipPath id="hall-inside"><path d={`${gate(300, near!.base, near!.half, near!.height)}Z`} /></clipPath>
        <clipPath id="hall-end"><path d={`${gate(300, far.base, far.half, far.height)}Z`} /></clipPath>
        <pattern id="hall-mat" width="14" height="14" patternUnits="userSpaceOnUse">
          <path d="M0 14 14 0M-2 2 2-2M12 16l4-4" stroke="#c98a12" strokeWidth="1.5" opacity=".38" />
        </pattern>
      </defs>
      <g clipPath="url(#hall-inside)">
        <rect width="600" height="470" fill="#12261a" />
        <rect width="600" height="470" fill="url(#hall-mat)" />
        {/* The floor: water under the boats that come in. */}
        <path d={`M${300 - near!.half} ${near!.base}L${300 - far.half} ${far.base}H${300 + far.half}L${300 + near!.half} ${near!.base}Z`} fill="#0a6b68" />
        {[0.16, 0.34, 0.55, 0.8].map((part, n) => {
          const y = far.base + (near!.base - far.base) * part;
          const wide = 26 + 150 * part;
          return <path key={part} d={`M${300 - wide + n * 9} ${y}h${wide * 2 - 30 * (n % 2)}`} stroke="#f4b62f" strokeWidth={2 + 3 * part} strokeLinecap="round" opacity={0.85 - n * 0.16} />;
        })}
      </g>
      {/* The far end opens to the morning. */}
      <g clipPath="url(#hall-end)">
        <rect width="600" height="470" fill="#f7d27a" />
        <circle cx="300" cy={far.base - 12} r="21" fill="#d9541e" />
        <rect x="200" y={far.base - 10} width="200" height="20" fill="#0a6b68" />
      </g>
      {arches.toReversed().map(({ half, height, base, width, colour }) => (
        <g key={half} fill="none">
          <path d={gate(300, base, half, height)} stroke={colour} strokeWidth={width} />
          {/* Ropes around each bundle of reeds. */}
          {width > 7 && <path d={gate(300, base, half, height)} stroke="#5d3f08" strokeWidth={width} strokeDasharray={`${width * 0.16} ${width * 1.15}`} opacity=".65" />}
        </g>
      ))}
    </svg>
  );
}

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M4 25C4 12 9 5 16 5s12 7 12 20" fill="none" stroke="#f4b62f" strokeWidth="4" strokeLinecap="round" />
      <path d="M11 25c0-6 2-9.500 5-9.500s5 3.500 5 9.500" fill="none" stroke="#dc9f20" strokeWidth="3" strokeLinecap="round" />
      <path d="M2 29.500c2.300-2 4.700-2 7 0s4.700 2 7 0 4.700-2 7 0 4.700 2 7 0" fill="none" stroke="#62d2c6" strokeWidth="2.400" strokeLinecap="round" />
    </svg>
  );
}

const shapes = {
  forms: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 8h6M9 12h6M9 16h3',
  climate: 'M8 14.500a4.500 4.500 0 1 1 1-8.900A5.500 5.500 0 0 1 19.500 8 3.300 3.300 0 0 1 18 14.500M9 17l-1 3M13 15l-1.700 5M17 17l-1 3',
  sites: 'M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21ZM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
  plan: 'M4 6.500l1.500 1.500L8 5M4 13l1.500 1.500L8 11.500M4 19.500l1.500 1.500L8 18M12 6.500h8M12 13h8M12 19.500h5',
  documents: 'M4 7a2 2 0 0 1 2-2h4l2 2.500h6a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z',
};
export type Shape = keyof typeof shapes;
export const Glyph = ({ shape, className }: { shape: Shape; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d={shapes[shape]} />
  </svg>
);
