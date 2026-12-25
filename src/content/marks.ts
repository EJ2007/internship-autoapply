/** The green / yellow / red circles, used beside form fields and in the panel's list. */
export type Mark = "filled" | "uncertain" | "needs-user";

// ✓, ? and ! so the meaning doesn't depend on telling the colors apart.
const SIGNS: Record<Mark, string> = {
  filled: "M4.600 8.300 7 10.700 11.500 5.700",
  uncertain: "M6 6.300A2 2 0 1 1 8.600 8.200Q8 8.500 8 9.300M8 11.600v.1",
  "needs-user": "M8 4.300v4.500M8 11.500v.1",
};

export const DOT_CSS = `
.dot { display: block; flex: none; width: 16px; height: 16px; border-radius: 50%; }
.dot path { fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.dot.filled { fill: #16a34a; stroke: #fff; }
.dot.uncertain { fill: #facc15; stroke: #3b2f00; }
.dot.needs-user { fill: #e11d2e; stroke: #fff; }
`;

export const dotSvg = (mark: Mark) =>
  `<svg class="dot ${mark}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.500"/><path d="${SIGNS[mark]}"/></svg>`;
