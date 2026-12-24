import type { CrewGoal } from "./crew";

/**
 * True when two goals would draw the same figure. crewGoals builds fresh goal objects on every
 * poll, and with the whole crew idle someone changes spot about every second and a half, so
 * a figure compares its goal by content to skip the re-render when only someone else moved.
 */
export function sameGoal(a: CrewGoal, b: CrewGoal): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.station === b.station &&
      a.division === b.division &&
      a.room === b.room &&
      a.pos[0] === b.pos[0] &&
      a.pos[1] === b.pos[1] &&
      a.facing === b.facing &&
      a.pose === b.pose &&
      a.bubble === b.bubble &&
      a.alert === b.alert &&
      a.activity === b.activity &&
      a.pairWith === b.pairWith)
  );
}

/** memo comparison for CrewMember: the goal by content, every other prop by identity. */
export function sameCrewProps<P extends { goal: CrewGoal }>(prev: P, next: P): boolean {
  for (const key of Object.keys(next) as (keyof P)[]) {
    if (key === "goal") continue;
    if (!Object.is(prev[key], next[key])) return false;
  }
  if (Object.keys(prev).length !== Object.keys(next).length) return false;
  return sameGoal(prev.goal, next.goal);
}
