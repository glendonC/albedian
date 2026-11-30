# Design: restoration and export for every upload

Requirements: `requirements.md` in this folder. Every line reference below was read at `main` `dcdbd65d`.
The local ffmpeg is 8.1.1; CI runs Ubuntu's 6.1.1 and a pinned 8.1 build (`.github/workflows/gates.yml`).

Labels: [tested] measured or run for this spec, with what it ran on; [verified] read at the named source;
[inference]; [proposed]; [open]; [decided 2026-11-11] a ruling by the lead on this spec, with its reason
(`requirements.md`, "Rulings by the lead"). The experiments behind every [tested] line were prototypes run on
2026-11-11 from the lane's ignored tool folder (`.lanetools/restore-0/`), one process at a time, on crops. They
are evidence for choices, not product code: each unit rebuilds what it needs test first.

## Overview

```
POST /api/media/{sha256}/restore  (kind: display_copy | restoration)        services/media/router.py
  job: a kind of the upload job runner, its media group (one slot)           services/media/jobs.py,
       child process, time bound                                              services/ingest/runner.py
     1  decode by the file's own colour tags -> linear light                  services/media/colour.py, decode.py
     2  confirmed stars and their footprints, on the original's own luma      services/media/stars.py
     3  noise table, per channel and intensity                                services/media/noise.py
     4  clips: register neighbours, merge only where they agree               services/media/temporal.py
     5  spatial noise reduction, footprints kept                              services/media/spatial.py
    5b  stills: coarse-scale chroma smoothing before dissolve, stars kept     services/media/chroma.py
     6  dissolve points the original does not confirm                         services/media/gate.py
     7  lift, bounded by noise and quantisation                               services/media/tone.py
     8  encode with the original's transfer; clips: frame times, audio copy   services/media/encode.py, clip_io.py
     9  gate, on the stored file decoded back; clips: in the restore pass     services/media/gate.py
    10  ready: link the variant and its records into place; else remove it    services/media/variants.py
GET variants, records, file, export, manifest                                services/media/router.py
```

A display copy runs steps 1, 8 and 10 only, with an exact comparison in place of the gate.

## Measured facts

