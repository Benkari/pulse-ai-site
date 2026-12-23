import { XMLParser } from 'fast-xml-parser';
import { compile } from 'html-to-text';

export const feeds = [
  ['The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'],
  ['WIRED', 'https://www.wired.com/feed/tag/ai/latest/rss'],
  ['MIT Technology Review', 'https://www.technologyreview.com/topic/artificial-intelligence/feed/'],
  ['Ars Technica', 'https://arstechnica.com/ai/feed/'],
  ['IEEE Spectrum', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss'],
  ['MIT News', 'https://news.mit.edu/rss/topic/artificial-intelligence2'],
  ['ScienceDaily', 'https://www.sciencedaily.com/rss/computers_math/artificial_intelligence.xml'],
  ['OpenAI', 'https://openai.com/news/rss.xml'],
  ['Google DeepMind', 'https://deepmind.google/blog/rss.xml'],
  ['Google AI', 'https://blog.google/technology/ai/rss/'],
  ['Hugging Face', 'https://huggingface.co/blog/feed.xml'],
  ['NVIDIA', 'https://blogs.nvidia.com/feed/'],
];

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
const text = compile({
  wordwrap: false,
  selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }],
});
const list = value => [value ?? []].flat();
const valueOf = field => typeof field === 'string' ? field : field?.['#text'] || '';
const clean = field => text(valueOf(field).slice(0, 8000)).replace(/\s+/g, ' ').trim();

function webUrl(value) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (key.startsWith('utm_')) url.searchParams.delete(key);
  }
  return url.href;
}

function imageFor(item) {
  const media = [item['media:content'], item['media:thumbnail'], item.enclosure].flat();
  for (const file of media) {
    if (file?.['@_url'] && !/audio|video/.test(file['@_type'] || file['@_medium'])) {
      return webUrl(file['@_url']);
    }
  }
  const html = valueOf(item.content || item['content:encoded'] || item.description);
  for (const match of html.matchAll(/<img\b[^>]*?\ssrc=["']([^"']+)/gi)) {
    if (!/emoji|gravatar|pixel|wp-smiley/.test(match[1])) return webUrl(match[1].replaceAll('&amp;', '&'));
  }
  return null;
}

const relevant = /\b(ai|artificial intelligence|machine learning|chatgpt|openai|deepmind|anthropic|claude|gemini|deepseek|gpt|llms?|neural networks?|language models?|generative|robot\w*|vibe.cod\w*|copilot|chatbots?|grok|mistral|deepfake\w*|data centers?)\b/i;
const topics = {
  Robotics: /\b(robot\w*|humanoid\w*|self-driving|autonomous vehicles?|drones?)\b/i,
  Policy: /\b(law\w*|regulat\w*|government|safety|polic\w*|copyright|senate|ban\w*|congress|court|sues?|ethics|legislation)\b/i,
  Business: /\b(fund\w*|rais\w*|billion|million|acqui\w*|invest\w*|partnership|deal|startup\w*|revenue|ipo|shares|layoffs?|market\w*|valuation)\b/i,
  Models: /\b(llms?|models?|chatgpt|gpt|claude|gemini|deepseek|llama|grok|mistral|reasoning)\b/i,
  Research: /\b(science|scientists?|stud\w*|research\w*|engineers?|experiment\w*|neural|datasets?|benchmarks?|discover\w*)\b/i,
};

function topicFor(title, description, source) {
  for (const part of [title, description]) {
    for (const [topic, pattern] of Object.entries(topics)) {
      if (pattern.test(part)) return topic;
    }
  }
  return ['ScienceDaily', 'MIT News', 'Google DeepMind'].includes(source) ? 'Research' : 'Products';
}

export function parseFeed(xml, source) {
  const document = parser.parse(xml);
  const entries = list(document.rss?.channel?.item ?? document.feed?.entry);
  const stories = [];
  for (const item of entries.slice(0, 35)) {
    const link = list(item.link).find(entry => !entry['@_rel'] || entry['@_rel'] === 'alternate');
    const url = webUrl(link?.['@_href'] || valueOf(link));
    const published = Date.parse(item.pubDate || item.published || item.updated);
    if (!url || !Number.isFinite(published) || published > Date.now() + 60000) continue;
    const title = clean(item.title);
    const summary = clean(item.description || item.summary || item.content || item['content:encoded']);
    if (!title || (!['OpenAI', 'Google DeepMind', 'Hugging Face', 'Google AI'].includes(source)
      && !relevant.test(`${title} ${summary} ${url.split('/').pop()}`))) continue;
    stories.push({ title, url, source, published, summary: summary.slice(0, 600),
      image: imageFor(item), topic: topicFor(title, summary, source) });
    if (stories.length === 15) break;
  }
  return stories;
}

const cache = new Map();

export async function collectNews(request = fetch) {
  const sources = await Promise.all(feeds.map(async ([name, url]) => {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const stories = parseFeed(await response.text(), name);
      if (!stories.length) throw new Error('No usable entries');
      cache.set(name, { stories, updated: Date.now() });
      return { name, available: true };
    } catch (error) {
      console.warn(`${name}: ${error.message}`);
      return { name, available: false };
    }
  }));
  const batches = [...cache.values()];
  const articles = batches.flatMap(batch => batch.stories).sort((first, second) => second.published - first.published);
  const seen = new Set();
  const stories = articles.filter(({ url, title }) => {
    const key = title.toLowerCase();
    if (seen.has(url) || seen.has(key)) return false;
    seen.add(url);
    seen.add(key);
    return true;
  });
  return { sources, stories, updated: Math.max(0, ...batches.map(batch => batch.updated)) };
}