import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const location = path => new URL(path, import.meta.url);
const config = JSON.parse(await readFile(location('./config.json')));
const require = createRequire(import.meta.url);
const font = await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'));
const cardDirectory = location('./cards/');
const expectedFiles = new Set();
const themes = {
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', squares: ['#F1E2DD','#F7C6BF','#F08A80','#E1141A','#9A0B10'],
    portrait: ['#f4c4b8','#eba19a','#e57570','#d44246','#b8242a','#9a0b10','#761117'], line: '#9A0B10' },
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', squares: ['#24100F','#5A0D12','#9A1218','#E1141A','#FF5A5E'],
    portrait: ['#4c1317','#731b20','#9a1f23','#b62c32','#d83d42','#f45458','#ff8784'], line: '#FF5A5E' },
};

const languageColors = {
  JavaScript: '#e4ad24', TypeScript: '#3178c6', Python: '#5788b1', HTML: '#ea593b', CSS: '#a66ce6',
  'Jupyter Notebook': '#e97926', Java: '#b56a33', Shell: '#699b37', Other: '#897f80',
};
const digits = new Intl.NumberFormat('en-US');
const dateFormat = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const hex = x => Math.round(x * 100) / 100;
const color = (t, level) => t.squares[Math.max(0, Math.min(4, level))];
const mark = (x, y, size, fill, radius = 3) => `<rect x="${hex(x)}" y="${hex(y)}" width="${size}" height="${size}" rx="${radius}" fill="${fill}"/>`;
const block = (x,y,w,h,fill,r = 10,stroke = null) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ' stroke="' + stroke + '"' : ''}/>`;
const path = (d, stroke, width = 2) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const animate = (body, delay = 0, kind = 'pop') => `<g class="${kind}" style="--delay:${hex(delay)}s">${body}</g>`;

let characters;
function label(value, x, y, size, fill, align = 'start') {
  const text = String(value);
  for (const char of text) characters.add(char);
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${align}">${esc(text)}</text>`;
}

function title(value, theme, x = 34, y = 55) {
  return mark(x, y - 23, 14, theme.squares[3]) + label(value, x + 28, y, 30, theme.text);
}

function icon(name, x, y, size, fill) {
  const entry = icons['si' + name[0].toUpperCase() + name.slice(1)];
  const fallback = {
    linkedin: 'M4 9v11M4 4v1m6 15V9m0 4c0-5 10-6 10 1v6',
    web: 'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
  };
  const shape = entry ? `<path fill="${fill}" d="${entry.path}"/>` : path(fallback[name] || 'm8 5-6 7 6 7m8-14 6 7-6 7', fill, 1.7);
  return `<g transform="translate(${x} ${y}) scale(${size / 24})">${shape}</g>`;
}

const css = embedded => `
@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${embedded}) format('woff2');font-weight:400}
text{font-family:JetBrains,monospace}
.pop,.drop,.flip,.branch,.sweep{transform-box:fill-box;transform-origin:center;animation-duration:12s;animation-iteration-count:infinite;animation-fill-mode:both;animation-delay:var(--delay);animation-timing-function:ease-out}
.pop{animation-name:pop}.drop{animation-name:drop}.flip{animation-name:flip}.branch{animation-name:branch;transform-origin:top}.sweep{animation-name:sweep;animation-delay:0s;opacity:0}
@keyframes pop{0%{opacity:0;transform:scale(.38)}10%,86%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(.38)}}
@keyframes drop{0%{opacity:0;transform:translateY(-36px)}10%,86%{opacity:1;transform:translateY(0)}94%,100%{opacity:0;transform:translateY(16px)}}
@keyframes flip{0%{opacity:0;transform:scaleX(.08)}10%,86%{opacity:1;transform:scaleX(1)}94%,100%{opacity:0;transform:scaleX(.08)}}
@keyframes branch{0%{opacity:0;transform:scaleY(0)}18%,86%{opacity:1;transform:scaleY(1)}94%,100%{opacity:0;transform:scaleY(0)}}
@keyframes sweep{0%,23%{opacity:0;transform:translateX(-250px)}27%{opacity:.7}39%,100%{opacity:0;transform:translateX(780px)}}
@media(prefers-reduced-motion:reduce){.pop,.drop,.flip,.branch,.sweep{animation:none}}
`;

