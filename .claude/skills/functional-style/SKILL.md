---
name: functional-style
description: How functions are written in this repo — pure functions and factory functions, never `class`, never more than 3 parameters (past that, one object of named parameters), and no inline object types in a signature (each parameter or return shape is a named interface). Use when writing or reviewing any TypeScript here — adding or changing stateful code (input handling, engine systems, game state, services, caches, error types), adding a function or a parameter to one, when about to write `class`, `extends`, `this`, a getter/setter or a `{ … }` type in a parameter or return type, or when porting code or examples into the project. Enforced by oxlint (`max-classes-per-file: 0`, `max-params: 3`).
---

# No classes: pure functions and factories

**Classes are forbidden in this codebase.** Don't declare them (`class Foo {}`), don't write class
expressions (`const Foo = class {}`), and don't extend anything (`extends Error`,
`extends Component`). oxlint enforces it with `max-classes-per-file: 0`; `pnpm lint` fails on any
class.

_Using_ a library's classes is fine. `new THREE.Mesh()`, `new Map()`, `new ResizeObserver()`,
`new Error()` are someone else's API. The rule is about what we write.

## Why

- **Logic stays testable.** A pure `(state, event) → state` function is tested with plain values,
  no DOM, no mocks, no setup. A class mixes that logic with listeners and `this`, so its rules can
  only be tested by driving the whole object.
- **State is visible.** It is a plain object you can log, compare and snapshot, not fields hidden
  behind methods.
- **No `this`.** Detached methods (`addEventListener('x', obj.method)`) lose `this`. Closures
  can't.

## The pattern: pure transitions + a thin factory

Split anything stateful in two:

### 1. Pure state and transitions (`lib/`)

```ts
// src/modules/game/lib/keyboard.ts
export interface KeyboardState {
  pressed: ReadonlySet<string>;
  jumpQueued: boolean;
}

export const INITIAL_KEYBOARD: KeyboardState = { pressed: new Set(), jumpQueued: false };

export function keyDown(state: KeyboardState, press: KeyPress): KeyboardState {
  if (!isGameKey(press)) {
    return state; // unchanged → the same reference
  }
  return { pressed: new Set(state.pressed).add(press.code), jumpQueued: /* … */ };
}

/** A read that also changes state returns both, as a named shape. */
export interface IntentRead {
  intent: ControlIntent;
  state: KeyboardState;
}

export function readIntent(state: KeyboardState): IntentRead;
```

Rules for transitions:

- **Never mutate the input.** Copy (`{ ...state }`, `new Set(state.pressed)`) and return the copy.
- **Return the same reference when nothing changed**, so callers and tests can tell with `toBe`.
- **Take only the fields you need** (`Pick<PointerEvent, 'pointerId' | 'button'>` or a small
  interface), not the whole DOM event, so tests pass plain objects.
- **No DOM, no three.js, no React, no `Date.now()`/`Math.random()`.** Pass time and randomness in.

### 2. A factory that does the side effects (`engine/`, `lib/` adapters…)

```ts
// src/modules/game/engine/input.ts
export interface KeyboardInput {
  read(): ControlIntent;
  dispose(): void;
}

export function createKeyboardInput(target: HTMLElement): KeyboardInput {
  let state = INITIAL_KEYBOARD; // the only mutable thing: the latest state

  const onKeyDown = (event: KeyboardEvent) => {
    if (isGameKey(event)) event.preventDefault(); // only the DOM part lives here
    state = keyDown(state, event); // every decision is the pure function's
  };

  target.addEventListener('keydown', onKeyDown);

  return {
    read() {
      const result = readIntent(state);
      state = result.state;
      return result.intent;
    },
    dispose() {
      target.removeEventListener('keydown', onKeyDown);
      state = INITIAL_KEYBOARD;
    },
  };
}
```

Rules for factories:

- **Name them `createX`**, and the returned interface `X` (`createKeyboardInput` → `KeyboardInput`,
  `createGame` → `Game`).
- **Handlers are `const` arrow functions** in the closure, so `removeEventListener` gets the same
  reference `addEventListener` did.
- **Expose functions, not getters or fields.** Reads are calls (`mouse.orbit()`,
  `mouse.dragMode()`), writes are explicit (`mouse.setOrbit(next)`). Callers can't reassign
  internals.
- **Anything that subscribes or allocates returns `dispose()`**, and `dispose()` undoes all of it.
- **Keep the factory thin.** If it has an `if` that isn't about the DOM, that decision belongs in a
  pure function.

## At most 3 parameters: past that, one object

A function takes **at most three parameters**. When it needs more, it takes one object of named
parameters, destructured in the signature. oxlint enforces it (`max-params: 3`), for every function:
exported ones, interface methods, arrow functions in a closure, and test helpers.

```ts
// A transition keeps the state it changes first; everything else is one object.
export interface StepPlayerParams {
  input: MoveInput;
  level: Colliders;
  dt: number;
}

export function stepPlayer(state: PlayerState, { input, level, dt }: StepPlayerParams): PlayerState;

// Anything else: one object.
export interface AimPointParams {
  origin: Vec3;
  direction: Vec3;
  level: Colliders;
  minDistance: number;
  targets?: readonly Box[];
}

export function aimPoint({
  origin,
  direction,
  level,
  minDistance,
  targets = [],
}: AimPointParams): Vec3;

// At the call site, every value says what it is.
player = stepPlayer(player, { input: controlled.move, level, dt: STEP });
```

