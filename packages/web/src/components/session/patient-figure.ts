import type { Sex } from "@app/shared";

// SVG drawing of the simulated patient. Ported from the figur_konfigurator
// prototype. Element ids carry a "patient-" prefix so the figure can be
// queried inside its container.

export type Mood = "neutral" | "happy" | "surprised" | "sad" | "angry";
type MouthKey = Mood | "open" | "talkSmall";

interface Mouth {
  d: string;
  fill: string;
}

export const MOUTHS: Record<MouthKey, Mouth> = {
  neutral: { d: "M130 230 Q150 236 170 230 Q150 233 130 230 Z", fill: "#b4453f" },
  happy: { d: "M122 224 Q150 256 178 224 Q150 232 122 224 Z", fill: "#5a1f22" },
  surprised: { d: "M139 224 Q150 256 161 224 Q150 212 139 224 Z", fill: "#5a1f22" },
  sad: { d: "M130 244 Q150 224 170 244 Q150 238 130 244 Z", fill: "#b4453f" },
  angry: { d: "M131 236 Q150 228 169 236 Q150 240 131 236 Z", fill: "#b4453f" },
  open: { d: "M132 224 Q150 262 168 224 Q150 230 132 224 Z", fill: "#5a1f22" },
  talkSmall: { d: "M134 228 Q150 246 166 228 Q150 234 134 228 Z", fill: "#5a1f22" },
};

// Brow offset (px) and tilt (deg) per mood
const BROW_STATES: Record<Mood, { y: number; a: number }> = {
  neutral: { y: 0, a: 0 },
  happy: { y: -2, a: 0 },
  surprised: { y: -12, a: 0 },
  sad: { y: -4, a: -8 },
  angry: { y: 3, a: 12 },
};

export type FigureId = "frau" | "mann" | "maedchen" | "oma" | "opa" | "junge";
export type HairId = "blond" | "braun" | "schwarz" | "grau" | "rot";
export type EyeId = "blau" | "gruen" | "braun" | "grau";
export type SkinId = "hell" | "mittel" | "dunkel";

interface SkinPalette {
  base: string;
  shade: string;
}
interface HairPalette {
  base: string;
  dark: string;
  hl: string;
}

const SKIN: Record<SkinId, SkinPalette> = {
  hell: { base: "#f6d3b5", shade: "#eebf9b" },
  mittel: { base: "#d9a57f", shade: "#c98e66" },
  dunkel: { base: "#8d5a3b", shade: "#7a4a2e" },
};
const HAIR: Record<HairId, HairPalette> = {
  blond: { base: "#d9a95f", dark: "#b98945", hl: "#f0d49a" },
  braun: { base: "#6b4226", dark: "#56331d", hl: "#94603a" },
  schwarz: { base: "#2a2420", dark: "#1a1512", hl: "#5a4e44" },
  grau: { base: "#c4c4c8", dark: "#9c9ca2", hl: "#e6e6ea" },
  rot: { base: "#a84b2a", dark: "#87391f", hl: "#d97a4e" },
};
const EYES: Record<EyeId, string> = {
  blau: "#5f9cc9",
  gruen: "#5e8f5a",
  braun: "#6b4a2b",
  grau: "#7d8a96",
};

interface FigureDef {
  dy: number;
  head: "oval" | "square";
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  top: string;
  topDark: string;
  browW: number;
  earrings: boolean;
}

const FIGURES: Record<FigureId, FigureDef> = {
  frau: { dy: 0, head: "oval", cx: 150, cy: 170, rx: 82, ry: 98, top: "#f3e4b5", topDark: "#e2cc8f", browW: 5, earrings: true },
  mann: { dy: 0, head: "square", cx: 150, cy: 170, rx: 82, ry: 98, top: "#4b5d73", topDark: "#3b4a5e", browW: 7, earrings: false },
  maedchen: { dy: 12, head: "oval", cx: 150, cy: 182, rx: 88, ry: 98, top: "#f5a6c0", topDark: "#e88aa8", browW: 4, earrings: false },
  oma: { dy: 0, head: "oval", cx: 150, cy: 170, rx: 80, ry: 96, top: "#b9a6d6", topDark: "#a08fc0", browW: 4, earrings: true },
  opa: { dy: 0, head: "square", cx: 150, cy: 170, rx: 82, ry: 98, top: "#8a6a4a", topDark: "#6e5238", browW: 6, earrings: false },
  junge: { dy: 12, head: "oval", cx: 150, cy: 182, rx: 88, ry: 98, top: "#6fb58a", topDark: "#55996f", browW: 5, earrings: false },
};

