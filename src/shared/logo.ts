// The logos: letters in the text color, check mark in --aa-tick. Original drawings, made for this project.
// "bold" is for small sizes, where thin lines disappear.
const svg = (viewBox: string, thickness: number, shapes: string) =>
  `<svg viewBox="${viewBox}" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="${thickness}" stroke-linecap="round" stroke-linejoin="round">${shapes}</g></svg>`;

/** Lowercase "aa" with a check mark inside the second letter: toolbar icon, panel, settings page. */
export const logoSvg = (bold = false) =>
  svg("1.5 4.5 43 43", bold ? 5 : 4,
    `<circle cx="12.5" cy="26" r="8"/><path d="M20.5 17.500V34.5"/><circle cx="33.5" cy="26" r="8"/><path d="M41.5 17.500V34.5"/>` +
    `<path style="stroke:var(--aa-tick)" stroke-width="${bold ? 3.6 : 2.9}" d="M30.3 26.2 32.7 28.6 37 23.4"/>`);

/** Capital "AA" with a check mark as the second letter's bar: the vertical bar on job pages. */
export const barLogoSvg = () =>
  svg("1.5 2 45 45", 4.4,
    `<path d="M4.5 38 13.5 11 22.5 38M8 29.500H19"/><path d="M25.5 38 34.5 11 43.5 38"/>` +
    `<path style="stroke:var(--aa-tick)" d="M29.5 27.5 33.5 31.5 42.5 19.5"/>`);
