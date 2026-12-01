# The predicted sky for an upload (layers 1 and 2)

Spec: `.kiro/specs/predicted-sky-for-every-upload/` (REQ-SKY-1 to REQ-SKY-4). Code:
`services/science/predicted_sky.py`, `services/science/pose_estimate.py` and `services/science/camera_profiles.py`,
called by the solve job in `services/ingest/jobs.py`.

## What it is

When a photo or clip carries the time it was recorded and the place it was recorded, Albedian works out what was
above the horizon there at that moment: the stars of its catalog tiles to about magnitude 4.5 and every star with
an IAU name, the Sun, the Moon, and the planets
Venus, Mars, Jupiter, Saturn and Uranus. It uses fixed astronomical formulas and catalogs, not the picture. Every
object in this layer is labelled `predicted`: computed for the time and place, never measured in the recording.
It works by day too; then it says the stars were up but outshone by daylight. [tested]

This is the first of three layers. The second lines the predicted sky up over the picture from the Moon or the Sun
when the camera's pointing can be worked out; the third is an exact match of the recorded stars (`catalog_matched`)
when enough stars are recorded and the held-out check passes. Layer 2 has two Moon paths (below): a head-worn camera's
profile with a level head, and a bright spot above a skyline taken to be level ground (daytime Sun poses are open,
sky-6); without a pose no predicted object is placed on the picture, since nothing says where the camera pointed.
[tested]

## What a solve job does with it

After the plate solvers finish, or stop at their time limit, the job adds this layer before it writes the solution.
It adds no progress stage: the stages stay `store`, `decode`, `detect`, `solve` and `verify`. [tested]

| The solvers' result | What the person gets |
|---|---|
| `calibrated` (the stars matched and passed the held-out check) | The same solution, with the predicted objects that were not already matched to a recorded star added |
| `unresolved` or `ambiguous`, and a bright spot taken to be the Moon in one frame (a head-worn camera, or above a skyline: layer 2, below) | `approximate`: the predicted objects lined up over that frame, with the uncertainty of the lining up |
| `unresolved` or `ambiguous` (too few stars, or no match that passed), with no pose | `predicted_only`: the predicted objects, the points the detector found kept as pixel positions (`observed`, with no sky position), the solvers' counts, warnings and name kept, and a warning saying why each pose tried did not line the sky up |
| No recorded time, no recorded place, or a moment outside 1800 to 2050 | The solvers' result unchanged, with one sentence saying which is missing |

If computing this layer fails, the job keeps the solvers' result and adds the warning "The predicted sky could not be
computed." [tested]

The moment is the recorded start plus the frame's offset into the clip (`frameTimeSec`), written as the solution's
`observedAtUTC`. A layer 1 result uses the start of the clip, so the offset is 0; a layer 2 result uses the frame it
was lined up from. [tested]

### Which times and places count

