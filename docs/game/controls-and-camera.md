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
  switches nothing. The right button and F do
  nothing (the laser's, before it was on 4; the right button still opens no menu over the
  game). R reloads the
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
  salvo's, the charge's and the laser's rows on the keys of the weapons that have them, none for
  one she does not carry. The workbench's Arena still shows the list on the game, with Click to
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
  - **There is no zoom: the wheel does nothing.** The camera stays at `distance`, and only a
    block in its way brings it nearer (below). Its row starts where a camera would fade her
    (`CAMERA_COLLISION.fadeStart`), so no setting hides her. The game's element still takes
    the wheel (`preventDefault` in `createMouseLook`), so it does not scroll the page under the
    game instead, nor zoom it with Ctrl or a pinch; `mouseLook.test.ts` holds the orbit still
    through wheel events, and fails with a zoom put back. Never add a wheel zoom back without
    being asked: it was taken out on purpose.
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
    shoots, the right one fires the laser (so the game's element shows no context menu).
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
