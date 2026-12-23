const byId = id => document.getElementById(id);
const topics = ['All news', 'Models', 'Research', 'Products', 'Business', 'Policy', 'Robotics'];
const publishers = {
  'The Verge': ['#6323ed', 'V'], WIRED: ['#101010', 'W'], 'MIT Technology Review': ['#151515', 'TR'],
  'Ars Technica': ['#ef4e18', 'arstechnica'], 'IEEE Spectrum': ['#0469a5', 'ieee'],
  'MIT News': ['#a31f34', 'M'], ScienceDaily: ['#164b84', 'S'], OpenAI: ['#101413', 'openai'],
  'Google DeepMind': ['#306afa', 'google'], 'Google AI': ['#3979ed', 'google'],
  'Hugging Face': ['#dd8500', 'huggingface'], NVIDIA: ['#608e04', 'nvidia'],
};
const saved = new Map(JSON.parse(localStorage.getItem('saved') || '[]').map(story => [story.url, story]));
let stories = [];
let updated = 0;
let savedView = false;
let topic = topics[0];
let limit = 12;
let noticeTimer;
let loading = true;
let lastCheck = 0;
let feedWarning = '';
const checkInterval = 5 * 60 * 1000;

function notify(message) {
  clearTimeout(noticeTimer);
  byId('notice').textContent = message;
  byId('notice').hidden = false;
  noticeTimer = setTimeout(() => { byId('notice').hidden = true; }, 3200);
}

function age(timestamp) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function updateTimes() {
  if (updated) byId('updated').textContent = `Updated ${age(updated)}`;
  const overdue = updated && Date.now() - updated >= 60 * 60 * 1000;
  const warning = [overdue && 'Publisher checks are delayed. Showing the last available snapshot.', feedWarning].filter(Boolean).join(' ');
  if (byId('warning').textContent !== warning) byId('warning').textContent = warning;
  byId('warning').hidden = !warning || savedView;
  byId('updated').classList.toggle('stale', !!warning);
  for (const time of document.querySelectorAll('time')) time.textContent = age(Date.parse(time.dateTime));
}

const artwork = new Map();
function drawArtwork(media, source) {
  const [, brand] = publishers[source];
  if (!artwork.has(source)) {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 740;
    const context = canvas.getContext('2d');
    const hue = { OpenAI: 163, 'Hugging Face': 24, NVIDIA: 90, WIRED: 344, 'The Verge': 254,
      'MIT News': 348, 'IEEE Spectrum': 191, 'MIT Technology Review': 26 }[source] ?? 216;
    const base = context.createLinearGradient(0, 0, 800, 740);
    base.addColorStop(0, `hsl(${hue} 90% 22%)`);
    base.addColorStop(.45, `hsl(${hue + 15} 95% 6%)`);
    base.addColorStop(1, `hsl(${hue + 29} 86% 10%)`);
    context.fillStyle = base;
    context.fillRect(0, 0, 1200, 740);
    for (const [offset, tilt, phase, brightness] of [[-100, -240, 1, .55], [160, -340, 0, 1], [570, -230, 1, .48], [850, -340, 0, 1], [1010, -330, -.2, .7]]) {
      for (let line = 0; line < 360; line++) {
        const progress = line / 360;
        const glint = (1 - progress) ** 3 * brightness;
        const shade = glint * (line % 5 === 0 ? 1.2 : .83);
        const ribbon = context.createLinearGradient(0, 0, 1200, 0);
        for (const stop of [0, .3, .65, 1]) {
          const glow = .65 + .35 * Math.cos(stop * 6 + progress * 4 + phase * 3);
          ribbon.addColorStop(stop, `hsl(${hue + 30 * stop - 18 * progress} 84% ${7 + 68 * glow * shade}% / .8)`);
        }
        context.strokeStyle = ribbon;
        context.lineWidth = 1.5;
        context.beginPath();
        context.moveTo(-10, offset + line * .42);
        context.bezierCurveTo(450, offset + 200 * phase + line * 1.55,
          690, offset + tilt - 360 + line * .4, 1210, offset + tilt + line * 1.25);
        context.stroke();
      }
    }
    const pixels = context.getImageData(0, 0, 1200, 740);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const grain = (Math.random() - .5) * 13;
      for (let channel = 0; channel < 3; channel++) pixels.data[index + channel] += grain;
    }
    context.putImageData(pixels, 0, 0);
    artwork.set(source, canvas.toDataURL('image/jpeg', .93));
  }
  const art = new Image();
  art.alt = '';
  art.src = artwork.get(source);
  const label = document.createElement('span');
  label.className = `art-brand${source.length > 9 ? ' long' : ''}`;
  label.setAttribute('aria-hidden', 'true');
  if (brand.length > 2) label.append(logo(brand));
  label.append(source);
  media.prepend(art, label);
}

