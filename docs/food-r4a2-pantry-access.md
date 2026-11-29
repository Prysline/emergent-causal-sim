# R4-A2 — Fixed storage to existing Cooking

## 11.84.0 — Workspace Clearing (C)

Workspace Clearing v1: R4-A2 inspects a compatible Ingredient at storage, checks actual space at designated support contact before extraction, and moves observed portable blockers one at a time using existing hold and B2 intentional placement with an excluded work cell. Prefer same support's other legal cells, then nearby support, then canonical Floor. Stop as soon as a legal cell exists; bounded Action-local attempts, no remote capacity oracle, no persistent occupancy or route cache, no rollback. Reinspect pinned Ingredient at extraction; late occupation still waits/aborts at contact. Material conversion, B1 legality, normal cleanup, World Authoring and hooks unchanged. Nearby Placement v6 and Cooking Preparation v1 mark the changed interfaces.


Current scope: one whole Ingredient, one existing Cook Action/Intent, one pinned pot and station, one specified supporting preparation Furniture. No authoring/schema or material transformation change.

- Exposed-input Cooking retains its original provider path and visual gate. Only if no such plan exists, the provider can consider a reachable fixed Object-containment Furniture from actual local contact or visual evidence, with a known legal support and visible cookware. A remote plan does not include a hidden ingredient ID or depend on remote storage contents; it is an uncertain inspection attempt. At current local contact an empty or unsuitable source is not a usable plan.
- Action construction revalidates current evidence and pinned IDs. `toStorage` reserves the source, preparation surface, pot and station. `inspectContainedObjects` at real contact provides child IDs; selection reuses existing Cooking eligibility over a pure hypothetical exposed placement, actual hand capacity, reservation, and existing generic take. `stageIngredient` uses the real carried state and current support contact geometry; invalid capacity, target or reservations abort rather than silently choosing another intended surface. The ordinary interruption release path remains unchanged.
- `releaseHeldObjectOnSupport` and ordinary nearby release share the same candidate selection and support mutation. On success `Object.supportId` and `position` refer to the actual support; no parallel inventory, carried state or placement mirror.
- `takeContainerCargo` cites an actual preceding transfer/acquisition when retained in the canonical event store; `objectSupportPlacement` cites extraction. The existing `cookMeal/pickupIngredient → loadPot → complete` chain cites the actual placement. No extra material mutation or duplicated World Event. Existing same-Action private phase/evidence is not a World truth.
- The real production regression covers source visibility/contact, local inspection, no hidden item claim, exact supported placement, held/contained identity, invalid target, capacity/reservation, interruption, same Intent, ordinary exposed Cooking and actual R3→R4-A1→R4-A2 event ancestry. Canonical Node and Browser gates remain required.

Limit: no durable storage search memory, global multi-storage planning, autonomous restock decision, workspace clearing, new recipe, new surface capacity or sustained human/pet supply. A remotely inspected empty source can lead to an abort, rather than invented ingredients; broader retry/search policy is deferred.

## Route-query cost boundary

The first R4-A2 exact-head Node suite passed, but Browser step-batch QA measured 27 inside-tick planRoute calls against the existing 26-call envelope (10 ticks; Inspector/step-mode parity and traversal budget passed). Avoid speculative storage/support route searches until an observed compatible cookware and source/support combination can actually qualify. Cost reuse is scoped to a single synchronous provider invocation; no cross-tick cache, route metric replacement, change to scoring/tie order, hidden contents shortcut or relaxed Browser assertion. A valid accessible current route origin that is already a legal support contact has zero movement cost. A focused production-provider regression verifies zero route queries when cookware is unavailable, then a fresh unchanged option when restored. Exact-head full CI is still required for the correction.

## B1 integration (Surface placement)

Local pantry ingredient eligibility projects only a cell returned by `SimSpatial.supportPlacementCells`; the held staging phase checks that same set before movement and revalidates at final commit. If the designated surface no longer has a legal cell, the existing bounded wait/abort lifecycle applies, never recording a false `objectSupportPlacement`. Generic abort cleanup remains distinct. Remote unknown food identity remains unknown.
