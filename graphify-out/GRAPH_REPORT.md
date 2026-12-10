# Graph Report - videogame  (2026-12-11)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1415 nodes · 3445 edges · 52 communities (49 shown, 3 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `699d265d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51

## God Nodes (most connected - your core abstractions)
1. `cn()` - 128 edges
2. `rules` - 107 edges
3. `createGame()` - 74 edges
4. `Vec3` - 58 edges
5. `vitest` - 44 edges
6. `react` - 37 edges
7. `Button()` - 25 edges
8. `GameView()` - 21 edges
9. `think()` - 21 edges
10. `createMouseLook()` - 20 edges

## Surprising Connections (you probably didn't know these)
- `Motion` --references--> `Vec3`  [EXTRACTED]
  src/modules/game/engine/character.ts → src/modules/game/lib/level.ts
- `DropdownMenuCheckboxItem()` --calls--> `cn()`  [EXTRACTED]
  src/components/ui/dropdown-menu.tsx → src/lib/utils.ts
- `DropdownMenuRadioItem()` --calls--> `cn()`  [EXTRACTED]
  src/components/ui/dropdown-menu.tsx → src/lib/utils.ts
- `DropdownMenuShortcut()` --calls--> `cn()`  [EXTRACTED]
  src/components/ui/dropdown-menu.tsx → src/lib/utils.ts
- `DropdownMenuSubTrigger()` --calls--> `cn()`  [EXTRACTED]
  src/components/ui/dropdown-menu.tsx → src/lib/utils.ts

## Import Cycles
- None detected.

