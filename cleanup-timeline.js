// cleanup-timeline.js
// Deletes whatever is still on your own profile timeline (posts and replies) and undoes reposts.
// No archive needed. Use it on its own, or after delete-all-tweets.js to catch anything the
// archive missed. Paste into the browser console on your own x.com profile. See README.md.
//
// X only loads a limited number of items per visit (roughly your most recent ~3,200), so
// refresh and run it again until nothing is left.

(async () => {
  // ---------- Options ----------
  const DELAY_MS = 1200;      // pause between deletes
  const SCROLL_WAIT_MS = 2500; // time for X to load more after each scroll
  const MAX_IDLE_SCROLLS = 8;  // stop after this many scrolls with nothing new
  const STORE_KEY = "tweetDeleter.done"; // shared with delete-all-tweets.js
  const FALLBACK_IDS = { DeleteTweet: "VaenaVgh5q5ih7kvyVjgtg", DeleteRetweet: "iQtK4dl5hBmXewYZuEOKVw" };
  // Public bearer token used by the x.com web app itself (same for every user).
  const BEARER =
    "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

  if (!/(^|\.)(x|twitter)\.com$/.test(location.hostname)) {
    alert("Run this in the console of an x.com tab where you're logged in.");
    return;
  }
  const ct0 = document.cookie.match(/(?:^|; )ct0=([^;]+)/)?.[1];
  if (!ct0) {
    alert("Couldn't find your session (ct0 cookie). Are you logged in?");
    return;
  }
  const handle = document
    .querySelector('a[data-testid="AppTabBar_Profile_Link"]')
    ?.getAttribute("href")
    ?.slice(1)
    .toLowerCase();
  if (!handle) {
    alert("Couldn't work out your handle. Make sure the left sidebar (with Profile) is visible.");
    return;
  }
  if (location.pathname.toLowerCase().split("/")[1] !== handle) {
    alert(`Open your own profile first (x.com/${handle}/with_replies), then run this again.`);
    return;
  }
  if (!confirm(`Permanently delete every post and reply by @${handle} on this timeline, and undo your reposts?`)) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = new Set(JSON.parse(localStorage.getItem(STORE_KEY) || "[]"));
  const saveDone = () => localStorage.setItem(STORE_KEY, JSON.stringify([...done]));
  let stopped = false;

  // ---------- UI ----------
  document.getElementById("tweet-deleter")?.remove();
  const panel = document.createElement("div");
  panel.id = "tweet-deleter";
  panel.style.cssText =
    "position:fixed;top:16px;right:16px;z-index:99999;width:340px;padding:16px;" +
    "background:#111;color:#eee;font:14px/1.4 system-ui;border:1px solid #444;border-radius:12px;" +
    "box-shadow:0 8px 30px rgba(0,0,0,.5)";
  panel.innerHTML = `<b>Timeline cleanup: @${handle}</b>
    <div id="td-status" style="margin-top:10px;white-space:pre-wrap">Starting…</div>
    <button id="td-stop" style="margin-top:10px">Stop</button>`;
  document.body.appendChild(panel);
  const status = (msg) => (panel.querySelector("#td-status").textContent = msg);
  panel.querySelector("#td-stop").onclick = () => {
    stopped = true;
    status("Stopping…");
  };

  // ---------- Find current GraphQL query ids from the web app's JS ----------
  const queryIds = { ...FALLBACK_IDS };
  try {
    const srcs = [...document.scripts].map((s) => s.src).filter((s) => /client-web.*\.js/.test(s));
    const want = new Set(Object.keys(queryIds));
    for (const src of srcs) {
      if (!want.size) break;
      const js = await (await fetch(src)).text();
      for (const op of [...want]) {
        const m = js.match(new RegExp(`queryId:"([^"]+)",operationName:"${op}"`));
        if (m) {
          queryIds[op] = m[1];
          want.delete(op);
        }
      }
    }
  } catch (e) {
    console.warn("Query id auto-detect failed, using fallbacks", e);
  }
  console.log("Query ids:", queryIds);

  async function gql(op, variables) {
    const qid = queryIds[op];
    const res = await fetch(`${location.origin}/i/api/graphql/${qid}/${op}`, {
      method: "POST",
      credentials: "include",
      headers: {
        authorization: `Bearer ${BEARER}`,
        "x-csrf-token": ct0,
        "content-type": "application/json",
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
      },
      body: JSON.stringify({ variables, queryId: qid }),
    });
    if (res.status === 429) {
      const reset = Number(res.headers.get("x-rate-limit-reset")) * 1000;
      return { rateLimited: true, waitMs: reset ? Math.max(reset - Date.now(), 5000) : 15 * 60e3 };
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok && !body.errors) return { ok: true };
    if (body.errors?.some((e) => e.code === 144 || /not found|No status/i.test(e.message))) return { ok: true };
    return { ok: false, error: `${res.status} ${JSON.stringify(body.errors || body).slice(0, 200)}` };
  }

  let deleted = 0;
  let unreposted = 0;
  const failed = [];
  const report = (extra = "") =>
    status(
      `Deleted ${deleted}, undid ${unreposted} reposts` +
        (failed.length ? `, ${failed.length} failed` : "") +
        (extra ? `\n${extra}` : "")
    );

  async function runJob(job) {
    const variables =
      job.op === "DeleteRetweet"
        ? { source_tweet_id: job.id, dark_request: false }
        : { tweet_id: job.id, dark_request: false };
    for (let attempt = 1; !stopped; attempt++) {
      const r = await gql(job.op, variables).catch((e) => ({ ok: false, error: String(e) }));
      if (r.rateLimited) {
        report(`Rate limited. Waiting until ~${new Date(Date.now() + r.waitMs).toLocaleTimeString()}…`);
        await sleep(r.waitMs);
        attempt--;
        continue;
      }
      if (r.ok) {
        if (job.op === "DeleteRetweet") unreposted++;
        else {
          deleted++;
          done.add(job.id);
        }
        job.article.style.opacity = "0.25";
        return;
      }
      if (attempt >= 3) {
        failed.push({ op: job.op, id: job.id, error: r.error });
        console.warn("Failed", job, r.error);
        return;
      }
      await sleep(5000 * attempt);
    }
  }

  // ---------- Scan, delete, scroll ----------
  const seenArticles = new Set();
  let idle = 0;
  while (!stopped && idle < MAX_IDLE_SCROLLS) {
    const jobs = [];
    const seenBefore = seenArticles.size;
    for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
      // The first status link that wraps a <time> is the article's own permalink.
      const link = [...article.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector("time"));
      const m = link?.getAttribute("href").match(/^\/([^/]+)\/status\/(\d+)/);
      if (!m) continue;
      const author = m[1].toLowerCase();
      const id = m[2];

      const ctx = article.querySelector('[data-testid="socialContext"]');
      const ctxHref = ctx?.closest("a")?.getAttribute("href")?.toLowerCase();
      const isMyRepost =
        !!ctx && author !== handle && (ctxHref === `/${handle}` || /you (reposted|retweeted)/i.test(ctx.textContent));

      const key = (isMyRepost ? "rt:" : "") + id;
      if (seenArticles.has(key)) continue;
      seenArticles.add(key);

      if (isMyRepost) jobs.push({ op: "DeleteRetweet", id, article });
      // Retry even ids marked done: a visible item may not really be gone.
      else if (author === handle) jobs.push({ op: "DeleteTweet", id, article });
    }

    const grew = seenArticles.size > seenBefore;
    for (const job of jobs) {
      if (stopped) break;
      await runJob(job);
      report();
      await sleep(DELAY_MS);
    }
    if (jobs.length) saveDone();

    idle = grew ? 0 : idle + 1; // stop after several scrolls that turn up nothing new
    window.scrollBy(0, window.innerHeight * 0.8);
    report("Scrolling for more…");
    await sleep(SCROLL_WAIT_MS);
  }
  saveDone();
  report(
    (stopped ? "Stopped." : "Reached the end of what X loaded.") +
      "\nRefresh the page and run again to check for anything left." +
      (failed.length ? "\nFailed items are in the console." : "")
  );
  if (failed.length) console.table(failed);
})();
