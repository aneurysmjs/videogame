import { CopyIcon } from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createLatest } from '@/lib/createLatest';
import type { MessageKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AimAreaRing } from '@/modules/game/components/AimAreaRing';
import { ChargeIndicator } from '@/modules/game/components/ChargeIndicator';
import { Crosshair } from '@/modules/game/components/Crosshair';
import { InterceptorAmmo } from '@/modules/game/components/InterceptorAmmo';
import { LoadingBar } from '@/modules/game/components/LoadingBar';
import { MouseHint } from '@/modules/game/components/MouseHint';
import { NetReadout, type Readout } from '@/modules/game/components/NetReadout';
import { OnlineMenu } from '@/modules/game/components/OnlineMenu';
import { PlayerHud } from '@/modules/game/components/PlayerHud';
import { WeaponBar } from '@/modules/game/components/WeaponBar';
import type { OnlineGame } from '@/modules/game/engine/createOnlineGame';
import { type AssetProgress, createAssetStore } from '@/modules/game/infra/assetStore';
import { CONTENT, DEFAULT_TUNING, GAME_LEVEL } from '@/modules/game/infra/content';
import { loadDrawer } from '@/modules/game/infra/loadDrawer';
import {
  type ConnectionStatus,
  createPlayConnection,
  type PlayConnection,
} from '@/modules/game/infra/playConnection';
import type { PlayDestination } from '@/modules/game/infra/playTickets';
import { modelFileSize } from '@/modules/game/infra/propModels';
import { readQualityTier } from '@/modules/game/infra/quality.storage';
import { characterTuningOf } from '@/modules/game/lib/character';
import type { Loadout } from '@/modules/game/lib/content';
import {
  type HudState,
  initialHud,
  INITIAL_WEAPON_HUD,
  NO_SQUAD_AMMO,
  reportHealth,
  retuneHealth,
  type SquadAmmo,
  type WeaponHud,
  weaponSlots,
} from '@/modules/game/lib/hud';
import { characterOf } from '@/modules/game/lib/loadout';
import type { RosterSeat, WelcomeMessage } from '@/modules/game/lib/online/protocol';
import { roomLink } from '@/modules/game/lib/onlineClient/roomLink';
import {
  rosterNews,
  type SeatChange,
  type SeatNews,
  seatLabels,
} from '@/modules/game/lib/onlineClient/roster';
import {
  type Ending,
  type Offer,
  offersOf,
  RECONNECT,
} from '@/modules/game/lib/onlineClient/session';
import { QUALITIES } from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, type RendererChoice } from '@/modules/game/lib/renderer';

/** All of the health of who `loadout` names, as the game ships her: online plays no other. */
const maxHealthOf = ({ character }: Loadout): number =>
  characterTuningOf({ tuning: DEFAULT_TUNING, character: characterOf(CONTENT, character) }).health;

type EngineStatus = 'waiting' | 'loading' | 'running' | 'error';

/** How long a line about who came or went stays, in ms. */
const NEWS_FOR = 4_000;

/** How long "Marked" stays after the player marks a glitch (key G), in ms. */
const MARK_FOR = 1_000;

const NEWS_KEYS: Record<SeatChange, MessageKey> = {
  joined: 'online.news.joined',
  dropped: 'online.news.dropped',
  returned: 'online.news.returned',
  left: 'online.news.left',
};

const ENDING_KEYS: Record<Exclude<Ending, 'left'>, MessageKey> = {
  bug: 'online.ended.bug',
  sign_in: 'online.ended.sign_in',
  new_version: 'online.ended.new_version',
  room_not_found: 'online.ended.room_not_found',
  room_gone: 'online.ended.room_gone',
  room_full: 'online.ended.room_full',
  replaced: 'online.ended.replaced',
  idle: 'online.ended.idle',
  flooding: 'online.ended.flooding',
  too_slow: 'online.ended.too_slow',
  server_full: 'online.ended.server_full',
  room_closed: 'online.ended.room_closed',
  room_failed: 'online.ended.room_failed',
  restarted: 'online.ended.restarted',
  lost: 'online.ended.lost',
  unreachable: 'online.ended.unreachable',
  switched_off: 'online.ended.switched_off',
  no_account: 'online.ended.no_account',
  refused_code: 'online.ended.refused_code',
  api_unreachable: 'online.ended.api_unreachable',
};

