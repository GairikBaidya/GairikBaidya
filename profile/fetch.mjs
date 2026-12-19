import { mkdir, readFile, writeFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('./config.json', import.meta.url)));
const token = process.env.GITHUB_TOKEN;
const publicMode = process.argv.includes('--public');
const api = 'https://api.github.com';

if (!token && !publicMode) {
  console.log('Set GITHUB_TOKEN to refresh GitHub data, or use --public for a public snapshot.');
  process.exit(0);
}

async function request(url, options = {}, authenticated = true) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'profile-cards' };
  if (token && authenticated) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers }, signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + ' for ' + new URL(url).pathname);
  return response;
}

function sumLanguages(groups) {
  const totals = {};
  for (const group of groups) {
    for (const [name, bytes] of Object.entries(group)) totals[name] = (totals[name] || 0) + bytes;
  }
  return Object.fromEntries(Object.entries(totals).sort(([a], [b]) => a.localeCompare(b)));
}

async function graph() {
  const query = `query($login: String!, $cursor: String) {
    user(login: $login) {
      followers { totalCount }
      contributionsCollection {
        totalCommitContributions totalPullRequestContributions totalIssueContributions
        contributionCalendar {
          totalContributions weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
      repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, privacy: PUBLIC) {
        totalCount pageInfo { hasNextPage endCursor }
        nodes { isFork name stargazerCount languages(first: 100) { edges { size node { name } } } }
      }
    }
  }`;
  const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  let cursor = null;
  let user;
  const repos = [];
  do {
    const response = await request(api + '/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { login: config.username, cursor } }),
    });
    const result = await response.json();
    if (result.errors || !result.data?.user) throw new Error('GitHub GraphQL could not return the profile data.');
    user = result.data.user;
    repos.push(...user.repositories.nodes);
    const page = user.repositories.pageInfo;
    cursor = page.hasNextPage ? page.endCursor : null;
  } while (cursor);

  const c = user.contributionsCollection;
  const calendar = c.contributionCalendar;
  const days = calendar.weeks.flatMap(w => w.contributionDays.map(d => ({
    date: d.date, count: d.contributionCount, level: levels.indexOf(d.contributionLevel),
  })));
  if (days.length < 350 || calendar.totalContributions !== days.reduce((sum, day) => sum + day.count, 0)) {
    throw new Error('GitHub GraphQL returned an incomplete contribution calendar.');
  }
  return {
    commits: c.totalCommitContributions, prs: c.totalPullRequestContributions, issues: c.totalIssueContributions,
    repos: user.repositories.totalCount, followers: user.followers.totalCount,
    stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0), days,
    languages: sumLanguages(repos.filter(r => !r.isFork && r.name.toLowerCase() !== config.username.toLowerCase())
      .map(r => Object.fromEntries(r.languages.edges.map(e => [e.node.name, e.size])))),
  };
}

async function publicSnapshot() {
  const user = encodeURIComponent(config.username);
  const json = async path => (await request(api + path)).json();
  const [person, markup] = await Promise.all([
    json('/users/' + user),
    request('https://github.com/users/' + user + '/contributions', { headers: { Accept: 'text/html' } }, false)
      .then(r => r.text()),
  ]);

  const counts = new Map();
  for (const tip of markup.matchAll(/<tool-tip\b[^>]*\bfor="(contribution-day-component-[^"]+)"[^>]*>([^<]+)<\/tool-tip>/g)) {
    const value = tip[2].trim().match(/^(No|[\d,]+) contributions? on /);
    if (value) counts.set(tip[1], value[1] === 'No' ? 0 : Number(value[1].replaceAll(',', '')));
  }
  const days = [...markup.matchAll(/<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*\bid="(contribution-day-component-[^"]+)"[^>]*\bdata-level="([0-4])"/g)]
    .map(([, date, id, level]) => ({ date, count: counts.get(id), level: Number(level) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (days.length < 350 || days.some(day => !Number.isInteger(day.count))) {
    throw new Error('GitHub’s public calendar format changed or the response was incomplete.');
  }

  const range = days[0].date + '..' + days.at(-1).date;
  async function count(endpoint, query) {
    const results = await json('/search/' + endpoint + '?per_page=1&q=' + encodeURIComponent(query));
    if (results.incomplete_results || !Number.isInteger(results.total_count)) throw new Error('Incomplete GitHub search count.');
    return results.total_count;
  }
  async function repositories() {
    const repos = [];
    for (let page = 1; ; page++) {
      const batch = await json('/users/' + user + '/repos?type=owner&per_page=100&page=' + page);
      repos.push(...batch);
      if (batch.length < 100) return repos;
    }
  }
  const [repos, commits, prs, issues] = await Promise.all([
    repositories(),
    count('commits', 'author:' + config.username + ' author-date:' + range),
    count('issues', 'is:pr author:' + config.username + ' created:' + range),
    count('issues', 'is:issue author:' + config.username + ' created:' + range),
  ]);
  const sources = repos.filter(r => !r.fork && r.language && r.name.toLowerCase() !== config.username.toLowerCase());
  const groups = [];
  for (let start = 0; start < sources.length; start += 6) {
    const batch = sources.slice(start, start + 6);
    groups.push(...await Promise.all(batch.map(repo => json('/repos/' + user + '/' + encodeURIComponent(repo.name) + '/languages'))));
  }
  return {
    commits, prs, issues, repos: person.public_repos, followers: person.followers,
    stars: repos.reduce((sum, repo) => sum + repo.stargazers_count, 0),
    days, languages: sumLanguages(groups),
  };
}

let profile;
if (publicMode) {
  profile = await publicSnapshot();
} else {
  try {
    profile = await graph();
  } catch (error) {
    console.warn(error.message + ' Trying GitHub’s public endpoints.');
    profile = await publicSnapshot();
  }
}
await mkdir(new URL('./data/', import.meta.url), { recursive: true });
await writeFile(new URL('./data/github.json', import.meta.url), JSON.stringify(profile, null, 2) + '\n');
console.log('Fetched ' + profile.days.length + ' contribution days and ' + Object.keys(profile.languages).length + ' languages.');
