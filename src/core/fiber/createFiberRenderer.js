import { DIFF_MODES, PATCH_TYPES } from "../shared/constants.js";
import { applyDomProp } from "../renderer-dom/applyProps.js";
import { applyEvents, removeEvent, setEvent } from "../renderer-dom/applyEvents.js";
import { highlightPatchedNode } from "../renderer-dom/patch.js";
import {
  FIBER_FLAGS,
  FIBER_PHASES,
  FIBER_ROOT_TYPE,
  getFiberFlagNames,
} from "./constants.js";

function now(host) {
  return host.performance?.now?.() ?? Date.now();
}

function createStats() {
  return {
    phase: FIBER_PHASES.IDLE,
    units: 0,
    slices: 0,
    yields: 0,
    duration: 0,
  };
}

function createRootFiber(container, vnode, alternate) {
  return {
    type: FIBER_ROOT_TYPE,
    key: null,
    vnode: null,
    dom: container,
    parent: null,
    child: null,
    sibling: null,
    alternate,
    flags: FIBER_FLAGS.NONE,
    lastEffectTag: "NONE",
    index: 0,
    oldIndex: 0,
    children: vnode ? [vnode] : [],
  };
}

function getFiberType(vnode) {
  return vnode.type === "text" ? "text" : vnode.tag;
}

function createFiberFromVNode(vnode, parent, index, options = {}) {
  return {
    type: getFiberType(vnode),
    key: vnode.key ?? null,
    vnode,
    dom: options.dom ?? null,
    parent,
    child: null,
    sibling: null,
    alternate: options.alternate ?? null,
    flags: options.flags ?? FIBER_FLAGS.NONE,
    lastEffectTag: "NONE",
    index,
    oldIndex: options.alternate?.index ?? index,
    children: vnode.type === "text" ? [] : vnode.children ?? [],
  };
}

function listChildren(parentFiber) {
  const children = [];
  let child = parentFiber?.child ?? null;

  while (child) {
    children.push(child);
    child = child.sibling;
  }

  return children;
}

function hasAnyKey(vnodes) {
  return vnodes.some((vnode) => vnode?.key !== null && vnode?.key !== undefined);
}

function shouldUseKeys(mode, previousChildren, nextChildren) {
  if (mode === DIFF_MODES.KEYED) {
    return true;
  }

  if (mode === DIFF_MODES.INDEX) {
    return false;
  }

  return hasAnyKey(previousChildren.map((fiber) => fiber.vnode)) || hasAnyKey(nextChildren);
}

function arePropsEqual(previousProps = {}, nextProps = {}) {
  const keys = new Set([...Object.keys(previousProps), ...Object.keys(nextProps)]);

  for (const key of keys) {
    if (previousProps[key] !== nextProps[key]) {
      return false;
    }
  }

  return true;
}

function areEventsEqual(previousEvents = {}, nextEvents = {}) {
  const keys = new Set([...Object.keys(previousEvents), ...Object.keys(nextEvents)]);

  for (const key of keys) {
    if (previousEvents[key] !== nextEvents[key]) {
      return false;
    }
  }

  return true;
}

function hasVNodeUpdate(previousVNode, nextVNode) {
  if (nextVNode.type === "text") {
    return previousVNode.text !== nextVNode.text;
  }

  return (
    !arePropsEqual(previousVNode.props, nextVNode.props)
    || !areEventsEqual(previousVNode.events, nextVNode.events)
  );
}

function createDomForFiber(fiber, documentRef) {
  if (fiber.type === "text") {
    return documentRef.createTextNode(fiber.vnode.text ?? "");
  }

  const element = documentRef.createElement(fiber.vnode.tag);
  const props = fiber.vnode.props ?? {};

  for (const [name, value] of Object.entries(props)) {
    applyDomProp(element, name, value);
  }

  applyEvents(element, fiber.vnode.events ?? {});
  return element;
}

