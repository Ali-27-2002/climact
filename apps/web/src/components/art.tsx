// Drawn for Raqim. A raqim (رقيم) is a tablet of clay with writing pressed into it: here a figure in a report leads back to its mark
// on the tablet. The marks are ornament in the manner of cuneiform; they are not real signs and say nothing.

/** One press of the reed: a broad head and a thin tail. Lying ones point with the reading direction of the old script. */
const upright = 'M-7 0H7L2 9 1 30 0 33-1 30-2 9Z';
const lying = 'M0-7V7L9 2 34 1 38 0 34-1 9-2Z';
type Press = [x: number, y: number, lies: 0 | 1, size: number];
const rows: Press[][] = [
  [[92, 92, 0, 1], [112, 92, 0, 1], [132, 92, 0, 0.8], [158, 104, 1, 1], [158, 118, 1, 0.8], [222, 92, 0, 1], [248, 106, 1, 0.9], [300, 92, 0, 1], [320, 92, 0, 1]],
  [[84, 168, 1, 1], [84, 184, 1, 1], [140, 156, 0, 1.1], [168, 158, 0, 0.8], [186, 158, 0, 0.8], [206, 172, 1, 1.1], [266, 156, 0, 1], [286, 156, 0, 1], [306, 170, 1, 0.9]],
  [[88, 222, 0, 1], [108, 222, 0, 1], [130, 234, 1, 1], [130, 248, 1, 0.8], [190, 222, 0, 1.1], [214, 222, 0, 0.8], [234, 236, 1, 1], [290, 222, 0, 1], [310, 222, 0, 1], [330, 222, 0, 0.8]],
  [[84, 302, 1, 1], [136, 288, 0, 1], [156, 288, 0, 1], [176, 288, 0, 0.8], [200, 302, 1, 1], [200, 316, 1, 0.8], [256, 288, 0, 1.1], [284, 302, 1, 1]],
  [[92, 354, 0, 1], [114, 368, 1, 1], [170, 354, 0, 1], [190, 354, 0, 1], [212, 366, 1, 0.9], [212, 380, 1, 0.9], [270, 354, 0, 0.8], [288, 354, 0, 1]],
];
const marked = 2; // the row that the report leads to

export function Tablet({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 470" aria-hidden="true" className={className}>
      {/* The tablet stands a little turned. */}
      <g transform="rotate(-4 210 235)">
        <path d="M70 46Q210 26 352 46 384 50 386 84 398 240 386 392 384 426 350 430 210 448 72 430 38 426 36 392 24 240 36 84 38 50 70 46Z" fill="#8f5a2a" transform="translate(9 11)" />
        <path d="M70 46Q210 26 352 46 384 50 386 84 398 240 386 392 384 426 350 430 210 448 72 430 38 426 36 392 24 240 36 84 38 50 70 46Z" fill="#cf9355" />
        <path d="M70 46Q210 26 352 46 384 50 386 84" fill="none" stroke="#e9bd86" strokeWidth="5" strokeLinecap="round" />
        <rect x="52" y="210" width="318" height="62" rx="10" fill="#f4b62f" />
        {[142, 210, 272, 340].map((y) => <path key={y} d={`M54 ${y}H368`} stroke="#9c6430" strokeWidth="2.500" />)}
        {rows.map((row, n) =>
          row.map(([x, y, lies, size]) => (
            <path key={`${x}-${y}`} d={lies ? lying : upright} transform={`translate(${x} ${y}) scale(${size})`} fill={n === marked ? '#10302a' : '#6f4119'} />
          )),
        )}
      </g>
      {/* The line from the evidence to the figure. */}
      <path d="M372 230C420 226 408 330 448 330" fill="none" stroke="#f4b62f" strokeWidth="7" strokeDasharray="0.1 14" strokeLinecap="round" />
      <g transform="translate(430 196)">
        <rect width="150" height="206" rx="12" fill="#eef4e7" />
        <rect x="18" y="22" width="74" height="12" rx="6" fill="#0a6b68" />
        {[54, 74, 94, 170].map((y, n) => <rect key={y} x="18" y={y} width={[114, 100, 110, 82][n]} height="7" rx="3.500" fill="#b9ccb6" />)}
        <rect x="12" y="116" width="126" height="38" rx="8" fill="#f4b62f" />
        <rect x="24" y="130" width="58" height="10" rx="5" fill="#10302a" />
        <circle cx="122" cy="135" r="6" fill="#10302a" />
      </g>
    </svg>
  );
}

/** A tablet with three presses of the reed. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M7 3.500Q16 1.500 25 3.500 28 4 28.300 7 29.300 16 28.300 25 28 28 25 28.500 16 30.500 7 28.500 4 28 3.700 25 2.700 16 3.700 7 4 4 7 3.500Z" fill="#f4b62f" />
      <g fill="#0d3b33">
        <path d={upright} transform="translate(10.500 7.500) scale(.52)" />
        <path d={upright} transform="translate(19.500 7.500) scale(.52)" />
        <path d={lying} transform="translate(6.500 25.300) scale(.5 .4)" />
      </g>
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