interface HairPart {
  back: string;
  front: string;
}
type HairStyle = (c: string, d: string) => HairPart;

const HAIRSTYLES_FRAU: HairStyle[] = [
  (c, d) => ({
    back: `<path d="M60 170 Q55 60 150 45 Q245 60 240 170 L250 300 Q210 320 190 290 L110 290 Q90 320 50 300 Z" fill="${d}"/>`,
    front: `<path d="M68 150 Q80 60 150 62 Q220 60 232 150 Q200 110 150 105 Q100 110 68 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<path d="M62 170 Q56 70 150 56 Q244 70 238 170 Q236 215 215 225 L85 225 Q64 215 62 170 Z" fill="${d}"/>`,
    front: `<path d="M68 150 Q80 60 150 62 Q220 60 232 150 Q200 110 150 105 Q100 110 68 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<circle cx="150" cy="44" r="28" fill="${d}"/>`,
    front: `<path d="M70 150 Q78 66 150 66 Q222 66 230 150 Q200 110 150 105 Q100 110 70 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<path d="M205 110 Q255 140 240 230 Q232 265 220 250 Q230 180 200 130 Z" fill="${d}"/>`,
    front: `<path d="M70 150 Q78 66 150 66 Q222 66 230 150 Q200 110 150 105 Q100 110 70 150 Z" fill="${c}"/>`,
  }),
];

// Men's style 2 (slicked back); also reused by the boy's style 2
const MANN_STYLE_2: HairStyle = (c) => ({
  back: "",
  front: `<path d="M62 170 Q52 48 150 40 Q248 48 238 170 L230 152 Q228 110 200 98 Q150 84 100 98 Q72 110 70 152 Z" fill="${c}"/>`,
});

const NO_HAIR: HairStyle = () => ({ back: "", front: "" });

const HAIRSTYLES_MANN: HairStyle[] = [
  (c) => ({
    back: "",
    front: `<path d="M64 170 Q56 60 150 54 Q244 60 236 170 L230 150 Q226 108 200 98 Q150 84 100 98 Q74 108 70 150 Z" fill="${c}"/>`,
  }),
  (c) => ({
    back: "",
    front: `<path d="M68 150 Q66 72 150 70 Q234 72 232 150 L232 166 Q228 120 210 104 Q150 88 90 104 Q72 120 68 166 Z" fill="${c}"/>`,
  }),
  MANN_STYLE_2,
  (c, d) => ({
    back: `<path d="M62 190 Q52 52 150 48 Q248 52 238 190 Q236 216 220 218 L206 196 Q196 110 150 104 Q104 110 94 196 L80 218 Q64 216 62 190 Z" fill="${d}"/>`,
    front: `<path d="M64 170 Q56 60 150 54 Q244 60 236 170 L230 150 Q226 108 200 98 Q150 84 100 98 Q74 108 70 150 Z" fill="${c}"/>`,
  }),
];

const HAIRSTYLES_MAEDCHEN: HairStyle[] = [
  (c, d) => ({
    back: `<path d="M64 170 Q40 230 60 270 Q72 280 80 262 Q70 220 84 180 Z" fill="${d}"/>
             <path d="M236 170 Q260 230 240 270 Q228 280 220 262 Q230 220 216 180 Z" fill="${d}"/>`,
    front: `<path d="M64 150 Q70 62 150 60 Q230 62 236 150 Q212 110 150 104 Q88 110 64 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<path d="M64 180 Q60 80 150 70 Q240 80 236 180 Q232 220 210 226 L90 226 Q68 220 64 180 Z" fill="${d}"/>`,
    front: `<path d="M66 150 Q70 66 150 64 Q230 66 234 150 Q210 118 176 124 Q150 114 124 124 Q92 118 66 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<circle cx="150" cy="60" r="26" fill="${d}"/>`,
    front: `<path d="M66 150 Q70 66 150 64 Q230 66 234 150 Q212 110 150 104 Q88 110 66 150 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<path d="M210 96 Q262 130 246 220 Q238 258 222 244 Q232 180 200 120 Z" fill="${d}"/>`,
    front: `<path d="M64 150 Q70 62 150 60 Q230 62 236 150 Q212 110 150 104 Q88 110 64 150 Z" fill="${c}"/>`,
  }),
];

