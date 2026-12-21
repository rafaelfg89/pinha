// A paisagem de papel: araucárias, nuvens e colinas em SVG, com as cores do tema.
// Mesmos desenhos do componente "v2/Site" no Figma e do site do Studio Araucária.

const LEAF = 'M-14 2C-16-4-10-8-6-6C-4-11 4-11 6-6C10-9 16-5 14 1C16 5 10 8 6 6C2 9-4 9-6 6C-10 8-15 6-14 2Z'
const LEAVES = [[22, 58, 0.9], [98, 58, 0.9], [12, 84, 0.95], [108, 84, 0.95], [31, 122, 0.75], [89, 122, 0.75]]
const BRANCHES = ['M60 78C46 77 32 71 24 60', 'M60 78C74 77 88 71 96 60', 'M60 110C42 108 22 100 12 86', 'M60 110C78 108 98 100 108 86', 'M60 140C50 138 40 133 33 124', 'M60 140C70 138 80 133 87 124']

/** Vai uma vez por página, antes de qualquer <use>. */
export const SYMBOLS = `<svg class="symbols" aria-hidden="true" focusable="false"><defs>
<symbol id="araucaria" viewBox="0 0 120 200"><g fill="currentColor"><path d="M57.4 40C57.8 96 56.2 150 53.6 194H66.4C63.8 150 62.2 96 62.6 40Z"/><path d="M44 199C52 194 57 186 60 174C63 186 68 194 76 199Z"/><path d="M10 44C16 33 28 31 36 34C40 22 52 17 60 20C68 17 80 22 84 34C92 31 104 33 110 44C100 51 84 49 76 47C70 53 50 53 44 47C36 49 20 51 10 44Z"/>${LEAVES.map(([x, y, s]) => `<path d="${LEAF}" transform="translate(${x} ${y}) scale(${s})"/>`).join('')}</g><g fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round">${BRANCHES.map(d => `<path d="${d}"/>`).join('')}</g></symbol>
<symbol id="cloud" viewBox="0 0 160 70"><path fill="currentColor" d="M14 62C2 62-2 48 8 41C6 30 18 22 28 27C32 13 50 8 60 18C68 4 92 2 100 18C112 10 130 16 130 31C144 29 156 40 152 52C152 60 146 64 138 64Z"/></symbol>
<filter id="paper-up" x="-5%" y="-30%" width="110%" height="160%"><feDropShadow dx="0" dy="-3" stdDeviation="4" flood-color="#161513" flood-opacity=".2"/></filter>
<filter id="paper-down" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#161513" flood-opacity=".22"/></filter>
</defs></svg>`

const tree = (x, y, height, className = 'tree') => `<use class="${className}" href="#araucaria" x="${x}" y="${y}" width="${height * 0.6}" height="${height}"/>`
const cloud = (x, y, width) => `<use class="cloud" href="#cloud" x="${x}" y="${y}" width="${width}" height="${width * 0.44}" filter="url(#paper-down)"/>`
const hill = (d, className) => `<path class="${className}" d="${d}" filter="url(#paper-up)"/>`

const RISING = ['M0 70C160 16 340 10 520 40C700 70 880 18 1060 24C1240 30 1360 64 1440 52V170H0Z', 'M0 104C200 60 400 66 620 100C840 134 1020 70 1220 76C1340 80 1410 96 1440 102V170H0Z', 'M0 134C240 112 480 116 720 132C960 148 1200 112 1440 124V170H0Z']
const FALLING = ['M0 40C160 70 340 16 540 24C720 32 880 84 1060 60C1240 36 1360 18 1440 30V170H0Z', 'M0 96C220 70 420 64 620 92C820 120 1020 66 1220 72C1340 76 1410 90 1440 96V170H0Z', 'M0 124C260 140 500 108 760 118C1000 128 1220 108 1440 126V170H0Z']

