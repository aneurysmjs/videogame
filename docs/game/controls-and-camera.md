# Input, controls, camera, shooting

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Input** is read from the game's own focusable element, not `window`, so keys only move the
  character while the game has focus. Bindings use `KeyboardEvent.code` (physical keys:
  WASD stays put on AZERTY). Jump presses are queued until a physics step consumes them, and
  `physics.ts` adds a jump buffer and coyote time.
- **Controls are third-person shooter style: the crosshair in the middle of the view is the
  aim.** A click on the game locks the pointer to it (see Camera); the mouse then turns the
  camera and tilts it, and ←/→ turn it too. She walks relative to the camera: W forward, S back
  (slower), A/D sideways (↑/↓ as W/S). She walks at her `walkSpeed` (3 m/s), and runs at her
  `speed` (6) while Shift is held (either; `isRunning` in `lib/keyboard.ts`, `GameInput.run`,
  read every step, since 2026-12-20: before, she always ran). Her model plays its walk under
  `runFrom` (3.5) and its run from it, so keep `walkSpeed` under it. 1, 2, 3 and 4 put the weapons of her loadout in her
  hand, in its order (`weapon1` to `weapon4`, `readWeaponKey`; as shipped her gun, her launcher,
  her grenade launcher and her laser; see Weapons, "Her loadout", Rocket launcher, Grenade
  launcher, Laser), once the one in her hands has gone away and it has come up, each at its own speed
  (see Weapons, "Switching her weapons"): nothing fires until then. A key she carries nothing on
  does nothing. Q takes up her other weapon (`swap`, `readSwapKey`, `GameInput.swap`; since
  phase 3 of the loadout): with two, the one not in her hand; with more, the one she had before
  (`otherKey`); before her first switch, key 2; with one, nothing. It goes through the same switch
  (see Weapons, "The game plays her loadout"). A number key and Q pressed before one step: the
  later is the one read; each is once a press (a held key's repeat picks nothing again). The wheel
  switches nothing. F sets off every armed charge she has planted, whatever is in
  her hand (`detonate`, `readDetonateKey`, once a press; see The C4 in
  [grenades-and-explosions.md](grenades-and-explosions.md)); with none planted it does nothing. The right button, held,
  looks through the scope of the weapon in her hand, if it has one (the PTR41 and her assault
  rifle; see Camera, "Through a scope"), and opens no menu over the game. R reloads the
  weapon in her hand, if it has a magazine that is not full and rounds to fill it from (a
  magazine with a `reserve` reloads only while spare rounds are left: see Weapons;
  `readReloadKey`, once a press, key
  repeat ignored; with Cmd or Ctrl it is the browser's). G marks a glitch the player saw, in an
  online match only (`readMarkKey`, once a press, key repeat ignored): the page's next report
  tells the game server's log, and "Marked" shows in the corner for a second (see
  [online-matches.md](../online-matches.md)); a game on its own reads nothing from it. E is not
  the game's. **The keys are in Help** (`HelpMenu`, a panel over the paused game, opened by the
  toolbar's Help and the pause menu's: see [step.md](step.md)'s "Pause menu"), not on the game:
  over it, the corner keeps only Click to play while the mouse is free. Its list
  (`ControlsList`, a term for each key and its meaning) gives the keys of the loadout the game
  plays (its `slots`, `weaponSlots`): one number key a weapon, Q with two or more, and the
  salvo's, the throw's, the plant's with F's, the charge's, the scope's (Right click) and the laser's rows on the keys of the
  weapons that have them, none for one she does not carry. The workbench's Arena still shows the list on the game, with Click to
  play (`ControlsHint`).
  - **She faces what the crosshair is on, walking or standing**: turn the camera and she turns
    with it. Each step, the step takes the point under the crosshair (`aimPoint` along the aim
    ray through the middle of the view: an enemy where it stood, else a block or the floor) and
    turns her to it over the floor (`headingToward`), so she faces where her shots and the beam
    go, before and while she fires. A point almost under her (`CONTROLS.nearestPoint`) turns her
    nowhere; nor does anything while she is down. The rules set her facing at once; the view
    turns the model to it in about a tenth of a second.
  - **Stepping sideways slides her feet**: her model has no clips for it, so A/D play the walk
    or the run (`gaitOf`) while she moves to the side. Sidestep clips (a file each in
    `animations/`) and a part for them in `gaitOf` would fix it.
  - `applyControls` (`lib/controls.ts`) turns intent, the camera and that heading (`pointing`)
    into the new camera yaw, heading and a world-space `MoveInput`; the physics stays in world
    space and knows nothing about cameras. `game.test.ts` (her heading) fails with her turning
    only as she walks, as she used to, or toward the floor behind an enemy the crosshair is on.
- **Camera** is a third-person orbit around the player, over her right shoulder, aimed with a
  locked pointer as in any third-person shooter (`createMouseLook`, rules in `lib/mouse.ts`):
  - **A click on the game locks the pointer to it** (the Pointer Lock API): the cursor goes, a
    crosshair (`components/Crosshair.tsx`) marks the middle of the view, and the mouse turns
    and tilts the camera however far it moves. That click does not fire. Escape lets go (the
    browser's own rule; the page may not get that Escape at all), and so does another window;
    the mouse then does nothing to the game. `GameEvents.onPointerLock` tells the page, and
    `Game.play()` locks it from a button (Click to play, Resume). In the game, letting go opens
    the pause menu, unless the admin's editor is open (they let go of the mouse to use it); in
    the workbench's tabs it pauses nothing, and Escape on the game with the mouse free pauses.
    While it is locked, `MouseHint` says Escape frees it (in the game, in place of the toolbar,
    which can't be clicked then). A new game stands still until the mouse is first taken: until
    then she cannot aim, and enemies shot her where she stood.
  - **How it is set up is content, not constants** (`content/camera.json`, a `CameraDefinition`:
    `notes` and `settings`, a `CameraSettings`, `lib/camera.ts`): thirteen numbers, angles in
    degrees and trails in seconds, as a person sets them. `CAMERA_FIELDS` has a row for each;
    the content's schema (`cameraSettingsSchema`) and the workbench's Camera tab's sliders are
    both built from it. The rules take what they need of it as an argument
    (`initialMouse(camera)`, `pointerMove(state, movement, camera)`,
    `droneOpacity(distance, fade)`), and `createGame` reads `content.camera.settings`.
    `cameraProblems` (part of `contentProblems`) says what a row cannot: the normal view's tilt
    is between how far up and down the mouse tilts it, and a drone fades from further off than
    where it is hidden. **Change the camera in the Camera tab** (see The workbench), or in the
    file: never by a constant in the engine.
  - **Close behind her and above** (`distance` 3.2, `tilt` 25°, `fieldOfView` 60°). It orbits,
    and looks at, **the top of her head** (`lookHeight` 1.75), not her middle: she stands in
    the lower half of the view, some two fifths of it tall, and what she aims at is seen over
    her head at every tilt. A camera this near aimed at her chest hides whoever stands in front
    of her behind her own back. `lookHeight` is never above her collider (its row's `max`), so
    the point it looks at is never inside a block.
  - **Over her right shoulder** (`shoulder` 0.6 m): the point it orbits and looks at is moved
    to her right as the camera faces, so she stands left of the middle of the view and the
    crosshair is clear of her. Beside a block on her right that point comes in toward her head
    (`clearShoulder`: down to 0, unlike the camera's own distance), easing back out as
    `approachDistance` does.
  - **There is no zoom on the wheel: it does nothing.** The camera stays at `distance`, and only
    a block in its way, or a scope coming up (below), brings it nearer. Its row starts where a camera would fade her
    (`CAMERA_COLLISION.fadeStart`), so no setting hides her. The game's element still takes
    the wheel (`preventDefault` in `createMouseLook`), so it does not scroll the page under the
    game instead, nor zoom it with Ctrl or a pinch; `mouseLook.test.ts` holds the orbit still
    through wheel events, and fails with a zoom put back. Never add a wheel zoom back without
    being asked: it was taken out on purpose. A weapon's scope zooms on the right button held,
    and only while it is.
  - **It follows her closely along the floor and slowly up and down** (`trail` 0.06 s,
    `trailUp` 0.2 s; `catchUp`): she is `speed × trail` ahead of the point it looks at, about a
    third of a metre at a run (with a long trail she ran off toward the edge of the view), and
    a jump is seen as her leaving the floor, not as the world dropping.
  - **A game running takes new settings** (`Game.setCamera`: it sits at their distance, facing
    and tilted as it was, `retuneMouse`), and is put at a view to show one (`Game.lookFrom`, a
    `CameraView`: a tilt and a distance, kept until the mouse tilts it). Both are for the
    workbench's Camera tab; the game itself never calls them.
  - **The mouse turns and tilts it at `mouseSpeed`** (degrees for 100 pixels, 17): right turns
    right, up looks up, and the movement adds up, between `tiltAtTop` and `tiltAtBottom` (60°,
    at the floor). **She can look up**: `tiltAtTop` is −50°, below her head (`ORBIT_LIMITS`
    allow −71°), so the camera drops behind her and looks up, and she aims at what is above
    her; the floor brings it in (below). With `tiltAtTop` at 3° the crosshair never rose above
    the horizon. The weapon in her hand scales it (its `aim.speed`, `aimingAt`: her rocket
    launcher 0.8, her grenade launcher 0.9, the others 1; `MouseLook.setAimSpeed`, set from
    `aimSpeedOf` after each step; the mouse only, and not online; see Weapons, "How her weapons
    handle"). Each event's movement is capped (`MOUSE.maxMovement`) against
    browser glitches. Before the lock, with a free cursor, the tilt followed where the cursor
    was and the edges kept turning, because a free cursor is boxed in; a locked one is not, so
    neither has a place under the lock.
  - Nothing moves while the pointer is not locked: movement and buttons are fed in only while
    it is, and both are let go of when the lock is lost or the game loses focus.
  - **Mouse buttons never move the camera**, and neither does the wheel. The left button
    shoots, the right one looks through a scope (so the game's element shows no context menu);
    a scope's move turns the camera, only to keep the crosshair on what it was on (below).
  - **The camera never passes through blocks nor the floor** (`lib/cameraCollision.ts`): a ray
    from the point it turns about toward the camera stops it in front of the first block, and
    looking up no lower than `floorClearance` over the floor, pulling in at once and easing back
    out. Backed against a wall it comes right up behind the head, and the character
    fades out (`characterOpacity`) rather than filling the screen.
  - **A drone between the camera and her fades out** (`droneOpacity`, `lib/camera.ts`: solid
    from `droneFadeStart`, 3 units off, gone at `droneFadeEnd`, 1.6). The camera sits among the
    drones' routes, so one is always passing the lens, as large on screen as she is; those
    beside and ahead of her are far enough to stay solid.
  - **A grenade bursting near her shakes the view, never the aim** (`lib/shake.ts`; phase 4 of
    the grenade launcher's spec). The step says `exploded`; `createGame` tells the camera the
    frame is drawn from (`createDrawnCamera`, `engine/drawnCamera.ts`), which adds to how shaken
    the view is (`jolt`: all of a blast felt within its radius, less to nothing at `SHAKE.reach`, 3,
    radii off), which dies away in `SHAKE.settles` (0.5 s) of real time, as the camera goes. The
    view turns by the camera's `shake` (1.5°) at most, times that squared, along a smooth noise
    (`shakeTurn`): pitch, yaw and a little roll, never a move, which could take it into a block
    its collision kept it out of. **Only what is drawn turns**: the frame is rendered from a
    second camera (`seen`), copied from the camera each frame and turned; the aim ray, the views
    and the camera's own rules read the camera. Measured in a browser: the drawn view shook up
    to 0.89° for 0.45 s while the aim camera moved 0.000002° (float noise). Every blast shakes it,
    a rocket's too since 2026-12-20 (before, only the grenades' did).
  - **A weapon's recoil tips the view up, never the aim** (`viewKickOf`, `lib/recoil.ts`; see
    Grenade launcher): `playerFired` carries the weapon's `recoil`, and `seen` is tipped up by
    its `view` (1.5° for the grenade launcher), easing back over its `settle` (0.25 s) of real
    time, on top of any shake. Measured in a browser: the drawn view tipped up 1.31° in the
    first frame after a grenade left, and was level again 263 ms later, with the game at a
    tenth of its speed (it goes by real time). Her rocket launcher has one too since phase 9
    of the weapon spec (the view 1°, back in 0.4 s).
  - **A weapon's handling turns the view with where its next shot goes** (`aimTurnOf`,
    `aimTurnAt`; see Weapons, "How her weapons handle"): the drawn view is turned up and aside
    by what her assault rifle's firing has thrown her aim off, in game time, between the last
    two steps, so the crosshair stays on where its next shot goes; it comes back as she stops
    firing. The aim camera is not moved. The crosshair's ticks open to the spread
    (`GameEvents.onSpread`, in pixels, read by `Crosshair` through a `createLatest` store).
  - **Through a scope** (`lib/scope.ts`, `engine/scope.ts`; the owner's request of 2026-12-24,
    from a picture: a round scope, its thick dark eyepiece, the view inside it magnified, the
    world round it as it was, a red dot, the rear of the gun under it). The right button held
    (`MouseState.scope`, `MouseLook.scoping`; let go of as the trigger is, on the lock lost and
    blur) with a weapon that has a `scope` (`ScopeTuning`: `zoom`, `time`; the PTR41 3.5× in
    0.25 s, her assault rifle 2× in 0.18 s; see Weapons, "Looking through a scope") brings it up
    over its `time`, and letting go puts it down as fast:
    - **First person**: the camera comes in from behind her to her eye (`sightPlace`: its
      distance to none, the point it turns about from over her shoulder to over the weapon in her
      hand, `SCOPE.eyeBelow`, 0.12 m, under `lookHeight`, and no trail), so her model fades out as
      it does with the camera up close (`characterOpacity`). A black eyepiece and the rear of the
      weapon, in its `look`'s colours, rise from under the view (`createScopeView`, drawn over the
      frame in a scene of their own); then the lens shows (`lensAt`, from `SCOPE.lensFrom`, 0.55,
      of the way up), a disc `SCOPE.lens` (0.24) of the view's height in radius round the
      crosshair, zooming in to the weapon's `zoom` (`zoomAt`). Round it, the world as it was.
    - **The lens is the scene drawn again** (`lensFieldOfView`), into a square render target
      (sRGB, 4 samples, the lens's pixels at most 2,048 a side), by a camera where the drawn one
      is, its field of view narrowed by the zoom (`zoomedFieldOfView`), the shadows of the frame
      reused (`shadowMap.autoUpdate` off for it). Its disc is a shader, written as nodes
      (`lensColour`; phase 2 of the rendering plan, `engine/nodes.ts`): the picture, taken where
      each pixel falls on the screen, its edge a little coloured, a cool tint, and a shadow that
      slides opposite the way she turns and settles back, the eyepiece swaying with it. A frame
      gives it the picture, the middle of the screen and the lens's radius in the screen's own
      pixels, the shadow's slide and how much of the lens shows. All of it is made once, with
      the game, and nothing is allocated a frame; while the scope is down only the frame is
      drawn, and the lens's pass waits for the lens to show. `renderer.info` is reset once a
      frame (`autoReset` off), so the admin's readout counts both passes.
    - **The scope's programs are made with the game's first frame** (`renderer.compile`, once,
      after that frame is drawn): the lens's, the eyepiece's and the weapon's rear's. three.js
      writes the lens's shader from its nodes, in JavaScript, the first time its program is
      asked for, and on the first frame through a scope that was felt: its draw took 7.5 to
      10.9 ms where the lens with a shader of its own took 4.9 to 7.8. Made at the start, the
      three frames a scope's parts were first drawn on are shorter than they were
      ([docs/workbench.md](../workbench.md)'s "Phase 2 held against it"). three.js's new
      renderer (the admin's to try, [docs/game/content.md](content.md)'s "Which renderer draws
      is a choice") has no `compile` that returns with the work done, and keeps what a draw
      made only while something is drawn with it: there the zoomed view is drawn once into
      its square and the scope's own scene once over the frame, smaller than a pixel
      (`Drawer.compile` says it cannot, so `createScopeView` draws), and the scope's scene is
      what holds it. The lens's square is the drawer's to make (`Drawer.lensTarget`), and the
      lens's second draw of the world leaves the shadows as the frame drew them
      (`Drawer.drawAgain`).
    - **Under the picture's tone curve the lens is drawn as the canvas is** (`lensTarget`; phase 1
      of the rendering plan, see [docs/game/content.md](content.md)'s "The look of the
      picture"). three.js lays the curve on what is drawn to the canvas alone, so a view drawn
      into a target would be the one part of the picture left without it, and through the scope
      a blast would clip as before. Under a curve the lens's target is marked as a display
      (`isXRRenderTarget`, the one kind of target three.js draws as it draws the canvas) and
      keeps its bytes as they are (`internalFormat` `RGBA8`): the scene goes into it through the
      curve and into the screen's colour space, by the very programs the frame is drawn with, so
      the lens costs no second set of them (29 programs at the most in the benchmark, from 41).
      The lens's shader turns the picture back to light (`encoded`), since its own output is
      encoded once more as it is drawn. With no curve the target is as it always was. It is
      made again when a look brings a curve or takes it away, and the old one released.
    - **What the crosshair is on stays under it**, going in and coming out: the eye is to the
      side of and under the point the camera turned about over her shoulder, so a move straight
      there would put a point some 0.4 m to the side of it under the middle. As the scope starts
      to move, the point under the crosshair (`crosshairPoint`: an enemy, a block or the floor)
      and the turn from where the camera is going (`sightPivot`, `turnToward`) are taken, and the
      camera turns by it as it moves (`moveProgress`, `MouseLook.setOrbit`, held between its
      tilts by `tiltWithin`).
    - **The mouse is slowed by the zoom** (`scopedAimSpeed`: over the weapon's own `aim.speed`),
      so it moves what is in the lens as far over the screen as it moved the view before.
    - **The crosshair is a red dot** in the lens's middle (`GameEvents.onScoped`, once the lens is
      half shown: `Crosshair`'s `ScopeDot`). The PTR41's circle round it and its charge on its
      border are drawn at the zoom (the HUD's field of view is the zoomed one, so its 36 px are
      127), and the spread with it.
    - **Only seen** (the owner's call): her shots, their spread, how she moves and the aim ray
      (through the middle of the view, the lens's middle) are as without it; the rules give only
      which scope she may look through (`scopeOf`: the weapon in her hand's, none in a switch or
      while she is down, kept through a reload), and nothing of it is in the state, so a game
      replays the same and online matches are untouched (no scope there).
    - **Seen in a browser** (the arena, enemies frozen, 1280 × 800): the PTR41's circle went from
      36.5 to 127 px and filled red inside the lens as it charged, and its shot downed the enemy
      under the dot; the enemy under the crosshair over her shoulder was under the dot in the
      lens. 63 to 67 draw calls a frame over her shoulder, 75 to 82 through the scope; 2 to 3 ms
      of work a frame either way.
- **Shooting** (`lib/shooting.ts`): the left button is a trigger (`held` + a `pressed` edge,
  `lib/mouse.ts`), read once per physics step. Shots aim at the crosshair: a camera ray through
  the middle of the view finds the first block or the floor beyond the character (`aimPoint`), and the
  shot leaves the muzzle of her weapon (`muzzleFor`, see Weapons) toward that point. A weapon
  with a `handling` (her assault rifle, since phase 9) turns that ray by its recoil first, and
  sends each shot somewhere in its spread round the point (`turnAim`, `spreadShot`, see
  Weapons). A weapon
  with a `hitscan` (her assault rifle) hits at once the first thing on that line, out to its
  `range`, and leaves a tracer drawn from the muzzle to the hit (`fireHitscan`, see Weapons);
  one without flies a projectile at its `speed`, `SHOOTING.reach` whatever that is
  (`shotLifetime`). Holding fires every
  60 over her weapon's fire `rate` seconds (see Weapons); a click during the cooldown is kept
  (the record's `pending`, by the firing engine, `pullTrigger`, for every automatic weapon) so
  a quick tap is never lost, and dropped as she puts it away or goes down. With her laser in
  hand the same button holds its beam on. With the PTR41 it charges: held, its warning laser runs
  along the line from the muzzle to the crosshair's point and the border of the circle round
  the crosshair fills (the `AimAreaRing`, `GameEvents.onCharge`); full, it fires by itself along
  the crosshair as it is then, or at the enemy its aim area has locked onto (an enemy in sight
  within 3° of the crosshair, inside that circle: the laser and the shot go to it, the camera
  does not); let go of first, nothing fires (see Weapons, "A shot fired on a charge"). The button
  taken away (the lock lost, blur) calls a charge off as letting go does.
  Projectiles are swept along their whole step against blocks and the floor (they are far too
  fast for the player's no-sweep collision); both leave a short-lived impact. Every ray of the
  rules (the aim, a shot, a sweep, the laser's beam) is one `castRay` (`lib/hitscan.ts`). She already faces
  the shot: she faces what the crosshair is on (see Controls). The click that locks the pointer
  does not fire, and the trigger is released on pointer cancel, the lock lost and blur, so it
  can never stay held.
