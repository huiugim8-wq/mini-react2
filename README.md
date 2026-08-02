# React Virtual DOM Runtime

React의 렌더링 흐름을 이해하기 위해 함수형 컴포넌트, Hooks, Virtual DOM, Diff/Patch를 프레임워크 없이 구현한 학습용 런타임입니다.  
1,025개 포켓몬 카드 SPA를 통해 목록 재정렬, 상태 보존, 가상 스크롤과 부분 DOM 갱신을 검증했습니다.

## 핵심 구현

| 영역 | 구현 내용 |
| --- | --- |
| Virtual DOM | 이전·다음 VDOM을 비교해 변경된 속성·텍스트·자식 노드만 실제 DOM에 반영 |
| Keyed Reconciliation | `key` 기반으로 목록 항목의 동일성을 유지하고 필요한 이동 Patch만 계산 |
| Hooks | `useState`, `useEffect`, `useMemo`의 슬롯과 생명주기 구현 |
| Batching | 같은 실행 구간의 연속 상태 변경을 microtask 단위로 병합 |
| Rendering Boundary | 상태 렌더링과 고빈도 카드 시각 효과를 분리 |

## 검증 결과

- Hook·Diff/Patch·리스트 재정렬·생명주기 테스트 **78개 통과**
- **1,025개 카드** 검색·필터·정렬·가상 스크롤 검증
- Dashboard / Collection / Detail / Settings 화면에서 상태 공유와 화면 전환 확인

## 데모 화면

| Dashboard | Collection |
| --- | --- |
| ![Dashboard](./docs/assets/showcase-dashboard.png) | ![Collection](./docs/assets/showcase-collection.png) |

| Detail | Settings |
| --- | --- |
| ![Detail](./docs/assets/showcase-detail.png) | ![Settings](./docs/assets/showcase-settings.png) |

## 렌더링 흐름

```mermaid
flowchart LR
  Event["사용자 입력"] --> State["Hook 상태 변경"]
  State --> Render["함수형 컴포넌트 실행"]
  Render --> NextVDOM["다음 VDOM 생성"]
  PrevVDOM["이전 VDOM"] --> Diff["Diff"]
  NextVDOM --> Diff
  Diff --> Patch["Patch 계산"]
  Patch --> DOM["변경된 DOM만 갱신"]
```

## 프로젝트 구조

```text
src/
├── index.js                 공개 API
├── core/
│   ├── runtime/             함수형 컴포넌트와 Hooks
│   ├── vnode/               VNode 생성과 자식 정규화
│   ├── reconciler/          Diff
│   ├── renderer-dom/        Patch와 DOM 반영
│   └── engine/              렌더 파이프라인
└── app/
    ├── App.js               루트 상태
    ├── components/          공통 UI
    ├── pages/               화면 단위 컴포넌트
    └── data/                PokeAPI와 fallback 데이터
```

## 실행 방법

요구 환경: Node.js 18 이상

```bash
npm install
npm test
npm run build
python3 -m http.server 8080
```

`http://localhost:8080`으로 접속하면 브라우저 데모를 확인할 수 있습니다.

## 구현 범위

- 상태와 Hooks는 루트 컴포넌트에서 사용합니다.
- 자식 컴포넌트는 상태 없는 함수로 구성합니다.
- Context, Ref, Suspense, Portal, SSR은 범위에서 제외했습니다.
- React API 호환보다 렌더링 구조를 직접 구현하고 설명하는 데 목적이 있습니다.

## 문서

- [요구사항](./docs/requirements.md)
- [아키텍처](./docs/architecture.md)
- [API 명세](./docs/api-spec.md)
- [업데이트와 스케줄링 흐름](./docs/update-flow-and-scheduling.md)
- [학습 문서](./learning-docs/overview.md)