/** Faixa de colinas entre duas seções. `trees` planta as araucárias no topo. */
export function hills(kind, trees = false) {
  const [paths, colors] = kind === 'to-forest' ? [RISING, ['hill-butter', 'hill-sage', 'hill-forest']] : [FALLING, ['hill-sage', 'hill-butter', 'hill-paper']]
  const grove = trees ? [tree(120, -46, 96), tree(216, -22, 64), tree(980, -60, 104), tree(1090, -22, 72), tree(1310, -24, 90)].join('') : ''
  return `<svg class="hills hills--${kind}" viewBox="0 0 1440 160" aria-hidden="true" focusable="false">${hill(paths[0], colors[0])}${grove}${hill(paths[1], colors[1])}${hill(paths[2], colors[2])}</svg>`
}

/** A janela de papel da abertura, com o leitor. */
export function heroScene(alt) {
  const frame = 'M28 0H572Q600 0 600 28V732Q600 760 572 760H28Q0 760 0 732V28Q0 0 28 0ZM60 720Q40 720 40 700V214Q40 172 82 168Q88 124 138 124Q156 84 208 90Q236 52 300 56Q364 52 392 90Q444 84 462 124Q512 124 518 168Q560 172 560 214V700Q560 720 540 720Z'
  return `<svg class="hero__scene" viewBox="-40 -10 690 830" role="img" aria-label="${alt}">
<defs><clipPath id="hero-window"><path d="M28 0H572Q600 0 600 28V732Q600 760 572 760H28Q0 760 0 732V28Q0 0 28 0Z"/></clipPath></defs>
<g clip-path="url(#hero-window)">
<rect class="sky" width="600" height="760"/>
<circle class="sun-halo" cx="300" cy="290" r="190" opacity=".22"/><circle class="sun" cx="300" cy="290" r="150" opacity=".55"/><circle class="sun" cx="300" cy="290" r="112" filter="url(#paper-down)"/>
<g class="drift">${cloud(392, 196, 130)}</g><g class="drift drift--slow">${cloud(74, 262, 96)}</g>
${hill('M0 430C70 392 130 372 200 392C262 410 300 368 360 352C430 334 500 372 600 392V820H0Z', 'hill-sage')}
${tree(392, 284, 70, 'tree tree--far')}${tree(438, 306, 46, 'tree tree--far')}
${hill('M0 470C80 440 150 432 230 458C310 484 370 420 460 424C530 428 570 450 600 462V820H0Z', 'hill-forest')}
${tree(486, 282, 176)}${tree(52, 352, 116)}
${hill('M0 600C110 574 210 586 300 604C400 624 500 588 600 596V820H0Z', 'hill-ember')}
${hill('M0 648C110 616 230 622 330 634C430 646 520 622 600 632V820H0Z', 'hill-card')}
<image href="/assets/img/art-reading.webp" x="70" y="262" width="452" height="452"/>
</g>
<path class="frame" d="${frame}" fill-rule="evenodd" filter="url(#paper-down)"/>
${cloud(-26, 120, 160)}${cloud(452, 66, 176)}${cloud(-30, 684, 216)}${cloud(400, 694, 240)}
</svg>`
}

/** O entardecer do convite final. */
export function closingScene() {
  return `<svg class="closing__scene" viewBox="0 0 1200 560" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
<circle class="sun" cx="930" cy="220" r="150" opacity=".14"/><circle class="sun" cx="930" cy="220" r="108" opacity=".3"/><circle class="sun" cx="930" cy="220" r="72"/>
<g class="drift">${cloud(1010, 110, 120)}</g><g class="drift drift--slow">${cloud(760, 250, 140)}</g>
${hill('M0 410C160 360 300 370 440 400C600 434 760 360 920 364C1040 368 1130 390 1200 400V600H0Z', 'hill-butter')}${tree(1040, 266, 140)}${tree(700, 300, 84)}
${hill('M0 460C140 430 280 432 420 456C580 484 720 420 880 426C1020 432 1120 456 1200 466V600H0Z', 'hill-sage')}${tree(90, 372, 96)}
${hill('M0 516C200 490 380 500 600 520C800 538 1000 496 1200 508V600H0Z', 'hill-ember')}
</svg>`
}