- **Why:** `stepFlight(state, level, STEP, targets, lifetime)` doesn't say which number is which,
  and two numbers swapped still type-check. Named fields do, in any order, and a new optional
  parameter doesn't shift the others.
- **Defaults go in the destructuring** (`targets = []`), with the field optional in the type
  (`targets?:`). To get a default, leave the field out; never pass `undefined` to skip a place.
- **Something that is one thing stays one thing.** A point or a direction is a `Vec3`, not
  `x, y, z` (`applyImpulse(body, impulse, arm)`); a triangle's corners are one list
  (`triangle(slot, [a, b, c])`).
- **A closure's helper can shed parameters instead**: when the extra ones are the same for every
  call, make a factory that closes over them (`cornersOf(builder, facing)` returns
  `(point) => …`).
- Up to three plain parameters is still fine: `move(body, dt)`, `hear(name, at, listener)`.

## No inline object types in a signature: name the shape

A function's parameters and its return type never spell out an object type inline
(`{ a: X; b: Y }`). Every such shape is a named `interface`, declared just above the function (or
above the interface or factory whose method uses it), and the signature uses the name.

```ts
// Not this: the shapes have no name, and the return one is written out twice.
function nearestTarget({
  from,
  targets,
  blocks,
  range,
}: {
  from: Vec3;
  targets: readonly Target[];
  blocks: readonly Box[];
  range: number;
}): { id: number; aim: Vec3 } | null {
  let nearest: { id: number; aim: Vec3 } | null = null;
  // …
}

// This.
interface NearestTargetParams {
  from: Vec3;
  targets: readonly Target[];
  blocks: readonly Box[];
  range: number;
}

interface NearestTarget {
  id: number;
  aim: Vec3;
}

function nearestTarget({
  from,
  targets,
  blocks,
  range,
}: NearestTargetParams): NearestTarget | null {
  let nearest: NearestTarget | null = null;
  // …
}
```

- **Why:** the signature stays one readable line, the shape has a name callers and tests can use
  (`const params: AimPointParams = …`), and it is defined once: the body's
  `let nearest: NearestTarget | null` can't drift from what the function returns.
- **Everything function-like**: declarations, arrow functions, callbacks, a factory's inner
  helpers, test helpers, object methods, interface methods (`sync(x: { … })`) and function-typed
  fields (`onX: (x: { … }) => void`). Nested shapes count too: `readonly { … }[]`, `{ … } | null`,
  `Promise<{ … }>`, `Pick<A, 'x'> & { … }`.
- **Names**: an object of named parameters is `<FunctionName>Params` (`aimPoint` →
  `AimPointParams`); a component's props are `<Component>Props`; a return value is a noun for what
  it is (`NearestTarget`, `IntentRead`), or `<FunctionName>Result` when nothing reads better. A
  method's are prefixed with their owner (`CharacterView.sync` → `CharacterSyncParams`).
- **`interface`, not `type`**: an intersection becomes `extends`
  (`interface FooParams extends Pick<Bar, 'x'> { y: number }`); generics stay
  (`interface FooParams<T>`).
- **Reuse before inventing**: if a shape already has a name, use it; two functions taking the same
  shape share one interface.
- **Export it when the function is exported**, so callers can name it too.
- Not covered: a variable's own annotation, a generic argument (`useState<{ … }>`), `satisfies`.
  Shapes there are fine inline unless they repeat a signature's shape, which then uses its name.
- The generated shadcn files in `src/components/ui/` are left as generated.

## Common replacements

| Instead of                                | Write                                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `class Store { private x; get(); set() }` | `createStore()` returning `{ get, set }` over a closure                                                                                                                         |
| A class with only static methods          | Plain exported functions in a module                                                                                                                                            |
| `class FooError extends Error`            | A factory: `function fooError(msg, cause) { return Object.assign(new Error(msg, { cause }), { name: 'FooError' }); }`, or return a discriminated union (`{ ok: false, error }`) |
| `class Foo extends React.Component`       | A function component and hooks                                                                                                                                                  |
| Getters (`get orbit()`)                   | A function (`orbit()`)                                                                                                                                                          |
| Inheritance / `extends Base`              | Composition: pass the shared function in, or call it                                                                                                                            |
| `f(a, b, c, d, e)`                        | `f({ a, b, c, d, e })`, or `f(state, { b, c, d, e })` for a transition                                                                                                          |
| `f({ a }: { a: X }): { b: Y }`            | `interface FParams { a: X }`, `interface FResult { b: Y }`, then `f({ a }: FParams): FResult`                                                                                   |

## Tests

- Test the **pure functions** with plain values: the rules live there (see
  `lib/keyboard.test.ts`, `lib/mouse.test.ts`).
- Test the **factory** only for its wiring: real events in, `preventDefault`, cleanup on `dispose`
  (see `engine/input.test.ts`).

## Before you call it done

- `grep` your diff for `class `, `extends`, `this.`, `get `, `set `. None in new code.
- Every transition returns a new object or the same reference, never a mutated input.
- Every factory has a `dispose()` if it subscribes to anything.
- No function has more than three parameters; the ones that need more take an object.
- No parameter or return type is an inline `{ … }`: each shape is a named interface.
- `pnpm lint` passes (`max-classes-per-file: 0`, `max-params: 3`).
