# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

This project uses **pnpm** (pinned via `packageManager` in package.json).

- `pnpm dev` — start the dev server on port 3000
- `pnpm build` — production build (runs a **client** pass and a separate **SSR** pass; config/CSS
  issues often surface only in the SSR pass)
- `pnpm lint` / `pnpm lint:fix` — lint with **oxlint** (Rust-based; config in `.oxlintrc.json`, not ESLint)
- `pnpm fmt` / `pnpm fmt:check` — format with **oxfmt** (Rust-based; config in `.oxfmtrc.json`, not Prettier)
- `pnpm test:unit` — run Vitest (watch mode by default)
  - single run (CI-style): `pnpm test:unit run`
  - single file: `pnpm test:unit run src/path/to/file.test.tsx`
  - by test name: `pnpm test:unit run -t "test name"`
- `pnpm typecheck` — `tsc --noEmit`. **`vite build` transpiles but does not type-check**, so this is
  the only thing that catches type errors. Keep it green and gate CI on it.

## Architecture

Full-stack React SSR app built on **TanStack Start** (Vite-based), deployed to **Netlify**.

**Routing** is file-based via TanStack Router. Routes live in `src/routes/` (`__root.tsx` is the
root layout/document). `src/routeTree.gen.ts` is **auto-generated**: never edit it by hand; it
regenerates on dev/build.

**Data layer**: TanStack React Query is wired into the router via `routerWithQueryClient` in
`src/router.tsx`, so the `QueryClient` is available through router context
(`RouterContext.queryClient`) and SSR query hydration works automatically. `defaultPreload: 'intent'`
preloads routes on hover/focus.

**Server functions**: use `createServerFn` from `@tanstack/react-start` for server-only logic (see
`src/lib/theme.ts`). These run on the server (can read/write cookies via
`@tanstack/react-start/server`) but are callable from client components like async functions.
Validate every input with zod via `.validator(schema)`.

**Server routes**: a file like `src/routes/api.<name>.ts` is a same-origin HTTP endpoint. It is
public, so it re-parses its body against a zod schema no matter which form supposedly produced it.

**Theming** is SSR-safe and cookie-backed:

- Theme (`'light' | 'dark'`, default `'dark'`) is stored in the `_preferred-theme` cookie and read
  server-side in the `__root` route loader (`getThemeServerFn`). The cookie is **parsed, not cast**:
  it lands as the class on `<html>`.
- It's applied as a class on `<html>` during SSR (no flash-of-wrong-theme) and exposed via
  `ThemeProvider` / `useTheme` (`src/components/providers/ThemeProvider.tsx`).
- Changing the theme goes through `useCommitPreference` (`setThemeServerFn` then `router.invalidate()`
  to re-run loaders). There is no client-side theme state to keep in sync. Any new cookie-backed
  preference should follow the same pattern: a validated server fn pair in `src/lib/`, read in the
  root loader, exposed by a provider.

**Contexts** are created with `createStableContext` (`src/lib/createStableContext.ts`), not bare
`createContext`, so a provider survives Vite HMR without consumers reading `null`.

## Project layout

```
src/
  routes/                 # file-based routes (+ api.*.ts server routes)
  components/
    ui/                   # shadcn/ui generated components (don't hand-edit unless necessary)
    core/                 # app chrome: Shell, Header, ToggleTheme
    providers/            # context providers (ThemeProvider, …)
  hooks/                  # cross-cutting hooks (useCommitPreference, useMediaQuery)
  lib/                    # utilities, server fns (theme.ts, utils.ts)
  modules/<module>/       # feature modules
    components/           # the module's components
    hooks/                # the module's hooks (React Query keys live in <module>Keys.ts)
    lib/                  # pure logic, unit-tested
    infra/                # schemas, types, transport for the module
```

Feature code goes into a module, not into `components/` or `hooks/` at the top level. Keep pure
logic in `lib/` so it can be tested without rendering.

Files must not be named `*.client.ts`: TanStack Start reserves that pattern for client-only modules
and its import protection refuses them in the server environment, breaking SSR.

## Styling & UI

