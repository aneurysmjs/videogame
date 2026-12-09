# Sounds

Every recording here is released under
[Creative Commons Zero (CC0)](https://creativecommons.org/publicdomain/zero/1.0/): free for any
use, no credit required. Where each came from:

| File              | Plays when            | Taken from                                                        | Source                                                                                                          |
| ----------------- | --------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `player-shot.wav` | the player fires      | `AR-15/D_32P.wav`, first shot (AR-15 rifle, near)                 | [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library)                |
| `drone-shot.wav`  | a drone fires         | `silencer.wav`                                                    | [Hollywood-style pistol silencer](https://opengameart.org/content/hollywood-style-pistol-silencer-sound-effect) |
| `enemy-shot.wav`  | an enemy fires a bolt | `Nova/O_17P.wav`, first shot (Benelli Nova shotgun, mid distance) | The Free Firearm Sound Library                                                                                  |
| `enemy-down.wav`  | an enemy goes down    | `artil/artil.die.wav`                                             | [Sci-Fi RTS War Unit Sounds](https://opengameart.org/content/sci-fi-rts-war-unit-sounds) by qubodup             |
| `player-down.wav` | the player goes down  | `impactPunch_heavy_000.ogg`                                       | [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney                                               |
| `jump.wav`        | the player jumps      | `swish-9.wav`                                                     | [Swishes Sound Pack](https://opengameart.org/content/swishes-sound-pack) by artisticdude                        |

Each was converted to mono 16-bit WAV (every browser decodes it, with no encoder delay), cut to
one sound, trimmed of the silence in front so it starts the instant it is played, faded out at the
end, and brought to the same peak level (-1 dB).

To change a sound, replace its file and keep the name. Trim any silence at the start first, or the
sound will lag behind what causes it, and bring its peak to about -1 dB so the volumes in
`lib/sound.ts` (`SOUNDS`) still mean the same thing. If you take a recording from somewhere else,
check its license and note it here.
