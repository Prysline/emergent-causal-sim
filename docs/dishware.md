# Dishware v1 — Current Contract

Capability marker: `dishware-v1-needs-wash`, owned by `src/systems/daily-life/dishware.js`.

## State

Dishware is an Object with the `drinkVessel` role or a serving plate (`SimFood.isServingPlate`). `object.needsWash === true` means used and not yet washed; the field is absent otherwise. It is runtime Object truth, not an authored field.

- Serving a Meal onto a plate and drinking from a cup, by any Agent including the cat, set it.
- Only washing clears it. There are no degrees of dirt and no effect on needs, health or mood.
- Cookware, bottles and buckets are not dishware.

## Washing before put-away

Washing is part of `putAwayObject`, not a separate Intent: `toObject → take → toWash → wash → toStorage → store`. Objects that do not need washing skip the two wash phases.

- Used dishware is offered under the ordinary Tidying rules (seen idle for 60 minutes, known storage assignment, cost), also when it already stands in its place. The wish uses `cleanliness` instead of `tidiness`, including the second factor for things others left.
- A plate that still holds a Meal and a cup with a sip or more (4 units) are left alone.
- The place is the reachable water Source with the lowest traversal cost, through its `fill` interaction. No sink or drain is modelled. Without one, used dishware is not offered.
- A cup takes 2 ticks, a plate 4. What is left in the cup is poured out; the `washObject` event records `poured` and cites the Resource cause.
- Interruption keeps `needsWash` and any contents.

## Meals

`chooseMealServingDish` prefers clean plates. With only used ones, a resident with `cleanliness` of at least 0.4 washes the plate first (`toWashDish → washDish`). Below that, from Hunger 80, or without a reachable Source, the used plate is served as it is. Hunger that reaches 80 on the way stops the washing. Cups are reused without washing.

## Regression

`tests/dish-washing.mjs`.

## Deferred

Cookware, washing several items in one trip, stacking, detergent, sink Furniture and pouring out a sip or more.
