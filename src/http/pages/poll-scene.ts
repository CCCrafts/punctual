/**
 * A poll's opening scene: a small studio at night where agents at their
 * desks light up one line of the host's story at a time, until the last line
 * turns the lights on for the guest.
 *
 * Inline SVG and CSS only: no script, no library, no request beyond the
 * guest's photo. The voting form sits under it from the first frame, so the
 * story never stands between a guest and their answer. With reduced motion
 * the room is simply lit and the lines are a list.
 */

import { escapeHtml } from './booking.js'

export const MAX_STORY_LINES = 6
/** Everyone fits on the two walls up to here; beyond it the guest who is looking is kept. */
export const MAX_SCENE_FACES = 24
const BEAT = 4 // seconds a line stays on screen

export interface SceneFace {
  name: string
  avatarKey: string | null
}

/** One line per beat; `{name}` becomes the guest's first name, or is dropped with the comma before it. */
export function storyLines(story: string, name: string): string[] {
  const first = name.trim().split(/\s+/)[0] ?? ''
  return story
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, MAX_STORY_LINES)
    .map((l) => (first ? l.replaceAll('{name}', first) : l.replace(/^\{name\}[,:!]?\s*/, '').replace(/,?\s*\{name\}/g, '')))
    .map((l) => l.charAt(0).toUpperCase() + l.slice(1))
    .filter(Boolean)
}

// --- isometric drawing ------------------------------------------------------

const U = 34
const C = Math.cos(Math.PI / 6)
const at = (x: number, y: number, z = 0): [number, number] => [(x - y) * C * U, ((x + y) / 2 - z) * U]
const n = (v: number) => v.toFixed(1)
const poly = (points: Array<[number, number, number]>, fill: string) =>
  `<polygon points="${points.map(([x, y, z]) => at(x, y, z).map(n).join(',')).join(' ')}" fill="${fill}"/>`

/** Three visible faces: top, front-left, front-right. */
function box(x: number, y: number, z: number, w: number, d: number, h: number, [top, left, right]: [string, string, string]): string {
  return (
    poly([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], top) +
    poly([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], left) +
    poly([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], right)
  )
}

const W = 9
const D = 9
const H = 4.6
const WOOD: [string, string, string] = ['#D9B98C', '#B08D5F', '#8F7049']
const ROBOTS: Array<[string, string, string]> = [
  ['#9BE7BF', '#1FC16B', '#0E7C4C'],
  ['#FFE0A3', '#F5A623', '#B87A12'],
  ['#BFD9FF', '#5B9BF0', '#356FBE'],
  ['#F9C2D4', '#E86F98', '#B3476D'],
  ['#D8CBFA', '#9A7BEA', '#6B4DBB'],
]
/** Back to front, so nearer desks cover farther ones. */
const DESKS: Array<[number, number]> = [[1.2, 1.7], [4.9, 1.7], [1.2, 5], [6.1, 4.4], [3.4, 3.4]]

function desk(i: number): string {
  const [x, y] = DESKS[i]!
  const skin = ROBOTS[i]!
  const [gx, gy] = at(x + 1.1, y + 0.4)
  const eye = (ex: number) => poly([[ex, y + 0.05, 2.1], [ex + 0.13, y + 0.05, 2.1], [ex + 0.13, y + 0.05, 2.32], [ex, y + 0.05, 2.32]], '#0F1512')
  const [tx, ty] = at(x + 1.1, y - 0.3, 3.4)
  return `<g class="pu-sc-desk" style="--b:${i}">
<ellipse cx="${n(gx)}" cy="${n(gy)}" rx="92" ry="50" fill="url(#pu-sc-glow)"/>
<g class="pu-sc-bot">${box(x + 0.65, y - 0.6, 0.6, 0.9, 0.6, 1.1, skin)}${box(x + 0.6, y - 0.65, 1.8, 1, 0.7, 0.75, skin)}${eye(x + 0.82)}${eye(x + 1.24)}</g>
${box(x, y + 0.3, 0, 0.15, 0.9, 1, WOOD)}${box(x + 2.05, y + 0.3, 0, 0.15, 0.9, 1, WOOD)}${box(x, y + 0.3, 1, 2.2, 0.9, 0.12, WOOD)}
${box(x + 0.7, y + 0.75, 1.12, 0.8, 0.06, 0.5, ['#E7F2EA', '#2E3B34', '#17201B'])}
<g class="pu-sc-tick"><circle cx="${n(tx)}" cy="${n(ty)}" r="11" fill="#1FC16B"/><path d="M${n(tx - 5)} ${n(ty)}l3.5 4 6.5-8" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>
</g>`
}

function room(floor: string, left: string, right: string): string {
  return (
    poly([[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]], floor) +
    poly([[0, 0, 0], [0, D, 0], [0, D, H], [0, 0, H]], left) +
    poly([[0, 0, 0], [W, 0, 0], [W, 0, H], [0, 0, H]], right)
  )
}

