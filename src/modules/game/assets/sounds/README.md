# Sounds

Two kinds of files live here: recordings taken from elsewhere, and the laser's sounds, which were
made for this game.

## Recordings

Every recording in this table is released under
[Creative Commons Zero (CC0)](https://creativecommons.org/publicdomain/zero/1.0/): free for any
use, no credit required. Where each came from:

| File              | Plays when            | Taken from                                                        | Source                                                                                                          |
| ----------------- | --------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `player-shot.mp3` | she or an enemy fires | `AR-15/D_32P.wav`, first shot (AR-15 rifle, near)                 | [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library)                |
| `drone-shot.mp3`  | a drone fires         | `silencer.wav`                                                    | [Hollywood-style pistol silencer](https://opengameart.org/content/hollywood-style-pistol-silencer-sound-effect) |
| `enemy-shot.wav`  | no longer played      | `Nova/O_17P.wav`, first shot (Benelli Nova shotgun, mid distance) | The Free Firearm Sound Library                                                                                  |
| `enemy-down.wav`  | an enemy goes down    | `artil/artil.die.wav`                                             | [Sci-Fi RTS War Unit Sounds](https://opengameart.org/content/sci-fi-rts-war-unit-sounds) by qubodup             |
| `player-down.wav` | the player goes down  | `impactPunch_heavy_000.ogg`                                       | [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney                                               |
| `jump.wav`        | the player jumps      | `swish-9.wav`                                                     | [Swishes Sound Pack](https://opengameart.org/content/swishes-sound-pack) by artisticdude                        |

`enemy-shot.wav` was the single bolt the enemies fired. Since they carry her assault rifle and
fire it in bursts (2026-12-24), each of their rounds plays her rifle's recording
(`content/sounds.json`'s `enemyShot`), and the file is kept for the editor's lists: an admin can
still give it to a type of enemy.

Each was converted to mono 16-bit WAV (every browser decodes it, with no encoder delay), cut to
one sound, trimmed of the silence in front so it starts the instant it is played, faded out at the
end, and brought to the same peak level (-1 dB).

## Voices

| File                       | Plays when                                                     |
| -------------------------- | -------------------------------------------------------------- |
| `enemy-type-2_voice-1.mp3` | now and then, a type 2 enemy says something (every 20 to 45 s) |

It is the runner's default behaviour sound (`sounds` in `content/enemies/runner.json`); the editor's
Enemies → Sounds can change it, and give any recording in this folder to any type, on an
animation or now and then. A file dropped here shows in the editor at the next reload: list it
in this README with where it came from.

Added by the project's owner, as it came (stereo MP3, peak about -1 dB, ~20 ms before the voice
starts). Where it came from and under what license: to be filled in.

## The laser's sounds

| File               | Plays when                                                                      |
| ------------------ | ------------------------------------------------------------------------------- |
| `laser-on.wav`     | the laser is switched on                                                        |
| `laser-hum.wav`    | all the while it is on, as a loop, faster and louder as it swings               |
| `laser-off.wav`    | the laser is switched off                                                       |
| `laser-cut.wav`    | the beam cuts something in two                                                  |
| `laser-sizzle.wav` | all the while the beam lands on something, as a loop, louder cutting into it    |
| `piece-clank.wav`  | a piece of what it cut knocks into something, louder the harder and the heavier |

These are not recordings. `scripts/make-laser-sounds.mts` builds them from sine waves and seeded
noise: a low drone rich in harmonics, a second one a shade sharp, and a thin electric buzz, which
is the usual recipe for the hum of an energy blade. No sample of anyone else's sound is in them,
from a film or anywhere else, so there is no license to keep to: they are this project's own.

To change one, change the numbers in the script and run it again from the root of the project
(`node scripts/make-laser-sounds.mts`). It writes the same nine files (these six, and a weapon's
reload's three, below), in the same format and at the same peak level as the recordings, and the
same numbers always give the same bytes. The hum is a loop: every frequency in it fits a whole
number of times into its two seconds, so keep its pitches at multiples of 0.5 Hz or the loop
will click where it closes. The sizzle is a loop of noise and pops: it is laid down twice and the
second lap kept, so it closes whatever its numbers (its slow swells fit its 1.6 seconds a whole
number of times: keep them so). The clank is a plate ringing: a few tones that are no multiples
of one another, over a knock and a thud.

## The laser overheating

| File                 | Plays when                                                            |
| -------------------- | --------------------------------------------------------------------- |
| `laser-overheat.mp3` | the laser overheats (`laserOverheat`), with its beam going off (once) |

A recording added by the project's owner, as it came: mono MP3 at 44.1 kHz, 1.54 s, its sound
starting about 15 ms in. Its peak is about -19 dB, far under the -1 dB of the others, so its
volume in `content/sounds.json` is full (1, the most there is) and it is still heard about 12 dB
under what the made stand-in it replaced was: brought up to about -1 dB, its volume could go back
down. Where it came from and under what license: to be filled in.

## The rocket launcher's sounds

| File                            | Plays when                                      |
| ------------------------------- | ----------------------------------------------- |
| `rocket-launcher.mp3`           | a rocket is fired, by the player or a rocketeer |
| `rocket-launcher-explosion.mp3` | a rocket bursts                                 |

Both are recordings added by the project's owner, as they came. Where they came from and under
what license: to be filled in.

- The launch: mono MP3 at 8 kHz (nothing over 4 kHz in it), 1.44 s, peak about -0.3 dB. Chrome
  plays 140 ms of silence before it starts (the MP3's encoder and decoder delay: the file has no
  header saying how much of it to skip), so it lags that much behind the shot.
- The blast: mono MP3 at 48 kHz, 1.54 s, peak 0 dB, and within 4 dB of it for most of its first
  second, so its volume in `content/sounds.json` is low (0.3). Chrome plays 23 ms of silence
  before it starts.

A rocket the laser cuts makes no explosion: its halves are duds.

## The grenade launcher's sounds

| File                        | Plays when                |
| --------------------------- | ------------------------- |
| `grenade-launcher-shot.mp3` | the player lobs a grenade |

A recording added by the project's owner, as it came: mono MP3 at 44.1 kHz, 0.34 s, peak about
-1.6 dB, its sound starting about 21 ms in. Where it came from and under what license: to be
filled in. A grenade's blast is the rocket's (`rocket-launcher-explosion.mp3`), and its bounce the
pieces' clank (`piece-clank.wav`), until it has recordings of its own.

## The PTR41's shot

| File              | Plays when                                               |
| ----------------- | -------------------------------------------------------- |
| `ptr-41-shot.mp3` | the PTR41 fires, once its charge is full (`chargedShot`) |

A recording added by the project's owner, as it came: stereo MP3 at 24 kHz, 2.62 s, peak 0 dB,
its sound starting about 43 ms in. It came from [Pixabay](https://pixabay.com/), royalty free,
under the Pixabay Content License: free to use in the game, commercially too, with no credit
required. That license is not CC0: it forbids passing the file on unchanged as a sound file of
its own, apart from the game. Its page on Pixabay and its author were not recorded.
Its charge makes no sound.

## A weapon's reload

| File                  | Plays when                                                         |
| --------------------- | ------------------------------------------------------------------ |
| `weapon-reload.wav`   | a magazine starts to reload (`reload`): the breech swinging open   |
| `weapon-reloaded.wav` | it is full again (`reloaded`): the breech shut, ready to fire      |
| `weapon-dry-fire.wav` | the trigger is pressed on an empty magazine (`dryFire`): one click |

Stand-ins until there are recordings, made like the laser's by `scripts/make-laser-sounds.mts`
(clicks of filtered noise, a short slide and a few high tones ringing for a moment), so this
project's own. Two sounds for a reload, not one, so they keep time with however long it is tuned
to take. Only the grenade launcher has a magazine for now. To give them recordings, give their
names other files in `content/sounds.json`.

## Changing a sound

To change a sound, replace its file and keep the name, or give its name another file in
`content/sounds.json` (where each named sound's file, volume and pitch variation are). Trim any
silence at the start first, or the sound will lag behind what causes it, and bring its peak to
about -1 dB so the volumes there still mean the same thing. If you take a recording from somewhere else,
check its license and note it here.
