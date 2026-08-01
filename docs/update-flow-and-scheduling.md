# 업데이트 흐름과 Fiber 스케줄링

## 1. 두 종류의 스케줄링

현재 런타임은 서로 다른 책임을 가진 두 단계의 스케줄링을 제공한다.

- `sync / microtask batching`: 여러 상태 변경을 언제 하나의 update로 묶을지 결정한다.
- `Fiber work scheduler`: 하나의 VDOM reconciliation을 몇 개의 작업 slice로 나눌지 결정한다.

`queueMicrotask()`는 업데이트 시작 시점을 조절하고, Fiber scheduler는 시작된 render phase를 실제 작업 단위로 나눈다.

## 2. Fiber 노드

각 Fiber는 다음 핵심 필드를 가진다.

```js
{
  type,
  key,
  vnode,
  dom,
  parent,
  child,
  sibling,
  alternate,
  flags,
  index
}
```

- `parent / child / sibling`: 재귀 호출 스택 없이 다음 unit을 찾는 연결 구조
- `alternate`: 직전 commit 트리의 같은 Fiber
- `flags`: `PLACEMENT`, `UPDATE`, `DELETION`, `MOVE`
- `dom`: 새로 생성하거나 이전 Fiber에서 재사용한 실제 DOM

commit 뒤에는 이전 트리의 더 오래된 alternate 연결을 끊어 현재/직전 두 세대만 유지한다.

## 3. 동기 API와 cooperative API

### `engine.patch(nextVNode)`

- 기존 공개 API와 Hook 동작의 동기 호환성을 유지한다.
- Fiber work loop를 사용하지만 한 번의 호출에서 모든 unit을 처리한다.
- work-in-progress 완성 뒤 commit한다.

### `await engine.patchAsync(nextVNode)`

- 한 slice에서 `maxUnitsPerSlice`까지만 처리한다.
- `requestIdleCallback`을 사용할 수 있으면 브라우저 idle deadline을 따른다.
- 지원하지 않는 환경에서는 5ms budget의 `setTimeout` fallback을 사용한다.
- 남은 unit이 있으면 `YIELDED` 상태로 제어권을 반환하고 다음 slice에서 재개한다.

두 API 모두 같은 Fiber reconciliation과 commit 구현을 공유한다.

## 4. render phase

render phase에서는 실제 DOM을 변경하지 않는다.

```text
prepare work-in-progress root
        |
        v
performUnitOfWork(fiber)
        |
        +-- 필요하면 detached DOM 생성
        +-- alternate 자식과 새 VNode 자식 reconcile
        +-- effect flag 기록
        +-- child -> sibling -> parent.sibling 순서로 다음 unit 선택
        |
        v
남은 unit?
  yes -> yield 후 재개
  no  -> commit phase
```

새 DOM 노드를 render phase에서 만들 수는 있지만 아직 실제 document tree에는 연결하지 않는다. 따라서 중간에 취소된 work-in-progress는 사용자 화면을 부분적으로 바꾸지 않는다.

## 5. reconciliation

자식 reconciliation은 모드에 따라 identity를 결정한다.

- `index`: 같은 인덱스의 이전 Fiber와 비교
- `keyed`: `key`로 이전 Fiber를 찾음
- `auto`: key가 하나라도 있으면 keyed 전략, 아니면 index 전략

같은 type/key Fiber는 다음 값을 재사용한다.

- 실제 DOM
- 직전 Fiber를 가리키는 `alternate`

keyed 형제의 이전 index가 이미 배치한 index보다 작으면 `MOVE`를 기록한다. commit에서는 새 DOM을 만들지 않고 기존 DOM을 `insertBefore`로 이동한다.

## 6. commit phase

work-in-progress 트리가 끝까지 완성된 뒤에만 commit한다.

1. `DELETION` DOM 제거
2. `PLACEMENT / MOVE` DOM 배치
3. `UPDATE` text, props, events 반영
4. current root 교체
5. 오래된 alternate 연결 정리
6. Fiber flags 정리 및 inspect snapshot 갱신

이 때문에 `patchAsync()` 호출 직후 Promise가 pending인 동안에는 기존 DOM이 그대로 유지된다.

## 7. 취소와 최신 render 우선

새 async render가 예약되면 아직 commit하지 않은 이전 work-in-progress를 취소한다.

- 이전 Promise는 `AbortError`로 reject
- current DOM과 current Fiber는 그대로 보존
- 새 VDOM으로 work-in-progress를 처음부터 준비
- 최신 render만 commit

unmount 시에도 pending Fiber render를 취소한다.

## 8. 상태 업데이트 전체 흐름

```text
setState
  |
  v
scheduleUpdate
  |
  +-- sync: component.update() 즉시
  |
  +-- microtask: 같은 tick의 setter를 한 번으로 병합
  |
  v
performRender()
  |
  +-- root component 실행
  +-- child component resolve
  +-- next VDOM 생성
  |
  v
engine.patch() 또는 engine.patchAsync()
  |
  +-- work-in-progress Fiber render
  +-- effect flags 계산
  +-- complete tree commit
  |
  v
commitEffects()
```

## 9. inspect

`engine.inspect().fiber`는 순환 참조를 문자열 id로 바꾼 스냅샷을 제공한다.

- 현재 phase
- unit / slice / yield / duration 통계
- 마지막 Fiber effects
- 각 노드의 parent / child / sibling / alternate
- 마지막 effect tag와 DOM 설명

## 10. 실제 React와의 차이

이 구현은 Fiber의 핵심 학습 요소를 재현하지만 React 전체 구현은 아니다.

포함:

- work-in-progress / current 이중 트리
- alternate 연결
- unit of work
- cooperative yield/resume
- render/commit 분리
- keyed DOM reuse와 MOVE
- stale render cancellation

제외:

- lane 및 priority
- 부분 preemption
- Suspense / hydration / transitions
- component별 Fiber와 Hook queue
- React DOM event delegation
