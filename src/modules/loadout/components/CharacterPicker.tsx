import { CheckIcon } from 'lucide-react';
import { type FC, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { Content } from '@/modules/game/lib/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  CHARACTER_STATS,
  type CharacterItem,
  characterCatalog,
} from '@/modules/loadout/lib/characterCatalog';
import { StatTable } from './StatTable';

interface CharacterPickerProps {
  /** Who may play: every character is offered, in its order. */
  content: Pick<Content, 'characters'>;
  /** What their numbers are read through: the tuning the game will play with. */
  tuning: Pick<Tuning, 'characters'>;
  /**
   * Each character's portrait's url, by his id (the shipped ones are `game/infra`'s `PORTRAITS`,
   * which the page hands down). One without shows his first letter in its place.
   */
  portraits?: Readonly<Record<string, string>>;
  /** The character picked now, by id. */
  value: string;
  /** Another character picked: it keeps no pick of its own, what holds it does. */
  onPick: (id: string) => void;
  /**
   * The id of the element that names the group (a heading over it), in place of its own legend,
   * so its name is shown once. Its legend, "Character", by default.
   */
  labelledBy?: string;
}

/**
 * The characters: the one picked shown large (his whole body, his name over him, his numbers
 * beside him), over a row of small cards to pick from. One of several is picked, so the cards are
 * a radio group, not slots: each is a label round its radio, the whole of it the target, with his
 * portrait (or his first letter) and his name; his radio is described by his numbers. The arrow
 * keys move between them and pick, as radios do; the picked card has a check, not only a colour.
 * A choice applies as it is made.
 */
export const CharacterPicker: FC<CharacterPickerProps> = ({
  content,
  tuning,
  portraits = {},
  value,
  onPick,
  labelledBy,
}) => {
  const { t } = useTranslation();
  const name = useId();
  const characters = useMemo(() => characterCatalog({ content, tuning }), [content, tuning]);
  const picked = characters.find(({ id }) => id === value) ?? characters[0];

  return (
    // On a wide screen the cards are a column left of the one picked; under him otherwise.
    <div className="overflow-hidden rounded-xl border bg-card lg:grid lg:grid-cols-[auto_minmax(0,1fr)]">
      {picked && <Showcase character={picked} portrait={portraits[picked.id]} />}
      <fieldset
        role="radiogroup"
        aria-labelledby={labelledBy}
        className="touch-manipulation border-t bg-muted/40 px-4 py-3 sm:px-6 lg:col-start-1 lg:row-start-1 lg:border-t-0 lg:border-r lg:px-4 lg:py-4"
      >
        {!labelledBy && (
          <legend className="mb-2 text-sm font-medium">{t('loadout.character.title')}</legend>
        )}
        {/* Scrolls once there are more than fit: the ring of the one focused has room. */}
        <div className="-m-1 flex gap-3 overflow-x-auto p-1 lg:max-h-112 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto">
          {characters.map(({ id, label, stats }) => {
            const checked = id === value;
            const labelId = `${name}-${id}`;
            const statsId = `${name}-${id}-stats`;

            return (
              <label
                key={id}
                className="relative flex w-24 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-lg border bg-card px-2 pt-2 pb-1.5 transition-colors select-none hover:border-foreground/30 has-checked:border-primary has-checked:bg-primary/5 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50"
              >
                <input
                  type="radio"
                  name={name}
                  value={id}
                  checked={checked}
                  onChange={() => onPick(id)}
                  aria-labelledby={labelId}
                  aria-describedby={statsId}
                  className="sr-only"
                />
                <Figure label={label} src={portraits[id]} className="h-24 rounded-md text-2xl" />
                <span id={labelId} className="w-full truncate text-center text-sm font-medium">
                  {label}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full border',
                    checked
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input bg-card',
                  )}
                >
                  {checked && <CheckIcon className="size-3.5" strokeWidth={3} />}
                </span>
                {/* His numbers, for his radio's description: the showcase shows the picked one's. */}
                <div id={statsId} className="sr-only">
                  <StatTable fields={CHARACTER_STATS} values={stats} />
                </div>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
};

interface ShowcaseProps {
  character: CharacterItem;
  /** His portrait's url, if he has one. */
  portrait?: string;
}

/**
 * The character picked, large: a figure named by his name, over his whole body, with his numbers
 * in a box beside him (under him on a phone). It fades in afresh on each pick, unless the player
 * asks for less motion.
 */
const Showcase: FC<ShowcaseProps> = ({ character: { id, label, stats }, portrait }) => {
  const caption = useId();

  return (
    <figure
      key={id}
      aria-labelledby={caption}
      className="grid items-center gap-x-6 gap-y-3 bg-radial-[ellipse_at_40%_60%] from-muted to-card to-70% p-4 motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in-0 sm:grid-cols-[minmax(0,1fr)_minmax(13rem,17rem)] sm:p-6 lg:col-start-2 lg:row-start-1"
    >
      <figcaption
        id={caption}
        className="text-center text-2xl font-semibold tracking-tight sm:col-start-1"
      >
        {label}
      </figcaption>
      <div className="relative justify-self-center sm:col-start-1 sm:row-start-2">
        {/* His shadow on the floor: the portrait has none of its own. */}
        <span
          aria-hidden
          className="absolute inset-x-[12%] -bottom-1 h-5 rounded-[50%] bg-foreground/15 blur-md"
        />
        <Figure
          label={label}
          src={portrait}
          className="relative h-56 rounded-xl text-7xl sm:h-80"
        />
      </div>
      <div className="rounded-lg border bg-background/70 p-4 sm:col-start-2 sm:row-span-2 sm:row-start-1">
        <StatTable fields={CHARACTER_STATS} values={stats} />
      </div>
    </figure>
  );
};

/** A portrait's file, in pixels: two wide to three high, his whole body (the Fit tab's). */
const PORTRAIT_WIDTH = 512;
const PORTRAIT_HEIGHT = 768;

interface FigureProps {
  /** His label: his first letter stands in for a portrait he has not got. */
  label: string;
  src?: string;
  /** Its height (its width follows, two to three), corners and the letter's size. */
  className: string;
}

/**
 * A character's whole body, or his first letter on a tile of the same shape. Decorative: his
 * name beside it says who it is. Its size is known before it arrives, so nothing moves, and it is
 * not lazy: a few small files, on screen as the screen opens.
 */
const Figure: FC<FigureProps> = ({ label, src, className }) =>
  src ? (
    <img
      src={src}
      alt=""
      width={PORTRAIT_WIDTH}
      height={PORTRAIT_HEIGHT}
      className={cn('aspect-2/3 w-auto', className)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        'grid aspect-2/3 place-items-center bg-muted font-semibold text-muted-foreground',
        className,
      )}
    >
      {/* His first letter (his label is content: not translated). */}
      {Array.from(label)[0]?.toLocaleUpperCase()}
    </span>
  );
