// Terminal colors shared by report.mjs and chart.mjs: the dashboard's dark palette
// (dashboard/src/styles.css).
//
// Only on a real terminal: Claude Code's `!` shows the escape codes as text (checked 2026-10-20),
// and the symbols and layout read well without them. FORCE_COLOR turns them on anyway, NO_COLOR
// off. Apple's Terminal is the common one without truecolor.
export const color = !process.env.NO_COLOR && (process.stdout.isTTY || !!process.env.FORCE_COLOR);
const truecolor = process.env.TERM_PROGRAM !== "Apple_Terminal" || /truecolor|24bit/i.test(process.env.COLORTERM ?? "");

export const PALETTE = {
  accent: "#e07a62",
  good: "#83bd92",
  warn: "#d3b64f",
  bad: "#ff8f7d",
  muted: "#a7a198",
  blue: "#7185ee",
  ice: "#b8d0e0",
  sage: "#91a88a",
  text: "#ece6dc",
};

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function to256([r, g, b]) {
  const c = (v) => (v < 48 ? 0 : v < 115 ? 1 : Math.round((v - 35) / 40));
  return 16 + 36 * c(r) + 6 * c(g) + c(b);
}

export function paint(hex, s, { bold = false, bg = false } = {}) {
  if (!color) return s;
  const [r, g, b] = rgb(hex);
  const code = truecolor ? `${bg ? 48 : 38};2;${r};${g};${b}` : `${bg ? 48 : 38};5;${to256([r, g, b])}`;
  return `\x1b[${bold ? "1;" : ""}${code}m${s}\x1b[0m`;
}

export const bold = (s) => (color ? `\x1b[1m${s}\x1b[0m` : s);
export const dim = (s) => paint(PALETTE.muted, s);
export const visible = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
export const termWidth = (max = 110) => Math.min(process.stdout.columns || 100, max);