const HAIRSTYLES_OPA: HairStyle[] = [
  (c, d) => ({
    back: "",
    front: `<path d="M64 170 Q56 66 150 58 Q244 66 236 170 L230 150 Q226 110 200 100 Q150 90 100 100 Q74 110 70 150 Z" fill="${c}"/>
            <path d="M118 62 Q120 80 116 100" stroke="${d}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  }),
  (c) => ({
    back: "",
    front: `<path d="M66 118 Q80 90 112 94 Q104 104 100 120 Q96 150 88 178 Q74 186 66 176 Z" fill="${c}"/>
            <path d="M234 118 Q220 90 188 94 Q196 104 200 120 Q204 150 212 178 Q226 186 234 176 Z" fill="${c}"/>`,
  }),
  (c) => ({
    back: "",
    front: `<path d="M68 150 Q66 72 150 70 Q234 72 232 150 L232 166 Q228 120 210 104 Q150 88 90 104 Q72 120 68 166 Z" fill="${c}"/>`,
  }),
  (c, d) => ({
    back: `<path d="M66 190 Q58 60 150 54 Q242 60 234 190 Q232 214 218 216 L206 196 Q196 110 150 104 Q104 110 94 196 L82 216 Q68 214 66 190 Z" fill="${d}"/>`,
    front: `<path d="M64 170 Q56 60 150 54 Q244 60 236 170 L230 150 Q226 108 200 98 Q150 84 100 98 Q74 108 70 150 Z" fill="${c}"/>`,
  }),
];

const HAIRSTYLES: Record<FigureId, HairStyle[]> = {
  frau: HAIRSTYLES_FRAU,
  mann: HAIRSTYLES_MANN,
  maedchen: HAIRSTYLES_MAEDCHEN,
  oma: HAIRSTYLES_FRAU,
  opa: HAIRSTYLES_OPA,
  // Short-hair style 2 reuses the men's style 2, as in the prototype
  junge: [
    (c) => ({
      back: "",
      front: `<path d="M62 176 Q56 64 150 58 Q244 64 238 176 L232 158 Q230 112 200 100 Q150 90 100 100 Q70 112 68 158 Z" fill="${c}"/>`,
    }),
    (c) => ({
      back: "",
      front: `<path d="M62 176 Q56 64 150 58 Q244 64 238 176 L232 158 Q230 112 200 100 Q150 90 100 100 Q70 112 68 158 Z" fill="${c}"/>
              <path d="M72 128 Q110 100 160 112 Q200 108 228 128 Q206 100 150 96 Q96 100 72 128 Z" fill="${c}"/>`,
    }),
    MANN_STYLE_2,
    (c, d) => ({
      back: `<path d="M66 186 Q58 60 150 54 Q242 60 234 186 Q232 210 218 212 L206 192 Q194 110 150 104 Q106 110 94 192 L82 212 Q68 210 66 186 Z" fill="${d}"/>`,
      front: `<path d="M64 172 Q56 62 150 56 Q244 62 236 172 L230 152 Q226 108 200 98 Q150 86 100 98 Q74 108 70 152 Z" fill="${c}"/>`,
    }),
  ],
};

function strandsFront(hc: HairPalette): string {
  let s = "";
  for (let k = -4; k <= 4; k++) {
    const a = Math.abs(k);
    const sx = 150 + k * 2, sy = 64 + a * 1.5;
    const cxq = 150 + k * 11, cyq = 72 + a * 2;
    const ex = 150 + k * 18, ey = 112 - a * 2;
    s += `<path d="M${sx} ${sy} Q${cxq} ${cyq} ${ex} ${ey}" stroke="${k % 2 ? hc.dark : hc.hl}" stroke-width="${k % 3 ? 1.4 : 2.4}" fill="none" stroke-linecap="round" opacity="0.6"/>`;
  }
  return s;
}

function strandsBack(hc: HairPalette): string {
  let s = "";
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x0 = 150 + side * (44 + i * 6);
      s += `<path d="M${x0} 130 Q${x0 + side * 8} 200 ${x0 - side * 4} 262" stroke="${i % 2 ? hc.dark : hc.hl}" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.45"/>`;
    }
  }
  return s;
}