function updateFiberDom(fiber) {
  const previousVNode = fiber.alternate?.vnode;
  const nextVNode = fiber.vnode;

  if (!previousVNode || !fiber.dom) {
    return;
  }

  if (nextVNode.type === "text") {
    if (previousVNode.text !== nextVNode.text) {
      fiber.dom.textContent = nextVNode.text ?? "";
    }
    return;
  }

  const previousProps = previousVNode.props ?? {};
  const nextProps = nextVNode.props ?? {};

  for (const name of Object.keys(previousProps)) {
    if (!Object.prototype.hasOwnProperty.call(nextProps, name)) {
      applyDomProp(fiber.dom, name, null);
    }
  }

  for (const [name, value] of Object.entries(nextProps)) {
    if (previousProps[name] !== value) {
      applyDomProp(fiber.dom, name, value);
    }
  }

  const previousEvents = previousVNode.events ?? {};
  const nextEvents = nextVNode.events ?? {};

  for (const name of Object.keys(previousEvents)) {
    if (!Object.prototype.hasOwnProperty.call(nextEvents, name)) {
      removeEvent(fiber.dom, name);
    }
  }

  for (const [name, handler] of Object.entries(nextEvents)) {
    if (previousEvents[name] !== handler) {
      setEvent(fiber.dom, name, handler);
    }
  }
}

function findParentDom(fiber) {
  let current = fiber;

  while (current && !current.dom) {
    current = current.parent;
  }

  return current?.dom ?? null;
}

function getFiberPath(fiber) {
  const path = [];
  let current = fiber;

  while (current?.parent && current.parent.type !== FIBER_ROOT_TYPE) {
    path.unshift(current.index);
    current = current.parent;
  }

  return path;
}

function getHostSibling(fiber) {
  let sibling = fiber.sibling;

  while (sibling) {
    const pendingPlacement = sibling.flags & (FIBER_FLAGS.PLACEMENT | FIBER_FLAGS.MOVE);

    if (sibling.dom && !pendingPlacement) {
      return sibling.dom;
    }

    sibling = sibling.sibling;
  }

  return null;
}

function walkFibers(fiber, visitor) {
  if (!fiber) {
    return;
  }

  visitor(fiber);
  walkFibers(fiber.child, visitor);
  walkFibers(fiber.sibling, visitor);
}

function createUpdatePatches(fiber) {
  const patches = [];
  const path = getFiberPath(fiber);
  const previousVNode = fiber.alternate.vnode;
  const nextVNode = fiber.vnode;

  if (nextVNode.type === "text") {
    if (previousVNode.text !== nextVNode.text) {
      patches.push({
        type: PATCH_TYPES.SET_TEXT,
        path,
        value: nextVNode.text,
      });
    }

    return patches;
  }

  const previousProps = previousVNode.props ?? {};
  const nextProps = nextVNode.props ?? {};
  const propNames = new Set([...Object.keys(previousProps), ...Object.keys(nextProps)]);

  for (const name of propNames) {
    if (!Object.prototype.hasOwnProperty.call(nextProps, name)) {
      patches.push({
        type: PATCH_TYPES.REMOVE_PROP,
        path,
        name,
      });
    } else if (previousProps[name] !== nextProps[name]) {
      patches.push({
        type: PATCH_TYPES.SET_PROP,
        path,
        name,
        value: nextProps[name],
      });
    }
  }

  const previousEvents = previousVNode.events ?? {};
  const nextEvents = nextVNode.events ?? {};
  const eventNames = new Set([...Object.keys(previousEvents), ...Object.keys(nextEvents)]);

  for (const name of eventNames) {
    if (!Object.prototype.hasOwnProperty.call(nextEvents, name)) {
      patches.push({
        type: PATCH_TYPES.REMOVE_EVENT,
        path,
        name,
      });
    } else if (previousEvents[name] !== nextEvents[name]) {
      patches.push({
        type: PATCH_TYPES.SET_EVENT,
        path,
        name,
        handler: nextEvents[name],
      });
    }
  }

  return patches;
}

function createEffectRecord(type, fiber) {
  return {
    type,
    path: getFiberPath(fiber),
    key: fiber.key,
    nodeType: fiber.type,
    index: fiber.index,
    oldIndex: fiber.oldIndex,
  };
}

