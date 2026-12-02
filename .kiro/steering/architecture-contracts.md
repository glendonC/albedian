---
inclusion: fileMatch
fileMatchPattern: "packages/**"
---
# Architecture & Domain Contract Steering

## Entities
- Preserve all 14 core domain entities as distinct typed schemas in `@albedian/contracts`:
  `ObservationSession`, `SourceAsset`, `MediaVariant`, `ProcessingGraph`, `ProcessingAttempt`, `ObservationSolution`, `CelestialFinding`, `CatalogReference`, `ScientificEvidence`, `SpatialViewState`, `CameraCheckpoint`, `VoiceAction`, `NavigationHistory`, `ExportArtifact`.
- Do not collapse media DAG nodes, astronomical findings, and 3D scene objects into a single generic node type.

## State
- Coordinate application state through the 4+1 orthogonal state machines (`Media`, `Restoration`, `Calibration`, `Navigation`, plus `Voice`) in `@albedian/observation`.

## Voice actions and navigation
- Enforce `expectedViewRevision` on all `VoiceAction` / `AlbedianAction` dispatches so stale asynchronous results never overwrite newer user navigation.
- Reject a stale-revision action with `reason: 'stale_revision'` and no side effects: no field of `ObservationSession` may be mutated.
- Handle `history.back` partial fractions defensively. Chaining partial backs with fractions `f₁, f₂` MUST NOT overshoot the prior checkpoint.
- Reject astronomical year `0` in `SpaceEpoch.yearCE` and in both voice parsers.
- Cap `VoiceCommandRequest.utterance` at 2,000 UTF-16 code units. Validation errors MUST NOT echo the raw utterance.

## Media records
- Omit unmeasured media measurements rather than substituting constants.
- Keep a media record's texts to the contract's closed lists.
- In `validateMediaTimelineSync`, hold a variant's audio streams to the source's packet hashes and to the source's offset from the video.

## Missing capture metadata
- Leave `ObservationSolution.observedAtUTC`, `ObservationSolution.observerLocation`, and `SpatialViewState.observationEpochISO` absent when the source recording has no verified capture timestamp or location.