const OFFER_KEYS: Record<Offer, MessageKey> = {
  rejoin: 'online.offer.rejoin',
  try_again: 'online.offer.try_again',
  create: 'online.offer.create',
  reload: 'online.offer.reload',
};

interface OnlineMatchProps {
  /** The player signed in: tickets are made out to them. */
  uid: string;
  /** Make a room, or join one by its code. */
  destination: PlayDestination;
  /**
   * What she asks to play with, kept for the whole match: keep it the same from render to render.
   * What she plays is the server's word (`welcome`), and the HUD lists that.
   */
  loadout: Loadout;
  /** The admin's readout: the buffer's depth, what comes in a second, and the prediction. */
  detailed: boolean;
  /** Seated in room `code`: the page's address names it from now on. */
  onRoom: (code: string) => void;
  /** Start another match: the room joined again, or a new one. */
  onStart: (destination: PlayDestination) => void;
  /** Back to the lobby: after leaving, or from the end of a match. */
  onLobby: () => void;
  /**
   * Which renderer of three.js draws the match (`lib/renderer.ts`): today's by default. The page
   * offers no choice, so nothing but a test gives another.
   */
  renderer?: RendererChoice;
}

/**
 * An online match: the connection (`createPlayConnection`) and, once seated, the game that draws
 * it (`createOnlineGame`, loaded then: three.js stays out of the first bundle). React owns the
 * element, the room's panel, the lines about the connection, the menu and the end; the engine owns
 * the canvas and the name tags. The states, 60 a second, go from the connection to the engine and
 * never through React.
 */
