# Food｜Meal Serving & Physical Transfer v1 — Current Contract

**Current contained Meal correction (11.81.1):** Cooking atomically replaces the loaded Ingredient with one Meal with `containedBy=potId`, no independent `position` or `supportId`. The same pot's physical volume/mass remains derived from its actual child. `cookingEligible` alone does not expose content; the cookware additionally needs explicit `canEatFrom:true` and existing reach/supportReach eatFrom geometry to be visible/serving-accessible. Plate-only destination eligibility is retained; generic cargo stays hidden. `serve` delegates to the actual cookware receive contact, `eatFrom` to actual cookware eatFrom. A carried-by-other/off-map or reserved cookware cannot grant interaction. Partial serving keeps the source Meal in the pot; full serving moves the original ID to the plate. No new action, inventory, thermal model or B1 Surface capacity. Earlier slice descriptions below are historical wherever they conflict with this correction.

**Current R2 overlay:** the historical mass-based plate capacity below has been superseded by canonical `objectStorage.capacityCubicMeters`. Current Meal additionally requires `meal.densityKgPerM3`; `SimFood.serveMeal` bounds grams by available physical volume and keeps the original transfer/causality rules. Historical introduced-in markers below are preserved. See [Object Storage Volume R2](object-storage-volume.md).

Workstream: [Meal Serving v1](https://app.notion.com/p/41fb4185273f815c8bc6f089b49172e9). 2026-11-21 A／A／A Design Gate: actual partial grams; reuse `eat` Action; allow an explicitly exposed plate to reveal/serve Meal. This version is bounded: fully edible F0 Meal, one serving transfer into an eligible ordinary Object plate, normal physical carry/placement, and `eatingMeal`. The default house is not changed by this slice.

## Canonical truth and quantity

- Each ready Meal exists exactly once as `state.objects[id]`, with `meal.edibleMassGrams` the sole positive integer edible quantity. No `servingsRemaining`, mutable `handling.massKg` duplicate, `contents.food`, Food inventory, reverse `children[]`, or replacement Resource unit.
- `SimFood.serveMeal(state,sourceId,plateId,requestedGrams,newMealId)` checks an exposed source and a legal empty plate before any mutation. Partial serving creates one new Meal ID with `containedBy=plateId` and exact gram debit from the original; the original remains at its previous support/position. Full serving preserves the original Meal identity and moves its canonical placement to `containedBy=plateId`. Failed serving has no debit or new Object. The effective portion is bounded by current source grams and actual Object storage mass capacity in integer grams.
- A contained Meal has neither `position` nor `supportId`. Spatial effective location follows its plate. Only the plate may be `Agent.held`. `SimObjectHandling.cargoMassKg` projects fully edible grams / 1000 to kg; it is the shared capacity/load authority for Object storage and Resource carried-load. This does not claim a generic total-body or inedible-weight physical model.
- Historical Cooking `producedByEventId` remains on derived portions; the Engine emits one canonical `serveMeal` World Event per actual physical transfer, records `servedByEventId`, and links actual intake through placement and serving to Cooking completion. Individual successful intake ticks remain separately realized canonical Events; partial/failed preparation alone never decreases Hunger.

## Eligible plate, observed information and contact

An exposed serving plate is deliberately opt-in: ordinary `portable:true`, `objectContainment:true`, valid `objectStorage`, `canEatFrom:true` and `interactions.eatFrom.mode` being a legal reach mode, without Resource `contents`. It is an ordinary Object, not legacy `resourceContainer` / `servingDish`.

- A Meal inside such a plate may be visually observed only via the canonical Perception projection of the plate's current real position and sight. If the plate is held by the observer, local access is permitted; a plate held by another actor is not made remotely edible/observable through Meal visibility.
- Only this explicit Food case projects contained Meal `eatFrom` interaction via the plate's canonical Spatial geometry. Production `src/spatial-traversal.js` overrides the base `src/spatial.js` resolver; both must delegate to the same `SimFood.servingPlateForMeal` truth and the **original v1 integration** required the effective traversal owner to export `MEAL_PLATE_INTERACTION_VERSION='meal-plate-eat-from-v1'` (historical introduced-in evidence; current owner exports v2 below). All other contained Objects still have their prior pickup-only interaction and hidden-point availability.
- Visible World inventory never equals universal Agent knowledge. `eat` source selection uses same-tick actual visual availability or legal contact and reachable interaction, with execution-time revalidation.

## Actual action lifecycle

`eat.prepare` may choose an available physical serving plate when a visible, directly exposed Meal exists. It reuses canonical pickup, current movement geometry, reservations, held Object relation, nearby release and existing `toMeal → eatingMeal`. Serving v1 phases originally were `toMealDish → takeMealDish → toMealServe → serveMeal → toMealDining → placeMealDish → toMeal → eatingMeal`; from 11.79.1 a legally seated Human may additionally take `toMeal → toMealSeat → sitMeal → eatingMeal`. Their names are Action-local phases, not another `serveMeal` Action kind or world ledger.

- Clean plates come first; a used plate may be washed before serving (phases `toWashDish → washDish` between `takeMealDish` and `toMealServe`). See [Dishware](dishware.md).
- A dedicated plate is chosen only if the actor has same-tick canonical Perception visibility **or real pickup contact**, and the plate is currently reachable, unheld, unreserved and empty. A remote reachable but unseen plate is World truth, not Agent knowledge. Source and container legality are checked again at the actual serving tick.
- An actually committed portion remains in its plate on ordinary Action interruption. The existing cleanup/release mechanism preserves real Object location and clears reservations; no magic rollback.
- Carrying the plate is genuine `Agent.held` and has canonical carry geometry/load. Since B2 (11.83.0), `placeMealDish` uses the explicit bounded intentional placement phase described below; the earlier immediate `releaseHeldObjectNearby` behavior remains the cleanup/interruption contract, not the current intentional Meal placement consumer. Other residents may take or eat from a placed exposed plate through ordinary `eat`, without a new proactive delivery Intent.
- Per effective `eatingMeal` tick at most 50 g are consumed and only that Agent's private Hunger is relieved by 0.2 per ingested gram. Social speaking continues to pause consumption, listening does not. Legacy Resource `eatingPlate` and `transferResource` are intentionally distinct.

## Physical Meal seating contact correction (11.79.1)

Physical Meal `toMeal` now chooses a reachable current Furniture Slot for a Human only when the projected seated stance can legally contact that Meal through canonical `eatFrom`. The Action reserves the Slot, travels to a legal approach and rechecks Slot availability, sitting fit and Meal contact at settlement before the existing `sitOn()` and a causal `sitForMeal` Event. A directly exposed Meal and an already-served plate reuse the same path. No legal seat means genuine `eatFrom` standing intake with `standForMeal`, not invented reach.

`toMealDining` carries the real plate; `placeMealDish` commits its actual location (historically immediate `releaseHeldObjectNearby`, now B2 intentional placement below). Only that actual location can enable seated contact. The Spatial `supportReach/eatFrom` projection reuses current-Slot Surface contact and does not give Chairs an independent Table association or reach radius. `SimSpatial.MEAL_PLATE_INTERACTION_VERSION` now reports `meal-plate-eat-from-v2-seated-slot-contact`; the original introduced-in v1 evidence above remains historical. Food grams / serving / legacy Resource Food and unaffected subsystem generations are unchanged. Fine-grained seat and placement preferences remain deferred.

## Existing canonical producers / semantic-equivalent inventory

| Code path | Disposition |
| --- | --- |
| `src/food-cooking-contract.js` completes full Ingredient → Meal | Intentionally distinct — production of an initial cooked Meal, not a serving transfer; Cooking event remains causal origin |
| `src/food-contract.js` `consumeMeal` | Intentionally distinct — ingestion debit/retirement rather than serving split; retains one Food mass authority |
| `src/food-contract.js` `serveMeal` | Canonical new portion transfer; no separate writer to `edibleMassGrams` in Engine |
| `src/engine.js` `transferResource('food',...)` | Intentionally distinct legacy amount-based Resource owner; no Meal conversion |
| `src/engine.js` pickup／`containHeldObject` | Intentionally distinct full ordinary Object movement and contain mutations; no second Meal positioning authority |
| `src/spatial-candidate-selection.js` `releaseHeldObjectNearby` | Canonical placement consumer reused, not copied into Food |
| `src/systems/object-handling.js` `cargoMassKg` | Canonical mass projection consumed by storage admission and carried-load |
| `src/world-authoring.js` and `src/validation/rules/spatial-node.js` | Integrated canonical mass projection and valid containment checks, no authored mirrored cargo |
| `src/systems/perception/object-point-visual-availability.js` / `src/spatial.js` | Scoped exposure/contact projections; ordinary containment remains hidden |
| Inspector | Read-only projection of canonical grams and container relationships |

## Regression and release

Node: `tests/food-meal-serving.mjs` checks exact 300→180+120, all-or-nothing source identity, mass capacity, exhaustion, hidden cargo, held-by-another plate, second resident intake, physical `eat` phases, causality, and true Cooking→Serving→Intake. The existing canonical Node workflow continues its full F0, Cooking, Object, Spatial, Social and Resource suite. The established Browser matrix executes `tests/food-meal-serving.mjs` as the `food-meal-serving` case's Node 22 `extra_test`, alongside `tests/browser-food-meal-serving-qa.mjs`; the Serving source test remains in `tests/` for direct execution. Both the complete exact-head canonical Node suite and the Browser matrix (including its real Serving Node and Browser checks) are required Merge Gate evidence. No fourth workflow is introduced: `tests/workflow-architecture.mjs` requires the existing three workflows; the shared canonical Node workflow remains under Core PR #246's single write owner. Later registration of this regression directly in that workflow requires its owner's integration review, not another autonomous workflow. Browser QA must still prove the unchanged page/Inspector wiring with the current overall release. Failures, interruption, competition and no shadow stock must remain tested in real Action execution, not merely the Food helper.

Introduced in release `11.75.0-food-meal-serving` with Food `food-v2-meal-serving`, Object Handling `object-handling-v3-meal-mass-projection`, Perception Visual Availability `perception-visual-availability-v4-exposed-meal` and World Authoring `world-authoring-v24`. The current overall release is `11.76.1-logistics-carrier-drop-lifecycle` and current World Authoring is v25 solely because of the separate Core Default World B scene; Cooking, Ingredient, Resources and Physical own markers do not mechanically advance.

Deferred: plate delivery to others and social serving responsibility, batch cooking D2, generic meal composition/material and inedible mass, legacy Resource migration, ingredient supply, fine-grained meal-seat targeting. The separate Core Default World B scene is now authored by World Authoring v25; this did not alter the Food v2 serving contract.


## B2 intentional nearby placement (11.83.0)

B2 Intentional Nearby Placement v5: Physical Meal Serving `eat.placeMealDish` keeps immediate legal contact placement first, otherwise selects from Action-local observed Furniture IDs using canonical support contact and finite traversal cost (initial budget 4, elapsed bound 12 ticks). Remote occupancy is not queried for selection; B1 intrinsic fit and actual capacity are checked separately, actual capacity only at contact. Retain only initial short-range observed candidate IDs (not feasibility); recompute approach each tick, reject failed targets, recheck current local contacts, then use canonical Floor fallback when exhausted. No route/feasibility cache, no new Intent, no cleanup/abort/accidental-drop migration, no B1 precision change. Other consumers remain unchanged. The existing placeMealDish event still cites the actual serving event and includes the committed placementPosition; subsequent eatFrom/seat decision uses the real placed plate. Legacy Resource eating and two-hand cargo unloading remain unchanged.


### Coincident Object representative point

Object point visual availability v6 returns `visualAvailable:false` / `coincident-representative-point` if the canonical same-layer observer origin and exposed Object point coincide. The planar approximation cannot establish a bearing; do not infer contact or visibility. Contained Meal inherits the exposed container result; existing real `eatFrom` contact and held-owner rules are unchanged. The strict orientation primitive still rejects degenerate direction queries. This correction was exposed by Need-driven Intent Chain matched diagnostic #6 (intact seed 20261126, tick 192).
