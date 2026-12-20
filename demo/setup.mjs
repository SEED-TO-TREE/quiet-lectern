// Builds a throwaway set of projects for filming, outside the home folder so no user name shows in a path.
//   node demo/setup.mjs            create it (keeps an existing one)
//   node demo/setup.mjs --reset    put the projects and the demo shelf back to the start
// Nothing here touches the real shelf (data/library.json) or ~/.claude.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { planInstall } from '../lib/install-hooks.js';

export const ROOT = '/Users/Shared/quiet-lectern-demo', PORT = 5180, MARK = path.join(ROOT, '.quiet-lectern-demo');
const RULES = `# Demo project

- Always answer in English, in plain, complete sentences.
- Final answers: four to six short paragraphs of prose, with one small table when comparing things. No emoji.
- Work only with the files in this folder. Never mention the user, their name, their email or other folders.
`;
const FILES = {
  'travel-planner': { 'notes.md': `# Kyoto, three days in spring

- Two of us. We like walking, small museums and quiet mornings.
- We do not like queues or changing hotels.
- Arrive Friday at noon, leave Sunday at 18:00 from Kyoto Station.
- Must see: Fushimi Inari, the Philosopher's Path, one tea house.
- Budget for food: about 9,000 yen a day for both.
` },
  'recipe-app': { 'search.js': `// Find recipes by the ingredients at hand.
export function search(recipes, have) {
  const results = [];
  for (const r of recipes) {
    let hits = 0;
    for (const i of r.ingredients) if (have.indexOf(i) >= 0) hits++;
    if (hits > 0) results.push({ name: r.name, score: hits / r.ingredients.length });
  }
  return results.sort((a, b) => b.score - a.score);
}
`, 'recipes.json': JSON.stringify([{ name: 'Tomato pasta', ingredients: ['pasta', 'tomato', 'garlic'] }, { name: 'Omelette', ingredients: ['egg', 'butter', 'chive'] }, { name: 'Garlic bread', ingredients: ['bread', 'garlic', 'butter'] }], null, 2) + '\n' },
  'budget-tracker': { 'expenses.csv': `month,category,amount
Jan,Groceries,412
Jan,Transport,96
Jan,Eating out,188
Feb,Groceries,398
Feb,Transport,101
Feb,Eating out,264
Mar,Groceries,405
Mar,Transport,88
Mar,Eating out,331
` },
  'garden-log': { 'log.md': `# Balcony garden

- 3 May: sowed basil and lettuce. Moved the tomato outside.
- 10 May: basil up. Two tomato leaves turned yellow at the bottom.
- 17 May: lettuce is leggy and leans to the light. Watered every day.
- 24 May: more yellow tomato leaves, soil still wet from yesterday.
` },
};

function settings() {
  let mine = {}; try { mine = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), 'utf8')); } catch { /* none */ }
  const off = Object.fromEntries(Object.keys(mine.enabledPlugins || {}).map((k) => [k, false]));      // personal plugins change how answers read
  return planInstall({ enabledPlugins: off, statusLine: { type: 'command', command: 'echo demo' } }, `http://127.0.0.1:${PORT}/hook`);
}

if (process.argv.includes('--reset') && fs.existsSync(ROOT)) {
  if (!fs.existsSync(MARK)) { console.error(`${ROOT} was not made by this script; left alone.`); process.exit(1); }
  fs.rmSync(ROOT, { recursive: true });
}
if (fs.existsSync(ROOT) && !fs.existsSync(MARK)) { console.error(`${ROOT} already exists and was not made by this script; left alone.`); process.exit(1); }
fs.mkdirSync(ROOT, { recursive: true, mode: 0o700 }); fs.writeFileSync(MARK, 'made by Quiet Lectern demo/setup.mjs\n');
for (const [name, files] of Object.entries(FILES)) {
  const dir = path.join(ROOT, name); fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  for (const [f, text] of Object.entries({ 'CLAUDE.md': RULES, ...files })) if (!fs.existsSync(path.join(dir, f))) fs.writeFileSync(path.join(dir, f), text);
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify(settings(), null, 2) + '\n');
}
console.log(`Demo projects: ${ROOT}`);