export const OnlineMatch: FC<OnlineMatchProps> = ({
  uid,
  destination,
  loadout,
  detailed,
  onRoom,
  onStart,
  onLobby,
  renderer = DEFAULT_RENDERER,
}) => {
  const { t } = useTranslation();
  /**
   * The player's tier, as this browser keeps it (`lib/quality.ts`), read once as the match
   * opens: a change made in another tab meanwhile does not leave the room to draw it again.
   */
  const [quality] = useState(() => QUALITIES[readQualityTier()]);
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<OnlineGame | null>(null);
  const connectionRef = useRef<PlayConnection | null>(null);
  /** Ticks a second, as the last `welcome` said: the buffer's depth is shown in ms. */
  const tickRateRef = useRef(60);
  const [status, setStatus] = useState<ConnectionStatus>({ kind: 'connecting' });
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('waiting');
  const [room, setRoom] = useState<string | null>(null);
  const [you, setYou] = useState(0);
  const [seats, setSeats] = useState<(RosterSeat | null)[]>([]);
  /** The seats as last shown, for what changed in the next roster. */
  const seatsRef = useRef(seats);
  const [news, setNews] = useState<SeatNews | null>(null);
  /** The player's glitch marks (key G) so far, while the last is still shown; `null` after. */
  const [marks, setMarks] = useState<number | null>(null);
  /** The pointer is locked to the game: she looks around with the mouse. */
  const [locked, setLocked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading] = useState(() => createLatest<AssetProgress>({ loaded: 0, total: 0 }));
  const [assets] = useState(() => createAssetStore({ sizeOf: modelFileSize }));
  /** What the HUD shows, kept out of this component's state: only what shows it reads it. */
  const [hud] = useState(() => createLatest<HudState>(initialHud(maxHealthOf(loadout))));
  const [weapon] = useState(() => createLatest<WeaponHud>(INITIAL_WEAPON_HUD));
  const [spread] = useState(() => createLatest(0));
  const [charge] = useState(() => createLatest(0));
  const [aimArea] = useState(() => createLatest(0));
  const [scoped] = useState(() => createLatest(false));
  const [interceptors] = useState(() => createLatest<SquadAmmo>(NO_SQUAD_AMMO));
  /** What she plays with: what she asked for until the server says. */
  const playing = seats[you]?.loadout ?? loadout;
  const slots = useMemo(() => weaponSlots(CONTENT, playing), [playing]);
  const ending = status.kind === 'ended' ? status.ending : null;

  const seated = useEffectEvent((welcome: WelcomeMessage) => {
    seatsRef.current = welcome.seats;
    tickRateRef.current = welcome.tickRate;
    setRoom(welcome.room);
    setYou(welcome.you);
    setSeats(welcome.seats);
    onRoom(welcome.room);
    if (welcome.loadoutRefused) {
      toast.warning(t('online.loadout_refused'));
    }
  });

  const showRoster = useEffectEvent((next: (RosterSeat | null)[]) => {
    const latest = rosterNews(seatsRef.current, next).at(-1);
    seatsRef.current = next;
    setSeats(next);
    if (latest) {
      setNews(latest);
    }
  });

  /** The mouse was taken, or let go of: letting go opens the menu, unless the match is over. */
  const onPointerLock = useEffectEvent((now: boolean) => {
    setLocked(now);
    if (now) {
      setMenuOpen(false);
    } else if (ending === null) {
      setMenuOpen(true);
    }
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    let engine: OnlineGame | null = null;
    let welcome: WelcomeMessage | null = null;
    let starting = false;
    let cancelled = false;

    const connection = createPlayConnection({
      uid,
      destination,
      loadout,
      events: {
        onStatus: setStatus,
        onWelcome: (message) => {
          welcome = message;
          seated(message);
          if (engine) {
            engine.welcome(message);
          } else if (!starting) {
            start(message.level);
          }
        },
        onState: (state) => engine?.state(state),
        onRoster: (next) => {
          // The engine first: a tag is put over whoever is in the seat now.
          engine?.roster(next);
          if (welcome) {
            welcome = { ...welcome, seats: next };
          }
          showRoster(next);
        },
      },
    });
    connectionRef.current = connection;

    // Loaded here, once seated, not imported at the top: three.js stays out of the first bundle.
    function start(level: string) {
      starting = true;
      setEngineStatus('loading');
      /**
       * The match cannot be drawn: the engine's code never came, or what draws it could not
       * start, or lost its device since. Its view goes, and the page says so.
       */
      const fail = (error: unknown) => {
        console.error(error);
        if (cancelled) {
          return;
        }
        engine?.dispose();
        engine = null;
        engineRef.current = null;
        setEngineStatus('error');
      };
      Promise.all([import('@/modules/game/engine/createOnlineGame'), loadDrawer(renderer, quality)])
        .then(([{ createOnlineGame }, drawer]) => {
          if (cancelled || !container) {
            return;
          }
          engine = createOnlineGame(container, {
            level,
            assets,
            drawer,
            quality,
            events: {
              onFailure: fail,
              onInput: (controls) => connection.send(controls),
              onPointerLock,
              onLoading: loading.set,
              onPlayerHealth: (health) => hud.set(reportHealth(hud.get(), health)),
              onHealthRetuned: (health) => hud.set(retuneHealth(hud.get(), health)),
              onWeapon: weapon.set,
              onSpread: spread.set,
              onCharge: charge.set,
              onAimArea: aimArea.set,
              onScoped: scoped.set,
              onInterceptors: interceptors.set,
              onFrame: (frame) => connection.noteFrame(frame),
              onCorrection: (correction) => connection.noteCorrection(correction),
              onMark: () => {
                connection.noteMark();
                setMarks((shown) => (shown ?? 0) + 1);
              },
            },
          });
          engineRef.current = engine;
          if (welcome) {
            engine.welcome(welcome);
          }
          setEngineStatus('running');
          container.focus();
        })
        .catch(fail);
    }

    return () => {
      cancelled = true;
      // Leaves the room: the seat is freed at once.
      connection.dispose();
      connectionRef.current = null;
      engine?.dispose();
      engineRef.current = null;
    };
  }, [
    uid,
    destination,
    loadout,
    assets,
    loading,
    hud,
    weapon,
    spread,
    charge,
    aimArea,
    scoped,
    interceptors,
    renderer,
    quality,
  ]);

  // The tags over the other players' heads: their handles, or "Player 2".
  useEffect(() => {
    engineRef.current?.setLabels(
      seatLabels(seats, { you, unnamed: (seat) => t('online.player', { number: seat + 1 }) }),
    );
  }, [seats, you, engineStatus, t]);

  // She plays while no menu is open and the match is on; otherwise she stands still.
  useEffect(() => {
    engineRef.current?.setActive(!menuOpen && ending === null);
  }, [menuOpen, ending, engineStatus]);

  const leftOrEnded = useEffectEvent((now: Ending) => {
    if (now === 'left') {
      onLobby();
      return;
    }
    // Over: the cursor comes back for the card's buttons (the menu is gone with the match).
    document.exitPointerLock?.();
  });

  useEffect(() => {
    if (ending !== null) {
      leftOrEnded(ending);
    }
  }, [ending]);

  useEffect(() => {
    if (!news) {
      return;
    }
    const timer = setTimeout(() => setNews(null), NEWS_FOR);
    return () => clearTimeout(timer);
  }, [news]);

  // A mark shows for a second after the last press.
  useEffect(() => {
    if (marks === null) {
      return;
    }
    const timer = setTimeout(() => setMarks(null), MARK_FOR);
    return () => clearTimeout(timer);
  }, [marks]);

  const readout = useCallback((): Readout => {
    const stats = connectionRef.current?.stats();
    const depth = engineRef.current?.bufferDepth() ?? null;
    const predicted = engineRef.current?.predictionStats() ?? null;
    return {
      roundTrip: stats?.roundTrip ?? null,
      quiet: (stats?.sinceState ?? 0) > RECONNECT.quiet,
      buffer: depth === null ? null : (depth / tickRateRef.current) * 1000,
      states: stats?.states.count ?? 0,
      kilobytes: (stats?.received.bytes ?? 0) / 1000,
      unread: stats?.unread ?? 0,
      ahead: predicted?.ahead ?? null,
      corrections: predicted?.corrections ?? null,
      weapon: predicted?.weapon ?? null,
    };
  }, []);

  const nameOf = (seat: RosterSeat | null, index: number): string =>
    seat?.name ?? t('online.player', { number: index + 1 });

  const copyLink = () => {
    if (room === null) {
      return;
    }
    navigator.clipboard.writeText(roomLink(location.origin, room)).then(
      () => toast.success(t('online.link_copied')),
      () => toast.error(t('online.copy_failed')),
    );
  };

  /** Take the mouse again (from a click: browsers lock the pointer only then). */
  const play = () => engineRef.current?.play();

  const take = (offer: Offer) => {
    switch (offer) {
      case 'rejoin':
      case 'try_again':
        onStart(room === null ? destination : { room });
        break;
      case 'create':
        onStart({ room: null, level: GAME_LEVEL });
        break;
      case 'reload':
        location.reload();
        break;
    }
  };

  // With the pointer locked, Escape is the browser's: it lets go, and that opens the menu.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.repeat && ending === null) {
      event.preventDefault();
      setMenuOpen(true);
    }
  };

  const running = engineStatus === 'running' && ending === null;
  const away = seats.findIndex((seat, index) => index !== you && seat !== null && !seat.connected);
  const alone = seats.every((seat, index) => index === you || seat === null);
  const line =
    ending !== null
      ? null
      : status.kind === 'connecting'
        ? t('online.status.connecting')
        : status.kind === 'reconnecting'
          ? t('online.status.reconnecting')
          : news
            ? t(NEWS_KEYS[news.change], {
                name: news.name ?? t('online.player', { number: news.seat + 1 }),
              })
            : away >= 0
              ? t('online.news.dropped', { name: nameOf(seats[away], away) })
              : alone && room !== null
                ? t('online.status.waiting')
                : null;

  /** Who is in the room, in the corner her health is in. */
  const roomPanel = room !== null && ending === null && (
    <section
      aria-label={t('online.room', { code: room })}
      className="flex w-56 flex-col gap-2 rounded-lg bg-background/85 p-3 text-sm text-foreground shadow-md backdrop-blur"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono font-semibold">{t('online.room', { code: room })}</h2>
        <Button size="sm" variant="outline" onClick={copyLink}>
          <CopyIcon />
          {t('online.copy_link')}
        </Button>
      </div>
      <ul aria-label={t('online.seats')} className="flex flex-col gap-1 text-xs">
        {seats.map((seat, index) => (
          // Seats are a fixed list: a seat's place is what it is.
          <li key={index} className="flex items-center gap-2">
            <span
              aria-hidden
              className={cn(
                'size-2 rounded-full',
                seat === null
                  ? 'bg-muted-foreground/30'
                  : seat.connected
                    ? 'bg-emerald-500'
                    : 'bg-amber-500',
              )}
            />
            {seat === null ? (
              <span className="text-muted-foreground">{t('online.seat.free')}</span>
            ) : (
              <span>
                {index === you
                  ? t('online.seat.you', { name: nameOf(seat, index) })
                  : nameOf(seat, index)}
                {!seat.connected && (
                  <span className="text-muted-foreground"> {t('online.seat.reconnecting')}</span>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="relative size-full overflow-hidden bg-[#9ccbea]">
      {/* `application` is the ARIA role for a surface that takes its own keyboard input, so it
        is focusable and interactive; jsx-a11y just doesn't count it as either. */}
      {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={containerRef}
        role="application"
        aria-label={t('online.view.label')}
        tabIndex={0}
        className="absolute inset-0 cursor-pointer touch-none outline-none select-none"
        onKeyDown={onKeyDown}
      />
      {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}

      {engineStatus === 'error' && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-slate-700">
          {t('game.view.error')}
        </p>
      )}

      {running ? (
        <PlayerHud hud={hud} maxHealth={maxHealthOf(playing)} above={roomPanel}>
          <InterceptorAmmo ammo={interceptors} />
        </PlayerHud>
      ) : (
        <div className="absolute top-4 left-4">{roomPanel}</div>
      )}

      {line !== null && (
        <output className="absolute top-4 left-1/2 -translate-x-1/2 rounded-lg bg-background/85 px-3 py-1.5 text-sm text-foreground shadow-md backdrop-blur">
          {line}
        </output>
      )}

      {running && (
        <>
          <AimAreaRing radius={aimArea} charge={charge} weapon={weapon} />
          <Crosshair spread={spread} weapon={weapon} scoped={scoped} />
          <ChargeIndicator charge={charge} aimArea={aimArea} />
          <WeaponBar slots={slots} weapon={weapon} className="absolute right-4 bottom-4" />
          {locked && <MouseHint className="absolute top-4 right-4" />}
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2">
            <LoadingBar progress={loading} />
            {!locked && !menuOpen && (
              <>
                <Button onClick={play}>{t('online.look')}</Button>
                <p className="rounded-lg bg-background/70 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
                  {t('online.controls')}
                </p>
              </>
            )}
          </div>
          <NetReadout
            read={readout}
            detailed={detailed}
            marked={marks !== null}
            className="absolute bottom-4 left-4"
          />
        </>
      )}

      <OnlineMenu
        open={menuOpen && ending === null}
        onResume={() => {
          setMenuOpen(false);
          play();
        }}
        onCopyLink={copyLink}
        onLeave={() => connectionRef.current?.leave()}
      />

      {ending !== null && ending !== 'left' && (
        <div className="absolute inset-0 grid place-items-center bg-black/35 p-6">
          <section
            role="alertdialog"
            aria-label={t(ENDING_KEYS[ending])}
            className="flex w-full max-w-sm flex-col gap-4 rounded-xl bg-background p-5 text-center text-foreground shadow-lg ring-1 ring-foreground/10"
          >
            <p className="text-sm">{t(ENDING_KEYS[ending])}</p>
            <div className="flex flex-col gap-2">
              {offersOf(ending).map((offer) => (
                <Button key={offer} onClick={() => take(offer)}>
                  {t(OFFER_KEYS[offer])}
                </Button>
              ))}
              <Button variant="outline" onClick={onLobby}>
                {t('online.offer.lobby')}
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