- A recorded capture time: EXIF `DateTimeOriginal` with its UTC offset, or QuickTime
  `com.apple.quicktime.creationdate`. A file's own written time (QuickTime `creation_time`) and an EXIF time without
  its offset are not capture times, and no other time (the upload time, the computer's clock) stands in. An offset whose instant lies outside the years 1 to 9999 is not applied: the time stays local, its record says `offsetNotApplied: instant_outside_the_calendar`, and it is no capture time (unit capture-time-2). [tested]
- An EXIF time without an offset tag whose zone two independent sources agree on (unit capture-time-1,
  `services/ingest/metadata.py`): the time zone at the photo's own GPS position (tzfpy's boundary data,
  docs/architecture/THIRD_PARTY.md, with the zone's offset at the local time from `zoneinfo`), which must offer
  exactly one offset, and the GPS time stamp: the local time minus the fix's instant minus that offset must be within
  300 s. Both agreeing: the offset is derived and the capture time's source says
  `place_time_zone_agrees_with_gps_time_stamp`, with the instant's stated uncertainty in whole seconds: the second a
  tagged photo's EXIF time counts, plus how far the camera's clock and the GPS time stamp differ, rounded up.
  Otherwise nothing is derived, and the record's capture time says why, each label naming its cause [tested]:
  - `placeTimeZone`: `no_usable_position` (none in the file, malformed, or at (0, 0)); `place_lookup_unavailable`
    (the boundary data's package, tzfpy, cannot be imported on this host, which still starts);
    `outside_every_time_zone` (no zone of the boundary data holds the point); `time_zone_data_unavailable`
    (`zoneinfo` could load a zone the point lies in neither from the system's zone database nor from the `tzdata`
    package the app carries); `no_whole_minute_offset`
    (an offset at the place then was not a whole number of minutes, as before standard time); `more_than_one_offset`
    (the place offers more than one offset at the local time: two zones at a border point, or a wall time a clock
    change repeats or skips); `unchecked` (no usable GPS time stamp to check it against).
  - `gpsTimeStamp`: `no_usable_time_stamp` (none, malformed, or dated on the calendar's first or last day, where
    the instant it would give may lie past the calendar's end); `unchecked` (no single place offset to check it
    against). `disagrees` on both: the GPS time and the place's time zone disagree; an old fix and a camera clock not
    set to local time look the same, so it does not say which.
  - A fix the receiver marked void gives neither source, and the capture time then has no basis at all.
  The GPS instant is never the capture time, and the GPS stamps alone never give an offset: a fix an hour old would
  look like the neighbouring zone, and the sky would be wrong by 15 degrees with a small stated uncertainty. For the
  same reason the GPS time stamp never picks between two offsets the place offers: a fix as old as their difference
  would pick the other one. Two zones that
  give the same offset at the local time count as one. An offset tag always wins; each source then only labels it
  `agrees` (the tag is one of the place's offsets, or the GPS time is within 300 s of it) or `disagrees`, and
  changes nothing. [tested]
  - The bound and the corpus [tested, counts and seconds only]: of the 60 corpus photos, 17 carry the offset tag and
    the GPS stamps. Read again without the tag, 14 derive their tag and 3 derive nothing: the 2 old fixes (their GPS
    time about 30 and 91 minutes from the tag and the place's zone) and 1 whose place's zone is 6 hours from its tag
    while its GPS time agrees with the tag (a camera kept on another zone). 7 more tagged photos have a position but
    no time stamp and derive nothing. None derives an offset other than its tag. Of the 12 photos with no tag and a
    GPS source, 8 gain a capture instant (stated uncertainty 3 to 34 s), 3 have a position but no time stamp, and 1
    is refused: its GPS time is 59.8 minutes from its place's zone. The GPS stamps alone, the rule first proposed,
    would have given that photo the neighbouring hour's offset. No corpus photo stands where the place offers more
    than one offset at its local time. 300 s holds the 15 GPS time stamps that agree with their tag (all within
    209 s) and stays under half the 15 minutes between any two offsets in use since 1979.
  - What the stated uncertainty means: the GPS time stamp bounds only how far the fix's age and the camera clock's
    error differ. A camera clock 290 s slow with a fix 290 s old leaves nothing over, and the instant is then 290 s
    off with 1 s stated. So the derived instant states never less than a tagged photo's whole second, the leftover is
    added to it, and it takes the camera's clock as a tagged photo's time does: it is right when the clock is right or
    the fix is fresh. The sky's sentence says the zone agrees with the GPS time stamp, not that the instant is
    confirmed.
  - What the rule cannot see: a camera clock wrong by less than 300 s (it passes; an old fix can hide it, as above);
    and a wrong boundary where both sources happen to agree, for example a camera that crossed a border near which
    the simplified boundary (within about 111 m of the true one) puts it on the wrong side while its clock shows the
    other zone. In the corpus, 2 of the 17 tagged photos with GPS stamps (12 percent) show an old fix; both are
    refused.
  - The predicted sky says so: one warning says the time zone was taken from the GPS position and agrees with the
    GPS time stamp, the time's stated uncertainty and how far it can move the sky, and that an old GPS fix can hide a
    wrong camera clock; every predicted finding's limitation says where the zone came from, and its uncertainty gains
    the sky's turn in the time's stated uncertainty (15.04 arcsec per second, 360 degrees per sidereal day). A pose's
    "within about N degrees" counts it too; the pose estimate's own swept bounds do not (`pose_estimate.py`).
    [tested]
- A recorded place: EXIF GPS, or a QuickTime ISO 6709 location. [tested]
- No warning, job record or error holds the capture time, the place or the file name: they say "the recorded
  capture time" and "the recorded place". [tested]

## Where the Sun was

The last warning is one sentence that names the Sun's height above or below the horizon, rounded to a whole degree,
and its band. The bands are USNO's, from the height of the Sun's centre, without refraction (USNO, "Rise, Set, and
Twilight Definitions", https://aa.usno.navy.mil/faq/RST_defs) [verified, read at source]:

| Band | Height of the Sun's centre | What USNO says of it |
|---|---|---|
| Day | above 50 arcminutes below the horizon (-0.833 degrees: 16 for the Sun's radius, 34 for refraction) | The Sun's upper edge is on or above the horizon |
| Civil twilight | -0.833 to -6 degrees | Sunlight scattered in the upper atmosphere still lights the sky |
| Nautical twilight | -6 to -12 degrees | The horizon can still be seen |
| Astronomical twilight | -12 to -18 degrees | Scattered sunlight is not yet fainter than starlight |
| Night | below -18 degrees | Scattered sunlight is fainter than starlight |

USNO sets the edges but not which side an exact edge value falls on. Here day is strictly above -0.833 degrees, and
each twilight band holds its darker edge (exactly -6 is civil twilight, exactly -18 astronomical). [proposed]

## The star list and its limits

- The stars come from the catalog tiles' brightest layers (Gaia DR3 and Hipparcos 2007 to G 8,
  `apps/web/public/catalog/stars/gaia-dr3`): every star to an approximate V of 4.5, and every star the shipped IAU
  name file (`names.json`, the IAU Catalog of Star Names of 2022) names, whatever its brightness, so a star a person
  names is found whenever it is up. That is 1,012 stars over the whole sky, of which 462 to 549 were up at five
  made-up places from latitude 60 to -60 on two nights, about 1.3 to 1.5 MB of findings. [tested] The 4.5 is a choice
  for lists, cards and voice; the sky view draws the tiles to G 12 itself. [proposed]
- Every value of a star comes from its catalog row, and a value the row lacks is left out: a star whose row has no
  distance is shown with none. Its magnitude keeps its band (Gaia G or Hipparcos Hp), and its limitation names its
  catalog release and epoch (J2016.0). A star the IAU file names is called by that name, with the file's constellation;
  any other star is placed in the IAU constellation whose boundary holds it. The file's designation is mostly a
  Bright Star Catalogue number ("HR 2326" for Canopus), not a Bayer designation, so it is shown in the subtitle's text
  only. A star's Bayer designation ("Alpha Carinae") and Flamsteed number come from the baked HYG designations
  (catalog/stars/designations/, joined by HIP number through designation-links/), on the brightest of the rows that
  share one, the number only where its constellation is the star's. Its title is the IAU name, else the Bayer
  designation ("Gamma Centauri"), else the Flamsteed designation with the genitive in full ("119 Tauri", the form
  proposed to the owner), else the catalog id, on the predicted and the matched path alike, from one function
  (services/science/designations.py `star_title`); the designations the title does not show ("27 Cas") are in the
  subtitle on both. [tested] A solution stored before
  these designations, which held the names file's designation as a Bayer designation, is read in the new shape and
  left unchanged on disk (`upgrade_stored_solution`). [tested]
  A star the plate solver matched in the recording is not listed again. [tested]
- Each star is carried from J2016.0 to the date by its proper motion (with its radial velocity, where its row gives
  one) and placed by ERFA's apparent place (light deflection, aberration, precession, nutation and the Earth's
  rotation, `tests/integration/test_sky_transforms.py`), all stars at once. Its stated uncertainty adds what that
  leaves out: UT1 - UTC (up to 13.5 arcseconds), polar motion (1), the star's own parallax (under 0.824, the nearest
  star's), the half float the tiles store its proper motion in, and, for a row without a proper motion or a radial
  velocity, the most the fastest star in the tiles could have moved. The parts that move with the star grow with the
  years from J2016.0: a star with a proper motion stays near 15.4 arcseconds from 1960 to 2050 (about 1.9 before
  1960, when the moment is taken as UT1 itself), while one whose row has no proper motion is bounded by about 19 in
  2016, 90 in 2026, 126 in 2031, 262 in 2050, 415 in 1960, 850 in 1900 and 1,640 in 1800 (at mid-year). Each
  position lies within it of ERFA's eraAtco13 and of a second
  route through other ERFA functions, with the truth drawn anywhere inside each part. [tested] The catalog's own
  position and motion errors are not in the tiles and not in the sum. [open]
- Above the horizon means a height above 0 degrees without refraction. Refraction lifts what is near the horizon by
  about 34 arcminutes (USNO, above), so an object listed just above the horizon may be hidden and one just below may
  show. Hills, buildings, clouds, haze, light pollution and the brightness of the sky are not taken into account:
  the list says what was above the horizon, not what could be seen. [open]

## Deep-sky objects

Added by FIELD field-6 (2026-11-19). Before it no upload had a deep-sky finding: `predict_deep_sky_findings`
(services/science/deep_sky_projection.py) was called by no production code. [tested]

- Every predicted sky, whatever the solution's status, lists after its stars the OpenNGC v20260501 rows
  (`docs/science/DEEP_SKY_CATALOG.md`) that are above the horizon and that `sky_reason`
  (services/science/deep_sky_selection.py) keeps: a Messier object (OpenNGC's messier column, 109 rows), a Caldwell
  object (a "C nnn" identifier, 105 rows), or one whose magnitude (V, else B) is at most the star list's own depth of
  4.5; never a row OpenNGC types as a single star, a double star or a nova, which the star list already gives. The
  Magellanic Clouds, the Carina Nebula, Omega Centauri, 47 Tucanae and the Jewel Box are among them. [tested]
- Each is `predicted`, titled by its first common name in English (`display_name`; `NOT_ENGLISH` holds the one first
  name that is not, NGC 6705's French one), else its NGC or IC designation, placed from its J2000
  catalog centre for the moment and place by the same apparent place as the stars, with OpenNGC's printed precision
  (0.15 arcsec) plus the time term as its uncertainty, and limitations that say it was not measured in the recording,
  that an extended object is marked at its centre with no outline, and that a large object's centre is a convention.
  [tested]
- A calibrated solution with a verified WCS also gets the objects inside its frame that the frame's keep rules hold
  for (a common name, a Messier number, a magnitude no fainter than the faintest matched star, or a major axis of at
  least 3 px), worded as placed through that WCS; an object both passes find is listed once, from the frame. [tested]
- Neither lists IC 4703, the Eagle Nebula's second OpenNGC row (no identifier of its own, NGC 6611's magnitudes):
  the Eagle is one finding, as NGC 6611 (M16), by the one-name rule in `docs/science/DEEP_SKY_CATALOG.md`. Two
  galaxies that share a pair's name are both listed where either would be: the Antennae (Caldwell 60 and 61) in the
  list above the horizon, and the Butterfly and the Eyes (V 10 to 11, no Messier or Caldwell number) only from a frame
  that holds them. [tested]
- Measured 2026-11-19: a dark synthetic photo at the open-ocean point (-45, -130) a fortnight ahead listed 89; the
  public Southern Cross photo rp-b-01 listed 200 (110 inside its frame, 90 more above the horizon). [tested]
- How one is drawn on screen has no design record yet; the server only produces them. [open]

## The ephemeris and its limits

`services/science/ephemeris.py`, valid only from 1800-01-01 to 2050-12-31 UTC; outside it the layer is left out
with a sentence saying so. [tested]

- Every body comes from the IAU's ERFA routines (pyerfa, `docs/architecture/THIRD_PARTY.md`): the Moon from
  eraMoon98 (Meeus 1998, chapter 47 in full), the planets from eraPlan94 (Simon et al. 1994), the Earth and the Sun
  from eraEpv00, with light time. Each is seen from the recorded place at sea level (topocentric: its parallax
  applied, up to about a degree for the Moon), and its record says so in its `frame` field. [tested]
- Each body's stated uncertainty is computed for the moment from its method's documented accuracy, plus the Earth's
  rotation (UT1 taken as UTC, within 0.9 s), the place's height (up to 9 km), polar motion and the time scale; it holds
  at every instant stored from JPL Horizons (`tests/integration/test_ephemeris_horizons.py`). At the moments of
  USNO's "Earth's Seasons" table for 2030 and 1850 (https://aa.usno.navy.mil/data/Earth_Seasons), the Sun's
  declination of date is 0 at the equinoxes and the obliquity at the solstices within the Sun's stated uncertainty,
  which is under 60 arcseconds. [tested]
- The Moon's stated uncertainty is about 44 arcseconds at the fixtures' synthetic moment and place, eraMoon98's
  documented 18.3 arcseconds among its parts. Nothing lowers it again: a caller that took the topocentric record and
  shifted it once more would put it up to about a degree too low. [tested]
- No brightness is computed for any body. [tested]

## What this layer never does

It never changes an observed point's pixels, never gives one a sky position, never makes a `catalog_matched`
finding, and never marks the held-out check as passed. A calibrated result keeps its status, WCS, quality and every
finding as the solver wrote them. [tested]

## Layer 2 for head-worn cameras: lined up from a bright spot taken to be the Moon, the camera's field of view and a level head

Spec REQ-SKY-3; code `services/science/pose_estimate.py` and `services/science/camera_profiles.py`. Camera glasses
often film the Moon with no horizon in view, so the horizon cannot fix the camera's tilt. Instead the pose rests on
one bright spot's place in one frame and four assumptions: that the spot is the Moon; the camera's field of view,
from its camera profile; that the camera was not zoomed; and a level head. Nothing in one frame proves the spot is
the Moon: a lamp or another light of similar size, as bright and the only spot in its frame that passes the Moon test,
would be taken the same way, and every title, warning, limitation and assumption says the spot was taken to be the
Moon. The result is `approximate`: the predicted sky drawn over that frame, with a bound on how far off it may be
inside the stated ranges, and never checked against stars. [tested]

### When it is tried

All of these must hold, else the result is layer 1's `predicted_only` with one more sentence saying which failed:
the solvers' result is not `calibrated`; the file has a recorded time and place in the ephemeris range; the file's
camera model matches a camera profile of kind `head_worn` exactly; the frame is not stored mirrored; the predicted
Moon is more than 5 degrees above the horizon (REQ-SKY-3.1); the Sun is not up; and one frame's bright spot passes the
Moon test and fits exactly one level pose at each swept value. The frames are read only once the earlier checks pass
at the clip's start, and each frame is checked again at its own moment. [tested]

By day no bright spot is taken to be the Moon: the likeliest one is the Sun. Day is the Sun's centre above 50
arcminutes below the horizon, the USNO limit the sky phase sentence uses (above), at the frame's moment; the sentence
says the Sun was above the horizon and a bright spot may be the Sun. [tested]

### The camera profile

One profile, keyed by the exact QuickTime model tag `Meta Ray-Ban Display Glasses`: kind `head_worn`, a diagonal
field of view of 80 to 110 degrees, labelled [open].

- Meta publishes "100° field of view, left-oriented" for the Meta Ray-Ban Display glasses' "Wide-angle 12 MP
  camera" without naming its axis (https://www.meta.com/ai-glasses/compare/ with the Meta Ray-Ban Display and Meta
  Neural Band column chosen) [verified, read at source 2026-11-18].
- Meta's specification sheet for the model gives the video size "1440x1920 pixels @30 Fps" and "3x digital zoom"
  (https://www.meta.com/ai-glasses/meta-ray-ban-display-glasses-and-neural-band/, Specifications, Camera; the
  sheet's "Field of view 20 degrees" is the in-lens display's) [verified, read at source 2026-11-18].
- Meta's help page on display recordings says standard video capture gets "electronic image stabilization (EIS),
  de-warping, horizontal leveling, and stabilization" (https://www.meta.com/help/ai-glasses/951708387778102/)
  [verified, read at source 2026-11-18].
- The owner's clips are stored at 1264 x 1680 to 1408 x 1888, smaller than 1440 x 1920, so a stored frame is a
  stabilised, de-warped crop whose field of view is narrower than the camera's by an amount Meta does not state.
  [inference]
- With the axis unstated and the crop unknown, the 100 degrees does not fix a stored frame's diagonal, so the range
  of 80 to 110 degrees stays the one the phone benchmark uses for its modelled head-worn class
  (`research/benchmarks/phone_photos/cameras.py`). [open]
- The range is for no zoom, and the pose reads nothing in the file that would show a zoom; a zoomed clip sees a
  narrower field, which the sweep does not cover. [inference]

### Which frames are searched

A photo's own frame. For a clip, its own frames as ffprobe lists its packets: their presentation timestamps in the
stream's time base, sorted, without any the demuxer marks to discard. Up to 16 of them are spread over the whole clip
by index: frame floor((k + 0.5) N / 16) for k = 0 to 15 of the N listed, so each is the frame holding the middle of
one sixteenth of the clip's frames (a clip of fewer than 16 frames gives each frame once). Each is decoded alone, at
its stored size, in gray, with no scale filter and the display matrix left as metadata: an accurate seek to halfway
between it and the frame before, the file's own timestamps kept, and the first frame at or after its timestamp passed
on, whose own timestamp ffmpeg's showinfo reports. The frame is kept only when that is the timestamp asked for, so
its pixels and its time are one frame's; its time into the clip is its own timestamp less the first frame's, never an
index over an average rate. A frame that cannot be read, of another size, or not the one asked for is skipped; the
probe and all the decodes share the decoder's 60 second bound, and a timeout ends the search. The first frame in time
order that gives a pose is used, and the solution's `frameTimeSec` is its time. The frames are never stacked. [tested
on constant-rate clips, on a synthetic clip with gaps of one to five frame periods, on a clip stored turned, and on
the real clip below]

### The Moon test

Each frame is judged on its own. The Moon is found by the contour at half its peak height above the sky, not by
saturation [proposed: the lead's decision of 2026-11-11]. The Moon is a disk of a known angular size (its predicted
diameter from the ephemeris distance), and the contour at half its peak follows the disk's edge whatever the exposure
or tone curve; an unresolved light's region at half its peak is only its blur, a few pixels. A saturation rule cannot
see every Moon: the first real head-worn clip tried records its Moon as a peak, not a flat clipped core (frame maxima
241 to 244 of 255; within 3 codes of the top its spot is 1 to 4 px, but 8 codes down it is 146 px) [tested 2026-11-11,
counts only].

- A spot is judged at a point: its peak is that pixel's own code, and its region is the pixels around it brighter
  than the sky plus half the peak's height over it; pixels touching at a side or a corner are one region.
- The peak must be at least 200 of 255 [proposed: a night exposure records the Moon near its top code; a dimmer peak
  is a light or noise], and at least 10 times the noise above the sky: the sky is the frame's median, the noise 1.4826
  times its median absolute deviation (floored at 1e-4), as `horizon_solver.py` measures them, and 10 is the signal to
  noise its bright source test asks of its Moon [proposed]. [tested]
- The region's equivalent diameter, 2 sqrt(area / pi), must be at least 0.8 times the Moon's predicted diameter at
  the profile's widest field of view (REQ-SKY-3.3: a distant point light is refused) and at most 8 times it at the
  narrowest [proposed: room for an overexposed Moon's bloom, but not a lit cloud or a band of twilight]. [tested]
- The candidate is the frame's brightest point after a Gaussian of 2.5 px, the smoothing `horizon_solver.py` finds
  its Moon's peak with, so one hot pixel or a compression speck is not taken for it [proposed: smoothing would lower
  an unresolved light's peak and widen it toward the Moon's size]. Its region, grown by the two pixels its centroid is
  measured over, must not reach the frame's edge: a spot cut by an edge or a corner moves its centroid off its centre
  (the lead's decision of 2026-11-11). [tested]
- Every other spot is judged by the same test on its own: each group of pixels at 200 or more outside the
  candidate's region, at its own brightest point after smoothing, with its own peak and its own half-peak region
  (the frame's edge aside, since a cut spot may still be a Moon). One that passes refuses the frame, whatever its
  area beside the candidate's, so two Moon-like spots, or a lamp beside the Moon both of a size the test allows, are
  "not confirmed as the Moon"; a brighter light the test refuses on its own is the candidate, and refuses the frame
  for its own reason. [tested]
- The Moon's predicted diameter is 2 asin(1737.4 km / its distance from the place), with 1737.4 km its mean radius
  (NASA, Moon Fact Sheet, https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html) [verified, read at source
  2026-11-11].
- The spot's position is its sky-subtracted, brightness-weighted centre over the region grown by two pixels, so the
  disk's soft edge and any bloom count; its width comes from its second moments. Its reported signal to noise keeps
  the detector's rounding noise of the frame's code step as its floor, and it and the brightness are lower bounds
  where the brightest pixels are clipped. [tested]

### The level poses, the fit and the sweep

- The Moon is placed where it is seen from the place: the ephemeris record as it is, topocentric, its parallax
  applied once at its source and never again here. At every moment and place tried, the Moon near the horizon among
  them, it lies within the record's stated uncertainty of ERFA's own chain (eraAtco13, given the Moon with its
  parallax), and so does the Moon the horizon pose uses (`tests/integration/test_moon_pose_paths.py`, a property
  under 20 seeds). [tested] Refraction is left out for the Moon and the stars alike, which is taken to cancel to
  first order near the Moon; no test measures it. [inference]
- The camera is level in the true horizon and sees every direction at its apparent place, so the closed form takes
  the Moon's apparent altitude and azimuth and gives the camera's pointing there exactly; that is the centre the pose
  states. The one approximation is the WCS: one rotation for every catalog position, the rigid frame rotation turned
  so the Moon lands exactly where it is seen ([SKY_TRANSFORMS.md](SKY_TRANSFORMS.md)). A drawn position then misses
  where it is seen by the aberration and deflection that differ from the Moon's, at most the frame term, from the
  field of view and where the Moon sits (up to 33.2 arcseconds over 192 poses at the sweep's corners, measured
  2026-11-11). Whether the Moon is up is read from the
  record's own apparent altitude. [tested: the tests' truth is the apparent sky]
- The camera is a rectilinear (gnomonic) lens with no distortion, centred on the frame, its scale fixed by the
  diagonal field of view: 2 tan(field / 2) over the frame's diagonal in pixels. [proposed]
- A level head: the frame as displayed (after its display orientation) has its top toward the zenith, turned by a
  roll of at most 10 degrees either way [proposed: the lead's decision], a positive roll putting the horizon's right
  side lower. For one field of view and one roll, the spot's offset from the frame centre gives the Moon's tangent
  offsets (X right, Y up) in a level camera, and a level camera pitched to a0 sees the Moon there when
  sin(a0) + Y cos(a0) = sin(Moon's altitude) sqrt(1 + X^2 + Y^2) (the auditor's closed form, verdict of 2026-11-11):
  a0 + atan(Y) is asin(q) or 180 degrees less it, with q = sin(Moon's altitude) sqrt(1 + X^2 / (1 + Y^2)). So the
  spot's place fits no level pose, one, or two, the second facing another way once the Moon sits farther above the
  frame centre than it is from the zenith. The closed form finds the same poses as an independent numerical search.
  [tested, a property under 20 seeds]
- The sweep: the profile's two limits and its middle (80, 95 and 110 degrees) by a roll of -10, 0 and +10 degrees,
  nine values. A second level pose at any of them refuses the pose, with a sentence that the bright spot taken to be
  the Moon fits two different directions of view, so which way the camera faced is not known; no pose at any of
  them refuses it with a sentence that at one or more of the fields of view and head rolls the camera is stated to
  have, no level head puts the Moon on the bright spot. The spot's place and the ranges follow in a second sentence
  the record keeps (C32).
  [tested] For a fixed spot a wider field of view puts the Moon farther from the centre: the count of level poses can
  then leave one (a second pose appears, or the one is lost, and two can meet and vanish) but never come back to one,
  so one pose at the widest swept field of view means one at every narrower field of view in the range at that roll
  [tested, a property under 20 seeds]. Between the three swept rolls the count did not change in 200,000 random draws
  of the Moon's altitude, the spot's place and the display turn (a lane search on 2026-11-11, at steps of 0.01
  degree), which is evidence, not a proof; the design derives the one-pose test from the closed form [inference].
- Each of the nine is then a TAN WCS whose centre and rotation are polished by least squares from the closed form's
  pose, so the Moon lands on the spot and the horizon has that roll. A fit that cannot reproduce these within half a
  pixel, that shows the sky upside down, or whose centre leaves the closed form's pose by more than 0.001 degree
  refuses the pose [proposed: polishing moves it by far less], and so does any one of the nine refused. A centre
  that ends past a pole is the same pointing written at RA + 180 degrees, turned by half a turn, and is brought back
  inside the contract's range. [tested]
- The nominal WCS, the one the markers are drawn with, is the middle field of view at roll 0. The pose estimate keeps
  all nine, the largest angle between the nominal frame centre and a swept one (`maxCenterOffsetDeg`), and the beacon
  term (`beaconCentroidUncertaintyDeg`): the Moon's predicted radius, since an overexposed Moon's light sits somewhere
  on its disk and a partly lit one's toward its lit edge, plus the Moon's own position uncertainty as the ephemeris
  record states it at run time (about 44 arcsec at the fixtures' synthetic moment and place), plus the frame term
  (24.6 arcsec there), which every corner of every swept frame is tested against. [tested] The one field holds both
  the centroid's own uncertainty and the frame term, as its doc line says in both languages; giving each part a field
  of its own is a later change to the contract [proposed].
- What the bound covers (P-SKY-5, under 20 seeds): synthetic truths over the whole stated range, the Moon 5 to 90
  degrees up anywhere in the frame (its corners included), the camera pointing anywhere a level head allows (either
  pose when there are two), a true field of view anywhere in 80 to 110 degrees, a true roll anywhere within 10
  degrees, any display turn, both hemispheres and azimuths near 0 and 360, every truth at a real place (a draw that
  asks for a point past a pole is refused, never drawn there). Whenever the answer is `approximate`, the
  Moon lands within half a pixel of the spot under every swept WCS, every predicted object truly in the frame lies
  within its ring (its largest distance to its nine swept positions plus the beacon term), and the true frame centre
  lies within `maxCenterOffsetDeg` of the nominal one (plus only what the centroid's own measured miss moves the pose
  by). Whenever two level poses exist, the answer is never `approximate`. [tested] The bound covers nothing outside
  those ranges: a wider or narrower lens, a zoomed camera, a tilted head, lens distortion, or a spot that is not the
  Moon. [open]
- How often each outcome occurs, over the same generator at night (200 truths in each band of the Moon's altitude,
  seed 1; a truth with two level poses is either of them) [tested 2026-11-11]:

  | The Moon's altitude | Truths with two level poses | `approximate` | Two directions of view | The ranges not all fitted |
  |---|---|---|---|---|
  | 5 to 20 degrees | 0 | 200 | 0 | 0 |
  | 20 to 45 degrees | 7 | 153 | 29 | 18 |
  | 45 to 65 degrees | 104 | 30 | 142 | 28 |
  | 65 to 80 degrees | 156 | 19 | 171 | 10 |
  | 80 to 90 degrees | 187 | 9 | 188 | 3 |

  No truth with two level poses was answered `approximate`, and every `approximate` answer held its bound. A high
  Moon is seldom lined up: near the zenith most places of the spot in the frame fit two directions of view. These
  counts were made while the Moon record was geocentric and the pose lowered it itself; they have not been counted
  again since the record became topocentric at its source. [open]

### What the result holds

- Status `approximate`, the nominal WCS, the pose estimate, the frame's time and its moment (the recorded start plus
  the frame's time). Quality: the detector's count, no match (`matchedInlierCount` 0: the spot was only taken to be
  the Moon, nothing was matched to a catalog), no held-out pair and no held-out residuals; the held-out check is
  never passed. [tested]
- Findings: the detector's points as pixel positions (`observed`), less any in the same frame within the spot's
  radius, so the spot is listed once; points the detector found in other frames of a clip are kept as measured, and
  the spot's finding says so, since the head moved between frames. Then the spot itself, "Bright Spot (Taken To Be
  The Moon)", `observed` at its measured pixel with no sky position; its verification text claims no held-out check,
  and its first limitation says that a lamp or another light of similar size would be taken the same way. Then the
  predicted sky for the frame's moment, each object's subtitle saying whether the nominal WCS puts it inside the
  frame; the ones inside also say they are placed only through the approximate pose. [tested]
- Warnings: the solvers' warnings; one sentence that begins "Lined up by taking the bright spot at (x, y) px ... to
  be the Moon", with the frame's time into the clip, the assumptions, and "within about N degrees near the bright
  spot, more toward the edges; not checked against stars", N being the centre offset plus the beacon term rounded
  up; and the sentence for where the Sun was. None holds the capture time, the place or the file name. [tested]
- It never makes a `catalog_matched` finding, never gives an observed point a sky position, and never marks the
  held-out check as passed. [tested]

### Limits it has

- The predicted Moon finding and the Moon the pose lines up are one topocentric record, so on the nominal WCS the
  predicted Moon's marker sits on the spot, within the fit's half pixel. [inference: the same record; P-SKY-5 tests
  the pose's Moon]
- A clip's detector points come from the frames stacked at its start (time 0.0). They are left out on the spot only
  when the pose's frame is the clip's first; from any other frame they are kept as measured, and one may lie on the
  spot. The spot's finding says that points of other frames are kept. [open]
- The job hands the Moon test 8-bit gray frames only; a frame on another scale would meet the 200 floor whatever it
  shows. [open]

### What is open

- The field of view range, no zoom and the roll range are assumptions, not measurements of the owner's glasses.
  [open]
- The first real head-worn clip tried, tagged limited range, has 444 frames with gaps of 33.3 to 166.7 ms between
  them, and ends `approximate`: 5 of its 16 spread frames pass the Moon test (peaks 236 to 238 of 255), and the first
  of them is used, frame no. 97 at 3.51 s into the clip. Decoded again by its number with no seek, that frame matches
  the job's to 0.000 codes and its spot lies 0.000 px from the job's; the frames on either side differ. There the
  spot's region at half its peak is 510 px, 25.5 px across, about 2.8 times the 9.1 px predicted at the profile's
  middle field of view and inside the 5.5 to 94.5 px limits; the other 11 frames peak at 1 to 167 [tested 2026-11-11,
  counts only]. What makes the spot about 3 times the Moon's predicted size is unknown: bloom, motion blur, or zoom.
  The clip's metadata does not say whether it was zoomed (its comment tag names no zoom, lens or focal length, by the
  lead's check of 2026-11-11). If it was, its field of view is narrower than 80 degrees, outside the swept bound, and
  the rings do not cover the error. [open]
- The candidate is each frame's brightest point after smoothing, so a lamp, a lit cloud's edge or a glint of about
  the Moon's size, at 200 or more, brighter after smoothing than anything else in its frame and the only spot there
  that passes the Moon test, is taken to be the Moon, and the sentences say so. [open]
- Lens distortion is not modelled, and head motion between frames is not tracked: the pose holds for its one frame.
  [open]

## Layer 2 from the Moon and a skyline: uploads and laptop clips

Spec REQ-SKY-4.1, 4.2, 4.4; code `services/science/pose_estimate.py` (`horizon_moon_pose`, `find_skyline`),
`services/science/predicted_sky.py` (`complete_sky`, `horizon_pose_solution`) and
`services/science/horizon_solver.py`, the entry point that discovery and the science router call.

### When it is tried

- For an upload whose solve is not calibrated, with a recorded time and place in range, after the head-worn pose:
  when the camera has no head-worn profile, or when the head-worn search read frames and found no pose (not
  confirmed as the Moon, two level poses, the ranges not all fitted, a fit refused). By day, with the Moon not up or
  on a mirrored frame neither pose is tried, checked at the solution's moment before any frame is read. Both poses
  search the same frames, read once: a photo's own frame, or a clip's spread frames at their own times. [tested]
- For a clip found on the laptop, discovery's one representative frame. It is decoded to [0, 1], so discovery states
  its white as 1.0 and the frame is read on the 8-bit scale the Moon test counts, never guessed from its values.
  [tested]

### The skyline

- In the upright frame (the display turns applied): each row's 85th percentile, smoothed by a Gaussian of 12 rows;
  the skyline is the row between 38 and 72 percent of the way down where that rises most (the old horizon solver's
  finder, kept), placed to a fraction of a row by a parabola. Its uncertainty is the half width of the rise at half
  its peak, about 14 rows from the smoothing alone. [tested; the band and the smoothing are proposed]
- It counts only when the rise from 24 rows above to 24 below is at least 10 times the noise of the sky above it,
  that noise taken as at least one code, since a dark 8-bit sky can hold most of its pixels on one code and read a
  median absolute deviation of 0. [tested; the 10 and the one code are proposed]
- The sky must be darker than the ground: a skyline against a brighter sky is not found (sky-6 takes either sign).
  [open]

### The Moon test, the fit and the sweep

- sky-3's Moon test, on the sky above the skyline down to its row less its half width: a light on the ground below
  it is no candidate and no rival, and a spot reaching that edge is refused as cut by the skyline. [tested]
- Four constraints for four unknowns (the centre's RA and Dec, the scale and the rotation): the topocentric Moon on
  the spot, and two points at the skyline's altitude 10 degrees either side of the centre's azimuth on the skyline's
  row, so the skyline is level and the roll 0. The field of view is fitted, not assumed; four constraints met by four
  unknowns say nothing of accuracy, so no residual is reported. The fit starts from the Moon's apparent altitude and
  azimuth, and the skyline's points, the start and the WCS run through the head-worn pose's one frame rotation, the
  rigid frame rotation anchored on the Moon (SKY_TRANSFORMS.md); the centre it states is where the camera's centre is
  seen. [tested]
- A fit is refused when a residual exceeds 0.5 px or the sky is upside down; when its field of view lies outside 20
  to 130 degrees across the diagonal [proposed: wider than every camera the phone benchmark lists, 82 to 123 degrees,
  and down to about four times the main camera's zoom]; or when the spot at half its peak is not 0.8 to 8 times the
  Moon's predicted diameter at the fitted scale (the Moon test's own factors). [tested]
- The sweep: the skyline at 0, 1.5 and 3 degrees above the true horizon [proposed in the spec] on its row less, at
  and plus its half width, nine fits; any refused fit refuses the pose. The nominal is 1.5 degrees on the row found.
  The beacon term is built as the head-worn pose's: the Moon's radius, plus the record's stated uncertainty, plus the
  frame term over the sweep's own frames, at most what the one rotation leaves out across them. [tested]

### What the result holds

As the head-worn pose's, with method `moon_horizon`, roll 0, the fitted field of view, seven assumptions in words
and nine swept WCS; solver AlbedianHorizonMoonPose 2.0.0; the spot titled "Bright Spot (Taken To Be The Moon)" with no
sky position; nothing matched or held out. The warning reads "Lined up by taking the bright spot at (x, y) px ... to be
the Moon and the skyline at row R of the upright picture, within N px, to be level ground 0 to 3 degrees above the
true horizon, with the field of view fitted from them (F degrees across the diagonal): within about N degrees near
the bright spot, more toward the edges; not checked against stars." With no pose: predicted_only, the reason, and the
sentence for where the Sun was. [tested]

### What the bound covers

- Synthetic truths (the Moon about 8 to 60 degrees up from places in both hemispheres, a level camera of 40 to 100
  degrees across the diagonal, the skyline 0 to 3 degrees above the true horizon at 0.45 to 0.68 of the height, the
  Moon anywhere above it, any display turn): whenever the answer is approximate, the Moon lands on the spot within
  0.5 px under every swept WCS, every predicted object truly in the frame lies inside its ring, and the true centre
  lies within maxCenterOffsetDeg plus the beacon term. [tested, a property under 20 seeds]

### Limits it has

- A skyline that slopes, a ridge more than 3 degrees up, or a sea horizon seen from a height (below the true horizon
  by its dip) lies outside the sweep, and the rings do not cover it. [open]
- Lens distortion is not modelled; a wide camera's distortion moves objects off their rings toward the edges. [open]
- The property's truth is the apparent sky (the camera level in the true horizon, each object at its apparent
  place), so what the one rotation leaves out is inside what it checks, through the frame term. [tested]
- The science router's `image_luma` states no scale; the horizon pose reads it as 8-bit codes. [open]
