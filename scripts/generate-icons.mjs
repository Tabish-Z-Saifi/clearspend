// Generates the PWA icon set into public/icons/ from an inline SVG mark.
// Run with: npm run icons  (outputs are committed, so this only needs to run
// again if the mark or palette changes.)
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

// Trend-line glyph drawn in a 1024 viewBox, scalable around the canvas center.
function glyph(scale = 1) {
  return `
    <g transform="translate(512 512) scale(${scale}) translate(-512 -512)"
       fill="none" stroke="#14E1B0" stroke-width="84"
       stroke-linecap="round" stroke-linejoin="round">
      <path d="M 232 664 L 448 448 L 576 576 L 792 360" />
      <path d="M 648 360 L 792 360 L 792 504" />
    </g>`
}

function iconSvg({ glyphScale = 1 } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#12161F" />
        <stop offset="1" stop-color="#0B0E14" />
      </linearGradient>
    </defs>
    <rect width="1024" height="1024" fill="url(#bg)" />
    ${glyph(glyphScale)}
  </svg>`
}

const targets = [
  { file: 'icon-192.png', size: 192, glyphScale: 1 },
  { file: 'icon-512.png', size: 512, glyphScale: 1 },
  // maskable icons must keep the mark inside the central 80% safe zone
  { file: 'icon-maskable-512.png', size: 512, glyphScale: 0.68 },
  { file: 'apple-touch-icon.png', size: 180, glyphScale: 1 },
]

await mkdir(outDir, { recursive: true })
for (const { file, size, glyphScale } of targets) {
  await sharp(Buffer.from(iconSvg({ glyphScale })))
    .resize(size, size)
    .png()
    .toFile(join(outDir, file))
  console.log(`wrote icons/${file}`)
}