- **Tailwind CSS v4** via the `@tailwindcss/vite` plugin (configured in `vite.config.mts`). There is
  no `tailwind.config.js` and **no PostCSS config**: do not reintroduce
  `@tailwindcss/postcss`/`postcss.config.*` (it breaks the SSR build). All Tailwind setup lives in
  `src/styles.css` (`@import 'tailwindcss'`, `@theme`, CSS-variable design tokens for light/dark).
- New design tokens go in `src/styles.css`: define the variable in both `:root` and `.dark`, then map
  it under `@theme inline` (`--color-<name>: var(--<name>)`) so it becomes a Tailwind utility. Use
  tokens (`bg-background`, `text-muted-foreground`), not raw palette colors.
- **shadcn/ui** is configured (`components.json`, style `base-vega`, base color `mist`, lucide
  icons). Add components with `pnpm dlx shadcn@latest add <name>`; they go to `@/components/ui`. Use
  the `cn` helper from `@/lib/utils` for class merging.
- `base-vega` is built on **Base UI**, not Radix: compose with the `render` prop
  (`<DropdownMenuTrigger render={<Button />} />`), not `asChild`.
- Font: Inter Variable (`@fontsource-variable/inter`), set as `--font-sans`.
- oxfmt auto-sorts imports and Tailwind classes (incl. in `clsx`/`cn`), so let the formatter own
  ordering.

## Forms (react-hook-form + zod, never hand-rolled state)

Every form uses **React Hook Form** with a **Zod** resolver (`@hookform/resolvers/zod`). No
`useState` per field, no hand-written `isValid` booleans: validation is a schema, and the schema is
the only definition of what a valid input is.

The schema lives in the module's `infra/<module>.schema.ts`, **not** in the component, because when
a server route accepts the data it has two consumers that must not disagree:

```
src/modules/<module>/infra/<module>.schema.ts   # zod schemas: one definition
src/routes/api.<...>.ts                          # the server route parses the SAME schema
src/modules/<module>/components/<X>Form.tsx      # the form validates with it
```

- Keep a **wire schema** (what the server accepts) separate from a **form schema** (the strings a
  human types), and add a test that the form's output parses against the wire schema.
- If the form schema is a factory (e.g. for translated messages), memoise it (`useMemo`), or RHF
  gets a new resolver every render.
- Model numeric inputs as `string → number` (`z.string().transform(Number).refine(...)`) rather than
  `z.coerce.number()`: an `<input>` yields a string, and coercion quietly turns `''` into `0`.

There is no shadcn `form` component in this style. Use the **`field`** primitives instead:
`Field` / `FieldLabel` / `FieldDescription` / `FieldError`, which already take RHF's error shape:
`<FieldError errors={[errors.name]} />`.

## Testing

- Vitest + jsdom + Testing Library; setup in `config/vitest/setup.ts` (jest-dom matchers, cleanup,
  and a fix for Node's own `localStorage` shadowing jsdom's).
- Tests live next to the code: `Foo.tsx` → `Foo.test.tsx`.
- Test behaviour through the DOM (`@testing-library/user-event`), not implementation details.

## Skills

Vendored agent skills live in `.agents/skills/` and are symlinked into `.claude/skills/`; versions
are pinned in `skills-lock.json`:

- `vercel-react-best-practices`: React performance and patterns
- `vercel-composition-patterns`: component composition / API design
- `vercel-react-view-transitions`: View Transition API in React
- `web-design-guidelines`: UI / accessibility review
- `writing-guidelines`: UI copy and prose

`.agents/` is excluded from oxlint and oxfmt.

## Conventions

- Path alias `@/*` → `src/*` (resolved via Vite's `resolve.tsconfigPaths`).
- Vite plugin order in `vite.config.mts` matters: `tailwindcss()` → `tanstackStart()` → `netlify()`
  → `viteReact()` (React's plugin must come **after** the Start plugin).
- TypeScript runs with `strictNullChecks` (not full `strict`); module resolution is `Bundler`.
- Generated files (`src/routeTree.gen.ts`) are excluded from oxlint and oxfmt via `ignorePatterns`
  in `.oxlintrc.json` / `.oxfmtrc.json`.