function logo(brand) {
  const icon = new Image();
  icon.alt = '';
  icon.src = `./${brand}.svg`;
  return icon;
}

function updateCount() {
  byId('count').textContent = saved.size;
  byId('count').hidden = !saved.size;
}

function bookmark(button, story) {
  const active = saved.has(story.url);
  button.setAttribute('aria-pressed', active);
  button.title = active ? 'Remove from saved' : 'Save article';
  button.setAttribute('aria-label', `${button.title}: ${story.title}`);
  button.onclick = () => {
    if (active) saved.delete(story.url);
    else saved.set(story.url, story);
    localStorage.setItem('saved', JSON.stringify([...saved.values()]));
    updateCount();
    if (savedView) render();
    else bookmark(button, story);
    notify(active ? 'Removed from saved' : 'Article saved');
  };
}

function article(story, featured = false) {
  const card = byId('article').content.firstElementChild.cloneNode(true);
  const media = card.querySelector('.media');
  if (story.image) {
    const image = new Image();
    image.alt = '';
    image.loading = featured ? 'eager' : 'lazy';
    image.onerror = () => { image.remove(); drawArtwork(media, story.source); };
    image.src = story.image;
    media.append(image);
  } else drawArtwork(media, story.source);
  if (featured) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.innerHTML = '<i data-lucide="sparkles"></i> Featured';
    media.append(tag);
  }
  const [color, brand] = publishers[story.source];
  const mark = card.querySelector('.mark');
  mark.style.setProperty('--mark', color);
  mark.setAttribute('aria-hidden', 'true');
  mark.append(brand.length > 2 ? logo(brand) : brand);
  card.querySelector('strong').textContent = story.source;
  const time = card.querySelector('time');
  time.dateTime = new Date(story.published).toISOString();
  time.title = new Date(story.published).toLocaleString();
  time.textContent = age(story.published);
  const link = card.querySelector('a');
  link.href = story.url;
  link.textContent = story.title;
  card.querySelector('p').textContent = story.summary;
  bookmark(card.querySelector('.bookmark'), story);
  return card;
}

function resetFilters() {
  byId('search').value = '';
  byId('source').value = '';
  topic = topics[0];
  byId('topics').scrollLeft = 0;
  render(true);
}

function render(reset = false) {
  if (reset) limit = 12;
  const source = byId('source').value;
  const query = byId('search').value.trim().toLowerCase();
  const filtered = !!(query || source || topic !== topics[0]);
  byId('source-label').textContent = source || 'All sources';
  byId('source').parentElement.classList.toggle('active', !!source);
  for (const button of byId('topics').children) button.setAttribute('aria-pressed', button.textContent === topic);
  const pool = savedView ? [...saved.values()].reverse() : stories;
  const results = pool.filter(story => (!source || story.source === source)
    && (topic === topics[0] || topic === story.topic)
    && (!query || `${story.title} ${story.summary} ${story.source}`.toLowerCase().includes(query)));
  const lead = !filtered && !savedView && results.length > 1
    ? results.find(story => story.topic === 'Models' && story.summary && results[0].published - story.published < 86400000) || results[0]
    : null;
  byId('featured').replaceChildren(...(lead ? [article(lead, true)] : []));
  byId('section-title').textContent = filtered ? `${results.length} ${results.length === 1 ? 'story' : 'stories'}`
    : savedView ? 'Saved stories' : 'Latest stories';
  const rest = results.filter(story => story !== lead);
  const container = byId('stories');
  container.replaceChildren(...rest.slice(0, limit).map(story => article(story)));
  byId('more').hidden = rest.length <= limit;
  if (!results.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    const message = document.createElement('p');
    message.textContent = !savedView && !stories.length ? (loading ? 'Fetching headlines...' : 'No news available.')
      : filtered ? 'No matching stories.' : 'No saved stories yet.';
    empty.append(message);
    if (filtered || savedView) {
      const action = document.createElement('button');
      action.textContent = filtered ? 'Clear filters' : 'Browse news';
      action.onclick = filtered ? resetFilters : () => switchTab(false);
      empty.append(action);
    }
    container.append(empty);
  }
  lucide.createIcons();
}

