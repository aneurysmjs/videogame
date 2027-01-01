# Sound

Moved word for word from [CLAUDE.md](../../CLAUDE.md), which keeps the rules most tasks need.

- **Sound** (`lib/sound.ts`, `engine/sound.ts`): twenty sounds played once, one file each
  (the player's shot, a drone's shot, a drone stopping something fired at her (`droneIntercept`,
  which plays `laser-cut.wav` again, quieter: no new file), an enemy's shot (each round of its burst, in her rifle's recording since they carry her rifle, 2026-12-24: `enemy-shot.wav`, the boom of the single bolt they fired, is no named sound's now), an enemy going down, the player going
  down, a jump, the laser coming on, going off, cutting and overheating, a rocket launched, a rocket or a
  grenade bursting, a piece knocking against something, a grenade launched and a grenade
  bouncing, a reload begun and done, a trigger pulled on an empty magazine, and the PTR41's
  charged shot, `chargedShot`, the owner's recording `ptr-41-shot.mp3`: its charge is silent),
  two loops, the laser's hum and its sizzle, and the enemies' sounds, which the editor gives from
  any file in the folder.
  - **The enemies' sounds** (`lib/enemySounds.ts`, `Tuning.enemySounds`, one `EnemyTypeSounds`
    per type) are of two kinds, both pure, both from the step:
    - **On an animation** (`animations`, one per `ANIMATION_PARTS`: idle, walk, run, walk
      backward, death; the clips enemies play, not every clip in the file): plays when the
      enemy's part changes (from `gaitOf`, as the view picks its clip; `death` while down), and
      again on every loop of a walk, run or walk backward (`speed / stride`), so a footstep
      keeps pace. Not at the start of a game or a respawn: an enemy that appears is not one
      that started to walk. Nor while a blast has it off its feet (`offItsFeet`): it keeps the
      part it had, and plays no step as it slides.
    - **Now and then** (`behaviours`, at most `SOUND_LIMITS.behaviours`): each plays at a gap
      rolled between its `min` and `max` seconds, counting only time the enemy is up and in
      the mood it is `when` for (`always`, `patrol`, `search`, `chase`). Rolled with `chance`
      (`lib/hash.ts`) from the seed, the enemy's id, its `lives`, the sound and how many times
      it has played, so a group never speaks in chorus and a test replays it. A wait is cut to
      a new, shorter `max` at once. Type 2's voice is one of these by default (20 to 45 s).
    - `stepEnemySounds(tracks, { before, after, tuning, sounds, seed, dt })` keeps one
      `EnemySoundTrack` per enemy and returns the step's `cues` (file, volume, where);
      the step makes each a `file` event with its volume and where (`MadeFile`), heard after it
      (`hearMatch`, `lib/step/hearing.ts`: `hearFrom(volume, at, listener)`), and `createGame`
      plays it with `sound.playFile`.
    - **Any recording in `assets/sounds/` can be given** (`SOUND_FILES`, a glob,
      `infra/soundFiles.ts`): drop a file there and it is in the editor's lists at the next
      reload. A saved sound whose file is gone plays nothing and shows as "(missing)".
  - **Sounds come from what happened in a physics step**, never from the render path:
    the step makes each (`sounded(log, name, where)`) where the thing happens (a bolt is
    launched, `jumped()` in `lib/physics.ts`, `newlyDown()` in `lib/enemies.ts`, the player's
    health reaching 0), hears it after (`hearMatch`: `hear(name, where, ears)`, her own at her
    ears) and returns it as a `sound` event, which `createGame` plays (`sound.play`). To add a
    sound: a name in `SOUND_NAMES` (`lib/sound.ts`), its recording, volume and variation in
    `content/sounds.json`, and one such `sounded(…)` in the step.
  - **`hear` decides, the player only plays.** `hear` (pure, tested) makes a sound quieter with
    distance (silent beyond `earshot`) and puts it on the side it comes from as the camera sees
    it; the player's own sounds pass `null` for the place. Which recording, loudness and pitch
    variation per sound are content (`content/sounds.json`, `HearParams.sounds`): tune there.
  - **Audio starts on the first key or click** on the game's element (browsers don't allow it
    earlier). Before that, and for a recording that failed to load, `play` does nothing: sound
    must never break or delay the game. Sounds asked for while suspended are dropped, not queued,
    except the one made by that first key or click.
  - **A loop is a state, said every step.** `sound.loop(name, tone | null)` (a `LoopName`, and a
    `LoopTone`: volume, playing rate) starts the loop if it isn't going, eases it toward
    the tone if it is, and fades it out on `null`. The step says it every time (a `loop` event
    from every `stepGame`), so nothing has to remember to stop it, and it starts by itself
    once the audio is on. Pausing calls `sound.hush()`, because no step runs to say stop; the
    first step after resuming starts it again. The page going hidden (another tab, a minimised
    window) hushes them too, by the player itself: the browser runs no frames then, so no step
    does, paused or not (the editor open, the workbench), and no loop starts until the page is
    back. Before, a latched laser hummed on in a tab nobody was looking at. To add a loop: a
    name in `LOOP_NAMES`, a file
    whose end runs into its start (named in `content/sounds.json`), a pure function for its
    tone, and its `loop` event in the step.
  - The player finds each named sound's recording by its file name in `SOUND_FILES`
    (`createSoundPlayer(target, { sounds, library })`); one that isn't there is silent and says
    so, and the content test (`contentProblems`) fails on it first. Those taken from elsewhere are CC0 (real firearm recordings, an explosion, foley), but the
    PTR41's shot, which is from Pixabay under its own license;
    `assets/sounds/README.md` lists the source of each. Keep that list current, trim leading
    silence from any new recording and bring its peak to about -1 dB, so the volumes in
    `content/sounds.json` keep their meaning.
  - **The laser's sounds, the clank and a weapon's reload are made, not recorded**:
    `node scripts/make-laser-sounds.mts` writes the nine (`laser-on`, `laser-off`, `laser-cut`,
    `laser-hum`, `laser-sizzle`, `piece-clank`, and `weapon-reload`, `weapon-reloaded`,
    `weapon-dry-fire`) from sine waves and seeded noise (the same bytes every run), so nobody
    else's sound is in them and there is nothing to license. The reload's three are stand-ins
    (clicks of metal): the owner will give recordings. The laser overheating is not made: it is
    a recording the owner gave (`laser-overheat.mp3`, see the sounds' README).
    Change a sound by changing the numbers there. They are meant to recall the hum of a film's
    energy sword without being it: never replace them with a clip taken from a film or a game,
    whatever license the upload claims.
  - There is no mute or volume control yet (`SOUND.master` is the overall level).
