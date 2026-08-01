/*
 * Responsibility:
 * - 외부 공개 facade인 engine 인스턴스를 생성한다.
 * - current vnode, history, diff mode, DOM 동기화를 하나의 객체로 묶는다.
 *
 * Easy explanation:
 * - 이 파일은 저수준 Fiber / Virtual DOM 엔진 자체를 만든다.
 * - v3에서는 FunctionComponent가 더 상위 개념이지만,
 *   실제 Fiber reconciliation/commit/history는 이 엔진이 담당한다.
 */

import { DIFF_MODES } from "../shared/constants.js";
import { createFiberRenderer } from "../fiber/createFiberRenderer.js";
import { createHistory } from "../history/createHistory.js";
import { pushHistory, redoHistory, undoHistory } from "../history/historyApi.js";
import { inspectEngine } from "./inspect.js";

function isValidDiffMode(mode) {
  return Object.values(DIFF_MODES).includes(mode);
}

function isDisplayPatch(patch) {
  if (!patch || typeof patch !== "object") {
    return false;
  }

  if (patch.type === "SET_EVENT" || patch.type === "REMOVE_EVENT") {
    return false;
  }

  if ((patch.type === "SET_PROP" || patch.type === "REMOVE_PROP") && typeof patch.name === "string" && patch.name.startsWith("data-")) {
    return false;
  }

  return true;
}

function countDisplayPatches(patches = []) {
  return patches.filter(isDisplayPatch).length;
}

/**
 * 목적:
 * - 문서에서 정의한 공개 API 형태의 engine 인스턴스를 생성한다.
 *
 * 부작용:
 * - root DOM을 Fiber render/commit 경로로 갱신할 수 있다.
 */
export function createEngine(options = {}) {
  const root = options.root;

  if (!(root instanceof Element)) {
    throw new Error("createEngine requires a valid root Element.");
  }

  if (!isValidDiffMode(options.diffMode ?? DIFF_MODES.AUTO)) {
    throw new Error(`Unsupported diff mode: ${options.diffMode}`);
  }

  const fiberRenderer = createFiberRenderer({
    container: root,
    diffMode: options.diffMode ?? DIFF_MODES.AUTO,
    maxUnitsPerSlice: options.maxUnitsPerSlice ?? 50,
    onPhaseChange: options.onFiberPhaseChange,
  });
  const state = {
    root,
    currentVNode: options.initialVNode,
    history: createHistory(options.initialVNode, {
      maxLength: options.historyLimit ?? null,
    }),
    diffMode: options.diffMode ?? DIFF_MODES.AUTO,
    lastPatches: [],
    totalPatchCount: 0,
    rawTotalPatchCount: 0,
    fiberRenderer,
    lastFiberEffects: [],
    lastFiberStats: null,
  };

  function commitFiberResult(nextVNode, result, options = {}) {
    state.currentVNode = nextVNode;
    state.lastPatches = options.exposePatches === false ? [] : result.patches;
    state.lastFiberEffects = result.effects;
    state.lastFiberStats = result.stats;

    if (options.pushHistory) {
      state.totalPatchCount += countDisplayPatches(result.patches);
      state.rawTotalPatchCount += result.patches.length;
      pushHistory(state.history, nextVNode);
    }

    return {
      patches: state.lastPatches,
      effects: result.effects,
      fiberStats: result.stats,
      previousVNode: state.history.entries[Math.max(0, state.history.currentIndex - 1)],
      currentVNode: state.currentVNode,
    };
  }

  return {
    render(vnode) {
      const result = state.fiberRenderer.renderSync(vnode);
      commitFiberResult(vnode, result, {
        exposePatches: false,
        pushHistory: false,
      });
      return vnode;
    },

    patch(nextVNode) {
      const hadMountedTree = Boolean(state.fiberRenderer.getCurrentRoot());
      const result = state.fiberRenderer.renderSync(nextVNode);

      return commitFiberResult(nextVNode, result, {
        exposePatches: hadMountedTree,
        pushHistory: true,
      });
    },

    async patchAsync(nextVNode) {
      const hadMountedTree = Boolean(state.fiberRenderer.getCurrentRoot());
      const result = await state.fiberRenderer.render(nextVNode);

      return commitFiberResult(nextVNode, result, {
        exposePatches: hadMountedTree,
        pushHistory: true,
      });
    },

    undo() {
      const result = undoHistory(state.history);

      if (result.moved) {
        const fiberResult = state.fiberRenderer.renderSync(result.currentVNode);
        commitFiberResult(result.currentVNode, fiberResult, {
          exposePatches: false,
          pushHistory: false,
        });
      }

      return result;
    },

    redo() {
      const result = redoHistory(state.history);

      if (result.moved) {
        const fiberResult = state.fiberRenderer.renderSync(result.currentVNode);
        commitFiberResult(result.currentVNode, fiberResult, {
          exposePatches: false,
          pushHistory: false,
        });
      }

      return result;
    },

    getCurrentVNode() {
      return state.currentVNode;
    },

    getHistory() {
      return state.history;
    },

    getDiffMode() {
      return state.diffMode;
    },

    setDiffMode(nextMode) {
      if (!isValidDiffMode(nextMode)) {
        throw new Error(`Unsupported diff mode: ${nextMode}`);
      }

      state.diffMode = nextMode;
      state.fiberRenderer.setDiffMode(nextMode);
      return state.diffMode;
    },

    cancelPendingRender() {
      return state.fiberRenderer.cancel();
    },

    inspect() {
      return inspectEngine(state);
    },
  };
}