function eyeSVG(x: number, y: number, iris: string, skinBase: string, skinShade: string): string {
  const gx = -1, gy = 1;
  return `
    <ellipse cx="${x}" cy="${y}" rx="13" ry="7.5" fill="#f4f1ee"/>
    <circle cx="${x + gx}" cy="${y + gy}" r="5" fill="${iris}"/>
    <circle cx="${x + gx}" cy="${y + gy}" r="2.5" fill="#141414"/>
    <circle cx="${x + gx - 1.8}" cy="${y + gy - 1.8}" r="0.9" fill="#fff" opacity="0.8"/>
    <path d="M${x - 14} ${y - 1} Q${x} ${y - 10} ${x + 14} ${y - 1} L${x + 14} ${y - 14} L${x - 14} ${y - 14} Z" fill="${skinBase}"/>
    <path d="M${x - 14} ${y - 1} Q${x} ${y - 10} ${x + 14} ${y - 1}" fill="none" stroke="#2a1d14" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M${x - 10} ${y + 6} Q${x} ${y + 8} ${x + 10} ${y + 6}" fill="none" stroke="${skinShade}" stroke-width="1" stroke-linecap="round"/>`;
}

function freckles(dy: number): string {
  const pts: [number, number][] = [[118,188],[127,194],[136,186],[144,192],[156,190],[164,186],[174,194],[182,188],
    [122,200],[132,204],[168,202],[178,200],[150,184],[141,178],[160,178],[112,182],
    [188,182],[146,198],[155,200],[138,200]];
  return pts
    .map(([x, y], i) => `<circle cx="${x}" cy="${y + dy}" r="${1 + (i % 3) * 0.3}" fill="#8a4f2e" opacity="0.55"/>`)
    .join("");
}

function wrinkles(dy: number): string {
  const o = 'stroke="#8a5a40" stroke-width="1.2" fill="none" stroke-linecap="round" opacity="0.55"';
  return `
    <path d="M116 ${118 + dy} Q150 ${113 + dy} 184 ${118 + dy}" ${o}/>
    <path d="M120 ${126 + dy} Q150 ${121 + dy} 180 ${126 + dy}" ${o}/>
    <path d="M92 ${156 + dy} Q86 ${160 + dy} 92 ${166 + dy}" ${o}/>
    <path d="M208 ${156 + dy} Q214 ${160 + dy} 208 ${166 + dy}" ${o}/>
    <path d="M136 ${196 + dy} Q126 ${210 + dy} 124 ${222 + dy}" ${o}/>
    <path d="M164 ${196 + dy} Q174 ${210 + dy} 176 ${222 + dy}" ${o}/>
    <path d="M132 262 Q150 267 168 262" ${o}/>`;
}

export interface PatientAppearance {
  fig: FigureId;
  style: number;
  hair: HairId;
  eyes: EyeId;
  skin: SkinId;
}

/**
 * Picks the figure from the medical record: age group and sex. Children
 * (under 12) get a girl or boy, adults (12-59) a woman or man, and patients
 * from 60 get an elderly woman or man with grey hair. Diverse patients are
 * drawn with the female figures, since the figure set has no neutral body.
 */
export function pickAppearance(age: number, sex: Sex): PatientAppearance {
  const male = sex === "male";
  if (age < 12) {
    return { fig: male ? "junge" : "maedchen", style: 0, hair: "blond", eyes: "blau", skin: "hell" };
  }
  if (age >= 60) {
    return { fig: male ? "opa" : "oma", style: 0, hair: "grau", eyes: "blau", skin: "hell" };
  }
  return { fig: male ? "mann" : "frau", style: 0, hair: "braun", eyes: "blau", skin: "hell" };
}