function collectCommitMetadata(root, deletions) {
  const patches = [];
  const effects = [];

  for (const fiber of deletions) {
    const parentPath = fiber.parent?.type === FIBER_ROOT_TYPE
      ? []
      : getFiberPath(fiber.parent);

    effects.push(createEffectRecord("DELETION", fiber));
    patches.push({
      type: PATCH_TYPES.REMOVE_CHILD,
      path: parentPath,
      index: fiber.index,
    });
  }

  walkFibers(root.child, (fiber) => {
    if (fiber.flags & FIBER_FLAGS.PLACEMENT) {
      effects.push(createEffectRecord("PLACEMENT", fiber));

      if (!(fiber.parent?.flags & FIBER_FLAGS.PLACEMENT)) {
        const parentPath = fiber.parent?.type === FIBER_ROOT_TYPE
          ? []
          : getFiberPath(fiber.parent);

        patches.push({
          type: PATCH_TYPES.INSERT_CHILD,
          path: parentPath,
          index: fiber.index,
          node: fiber.vnode,
        });
      }
    }

    if (fiber.flags & FIBER_FLAGS.MOVE) {
      effects.push(createEffectRecord("MOVE", fiber));
      patches.push({
        type: PATCH_TYPES.MOVE_CHILD,
        path: getFiberPath(fiber.parent),
        fromIndex: fiber.oldIndex,
        toIndex: fiber.index,
        key: fiber.key,
      });
    }

    if (fiber.flags & FIBER_FLAGS.UPDATE) {
      effects.push(createEffectRecord("UPDATE", fiber));
      patches.push(...createUpdatePatches(fiber));
    }
  });

  return { patches, effects };
}

function describeDom(dom) {
  if (!dom) {
    return null;
  }

  if (dom.nodeType === 3) {
    return "#text";
  }

  const tagName = dom.tagName?.toLowerCase?.();
  const id = dom.id ? `#${dom.id}` : "";
  return tagName ? `<${tagName}${id}>` : dom.nodeName ?? null;
}

function assignFiberIds(fiber, id, ids) {
  if (!fiber) {
    return;
  }

  ids.set(fiber, id);
  let child = fiber.child;
  let childIndex = 0;

  while (child) {
    assignFiberIds(child, `${id}.${childIndex}`, ids);
    child = child.sibling;
    childIndex += 1;
  }
}

