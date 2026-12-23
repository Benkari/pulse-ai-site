import { copyFile, cp, writeFile } from 'node:fs/promises';
import { collectNews } from './feeds.js';

const snapshot = await collectNews();
const available = snapshot.sources.filter(source => source.available).length;
if (!snapshot.stories.length) throw new Error('No headlines available; keeping the previous deployment.');

await cp('public', 'dist', { recursive: true });
await copyFile('node_modules/lucide/dist/umd/lucide.min.js', 'dist/lucide.js');
await copyFile('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', 'dist/dm-sans.woff2');
for (const brand of ['openai', 'google', 'huggingface', 'nvidia', 'ieee', 'arstechnica']) {
  await copyFile(`node_modules/simple-icons/icons/${brand}.svg`, `dist/${brand}.svg`);
}
await writeFile('dist/news.json', JSON.stringify(snapshot));
console.log(`Built ${snapshot.stories.length} stories from ${available}/${snapshot.sources.length} sources.`);