export function buildPatientSvg(app: PatientAppearance, mood: Mood): string {
  const f = FIGURES[app.fig];
  const sk = SKIN[app.skin];
  const hc = HAIR[app.hair];
  const ec = EYES[app.eyes];
  const hs = (HAIRSTYLES[app.fig][app.style] ?? NO_HAIR)(hc.base, hc.dark);
  const dy = f.dy;
  const browY = 133 + dy;
  const eyeY = 160 + dy;
  const noseY = 176 + dy;
  const mouth = MOUTHS[mood];
  const brow = BROW_STATES[mood];

  const head = f.head === "square"
    ? `<path d="M68 160 Q68 70 150 66 Q232 70 232 160 Q232 240 200 262 Q175 276 150 276 Q125 276 100 262 Q68 240 68 160 Z" fill="${sk.base}"/>`
    : `<ellipse cx="${f.cx}" cy="${f.cy}" rx="${f.rx}" ry="${f.ry}" fill="${sk.base}"/>`;

  const bodyShape = app.fig === "mann" || app.fig === "opa"
    ? `<path d="M40 360 L40 320 Q50 280 110 268 L190 268 Q250 280 260 320 L260 360 Z" fill="${f.top}"/>
       <path d="M128 268 Q150 292 172 268 L172 262 L128 262 Z" fill="${f.topDark}"/>`
    : app.fig === "frau" || app.fig === "oma"
      ? `<path d="M120 270 L180 270 L185 300 L250 330 L250 360 L50 360 L50 330 L115 300 Z" fill="${f.top}"/>`
      : `<path d="M85 275 Q150 255 215 275 L232 360 L68 360 Z" fill="${f.top}"/>`;

  const neckY = app.fig === "frau" || app.fig === "mann" || app.fig === "oma" || app.fig === "opa" ? 255 : 262;
  const neck = `<rect x="130" y="${neckY}" width="40" height="30" fill="${sk.shade}"/>`;

  const ears = `<ellipse cx="${f.cx - f.rx + 4}" cy="${eyeY + 10}" rx="7" ry="13" fill="${sk.base}"/>
                <ellipse cx="${f.cx + f.rx - 4}" cy="${eyeY + 10}" rx="7" ry="13" fill="${sk.base}"/>`;

  const earrings = f.earrings
    ? `<circle cx="68" cy="215" r="6" fill="none" stroke="#d4a84b" stroke-width="3"/>
       <circle cx="232" cy="215" r="6" fill="none" stroke="#d4a84b" stroke-width="3"/>`
    : "";

  const brows = `
    <path id="patient-brow-l" d="M100 ${browY + 2} Q115 ${browY - 8} 130 ${browY}" stroke="${hc.dark}" stroke-width="${f.browW}" fill="none" stroke-linecap="round" style="transform-box:view-box;transition:transform .25s ease;transform-origin:130px ${133 + dy}px;transform:translateY(${brow.y}px) rotate(${brow.a}deg)"/>
    <path id="patient-brow-r" d="M170 ${browY} Q185 ${browY - 8} 200 ${browY + 2}" stroke="${hc.dark}" stroke-width="${f.browW}" fill="none" stroke-linecap="round" style="transform-box:view-box;transition:transform .25s ease;transform-origin:170px ${133 + dy}px;transform:translateY(${brow.y}px) rotate(${-brow.a}deg)"/>`;

  const eyes = eyeSVG(115, eyeY, ec, sk.base, sk.shade) + eyeSVG(185, eyeY, ec, sk.base, sk.shade);

  const nose = `<path d="M152 ${noseY} Q148 ${noseY + 16} 154 ${noseY + 22} Q150 ${noseY + 24} 146 ${noseY + 23}" stroke="${sk.shade}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;

  const noFrontStrands =
    (app.fig === "mann" && app.style === 1) ||
    (app.fig === "opa" && app.style === 1) ||
    (app.fig === "junge" && app.style === 2);
  const frontStrands = noFrontStrands ? "" : strandsFront(hc);
  const fr = app.fig === "maedchen" || app.fig === "junge" ? freckles(dy) : "";
  const wr = app.fig === "oma" || app.fig === "opa" ? wrinkles(dy) : "";
  const bald = app.fig === "opa" && app.style === 1;
  const scalp = bald
    ? ""
    : `<clipPath id="patient-scalp-clip"><rect x="0" y="0" width="300" height="${118 + dy}"/></clipPath>
       <ellipse cx="${f.cx}" cy="${f.cy}" rx="${f.rx + 4}" ry="${f.ry + 4}" fill="${hc.base}" clip-path="url(#patient-scalp-clip)"/>`;
  const backStrands = app.fig === "frau" || app.fig === "oma" || app.fig === "maedchen" ? strandsBack(hc) : "";

  return `
<svg viewBox="0 0 300 360" xmlns="http://www.w3.org/2000/svg" role="presentation" focusable="false">
  <defs>
    <clipPath id="patient-clip-mouth"><path id="patient-clip-mouth-shape" d="${mouth.d}"/></clipPath>
  </defs>
  ${hs.back}${backStrands}
  ${bodyShape}
  ${neck}
  ${head}${scalp}
  ${ears}
  ${hs.front}${frontStrands}
  ${earrings}
  <g id="patient-brows">${brows}</g>
  <g id="patient-eyes" style="transform-box:fill-box;transform-origin:center;transition:transform .08s">${eyes}</g>
  ${fr}${wr}
  ${nose}
  <g transform="translate(0,${dy})">
    <path id="patient-mouth" d="${mouth.d}" fill="${mouth.fill}" stroke="#a03a35" stroke-width="2" stroke-linejoin="round"/>
    <g clip-path="url(#patient-clip-mouth)">
      <rect x="118" y="218" width="64" height="11" fill="#fdfbf7"/>
      <rect x="118" y="226" width="64" height="2" fill="#d8cfc8" opacity="0.6"/>
    </g>
  </g>
</svg>`;
}
