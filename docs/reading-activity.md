# Reading Activity v2

Current capability marker: `read-activity-v2-seated`. World Authoring: `world-authoring-v35`. Mental Regulation: `mental-regulation-v4`. Ordinary-object interaction: `ordinary-object-interaction-v2`.

## Canonical ownership

- `entities.objects -> state.objects` is the canonical ordinary-object path. A readable book is an Object without Resource-container capability; it is not disguised as a Resource Container or Source.
- `read` is a sustained Human Action / `read` Intent targeting an ordinary object with the explicit `read` affordance. Target feasibility and access consume the canonical `pickup` Interaction Geometry and `traversalCost`; entity position is not an interaction shortcut.
- The Action owns reading execution progress only. Each valid `reading` execution tick realizes one feedback unit; merely choosing the Intent, moving toward the target, or holding a timer does not.
- Mental Regulation owns `ACTIVITY_PROFILES.read` and converts realized feedback into Stimulation / Relaxation effects. The Activity never writes Needs directly.
- Generic Activity Continuity v1 owns cross-interruption episode continuity for realized `read`: once reading has produced feedback, emergency preemption may suspend the same Agent-private `activityEpisode`; resume returns through normal Deliberation and creates a new concrete Action rather than restoring stale execution state. See [`activity-continuity.md`](activity-continuity.md).

## Execution

One `read` Action runs `toBook` -> `chooseSeat` -> `toSeat` -> `reading`.

1. **Fetch.** The resident reserves and picks up the book from a support, the Floor or its storage place. A book that someone else holds or reserves ends the Action.
2. **Sit.** The best free sitting Slot weighs comfort against distance. The Slot is reserved on the way; a Slot that turns out to be taken is skipped. Without any seat the resident reads standing.
3. **Read.** A session is `SimEngine.READING.SESSION_TICKS` (30 simulated minutes), one feedback unit per tick.
4. **Leave.** The book goes on a support cell the seated reader can touch, otherwise through the ordinary nearby release, which is usually the Floor in front of the sofa. The `leaveReading` event records where. Nothing carries the book back at this point.

Emergency preemption drops the book and suspends the Activity Continuity episode as before.

## Who may read which book

`SimEngine.readableAccess` is the single feasibility rule for all three sources (Mental Regulation, evening Routine, Activity Continuity resume) and for building the Action:

- Hunger below 50 and Thirst below 30. During reading, Hunger 60 or Thirst 45 ends the session early; the `read` event then carries `stoppedFor`, and the episode counts as completed, not suspended.
- Empty hands, or already holding this book.
- A contained book only if this resident knows the storage assignment that puts it there. A resident who has just put a book away does not fetch a stored book again for 60 simulated minutes (`metrics.lastBookPutAwayTick`).

## First concrete object

`bookA` starts on the dining-table Surface. Its storage assignment `storage:bookA` names the bookcase `bookshelfA`, and both residents know it, so Tidying v3 puts an idle book back with the same rules as the cups. The authored `interactions.read` rule stays valid data, but reading now uses `pickup`. No read-specific Furniture suitability, hand/gaze model, or new Furniture definition is introduced.

## Deliberation

The Mental Regulation provider contributes `read` whenever a readable object is accessible. Its score is `(8 + 28 × readingInterest) × appeal + 48 × Stimulation / 100 + 24 × Relaxation / 100`, minus the access penalty. `appeal` is 0 while reading and recovers linearly to 1 over 480 simulated minutes (`metrics.lastReadTick`); the evening Routine score is multiplied by the same `appeal`. The nearest reachable readable object is selected deterministically by traversal cost then id; access burden is a bounded decision cost. Liking to read is therefore a reason of its own; it does not need Mental Regulation pressure, and it still competes with every other candidate.

Activity Continuity resume evidence is separate from the Mental Regulation provider: a suspended realized-reading episode may contribute a bounded `read` option for the same target, but it still competes through the existing chooser / Deliberation path and does not make an otherwise infeasible target legal.

## Deferred

This slice does not model book content, literacy, genre preference, novelty/familiarity, learning, Memory of content, two residents sharing one book, a side table for the sofa, detailed hands/gaze, Environment Interference, generic leisure taxonomy, or Activity-specific Need-generation policy beyond the shared Mental Regulation settlement. Generic Activity Continuity beyond the current bounded `read` consumer remains outside the Reading Activity contract; its lifecycle and future consumer scope belong to [`activity-continuity.md`](activity-continuity.md).