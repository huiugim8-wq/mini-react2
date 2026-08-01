export const FIBER_ROOT_TYPE = "ROOT";

export const FIBER_FLAGS = Object.freeze({
  NONE: 0,
  PLACEMENT: 1 << 0,
  UPDATE: 1 << 1,
  DELETION: 1 << 2,
  MOVE: 1 << 3,
});

export const FIBER_PHASES = Object.freeze({
  IDLE: "IDLE",
  RENDER: "RENDER",
  YIELDED: "YIELDED",
  COMMIT: "COMMIT",
  CANCELLED: "CANCELLED",
  ERROR: "ERROR",
});

export function getFiberFlagNames(flags = FIBER_FLAGS.NONE) {
  const names = [];

  if (flags & FIBER_FLAGS.PLACEMENT) {
    names.push("PLACEMENT");
  }

  if (flags & FIBER_FLAGS.UPDATE) {
    names.push("UPDATE");
  }

  if (flags & FIBER_FLAGS.DELETION) {
    names.push("DELETION");
  }

  if (flags & FIBER_FLAGS.MOVE) {
    names.push("MOVE");
  }

  return names;
}