const sample = {
  commits: 120, prs: 28, issues: 14, stars: 24, repos: 18, followers: 12,
  languages: { JavaScript: 38, TypeScript: 28, Python: 17, HTML: 10, CSS: 7 },
  days: Array.from({ length: 365 }, (_, index) => {
    const count = index > 92 && index < 108 ? 1 + index % 4 : index % 3 === 0 ? index % 5 : 0;
    return { date: new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10), count, level: count };
  }),
};
let data;
try {
  data = JSON.parse(await readFile(location('./data/github.json')));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  data = sample;
}
const isSample = data === sample;
const sampleTag = (theme, w) => isSample ? label('Sample data', w - 34, 53, 20, theme.muted, 'end') : '';

await mkdir(cardDirectory, { recursive: true });
async function card(id, width, height, description, draw, { versioned = false } = {}) {
  const variants = [];
  for (const [mode, theme] of Object.entries(themes)) {
    characters = new Set();
    const contents = draw(theme, mode);
    const embedded = characters.size ? (await subsetFont(font, [...characters].join(''), { targetFormat: 'woff2' })).toString('base64') : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="summary">
<title id="summary">${esc(description)}</title>
<style>${css(embedded)}</style>
${block(1,1,width-2,height-2,theme.card,20,theme.border)}
${contents}
</svg>\n`;
    variants.push({ svg, mode });
  }
  // Give each rendered portrait a distinct URL for GitHub's image cache.
  const fingerprint = versioned ? createHash('sha256').update(variants.map(({ svg }) => svg).join('')).digest('hex').slice(0, 12) : '';
  const cardId = versioned ? id + '-' + fingerprint : id;
  for (const { svg, mode } of variants) {
    const filename = cardId + '-' + mode + '.svg';
    expectedFiles.add(filename);
    await writeFile(new URL(filename, cardDirectory), svg);
  }
  return cardId;
}

const alphabet = {
  A:[14,17,17,31,17,17,17], B:[30,17,17,30,17,17,30], C:[14,17,16,16,16,17,14],
  D:[30,17,17,17,17,17,30], E:[31,16,16,30,16,16,31], F:[31,16,16,30,16,16,16],
  G:[14,17,16,23,17,17,15], H:[17,17,17,31,17,17,17], I:[31,4,4,4,4,4,31],
  J:[7,2,2,2,18,18,12], K:[17,18,20,24,20,18,17], L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17], N:[17,25,21,19,17,17,17], O:[14,17,17,17,17,17,14],
  P:[30,17,17,30,16,16,16], Q:[14,17,17,17,21,18,13], R:[30,17,17,30,20,18,17],
  S:[15,16,16,14,1,1,30], T:[31,4,4,4,4,4,4], U:[17,17,17,17,17,17,14],
  V:[17,17,17,17,17,10,4], W:[17,17,17,21,21,21,10], X:[17,17,10,4,10,17,17],
  Y:[17,17,10,4,4,4,4], Z:[31,1,2,4,8,16,31],
};
const pixelName = config.name.toUpperCase();
if (!/^[A-Z]{1,8}$/.test(pixelName)) throw new Error('The pixel header name must contain 1 to 8 letters.');

const portrait = await sharp(fileURLToPath(location('./avatar.jpg')))
  .rotate().resize(40, 40, { fit: 'cover', position: 'attention' })
  .greyscale().normalise().extractChannel(0).raw().toBuffer();
const polygon = config.avatarMask;
function inPortrait(x, y) {
  if (!polygon) return true;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const headerSummary = 'Pixel portrait of ' + config.fullName + ' | ' + config.role + ' | ' + config.location;
const headerId = await card('header', 1280, 420, headerSummary, (theme, mode) => {
  let photo = '';
  for (let x = 0; x < 40; x++) {
    let column = '';
    for (let y = 0; y < 40; y++) {
      if (!inPortrait((x + .5) / 40, (y + .5) / 40)) continue;
      const light = portrait[y * 40 + x];
      const shade = Math.min(6, Math.floor(light * 7 / 256));
      column += mark(47 + x * 8.5, 40 + y * 8.5, 7.35, theme.portrait[mode === 'light' ? 6 - shade : shade], 1.45);
    }
    photo += animate(column, x * .021);
  }

  const active = new Set();
  const start = Math.floor((51 - (pixelName.length * 6 - 1)) / 2);
  [...pixelName].forEach((letter, index) => {
    alphabet[letter].forEach((mask, row) => {
      for (let col = 0; col < 5; col++) if (mask & (16 >> col)) active.add((start + index * 6 + col) + ',' + (row + 2));
    });
  });
  let background = '', name = '', clip = '';
  for (let x = 0; x < 51; x++) {
    let column = '', ambient = '';
    for (let y = 0; y < 11; y++) {
      const px = 435 + x * 15.5, py = 72 + y * 15.5;
      const glow = (x * 37 + y * 43 + x * y * 13) % 89;
      background += mark(px, py, 12, theme.squares[0], 2.4);
      if (glow < 17) ambient += mark(px, py, 12, theme.squares[glow < 5 ? 2 : 1], 2.4);
      if (active.has(x + ',' + y)) {
        column += mark(px, py, 12, theme.squares[(x + y) % 8 === 0 ? 3 : 4], 2.4);
        clip += mark(px, py, 12, 'white', 2.4);
      }
    }
    background += animate(ambient, x * .012, 'flip');
    name += animate(column, .4 + x * .036);
  }
  return block(34, 26, 366, 368, theme.squares[0], 14, theme.border) + photo +
    `<defs><clipPath id="letters">${clip}</clipPath><linearGradient id="glint"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>` +
    background + name + `<g clip-path="url(#letters)"><rect class="sweep" x="460" y="70" width="124" height="170" fill="url(#glint)"/></g>` +
    label(config.fullName, 435, 303, 34, theme.text) + label(config.role, 435, 349, 27, theme.muted) +
    mark(436, 373, 11, theme.squares[3]) + label(config.location, 458, 385, 21, theme.muted);
}, { versioned: true });

function shortId(text) {
  let code = 2166136261;
  for (const char of text) code = Math.imul(code ^ char.codePointAt(0), 16777619);
  return (code >>> 0).toString(16).padStart(8, '0').slice(0, 7);
}

await card('about', 1280, 146 + config.about.length * 52, 'About Gairik: ' + config.about.map(([message]) => message).join('. '), theme => {
  const top = 127;
  let body = title('git log --graph', theme, 39, 59) +
    label('(HEAD -> ' + config.branch + ')', 1234, 59, 23, theme.line, 'end') +
    path('M38 83H1242', theme.border) +
    `<g class="branch" style="--delay:0s">${path('M49 105V' + (top + (config.about.length - 1) * 52), theme.squares[3], 3)}</g>`;
  for (const [i, [message, date]] of config.about.entries()) {
    const y = top + 52 * i;
    body += animate(mark(42, y - 11, 14, theme.squares[i === 0 ? 3 : 2]) +
      label(shortId(message), 78, y + 3, 23, theme.line) +
      label(message, 224, y + 4, 27, theme.text) +
      label(date, 1233, y + 4, 22, theme.muted, 'end'), .23 + i * .24);
  }
  return body;
});

await card('stack', 1280, 113 + Math.ceil(config.stack.length / 8) * 140, 'Stack: ' + config.stack.map(([name]) => name).join(', '), theme => {
  return title('Tech stack', theme, 39, 58) + config.stack.map(([name, logo], index) => {
    const x = 38 + index % 8 * 151, y = 87 + Math.floor(index / 8) * 140;
    const fill = index % 2 === 0 ? theme.squares[0] : theme.card;
    return animate(block(x,y,144,128,fill,12,theme.border) +
      icon(logo,x+52,y+22,39,theme.line) + label(name,x+72,y+96,17,theme.text,'middle'), .05 + index * .082,'flip');
  }).join('');
});

const metrics = [['Commits', data.commits], ['PRs', data.prs], ['Issues', data.issues], ['Stars', data.stars], ['Repos', data.repos]];
const describeMetrics = metrics.map(([name,n]) => name + ' ' + digits.format(n)).join(', ');
await card('stats', 630, 389, 'GitHub stats: ' + describeMetrics, theme => {
  const max = Math.max(...metrics.map(([,value]) => value), 1);
  const body = metrics.map(([name, value], i) => {
    const x = 78 + i * 118;
    const height = value === 0 ? 0 : Math.max(1, Math.round(8 * Math.log1p(value) / Math.log1p(max)));
    let cells = '';
    for (let y = 0; y < 8; y++) {
      for (let col = 0; col < 3; col++) {
        const left = x - 29 + col * 20, top = 303 - y * 20;
        cells += mark(left,top,17,theme.squares[0]);
        if (y < height) cells += animate(mark(left,top,17,color(theme, y % 3 + 2)), i * .12 + y * .09 + col * .026,'drop');
      }
    }
    return cells + animate(label(digits.format(value), x, 289 - (Math.max(0,height-1) * 20), 24, theme.text,'middle'), .64 + i * .11) +
      label(name,x,355,19,theme.muted,'middle');
  }).join('');
  return title('GitHub stats',theme) + sampleTag(theme,630) +
    label('Past year activity / public repo totals',34,90,19,theme.muted) + body;
});

const languages = Object.entries(data.languages).filter(([,bytes]) => bytes > 0)
  .sort(([a, bytesA],[b, bytesB]) => bytesB - bytesA || a.localeCompare(b));
if (languages.length > 6) {
  const other = languages.splice(5).reduce((sum, [, bytes]) => sum + bytes, 0);
  languages.push(['Other',other]);
}
const totalBytes = languages.reduce((sum,[,bytes]) => sum + bytes, 0);
const languageShares = languages.map(([name,bytes]) => ({ name, share: bytes / totalBytes * 100, count: Math.floor(bytes / totalBytes * 100) }));
const remainder = 100 - languageShares.reduce((sum, item) => sum + item.count, 0);
[...languageShares].sort((a,b) => (b.share % 1) - (a.share % 1)).slice(0, remainder).forEach(item => item.count++);
const fills = languageShares.flatMap(({name,count}) => Array(count).fill(languageColors[name] || languageColors.Other));
await card('languages', 630, 389, 'Languages: ' + languageShares.map(({name,count}) => name + ' ' + count + '%').join(', '), theme => {
  let grid = '';
  for (let i = 0; i < 100; i++) {
    const x = 35 + i % 10 * 24, y = 120 + Math.floor(i / 10) * 24;
    grid += mark(x,y,20,theme.squares[0]);
    if (fills[i]) grid += animate(mark(x,y,20,fills[i]), i * .017);
  }
  const legend = languageShares.map(({name,count},i) => {
    const y = 138 + i * 37;
    return animate(mark(308,y-14,13,languageColors[name] || languageColors.Other) +
      label(name,332,y,19,theme.text) + label(count + '%',594,y,19,theme.muted,'end'), .23 + i * .12);
  }).join('');
  return title('Languages',theme) + sampleTag(theme,630) + label('Public code by bytes',34,90,20,theme.muted) + grid +
    (legend || label('No reported language data',308,155,18,theme.muted));
});

const dayDate = day => new Date(day + 'T00:00:00Z');
const dayMs = 86_400_000;
const days = [...data.days].sort((a, b) => a.date.localeCompare(b.date));
const streaks = [];
let run = [];
for (const day of days) {
  if (day.count > 0 && (!run.length || dayDate(day.date) - dayDate(run.at(-1).date) === dayMs)) {
    run.push(day);
  } else {
    if (run.length) streaks.push(run);
    run = day.count > 0 ? [day] : [];
  }
}
if (run.length) streaks.push(run);
const longest = streaks.reduce((best, streak) => streak.length >= best.length ? streak : best, []);
const lastRun = streaks.at(-1) || [];
const lastActive = lastRun.at(-1);
const current = lastActive && dayDate(days.at(-1).date) - dayDate(lastActive.date) <= dayMs ? lastRun : [];
const streakText = streak => streak.length ?
  dateFormat.format(dayDate(streak[0].date)) + ' - ' + dateFormat.format(dayDate(streak.at(-1).date)) : '';
const dayCount = streak => streak.length + (streak.length === 1 ? ' day' : ' days');
const totalContributions = days.reduce((sum, day) => sum + day.count, 0);
const startDate = dayDate(days[0].date);
const firstSunday = startDate.getTime() - startDate.getUTCDay() * dayMs;
const months = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });

const streakSummary = `${totalContributions} contributions. Current streak: ${dayCount(current)}. Longest streak: ${dayCount(longest)}${longest.length ? ', ' + streakText(longest) : ''}.`;
await card('streak', 1280, 298, streakSummary, theme => {
  const highlight = new Map(longest.map((day,i) => [day.date,i]));
  let body = title('Contribution streak',theme,38,58) + sampleTag(theme,1280) +
    path('M906 81V258',theme.border);
  let lastMonth = '';
  for (const day of days) {
    const date = dayDate(day.date);
    const week = Math.floor((date - firstSunday) / (7 * dayMs));
    const x = 65 + week * 15.45, y = 118 + date.getUTCDay() * 17.5;
    const month = months.format(date);
    if (month !== lastMonth && (date.getUTCDate() < 8 || !lastMonth)) {
      if (week >= 3 || !lastMonth) body += label(month,x,103,16,theme.muted);
      lastMonth = month;
    }
    body += mark(x,y,12.5,theme.squares[0],2.3);
    if (day.count > 0) body += animate(mark(x,y,12.5,color(theme,day.level || 1),2.3), week * .024);
    if (highlight.has(day.date)) {
      const ring = `<rect x="${hex(x-.55)}" y="${hex(y-.55)}" width="13.6" height="13.6" rx="2.4" fill="${theme.squares[4]}" stroke="${theme.text}" stroke-width="1.4"/>`;
      body += animate(ring, 1.5 + highlight.get(day.date) * Math.min(.055, 1.5 / longest.length));
    }
  }
  body += label('Mon',30,146,14,theme.muted) + label('Wed',30,181,14,theme.muted) + label('Fri',30,216,14,theme.muted);
  for (const [i, [name, value, range]] of [
    ['Total contributions',digits.format(totalContributions),'Past year'],
    ['Current streak',current.length + ' d',streakText(current)],
    ['Longest streak',longest.length + ' d',streakText(longest)],
  ].entries()) {
    const y = 99 + i * 65;
    body += animate(label(name,927,y,19,theme.muted) + label(value,1242,y+2,27,theme.text,'end') +
      label(range,927,y+27,17,theme.line), .25 + i * .24);
  }
  return body + label('Less',65,270,16,theme.muted) +
    theme.squares.map((fill,i) => mark(122 + i * 17,257,12.5,fill,2)).join('') +
    label('More',216,270,16,theme.muted) + mark(322,257,12.5,theme.squares[4],2) +
    label('Longest streak',343,270,16,theme.muted);
});

await card('projects', 1280, 83, 'Selected projects', theme => title('Selected projects',theme,39,53));
for (const [index,[name,repo,description,language,tags]] of config.projects.entries()) {
  await card('project-' + (index+1),630,184,name + ': ' + description + ' ' + language + '. ' + tags.join(', '),theme => {
    const arrow = path('M571 48h23V25m0 0-28 28',theme.line,2.5);
    let tagX = 33;
    const pills = tags.map(tag => {
      const width = 17 * .62 * tag.length + 22;
      const result = block(tagX,134,hex(width),30,theme.squares[0],7) + label(tag,tagX+11,155,17,theme.muted);
      tagX += width + 10;
      return result;
    }).join('');
    return animate(mark(34,33,16,theme.squares[3]) + label(name,61,49,27,theme.text) + arrow,.07) +
      animate(label(description,34,94,19,theme.muted),.25) +
      animate(pills + mark(469,142,12,languageColors[language] || languageColors.Other) +
      label(language,490,154,17,theme.muted),.43);
  });
}

for (const [index,[name,logo]] of config.links.entries()) {
  await card('link-' + (index+1),302,89,name,theme =>
    animate(icon(logo,23,28,31,theme.line) + label(name,70,54,24,theme.text) +
      path('M259 35h18v18m0-18-19 19',theme.muted),.1 + index * .085,'flip'));
}

await card('footer', 1280, 152, 'git push origin ' + config.branch + '. Everything up-to-date.', theme => {
  let body = label('$ git push origin ' + config.branch,39,59,31,theme.text);
  for (let i = 0; i < 58; i++) {
    const x = 40 + i * 14;
    body += mark(x,94,10,theme.squares[0],2);
    body += animate(mark(x,94,10,color(theme,3 + i % 2),2),i * .025);
  }
  return body + animate(label('Everything up-to-date',1238,106,25,theme.line,'end'),1.55);
});

function picture(id, alt, size, href) {
  const prefix = 'profile/cards/' + id;
  const image = `<picture><source media="(prefers-color-scheme: dark)" srcset="${prefix}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="${prefix}-light.svg"><img alt="${esc(alt)}" src="${prefix}-light.svg" width="${size}%"></picture>`;
  return href ? `<a href="${esc(href)}">${image}</a>` : image;
}

const groups = [
  [picture(headerId, headerSummary, 100)],
  [picture('about', 'About: ' + config.about.map(([message]) => message).join('. '), 100)],
  [picture('stack', 'Tech stack: ' + config.stack.map(([name]) => name).join(', '), 100)],
  [picture('stats', 'GitHub stats: ' + describeMetrics + (isSample ? ' (sample data)' : ''), 49),
   picture('languages','Public code by language: ' + languageShares.map(({name,count}) => name + ' ' + count + '%').join(', ') + (isSample ? ' (sample data)' : ''),49)],
  [picture('streak', streakSummary + (isSample ? ' (sample data)' : ''),100)],
  [picture('projects','Selected projects',100)],
];
const projects = config.projects.map(([name,repo,description],i) =>
  picture('project-' + (i+1), name + ' - ' + description,49,'https://github.com/' + config.username + '/' + repo));
for (let index = 0; index < projects.length; index += 2) groups.push(projects.slice(index,index+2));
groups.push(config.links.map(([name,,url],i) => picture('link-' + (i+1),name,23,url)));
groups.push([picture('footer','git push origin ' + config.branch + '. Everything up-to-date.',100)]);
const readme = '<!-- Generated by profile/render.mjs. Edit profile/config.json to change profile content. -->\n\n' +
  groups.map(images => '<p align="center">\n' + images.join('\n') + '\n</p>').join('\n\n') + '\n';
await writeFile(location('../README.md'), readme);

for (const file of await readdir(cardDirectory)) {
  if (/^(header(?:-[a-f0-9]{12})?|about|stack|stats|languages|streak|projects|project-\d+|link-\d+|footer)-(dark|light)\.svg$/.test(file) && !expectedFiles.has(file)) {
    await unlink(new URL(file, cardDirectory));
  }
}
console.log('Rendered ' + expectedFiles.size + ' SVG cards' + (isSample ? ' with labeled sample data.' : ' with live GitHub data.'));
