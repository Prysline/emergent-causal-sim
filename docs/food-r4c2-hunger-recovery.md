# R4-C2 — Hunger Recovery Eligibility

Physical Replenishment v3 / runtime 11.88.0. Scope: existing autonomous Physical Ingredient recovery, not continuous provision acceptance.

## Purpose and canonical owner

`SimEngine.physicalSupplyNeedsTooHigh(a,{autonomousFoodRecovery=false}={})` is the single existing physical-work guard. Fatigue >88, Sleep Need >96 and Thirst >94 always stop the same guarded paths; Hunger >94 stops explicit R3 off-map work as before but not validated autonomous Food recovery. The default remains the original explicit-work behavior. The two existing providers explicitly select the recovery purpose; builder validation still re-evaluates the existing candidate. Execution derives the purpose only from the existing validated autonomous physical Action, not new persistent state. The four execution sites are indoor departure, off-map work (conditional on autonomous), return continuation, and autonomous unloading. No generic inspection, explicit transfer, legacy Resource or other action semantics are modified.

High Hunger permits a candidate; it does not compel adoption. Existing normal Deliberation, utility, finite single-unit deficit, physical movement, actual contact, reservations, capacity, known source and actor-private observations remain prerequisites. No hidden-stock oracle, new Action/Intent, planner, generic emergency change, new hook, need/food quantity calibration or family assignment. Autonomous off-map interruption for other needs still takes canonical return rather than indoor abort. Actual acquisition, return and transfer Events, same Intent/new Decision on valid continuation, partial commits and cleanup remain authoritative. Hunger relief only follows actual Meal intake.

## Validation

Existing R3, B2 and B3 regression files cover actual normal autonomous inspection/decision, candidate and builder at Hunger 94/95/100, controlled crossing after pickup, high-Hunger work/return/unloading, independently observed two-hand cargo, other need limits, explicit R3 early return, and canonical evidence/containment/stock invariants. Existing ordinary regressions remain registered; full Node/Browser and version Preflight required. No fixed emergent story assertion.

Compare the unchanged manual-only `tests/diagnostics/food-cycle.mjs` at 320 ticks (same three seeds, intact/no-initial-food and controlled cat witness) against R4-C1 #277 [baseline run](https://github.com/Prysline/emergent-causal-sim/actions/runs/47372110454). Record actual completed chains, per-agent intake/Hunger >94 time, source balance and aborts. Longer 720/1440 ticks only if needed, not routine regression. Continuous provision, batch sizing, general emergency feasibility, R5/R6 remain separate.
