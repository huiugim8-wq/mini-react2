/*
 * Responsibility:
 * - Fiber 노드 연결, cooperative scheduling, render/commit 분리를 검증한다.
 */

import { createEngine } from "../core/engine/createEngine.js";
import { h } from "../core/vnode/h.js";

async function runCase(name, fn) {
  try {
    await fn();
    return { name, passed: true };
  } catch (error) {
    return { name, passed: false, error: error.message };
  }
}

function createList(labels) {
  return h(
    "ul",
    null,
    ...labels.map((label) => h("li", { key: label.toLowerCase() }, label))
  );
}

export async function runFiberTests() {
  if (typeof document === "undefined") {
    return [{ name: "fiber tests", passed: true, skipped: true }];
  }

  return [
    await runCase("fiber tree exposes parent child sibling and alternate links", async () => {
      const root = document.createElement("div");
      const engine = createEngine({
        root,
        initialVNode: h("section", null, h("p", null, "A"), h("p", null, "B")),
      });

      engine.render(h("section", null, h("p", null, "A"), h("p", null, "B")));
      engine.patch(h("section", null, h("p", null, "A+"), h("p", null, "B")));

      const nodes = engine.inspect().fiber.nodes;

      if (!nodes.some((node) => node.parent && node.child)) {
        throw new Error("Expected Fiber nodes to expose parent and child links.");
      }

      if (!nodes.some((node) => node.sibling)) {
        throw new Error("Expected Fiber nodes to expose sibling links.");
      }

      if (!nodes.every((node) => node.alternate)) {
        throw new Error("Expected the committed update tree to retain one alternate generation.");
      }
    }),
    await runCase("patchAsync yields between bounded work slices", async () => {
      const root = document.createElement("div");
      const initialVNode = createList(["A", "B", "C", "D", "E", "F"]);
      const engine = createEngine({
        root,
        initialVNode,
        maxUnitsPerSlice: 2,
      });

      engine.render(initialVNode);
      const result = await engine.patchAsync(createList(["F", "A", "B", "C", "D", "E"]));

      if (result.fiberStats.slices < 2 || result.fiberStats.yields < 1) {
        throw new Error("Expected cooperative Fiber work to yield and resume.");
      }

      if (root.textContent !== "FABCDE") {
        throw new Error(`Expected async Fiber commit to preserve order, received ${root.textContent}.`);
      }
    }),
    await runCase("patchAsync keeps the current DOM unchanged until commit", async () => {
      const root = document.createElement("div");
      const initialVNode = h("div", null, "before");
      const engine = createEngine({
        root,
        initialVNode,
        maxUnitsPerSlice: 1,
      });

      engine.render(initialVNode);
      const pending = engine.patchAsync(h("div", null, "after"));

      if (root.textContent !== "before") {
        throw new Error("Expected render phase not to mutate the current DOM.");
      }

      await pending;

      if (root.textContent !== "after") {
        throw new Error("Expected commit phase to apply the completed Fiber tree.");
      }
    }),
    await runCase("keyed MOVE reuses existing DOM nodes", async () => {
      const root = document.createElement("div");
      const initialVNode = createList(["A", "B", "C"]);
      const engine = createEngine({ root, initialVNode });

      engine.render(initialVNode);
      const [nodeA, nodeB, nodeC] = root.querySelectorAll("li");
      const result = engine.patch(createList(["C", "A", "B"]));
      const [nextC, nextA, nextB] = root.querySelectorAll("li");

      if (nextA !== nodeA || nextB !== nodeB || nextC !== nodeC) {
        throw new Error("Expected keyed reconciliation to move rather than recreate DOM nodes.");
      }

      if (!result.effects.some((effect) => effect.type === "MOVE")) {
        throw new Error("Expected keyed reconciliation to record MOVE effects.");
      }
    }),
    await runCase("a newer async render cancels stale work", async () => {
      const root = document.createElement("div");
      const initialVNode = h("div", null, "A");
      const engine = createEngine({
        root,
        initialVNode,
        maxUnitsPerSlice: 1,
      });

      engine.render(initialVNode);
      const stale = engine.patchAsync(h("div", null, "B")).catch((error) => error);
      const latest = engine.patchAsync(h("div", null, "C"));
      const staleResult = await stale;
      await latest;

      if (staleResult.name !== "AbortError") {
        throw new Error("Expected stale Fiber work to reject with AbortError.");
      }

      if (root.textContent !== "C") {
        throw new Error("Expected only the latest Fiber render to commit.");
      }
    }),
  ];
}
