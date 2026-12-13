# Unified Sleep Disturbance v1

## Scope and truth boundary

Approved S1–S4, C1–C4, E1–E3. One query-local deterministic evaluator in Engine; no new persistent need, global disturbance cache, sleep-depth state or competing World truth. Sleep pressure is sleepNeed + 0.25 × circadian bias (floored at 0). Hunger/thirst each use 0 through 70, linear 0→90 between 70 and 94, then 90→96 through 100. Local noise ratio q is noise / existing species threshold: 0 through 0.5, (q−0.5)×180 through 1, min(100,90+(q−1)×10) above 1. Disturbance is max(hunger, thirst, known noise), ties thirst→hunger→noise; zero has no primary reason. Entry allows D=0 or R≥D+4; maintenance allows R≥D. Unknown remote noise stays unknown, never a claim of quietness. Basic species minimum/propensity and existing physical geometry still govern admission. Body penalty 0.2×max(hunger,thirst) reduces existing sleep utility once; noise does not globally penalize remote opportunities.

## Lifecycle and evidence

Initial Deliberation, Soft Reconsideration, Hard Replan, Emergency, Action Builder, move/settle, preferred Sleep Conflict and carry-before-pickup use shared admission/opportunity rules. Actual local noise can reject a target at a legal approach or occupied slot; unknown remote opportunities remain provisional. No new cooldown. Failed entry emits private system sleepEntryDeferred with actor/owner, intent/decision refs when available, reason and evaluated evidence, and finishes the arrangement without successful use/claim/habit/recovery, wake or abort-recovery loop. No destructive emergency cleanup on rejection. Sleep Conflict may end its requester's own wait without fabricating responder outcome; established carry relation must continue existing safe placement/recovery.

Maintenance checks updated needs and noise after existing recovery; no fixed 2-tick floor. Natural/duration wake and existing posture remain unchanged. Persistent wake has structured source evidence, no interaction attribution. Instantaneous stimulus retains the existing chance/roll path; failure remains unobserved by the target even if independently awakened before deferred core-event processing. Successful use follows actual settle only. Historical decision/target evidence is copied from actual evaluations, not recomputed by UI. Debug panel projects current local evaluator separately from historical adopted evidence.

## Verification

Canonical Node regression and existing Node/Browser suites; exact-head matched diagnostics require seven cases (intact/no-initial-food seeds 20261121, 20261126, 20260911, 320 ticks; cat-witness 20261121, 80 ticks), same-head trace parity, validator/material/event conservation and actual sleep lifecycle/recovery comparison. Diagnostic evidence is not a fixed story acceptance. Sustained provision, WORLD 001 and sibling candidates remain separate gates. See the independent ACTIVE workstream for actual verification status.
