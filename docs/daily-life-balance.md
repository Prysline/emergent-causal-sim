# Daily Life Balance (11.98.0, sleep values 11.100.0)

Goal: a Human eats about three meals a day, Hunger stays mostly below 70 and never above 94, and three days in a row do not get worse. Walking speed is unchanged on purpose, so food work may take about three hours a day.

## Values and owners

| Value | Current | Owner |
| --- | --- | --- |
| Tick length | 1 minute | `SimWorld.TIME.MINUTES_PER_TICK` |
| Hunger relief | 0.2 per gram, 60 per 300 g serving | `SimFood.HUNGER_RELIEF_PER_GRAM`, `SimFood.STANDARD_SERVING_MASS_GRAMS` |
| Ingredient A default mass | 600 g, two servings | `SimIngredient.TYPES.A.defaultMassGrams` |
| Off-map source | starts at 6 units, refills to 6 at midnight | default World Authoring, `dailyRestockUnits` |
| Exhausted-source memory | blocks trips on the same day only | `TIME.isToday` in the replenishment provider |
| Start eating / Human drinking water | Hunger 50 / Thirst 30 | `SimEngine.NEED_START_THRESHOLDS` |
| Social need floor for petting | 40 | `SimEngine.PET_ANIMAL_SOCIAL_FLOOR` |
| Human sleep need recovery | 0.30 per reference tick | `SimWorld.SPECIES_PROFILES.human.sleepNeedRecoveryPerTick` |
| Human sleep start | propensity 85 | `SimWorld.SPECIES_PROFILES.human.sleepOpportunityThreshold` |
| Human circadian shift | 160 minutes later, plus the resident's own trait | `SimWorld.SPECIES_PROFILES.human.circadianPhaseOffsetMinutes` |
| Petting appeal recovery | 120 minutes | `SimEngine.PET_ANIMAL_APPEAL_RECOVERY_TICKS` |

## Rules

- The start thresholds only decide whether a new meal or drink begins. An open Intent still continues down to 18. Below the Hunger threshold the food need chain is not built. The Hunger threshold also applies to cats; the Thirst threshold does not.
- Social contact is a psychological need and has no start threshold.
- `SimEngine.applyPetAnimalRelief` is the only place where petting changes a Human's social need. Both the asleep path in the Engine and the awake offer/response path call it. It also records `metrics.lastPetAnimalTick`.
- Petting appeal is `(8 + 18 × animalAffinity) × recovered share + 0.18 × social need`. Responding to an animal's own request keeps its separate score.
- Gain (0.17) and recovery (0.30) of sleep need set the long-term sleep length, about eight hours a day. The start threshold and the circadian shift only decide when it happens: a lower threshold splits sleep into two blocks, and without the shift residents would sleep from about 20:20. A resident woken during the night may still sleep again in the morning.
- Midnight refill is part of the day rollover and emits no Event. Residents do not perceive it; they only stop relying on yesterday's exhausted experience.

## Out of scope

Cat food intake relative to body size and activity, a trait that lets animals replace human company, and social Action durations based on real time.
