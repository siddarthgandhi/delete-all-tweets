// delete-all-tweets.js
// Deletes every post, reply and repost listed in your X (Twitter) data archive.
// Paste into the browser console on x.com while logged in. See README.md for full steps.
//
// Runs from your own logged-in session, so no API keys are needed. Progress is saved in
// localStorage: if the tab closes or it stops, run it again and it skips what's already gone.
// Deletion is PERMANENT. Keep your archive as a backup.

(async () => {
  // ---------- Options ----------
  const DRY_RUN = false;      // true = only list what would be deleted, delete nothing
  const NEWEST_FIRST = true;  // false = delete oldest first
  const DELAY_MS = 1200;      // pause between deletes
  const STORE_KEY = "tweetDeleter.done";
  const FALLBACK_QUERY_ID = "VaenaVgh5q5ih7kvyVjgtg"; // DeleteTweet id, used if auto-detect fails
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
  panel.innerHTML = `
    <b>Delete all tweets${DRY_RUN ? " (DRY RUN)" : ""}</b>
    <p style="margin:8px 0">Pick tweets.js (and any tweets-partN.js) from your archive's <code>data/</code> folder.</p>
    <input type="file" multiple accept=".js,.json" id="td-files" />
    <div id="td-status" style="margin-top:10px;white-space:pre-wrap"></div>
    <button id="td-stop" style="margin-top:10px">Stop</button>`;
  document.body.appendChild(panel);
  const status = (msg) => {
    panel.querySelector("#td-status").textContent = msg;
  };
  panel.querySelector("#td-stop").onclick = () => {
    stopped = true;
    status("Stopping…");
  };

  // ---------- Read archive ----------
  const files = await new Promise((resolve) => {
    panel.querySelector("#td-files").onchange = (e) => resolve([...e.target.files]);
  });

  const ids = [];
  for (const f of files) {
    const text = await f.text();
    let data;
    try {
      data = JSON.parse(text.slice(text.indexOf("=") + 1)); // strip "window.YTD.tweets.part0 ="
    } catch {
      status(`Couldn't parse ${f.name}. Is it data/tweets.js from the archive?`);
      return;
    }
    for (const item of data) {
      const t = item.tweet || item;
      if (t?.id_str) ids.push(t.id_str);
    }
  }
  // Tweet ids increase over time, so sorting ids sorts by date.
  const todo = [...new Set(ids)]
    .filter((id) => !done.has(id))
    .sort((a, b) => (BigInt(a) < BigInt(b) ? 1 : -1) * (NEWEST_FIRST ? 1 : -1));
  status(`Found ${ids.length} tweets in archive, ${todo.length} left to delete.`);
  if (DRY_RUN) {
    console.log("Would delete:", todo);
    return;
  }
  if (!todo.length) return;
  if (!confirm(`Permanently delete ${todo.length} tweets? This cannot be undone.`)) {
    status("Cancelled.");
    return;
  }

  // ---------- Find current DeleteTweet query id from the web app's JS ----------
  let queryId = FALLBACK_QUERY_ID;
  try {
    const srcs = [...document.scripts].map((s) => s.src).filter((s) => /client-web.*\.js/.test(s));
    for (const src of srcs) {
      const js = await (await fetch(src)).text();
      const m = js.match(/queryId:"([^"]+)",operationName:"DeleteTweet"/);
      if (m) {
        queryId = m[1];
        break;
      }
    }
  } catch (e) {
    console.warn("Query id auto-detect failed, using fallback", e);
  }
  console.log("DeleteTweet queryId:", queryId);

  // ---------- Delete loop ----------
  async function deleteTweet(id) {
    const res = await fetch(`${location.origin}/i/api/graphql/${queryId}/DeleteTweet`, {
      method: "POST",
      credentials: "include",
      headers: {
        authorization: `Bearer ${BEARER}`,
        "x-csrf-token": ct0,
        "content-type": "application/json",
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
      },
      body: JSON.stringify({ variables: { tweet_id: id, dark_request: false }, queryId }),
    });
    if (res.status === 429) {
      const reset = Number(res.headers.get("x-rate-limit-reset")) * 1000;
      return { rateLimited: true, waitMs: reset ? Math.max(reset - Date.now(), 5000) : 15 * 60e3 };
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok && !body.errors) return { ok: true };
    // 144 = "No status found" → already deleted / not found; count as done
    if (body.errors?.some((e) => e.code === 144 || /not found|No status/i.test(e.message))) return { ok: true };
    return { ok: false, error: `${res.status} ${JSON.stringify(body.errors || body).slice(0, 200)}` };
  }

  let deleted = 0;
  const failed = [];
  for (let i = 0; i < todo.length && !stopped; i++) {
    const id = todo[i];
    let attempt = 0;
    while (!stopped) {
      const r = await deleteTweet(id).catch((e) => ({ ok: false, error: String(e) }));
      if (r.rateLimited) {
        const until = new Date(Date.now() + r.waitMs).toLocaleTimeString();
        status(`Rate limited. Waiting until ~${until}…\n${deleted} deleted, ${todo.length - i} left.`);
        await sleep(r.waitMs);
        continue;
      }
      if (r.ok) {
        done.add(id);
        deleted++;
        break;
      }
      if (++attempt >= 3) {
        failed.push({ id, error: r.error });
        console.warn("Failed", id, r.error);
        break;
      }
      await sleep(5000 * attempt);
    }
    if (i % 25 === 0) saveDone();
    status(`Deleted ${deleted} / ${todo.length}` + (failed.length ? `, ${failed.length} failed` : ""));
    await sleep(DELAY_MS);
  }
  saveDone();
  status(
    `${stopped ? "Stopped" : "Finished"}. Deleted ${deleted}, failed ${failed.length}.` +
      (failed.length ? "\nFailed ids are in the console; run again to retry." : "")
  );
  if (failed.length) console.table(failed);
})();
