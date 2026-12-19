import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import * as icons from 'simple-icons';

const readmePath = new URL('../README.md', import.meta.url);
const directory = new URL('./skills/', import.meta.url);
const skills = JSON.parse(await readFile(new URL('./skills.json', import.meta.url), 'utf8'));
const readme = await readFile(readmePath, 'utf8');
const block = /<!-- skills:start -->[\s\S]*?<!-- skills:end -->/;
if (!block.test(readme)) throw new Error('README.md is missing the skills markers.');

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const files = new Map();
const rows = [];
for (const [category, entries] of Object.entries(skills)) {
  const images = [];
  for (const [index, [label, logo, accent, monogram]] of entries.entries()) {
    const id = label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replace(/-$/, '');
    const filename = id + '.svg';
    if (files.has(filename)) throw new Error('Duplicate skill: ' + label);
    const icon = logo ? icons['si' + logo] : null;
    if (logo && !icon) throw new Error('Unknown icon: ' + logo);
    const color = '#' + (accent || icon?.hex || '6366b5');
    const ink = ['#000000', '#181717', '#010101', '#000020', '#013243', '#150458'].includes(color.toLowerCase()) ? '#546478' : color;
    const mark = monogram || label.split(/[^A-Za-z0-9]+/).map(word => word[0] || '').join('').slice(0, 3).toUpperCase();
    const width = 48 + Math.ceil(7.5 * label.length);
    const accessible = escape(label);
    const graphic = icon
      ? `<path d="${icon.path}" transform="translate(12 10) scale(.75)" fill="${ink}"/>`
      : `<rect x="9" y="8" width="24" height="22" rx="5" fill="${ink}" opacity=".15"/><text x="21" y="19" class="monogram" fill="${ink}">${escape(mark)}</text>`;
    files.set(filename, `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="38" viewBox="0 0 ${width} 38" role="img" aria-labelledby="title">
<title id="title">${accessible}</title>
<style>
.chip{fill:#f6f8fa;stroke:#d8dee4}.label{fill:#24292f;font:600 13px system-ui,sans-serif}
.monogram{font:700 9px system-ui,sans-serif;text-anchor:middle;dominant-baseline:central}
.icon{transform-box:fill-box;transform-origin:center;animation:nod 5.3s ease-in-out ${(index * .27).toFixed(2)}s infinite}
@keyframes nod{0%,24%,100%{transform:translateY(0) rotate(0)}8%{transform:translateY(-2px) rotate(-10deg)}16%{transform:translateY(0) rotate(6deg)}}
@media(prefers-color-scheme:dark){.chip{fill:#18212b;stroke:#354354}.label{fill:#edf2f8}}
@media(prefers-reduced-motion:reduce){.icon{animation:none}}
</style>
<rect class="chip" x=".5" y="2.5" width="${width-1}" height="33" rx="8"/>
<g class="icon">${graphic}</g>
<text class="label" x="39" y="23.5">${accessible}</text>
</svg>
`);
    images.push(`<img src="profile/skills/${filename}" alt="${accessible}" height="30">`);
  }
  rows.push(`<p><strong>${escape(category)}</strong><br>\n${images.join(' ')}\n</p>`);
}

await mkdir(directory, { recursive: true });
for (const [filename, svg] of files) await writeFile(new URL(filename, directory), svg);
for (const filename of await readdir(directory)) {
  if (/^[a-z0-9-]+\.svg$/.test(filename) && !files.has(filename)) await unlink(new URL(filename, directory));
}
await writeFile(readmePath, readme.replace(block, () => '<!-- skills:start -->\n\n' + rows.join('\n\n') + '\n\n<!-- skills:end -->'));
console.log(`Rendered ${files.size} animated skills in ${rows.length} categories.`);
