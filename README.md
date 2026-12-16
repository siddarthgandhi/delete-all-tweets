# delete-all-tweets

Two small browser scripts that delete everything you've ever posted on X (Twitter): posts, replies and reposts.

- No API keys, no developer account, nothing to install. The scripts run in your browser's console using your own logged-in session.
- Handles rate limits on its own, and picks up where it left off if you close the tab.
- Works in Chrome, Firefox and other Chromium- or Firefox-based browsers.

> [!WARNING]
> **Deletion is permanent.** Download your archive first and keep it: it will be your only copy.
> Automated deletion is against X's terms of service. It's widely done, but use it at your own risk.

## Which script?

| Script | Uses | Deletes |
| --- | --- | --- |
| [`delete-all-tweets.js`](delete-all-tweets.js) | Your X data archive | **Everything** in the archive, however old |
| [`cleanup-timeline.js`](cleanup-timeline.js) | Your profile page | Whatever is still showing on your profile (roughly your latest ~3,200) |

X only shows roughly your most recent ~3,200 posts on your profile, so for a full wipe use the archive script first, then the cleanup script to catch anything posted after you requested the archive.

## 1. Delete everything using your archive

1. **Request your archive:** on x.com go to *Settings → Your account → Download an archive of your data*. It usually arrives within a day. Unzip it.
2. Open **https://x.com** in a desktop browser, logged in. Any page works.
3. Open the console: **⌘⌥J** in Chrome or **⌘⌥K** in Firefox (**Ctrl+Shift+J** / **Ctrl+Shift+K** on Windows and Linux).
4. Paste the whole of [`delete-all-tweets.js`](delete-all-tweets.js) and press **Enter**.
   Firefox blocks the first paste: type `allow pasting`, press Enter, then paste again.
5. In the panel that appears, choose `tweets.js` from the archive's `data/` folder, plus any `tweets-part1.js`, `tweets-part2.js`, … files.
6. Confirm, then leave the tab open and in front until the panel says it's finished.

Options at the top of the script:

- `DRY_RUN = true` lists what would be deleted without deleting anything.
- `NEWEST_FIRST = false` deletes oldest first.

## 2. Clean up what's left on your profile

1. Go to your profile's Replies tab: `https://x.com/<your-handle>/with_replies` (or the Posts tab).
2. Open the console, paste the whole of [`cleanup-timeline.js`](cleanup-timeline.js), press **Enter** and confirm.
3. It scrolls down by itself, deleting your posts and replies and undoing your reposts. Other people's posts on the page are left alone.
4. When it says it has reached the end, **refresh the page and run it again** until nothing is left.

## FAQ

**I closed the tab / it stopped.** Run the same script again. It remembers what's already gone and carries on.

**It says "Rate limited".** Normal for big accounts. It waits until X lets it continue, so just leave the tab open.

**My profile still says "N posts".** That counter is stored separately by X and is often wrong after mass deletes. If opening one of the leftover posts says "not found", it's already gone and the number catches up on its own, sometimes after days or weeks.

**Deleted posts still show in the iPhone/Android app.** That's the app's cache. Pull to refresh, force-quit the app, or log out and back in.

**Can I delete likes?** Not yet.

## How it works

The scripts call the same internal endpoints that x.com's own Delete and Undo repost buttons use, authenticated by your existing browser session. They look up the current endpoint IDs from X's web app at runtime, so they keep working through most of X's updates. If X changes something bigger, open an issue with the error from the console.

Nothing is sent anywhere except x.com, and progress is kept in your browser's `localStorage`.

## License

[MIT](LICENSE)
