// Pulls comments, likes and sub count from YouTube and writes data.json for the jar page.
// Run on a schedule (every ~15 min). Needs Node 18+.
//
//   YT_API_KEY=... YT_CHANNEL_ID=UC... node fetch-youtube.mjs
//
// It keeps the old data.json and remembers when each comment was first seen
// (firstSeen). The page uses that, not the comment's post time, so a comment
// never gets "eaten" before anyone had a chance to see it in the jar.

import { readFile, writeFile } from 'node:fs/promises';

const KEY = process.env.YT_API_KEY;
const CHANNEL = process.env.YT_CHANNEL_ID;
const OUT = new URL('./data.json', import.meta.url);
const BLOCKED = new URL('./blocked.txt', import.meta.url);
const RECENT_VIDEOS = 15;      // look for comments on this many of the newest videos
const NEWEST_VIDEO_PAGES = 5;  // newest video gets up to 500 comments per run (in case it blows up)
const KEEP_COMMENTS = 2000;    // cap file size

if (!KEY || !CHANNEL) { console.error('Set YT_API_KEY and YT_CHANNEL_ID'); process.exit(1); }

async function yt(path, params) {
  const url = new URL('https://www.googleapis.com/youtube/v3/' + path);
  for (const [k, v] of Object.entries({ ...params, key: KEY })) url.searchParams.set(k, v);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

/* ---------- filtering ----------
   Swearing is fine. Slurs, spam links, and anything in blocked.txt are not. */
const deleet = s => s.toLowerCase()
  .replace(/[0@4]/g, m => ({ '0': 'o', '@': 'a', '4': 'a' }[m]))
  .replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/[5$]/g, 's').replace(/7/g, 't');
const squash = s => deleet(s).replace(/[^a-z]/g, '');                 // "s l u r" -> "slur"
const tokens = s => deleet(s).split(/[^a-z]+/).filter(Boolean);
const single = s => s.replace(/(.)\1+/g, '$1');                       // "slllur" -> "slur"

// Built-in slur list. Stored as ROT13 so the actual words aren't sitting in the repo in plain text.
const rot13 = s => s.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97));
const SLURS = [
  'avttre', 'avttn', 'snttbg', 'snt', 'qlxr', 'genaal', 'furznyr', 'ergneq', 'puvax', 'tbbx',
  'fcvp', 'xvxr', 'jrgonpx', 'ornare', 'pbba', 'gbjryurnq', 'enturnq', 'cnxv',
].map(rot13);

// normal words that happen to contain a slur
const INNOCENT = /\b(fire[ -]?)?(retardants?|retardation)\b|\bsnigger\w*|\bscunthorpe\b/gi;

function hasWord(text, w) {
  text = text.replace(INNOCENT, ' ');
  for (const t of tokens(text)) {
    if (t === w || t === w + 's' || t === w + 'z') return true;
    if (w.length >= 5 && (t.startsWith(w) || single(t).startsWith(single(w)))) return true;
  }
  return w.length >= 6 && squash(text).includes(w);   // catches spaced-out versions of longer ones
}

const rules = { words: [], users: new Set(), ids: new Set() };
try {
  for (const raw of (await readFile(BLOCKED, 'utf8')).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(word|user|comment)\s*:\s*(.+)$/i);
    if (!m) continue;
    const [, kind, value] = m;
    if (kind.toLowerCase() === 'word') rules.words.push(squash(value));
    if (kind.toLowerCase() === 'user') rules.users.add(value.replace(/^@/, '').toLowerCase());
    if (kind.toLowerCase() === 'comment') rules.ids.add(value.trim());
  }
} catch {}

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|gg|io|ly|xyz|ru|tk)\b)/i;
function allowed(c) {
  if (rules.ids.has(c.id)) return false;
  if (rules.users.has(c.author.replace(/^@/, '').toLowerCase())) return false;
  if (LINK.test(c.text)) return false;                 // links are almost always spam
  const text = c.text + ' ' + c.author;
  if ([...SLURS, ...rules.words].some(w => w && hasWord(text, w))) return false;
  return true;
}