/** Portraits hang in one row across both walls, all one size and in name order: the picture ranks nobody. */
function portraits(faces: SceneFace[]): string {
  const shown = faces.slice(0, MAX_SCENE_FACES)
  const onLeft = Math.ceil(shown.length / 2)
  const gap = D / (onLeft + 1)
  const r = Math.min(42, gap * U * 0.42)
  const hung = shown.map((f, i) => {
    const left = i < onLeft
    const [cx, cy] = left ? at(0, D - gap * (i + 1), 3.3) : at((W / (shown.length - onLeft + 1)) * (i - onLeft + 1), 0, 3.3)
    const face = f.avatarKey
      ? `<image href="/avatars/${encodeURIComponent(f.avatarKey)}" x="${n(-r)}" y="${n(-r)}" width="${n(2 * r)}" height="${n(2 * r)}" clip-path="url(#pu-sc-face)" preserveAspectRatio="xMidYMid slice"/>`
      : `<circle r="${n(r)}" fill="#fff"/><text text-anchor="middle" dy=".35em" font-size="${n(f.name ? r : r * 0.7)}" font-weight="600" fill="#0E7C4C">${escapeHtml(f.name.trim().charAt(0).toUpperCase() || 'You')}</text>`
    return `<g transform="matrix(${C.toFixed(3)} ${left ? -0.5 : 0.5} 0 1 ${n(cx)} ${n(cy)})"><circle r="${n(r + 3)}" fill="#F5A623"/>${face}</g>`
  })
  return `<clipPath id="pu-sc-face"><circle r="${n(r)}"/></clipPath>${hung.join('')}`
}

export function pollScene(lines: string[], faces: SceneFace[]): string {
  if (lines.length === 0) return ''
  const last = lines.length - 1
  const desks = Array.from({ length: Math.min(last, DESKS.length) }, (_, i) => i)
  const [left] = at(0, D)
  const [right] = at(W, 0)
  const [, top] = at(0, 0, H)
  const [, bottom] = at(W, D)
  const box4 = [left - 8, top - 8, right - left + 16, bottom - top + 16].map(n).join(' ')
  // Painted far to near, whatever order the story lights them in.
  const painted = [...desks].sort((a, b) => DESKS[a]![0] + DESKS[a]![1] - DESKS[b]![0] - DESKS[b]![1])
  return `<section class="pu-scene" style="--last:${last};--beat:${BEAT}s" aria-label="Introduction">
<svg viewBox="${box4}" aria-hidden="true"><defs><radialGradient id="pu-sc-glow"><stop offset="0" stop-color="#FFE0A3" stop-opacity=".55"/><stop offset="1" stop-color="#FFE0A3" stop-opacity="0"/></radialGradient></defs>
${room('#1D2A23', '#141D18', '#18221C')}<g class="pu-sc-lit">${room('#E9DFCB', '#CFE6D8', '#E4F5EC')}</g>
<g class="pu-sc-guest">${portraits(faces.length > 0 ? faces : [{ name: '', avatarKey: null }])}</g>
${painted.map(desk).join('\n')}</svg>
<ol>${lines.map((l, i) => `<li style="--b:${i}"${i === last ? ' class="pu-sc-last"' : ''}>${escapeHtml(l)}</li>`).join('')}</ol>
</section>`
}

export const SCENE_CSS = `
.pu-scene{background:#0F1512;color:#FAFAF7;border-radius:var(--pu-radius-lg);padding:1rem 1rem 1.25rem;margin:0 0 1.5rem}
.pu-scene svg{display:block;width:100%;max-width:34rem;margin:0 auto}
.pu-scene ol{list-style:none;margin:.75rem 0 0;padding:0;display:grid;text-align:center;
  font-family:var(--pu-font-display);font-size:1.125rem;line-height:1.4}
.pu-sc-tick,.pu-sc-bot{transform-box:fill-box;transform-origin:center}
@media(prefers-reduced-motion:no-preference){
  .pu-scene li{grid-area:1/1;opacity:0;animation:pu-sc-line var(--beat) calc(var(--b)*var(--beat)) both}
  .pu-scene li.pu-sc-last{animation:pu-sc-in .6s calc(var(--b)*var(--beat)) both}
  .pu-sc-desk{animation:pu-sc-wake .7s calc(var(--b)*var(--beat)) both}
  .pu-sc-bot{animation:pu-sc-work .5s calc(var(--b)*var(--beat)) 8 alternate ease-in-out}
  .pu-sc-tick{animation:pu-sc-pop .4s calc((var(--b) + .75)*var(--beat)) both}
  .pu-sc-lit,.pu-sc-guest{animation:pu-sc-in 1s calc(var(--last)*var(--beat)) both}
}
@keyframes pu-sc-line{0%,100%{opacity:0}12%,90%{opacity:1}}
@keyframes pu-sc-in{from{opacity:0}to{opacity:1}}
@keyframes pu-sc-wake{from{opacity:.16}to{opacity:1}}
@keyframes pu-sc-work{from{transform:translateY(0)}to{transform:translateY(-4px)}}
@keyframes pu-sc-pop{from{opacity:0;transform:scale(.2)}to{opacity:1;transform:scale(1)}}
`
