// SVG has no <button>: what can be picked on the map is a button by its role.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */
import { type FC, type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { LevelDefinition } from '@/modules/game/lib/content';
import type { Block, BlockKind } from '@/modules/game/lib/level';
import type { LevelProblem } from '@/modules/game/lib/levelChecks';
import { sameData } from '@/modules/game/lib/stableJson';
import {
  type StudioMessageKey,
  useStudioTranslation,
} from '@/modules/studio/hooks/useStudioTranslation';
import {
  BLOCK_EDGES,
  type BlockEdge,
  type FloorPoint,
  floorPointOf,
  moveBlock,
  moveSpawn,
  removeBlock,
  removePatrol,
  resizeBlock,
  SNAP,
} from '@/modules/studio/lib/levelEditor';

/** A block picked, by its place in the level's list. */
export interface BlockPick {
  kind: 'block';
  index: number;
}

/** A patrol picked, by its place in the level's list. */
export interface PatrolPick {
  kind: 'patrol';
  index: number;
}

/** The player's spawn, picked. */
export interface SpawnPick {
  kind: 'spawn';
}

/** What is picked on the map: a block, a patrol or the spawn. */
export type MapSelection = BlockPick | PatrolPick | SpawnPick;

export const KIND_NAMES: Record<BlockKind, StudioMessageKey> = {
  wall: 'workbench.level.kind.wall',
  pillar: 'workbench.level.kind.pillar',
  barricade: 'workbench.level.kind.barricade',
  block: 'workbench.level.kind.block',
};

const EDGE_NAMES: Record<BlockEdge, StudioMessageKey> = {
  west: 'workbench.level.edge.west',
  east: 'workbench.level.edge.east',
  north: 'workbench.level.edge.north',
  south: 'workbench.level.edge.south',
};

/** How the outline of each kind is drawn: a barricade's broken (it is shot over). */
const KIND_DASH: Record<BlockKind, string | undefined> = {
  wall: undefined,
  pillar: undefined,
  barricade: '4 3',
  block: '1 3',
};

/** Floor shown past the edge, round the map. */
const MARGIN = 1;

export interface LevelMapProps {
  level: LevelDefinition;
  selection: MapSelection | null;
  problems: readonly LevelProblem[];
  /** The problem picked in the list: only its marks are drawn, and stronger. */
  focused: LevelProblem | null;
  /** The points of a patrol being drawn, or `null` while none is. */
  drawing: readonly FloorPoint[] | null;
  onSelect: (selection: MapSelection | null) => void;
  /** A change made on the map: a block moved, resized or removed, the spawn moved… */
  onChange: (level: LevelDefinition) => void;
  onDrawPoint: (point: FloorPoint) => void;
  onFinishDrawing: () => void;
  onCancelDrawing: () => void;
}

/** A side of a block, held by its handle. */
interface EdgeGrip {
  kind: 'edge';
  index: number;
  edge: BlockEdge;
}

/** What a drag is moving. */
type Grip = BlockPick | EdgeGrip | SpawnPick;

/** What a drag is moving, and where it started. */
interface Drag {
  grip: Grip;
  start: FloorPoint;
  /** The level as it was when the drag began: every step of it starts from there. */
  base: LevelDefinition;
}

/** `level` with `grip` dragged to `to`, from `start`. */
function dragged(level: LevelDefinition, { grip, start }: Drag, to: FloorPoint): LevelDefinition {
  switch (grip.kind) {
    case 'block':
      return moveBlock(level, { index: grip.index, by: { x: to.x - start.x, z: to.z - start.z } });
    case 'edge':
      return resizeBlock(level, {
        index: grip.index,
        edge: grip.edge,
        to: grip.edge === 'west' || grip.edge === 'east' ? to.x : to.z,
      });
    case 'spawn':
      return moveSpawn(level, to);
  }
}

/** The steps the arrow keys move by: half a unit, or two with Shift. */
function arrowStep(event: KeyboardEvent): FloorPoint | null {
  const step = event.shiftKey ? 4 * SNAP : SNAP;
  switch (event.key) {
    case 'ArrowLeft':
      return { x: -step, z: 0 };
    case 'ArrowRight':
      return { x: step, z: 0 };
    case 'ArrowUp':
      return { x: 0, z: -step };
    case 'ArrowDown':
      return { x: 0, z: step };
    default:
      return null;
  }
}

/** A place as people read it: one decimal at most. */
function place(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** Where a side's handle is: the middle of that side. */
function handleAt({ min, max }: Block, edge: BlockEdge): FloorPoint {
  const middle = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
  switch (edge) {
    case 'west':
      return { x: min.x, z: middle.z };
    case 'east':
      return { x: max.x, z: middle.z };
    case 'north':
      return { x: middle.x, z: min.z };
    case 'south':
      return { x: middle.x, z: max.z };
  }
}

/**
 * The level from above, north at the top: the floor and its grid, every block in its colour with
 * its kind's outline, the patrols as loops (the first point, where the enemy appears, larger) and
 * the spawn. Drag a block to move it, a handle of the one picked to resize it, the spawn to move
 * it; the arrow keys move what is picked, Delete removes it. While a patrol is drawn, each click
 * on the floor is a point of it (Enter finishes it, Escape gives it up). The problems
 * (`validateLevel`) are marked where they are: their blocks and patrols outlined, their places
 * dotted.
 */
export const LevelMap: FC<LevelMapProps> = ({
  level,
  selection,
  problems,
  focused,
  drawing,
  onSelect,
  onChange,
  onDrawPoint,
  onFinishDrawing,
  onCancelDrawing,
}) => {
  const { t } = useStudioTranslation();
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draft, setDraft] = useState<LevelDefinition | null>(null);
  const shown = draft ?? level;
  const reach = shown.halfExtent + MARGIN;
  const handleSize = reach / 40;

  const marked = useMemo(() => {
    const shownProblems = focused ? [focused] : problems;
    return {
      blocks: new Set(shownProblems.flatMap((problem) => problem.blocks)),
      patrols: new Set(shownProblems.flatMap((problem) => problem.patrols)),
      // The hiding checks report overlapping places (beyond 4, beyond 7, beyond 12): each once.
      points: [
        ...new Map(
          shownProblems
            .flatMap((problem) => problem.points)
            .map((point) => [`${point.x},${point.z}`, point]),
        ).values(),
      ],
    };
  }, [problems, focused]);

  const floorPoint = (event: PointerEvent): FloorPoint | null => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) {
      return null;
    }
    return floorPointOf({ client: { x: event.clientX, y: event.clientY }, rect, reach });
  };

  const grab = (grip: Grip) => (event: PointerEvent) => {
    if (drawing || event.button !== 0) {
      return;
    }
    event.stopPropagation();
    onSelect(grip.kind === 'spawn' ? grip : { kind: 'block', index: grip.index });
    const start = floorPoint(event);
    if (!start) {
      return;
    }
    svg.current?.setPointerCapture?.(event.pointerId);
    setDrag({ grip, start, base: level });
  };

  const onPointerMove = (event: PointerEvent) => {
    const to = drag && floorPoint(event);
    if (drag && to) {
      setDraft(dragged(drag.base, drag, to));
    }
  };

  const onPointerUp = () => {
    if (draft && drag && !sameData(draft, drag.base)) {
      onChange(draft);
    }
    setDrag(null);
    setDraft(null);
  };

  const onFloorDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    if (drawing) {
      const point = floorPoint(event);
      if (point) {
        onDrawPoint(point);
      }
      return;
    }
    onSelect(null);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (drawing) {
      if (event.key === 'Enter') {
        event.preventDefault();
        onFinishDrawing();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onCancelDrawing();
      }
      return;
    }
    if (!selection) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (selection.kind === 'block') {
        event.preventDefault();
        onSelect(null);
        onChange(removeBlock(level, selection.index));
      } else if (selection.kind === 'patrol') {
        event.preventDefault();
        onSelect(null);
        onChange(removePatrol(level, selection.index));
      }
      return;
    }
    const by = arrowStep(event);
    if (!by) {
      return;
    }
    event.preventDefault();
    if (selection.kind === 'block') {
      onChange(moveBlock(level, { index: selection.index, by }));
    } else if (selection.kind === 'spawn') {
      onChange(moveSpawn(level, { x: level.spawn.x + by.x, z: level.spawn.z + by.z }));
    }
  };

  const picked = (kind: MapSelection['kind'], index = 0) =>
    selection?.kind === kind && (selection.kind === 'spawn' || selection.index === index);

  return (
    // `application` is the ARIA role for a surface that takes its own keyboard input, so it is
    // focusable and interactive; jsx-a11y just doesn't count it as either.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <svg
      ref={svg}
      role="application"
      aria-label={t('workbench.level.map', { name: shown.name })}
      aria-roledescription={t('workbench.level.map_role')}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      viewBox={`${-reach} ${-reach} ${2 * reach} ${2 * reach}`}
      className={cn(
        'aspect-square max-h-full w-full max-w-full touch-none rounded-md bg-muted outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
        drawing && 'cursor-crosshair',
      )}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <defs>
        <pattern id="level-grid" width={1} height={1} patternUnits="userSpaceOnUse">
          <path
            d="M 1 0 L 0 0 0 1"
            fill="none"
            className="stroke-border"
            strokeWidth={0.5}
            vectorEffect="non-scaling-stroke"
          />
        </pattern>
      </defs>
      <rect
        data-testid="level-floor"
        x={-shown.halfExtent}
        y={-shown.halfExtent}
        width={2 * shown.halfExtent}
        height={2 * shown.halfExtent}
        className="fill-background"
        onPointerDown={onFloorDown}
      />
      <rect
        x={-shown.halfExtent}
        y={-shown.halfExtent}
        width={2 * shown.halfExtent}
        height={2 * shown.halfExtent}
        fill="url(#level-grid)"
        className="pointer-events-none stroke-foreground/40"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />

      {shown.blocks.map((each, index) => {
        const selected = picked('block', index);
        const problem = marked.blocks.has(index);
        return (
          <rect
            // Blocks have no ids: their place in the list is what the checks name them by.
            key={index}
            role="button"
            tabIndex={drawing ? -1 : 0}
            aria-pressed={selected}
            onFocus={() => !selected && onSelect({ kind: 'block', index })}
            aria-label={t('workbench.level.block_label', {
              kind: t(KIND_NAMES[each.kind]),
              number: index,
              x: place((each.min.x + each.max.x) / 2),
              z: place((each.min.z + each.max.z) / 2),
            })}
            x={each.min.x}
            y={each.min.z}
            width={each.max.x - each.min.x}
            height={each.max.z - each.min.z}
            fill={each.color}
            strokeDasharray={problem || selected ? undefined : KIND_DASH[each.kind]}
            className={cn(
              // Focus picks it, and what is picked is outlined: no ring besides.
              'cursor-move outline-none',
              selected ? 'stroke-primary' : problem ? 'stroke-destructive' : 'stroke-foreground/70',
              drawing && 'pointer-events-none',
            )}
            strokeWidth={selected || problem ? 2.5 : 1}
            vectorEffect="non-scaling-stroke"
            onPointerDown={grab({ kind: 'block', index })}
          />
        );
      })}

      {shown.enemies.map(({ patrol }, index) => {
        const selected = picked('patrol', index);
        const problem = marked.patrols.has(index);
        const points = patrol.map(({ x, z }) => `${x},${z}`).join(' ');
        return (
          <g key={index}>
            <polygon
              points={points}
              fill="none"
              strokeDasharray={problem ? '6 4' : undefined}
              className={cn(
                'pointer-events-none',
                problem ? 'stroke-destructive' : 'stroke-primary/70',
              )}
              strokeWidth={selected ? 3 : 1.5}
              vectorEffect="non-scaling-stroke"
            />
            {patrol.map(({ x, z }, at) => (
              <circle
                key={at}
                cx={x}
                cy={z}
                r={at === 0 ? reach / 70 : reach / 120}
                className={cn('pointer-events-none', problem ? 'fill-destructive' : 'fill-primary')}
              />
            ))}
            <polygon
              role="button"
              tabIndex={drawing ? -1 : 0}
              aria-pressed={selected}
              onFocus={() => !selected && onSelect({ kind: 'patrol', index })}
              aria-label={t('workbench.level.patrol_label', { number: index })}
              points={points}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              vectorEffect="non-scaling-stroke"
              className={cn('cursor-pointer outline-none', drawing && 'pointer-events-none')}
              style={{ pointerEvents: drawing ? 'none' : 'stroke' }}
              onPointerDown={(event) => {
                if (drawing || event.button !== 0) {
                  return;
                }
                event.stopPropagation();
                onSelect({ kind: 'patrol', index });
              }}
            />
          </g>
        );
      })}

      <g
        role="button"
        tabIndex={drawing ? -1 : 0}
        aria-pressed={picked('spawn')}
        onFocus={() => !picked('spawn') && onSelect({ kind: 'spawn' })}
        aria-label={t('workbench.level.spawn_label', {
          x: place(shown.spawn.x),
          z: place(shown.spawn.z),
        })}
        className={cn('cursor-move outline-none', drawing && 'pointer-events-none')}
        onPointerDown={grab({ kind: 'spawn' })}
      >
        <circle
          cx={shown.spawn.x}
          cy={shown.spawn.z}
          r={reach / 45}
          className={cn('fill-chart-2', picked('spawn') ? 'stroke-primary' : 'stroke-background')}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </g>

      {marked.points.map(({ x, z }, index) => (
        <circle
          key={index}
          data-testid="problem-place"
          cx={x}
          cy={z}
          r={reach / 150}
          className={cn('pointer-events-none fill-destructive', !focused && 'opacity-60')}
        />
      ))}

      {selection?.kind === 'block' &&
        !drawing &&
        shown.blocks[selection.index] &&
        BLOCK_EDGES.map((edge) => {
          const { x, z } = handleAt(shown.blocks[selection.index], edge);
          return (
            <rect
              key={edge}
              role="button"
              tabIndex={-1}
              aria-label={t('workbench.level.handle_label', {
                number: selection.index,
                edge: t(EDGE_NAMES[edge]),
              })}
              x={x - handleSize / 2}
              y={z - handleSize / 2}
              width={handleSize}
              height={handleSize}
              className={cn(
                'fill-background stroke-primary',
                edge === 'west' || edge === 'east' ? 'cursor-ew-resize' : 'cursor-ns-resize',
              )}
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              onPointerDown={grab({ kind: 'edge', index: selection.index, edge })}
            />
          );
        })}

      {drawing && drawing.length > 0 && (
        <g className="pointer-events-none">
          <polyline
            points={drawing.map(({ x, z }) => `${x},${z}`).join(' ')}
            fill="none"
            className="stroke-primary"
            strokeDasharray="4 3"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
          {drawing.map(({ x, z }, index) => (
            <circle key={index} cx={x} cy={z} r={reach / 90} className="fill-primary" />
          ))}
        </g>
      )}
    </svg>
  );
};