## Communities (52 total, 3 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.02
Nodes (107): rules, constructor-super, for-direction, max-classes-per-file, max-params, no-async-promise-executor, no-caller, no-class-assign (+99 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (52): @base-ui/react, class-variance-authority, Badge(), badgeVariants, ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants (+44 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (50): createMouseLook(), cursorFrom(), isFocused(), onBlur(), onCancel(), onLeave(), onPointerDown(), onPointerMove() (+42 more)

### Community 3 - "Community 3"
Cohesion: 0.06
Nodes (44): @tanstack/react-query@^5.101.4, @tanstack/react-router-with-query@^1.130.17, @tanstack/react-query, @tanstack/react-router, @tanstack/react-router-with-query, NotFound(), ThemeContext, ThemeContextVal (+36 more)

### Community 4 - "Community 4"
Cohesion: 0.06
Nodes (26): createSoundPlayer(), start(), startLoop(), stopLoop(), FILES, LOOP, SILENT, SoundPlayer (+18 more)

### Community 5 - "Community 5"
Cohesion: 0.09
Nodes (31): react, ButtonProps, ToggleTheme(), Button(), buttonVariants, Dialog(), DialogContent(), DialogDescription() (+23 more)

### Community 6 - "Community 6"
Cohesion: 0.07
Nodes (40): @tanstack/react-start@^1.168.48, devDependencies, firebase-tools@^15.38.1, jsdom@^30.0.1, oxfmt@^0.64.0, oxlint@^1.79.0, oxlint-tsgolint@^7.0.2001, tailwind-merge@^3.4.0 (+32 more)

### Community 7 - "Community 7"
Cohesion: 0.12
Nodes (36): makeCut(), bodiesAfterCut(), cutCube(), height(), Beam, beamSwing(), castBeam(), cutOf() (+28 more)

### Community 8 - "Community 8"
Cohesion: 0.14
Nodes (38): aheadInLine(), alert(), alliesOf(), calmDown(), chestOf(), enemyBox(), enemyTargets(), eyeOf() (+30 more)

### Community 9 - "Community 9"
Cohesion: 0.09
Nodes (27): FieldLabel(), SelectContent(), SelectGroup(), SelectItem(), SelectLabel(), SelectScrollDownButton(), SelectScrollUpButton(), SelectSeparator() (+19 more)

### Community 10 - "Community 10"
Cohesion: 0.09
Nodes (23): renderSidebar(), GameViewProps, TuningPanelProps, Game, groupSchema(), parseSavedTuning(), group(), settingSchema() (+15 more)

### Community 11 - "Community 11"
Cohesion: 0.07
Nodes (20): volumeOf(), Builder, closeCut(), createBuilder(), renormalise(), inside(), measureGeometry(), Outline (+12 more)

### Community 12 - "Community 12"
Cohesion: 0.13
Nodes (24): lucide-react, DropdownMenu(), DropdownMenuCheckboxItem(), DropdownMenuContent(), DropdownMenuGroup(), DropdownMenuItem(), DropdownMenuLabel(), DropdownMenuRadioItem() (+16 more)

### Community 13 - "Community 13"
Cohesion: 0.10
Nodes (27): camera, MODEL, oneEnemy(), boltLifetime(), createEnemies(), createEnemyWorld(), Enemy, ENEMY_TUNING (+19 more)

### Community 14 - "Community 14"
Cohesion: 0.08
Nodes (25): CUT_FACE, Entry, FragmentView, PiecePart, shapeOf(), SlicedSolid, sliceSolid(), SolidPiece (+17 more)

### Community 15 - "Community 15"
Cohesion: 0.12
Nodes (21): createKeyboardInput(), onKeyDown(), onKeyUp(), KeyboardInput, ControlIntent, BOUND_CODES, INITIAL_KEYBOARD, isGameKey() (+13 more)

### Community 16 - "Community 16"
Cohesion: 0.12
Nodes (27): centerOf(), createDrones(), DRONE_ROUTES, DRONE_TUNING, DroneOwner, DroneRoute, droneShotLifetime(), grow() (+19 more)

### Community 17 - "Community 17"
Cohesion: 0.12
Nodes (30): applyImpulse(), Body, closing(), Contact, createFragment(), easeOut(), FACES, FragmentShape (+22 more)

### Community 18 - "Community 18"
Cohesion: 0.18
Nodes (24): isWalkable(), lineWalkable(), clearLine(), rayEntersBox(), bodyPoints(), canFireFrom(), distanceToBox(), distanceToLine() (+16 more)

### Community 19 - "Community 19"
Cohesion: 0.13
Nodes (21): BOLT, DRONE_SHOT, ShotStyle, ShotView, TRACER, createWorld(), Flight, INITIAL_SHOOTING (+13 more)

### Community 20 - "Community 20"
Cohesion: 0.10
Nodes (15): three@^0.187.0, three, Animator, FittedModel, BAR, EnemyMesh, EYE_COLORS, Figure (+7 more)

### Community 21 - "Community 21"
Cohesion: 0.15
Nodes (20): CLIP_NAMES, ease(), looping(), GaitTuning, GROUND_PARTS, GroundPart, inPlace(), Motion (+12 more)

### Community 22 - "Community 22"
Cohesion: 0.11
Nodes (16): EnemyView, Sliceable, BeamHit, BeamSolid, BeamStyle, contactOf(), createLaserBeam(), moveSparks() (+8 more)

### Community 23 - "Community 23"
Cohesion: 0.16
Nodes (18): sonner@^2.0.8, sonner, ada, firebase, renderMenu(), AuthApi, AuthContext, AuthContextVal (+10 more)

### Community 24 - "Community 24"
Cohesion: 0.13
Nodes (17): setCharacterOpacity(), placeCamera(), createDroneView(), create(), draw(), DroneMesh, DroneView, LIGHT_COLORS (+9 more)

### Community 25 - "Community 25"
Cohesion: 0.12
Nodes (18): ENEMY, EnemyWorld, Block, block(), Box, COVER, cover(), EnemySpawn (+10 more)

### Community 26 - "Community 26"
Cohesion: 0.09
Nodes (22): augmentsExtendsReplacesDocs, exemptDestructuredRootsFromChecks, ignoreInternal, ignorePrivate, ignoreReplacesDocs, implementsReplacesDocs, overrideReplacesDocs, tagNamePreference (+14 more)

### Community 27 - "Community 27"
Cohesion: 0.19
Nodes (17): Field(), FieldContent(), FieldDescription(), FieldError(), FieldGroup(), FieldLegend(), FieldSet(), FieldTitle() (+9 more)

### Community 28 - "Community 28"
Cohesion: 0.13
Nodes (16): BODY, cutUp(), robot(), vec(), addFragments(), burnFragment(), Fragments, NO_FRAGMENTS (+8 more)

### Community 29 - "Community 29"
Cohesion: 0.10
Nodes (20): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+12 more)

### Community 30 - "Community 30"
Cohesion: 0.14
Nodes (15): Cell, cellOf(), centerOf(), createNavGrid(), findPath(), isOpen(), nearestOpen(), NEIGHBOURS (+7 more)

### Community 31 - "Community 31"
Cohesion: 0.10
Nodes (20): dependencies, @base-ui/react@^1.7.0, class-variance-authority@^0.7.1, clsx@^2.1.1, @fontsource-variable/inter@^5.3.0, @hookform/resolvers@^5.9.1, lucide-react@^1.33.0, react@^19.2.8 (+12 more)

### Community 32 - "Community 32"
Cohesion: 0.24
Nodes (14): above(), below(), createFilter(), cut(), droneLevel(), fadeOut(), glide(), hum() (+6 more)

### Community 33 - "Community 33"
Cohesion: 0.23
Nodes (10): ResizeHandle(), move(), resize(), step(), ResizeHandleProps, EDITOR_WIDTH_STORAGE_KEY, loadEditorWidth(), saveEditorWidth() (+2 more)

### Community 34 - "Community 34"
Cohesion: 0.20
Nodes (13): firebase@^13.5.0, firebase, FirebaseConfigResult, firebaseEnvSchema, getFirebaseApp(), getFirebaseAuth(), readFirebaseConfig(), required (+5 more)

### Community 35 - "Community 35"
Cohesion: 0.23
Nodes (13): Header(), HeaderProps, navLinks, Shell(), NavigationMenu(), NavigationMenuContent(), NavigationMenuIndicator(), NavigationMenuItem() (+5 more)

### Community 36 - "Community 36"
Cohesion: 0.20
Nodes (10): cloneBody(), createAnimator(), createEnemyView(), create(), createBar(), createFigure(), createRobot(), draw() (+2 more)

### Community 37 - "Community 37"
Cohesion: 0.19
Nodes (11): setCharacterCondition(), createGame(), aimLaser(), aimShot(), cursorRay(), droneOwner(), meetBeam(), motionOf() (+3 more)

### Community 38 - "Community 38"
Cohesion: 0.16
Nodes (11): @testing-library/jest-dom@^7.0.1, @testing-library/react@^16.3.2, @testing-library/user-event@^14.6.5, vitest@^4.1.11, @testing-library/jest-dom, @testing-library/react, @testing-library/user-event, vitest (+3 more)

### Community 39 - "Community 39"
Cohesion: 0.13
Nodes (14): experimentalSortImports, newlinesBetween, experimentalTailwindcss, attributes, functions, preserveWhitespace, stylesheet, ignorePatterns (+6 more)

### Community 40 - "Community 40"
Cohesion: 0.25
Nodes (11): HudState, INITIAL_HUD, reportHealth(), damage(), FRESH_VITALS, isAlive(), stepVitals(), exposed (+3 more)

### Community 41 - "Community 41"
Cohesion: 0.18
Nodes (5): createCharacterView(), createStandIn(), disposeObject(), loadModel(), createModelPreview()

### Community 42 - "Community 42"
Cohesion: 0.25
Nodes (12): CHARACTER_TUNING, clamp(), createPlayerState(), jumped(), MoveInput, MOVEMENT, PLAYER_SIZE, PlayerState (+4 more)

### Community 43 - "Community 43"
Cohesion: 0.18
Nodes (11): scripts, build, deploy:hosting, dev, fmt, fmt:check, lint, lint:fix (+3 more)

### Community 44 - "Community 44"
Cohesion: 0.33
Nodes (6): cuttable(), createFragmentView(), place(), remove(), clamp(), fadeOf()

### Community 45 - "Community 45"
Cohesion: 0.20
Nodes (9): compilerOptions, jsx, module, moduleResolution, paths, resolveJsonModule, skipLibCheck, strictNullChecks (+1 more)

### Community 46 - "Community 46"
Cohesion: 0.31
Nodes (6): fitModel(), named(), groundJump(), reverseClip(), liftingModel(), skinnedModel()

### Community 47 - "Community 47"
Cohesion: 0.25
Nodes (7): categories, env, builtin, globals, ignorePatterns, plugins, $schema

### Community 49 - "Community 49"
Cohesion: 0.80
Nodes (3): createShotView(), removeImpact(), removeTracer()

## Knowledge Gaps
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `Community 38` to `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 9`, `Community 10`, `Community 11`, `Community 13`, `Community 15`, `Community 16`, `Community 18`, `Community 19`, `Community 20`, `Community 21`, `Community 22`, `Community 23`, `Community 24`, `Community 25`, `Community 28`, `Community 30`, `Community 33`, `Community 34`, `Community 40`, `Community 42`, `Community 46`?**
  _High betweenness centrality (0.155) - this node is a cross-community bridge._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.018691588785046728 - nodes in this community are weakly interconnected._
- **Why does `cn()` connect `Community 1` to `Community 35`, `Community 5`, `Community 9`, `Community 12`, `Community 27`?**
  _High betweenness centrality (0.095) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.0593607305936073 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Community 5` to `Community 1`, `Community 33`, `Community 3`, `Community 35`, `Community 6`, `Community 9`, `Community 12`, `Community 23`, `Community 27`, `Community 31`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.06533646322378717 - nodes in this community are weakly interconnected._
- **Should `Community 3` be split into smaller, more focused modules?**
  _Cohesion score 0.06140350877192982 - nodes in this community are weakly interconnected._