# The judges' path

Albedian runs on your own laptop: a Python service and a web app, with no account and no sign-in. These are the
README's Quick Start steps in the same order, with what to try once it is running. It was built and walked on
macOS 26 on an Apple silicon Mac. On Linux it was walked twice, on 30 November and on 1 December 2026: README's
install in an Ubuntu 24.04.5 x86-64 container on that Mac, to the sample night, with the browser on the Mac; a Linux
desktop browser, arm64 Linux and Windows have not been tried (CI runs the tests and the build on Ubuntu 24.04, never
the app).

## 1. What you need

Node 22 or later; pnpm 10.7.1 (without pnpm, `npm install -g pnpm@10.7.1` installs it);
[uv](https://docs.astral.sh/uv/); ffmpeg with ffprobe on the `PATH` (7.1 or later for iPhone HEIC photos; JPEG works
with any); a browser with WebGL 2. The app was tested in Chrome and in Safari on the iPhone simulator; desktop
Safari was not tested. Ubuntu 24.04's own ffmpeg is 6.1.1, so there an iPhone HEIC photo is refused until a newer
ffmpeg is installed; `pnpm field --check` says so.

## 2. Install and start

Run in order:

```bash
git clone https://github.com/glendonC/albedian.git
cd albedian
pnpm install
uv sync --compile-bytecode
uv run python scripts/prepare_api.py
uv run python scripts/fetch_music_sources.py
pnpm field --check
pnpm field
```

- `uv run python scripts/prepare_api.py` makes the service's Python ready once, so the first `pnpm field` starts as
  a later one does.
- `uv run python scripts/fetch_music_sources.py` fetches the music's 144 sample files (CC0 and CC BY 4.0, about
  262 MB) listed in [`data/music_sources.json`](../data/music_sources.json); without them the app runs and the
  music stays silent.
- `pnpm field --check` starts nothing and prints one line per need: fix any `MISSING` line first.
- `pnpm field` starts the API on 127.0.0.1:8000, the web app on http://localhost:5173 and the music sources server
  on 127.0.0.1:5199. A start that does not yet have the app's sample night solved by this version fetches and
  solves it before it says it is ready, for at most 7 minutes (the solve's own time limit); past that it is ready
  with Upload alone until the sample is made.
- What it downloads, measured from empty caches on the build Mac on 1 December 2026: the clone about 859 MB, pnpm's
  packages 167 MB, the Python packages 154 MB, the music 262 MB and the 5 MB sample photo, which the first
  `pnpm field` fetches; about 1.4 GB in all. uv uses Python 3.14 (`.python-version`) and fetches it during
  `uv sync` if the computer does not have it. After the clone, the install to `pnpm field --check` took 167 s,
  130 s of it the music, and the first `pnpm field` was ready in 51 s with the sample night made.

## 3. Try a sample night, or your own photo

When `pnpm field` says Albedian is ready, open http://localhost:5173 and press **Try a sample night**, beside
Upload: the finished reveal of TBOE PC Ohm's public-domain (CC0) photo
[Starry sky 2](https://commons.wikimedia.org/w/index.php?curid=178297645) from Wikimedia Commons, with its stars
named and its credit shown. Or press **Upload** and give it a night photo of your own.

## 4. On the reveal

- Everything the app draws carries one of four tags, each its own shape, with its word where the tag is printed:
  *Observed* for what was measured in the photo's own pixels; *Catalog matched* for a star tied to Gaia DR3 or
  Hipparcos only after the sky solution passes a check on stars held back from the fit; *Predicted* for what is
  worked out from a catalog and the photo's time, place or solution rather than measured in its pixels; *Simulated*
  for what the app draws.
- Where you meet each on the sample night, which opens already solved: its reveal shows *Catalog matched* and
  *Predicted* marks; a star's card shows how far above the noise the star was measured, under the *Observed* shape; Real sky and the flight
  are *Simulated*. The *Observed* marks of a solve in progress, the points of light measured in the photo, appear
  on the photo while a photo of your own solves.
- Tap a *Catalog matched* star for its card (the 3D view opens from a picked star, so pick one first), then
  **Go there**: it flies you out to the star and brings you to rest beside it,
  among the other stars at their catalog distances, everything tagged *Simulated*. **Back to Moment** (or Esc) brings
  you back to the view you left.
- On a photo you uploaded, **Restore** makes a restored copy and leaves the original as it was: it keeps the
  centre of each star on its star list and of bright areas as the camera recorded it, blends their edges
  into the sky, and smooths the rest with the grain, so a few faint stars or hot pixels the original shows,
  on some photos dozens, are missing, seen only zoomed in; a check then refuses a restored photo that shows a point
  of light the original does not, or in which a measured star's light changed, and you keep the original. The
  wipe compares Original and Restored, and Download saves the restored file with its provenance record. Not
  every photo comes back restored: see What to expect.
- When the stars of a photo do not solve and the file carries its time and place, **Show predicted sky** draws the
  sky that was above it then, labelled *Predicted* ([`docs/science/PREDICTED_SKY.md`](science/PREDICTED_SKY.md)).

## What to expect

- Many real night photos do not calibrate yet: at solve chain revision 46 (branch `kiro/sci-search` at `cad90ed96`, run on 2 December 2026) the product calibrated 25
  of 60 public test photos; an independent solver, astrometry.net, judged 16 of them correct and 4 imprecise, could
  not check the other 5, and found no photo solved to the wrong place and no false solve; on one disputed photo,
  `rp-a-12`, it calls two of the product's star names wrong
  ([`docs/science/REAL_PHOTO_BENCHMARK.md`](science/REAL_PHOTO_BENCHMARK.md)). The
  sample night is one that calibrates: astrometry.net confirmed all 38 of its catalog matched stars in the run at revision 46 (all 43 on 29 November, on main at `3d9b8f0fc`).
- Not every photo comes back restored. Of the 60 public test photos, the restore gives back 37 restored; 18
  come back as the original, because the restore's own check found a change it had made that it could not
  confirm as the camera's (on 12 it had smoothed lit foreground such as trees, rocks and buildings, on 6 it had
  smoothed stars it does not keep, such as trailed or soft ones); and 5 are not restored at all, because their
  sky is so close to black that its faintest noise is cut off. Measured on 2 December 2026 with the restore's
  code at revision 25.
- The iPhone companion ([`apps/ios`](../apps/ios/README.md)) was built and tested only in the iOS Simulator and in
  tests on a Mac, never on an iPhone. It was built with Xcode 26.6 and needs iOS 26; its README says how to build
  it, and what the simulator shows. The simulator has no camera or motion sensors, so the companion takes no
  photo there.
- Any phone's browser can open the app itself: `pnpm field --lan` prints a QR code to scan
  ([`docs/FIELD_USE.md`](FIELD_USE.md)). Use `--lan` only on a network you trust.
- Typed commands work offline; spoken input depends on the browser's own speech recognition. The optional Claude
  voice reading is off unless `ALBEDIAN_ENABLE_LIVE_CLAUDE=1` and `ANTHROPIC_API_KEY` are set.

## The tests

```bash
pnpm test
pnpm test:python
pnpm typecheck
```

`pnpm test:python` takes about three quarters of an hour on the build Mac, with only dots on screen as it goes.

How Kiro was used to build Albedian is in [`docs/KIRO.md`](KIRO.md).