/* ---------- fetch ---------- */
let old = { comments: [] };
try { old = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
const seen = new Map(old.comments.map(c => [c.id, c.firstSeen]));
const now = new Date().toISOString();

// channel stats + uploads playlist
const ch = (await yt('channels', { part: 'statistics,contentDetails', id: CHANNEL })).items[0];
const uploads = ch.contentDetails.relatedPlaylists.uploads;

// newest videos
// (a brand-new channel with no uploads has no playlist yet, and YouTube answers 404)
let videoIds = [];
try {
  const pl = await yt('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 50 });
  videoIds = pl.items.map(i => i.contentDetails.videoId);
} catch (e) {
  if (!e.message.startsWith('playlistItems: 404')) throw e;
  console.log('no videos yet');
}

// likes across those videos
let likes = 0;
if (videoIds.length) {
  const vids = await yt('videos', { part: 'statistics', id: videoIds.join(',') });
  for (const v of vids.items) likes += Number(v.statistics.likeCount || 0);
}

// top-level comments on the newest videos (YouTube already leaves out ones held for review)
const fresh = [];
for (const [n, vid] of videoIds.slice(0, RECENT_VIDEOS).entries()) {
  let pageToken;
  for (let page = 0; page < (n === 0 ? NEWEST_VIDEO_PAGES : 1); page++) {
    try {
      const res = await yt('commentThreads', { part: 'snippet', videoId: vid, maxResults: 100, order: 'time', textFormat: 'plainText', ...(pageToken && { pageToken }) });
      for (const t of res.items) {
        const s = t.snippet.topLevelComment.snippet;
        fresh.push({
          id: t.id,
          videoId: vid,
          author: s.authorDisplayName.replace(/^@/, ''),
          text: s.textOriginal,
          publishedAt: s.publishedAt,
          firstSeen: seen.get(t.id) || now,
        });
      }
      pageToken = res.nextPageToken;
      if (!pageToken || res.items.every(t => seen.has(t.id))) break; // nothing new past here
    } catch (e) { console.warn('skipping', vid, e.message); break; } // comments off, etc.
  }
}

// merge with old so eaten history survives videos falling off the "recent" list,
// and re-check everything against blocked.txt so new rules apply to old comments too
const byId = new Map(old.comments.map(c => [c.id, c]));
for (const c of fresh) byId.set(c.id, c);
const all = [...byId.values()];
const comments = all.filter(allowed)
  .sort((a, b) => Date.parse(b.firstSeen) - Date.parse(a.firstSeen))
  .slice(0, KEEP_COMMENTS);

const subscribers = Number(ch.statistics.subscriberCount || 0);

// YouTube only gives totals for likes and subs, so record each new one as an event with the time we
// first saw it. The page drops these into the jar like comments, so everyone sees the same berries
// and mushrooms. (Capped per run so a viral spike doesn't make the file huge.)
const events = [...(old.events || [])];
if (old.likes != null) {
  const stamp = Date.now();
  const add = (type, n, cap) => { for (let k = 0; k < Math.min(n, cap); k++) events.push({ id: `${type}-${stamp}-${k}`, type, firstSeen: now }); };
  add('like', likes - old.likes, 40);
  add('sub', subscribers - (old.subscribers || 0), 20);
}

const data = {
  updated: now,
  subscribers,
  likes,
  commentCount: comments.length,
  comments,
  events: events.slice(-3000),
};
// don't rewrite the file (and make a commit) when nothing changed
const same = ({ updated, ...rest }) => JSON.stringify(rest);
if (same(data) === same(old)) { console.log('nothing new'); process.exit(0); }
await writeFile(OUT, JSON.stringify(data, null, 1));
console.log(`data.json: ${comments.length} comments (${all.length - comments.length} filtered), ${likes} likes, ${data.subscribers} subs`);
