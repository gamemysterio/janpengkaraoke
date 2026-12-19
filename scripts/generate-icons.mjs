/**
 * Generates the PWA / maskable / Apple touch icons and the favicon from one
 * small vector drawing, so every asset stays consistent without binary inputs.
 *
 *   npm run icons
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, "..", "public");

function iconSvg({ rounded = true, scale = 0.94 } = {}) {
  const radius = rounded ? 116 : 0;
  const art = `
    <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
      <!-- sound waves -->
      <g fill="none" stroke-linecap="round" opacity="0.9">
        <path d="M118 196 A150 150 0 0 0 118 316" stroke="#58e1ff" stroke-width="15"/>
        <path d="M74 168 A206 206 0 0 0 74 344" stroke="#58e1ff" stroke-width="11" opacity="0.45"/>
        <path d="M394 196 A150 150 0 0 1 394 316" stroke="#ff74a8" stroke-width="15"/>
        <path d="M438 168 A206 206 0 0 1 438 344" stroke="#ff74a8" stroke-width="11" opacity="0.45"/>
      </g>

      <!-- microphone capsule -->
      <rect x="190" y="104" width="132" height="224" rx="66" fill="url(#mic)"/>
      <rect x="190" y="104" width="132" height="224" rx="66" fill="url(#capsuleShine)"/>
      <g stroke="#7a1743" stroke-width="9" stroke-linecap="round" opacity="0.38">
        <path d="M206 154 H306"/>
        <path d="M199 188 H313"/>
        <path d="M202 222 H310"/>
        <path d="M214 256 H298"/>
      </g>
      <path d="M210 138 A46 46 0 0 1 252 109" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="10" stroke-linecap="round"/>

      <!-- cradle + stem + base -->
      <path d="M144 250 V276 A112 112 0 0 0 368 276 V250" fill="none" stroke="url(#gold)" stroke-width="24" stroke-linecap="round"/>
      <rect x="240" y="388" width="32" height="56" rx="10" fill="url(#gold)"/>
      <rect x="188" y="432" width="136" height="26" rx="13" fill="url(#gold)"/>

      <!-- sparkles -->
      <path d="M410 102 C414 130 426 142 454 146 C426 150 414 162 410 190 C406 162 394 150 366 146 C394 142 406 130 410 102 Z" fill="#ffe08a"/>
      <path d="M102 320 C104.5 338 112 345.5 130 348 C112 350.5 104.5 358 102 376 C99.5 358 92 350.5 74 348 C92 345.5 99.5 338 102 320 Z" fill="#58e1ff" opacity="0.92"/>
      <circle cx="368" cy="366" r="11" fill="#ff74a8"/>
      <circle cx="140" cy="122" r="8" fill="#ffe08a" opacity="0.9"/>
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#26123f"/>
      <stop offset="0.55" stop-color="#0f0a1c"/>
      <stop offset="1" stop-color="#08060f"/>
    </linearGradient>
    <radialGradient id="glowPink" cx="0.22" cy="0.16" r="0.62">
      <stop offset="0" stop-color="#ff3d8b" stop-opacity="0.62"/>
      <stop offset="1" stop-color="#ff3d8b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowAqua" cx="0.86" cy="0.82" r="0.58">
      <stop offset="0" stop-color="#58e1ff" stop-opacity="0.34"/>
      <stop offset="1" stop-color="#58e1ff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="mic" x1="190" y1="104" x2="322" y2="328" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffa3c6"/>
      <stop offset="0.5" stop-color="#ff3d8b"/>
      <stop offset="1" stop-color="#b39bff"/>
    </linearGradient>
    <linearGradient id="capsuleShine" x1="190" y1="104" x2="322" y2="328" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/>
      <stop offset="0.45" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#0c0914" stop-opacity="0.22"/>
    </linearGradient>
    <linearGradient id="gold" x1="144" y1="250" x2="380" y2="450" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffe08a"/>
      <stop offset="0.55" stop-color="#ffd166"/>
      <stop offset="1" stop-color="#f6b73c"/>
    </linearGradient>
    <clipPath id="clip"><rect width="512" height="512" rx="${radius}"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="512" height="512" rx="${radius}" fill="url(#bg)"/>
    <rect width="512" height="512" rx="${radius}" fill="url(#glowPink)"/>
    <rect width="512" height="512" rx="${radius}" fill="url(#glowAqua)"/>
    <circle cx="256" cy="256" r="206" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="2"/>
    <circle cx="256" cy="256" r="172" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="2"/>
    ${art}
  </g>
</svg>`;
}

const targets = [
  { file: "icons/pwa-48.png", size: 48, rounded: true, scale: 0.94 },
  { file: "icons/pwa-72.png", size: 72, rounded: true, scale: 0.94 },
  { file: "icons/pwa-96.png", size: 96, rounded: true, scale: 0.94 },
  { file: "icons/pwa-128.png", size: 128, rounded: true, scale: 0.94 },
  { file: "icons/pwa-144.png", size: 144, rounded: true, scale: 0.94 },
  { file: "icons/pwa-152.png", size: 152, rounded: true, scale: 0.94 },
  { file: "icons/pwa-192.png", size: 192, rounded: true, scale: 0.94 },
  { file: "icons/pwa-384.png", size: 384, rounded: true, scale: 0.94 },
  { file: "icons/pwa-512.png", size: 512, rounded: true, scale: 0.94 },
  { file: "icons/maskable-192.png", size: 192, rounded: false, scale: 0.8 },
  { file: "icons/maskable-512.png", size: 512, rounded: false, scale: 0.8 },
  { file: "apple-touch-icon.png", size: 180, rounded: false, scale: 0.86 },
];

fs.mkdirSync(path.join(publicDir, "icons"), { recursive: true });

for (const target of targets) {
  const svg = Buffer.from(iconSvg({ rounded: target.rounded, scale: target.scale }));
  const output = path.join(publicDir, target.file);
  await sharp(svg).resize(target.size, target.size).png({ compressionLevel: 9 }).toFile(output);
  console.log(`icon ${target.file} ${target.size}x${target.size}`);
}

fs.writeFileSync(path.join(publicDir, "favicon.svg"), iconSvg({ rounded: true, scale: 0.92 }), "utf8");
console.log("icon favicon.svg");

fs.writeFileSync(
  path.join(publicDir, "robots.txt"),
  ["User-agent: *", "Allow: /$", "Allow: /join", "Allow: /stage/", "Disallow: /queue", "Disallow: /groups", "Disallow: /settings", "Disallow: /api/", ""].join("\n"),
  "utf8",
);
console.log("asset robots.txt");