function switchTab(showSaved) {
  savedView = showSaved;
  byId('feed').setAttribute('aria-pressed', !showSaved);
  byId('saved').setAttribute('aria-pressed', showSaved);
  document.querySelector('h1').textContent = showSaved ? 'Saved' : 'AI News';
  byId('updated').hidden = showSaved;
  byId('refresh').hidden = showSaved;
  byId('warning').hidden = showSaved || !byId('warning').textContent;
  resetFilters();
}

function setLayout(layout) {
  byId('stories').classList.toggle('list', layout === 'list');
  for (const mode of ['list', 'grid']) byId(mode).setAttribute('aria-pressed', layout === mode);
  localStorage.setItem('layout', layout);
}

function setTheme(dark) {
  document.documentElement.classList.toggle('dark', dark);
  const theme = byId('theme');
  theme.title = dark ? 'Light mode' : 'Dark mode';
  theme.setAttribute('aria-label', theme.title);
  theme.innerHTML = dark ? '<i data-lucide="sun"></i>' : '<i data-lucide="moon"></i>';
  localStorage.setItem('theme', dark ? 'dark' : 'light');
  lucide.createIcons();
}

async function fetchNews(manual) {
  const button = byId('refresh');
  const previous = updated;
  lastCheck = Date.now();
  loading = true;
  button.disabled = true;
  button.querySelector('span').textContent = 'Refreshing...';
  byId('stories').setAttribute('aria-busy', true);
  let warning = '';
  try {
    const version = manual ? lastCheck : Math.floor(lastCheck / checkInterval);
    const response = await fetch(`./news.json?t=${version}`, {
      cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('Feed unavailable');
    const data = await response.json();
    if (data.updated < updated) {
      warning = feedWarning;
      if (manual) notify('No newer snapshot available.');
      return;
    }
    const urls = new Set(stories.map(story => story.url));
    const added = data.stories.filter(story => !urls.has(story.url)).length;
    stories = data.stories;
    updated = data.updated;
    const missing = data.sources.filter(source => !source.available);
    if (missing.length) warning = `Could not update ${missing.map(source => source.name).join(', ')}. Showing available stories.`;
    if (manual && missing.length < data.sources.length) {
      notify(added ? `${added} new ${added === 1 ? 'story' : 'stories'}` : `No new stories. Sources checked ${age(updated)}.`);
    }
  } catch {
    warning = 'Could not refresh the news. Check your connection and try again.';
    if (!updated) byId('updated').textContent = 'Offline';
  } finally {
    loading = false;
    feedWarning = warning;
    byId('stories').setAttribute('aria-busy', false);
    button.disabled = false;
    button.querySelector('span').textContent = 'Refresh news';
    updateTimes();
    if (!savedView && (!previous || updated > previous)) render();
  }
}

function checkForUpdates() {
  updateTimes();
  if (!document.hidden && !loading && Date.now() - lastCheck >= checkInterval) fetchNews(false);
}

for (const name of topics) {
  const button = document.createElement('button');
  button.textContent = name;
  button.setAttribute('aria-pressed', name === topic);
  button.onclick = () => {
    topic = name;
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    render(true);
  };
  byId('topics').append(button);
}
for (const name of Object.keys(publishers).sort()) byId('source').add(new Option(name, name));
byId('refresh').onclick = () => fetchNews(true);
byId('feed').onclick = () => switchTab(false);
byId('saved').onclick = () => switchTab(true);
byId('theme').onclick = () => setTheme(!document.documentElement.classList.contains('dark'));
byId('search').oninput = byId('source').onchange = () => render(true);
byId('grid').onclick = () => setLayout('grid');
byId('list').onclick = () => setLayout('list');
byId('more').onclick = () => { limit += 12; render(); };
setLayout(localStorage.getItem('layout') || 'grid');
setTheme(localStorage.getItem('theme') === 'dark');
updateCount();
setInterval(checkForUpdates, 30000);
document.addEventListener('visibilitychange', checkForUpdates);
fetchNews(false);