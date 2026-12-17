# Gorpus jar website

Likes, comments, and subscribes fall into a jar and pile up (real physics, so they tumble, stack, and get knocked around). Every so often Gorpus's hand pushes down through the pile, grabs a fistful, and eats it (CHOMP, crumbs, screen shake). Anyone can search "Gorpus's stomach" to see when their comment got eaten. Visitors can drag stuff around, tap the glass to knock things over, or tap a comment or sub to read it on a little note.

## Files

- `index.html`: the whole site. With no `data.json` it runs in **demo mode** (fake viewers, sped-up feedings, buttons to add stuff, go viral, force a feeding, or starve him).
- `vendor/matter.min.js`: the physics library ([Matter.js](https://brm.io/matter-js/), MIT license). Kept locally so the site doesn't depend on anyone else's server.
- `fetch-youtube.mjs`: grabs real data from YouTube and writes `data.json`. When `data.json` exists, the page uses it instead of demo mode.
- `blocked.txt`: words, users, and comment IDs that should never show up on the site.
- `.github/workflows/feed-the-jar.yml`: runs the fetch script every 15 minutes on GitHub.

Add `?demo` to the URL to force demo mode even when real data exists.

Double-clicking `index.html` works for demo mode. To test with a real `data.json`, run this inside `jar-site/` and open http://127.0.0.1:8000 (browsers won't load `data.json` from a double-clicked file):

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

## When Gorpus eats

He checks the jar every 5 minutes. How often he actually eats depends on how full the jar is. A "meal" is 8 comments and subs (likes are side dishes that get eaten along with them).

| In the jar | He eats again after |
| --- | --- |
| Fewer than 8 | 3 days (and only things that have sat at least 6 hours, so nobody's comment vanishes right after posting) |
| 8 | 2 hours |
| 16 | 1 hour |
| 48 | 20 minutes |
| 200+ | 5 minutes (the fastest he goes) |

Each feeding he eats **a quarter of the jar** (at least 3), plus some likes. A busy channel gets frequent big feedings ("Gorpus shoveled down 214 comments"); a quiet one gets a meal every few days.

**Hunger bar:** fills up as his next meal gets closer, so a fuller jar fills it faster. When it's full he eats. If the jar doesn't have a full meal and he's been waiting a long time, he gets angry and rattles the jar.

**Crowded jar:** when lots of stuff is waiting, new things come in smaller (down to 55% size) so more fits. The jar fills to the rim; the rest wait as "+N more piled up" and drop in as he eats.

**Everyone sees the same jar.** Comments, likes, and subs all carry the time the fetch script first saw them, and feedings follow fixed rules on a fixed clock. Every visitor (and every reload) gets the same contents, the same stomach list, and the same feeding times. Only the exact positions in the pile differ, since visitors can shove things around.

All of these numbers are in the `CONFIG` block at the top of the script in `index.html`.

## Keeping it clean

Swearing is allowed. Three layers keep out the rest:

1. **YouTube Studio:** Settings > Community. Use "Blocked words" for slurs only (not swears), and keep comment holding at the normal level, not strict. Anything YouTube holds for review never reaches the jar.
2. **Automatic:** comments with links get dropped (almost always spam), and so do common slurs (a built-in list in `fetch-youtube.mjs`, stored scrambled so the words aren't sitting in the repo).
3. **`blocked.txt`:** add `word:`, `user:` or `comment:` lines. Editing it on GitHub triggers a refresh right away, and the comment gets pulled out of the jar even for people who already have the page open.

## What the YouTube API can and can't give us

- **Comments:** yes, with the commenter's name. These are the main food.
- **Likes:** count only. YouTube never says who liked. The fetch script records each new like with a timestamp, and they show up as red cave berries.
- **Subscribers:** count only (rounded once you pass 1,000). Recorded the same way as likes; they show up as glowing mushrooms, labeled as mystery subs.

The fetch script uses about 20 of the free 10,000 daily API units per run, about 2,000 a day.

## Hosting: GitHub Pages (free)

1. The repo needs to be **public**. Free GitHub accounts can't use Pages on private repos, and private repos only get 2,000 free Actions minutes a month (this workflow uses about 2,900). The API key stays hidden in secrets either way.
2. YouTube Data API key: Google Cloud Console > new project > enable "YouTube Data API v3" > Credentials > Create API key. Restrict the key to the YouTube Data API.
3. Channel ID (starts with `UC`): youtube.com/account_advanced.
4. From inside this folder, add the secrets and turn the job on:
   ```bash
   gh secret set YT_API_KEY
   ```
   ```bash
   gh secret set YT_CHANNEL_ID
   ```
   ```bash
   gh variable set JAR_ENABLED --body true
   ```
   Until `JAR_ENABLED` exists the job skips quietly and the site stays in demo mode.
5. Settings > Pages > Deploy from branch > `main`, folder `/ (root)`.
6. Actions tab > "Feed the jar" > Run workflow, to test it once. After that it runs every 15 minutes on its own.

The site will be at `https://accolson25.github.io/jar-site/`. Later you can buy a domain like `feedinggorpus.com` (about $12 a year) and point it at the same site under Settings > Pages > Custom domain.

Things to know:

- GitHub's 15-minute schedule sometimes runs a few minutes late. That's fine here.
- If a public repo has no activity for 60 days, GitHub pauses scheduled workflows and emails you. One click turns it back on. As long as comments keep coming in, the bot's commits keep it active.
- Update `channelUrl` in `CONFIG` once the YouTube handle is final.

## Ideas for later

- Swap the placeholder SVG hand for the animator's Gorpus hand art.
- Hand-lettered title and jar label (scanned marker drawings) instead of fonts.
- Real chewing sounds recorded by Andrew and Nate instead of the generated ones.
- Milestone bar (100 / 500 / 1,000 subs) with the freedom each one unlocks.
- Gorpus "reads" one comment out loud (big text) before eating it.
- Screen-record a feeding for the end of episodes.