What the experiments ran on: the five real phone night photos under `.cache/commons-southern/` (CC BY-SA, three
cameras; photos 1, 2 and 4 are one phone's night mode), as 768 px crops of the upper middle unless said otherwise;
one synthetic 768 px scene with known truth (sky gradient, 80 stars, a foreground with edges and fine texture,
signal dependent noise shared between neighbours); one synthetic clip built like the owner's; and the owner's three
distinct clips, as counts only.

- **M1, colour tags** [tested, five photos]. Four carry an ICC profile: three a 536 byte version 4 profile whose
  three curves are parametric type 3 with the sRGB parameters, one a version 2 profile with 1024 entry tables. One
  has no profile. All five say EXIF ColorSpace 1.
- **M2, noise depends on signal** [tested, five photos, 1024 px crops]. In linear light the fine-scale sigma rises
  1.5 to 10 times across the intensities of one crop, and more than 60 times on a crop that runs from dark ground
  to bright light. In code values it is flat for one camera (2.4 codes at every level) and rises about 2.4 times
  for another. The night mode photos mostly have 0.2 to 0.6 codes of fine noise, under one code step.
- **M3, no two parameter line** [tested, same crops]. A fit of variance = a x intensity + b in linear light misses
  by 20 to 96 percent (relative rms) and gives a negative b in most fits.
- **M4, neighbours share noise** [tested, same crops]. The correlation between neighbouring pixels in the flattest
  tenth of blocks is 0.22 to 0.73.
- **M5, the detector needs its noise calibrated** [tested, crops of photos 3, 4 and 5]. Called as the solve job
  calls it, the detector reports 480 to 806 point sources per crop (0.59 megapixels) and forced photometry confirms
  all but 2. The spread of its matched-filter response is 1.9 to 3.7 times the pixel sigma it divides by. With that
  spread as the noise, tile by tile, it reports 13 to 77 per crop on the five photos.
- **M6, the options table** [tested, synthetic scene and five crops]: section 5.
- **M7, the chosen filter end to end** [tested, synthetic scene and five crops, 16 bit store, variant threshold 6].
  Fine sky noise left: 1 to 12 percent of the original's. Unconfirmed points per crop before the dissolve passes:
  0, 2, 0, 2 and 8; passes needed: 0, 1, 0, 2 and 1; unconfirmed after them: 0 on every crop. On the synthetic
  scene: 51.2 dB against truth in the sky and 39.6 dB in the foreground, where the lift alone gives 38.3 and 38.7.
- **M8, 8 bits contour** [tested, photo 2's crop, no lift]. The same variant showed 50 unconfirmed points stored
  at 8 bits and 1 stored at 16 bits.
- **M9, a clipping lift invents points** [tested, photo 4's crop]. A plain gain of 4 clipped a bright object and
  the detector found 9 points on the flat top that the original did not confirm at those places.
- **M10, painted stars** [tested, five crops, 40 painted per crop, variant threshold 6]. With the detector's own
  statistic, refused of 40 by painted peak (codes of 255): photo 1: 7 at 4, 39 at 9, 40 at 14; photo 2: 25 at 3,
  40 at 6; photo 3: 0 at 9, 16 at 14; photo 4 (lifted 6.3 times): 0 at 14; photo 5: 9 at 6, 20 at 14. With the
  local background at the star scale removed first: photos 1, 2, 3 and 5: 38 to 40 at 6; photo 4: 31 at 9, 39 at
  14. That statistic flagged 11 to 137 points of the honest variants.
- **M11, thresholds** [tested, five crops, 8 bit variants]. Unconfirmed at variant thresholds 4.75, 6 and 8:
  photo 1: 4, 0, 0; photo 3: 0, 0, 0; photo 4: 5, 2, 0; photo 5: 10, 3, 0 (photo 2 is M8).
- **M12, flux** [tested, synthetic scene and five crops, footprints from each star's own profile]. Every confirmed
  star's flux on the variant, lift undone, was within 2.53 empty-aperture sigma of its flux on the original (worst
  per image: 0.57, 1.57, 1.38, 2.53, 1.22 and 2.15; medians 0.16 to 0.57). For stars above 10 sigma the median
  ratio per image was 0.953 to 1.003.
- **M13, cost** [tested, one core, float64 numpy]. Per megapixel: detect and confirm 0.4 to 0.6 s, noise table
  0.02 to 0.05 s, filter 0.8 to 1.2 s. A 16 bit PNG of a 12.2 megapixel photo: 46 MB at zlib level 6 in 4.2 s, 48
  MB at level 1 in 0.9 s; the same picture at 8 bits is 5 MB.
- **M14, clip input and output** [tested, ffmpeg 8.1.1, a synthetic clip: 8 bit HEVC tagged BT.2020 and HLG, time
  base 1/600, frame gaps of 17 and 22 ticks, video starting 0.27 s after the audio, AAC stereo]. Asking for the
  stream's own pixel format returned the decoder's own samples (150 of 150 frame MD5s equal ffmpeg's `framemd5`,
  no scale filter inserted). `showinfo` gave every frame's integer time. Frames piped back and stamped through
  `settb` and `setpts` came out with exactly the source's 150 frame times; the copied audio had the source's packet
  hash and all 259 packet times; `setparams` carried the four colour tags into the H.264 stream. A display rotation
  given for the piped input did not reach the output; a second pass that copies the streams with
  `-display_rotation` on the file did, with the video packets unchanged.
- **M15, the owner's clips** [tested, counts only]. Six files, three distinct clips. All three: QuickTime, HEVC
  Main, `yuv420p` (8 bits), limited range, matrix BT.2020 non-constant, transfer HLG, primaries BT.2020, time base
  1/600, 2 to 8 distinct frame gaps, one AAC stereo stream, no other stream, no display rotation; 2.1 to 2.7
  megapixels; 300 to 900 frames.
- **M16, the owner's frames** [tested, 16 consecutive frames from each clip, one megapixel crops, numbers only].
  Luma median 17 to 26 of 255, where video black is 16. In two clips one code holds 48 and 95 percent of the
  frame and fine detail is exactly zero at 83 and 98 percent of pixels; 37 to 96 percent of pixels repeat exactly
  from one frame to the next. The scene moves 6 to 19 px per frame. Whole-frame shifts add up to within 0.07 and
  0.13 px on two clips and miss by 4 px on the third. On the one clip with measurable noise, an average of 8
  registered frames leaves 52 percent of the fine noise, where independent frames would leave 35. One frame gives
  97 to 655 confirmed points per crop, and the 8 frame average shows 90 to 415 points that the single frame does
  not confirm.
- **M17, Pillow and 16 bits** [tested, Pillow 13.0.0]. It opens a 16 bit RGB PNG as 8 bit RGB and cannot write a
  16 bit RGB array. A PNG written with numpy and zlib is read back exactly by ffmpeg as `rgb48le`.
- **M18, pictures** [tested, looked at]. On a sensor-noisy photo the chosen filter gave the cleanest sky with the
  stars kept as points. On a night mode photo lifted 16 times, a variant of the filter with a fixed edge width
  turned the phone's own blotches into flat facets; the chosen rule (edge width measured on the guide) did not.

## Components

### 1. Colour decode and encode (`services/media/colour.py`, `services/media/decode.py`)

Pure functions in `colour.py`; file reading in `decode.py`. Output of a decode: the stored samples as integers
(for the detector and the exact checks), linear light as float32 `H x W x 3`, and a `ColourDescription` (section
14) with its assumptions.

**Stills at 8 bits (JPEG, PNG, TIFF)**: Pillow, as the solve job does (`services/ingest/jobs.py:321-323`), mode RGB.
A grey image is read as three equal channels, and an image with transparency is refused [proposed].
**Stills at 16 bits (PNG, TIFF)**: ffmpeg to `rgb48le` raw, because Pillow drops 16 bit RGB to 8 (M17).
**HEIC**: the tile path of the solve job (`jobs.py:241-308`), with each tile decoded in its own pixel format
instead of grey, placed plane by plane on the grid, then cropped to the stored size. It needs ffprobe 7.1 or later
for the tile grid; on an older ffmpeg a tiled HEIC fails with the solve job's own sentence (`jobs.py:208-211`).
**Clips**: section 10.

Transfer of a still, in this order: the ICC profile's `rTRC`, `gTRC` and `bTRC` curves when the file has a profile
(for a HEIC: the `colr` property of the primary item, which `read_heif` in `services/ingest/metadata.py` must
return; that file is outside `services/media/`, and `tasks.md` names it for restore-2a); else EXIF ColorSpace 1 as
sRGB;
else sRGB as a recorded assumption (`field: transfer`, reason "the file has no ICC profile and no EXIF
ColorSpace").
- ICC parametric curves, types 0 to 4, parameters as s15Fixed16 in the order g, a, b, c, d, e, f [verified:
  ICC.1:2022 clause 10.18, Tables 67 and 68]: type 0 `Y = X^g`; type 1 `Y = (aX + b)^g` for `X >= -b/a`, else 0;
  type 2 `Y = (aX + b)^g + c` for `X >= -b/a`, else c; type 3 `Y = (aX + b)^g` for `X >= d`, else `Y = cX`; type 4
  `Y = (aX + b)^g + e` for `X >= d`, else `Y = cX + f`. Domain and range 0 to 1.
- ICC table curves (`curv`): no entry is the identity, one entry is a plain gamma, more entries are a table read
  by linear interpolation [inference: ICC.1:2022 clause 10.6, not re-read; the unit reads it first]. A table is
  inverted by interpolation, after a check that it is strictly increasing; one that is not fails the job.
- The profile's bytes are carried into the variant unchanged. Primaries are never converted: the pipeline works in
  the file's own primaries, so no gamut step can add or remove colour.

Transfer functions, code value `V` and linear light `L`, both 0 to 1:
- sRGB: `L = V / 12.92` for `V <= 0.04045`, else `L = ((V + 0.055) / 1.055)^2.4`; `V = 12.92 L` for
  `L <= 0.0031308`, else `V = 1.055 L^(1/2.4) - 0.055` [verified: the two segment form in Rec. ITU-T H.273
  (07/2024) Table 3, value 13; the constants in the W3C CSS Color 4 sample code, read through a fetch summary].
- BT.709 (H.273 values 1, 6, 14, 15): `V = 1.099 L^0.45 - 0.099` for `L >= 0.018`, else `V = 4.500 L` [verified:
  Rec. ITU-R BT.709-6 (06/2015) item 1.2]. The inverse: `L = V / 4.5` for `V < 0.081`, else
  `L = ((V + 0.099) / 1.099)^(1/0.45)`.
- HLG (H.273 value 18): `V = sqrt(3) L^0.5` for `L <= 1/12`, else `V = a ln(12 L - b) + c`, with
  `a = 0.17883277`, `b = 0.28466892`, `c = 0.55991073` [verified: H.273 Table 3]. The inverse: `L = V^2 / 3` for
  `V <= 0.5`, else `L = (exp((V - c) / a) + b) / 12`. This is scene light; no display rendering is applied.
- PQ (H.273 value 16): `V = ((c1 + c2 L^n) / (1 + c3 L^n))^m`, with `c1 = 107/128`, `c2 = 2413/128`,
  `c3 = 2392/128`, `m = 2523/32`, `n = 1305/8192`, and `L = 1` standing for 10 000 candelas per square metre
  [verified: H.273 Table 3]. The inverse: `p = V^(1/m)`, `L = (max(p - c1, 0) / (c2 - c3 p))^(1/n)`.
- Below 0 and above 1 (limited range footroom and headroom, chroma noise at black): each function is continued as
  an odd function below 0 and by its end slope above 1 [proposed: clipping at black would raise the dark level and
  break the exact round trip; H.273 does the same for value 13 with a matrix].

Y'CbCr to R'G'B', for `n` bit samples `D`:
- Limited range: `Y' = (D_Y / 2^(n-8) - 16) / 219`, `Cb = (D_Cb / 2^(n-8) - 128) / 224`, the same for Cr
  [verified: BT.709-6 item 3.4; H.273 equations 30 to 32]. Full range: `Y' = D_Y / (2^n - 1)`,
  `Cb = (D_Cb - 2^(n-1)) / (2^n - 1)` [verified: H.273 equations 36 to 38].
- `R' = Y' + 2 (1 - K_R) Cr`, `B' = Y' + 2 (1 - K_B) Cb`, `G' = (Y' - K_R R' - K_B B') / (1 - K_R - K_B)`
  [verified: H.273 equations 45 to 47, solved for R', G', B'], with `K_R` and `K_B`: BT.709 0.2126 and 0.0722;
  BT.601 0.299 and 0.114; BT.2020 non-constant luminance 0.2627 and 0.0593 [verified: H.273 Table 4, values 1, 5
  and 6, 9; the BT.2020 divisors 1.8814 and 1.4746 in Rec. ITU-R BT.2020-2 (10/2015) Table 4 are the same
  numbers].
- Chroma at 4:2:0 and 4:2:2 is brought to full size by linear interpolation at the stream's own siting (ffprobe's
  `chroma_location`) [proposed: the simplest interpolation that honours the siting and has no negative weight].
  BT.2020 sites chroma on the top left luma sample and BT.709 on alternate luma samples of the line [verified:
  BT.2020-2 Table 5; BT.709-6 item 4.3]. An untagged siting is assumed `left` and recorded [inference: the common
  default of H.264 and HEVC streams; the unit checks it at the codec standard before coding].
- Going back, the subsampled chroma is the one whose interpolation by the same weights, at the stream's own siting,
  is closest in least squares to the full size chroma being written [decided 2026-11-12 by the lead: one definition
  for both sitings and both axes]. On a frame that was only interpolated it is the original chroma exactly, so
  P-RST-6 holds on any chroma; on a processed frame it uses every sample. Each axis's normal equations are
  tridiagonal and solved by Cholesky; the solve can grow an error of the full size chroma at most 1 + 1/sqrt(2)
  times on a co-sited axis and 2 times on a centred one, so at most 4 times on 4:2:0 [tested from 2 to 1080 luma
  samples by the unit's tests; measured up to 4032 by the lane's probe]. Values are then rounded to the nearest code
  and kept inside the range's legal codes (limited: BT.709-6 item 3.4's, 1 to 254 at 8 bits and 4 to 1019 at 10;
  full: every code); that keeping is the only place the way back is inexact, and only a processed frame reaches it.
  (The transpose of the weights, an earlier proposal here, erred by up to 65 codes on random chroma [measured by the
  lane's probe, one axis, centred siting].)
- An untagged range is assumed limited for Y'CbCr video and full for a JPEG or a HEIC still; an untagged matrix is
  assumed BT.709 for frames 720 lines or taller and BT.601 below, and BT.601 for a JPEG or HEIC still
  [inference: common practice, not a standard's rule]. Each assumption is recorded. An untagged transfer in a clip
  is assumed BT.709 and recorded.

Refused, each with a plain reason naming the format: more than 10 bits in a clip, an alpha plane, a Bayer or other
raw layout, a constant luminance or ICtCp matrix, any transfer not listed above, an interlaced clip.

Encode is the same chain backwards with the original's own description, so decode then encode with nothing between
returns RGB stills exactly and Y'CbCr within the tolerances of P-RST-6.

### 2. What the job reuses from the solve job

- The store and the asset record: width, height, frame rate, `audioStreams` with each stream's packet hash,
  `displayOrientation` (`services/ingest/router.py:95-141`, `services/ingest/probe.py:178-208`).
- The HEIC tile grid reader (`services/ingest/jobs.py:224-266`), imported, not copied.
- The `BoundedWorker` for the time bound and the record writer, from the upload job runner's context (the
  upload jobs spec, design 3.2), not from `services/science/bounded_worker.py` and `services/ingest/jobs.py:82-96`
  directly.
- The solution id, for the manifest: from the job store's newest `succeeded` solve (`newest_solution_id`, the
  upload jobs design 3.1), not from `solution.json` alone; it is the same `sol_<hash16>` for every solve of the
  upload (REQ-JOB-5.8).
- Not reused: the solve job's detections. It calls the detector without the tile calibration (M5) and, for a clip,
  on a stack of 8 frames (`jobs.py:521-523`), while restoration needs every frame's own points.

### 3. Confirmed stars and footprints (`services/media/stars.py`)

Input: the original frame's own luma codes. For a Y'CbCr source that is the luma plane as decoded; for an RGB
still it is `_to_luma_2d` of the RGB codes, as the solve job feeds the detector (`jobs.py:322-323`).

1. Tiles of 256 px with 32 px overlap [proposed: 256 keeps the detector's background window, about 28 px, an
   order of magnitude inside a tile; 32 covers the detector's 4 px border, its 7 px peak window and the match
   radius].
2. Per tile, the matched noise: `sigma_m = 1.4826 x MAD` of the detector's own matched-filter response (its
   kernel `_build_gaussian_psf_kernel(1.15, 3)` on the luma minus the background of
   `_estimate_background_and_noise`). The factor 1.4826 turns a median absolute deviation into a sigma for a
   normal distribution.
3. `detect_point_sources(tile, snr_threshold=4.75, noise_floor=sigma_m)`, keeping detections with `snr >= 4.75`,
   then `verify_candidates_on_original_pixels(tile, candidates, noise_floor=sigma_m)`. A star is a candidate with
   a verified detection within 2.5 px. 4.75 is the detector's own floor (`services/science/detector.py:316`,
   `390`). Duplicates from overlapping tiles within 1.5 px are merged, keeping the higher `snr` [proposed: under
   the detector's own 7 px spacing between peaks].
4. Clipped regions: samples at or above the nominal peak code of the original's range, grown by 3 px [proposed].
   Points inside them are left out everywhere and counted (REQ-RST-6.8, M9).
5. Footprint of a star: the smallest whole radius `r >= 1` at which the median of the background-subtracted luma
   over the ring from `r - 0.5` to `r + 0.5` is no more than one sigma of the tile, at most 12 px [proposed cap;
   on one of five crops the median star reached it]. The weight is 1 inside the radius with a 2 px cosine edge;
   overlapping footprints take the larger weight. Measured radii: medians of 3 to 12 px per crop (M12).

The two detector helpers are private names of `services/science/detector.py`. `services/media/runtime.py:30-36`
imports private names from the same lane today. The shared function for the matched-filter noise is unit
realsky-3 of the REALSKY lane (`matched_filter_noise` in `services/science/detector.py`, request
`.lead/kiro/requests/realsky-3.md`); restore-3 imports it once it has landed, and until then keeps the two
private helpers [decided 2026-11-11: the same measure is needed to stop the detection flood in the solver (M5)].

The statistic of steps 2 and 3 is the one restore-4 chooses for the gate (section 7): the stars, the points of the
dissolve passes and the points of the gate are all found with the same one (REQ-RST-6.7). The steps above describe
it with the detector's own statistic, which is where restore-3 starts.

For a clip frame made with neighbours, the points confirmed on its original frames together (section 7) are stars
of that frame as well, with footprints by the same rule measured on those frames together.

Output: the stars (place, `snr`, radius), the footprint map `M` in 0 to 1, the clipped map, and the counts found
and confirmed.

### 4. The noise table (`services/media/noise.py`)

Input: the linear frame, the footprint map, the clipped map. For a clip: 8 frames spread evenly over the clip by
index, `n_k = round((k + 0.5) N / 8)` [proposed: 8 is the solve job's own frame budget, `jobs.py:44`], their
blocks pooled.

Per channel:
1. `w1 = plane - B3(plane)`, the first scale of the undecimated wavelet transform with the separable kernel
   `[1, 4, 6, 4, 1] / 16` [inference: the starlet transform of Starck and Murtagh, named from memory]. For white
   noise of sigma 1 its sigma is `sqrt(1 - 2 (6/16)^2 + (70/256)^2) = 0.891` [tested: the arithmetic of the
   kernel].
2. Blocks of 8 by 8 [proposed: the transform block of JPEG and of most video frames; smaller blocks hold too few
   samples for a variance, larger ones are rarely flat]. A block touching a footprint or a clipped region is left
   out. Per block: its mean of `B3(plane)` and its energy, the mean of `w1^2`.
3. Twelve intensity bins of equal block count [proposed]; a bin with fewer than 20 blocks is dropped [proposed].
   The darkest bins whose mean light is under black are pooled with the next brighter until it is not, so every
   intensity in the table is the measured mean of its blocks and at or above black: a limited range clip's
   codes under its black decode to light under zero, and noise at black puts the darkest blocks' mean there
   [decided by the lead at the 06:36 stamp of 29 Nov, noise-below-black-one; tested: a 10 bit 4:4:4 cut
   whose table read -0.00043 at its darkest bin, which the attempt's contract refused].
4. Per bin: the 25th percentile of the block energies, times the factor that turns that percentile into the mean
   for white normal noise through this same estimator. The factor is computed once by a seeded simulation in a
   test and kept as a named constant with that test as its source. The lowest quarter follows the flattest blocks,
   so texture in the others does not raise the estimate [inference: the lower envelope idea of Liu, Szeliski,
   Kang, Zitnick and Freeman 2008, named from memory; the paper could not be read].
5. A least-squares fit that never decreases with intensity (pool adjacent violators), weighted by block counts
   [proposed: light noise does not fall as light rises, and one clipped or perfectly flat bin must not pull its
   neighbours down].
6. A floor at the rounding noise: one code step through the transfer's slope at that intensity, divided by
   `sqrt(12)`, times 0.891.

It cannot be measured, and says which, when: fewer than 3 bins survive (`too_few_flat_blocks`); more than half of
a channel's `w1` samples outside footprints are exactly zero (`fine_detail_mostly_zero`; M16 shows 83 and 98
percent on two of the owner's clips); or a side is under 64 px (`frame_too_small`) [proposed: 64 blocks at
least]. Then steps 4 and 5 of the pipeline are skipped and the lift is bounded by quantisation alone
(REQ-RST-4.3).

A two parameter line (variance = a x intensity + b) was tried and dropped: it misses by 20 to 96 percent on the
five photos (M3).

The stabilised luma used by the filter's guide: `t(I) = integral from 0 to I of du / sigma(u)`, with `sigma` the
table of the luma (sigma of `w1` divided by 0.891), by the trapezoid rule on 4096 points [proposed: far finer
than the table's 12 bins], sigma read by linear interpolation between bins and held at the end values outside
them. After it, one unit is one noise sigma at any intensity.

### 5. Spatial noise reduction (`services/media/spatial.py`)

**Options compared** (M6) [tested: one synthetic scene with known truth and the five crops; every option kept
confirmed stars under footprints, was lifted by the same curve (gain 4 at black), stored at 16 bits and gated at
variant threshold 6 with the lift undone. A to E used one footprint rule, a fixed width from the detector's size
estimate; F is shown with that rule and with section 3's. A, B and C ran on code values, D, E and F in linear
light. Strengths are sensible defaults, not tuned optima.]

| Option | Fine sky noise left, five crops | PSNR, sky and foreground (dB), synthetic | Unconfirmed points, five crops | Seconds per megapixel | Risk of inventing structure |
|---|---|---|---|---|---|
| Lift only | 100 percent | 38.3 and 38.7 | not run | 0 | none |
| A. Gaussian blur, sigma 2 (today's method) | 4 to 24 percent | 46.8 and 38.8 | 0, 0, 0, 0, 0 | 0.13 | none: linear; it blurs every edge |
| B. Bilateral filter | 18 to 63 percent | 45.5 and 41.2 | 0, 0, 0, 0, 1 | 0.9 to 1.0 | low: can flatten soft gradients into steps and leaves lone outliers |
| C. Guided filter, self guided | 26 to 69 percent | 45.9 and 39.9 | 0, 0, 2, 0, 1 | 0.17 to 0.19 | low: halos beside strong edges |
| D. Wavelet scales, gain from local power | 11 to 23 percent | 47.4 and 31.7 | 19, 21, 114, 6, 35 | 0.6 | high: took the textured foreground for noise and left hundreds of points |
| E. Wavelet scales, keep above 3 sigma | 5 percent or less | 48.0 and 30.3 | 202, 60, 1210, 142, 108 | 0.4 to 0.5 | highest: every survivor of the threshold is a lone point |
| F. Edge-avoiding a trous filter (chosen) | 1 to 12 percent | 51.2 and 39.6 | 0, 1, 0, 2, 4 with the others' footprints; 0, 2, 0, 2, 8 with section 3's; 0 after the dissolve passes | 0.8 to 1.2 | low: an average with positive weights; an edge the guide sees stops it |

Sources of the methods: A is the current code (`services/media/runtime.py:261`). B: Tomasi and Manduchi 1998. C:
He, Sun and Tang 2013; the same local rule as `scipy.signal.wiener`. D and E: wavelet shrinkage on the starlet
transform, E being the k-sigma rule common in astronomy. F: Dammertz, Sewtz, Hanika and Lensch 2010,
"Edge-Avoiding A-Trous Wavelet Transform for fast Global Illumination Filtering" [all inference: named from memory;
the papers that were fetched could not be read. Each unit reads the paper it builds on first.] All six need only
numpy and scipy.

**Why F** [proposed]. It gives the cleanest sky by a wide margin (51.2 dB against 45.5 to 48.0), it keeps an edge
the guide can see, every output sample is an average of original samples with positive weights (REQ-RST-5.2), and
the few points it leaves the dissolve pass removes. It loses to the bilateral filter on fine foreground texture
(39.6 against 41.2 dB): texture weaker than the edge width is smoothed like noise. If the lead's before and after
pictures show foreground loss that matters, B is the fallback with the same interface.

**The filter.** Inputs: the linear frame `x` (three channels), the stabilised luma `g_0 = t(luma)` (section 4), the
footprint map `M`.

```
cur = x
for level i = 0 .. L-1, with step s = 2^i:
    g_(i+1) = B3_s(g_i)                    # the B3 kernel with s-1 zeros between its taps
    d_i = 1.4826 x MAD over the frame of g_(i+1)(p + (s, 0)) - g_(i+1)(p)     # the guide's own noise at this lag
    for each of the 25 taps (a, b), a and b in -2 .. 2, with kernel weight h_a h_b:
        q = p + s (a, b)
        w(p, q) = h_a h_b x exp(-(g_(i+1)(q) - g_(i+1)(p))^2 / (2 (k_r d_i)^2)) x (1 - M(q))
    smooth(p) = sum_q w(p, q) cur(q) / sum_q w(p, q)        # cur(p) where the sum of weights is under 1e-6
    cur = M x + (1 - M) smooth
```

- The same weights serve the three channels, so colour noise goes with luma noise and no channel is filtered
  alone.
- `(1 - M(q))` leaves star light out of the averages, so a star is neither smoothed nor spread into a halo.
- `L = 3` [proposed]: taps reach 14 px. Measured noise left per scale, after over before, on the five crops:
  scale 1: 0.01 to 0.12; scale 2: 0.08 to 0.34; scale 3: 0.36 to 0.55; scale 4: 0.74 to 0.91. A fourth level would
  reach 30 px, where clouds and sky gradients live.
- `k_r = 2` [proposed]: a difference of one sigma of the guide keeps 88 percent of its weight, a difference of
  six keeps 1 percent.
- `d_i` is measured on the guide at each level, on this frame. A fixed width in pixel-noise units was tried: on a
  night mode photo the phone's own blotches were many pixel sigmas high, were kept as edges and came out as flat
  facets (M18).
- The frame's borders are mirrored. The floor of 1e-6 on the sum of weights only guards a division where every
  tap lies under a footprint [proposed].
- When the noise could not be measured the step is skipped (section 4).

Known limit: the edge-stopping term makes the filter non-linear at the star scale, so a faint compact bump the
guide can see is smoothed less than the noise around it and can become a point the original does not confirm
(M7: 0 to 8 per crop). Section 7 removes them. Plain linear smoothing leaves none (option A) but keeps no edge.

### 6. The lift (`services/media/tone.py`)

`f(x) = asinh(x / beta) / asinh(1 / beta)` on each channel in linear light, the asinh stretch of Lupton, Blanton,
Fekete, Hogg, O'Mullane, Szalay and Wherry 2004, "Preparing Red-Green-Blue (RGB) Images from CCD Data" [verified:
the arXiv abstract, astro-ph/0312483, which introduces an asinh stretch to show faint objects while keeping the
structure of brighter ones]. It is linear near black with slope `g0 = 1 / (beta asinh(1 / beta))`, never clips,
maps 0 to 0 and 1 to 1, and has the exact inverse `x = beta sinh(y asinh(1 / beta))`.

It is applied to each channel alone, not to a luminance with the colour ratios kept as Lupton does [proposed: a
per channel curve is exactly invertible, which the gate needs to undo it; dark colours keep their ratios where
values are far below `beta`; bright colours move toward white].

`beta` is solved per file, by bisection on `log(beta)`, as the largest of these (a larger `beta` is a weaker lift):
1. **Target.** With `exposureEv` in the request: `g0 = 2^exposureEv`. Without it: `f(m) = T`, where `m` is the
   median of the frame's linear luminance (for a clip, of the sampled frames) and `T` is linear light, by the
   file's own transfer, for the code 43/255 of the way from black to peak (0.024 for sRGB) [proposed: 43 is the
   median of the medians of the five real night photos, which are 15, 36, 43, 53 and 56 of 255; tested on five
   photos only]. When `m` is already at or above the target there is no lift.
2. **Noise bound.** With `d` the median luminance of the darkest quarter of the frame, `s_o` the original's fine
   noise there (the noise table) and `s_r` the fine noise measured at the same pixels of the working image after
   noise reduction: `E'(f(d)) x f'(d) x s_r <= E'(d) x s_o`, where `E'` is the slope of the file's transfer encode.
   In words: lifted and encoded, what is left of the noise is no larger in code values than the original's noise
   was.
3. **Quantisation bound.** `E'(f(d)) x f'(d) / E'(d) <= 4`: one code step of the original at the dark level
   becomes at most 4 steps of the same depth [proposed: a bound is needed because a frame recorded at black has
   no noise to bound the lift (M16) and its codec blocks are one step high; 4 is a first value to be set from
   pictures, see ruling 10 in the requirements].
4. **Maximum.** `g0 <= 64`, six stops [proposed].

The record's `decidedBy` names which of the four held, or `none`. On the five crops with the default target the
lift at black came out as 1.0, 1.0, 1.6, 2.6 and 6.3 times, each decided by the target [tested; the prototype
applied the target and the noise bound only]. For an HLG clip at black the quantisation bound works out to a gain
of at most 16 at black, since HLG is a square root there [inference: arithmetic on the formula of section 1].

The target code and the quantisation bound stay [proposed], as do the flux tolerance of section 7 and the encoder
quality of section 10: restore-4 and restore-7 write before and after pictures for the lead and the owner to
judge, and the values are set from those [decided 2026-11-11: these are choices a person has to look at].

### 7. The dissolve passes and the gate (`services/media/gate.py`)

Unit restore-4 chose what follows by measurement on the design's five photos, whole and as crops [decided 2026-11-18
by the lead: items 1 to 8 of `.lead/kiro/reports/RESTORE-PHOTO/restore-4-gate.md`]. The first candidate below the
line was measured and replaced: the detector's statistic as stars.py called it refused 0 of 40 painted stars on photo
4's crop, and without its stale floor the passes never converged, because the detector counts every sharp edge of a
denoised variant (its bright-impulse rule) and divides by the variant's own noise, far under anything a person sees
[tested: restore-4's report].

**Two statistics** [decided 2026-11-18]. The stars of section 3 are found by `detector`, the detector with its own
noise. The dissolve passes and the gate find points with `detector_local_background_removed`, here the luma less its
B3 smoothing at step 1, the first wavelet scale [tested: at steps 1 and 2 the night-mode photo's blotches hid 34 of
40 painted stars from the gate, at step 1 one]. The attempt records each step's own.

**Finding the variant's points.** In the stored file's own codes, on the scale of 255, where the stated sensitivity
is a peak of 4 codes [proposed in REQ-RST-6.7]: the statistic, tiles of section 3, `detect_point_sources` with its
noise floored so that a star-shaped patch (Gaussian, sigma 1.3 px) of that peak reaches the variant threshold 5 times
a margin of 2 [proposed: at 1.5 a star centred on a pixel corner failed the detector's own shape test], and a
detection counts only when forced photometry on the variant itself verifies it, the rule of section 3 for stars.
Clipped regions are left out and counted. The search reads the statistic with every kept region (weight above 0) left
out: 0 on its samples, and beside it the local mean taken from the samples outside it alone; the passes search the
same way [proposed for restore-4e, AUDIT-B's finding A of 2026-11-19: the detector keeps one peak per 7 x 7 window, so
a star's own light, or the step where a kept region's original samples meet the smoothed sky, hid a star of 4 codes
painted 3 to 12 px from one of the original's stars, its SNR 57.3 beside the step's 57.5 on rp-b-01; a local mean that
took the region's light in laid a negative lobe beside it, on which such a star failed the detector's shape tests.
Tested and set aside: filling the region from the stored samples around it spread a painted star's light into the
fill, 6 of 672 near-star trials passing on rp-b-05's crop; filling it from the original's samples brought back what
the passes had dissolved, 13 of 672; adding the plain statistic's points beside kept regions left rp-b-03 whole
rejected and rp-b-01's lattice refused only from 6 codes; leaving out 3.5 px past every core as well would hide what
the passes make there, since a pass never changes a core and the core check sees only what reaches one]. Leaving
regions out changes the detector's own measure of a tile, the star it measures and the gates set from it: on rp-b-03,
in a tile 43 % left out, a lattice place in crushed black is refused from 10 codes, 8 before [tested].

**Confirming** [decided 2026-11-18: the stricter rule above all]. A point is confirmed when one of the original's
stars (section 3, each verified by forced photometry on the original's pixels) lies within 2.5 px of it, or when
every sample of its 3 x 3 is the original lifted and stored as the job stores it, within 1 code of 65535 [proposed:
the store's own rounding]. Forced photometry asked at any place verified edges of the original's foreground and
confirmed a painted star of 64 codes laid on one [tested]; a tolerance on the original's code scale lets a painted
star through under a strong lift, since 4 stored codes shrink under half an original code [tested: arithmetic].

**Kept cores** [proposed for restore-4e]. Every stored sample inside a kept core is the original lifted and stored as
the job stores it, within 1 code of 65535: no step changes one (the filter takes the original sample there, the
first-scale smoothing and the passes give it no weight) [tested: 0 samples differ on the design's five photos, whole
and as crops]. Each connected group, by eight neighbours, of core samples that are not is an unconfirmed place at its
centroid, counted among the variant's points and its unconfirmed points; the contract has no count of its own for it.
A star of 4 codes, or of 2, painted with its centre in a kept region's 2 px edge changes a core sample by far more
than that, so the search may leave the edge out [tested: P-RST-11's edge property, radii 2 to 12].

**The band beside a kept region** [decided 2026-11-29 by the lead, band-rule-one; values proposed]. The store sets a
kept core to the original and blends a kept edge from the stored sky round it, so a star the restore made 1 to 3 px
beside a kept region reaches the stored file cut where its footprint meets a kept sample, and the detector's shape
tests can miss it: on main a star of 4 codes painted in the notch of rp-b-16's crown, 1 px from a kept sample, and
stored as the job stores it passed the whole gate [tested: tests/media/test_band_rule.py on a 768 px crop]. A still's
gate, its trials and its dissolve passes therefore also read every free sample within 4 px of a kept one: it is a
place where it stands 2 codes over the original's own free sky there (the original lifted and stored, averaged over
its free samples by two B3 levels) and 2 codes beyond the farthest residual over a fit of the free samples of its
3 px ring (a quadratic where 12 of the ring's 24 are free, a plane where 3 are, their mean where they lie on one side
of it). A sample the original holds is never such a place. The passes take the original back over each such place, and
after them settle the band in at most 8 rounds, the original taken back over a 3 px disc round every place still
unconfirmed. A clip's frames do not read the band (RESTORE-CLIP's). Unsolved on real data [tested]: rp-a-01's place
(2098, 52), where the restore's own light beside the kept region is not separable from a star of 4 codes by the rings
round it; where the gate cannot see such a star is blind-place-one's.

**Kept edges** [proposed for restore-4f]. The job stores each kept edge sample (weight between 0 and 1) as its weight
times the original lifted and stored, plus the rest times the B3 average over 3 levels of the stored samples around
it outside every kept region, rounded; where no such sample lies within the average's 14 px reach, as the original's.
The average reads no kept sample, so the gate computes every kept sample, core and edge, from the original and the
stored file read back, and compares it within 1 code of 65535: a raised sample in a kept region is refused at any
size from one code up [tested: AUDIT-B's finding C of 2026-11-19 had one raised in the edge pass at 4 to 64 codes].
A clip frame's kept regions are stored and checked so on its Y' alone, the edge's blend rounded to the clip's own code
step (257 sixteen bit codes at 8 bits), so its file holds exactly what the gate computes (restore-7) [tested].

**Raised samples** [proposed for restore-4f]. Outside kept regions and clipped regions, a sample is a point when its
luma stands 2 codes of 255 (half the stated floor) over the mean of the 16 samples 2 px around it that no kept region
holds, by more than the farthest of those samples lies from their own plane, and 2 codes over the original's own
sample there: far above both its neighbourhood and what the original recorded (AUDIT-B's wording). On a plane the
ring's mean is the centre's value, so a gradient raises nothing; a step's ring holds a sample as far from its plane as
the step raises the centre, so an edge is not raised; a single sample or a cluster of up to 3 x 3 stands over its ring
whole. A second ring 3 px out (the 7 x 7 less its 5 x 5) is read the same way, and a sample counts when either ring
shows it: raised samples 2 px apart lie on each other's first ring and lend it their unevenness, but off the second;
3 px apart, the other way round [tested: AUDIT-B's restore-4f verdict, a pair 2 px apart in a row passed at 4 codes in 7
of 10 trials with one ring; leaving candidates out of each other's rings instead set aside, since it took the edge
column out of an edge's rings]. Such a point is confirmed as any point is, and the passes dissolve those the original
does not confirm. Open limit [tested by AUDIT-B, 2026-11-19, the restore-4f v2 re-read]: a pattern that puts a
raised partner on both rings of every raised sample (a row at 0, 2, 3 and 5 px) passed the whole gate in 3 of 10
open-sky places of rp-b-05's crop at 4 codes, 2 at 8, 1 at 16 and none at 32; P-RST-11 states it. restore-4g
[proposed, tested in it]: the candidates (samples over a ring's mean and the original by 2 codes, that their rings'
unevenness hid) within 1 px of each other form a group, read against a ring 2 and 3 px round the whole group, its
kept samples left out (no candidate can lie on it: one within 3 px of a member joins the group): the group's
brightest sample over that ring's plane, beyond that ring's farthest residual, by 2 codes, is raised. A sample's
partners then lie inside its group; an honest edge's fragment still has the step in its ring where the ring crosses
the step, and the farthest residual keeps it (the noisy step, the gradient, and steps, ridges and lines of 8 to 32
codes under the original's noise stay unraised). Open limit [tested]: a long group's ring reaches sky no single
sample's ring reads, and where that sky is uneven by about half the sensitivity far from the group's top the group
hides (restore-4g's first review: a row of eight on rp-b-04's crop stood 4.06 codes over the plane against a farthest
residual of 2.10 at the ring's far end; rp-b-03 whole, 4.45 against 2.71; .lanetools/restore-4g/trace_partners.py).
Set aside [tested]: reading each sample against the 24 ring samples nearest it (beside a step that ring's plane fits
each side and the edge's bright side stood half the step over it: the noisy step of the unit tests was raised); the
ring's unevenness as the residual one in 24 of its samples reach (it refused the first review's misses, but a long
group along a noisy step, ridge or line then lost the few samples where its ring crosses the step and was raised: 7,
15, 15 and 1 of 18 honest trials of a step of 16 codes, a diagonal step of 32, a ridge of 8 and a line of 12;
.lanetools/restore-4g/lone_search.py). Set
aside [tested]: the ring's largest sample (a gradient hid a raised sample); its median (it flagged faint stars); a
star's shape test (a 2 x 2 cluster cannot be told from a star centred on a pixel corner); no condition on the original
(15, 690, 6210, 24 and 283 honest samples on the five photos whole, rp-b-03's lit foreground texture).

**What is kept as recorded.** Star footprints, the radius by section 3's ring rule measured against the median of a
far ring, 4 to 12 px beyond the largest radius allowed, at least 2 px [proposed: the detector's local background takes
a bright halo for sky; radius 1 kept a plus sign of 5 samples that showed as crosses]; each clipped component's bloom,
by the same rule from its own extent; and light standing 50 pixel noises over the 20th percentile of its 65 px
neighbourhood, with the light joined to it down to 20 [proposed: lamps, lit ground and their halos, which averages
that give kept samples no weight darken by up to 12 codes of 255]. Inside the cores nothing changes.

**Before the passes**, outside the kept cores, the working image is smoothed over 3 B3 levels with the cores given no
weight [proposed: on photo 3 whole, one level left 41 points after the passes, two 6, three none].

**Confirming a clip's point on its frames together** [decided 2026-11-11: a real star too faint for one frame is
in the original pixels of many frames, so showing it paints nothing]. For frame `k` made with help from
registered neighbours:
- The frames together, `J_k`: the plain mean of the original luma of frame `k` and of each neighbour the merge
  used for it, each moved by the same shift and the same linear interpolation as in section 10, with no agreement
  weight and no filter. A block where a neighbour failed registration is left out of the mean there. `J_k` is made
  of original pixels only.
- A point of the variant frame is confirmed when `verify_candidates_on_original_pixels` confirms it on frame
  `k` alone, as for a still, or on `J_k` with `J_k`'s own tile noise, at the same confirmation threshold.
- Guard 1, nothing from the neighbours alone: a point confirmed only on `J_k` must agree with each original
  frame that went into `J_k`, frame `k` first. Its aperture flux on each of those frames, registered, must lie
  within 3 empty-aperture sigma of that frame of its flux on `J_k` [proposed: the flux rule of the gate, turned on
  each frame]. A bright light that the neighbours carry and frame `k` does not fails this on frame `k`. A flash
  that one neighbour carries fails it on that neighbour, although its share in the mean is small [inference,
  arithmetic with one noise unit for both measures: to be confirmed on a mean of seven it needs about 12.6 times
  one frame's noise, and it then stands about 10.8 of that noise above its flux on the mean]. Such a point is not
  confirmed, and the merge's own weights keep it out of the frame (section 10). What no single frame can
  contradict is a light too faint for one frame to tell from its noise, carried by most of the window: that is
  the star this rule exists for. The cost: one frame's own noise can break the agreement by chance, for a little
  under one real faint star in a hundred [inference: arithmetic for seven frames of equal noise]; such a star is
  dissolved, never painted. Test: P-RST-14.
- Guard 2, nothing fixed to the sensor. `U_k` is the plain mean of the same original frames with no shift. A star
  moves with the scene: its light adds up on `J_k` and is spread along the motion on `U_k`. A hot pixel or a codec
  block stays on its sensor pixel: it adds up on `U_k` and is spread on `J_k`. So where the registration says the
  scene moved more than 5 px across the window (the largest distance between the shifts of two of its frames)
  [proposed: twice the match radius, so that a point spread along the motion loses a clear part of its response],
  a point whose matched-filter response (section 3, step 2; the largest value within 1 px of its place) is larger
  on `U_k` than on `J_k` by more than 3 `sigma_m` of its tile on `J_k` [proposed] is fixed to the sensor and is
  not a confirmed star, whichever image confirmed it. It gets no footprint, and it is dissolved like any
  unconfirmed point. A star's response is the larger on `J_k`, so the guard leaves stars alone, bright or faint;
  P-RST-24 tests both sides. Where the scene moved less, this guard cannot tell and does not apply. Test:
  P-RST-24.
- A point the frames together do not confirm is dissolved; if it remains in the stored file, the gate refuses it.
- Flux (below) for a star confirmed only on `J_k` is compared with its flux on `J_k`, against the noise of empty
  apertures on `J_k`.
- For a still, and for a clip frame whose neighbours all failed registration, nothing changes: the one original
  frame decides.
- As built [tested: restore-7, `gate.py`'s clip section, `tests/media/test_gate.py`, `test_clip_frames.py`,
  `test_jobs.py`]:
  - The frames together's stars are `original_stars` run on `J_k`. Those within the match radius of a star of
    frame k alone are frame k's.
  - Guard 1 measures each frame that gives every sample of the star's aperture. It uses the frame's own annulus
    where the frame gives all of it, and `J_k`'s annulus otherwise. A neighbour that gives only part of the aperture
    is not measured. Each frame's sigma_F is taken on that original frame unmoved, at the first 60 clear lattice
    places in row order (guard 1's own rule since gate-flux-floor-one, which spread the flux check's: spread, one
    job test's faint star at guard 1's edge flipped; guard 1 on the spread places is its own unit). On a test
    clip, the moved
    neighbours' lattice gave nan, 0 or a quarter of frame k's sigma_F there, and refused the scene's faint star. A
    light fixed to the sensor leaves a copy in `J_k` for each neighbour. That copy fails guard 1 on its own
    neighbour, once that neighbour is measured with part of its annulus outside the frame.
  - Guard 2 runs at every point the dissolve passes and the gate find, whichever rule confirmed it. A star that it
    or guard 1 refuses gets no footprint.
  - Guard 2's `J_k` and `U_k` take every registered neighbour wherever it overlaps frame k once moved and is not a
    codec copy, its blocks held or not (`temporal.Neighbour.uncopied`). A bright light fixed to the sensor can keep
    its own 128 px block from holding for every neighbour; there both means were frame k alone, guard 2 read
    nothing and the patch was kept as a star [tested: guard-one-places-one, the job scene's patch kept in 31 of 100
    draws, each such a block; over the overlap, in none of 400]. `J_k` for confirmation, guard 1 and the flux keeps
    the held blocks. Its known cost: a bright star of the scene that crosses a faint star's sensor place in a
    neighbour raises `U_k` there, and the faint star is refused [tested: as above, 1 of 91 faint stars].
  - A star only `J_k` confirms has no footprint. The filter and the first-scale smoothing leave it whole, and its
    flux in the variant is compared with its flux on `J_k`.
  - In a merged frame, every kept region takes back frame k's own original samples before the filter, so the exact
    check of a kept core holds, as for a still.
Measured on the owner's clips with the detector's own statistic (M16): an average of 8 registered frames showed
90 to 415 points per crop that the single frame does not confirm. How many of those the frames together confirm
and how many guard 2 refuses is for restore-7 to report.

**Dissolve passes** (pipeline, before the encode). At most three. Each pass finds the working image's points, as the
16 bit codes will be stored [tested: half a code made a point the passes never saw unrounded], at the dissolve's
threshold 4 and at the gate's 5 (the detector picks its filter partly by the threshold it is given) [proposed], and
for each unconfirmed point replaces its disc, the radius by section 3's rule on the working image, at least 3 px and 2
px wider on each later pass, fading over 4 px [proposed], by the working image smoothed over 2 B3 levels with the kept
regions, cores and edges, given no weight, the disc leaving every kept region's edge as it is [tested: a fill that
took a lit region's edge in kept a point 3.2 px from its core, in a bay the region wraps round, through three passes
on rp-b-03, restore-4e]; a point within 3 px of a kept core takes the original's samples instead, so the kept region
grows over it. Kept cores are never touched. A later pass looks only in tiles the last pass changed (the detector
works tile by tile). Each pass's count goes into the record.

**The gate** (on the stored file read back). `rejected` with `unconfirmed_points` when any point is unconfirmed, in any
frame. Then flux: for every confirmed star of section 3 whose aperture and annulus touch neither the border nor a
clipped region, the aperture sum of the linear luminance minus the mean of an annulus outside every other kept region,
aperture radius the star's footprint radius (at least 2 px), annulus from 3 to 7 px beyond it [proposed]. `F_o` on the
original lifted and stored as the job stores it, the lift undone, so only what the restoration did is measured (a
clip's since restore-7; a still's since gate-flux-floor-one, where against the original as decoded the 16 bit store's
rounding at a bright star's core refused an honest star of a still whose sky is one code) [tested]; `F_v` on the
variant with the lift undone, against the original's own annulus, so the star's own light is
compared and not the sky the restoration smoothed around it [tested: against each image's own annulus median, a
noisy sky's median under its mean dimmed 364 of 1571 stars of photo 1 by up to 90 sigma_F with every aperture sample
the original's]. `sigma_F`: 1.4826 x MAD of the same flux at empty places of the original,
60 points spread evenly over the points of a fixed lattice that are 12 px clear of every footprint and clipped region
(of those in row order the first, the last and evenly between; no random draw), and at least the aperture's rounding
noise: sqrt(N) times one of the original's codes' light at the median light of the empty apertures' samples, over
`sqrt(12)`, N the aperture's samples, one code's light from the file's own transfer (one code step over the encode's
slope there, as the noise floor of section 4, through the lift's slope for a clip) [decided by the lead at the
22:38 and 01:34 stamps of 2026-11-24 and 25, gate-flux-floor-one: the first 60 points in row order all lay on a
frame's top rows, and where more than half of their sums were equal, ten of twelve frames of the public sample, no
star was measured; the frames together's mean is not on the file's codes and gets no floor], measured once per radius
and not compared against where it is not a positive number. `rejected` with `star_flux_changed` when any star has
`|F_v - F_o| > 3 sigma_F` [proposed: measured worst 0.013 over 5736 stars of the five photos]. A star painted onto a
real one changes the real one's kept core and is refused as an unconfirmed place (restore-4e); the flux check stays,
and a test holds its tolerance at 3 sigma_F from both sides.

**The painted star test** (REQ-RST-6.7, P-RST-11). On the stored honest variant of a seeded synthetic scene, and of
every real photo of the corpus: add a Gaussian patch (sigma 1.3 px) to the stored samples at a place of a fixed lattice
12 px clear of every kept and clipped region, with a peak of 4 codes of 255 or 5 pixel noises around it, whichever is
larger, run the gate: refused, with the patch's place among the unconfirmed points. Each place that is not is tried
again at rising peaks, and the least refused is recorded; at half the peak the count is recorded, not asserted. The
sensitivity reached is stated per photo: the review script's `everyTrialCodes` [tested on the five photos: every place
from 4 codes on most, 8 at the worst, a place in crushed black or a flat region]. Beside the original's own stars
(restore-4e): a patch of 4 codes at 3, 4, 5, 6, 8, 10 and 12 px from each of 12 stars spread along the frame, in 8
directions, each place inside the frame's margin and outside clipped regions: refused, for an unconfirmed point at the
patch or a kept core's sample it changed; the peak is the lattice's, 4 codes or 5 pixel noises, and a place not refused
is tried at rising peaks [tested, restore-4e: the five crops, 3314 of 3314; the five photos whole, 3323 of 3326, the
three on rp-b-03 beside one faint star in a structured sky, refused from 5 and 8 codes, under that photo's stated 10,
and 3326 of 3326 after restore-4f; before restore-4e, AUDIT-B's probe passed 21 of 24 at 3 to 6 px on rp-b-05's
crop]. Raised samples (restore-4f): a single sample and 2 x 2 and 3 x 3 clusters on the lattice, beside the stars and
on their kept edges, each sample raised in every channel to the stated peak over the larger of its own luma and the
original's own there [decided 2026-11-19 by the lead: a sample counts as made up only when it stands above both]:
refused, for any reason the gate gives [tested, restore-4f: the five crops, 11496 of 11496; the five photos whole,
11467 of 11470, the three at one place of rp-b-03 whose sky the smoothing lifted 45 codes over the original's crushed
black, its ring uneven by 2.3 codes, refused from 8 codes, under that photo's stated 10]. Raised by the peak over the
stored sample alone, as AUDIT-B probed, the count is recorded: where the original's own sample is that bright, the
raised one is not brighter than what the original recorded [tested: on the lattice 166, 186 and 200 of 200 for a
sample, 2 x 2 and 3 x 3 on the crops, 177, 192 and 199 whole; beside stars and on kept edges every one].

The first candidate, for the record: the detector on the luma with its local background at the star scale removed (the
first two wavelet scales), found on the original's code scale with the lift undone, points at threshold 6 confirmed by
forced photometry at their own places, the dissolve filling with the plain cascade of the original over 3 levels
[proposed in restore-0; replaced by the above, tested in restore-4].

### 8. Encoding and storing a still (`services/media/encode.py`, `services/media/png16.py`)

- A restoration of a still is a PNG with 16 bits per channel, and the gate runs on that stored file [decided
  2026-11-11: what is served is the file the gate ran on; M8 is why 16 bits]. Pillow cannot write one (M17), so
  `png16.py` writes it with numpy and zlib: `IHDR` (depth 16, colour type 2, no interlace), an `iCCP` chunk with
  the original's profile when it has one, one `IDAT` with every row filtered by `Up`, `IEND`; zlib level 6
  [proposed: 46 MB in 4.2 s for 12 megapixels, against 48 MB in 0.9 s at level 1 (M13)]. No time stamp and no
  text chunk, so two runs write the same bytes. It is read back through ffmpeg as `rgb48le` (M17).
- The size is the cost: 46 MB where an 8 bit PNG is 5 MB. A smaller 8 bit rendition for a phone on a slow link is
  not part of this spec [open]; if one is ever served, it is gated as its own file (REQ-RST-6.13).
- A display copy of an 8 bit original is an 8 bit PNG written by Pillow with the profile; of a deeper one, a 16
  bit PNG by `png16.py`.
- Display orientation is not baked in and not written into the PNG: the variant record carries the original's
  `displayOrientation` and the web applies it as it does for an original.

### 9. Storage and serving (`services/media/variants.py`, `services/media/router.py`)

```
<ingest root>/<aa>/<sha256>/                 0700   (exists)
  original.<ext>                             0400   (exists, never touched)
  record.json, job.json, solution.json              (exist; the solve's records from before the runner)
  solutions/                                 0700   the runner's solve results
  variants/                                  0700
    <variantId>/                             0700
      variant.<png|mp4|mov>                  0400
      variant.json                           0400   MediaVariant
      graph.json                             0400   ProcessingGraph
      attempt.json                           0400   ProcessingAttempt, status ready
  attempts/                                  0700
    <attemptId>.json                         0400   every finished attempt: ready, rejected or failed
  jobs/                                      0700   the runner's job records, of every kind
    <job_id>.json                            0600 while it runs, 0400 once finished
```

- Files are written under the store root's `.partial/` (`ctx.partial`, the upload jobs design 3.1), hashed while
  written; the variant folder is assembled there and renamed into place whole (`ctx.publish`), which fails when
  the name exists, so nothing is overwritten and no variant folder is ever seen with some of its files; folders
  through the store's own `_private_folder` rule (`store.py:256-265`). The runner removes a stopped job's
  partial files when the job ends, not after a day.
- Ids: `graph_<h>` and `var_<h>` with `h` the first 16 hex digits of the SHA-256 of the canonical JSON of
  `{sourceSha256, kind, pipelineVersion, request}`; `att_<h2>` with `h2` from the graph id and the attempt's
  start time. The job id is the runner's `job_<hash16><16 hex>` (the upload jobs design 3.1). `pipelineVersion`
  is one constant in `services/media/`, raised by any unit that changes pixels: `1.<revision>.0` of the
  restoration producer (`services/media/jobs.py`), so the unit that raises the revision raises it too and a test
  holds them together. A rerun under a raised revision then gets new ids, and its variant is stored beside the older
  one, which stays as it was [tested: tests/media/test_jobs.py, both kinds; FIELD's finding of 2026-11-19, a photo
  restored under revision 2 could not be restored again under 3, since the write refuses an id it holds and every
  revision named its graphs under 1.0.0]. Revisions 1 and 2 stored their variants under 1.0.0.
- `GET /api/media/{sha256}/variants`: `{variants: [MediaVariant], attempts: [ProcessingAttempt]}`.
  `GET .../variants/{variantId}`: `{variant, graph, attempt}`. `GET .../variants/{variantId}/file`: the bytes with
  `Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`,
  `Content-Disposition: inline`, as the original is served (`services/ingest/router.py:226-234`), and byte
  ranges for clips. A hash or variant id that does not match its pattern, or a job id that does not match
  `JOB_ID_PATTERN`, is 422; an unknown one 404.
- There is no listing across uploads: a variant is reached only through its original's full hash, as an original
  is.
- `tests/fixtures/api_surface.json` gains the new routes and loses the old one in the units that add and remove
  them.

### 10. Clips (`services/media/clip_io.py`, `services/media/temporal.py`)

Every ffmpeg feature named here is used on both CI builds by a test of the unit; where the older build lacks one,
the job fails with a plain capability sentence, as a tiled HEIC does today. Already in code that the tests of
`main` run on both builds [verified: `services/media/discovery.py:232-250`, `services/media/runtime.py:112-126`
and `497-509`, `services/ingest/probe.py:195-196`]: `-noautorotate`, `showinfo`, `-fps_mode passthrough`,
`libx264`, `-c:a copy`, the `hash` and `framemd5` muxers. Run here on 8.1.1 only (M14), and on 6.1.1 [inference:
all are older than 6.1 as remembered from the release notes, not run]: `settb`, `setpts`, `setparams`,
`-enc_time_base` with a rational, `-copyts`, `-map 1:a?`, `-display_rotation`. `libx265` is in no test today.

**Probe.** `ffprobe -show_streams -count_packets` on the original: pixel format, range, matrix, transfer,
primaries, chroma siting, time base, and the number of video packets, which is the denominator of the `decode`
stage. More than one video stream, or an interlaced one, is refused.

**Decode, streamed.** One process:
`ffmpeg -v info -nostdin -noautorotate -i <original> -map 0:v:0 -vf showinfo -fps_mode passthrough -f rawvideo
-pix_fmt <the stream's own> pipe:1`. The job reads exactly one frame's bytes at a time from the pipe, while a
thread reads the log and takes each frame's integer `pts` from its `showinfo` line. Frame `k` of the pipe gets the
`k`-th time. The job fails with "The frame times could not be kept." when the counts differ, a time is missing, or
times do not strictly increase. Tested on ffmpeg 8.1.1 (M14); `-noautorotate`, `showinfo` and `-fps_mode
passthrough` are already used on both CI builds (`services/media/discovery.py:232-250`,
`services/media/runtime.py:508-509`).

**Registration** (per frame `k` and neighbour `j`, `|j - k| <= 3`) [proposed: three frames either side is a fifth
of a second at 30 frames per second; the scene moves 6 to 19 px per frame in the owner's clips (M16), so a longer
window would leave little overlap].
1. A whole-frame shift from the phase correlation of the two frames' mid-scale luma detail (wavelet scales 2 and
   3), with a Hann window and a parabola fit for the sub-pixel part. Shifts between frames further apart are sums
   of neighbouring shifts.
2. Quality, both measured: the closure error, `|s(k, k+2) - s(k, k+1) - s(k+1, k+2)|`, must be at most 0.5 px
   [proposed]; and the residual shift of each 128 px block, measured again by phase correlation after the
   whole-frame shift, must be at most 0.5 px for that block to be used [proposed: half a pixel is where a star of
   two or three pixels starts to smear; 128 px is a first block size, large enough to hold structure in a dark
   frame]. A neighbour that fails closure is not used for that frame; a block that
   fails is not used from that neighbour. Measured closure on the owner's clips: 0.07, 0.13 and 4.09 px (M16), so
   one of three would get no temporal step at the frames tested.
3. The neighbour is moved by `scipy.ndimage.shift` with linear interpolation, in linear light [linear: its
   weights are never negative, so REQ-RST-5.2 holds; cubic has negative lobes].
A whole-frame shift is exact only for a small turn of the camera. It is the first version; see section 18.

What restore-6 measured and built [tested: `tests/media/test_temporal.py`, synthetic clips, restore-6 report]:
- The cross power is divided by its magnitude to the power 0.5, not 1 (`crossPowerExponent`). On noisy pairs shifted
  up to 19 px, the full division missed the true shift by up to 0.23 px (93 pairs) and the square root by 0.049 px at
  the 99th percentile and 0.108 px at worst (401 pairs); a second pass on the shift that is left gained nothing.
- A consecutive pair holds when every triple of the window that contains it closes; with no triple (a window of two
  frames) nothing holds. Closure measures whether the shifts agree, not whether the frames do: through a frame of
  another scene the correlation peaks still add up, so such a frame passes closure and the frame after it is
  registered through it. The block residuals refuse that frame.
- A block with no detail does not hold, and a sample read from outside the neighbour's frame once moved is not used.
  A neighbour left with no usable sample is not used at all.

**Merge, only where frames agree.** For frame `F` and each registered neighbour `N_j`, per pixel:
`D2 = mean over a 5 by 5 window [proposed] and the three channels of (N_j - F)^2`, `v = 2 sigma^2` with `sigma` from the noise
table at the pixel's own smoothed intensity, `e = max(D2 - v, 0)`, and the weight `a_j = v / (e + v)`. Then
`out = (F + sum_j a_j N_j) / (1 + sum_j a_j)`.
- Where the two agree within the noise, `a_j` is 1; where they differ by four noise sigmas it is 0.11; by six,
  0.05; it is below one tenth beyond 4.3 sigma, the number P-RST-22 tests. This is the pairwise rule of the HDR+
  burst merge, written per pixel, with the measured difference reduced by its expected noise first [inference:
  Hasinoff and others 2016, named from memory; the paper could not be read. Reducing by the noise and the tuning
  factor 1 are [proposed]].
- `a_j` is set to 0 in a block that failed registration, and at every sample that is a codec copy: equal in all
  three planes to the previous original frame at the same place while the shift between those two frames is over
  half a pixel. Measured share of exact repeats on the owner's clips: 37 to 96 percent (M16).
- The frame's own weight is 1 and no `a_j` exceeds 1, so the frame's own sample always weighs most (REQ-RST-7.4).
- When the noise could not be measured there is no merge.
- The pairwise weight alone does not keep out a point that frame `k` contradicts [tested: restore-6]: with every
  neighbour carrying a point that frame `k` lacks, the detector found it in the merged frame in 10 of 10 trials at
  every peak from 3 to 30 noise sigmas, since each weight falls only as one over the squared difference and six
  neighbours add up. So the merge also gives a neighbour no weight wherever its luminance difference from the frame,
  through the detector's own kernel, exceeds 3 times that response's noise (`disagreementZ`), nor within 3 px of such
  a sample (`disagreementReachPx`) [proposed: restore-6]. The response's noise is taken tile by tile as the smaller
  of 1.4826 x MAD of the response over the usable samples and the two frames' own `sigma_m` added in quadrature:
  each frame's `sigma_m` alone was 1.8 times too large on structured synthetic skies, since the scene cancels in
  the difference, and the frames' own keeps a difference that covers a tile from widening the test.
- With it, a point of 4.5 to 200 noise sigmas drawn into all, some or one of the neighbours carried less than one
  noise unit of the merged frame into it in every trial (501 of 501 seeds at 4.5, seed 712585 included); at 4.0
  sigmas it carried less than one noise unit in 500 of 501 seeds (in seed 712585, where frame `k` itself has a +2.9
  sigma upward noise peak at the point's place and one half-pixel-shifted neighbour stays at 2.89 difference sigmas
  while the other five exceed 3, that neighbour carries 2.50 noise units, still below `CONFIRM_THRESHOLD_SNR` and
  not a point source of output frame `k`), and at 3.5 sigmas in 39 of 40 seeds (35 of 40 at a threshold of 4 under
  the detector's `sigma_m`, 36 of 40 under the plain MAD; never a point source of output frame `k` in any of the 40
  seeds or 712585) [tested: restore-6 and quantised-noise v2]. Fainter, it is not always kept out: at 2, 2.5 and 3
  sigmas with every neighbour carrying it, it brought a noise unit or more in 18, 6 and 3 of 24 trials. Near frame
  `k`'s own noise such a point cannot be told from it: that is the faint star of section 7, which guard 1 judges at
  the gate. The cost, on the steady sky of `tests/media/test_temporal.py` (stars, no clouds, a pan of 6 to 19 px per
  frame, every neighbour registered and moved as the job moves it): fine noise left 0.274 of the frame's, against
  0.267 for the pairwise weight alone (medians of 12 seeds; 0.269 on seeds 0 to 11 under quantised-noise v2). An
  earlier probe of restore-6 on a scene that did not move, with the point test's noise taken from the whole frame,
  gave 0.395 against 0.380; it is not the merge as built.

**Per frame, after the merge:** the stars of that frame, confirmed on the original frame alone or on its original
frames together (sections 3 and 7), the spatial filter (section 5), the dissolve passes (section 7), then the
clip's one lift (section 6).

**Frames in a pool of worker processes** [decided 2026-11-11: the product may use the laptop's cores at run time;
the limit of two processes in the lane contract is for agents' test runs, not for the app]. The job's child
decodes the clip once, in order, and hands the frames out in runs of consecutive frames, each run with the three
neighbours either side that its window needs [proposed: runs of 8 frames]. Each worker does everything between
decode and encode for its run and returns the finished frames; the child writes them to the one encoder in frame
order. The pool has a stated default size, the machine's cores less two and at least one [decided by the lead at the
16:24 stamp of 27 Nov, clip-workers-one; it was half the cores], and no more than the clip's frame allows on the
machine's memory: the most workers whose job, in each stage that holds a pool its own process and each of the pool's
workers (`frame_pool.STAGE_FOOTPRINTS`, a base and so many bytes a pixel of the frame, each the line on or over every
peak measured on cuts of 1920x1080 to 8192x4352 [tested: clip-workers-memory-one]), fits in half the memory the
machine gives the app, its physical memory or a Linux control group's lower limit [proposed: the half]. The
restore's pool takes the path the measure found: a clip whose measure found a noise table restores with the heavier
workers (on 1080p cuts with ffmpeg's noise a restore worker peaked at 3.1 GB, without a table at 1.7), and until the
measure has said, so for the stars' pool and the job's time bound, the heavier is taken [tested]. The measure itself
runs in a pool of one between the stars' pool and the restore's, so the memory it takes leaves with its process
before the restore's pool starts (a process on macOS keeps the memory of the arrays it frees): on 24-frame cuts at a
pool of one the job's own peak fell from 3.13 to 0.59 GB at 1080p and from 12.51 to 3.72 GB at 4K, the whole job's from
4.87 to 3.70 and from 18.45 to 14.15 GB, every stored byte the same [tested: clip-measure-memory-one]. At 4K the
measure's process holds about 12.5 GB, so the job wants about 16 GB there: under a 16 GiB laptop's whole memory,
over its half, and on 8 GiB it does not fit [tested; open].
The playback copy's bytes follow the encoder's thread count (`frame_pool.encoder_threads`) and so the workers limit
in the environment, never the pool's size or the memory bound, and nothing pins them across machines [tested:
clip-workers-one, the public clip's copy another SHA-256 at 6, 9 and 16 threads]. The copy keeps every frame time
of the lossless file: its encoder counts in the stored stream's own time base, and its gate refuses a copy whose
frame times differ before any PSNR is read, since ffmpeg's psnr filter pairs frames by time. Left to itself the
encoder counts in one over the frame rate ffmpeg guesses (359/12 and 120 a second for two real clips of uneven gaps
in 1/600 s); it moved up to 782 of a clip's 816 frame times by a tick, the gate compared frames that were not each
other's, and one clip was refused at every quality while the other failed on a count, so neither was ever shown
[tested: playback-copy-shown-one, restore revision 24]. The pool is bounded:
no more runs are handed out than there are workers, so memory does not grow with the clip. The pool is in the job
child's process group, so a cancel or the bound stops it (the upload jobs spec, design 3.3). The result must not
depend on the pool's size: a test runs one clip with one worker and with two and compares the stored files'
hashes. Two, because agents' test runs stay inside the lane's limit of two processes; only the timed run on the
owner's clips uses the default pool, and the unit asks the lead for a time to run it [proposed].

**The gate in the same pass** [tested: clip-speed-one; decided by the lead at the 16:24 stamp of 27 Nov]. Each worker
gates each frame of its run as soon as it has restored it, on the very planes it hands the encoder, by the gate's
own steps (`clip_frames.restore_and_gate_run`: the window, the frames together and the stars rebuilt from the
original frames alone, its own tile searches). The child keeps each frame's digest as it writes it; once the stored
file is written and checked, Checking reads it back once and proves, frame by frame, that it decodes to exactly the
planes gated (the store is lossless, section 10's crf 0); only then do the gates stand. Where one frame differs, the
gate reads the stored file and the original again in a pass of its own, as it did before. Each worker counts each
frame it has restored and gated in a counter its pool shares, so Restoring moves one frame at a time; Checking counts
the frames it proves and is listed only once Saving has reported (the web's rule, clip-checking-row-one). On the
public clip (328 frames at 1080p, 6 workers, a load of 10 to 14) the job took 291 to 293 s with the gate's second
pass and 269 to 277 s in one, every stored byte and the playback copy's the same: the gate's own work is the same,
only the second pass's barrier and decodes go (394 s to 287 s at a load of 30). Checking fell from about 130 s to
under 1 s, and the longest silence from 21 s to 8 s.

**Encode, streamed.** Linear light back to the stream's own Y'CbCr (section 1), written frame by frame to:

```
ffmpeg -y -v error -copyts
  -f rawvideo -pix_fmt <same> -s <W>x<H> -framerate <nominal> -i pipe:0
  -i <original>
  -map 0:v:0 -map 1:a?
  -vf settb=<time base>,setpts='<expression>',setparams=range=..:colorspace=..:color_trc=..:color_primaries=..
  -fps_mode passthrough -enc_time_base <time base> -video_track_timescale <its denominator>
  -c:v libx264 -crf 16 -preset medium -pix_fmt <same>
  -c:a copy -map_metadata -1 <partial file>
```

- Frame times: `setpts` gets an expression in the frame count `N` that returns the source's own integer times: the
  first time, plus `N` times the commonest gap, plus one `gte(N, k)` step for every frame whose gap differs,
  written as a balanced tree of brackets so the evaluator never recurses deeply. 971 characters for 150 frames
  with uneven gaps [tested, M14]. `-enc_time_base` keeps the encoder from rounding times to the nominal rate, and
  `-copyts` keeps the audio's own times, so the offset between video and audio is the source's. An expression over
  100 000 characters fails the job with a plain reason [proposed: one argument is limited to 131072 bytes on
  Linux; inference]; the owner's clips need a few thousand.
- Audio: `-map 1:a? -c:a copy` copies every audio stream. The container is the original's own family (QuickTime
  stays QuickTime, MP4 stays MP4) [proposed: the best chance that every audio codec copies]. Streams that are
  neither video nor audio are not copied, and the record counts them.
- `-map_metadata -1`: no container tag of the original (capture time, place) reaches the variant (REQ-RST-9.4)
  [decided 2026-11-11: an export is made to be shared; the owner can ask for their own metadata later].
- `-crf 16`, preset `medium` [proposed: the x264 default preset; 16 is below the range commonly called visually
  lossless; inference, the FFmpeg wiki page could not be read]. The gate measures what the encode did to star
  flux; if 16 fails the tolerance on real clips the unit lowers it and says so. The value stays [proposed] until
  it is set from restore-7's before and after pictures (section 6).
  - As built: crf 0, which x264 makes lossless [decided 2026-11-19 by the lead: what is served is the file the gate
    ran on; a smaller viewing copy would need a gate of its own and is not built now]. A 10 bit clip, stored by
    x265, is lossless only with x265's own `lossless=1`, which the encoder adds at crf 0 [tested: AUDIT-B's verdict
    main-playback-live, x265 at crf 0 alone moved 42.65 percent of a 10 bit clip's samples by up to 12 codes and
    its gate refused every 10 bit restoration; tenbit-exact-one, a 10 bit encode at crf 0 decodes code for code].
  - The still's gate compares the stored file with the original lifted to within one 16 bit code. On synthetic
    frames, crf 16 moved a star core's samples by up to 15 codes of 255 between two encodes that were equal there.
    On the owner's clips, lifted as the job lifts them, it moved a sample by up to 24 to 40 codes. crf 0 moved
    none, at 1.6 to 3.7 times the bytes, and at either value two encodes of one input were byte-equal [tested].
  - The gate on a clip compares the Y' plane alone, scaled to 16 bit codes, so one such code asks for equal codes.
    A 4:2:0 chroma sample covers two by two pixels, so at a kept core's edge it holds light from outside the core.
  - The gate's flux check on a clip compares the variant, lift undone, with the original lifted and stored as the
    job stores it, lift undone, as `expected` does for samples. Compared with the original's own light, an 8 bit store
    of a lift of 16, its chroma at half resolution again, moved a bright star's core by up to 0.13 of white on the
    owner's clips. Their empty apertures measured 1e-5, so every honest frame was refused [tested: restore-7].
- A 10 bit clip: `libx265` with `-pix_fmt yuv420p10le`, the colour fields in `-x265-params` as well, `-tag:v
  hvc1`. The job asks `ffmpeg -encoders` first and fails plainly without the encoder.
- Two runs must write the same bytes (REQ-RST-5.4). x264 is expected to give the same stream for the same input,
  settings and thread count [inference]; if the unit's test shows otherwise it pins `-threads`.
- Display orientation: a second pass copies the streams into the final partial file with `-display_rotation`,
  `-display_hflip` or `-display_vflip` on the input [tested, 8.1.1: the matrix is written and the video packets
  are unchanged; the option on the piped input is ignored (M14)]. The angle is the one that makes ingest's own
  reader (`display_matrix_hint`, `services/ingest/metadata.py`) return the original's `displayOrientation`; a test
  tries all eight orientations.

**The last frame's duration** [tested: restore-5b, `tests/media/test_clip_io.py`]. How long the last frame is shown
is the video stream's presentation end (its start plus its duration) minus its last frame time. The encoder gives
every frame the input's frame duration and the muxer keeps the last one's, so the piped input's rate is one over
the original's last frame duration. That came back exact for every last duration of 1 to 60 ticks of 1/600 on
regular frame time lists, in mov and mp4 (360 of 360), and on the owner's three clips. Where the gaps vary at
random by up to 5 ticks, the encoder's decode order moved the end by 1 to 7 ticks: in 5 of 16 lists encoded
directly (restore-5b's run, 1 to 6 ticks) and in 5 of 8 lists copied by `copy_clip` (its reader's run, 2 to 7
ticks). The stream copy that turns a clip moved it by 3 ticks on the test clip. Every frame time stays the
original's there, so the check records the duration and does not refuse it [proposed].

**Checks on the stored clip, before the gate:** the video packet times equal the source's list exactly; each
audio stream's packet hash (`ffmpeg -map 0:<index> -c copy -f hash -hash sha256`, as
`services/ingest/probe.py:195-196` computes it) equals the one stored at ingest and its packet times equal the
source's; the display orientation reads back the same. Any difference is `rejected` with `frame_times_differ` or
`audio_differs`.

As built [tested: restore-5b], the check also records whether the last frame is shown as long as the original's
(above).

**The gate on a clip:** the variant and the original are decoded side by side, and section 7 runs on each pair of
frames. The gate holds the same window of original frames as the merge and registers them again by the same rule,
so the frames together and the unshifted mean of section 7 are rebuilt from original pixels alone, never taken
from the pipeline.

**Memory.** Each worker holds its run, the window's neighbours and a fixed number of working frames, as float32.
For the largest of the owner's clips that is about 32 MB per frame. The child and each worker record their peak
resident size (`resource.getrusage`), and P-RST-17 holds the bound.

**The frames together and the unshifted mean, as built** [tested: restore-6, `services/media/temporal.py`]: `J_k`
takes, at each pixel, frame `k` and the samples each neighbour may give there (inside its frame once moved, in a
block that held, not a codec copy); `U_k` takes the same frames at each pixel, unmoved. A codec copy carries the
previous frame's light, not this frame's, so it is left out of both, as the merge leaves it out.

**A clip through the job, as built** [tested: restore-7, `jobs.py`, `clip_frames.py`, `tests/media/test_jobs.py`]. In
the media child:
- The original is hashed, then probed.
- A first decode keeps the 8 measure frames. The noise table and the lift are measured once from them.
- A second decode feeds the pool. Each frame is prepared in the photo path's order (`clip_frames.prepare_frame`),
  goes through the dissolve passes and is lifted. The frames come back in order to the encoder, under the job's
  partial name.
- When the clip carries an orientation, the orientation pass follows. The stored-clip checks then run.
- A third decode pairs each original frame with its stored frame. The pool gates every frame
  (`clip_frames.gate_run`), with the window, the frames together and the stars rebuilt from the original frames
  alone. `gate.clip_record` adds the frames' counts up.
- The original is hashed again. The variant is moved into its folder from the partial file, and the partial
  files are removed on every other way out.

Other choices as built:
- Without a noise table nothing changes a frame, so every point is the original's own and the dissolve passes are
  left out (exact: a test runs them and compares).
- Without a noise table each kept region is a core over the samples it reaches (`clip_frames.original_side`, which
  the store and the gate share), so the frame is stored as the original lifted and the gate asks exactly that. A kept
  edge's blend fades a star into a filtered sky; with nothing filtered it pulled the rims toward the darker free
  samples around them and drew thin dark lines on lit ground and beside bright stars, other ones on every frame:
  a median of 24 to 540 samples a frame 32 codes darker on every clip held [tested: clip-motion-measure, restore
  revision 22].
- The job's child is a daemonic process. The pool clears the child's own daemon flag, since multiprocessing forbids a
  daemon to start children. A stop of the child's group still ends the workers [tested].
- The bound counts a clip's frames from its record's duration and rate, rounded up and one more, at 60 frames a
  second where the record gives no rate [proposed]. It divides them by the pool's workers. Its rate is 20 s for each
  megapixel of a frame, not 6 [proposed]: three times the worst rate measured on the owner's clips, 6.7 s per
  megapixel of a frame for each of 2 workers, under a load of 13 to 19 [tested]. At black, every frame's hundreds of
  stars are found twice, once to restore it and once to gate it, and the gate also searches for points and checks
  each star's flux.
- The variant's `frameTimesSha256` is the SHA-256 of the canonical JSON of {"timeBase": "n/d", "frameTimes": [...]}
  [proposed].
- `ALBEDIAN_MEDIA_WORKERS` holds the pool under its default for agents' test runs. The product sets nothing.

**What to expect on the owner's clips** [tested, M16]. Two of three are recorded almost entirely at black, with
nothing measurable to reduce and one code step above black to lift; their honest result is a nearly unchanged clip
and a plain note saying why. The third has structure, and the temporal step gains less than independent frames
would. A unit that cannot show an improvement there says "unsolved on real data".
- Measured by restore-6 on 13 frames from the middle of each clip, whole frames [tested, counts only]: on all three
  more than half of the luma's fine detail is exactly zero (0.60, 0.91 and 0.97, medians of 9 frames), so by
  REQ-RST-4.3 no noise is measured and no merge runs. Registration held for none of 21 frames: the scene moves a
  median of 9 to 54 px per frame there, closure errors have medians of 0.85 to 2.9 px, and with closure set aside
  the 128 px blocks keep 0.6 to 1.5 percent of a neighbour's samples. Unsolved on real data: block-wise or flow
  registration (section 18) is the next thing to measure.

### 11. The job (`services/media/jobs.py`)

- `POST /api/media/{sha256}/restore` validates the request, computes the ids and calls
  `runner.start(kind, subject=graphId, request)` (the upload jobs design 3.2 and 3.10). When that variant is
  stored, the answer is the runner's current-job answer: 200 with the `succeeded` job that made it. A request
  that matches an active job joins it; else the runner makes a `queued` job in its `media` group, and the route
  answers 202 with it. The kind's work runs in the `BoundedWorker` child the runner's context gives it: the child
  gets the store root, the hash and the request, sends progress events, and returns records. Pixels never reach
  the API process; for a clip they pass only between the child and its pool of workers (section 10).
- States: `queued`, `running`, `succeeded` (the attempt is `ready`), `rejected` (it ran to the end and a check
  said no), `failed`, and the runner's `canceled` (REQ-JOB-4) and `interrupted` (REQ-JOB-3.2). A still's child, as a
  clip's, never ends without an attempt that says why [decided 2026-11-29 by the lead, photo-child-attempt-one]: any
  error no step names, a record the contract refuses among them, keeps a failed attempt with the internal error's
  sentence, until the variant, which names its attempt as ready, is being published; an error after that is the
  runner's.
- Stages and their counts (REQ-RST-8.1): `decode` frames of the counted video packets; `measure` frames of the
  sampled frames; `restore` frames; `encode` frames; `write` bytes with a null total until the file is closed;
  `verify` frames. The job record is written when a stage completes and, for a clip, at most once a second while
  it advances [proposed]. A still sends each step's end as it ends [decided 2026-11-28 by the lead, photo-steps-one]:
  `measure` once its stars, noise and kept regions are found, `restore` once the passes end, `encode` once the file is
  written and read back, each once, as the first attempt ends it (a still restored again without its grain sends none
  twice, a stage's count never falling back); `verify`, the gate on the file read back and a barred still's stored
  file holding the picture it gated, with the last verdict, before `write`, which only a ready still runs.
- Time bound: `120 s + 6 s x megapixels x frames`, divided for a clip by the number of workers [proposed: three
  times the prototype's measured still rate of about 2 s per megapixel (M13), and a base for starting the child,
  probing and hashing]. That is about 3 minutes for a 12 megapixel photo. It is a bound, not the target.
- Speed targets [decided 2026-11-11 that there are targets and who reports them; the numbers are proposed].
  restore-3 reports the still path's seconds per megapixel on one core (decode, stars, noise table, filter and
  lift) and brings it to at most 0.5 s per megapixel [proposed; the prototype needs 1.2 to 1.9 for the stars, the
  noise table and the filter alone, M13]. restore-7 reports the time for each of the owner's clips against the
  target of a 15 second clip of 2.4 megapixel frames in under 10 minutes on this laptop [proposed]. A unit that
  misses its target says what dominates the time, with the seconds per step.
- At the bound, or on any failure, the partial file is removed and an attempt record with status `failed` is
  stored.
- The original is hashed at the start and at the end (REQ-RST-1.2).
- Fixed failure sentences, the only text a failed job stores. The time-limit and internal-error sentences are the
  kind's own, passed to the runner; a job a stopped server left `running` stores the runner's "The server stopped
  before this job finished.":
  "The file could not be decoded."; "This kind of file is not supported yet: <format>." with `<format>` from a
  fixed list of format names; "This ffmpeg cannot do what this file needs: <capability>."; "A display copy is not
  made for a clip."; "The frame times could not be kept."; "An audio stream could not be copied unchanged.";
  "The original changed while the job ran."; "The restoration stopped at its time limit."; "The restoration
  stopped on an internal error."
  A clip's restoration that stops on an error no step names, a record the contract refuses among them, keeps
  a failed attempt with the internal-error sentence, so its child never ends without one; once its variant
  is being published the error is the runner's [decided by the lead at the 06:36 stamp of 29 Nov,
  noise-below-black-one].

### 12. Export and the manifest (`services/media/router.py`, `services/media/variants.py`)

- `GET /api/media/{sha256}/variants/{variantId}/export`: the stored file with
  `Content-Disposition: attachment; filename="albedian-<variantId>.<ext>"`. The name holds no title.
- `GET /api/media/{sha256}/variants/{variantId}/manifest`: the manifest, as an attachment named
  `albedian-<variantId>.manifest.json`. It is built on request from the three stored records and the solution id
  read at that moment, so it is the same for the same stored state and holds no clock of its own.
- Fields: `format` ("albedian.export-manifest"), `formatVersion` (1), `sourceSha256`, `variant`, `graph`,
  `attempt`, `observationSolutionId` when the upload has a `succeeded` solve (`newest_solution_id`), `disclosure`.
- It holds no title, file name, capture time, place or path: the three records hold none (P-RST-19). The exported
  file carries no container tag of the original either [decided 2026-11-11: an export is made to be shared; the
  owner can ask for their own metadata later].
- A photo's export is the variant's PNG. A JPEG export is not offered [open].

### 13. The display copy

Steps: decode (section 1), encode (section 8), store (section 9). The graph has the two steps `decode`, whose
parameters are the colour description's fields, each `measured` from the file's tags or `default` with the
assumption's reason, and `encode`, whose parameters are the container, the bit depth and the zlib level.
Verification: decode the written PNG and compare every sample with the decoded original; equal, or `rejected` with
`copy_differs`. Its job stages are `decode`, `encode`, `write` and `verify`, one frame each.

For a HEIC the "decoded pixels" are R'G'B' after the matrix and chroma interpolation of section 1, at 8 bits: what
a correct viewer shows, kept without loss from there on. Its stored luma and chroma samples are not what the PNG
holds, and the disclosure says "re-encoded".

Chrome and Firefox do not draw HEIC; Safari does from version 17 [verified: caniuse.com/heif, read through a fetch
on 2026-11-11]. The client asks for a display copy, through the same route as any other variant, after an upload
whose stored type is `image/heic` or `image/tiff`; ingest makes nothing on its own [decided 2026-11-11: one route
for every variant]. Wiring the web app to it is a unit of the `experience` owner. A clip gets no display copy in
this spec [open].

### 14. The contract (`packages/contracts/src/media.ts`, `services/contracts/media.py`)

`SourceAssetSchema`, `AudioStreamDescriptorSchema`, the orientation helpers and the patterns stay as they are.

**Removed, because nothing produces or enforces them:**
- `ProcessingNodeSchema.inputNodeIds`, `maskId`, `modelSha256`, `preservePointSources`; `ProcessingGraphSchema.
  parentGraphId`, `profileName`, `fidelityPolicy` and `FidelityPolicySchema` (five flags nothing enforces);
  `validateProcessingGraphDAG` and `computeNodeCacheKeys` with their tests [decided 2026-11-11: nothing branches
  or caches, and the contract must not describe what does not exist].
  `ProcessingNodeSchema` and `ProcessingOperationKindSchema` give way to `GraphStepSchema` and `GRAPH_STEP_KINDS`.
- `AttemptEvaluationMetricsSchema` whole: `evaluationMethod`, `hasPairedReference`, `shadowSnrGainDb`,
  `estimatedNoiseReductionPct`, `pointSourceRetentionRatio`, `falsePointArtifactCount`,
  `faceRegionStabilityScore`, `temporalFlickerIndex`, `audioSyncOffsetMs`, `validityNotes`.
- `ProcessingAttemptSchema.parentAttemptId`, `label`, `cacheKey`, `gpuMs`, `outputVariantId`, `metrics`, and the
  statuses `evaluating`, `canceled` and `superseded`.
- `MediaVariantSchema.label`, `summaryNote`, `frameTimestampsMs`, `audioStreamCopiedFromSource`,
  `audioSyncOffsetMs`.
- `ExportArtifactSchema.sessionId`, `outputUri`, `containerFormat`, `videoCodec`, `audioPreserved`, `audioCodec`,
  `audioSyncOffsetMs`, `processingGraphId`, `catalogCitations`, `epistemicSummary` (with `strictFidelityEnforced`).

**The wire rules** [decided 2026-11-11, after the restore-1 audit] live in one small module per language that imports no
other contract file, `packages/contracts/src/wire.ts` and `services/contracts/wire.py`; the media contract and the two
ingest shapes a media record embeds (an audio stream, a display orientation) use them:
- Keys are camelCase and nothing else. A Python field name sent over the wire is refused at every level with the
  message an unknown key gets; Python code builds a record by field name with `model_validate(data, by_name=True)`.
- Every number is finite; an integer field holds a safe integer (magnitude at most 2^53 - 1) and anything larger is
  refused; a whole number written as a float (1.0, 1e0) is that integer; minus zero is zero; a boolean is never a
  number.
- A length is counted in UTF-16 code units, and no string of a media record holds a lone surrogate.
- A SHA-256 is 64 lower-case hex characters; the UTC instant is one form, with Z, on a real calendar day, defined once
  in the wire module, which the ingest contract takes it from too.

**No free text** [decided 2026-11-11, after the restore-1 audit: a list of forbidden shapes can never be complete].
Every text a media record holds comes from a closed list both languages define and compare through the fixture; a
template's `{slot}` holds a value of its list or a whole number in its range, written without a leading zero, so no
date, clock time or coordinate fits in one:
- `failureReason`: exactly one of the fixed sentences of section 11, with the runner's "The server stopped before this
  job finished.": 10 templates; `{format}` takes one of 18 format names (section 1 for stills, section 10 and
  restore-5's `clip_io` for clips) and `{capability}` one of 11 capabilities; 37 sentences in all.
- `notes`: one of 8 fixed sentences [proposed], each from a requirement that asks for a note: the noise could not be
  measured (REQ-RST-4.3); a clip recorded almost at black (REQ-RST-4.3, section 10); a requested exposure held by a
  bound (REQ-RST-4.5); registration that did not hold for every frame (REQ-RST-7.2); points dissolved before the gate
  (REQ-RST-6.3); clipped regions left out (REQ-RST-6.8); streams that are neither video nor audio (section 10); a lift
  held by its maximum (REQ-RST-4.4).
- An assumption's `reason`: the one sentence of its field and assumed value, from section 1's assumptions (8, one
  per field and value: range limited or full, matrix BT.709 or BT.601, transfer sRGB or BT.709, primaries
  unspecified, chroma siting left); `assumed` is one of the values an assumable field holds.
- A parameter's `basis`, by its origin: `measured`, one of 10 sentences naming what on the file it was read or
  measured from; `requested`, the request field (`exposureEv`); `default`, one of 5 templates naming its source
  ("Proposed in design section {section}.", "Decided by the lead in design section {section}.", "Verified at its
  source in design section {section}.", "Required by REQ-RST-{criterion}.", "The detector's own floor."), with
  `{section}` 1 to 18 and `{criterion}` one of the spec's 84 acceptance criteria (1.1 to 12.4): 139 sentences.
  [decided 2026-11-11, after the restore-1-v2 audit: two number slots read together as a date or a clock time, and
  named criteria that do not exist.] The criteria are `RESTORATION_CRITERIA` in both languages, written from
  `requirements.md` by `scripts/restoration_criteria.py`; the contract test fails when the spec and either list
  differ, so a change to the requirements reruns the script.
- A parameter's `name` is a row of the step parameter table and its `value` of that row's type and range
  [proposed: the parameters sections 1 to 10 name, 38 rows; a unit that needs another adds its row first]:

| Step | Parameter: type and range or values |
|---|---|
| decode | `transfer`, `matrix`, `range`, `primaries`, `chromaSubsampling`, `chromaSiting`: the colour enums; `pixelFormat`: 11 formats (also encode); `bitDepth`: integer 8 to 16 (also encode) |
| encode | `container`: png, mov, mp4; `encoder`: png, libx264, libx265; `preset`: x264's 10 names; `crf`: integer 0 to 51; `zlibLevel`: integer 0 to 9 |
| find_stars | `tilePx`: integer 16 to 4096; `overlapPx`: 0 to 1024; `confirmThresholdSnr`: 0 to 100; `matchRadiusPx`, `mergeRadiusPx`: 0 to 64; `footprintMaxPx`: integer 1 to 256; `clippedGrowPx`: integer 0 to 64; `statistic`: the gate's statistics (also dissolve_unconfirmed) |
| measure_noise | `bins`: integer 3 to 24; `blockPx`: integer 2 to 4096 (also register) |
| register | `windowFrames`: integer 0 to 30 (also temporal_merge); `closureMaxPx`, `blockResidualMaxPx`: 0 to 100 |
| temporal_merge | `windowPx`: integer 1 to 31; `toleranceFactor`: 0 to 100 |
| spatial_denoise | `levels`: integer 1 to 8; `sigmaScale`: 0 to 100 |
| dissolve_unconfirmed | `maxPasses`: integer 0 to 3; `variantThresholdSnr`: 0 to 100 |
| lift | `gainAtBlack`, `maximumGain`: 1 to 1000; `targetMedianCode`: integer 0 to 255; `quantisationBoundSteps`: 0 to 256; `exposureEv`: 0 to 6 |
| copy_audio | `streams`: integer 0 to 64 |

The ranges are bounds a value can never pass, not the values the design proposes. Ids and hashes have the exact form
their minting code writes: `graph_`, `var_`, `att_` and 16 hex characters; `sourceAssetId` is `src_` and the source's
first 16 hex characters, as ingest names an asset (`services/ingest/router.py`), and equals its own source's;
`observationSolutionId` is `sol_` and the source's first 16 hex characters (REQ-JOB-5.8) and is the manifest
source's; `jobId` is `JOB_ID_PATTERN`; a version's three parts are 0 to 99 with no leading zero [proposed]; a variant's
audio stream has a 64 hex packet hash and a codec of lower-case letters, digits and underscore, at most 32 [proposed:
as ffprobe names one], and is strict: the ingest shape it extends drops an unknown key, the variant's refuses one
[decided 2026-11-11, after the restore-1-v2 audit]; a disclosure is one of the two fixed sentences.

**The new shapes (Zod).** `sha256()`, `utcInstant()`, `wireNumber()` and `wireInt()` are the wire module's; the
closed lists above are `FAILURE_SENTENCES`, `NOTES`, `ASSUMPTION_REASONS`, `BASES`, `TEMPLATE_SLOTS` and
`STEP_PARAMETERS`. The numbers below are written `z.number()` for short; every one is `wireNumber()`, and every
`.int()` one `wireInt()`.

```ts
export const VARIANT_KINDS = ['display_copy', 'restoration'] as const;
export const PARAMETER_ORIGINS = ['measured', 'requested', 'default'] as const;
export const GRAPH_STEP_KINDS = [
  'decode', 'find_stars', 'measure_noise', 'register', 'temporal_merge', 'spatial_denoise',
  'dissolve_unconfirmed', 'lift', 'encode', 'copy_audio',
] as const;
export const MEDIA_ID_PATTERNS = {
  graph: '^graph_[0-9a-f]{16}$', variant: '^var_[0-9a-f]{16}$',
  attempt: '^att_[0-9a-f]{16}$',
  sourceAsset: '^src_[0-9a-f]{16}$', solution: '^sol_[0-9a-f]{16}$',
} as const;
// The job id is the upload job runner's: JOB_ID_PATTERN moves to this file, beside SHA256_HEX_PATTERN, and
// ingest.ts imports it from here (the upload jobs design 3.8)
export const DISCLOSURES = {
  display_copy: "The original's own pixels, re-encoded without loss so a browser can show them. Nothing was restored.",
  restoration: "Restored from the original's own pixels with deterministic filters. Nothing was generated.",
} as const;

export const RestoreRequestSchema = z
  .object({ kind: z.enum(VARIANT_KINDS), exposureEv: z.number().min(0).max(6).optional() })
  .strict()
  .refine((r) => r.kind === 'restoration' || r.exposureEv === undefined, { message: 'a display copy takes no option' });

export const GraphParameterSchema = z
  .object({
    name: z.enum(PARAMETER_NAMES), // a row of the step parameter table
    value: z.union([z.number().finite(), z.string(), z.boolean()]),
    origin: z.enum(PARAMETER_ORIGINS),
    basis: z.string(), // what it was measured from, the request field, or the source: BASES[origin]
  })
  .strict(); // refined: the value is of its row's type and range; the basis is one its origin allows

export const GraphStepSchema = z
  .object({
    kind: z.enum(GRAPH_STEP_KINDS),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    parameters: z.array(GraphParameterSchema).max(64),
  })
  .strict();

export const ProcessingGraphSchema = z
  .object({
    id: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.graph)),
    sourceSha256: sha256(),
    kind: z.enum(VARIANT_KINDS),
    pipelineVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    request: RestoreRequestSchema,
    steps: z.array(GraphStepSchema).min(2).max(16),
  })
  .strict(); // refined: kind equals request.kind; the first step is decode; a display copy is exactly decode, encode;
             // a restoration holds lift and encode once each, in pipeline order, and no step twice

export const ColourDescriptionSchema = z
  .object({
    model: z.enum(['rgb', 'ycbcr']),
    bitDepth: z.union([z.literal(8), z.literal(10), z.literal(16)]),
    range: z.enum(['full', 'limited']),
    matrix: z.enum(['identity', 'bt601', 'bt709', 'bt2020nc']),
    transfer: z.enum(['srgb', 'bt709', 'hlg', 'pq', 'icc_parametric', 'icc_table']),
    primaries: z.enum(['bt709', 'p3_d65', 'bt2020', 'icc', 'unspecified']),
    chromaSubsampling: z.enum(['444', '422', '420']),
    chromaSiting: z.enum(['left', 'center', 'topleft']).optional(),
    iccProfileSha256: sha256().optional(),
    assumptions: z
      .array(
        z
          .object({
            field: z.enum(['range', 'matrix', 'transfer', 'primaries', 'chromaSiting']),
            assumed: z.enum(ASSUMABLE_COLOUR_VALUES),
            reason: z.string(), // the ASSUMPTION_REASONS entry of this field and value
          })
          .strict()
      )
      .max(5),
  })
  .strict(); // refined: rgb has matrix identity and subsampling 444; chromaSiting is present exactly when not 444

export const NoiseTableSchema = z
  .object({
    intensities: z.array(z.number().min(0).max(1)).min(3).max(24), // linear light, increasing
    sigma: z.object({ r: z.array(z.number().nonnegative()), g: z.array(z.number().nonnegative()), b: z.array(z.number().nonnegative()) }).strict(),
    blockCounts: z.array(z.number().int().positive()),
  })
  .strict(); // refined: all five arrays have one length; intensities strictly increase

export const GATE_STATISTICS = ['detector', 'detector_local_background_removed'] as const; // a third lands here first

export const IntegrityGateResultSchema = z
  .object({
    statistic: z.enum(GATE_STATISTICS),
    variantThresholdSnr: z.number().positive(),
    confirmThresholdSnr: z.number().positive(),
    tilePx: z.number().int().positive(),
    matchRadiusPx: z.number().positive(),
    framesChecked: z.number().int().positive(),
    variantPointCount: z.number().int().nonnegative(),
    unconfirmedPointCount: z.number().int().nonnegative(),
    framesWithUnconfirmed: z.number().int().nonnegative(),
    clippedPointsLeftOut: z.number().int().nonnegative(),
    starsMeasured: z.number().int().nonnegative(),
    starsOutsideFluxTolerance: z.number().int().nonnegative(),
    fluxToleranceSigma: z.number().positive(),
    worstFluxChangeSigma: z.number().nonnegative().optional(), // absent when no star was measured
    medianFluxRatio: z.number().optional(),   // 0 or below when every measured star lost its light
    passed: z.boolean(),
  })
  .strict(); // refined: passed exactly when both counts of failures are 0; unconfirmed <= variantPointCount;
             // framesWithUnconfirmed <= framesChecked and is 0 exactly when unconfirmedPointCount is 0

export const RestorationMeasurementsSchema = z
  .object({
    colour: ColourDescriptionSchema,
    noise: NoiseTableSchema.optional(),
    noiseNotMeasured: z.enum(['too_few_flat_blocks', 'fine_detail_mostly_zero', 'frame_too_small']).optional(),
    fineNoiseLeft: z.number().nonnegative().optional(), // after over before, darkest quarter
    stars: z.object({ found: z.number().int().nonnegative(), confirmed: z.number().int().nonnegative() }).strict().optional(),
    dissolvedPerPass: z.array(z.number().int().nonnegative()).max(3).optional(),
    lift: z
      .object({
        gainAtBlack: z.number().min(1),
        decidedBy: z.enum(['none', 'target', 'requested', 'noise_bound', 'quantisation_bound', 'maximum']),
      })
      .strict()
      .optional(),
    clip: z
      .object({
        frameCount: z.number().int().positive(),
        framesWithNeighbours: z.number().int().nonnegative(),
        medianClosureErrorPx: z.number().nonnegative().optional(),
        exactRepeatShare: z.number().min(0).max(1),
        pointsConfirmedOnFramesTogether: z.number().int().nonnegative(), // confirmed by no single frame alone
        pointsFixedToSensor: z.number().int().nonnegative(), // refused: same sensor pixel while the scene moved
        streamsNotCopied: z.number().int().nonnegative(),
      })
      .strict() // refined: points confirmed on frames together need frames with neighbours
      .optional(),
    peakMemoryBytes: z.number().int().positive().optional(),
    notes: z.array(z.string()).max(8), // each one of NOTES
  })
  .strict(); // refined: exactly one of noise and noiseNotMeasured for a restoration

export const ATTEMPT_STATUSES = ['ready', 'rejected', 'failed'] as const;
export const REJECTION_REASONS = ['unconfirmed_points', 'star_flux_changed', 'frame_times_differ', 'audio_differs', 'copy_differs'] as const;

export const ProcessingAttemptSchema = z
  .object({
    id: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.attempt)),
    sourceSha256: sha256(),
    graphId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.graph)),
    jobId: z.string().regex(new RegExp(JOB_ID_PATTERN)),
    status: z.enum(ATTEMPT_STATUSES),
    startedAtUTC: utcInstant(),
    finishedAtUTC: utcInstant(),
    elapsedMs: z.number().nonnegative(),
    cpuMs: z.number().nonnegative(),
    variantId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.variant)).optional(),
    measured: RestorationMeasurementsSchema.optional(),
    gate: IntegrityGateResultSchema.optional(),
    rejection: z.enum(REJECTION_REASONS).optional(),
    failureReason: z.string().optional(), // one of FAILURE_SENTENCES, its slots filled from their lists
  })
  .strict(); // refined: ready has variantId and measured and no rejection or failureReason; rejected has rejection
             // and measured and no variantId; failed has failureReason and no variantId; a gate is present for a
             // ready or rejected restoration, absent for a display copy; ready implies gate.passed when a gate is
             // present; rejection unconfirmed_points or star_flux_changed implies a gate that did not pass; an attempt
             // whose gate refused is rejected, never failed; a gate measures no more stars than were found

export const MediaVariantSchema = z
  .object({
    id: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.variant)),
    kind: z.enum(VARIANT_KINDS),
    sourceSha256: sha256(),
    sourceAssetId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.sourceAsset)),
    graphId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.graph)),
    attemptId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.attempt)),
    sha256: sha256(),
    uri: z.string().min(1),
    byteSize: z.number().int().positive(),
    mimeType: z.enum(['image/png', 'video/mp4', 'video/quicktime']),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    durationMs: z.number().nonnegative(),
    frameCount: z.number().int().positive(),
    frameTimesSha256: sha256().optional(), // of the time base and the integer frame times; a clip has it, a still not
    audioStreams: z.array(VariantAudioStreamSchema), // the ingest shape made strict, with a codec name and a 64 hex packet hash
    colour: ColourDescriptionSchema,
    displayOrientation: DisplayOrientationSchema.optional(),
    // A restored clip's copy for playing in browsers (clip-display-copy, DECIDED-BY-LEAD 24 Nov 21:57): H.264 High,
    // made beside the lossless file and never in its place, kept only past its own gate; the download, Original
    // pixels and the evidence stay the lossless file
    playbackCopy: z.object({ uri, sha256, byteSize, mimeType: z.literal('video/mp4'), codecs, minPsnrDb }).strict().optional(),
    disclosure: z.string().min(1),
    createdAtUTC: utcInstant(),
  })
  .strict(); // refined: disclosure equals DISCLOSURES[kind]; sourceAssetId is the source's own; a still has
             // frameCount 1, durationMs 0, no audio and
             // no frameTimesSha256; a clip has frameTimesSha256; only a restored clip has a playbackCopy, served at
             // /api/media/{sha256}/variants/{variantId}/playback, its codecs avc1.64xxxx (High), its lowest frame
             // PSNR against the lossless file at least PLAYBACK_COPY_MIN_PSNR_DB (45)

// No job schema here: a display copy or restoration job is the upload job runner's UploadJobSchema with kind
// 'display_copy' or 'restoration' (platform-1, the upload jobs design 3.8). Its stages and units are the same as
// here: decode, measure, restore, encode and verify in frames, write in bytes (REQ-RST-8.1); a display copy has
// decode, encode, write and verify (the upload jobs design 3.10).

export const ExportManifestSchema = z
  .object({
    format: z.literal('albedian.export-manifest'),
    formatVersion: z.literal(1),
    sourceSha256: sha256(),
    variant: MediaVariantSchema,
    graph: ProcessingGraphSchema,
    attempt: ProcessingAttemptSchema,
    observationSolutionId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.solution)).optional(),
    disclosure: z.string().min(1),
  })
  .strict(); // refined: the four hashes and ids agree across the parts; attempt.status is ready; disclosure equals
             // variant.disclosure; a measured clip has the variant's frame count; a still's gate checks one frame;
             // the solution id is the source's

export const ExportArtifactSchema = z
  .object({
    variantId: z.string().regex(new RegExp(MEDIA_ID_PATTERNS.variant)),
    variantSha256: sha256(),
    exportedAtUTC: utcInstant(),
  })
  .strict(); // what a session remembers of a download; the manifest is the record of how the file was made
```

**Python.** `services/contracts/media.py` mirrors every shape as a strict Pydantic model on the wire module's
`WireModel` (camelCase keys only, no unknown key, null only where Zod allows it, finite and safe numbers), with the
same rules as model validators and the same messages. The constants (`VARIANT_KINDS`, `GRAPH_STEP_KINDS`, the id
patterns, the two disclosure sentences, the stage and state lists) are mirrored and compared through the fixture.
`Sha256`, `UtcInstant`, `Text`, `AudioStreamDescriptor` and `DisplayOrientation` are the ingest module's own.

```python
Semver = Annotated[str, StringConstraints(pattern=r"^(?:0|[1-9][0-9]?)\.(?:0|[1-9][0-9]?)\.(?:0|[1-9][0-9]?)$")]
GraphId = Annotated[str, StringConstraints(pattern=r"^graph_[0-9a-f]{16}$")]
VariantId = Annotated[str, StringConstraints(pattern=r"^var_[0-9a-f]{16}$")]
AttemptId = Annotated[str, StringConstraints(pattern=r"^att_[0-9a-f]{16}$")]
JobId = Annotated[str, StringConstraints(pattern=JOB_ID_PATTERN)]  # JOB_ID_PATTERN from services/contracts/ingest.py
Count = Annotated[int, Field(ge=0)]
Positive = Annotated[int, Field(gt=0)]
NonNegative = Annotated[float, Field(ge=0)]
VariantKind = Literal["display_copy", "restoration"]

class RestoreRequest(_Model):
    kind: VariantKind
    exposure_ev: Optional[Annotated[float, Field(ge=0, le=6)]] = None        # refused for a display copy

class GraphParameter(_Model):
    name: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    value: Union[StrictBool, StrictFloat, StrictInt, Annotated[str, StringConstraints(max_length=256)]]
    origin: Literal["measured", "requested", "default"]
    basis: StrictStr  # refined with the value: BASES[origin]; the value of its row's type and range

class GraphStep(_Model):
    kind: Literal["decode", "find_stars", "measure_noise", "register", "temporal_merge", "spatial_denoise",
                  "dissolve_unconfirmed", "lift", "encode", "copy_audio"]
    version: Semver
    parameters: Annotated[list[GraphParameter], Field(max_length=64)]

class ProcessingGraph(_Model):
    id: GraphId
    source_sha256: Sha256
    kind: VariantKind
    pipeline_version: Semver
    request: RestoreRequest
    steps: Annotated[list[GraphStep], Field(min_length=2, max_length=16)]

class ColourAssumption(_Model):
    field: Literal["range", "matrix", "transfer", "primaries", "chromaSiting"]
    assumed: Annotated[str, StringConstraints(min_length=1, max_length=32)]
    reason: StrictStr  # the ASSUMPTION_REASONS entry of this field and assumed value

class ColourDescription(_Model):
    model: Literal["rgb", "ycbcr"]
    bit_depth: Literal[8, 10, 16]
    range: Literal["full", "limited"]
    matrix: Literal["identity", "bt601", "bt709", "bt2020nc"]
    transfer: Literal["srgb", "bt709", "hlg", "pq", "icc_parametric", "icc_table"]
    primaries: Literal["bt709", "p3_d65", "bt2020", "icc", "unspecified"]
    chroma_subsampling: Literal["444", "422", "420"]
    chroma_siting: Optional[Literal["left", "center", "topleft"]] = None
    icc_profile_sha256: Optional[Sha256] = None
    assumptions: Annotated[list[ColourAssumption], Field(max_length=5)]

class NoiseSigma(_Model):
    r: list[NonNegative]
    g: list[NonNegative]
    b: list[NonNegative]

class NoiseTable(_Model):
    intensities: Annotated[list[Annotated[float, Field(ge=0, le=1)]], Field(min_length=3, max_length=24)]
    sigma: NoiseSigma
    block_counts: list[Positive]

class IntegrityGateResult(_Model):
    statistic: Literal["detector", "detector_local_background_removed"]
    variant_threshold_snr: Annotated[float, Field(gt=0)]
    confirm_threshold_snr: Annotated[float, Field(gt=0)]
    tile_px: Positive
    match_radius_px: Annotated[float, Field(gt=0)]
    frames_checked: Positive
    variant_point_count: Count
    unconfirmed_point_count: Count
    frames_with_unconfirmed: Count
    clipped_points_left_out: Count
    stars_measured: Count
    stars_outside_flux_tolerance: Count
    flux_tolerance_sigma: Annotated[float, Field(gt=0)]
    worst_flux_change_sigma: Optional[NonNegative] = None
    median_flux_ratio: Optional[float] = None   # any finite number: 0 or below when every star lost its light
    passed: bool

class StarCounts(_Model):
    found: Count
    confirmed: Count

class Lift(_Model):
    gain_at_black: Annotated[float, Field(ge=1)]
    decided_by: Literal["none", "target", "requested", "noise_bound", "quantisation_bound", "maximum"]

class ClipMeasurements(_Model):
    frame_count: Positive
    frames_with_neighbours: Count
    median_closure_error_px: Optional[NonNegative] = None
    exact_repeat_share: Annotated[float, Field(ge=0, le=1)]
    points_confirmed_on_frames_together: Count
    points_fixed_to_sensor: Count
    streams_not_copied: Count

class RestorationMeasurements(_Model):
    colour: ColourDescription
    noise: Optional[NoiseTable] = None
    noise_not_measured: Optional[Literal["too_few_flat_blocks", "fine_detail_mostly_zero", "frame_too_small"]] = None
    fine_noise_left: Optional[NonNegative] = None
    stars: Optional[StarCounts] = None
    dissolved_per_pass: Optional[Annotated[list[Count], Field(max_length=3)]] = None
    lift: Optional[Lift] = None
    clip: Optional[ClipMeasurements] = None
    peak_memory_bytes: Optional[Positive] = None
    notes: Annotated[list[Note], Field(max_length=8)]  # each one of NOTES

class ProcessingAttempt(_Model):
    id: AttemptId
    source_sha256: Sha256
    graph_id: GraphId
    job_id: JobId
    status: Literal["ready", "rejected", "failed"]
    started_at_utc: UtcInstant = Field(alias="startedAtUTC")
    finished_at_utc: UtcInstant = Field(alias="finishedAtUTC")
    elapsed_ms: NonNegative
    cpu_ms: NonNegative
    variant_id: Optional[VariantId] = None
    measured: Optional[RestorationMeasurements] = None
    gate: Optional[IntegrityGateResult] = None
    rejection: Optional[Literal["unconfirmed_points", "star_flux_changed", "frame_times_differ", "audio_differs",
                                "copy_differs"]] = None
    failure_reason: Optional[FailureReason] = None  # one of FAILURE_SENTENCES, its slots filled from their lists

class MediaVariant(_Model):
    id: VariantId
    kind: VariantKind
    source_sha256: Sha256
    source_asset_id: SourceAssetId  # src_ and the source's first 16 hex characters
    graph_id: GraphId
    attempt_id: AttemptId
    sha256: Sha256
    uri: Text
    byte_size: Positive
    mime_type: Literal["image/png", "video/mp4", "video/quicktime"]
    width: Positive
    height: Positive
    duration_ms: NonNegative
    frame_count: Positive
    frame_times_sha256: Optional[Sha256] = None
    audio_streams: list[VariantAudioStream]
    colour: ColourDescription
    display_orientation: Optional[DisplayOrientation] = None
    disclosure: Text
    created_at_utc: UtcInstant = Field(alias="createdAtUTC")

class ExportManifest(_Model):
    format: Literal["albedian.export-manifest"]
    format_version: Literal[1]
    source_sha256: Sha256
    variant: MediaVariant
    graph: ProcessingGraph
    attempt: ProcessingAttempt
    observation_solution_id: Optional[SolutionId] = None  # sol_ and the source's first 16 hex characters
    disclosure: Text

class ExportArtifact(_Model):
    variant_id: VariantId
    variant_sha256: Sha256
    exported_at_utc: UtcInstant = Field(alias="exportedAtUTC")
```

Each refinement noted beside the Zod shapes is a `model_validator(mode="after")` here with the same message.
`AudioStreamDescriptor` is a loose model in the ingest module (it drops unknown keys), as its Zod schema is not
strict; every new shape is strict on both sides, `VariantAudioStream` (`WIRE_CONFIG`, `.strict()`) included.

**Fixture.** `tests/fixtures/media_contract.json`, written from `build_media_samples()` in the Python module under
an environment switch, as the ingest fixture is (`tests/integration/test_ingest_contract.py:1-8`), and parsed by
`packages/contracts/src/__tests__/media.test.ts`. Valid samples: a request of each kind; a display copy and a
restoration of a still, each with graph, attempt and variant; a clip restoration; a rejected attempt of each
rejection reason; a failed attempt; a manifest. The job samples live in `tests/fixtures/ingest_contract.json`
(platform-1). Invalid samples, each with its reason: one per
refinement above. Both sides add an unknown key and each wire key's Python name beside it to every object of every
valid sample, the embedded shapes included, and refuse every such record (`addedKeys` holds the keys and the count). All values are synthetic (hashes typed for the test, no real upload).

**The same unit adapts** every file that reads a removed field [verified: a search at `dcdbd65d` finds them in
these files and in `services/media/models.py`, which restore-9 removes]:
`packages/contracts/src/spatial-and-voice.ts` (the session's four arrays),
`packages/observation/src/reducer.ts` (`media.restore` picks a variant by kind, not by `profileName`),
`packages/observation/src/checkpoints.ts` (`validateMediaTimelineSync` loses its list of frame times),
`packages/observation/src/emptySession.ts`, `packages/observation/src/testing/syntheticSessions.ts`, the tests of
those files, and `scripts/verify-contracts.mjs` (adds `RestoreRequestSchema`, `IntegrityGateResultSchema` and
`ExportManifestSchema`; the job is the upload jobs spec's). Those are shared files; `tasks.md` names them for
restore-1, so they are approved when the spec lands [decided 2026-11-11: one yes for the plan]. The session's
`media.restore` stays honest: it still refuses plainly when no variant exists. The web app is wired to the new
routes later, by its own lane [decided 2026-11-11: the session must not claim a variant it does not have, and the
web app is another lane's files].

### 15. Corrections of old code (the survey's section 4)

| Item | Where | Outcome |
|---|---|---|
| `shadowSnrGainDb`, no signal term | `runtime.py:337-344` | Cut. The record carries the noise table and `fineNoiseLeft`. |
| Thresholds 3.0, 3.3 and 3.5 that all resolve to one gate | `detector.py:236-237`, `316` | The media code passes 4.75 and 6 and says the floor is the detector's. The detector is not changed. |
| `status` always `ready`; ids of a graph, variant and cache that do not exist | `models.py:106-116` | Made real: the gate decides the status; graph and variant are stored records; the cache key is cut. |
| `faceRegionStabilityScore` | `runtime.py:380-383` | Cut. Nothing detects a face. |
| Metrics clamped before they are reported | `models.py:41-56` | Cut with the metrics; the new record stores what was measured. |
| `strictFidelityEnforced: True`, `allowSyntheticSky=False` literals | `models.py:162`, `runtime.py:429` | Cut. The list of step kinds and the gate result take their place. |
| Scale guessed from `max > 1.5`; horizon fallback at 55 percent | `silhouette.py:46`, `69`, `137`, `171` | Not used by the new path: no sky mask is guessed. Only `runtime.py`, the package's `__init__.py` and `tests/integration/test_frontier_upgrades.py` import `silhouette.py` today, so it is removed with the runtime. |
| Seeded dither | `silhouette.py:162-168` | Cut (REQ-RST-4.8). |
| Scripts with fixed curves, a default camera and duration, a figure beside the wrong picture, detection on a stretched picture | `scripts/render_clip_variants.py`, `scripts/run_real_media_experiment.py` | Removed, or rewritten as thin callers of the job (REQ-RST-11.3). |
| A silent export records the frames' hash as `sourceSha256` | `runtime.py:515` | Cut with the old export; the variant record carries the store's hash. |
| The `temporal` branch pastes a stack into every frame | `runtime.py:294-331` | Replaced by section 10. |
| Variants matched to clips by file name | `discovery.py:350-382` | Left to the owner of discovery; the new variants are linked by hash only. Noted for the lead. |

### 16. Error handling

- A request for an unknown hash: 404. A body that is not a `RestoreRequest`: 422. A display copy asked for a clip:
  the job fails with its sentence.
- Unsupported colour or pixel format, or an ffmpeg without a needed feature: `failed` with the fixed sentence and
  the format or capability name from a fixed list. ffmpeg's own messages are never stored: they can hold a path
  (`services/ingest/jobs.py:207-211` does the same).
- The noise cannot be measured: not a failure. The attempt goes on without noise reduction and says so.
- Registration fails for a frame: not a failure. That frame gets no temporal step, and the record counts it.
- The gate or a check says no: `rejected`, the partial file removed, the attempt stored with its counts.
- The time bound, a crash of the child, an unexpected exception: `failed` with the generic sentence; partial
  files removed; no job record is left in the state `running`.
- The original's hash differs at the start or the end: `failed`; nothing is linked into place.
- A second request for the same graph while the first runs returns the running job.

### 17. Testing strategy

- **Unit tests** per module under `tests/media/` (new folder), each written first and seen failing for the stated
  reason: `test_colour.py` (the four transfer functions against the formulas above at seeded points; the three
  matrices; both ranges; chroma siting; ICC parametric types 0 to 4 and a table), `test_decode.py`, `test_stars.py`,
  `test_noise.py`, `test_spatial.py`, `test_tone.py`, `test_gate.py`, `test_png16.py`, `test_clip_io.py`,
  `test_temporal.py`, `test_variants.py`, `test_restore_job.py`, `test_export.py`; contract tests in
  `tests/integration/test_media_contract.py` and `packages/contracts/src/__tests__/media.test.ts`.
- **Properties** P-RST-1 to P-RST-24, hypothesis and fast-check, 20 seeds each, rare cases seeded. The two guards
  of a clip's confirmation each have their own test: P-RST-14 (nothing from the neighbours alone) and P-RST-24
  (nothing fixed to a sensor pixel while the scene moves); P-RST-23 is the faint star the frames together confirm.
- **Platform-stable**: no float array is hashed or compared byte for byte; files written by the job are compared
  by hash only against a second run on the same machine.
- **Mutants on the risky lines**, each shown killed: the footprint term `(1 - M(q))`; the composite `M x + (1 - M)
  smooth`; the gate's comparison `unconfirmed == 0`; the variant threshold and the confirmation call's
  `noise_floor`; the lift undone before the gate; the noise bound's direction; the isotonic fit's direction; the
  own-frame weight 1 in the merge; the codec-copy rule; the frames together built from original frames and not
  from the merged frame; each frame's agreement in guard 1; the comparison and the scene-moved test in guard 2;
  the `setpts` step
  for a differing gap; `-c:a copy`; the mode 0400 and the `os.link`; the status rule that only `ready` is served;
  each refinement of the contract.
- **Real data**: `local_dataset` tests on the five photos (and the corpus once it lands) assert that the honest
  run ends `ready`, that a painted star at the stated sensitivity is refused in every trial (REQ-RST-6.7), that the
  flux tolerance holds and that the stated noise reduction is reached; `owner_media` tests run the clip path on
  the owner's clips and assert with fixed messages, printing counts only. Reports give counts, never a name.
- **The pool**: one synthetic clip run with one worker and with two gives stored files with the same hash.
- **Both ffmpeg builds**: every clip test runs in both CI jobs; a test that needs a feature only the newer build
  has takes the branch the build allows and asserts the plain refusal on the other, as the HEIC tests do
  (`tests/integration/test_ci_ffmpeg.py`).
- **Pictures for a person**: `scripts/restore_review.py` (new, in restore-4) runs the job on the real photos
  and clips and writes, per input, a side by side PNG of original, lift only and variant, with crops at full size,
  under `.cache/restore-review/<unit>/`, which git ignores. Nothing under it is ever added. Its console output is
  counts and paths inside `.cache/` only.

### 18. A new dependency: OpenCV, proposed as its own unit, not assumed

Nothing above needs a new dependency. One would help in two places:
- **What it would replace.** The whole-frame shift of section 10 by a fitted homography or dense flow
  (`findTransformECC`, `calcOpticalFlowFarneback`, `remap`), which follows a turning camera where a shift cannot;
  and the numpy loops of section 5 by compiled filters, if the prototype's speed holds in the real code.
- **Licence and size.** OpenCV 4.5 and later is Apache 2.0, and `opencv-python-headless` is a wheel of some tens
  of megabytes [inference: neither was checked at its source here; the unit that proposes it reads the licence
  file and the wheel size first].
- **Without it.** Temporal noise reduction works only while a shift explains the motion, and is off elsewhere, by
  the measured quality of section 10; the clip costs what M13 says.
- It would be one unit, with the lead's yes: the dependency alone, then a second unit that uses it, each gated as
  before. It adds no learned model.