export function createFiberRenderer(options = {}) {
  const container = options.container;
  const documentRef = options.documentRef ?? container?.ownerDocument ?? document;
  const host = options.host ?? globalThis;
  const maxUnitsPerSlice = options.maxUnitsPerSlice ?? 50;
  const onPhaseChange = options.onPhaseChange ?? (() => {});
  let activeDiffMode = options.diffMode ?? DIFF_MODES.AUTO;

  if (!(container instanceof Element)) {
    throw new Error("createFiberRenderer requires a valid container Element.");
  }

  let currentRoot = null;
  let workInProgressRoot = null;
  let nextUnitOfWork = null;
  let deletions = [];
  let pendingRender = null;
  let scheduledHandle = null;
  let renderSequence = 0;
  let stats = createStats();
  let lastEffects = [];

  function notifyPhase(phase) {
    stats.phase = phase;

    try {
      onPhaseChange(phase, { ...stats });
    } catch {
      // Debug observers must never break reconciliation or commit.
    }
  }

  function prepare(vnode) {
    stats = createStats();
    deletions = [];
    workInProgressRoot = createRootFiber(container, vnode, currentRoot);
    nextUnitOfWork = workInProgressRoot;
    notifyPhase(FIBER_PHASES.RENDER);
  }

  function findMatchingOldFiber(vnode, index, oldFibers, keyedOldFibers, usedOldFibers, useKeys) {
    if (useKeys && vnode.key !== null && vnode.key !== undefined) {
      const keyedMatch = keyedOldFibers.get(String(vnode.key));
      return keyedMatch && !usedOldFibers.has(keyedMatch) ? keyedMatch : null;
    }

    const indexedMatch = oldFibers[index];

    if (!indexedMatch || usedOldFibers.has(indexedMatch)) {
      return null;
    }

    if (useKeys && indexedMatch.key !== null && indexedMatch.key !== undefined) {
      return null;
    }

    return indexedMatch;
  }

  function reconcileChildren(parentFiber) {
    const nextChildren = parentFiber.children.filter(Boolean);
    const oldFibers = listChildren(parentFiber.alternate);
    const keyedOldFibers = new Map();
    const usedOldFibers = new Set();
    const useKeys = shouldUseKeys(activeDiffMode, oldFibers, nextChildren);
    let previousSibling = null;
    let lastPlacedIndex = 0;

    for (const oldFiber of oldFibers) {
      if (oldFiber.key !== null && oldFiber.key !== undefined) {
        keyedOldFibers.set(String(oldFiber.key), oldFiber);
      }
    }

    nextChildren.forEach((vnode, index) => {
      const matchedOldFiber = findMatchingOldFiber(
        vnode,
        index,
        oldFibers,
        keyedOldFibers,
        usedOldFibers,
        useKeys
      );
      const sameType = Boolean(matchedOldFiber && matchedOldFiber.type === getFiberType(vnode));
      let flags = FIBER_FLAGS.NONE;
      let alternate = null;
      let dom = null;

      if (sameType) {
        alternate = matchedOldFiber;
        dom = matchedOldFiber.dom;
        usedOldFibers.add(matchedOldFiber);

        if (hasVNodeUpdate(matchedOldFiber.vnode, vnode)) {
          flags |= FIBER_FLAGS.UPDATE;
        }

        if (
          useKeys
          && vnode.key !== null
          && vnode.key !== undefined
          && matchedOldFiber.index < lastPlacedIndex
        ) {
          flags |= FIBER_FLAGS.MOVE;
        } else if (useKeys && vnode.key !== null && vnode.key !== undefined) {
          lastPlacedIndex = matchedOldFiber.index;
        }
      } else {
        flags |= FIBER_FLAGS.PLACEMENT;
      }

      const newFiber = createFiberFromVNode(vnode, parentFiber, index, {
        alternate,
        dom,
        flags,
      });

      if (index === 0) {
        parentFiber.child = newFiber;
      } else {
        previousSibling.sibling = newFiber;
      }

      previousSibling = newFiber;
    });

    for (const oldFiber of oldFibers) {
      if (!usedOldFibers.has(oldFiber)) {
        oldFiber.flags = FIBER_FLAGS.DELETION;
        oldFiber.lastEffectTag = "DELETION";
        deletions.push(oldFiber);
      }
    }
  }

  function performUnitOfWork(fiber) {
    if (fiber.type !== FIBER_ROOT_TYPE && !fiber.dom) {
      fiber.dom = createDomForFiber(fiber, documentRef);
    }

    reconcileChildren(fiber);

    if (fiber.child) {
      return fiber.child;
    }

    let current = fiber;

    while (current) {
      if (current.sibling) {
        return current.sibling;
      }

      current = current.parent;
    }

    return null;
  }

  function commitDeletion(fiber) {
    const parentDom = findParentDom(fiber.parent);

    if (fiber.dom && parentDom && fiber.dom.parentNode === parentDom) {
      parentDom.removeChild(fiber.dom);
      highlightPatchedNode(parentDom);
      return;
    }

    let child = fiber.child;

    while (child) {
      commitDeletion(child);
      child = child.sibling;
    }
  }

  function commitWork(fiber) {
    if (!fiber) {
      return;
    }

    const parentDom = findParentDom(fiber.parent);

    if (
      fiber.dom
      && parentDom
      && (fiber.flags & (FIBER_FLAGS.PLACEMENT | FIBER_FLAGS.MOVE))
    ) {
      parentDom.insertBefore(fiber.dom, getHostSibling(fiber));
      highlightPatchedNode(fiber.dom);
    }

    if (fiber.flags & FIBER_FLAGS.UPDATE) {
      updateFiberDom(fiber);
      highlightPatchedNode(fiber.dom);
    }

    commitWork(fiber.child);
    commitWork(fiber.sibling);
  }

  function detachOlderAlternates(root) {
    walkFibers(root, (fiber) => {
      fiber.alternate = null;
    });
  }

  function finalizeFiberFlags(root) {
    walkFibers(root, (fiber) => {
      const names = getFiberFlagNames(fiber.flags);
      fiber.lastEffectTag = names.join(" | ") || "NONE";
      fiber.flags = FIBER_FLAGS.NONE;
    });
  }

  function commitRoot(startedAt) {
    notifyPhase(FIBER_PHASES.COMMIT);

    const completedRoot = workInProgressRoot;
    const metadata = collectCommitMetadata(completedRoot, deletions);

    for (const fiber of deletions) {
      commitDeletion(fiber);
    }

    commitWork(completedRoot.child);
    detachOlderAlternates(completedRoot.alternate);
    finalizeFiberFlags(completedRoot);

    currentRoot = completedRoot;
    workInProgressRoot = null;
    nextUnitOfWork = null;
    deletions = [];
    lastEffects = metadata.effects;
    stats.duration = now(host) - startedAt;
    notifyPhase(FIBER_PHASES.IDLE);

    return {
      root: currentRoot,
      patches: metadata.patches,
      effects: metadata.effects,
      stats: { ...stats },
    };
  }

  function requestHostCallback(callback) {
    if (typeof host.requestIdleCallback === "function") {
      return {
        kind: "idle",
        id: host.requestIdleCallback(callback, { timeout: 100 }),
      };
    }

    const frameBudget = 5;
    const id = host.setTimeout(() => {
      const startedAt = now(host);

      callback({
        didTimeout: false,
        timeRemaining: () => Math.max(0, frameBudget - (now(host) - startedAt)),
      });
    }, 0);

    return { kind: "timeout", id };
  }

  function cancelHostCallback(handle) {
    if (!handle) {
      return;
    }

    if (handle.kind === "idle" && typeof host.cancelIdleCallback === "function") {
      host.cancelIdleCallback(handle.id);
      return;
    }

    host.clearTimeout(handle.id);
  }

  function cancel(reason = "Fiber render cancelled.") {
    if (!pendingRender) {
      return false;
    }

    cancelHostCallback(scheduledHandle);
    scheduledHandle = null;

    const pending = pendingRender;
    const error = new Error(reason);
    error.name = "AbortError";

    pendingRender = null;
    workInProgressRoot = null;
    nextUnitOfWork = null;
    deletions = [];
    notifyPhase(FIBER_PHASES.CANCELLED);
    pending.reject(error);
    return true;
  }

  function renderSync(vnode) {
    cancel("A synchronous Fiber render replaced pending work.");
    const startedAt = now(host);
    prepare(vnode);
    stats.slices = 1;

    try {
      while (nextUnitOfWork) {
        nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
        stats.units += 1;
      }

      return commitRoot(startedAt);
    } catch (error) {
      workInProgressRoot = null;
      nextUnitOfWork = null;
      deletions = [];
      notifyPhase(FIBER_PHASES.ERROR);
      throw error;
    }
  }

  function scheduleWorkLoop(renderId) {
    scheduledHandle = requestHostCallback((deadline) => {
      scheduledHandle = null;

      if (!pendingRender || pendingRender.id !== renderId) {
        return;
      }

      stats.slices += 1;
      let unitsInSlice = 0;

      try {
        while (
          nextUnitOfWork
          && unitsInSlice < maxUnitsPerSlice
          && (unitsInSlice === 0 || deadline.timeRemaining() > 1)
        ) {
          nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
          stats.units += 1;
          unitsInSlice += 1;
        }
      } catch (error) {
        const pending = pendingRender;
        pendingRender = null;
        workInProgressRoot = null;
        nextUnitOfWork = null;
        deletions = [];
        notifyPhase(FIBER_PHASES.ERROR);
        pending.reject(error);
        return;
      }

      if (nextUnitOfWork) {
        stats.yields += 1;
        notifyPhase(FIBER_PHASES.YIELDED);
        scheduleWorkLoop(renderId);
        return;
      }

      const pending = pendingRender;

      try {
        const result = commitRoot(pending.startedAt);
        pendingRender = null;
        pending.resolve(result);
      } catch (error) {
        pendingRender = null;
        notifyPhase(FIBER_PHASES.ERROR);
        pending.reject(error);
      }
    });
  }

  function render(vnode) {
    cancel("A newer Fiber render replaced pending work.");
    const renderId = ++renderSequence;
    prepare(vnode);

    return new Promise((resolve, reject) => {
      pendingRender = {
        id: renderId,
        resolve,
        reject,
        startedAt: now(host),
      };
      scheduleWorkLoop(renderId);
    });
  }

  function inspect() {
    const root = workInProgressRoot ?? currentRoot;
    const ids = new Map();
    const nodes = [];

    if (!root) {
      return {
        phase: stats.phase,
        current: false,
        stats: { ...stats },
        effects: lastEffects,
        nodes,
      };
    }

    assignFiberIds(root, "root", ids);
    walkFibers(root, (fiber) => {
      nodes.push({
        id: ids.get(fiber),
        type: fiber.type,
        key: fiber.key,
        parent: fiber.parent ? ids.get(fiber.parent) : null,
        child: fiber.child ? ids.get(fiber.child) : null,
        sibling: fiber.sibling ? ids.get(fiber.sibling) : null,
        alternate: Boolean(fiber.alternate),
        effectTag: getFiberFlagNames(fiber.flags).join(" | ") || fiber.lastEffectTag,
        index: fiber.index,
        dom: describeDom(fiber.dom),
      });
    });

    return {
      phase: workInProgressRoot ? FIBER_PHASES.RENDER : stats.phase,
      current: !workInProgressRoot,
      stats: { ...stats },
      effects: lastEffects,
      nodes,
    };
  }

  return {
    render,
    renderSync,
    cancel,
    inspect,
    setDiffMode(mode) {
      activeDiffMode = mode;
      return activeDiffMode;
    },
    getDiffMode() {
      return activeDiffMode;
    },
    getCurrentRoot() {
      return currentRoot;
    },
  };
}
