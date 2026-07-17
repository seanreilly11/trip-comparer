import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { PRESETS, ROUTE_STOP_CATEGORIES, categoryConfig } from '../../lib/categories';
import type { DraftEntry, DraftStop } from '../../lib/draft';
import { CURRENCY, formatMoney } from '../../lib/format';
import type { EntryActions } from './CategorySection';
import { PerToggle } from './CategorySection';
import { amountInputStyle, iconButtonStyle, presetChipStyle } from './ui';

export interface StopActions {
  setStopCity(id: string, city: string): void;
  setStopNights(id: string, nights: string): void;
  removeStop(id: string): void;
  addStop(): void;
  reorderStops(fromIndex: number, toIndex: number): void;
  flushField(key: string): void;
}

interface Props {
  stops: DraftStop[];
  /** Entries for a (category, stopId) pairing — provided by TripCard's draft. */
  entriesFor(category: (typeof ROUTE_STOP_CATEGORIES)[number], stopId: string): DraftEntry[];
  stopSubtotal(stopId: string): number;
  entryActions: EntryActions;
  stopActions: StopActions;
}

/**
 * Route mode (spec §9): one card per city with the 5 per-stop cost fields.
 * Stops drag-to-reorder — @dnd-kit with touch sensors, since the target
 * audience is on their phones. 'Other' stays trip-level, outside this list.
 */
export function RouteStops({ stops, entriesFor, stopSubtotal, entryActions, stopActions }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = stops.findIndex((s) => s.id === active.id);
    const to = stops.findIndex((s) => s.id === over.id);
    if (from >= 0 && to >= 0) stopActions.reorderStops(from, to);
  };

  return (
    <div
      style={{
        borderTop: '1px solid var(--line)',
        padding: '11px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          fontSize: 10,
          letterSpacing: '.08em',
          textTransform: 'uppercase',
          color: 'var(--muted)',
          fontFamily: 'var(--fb)',
        }}
      >
        Route — drag stops to reorder
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        {stops.map((stop) => (
          <StopCard
            key={stop.id}
            stop={stop}
            subtotal={stopSubtotal(stop.id)}
            entriesFor={entriesFor}
            entryActions={entryActions}
            stopActions={stopActions}
          />
        ))}
      </DndContext>

      <button
        type="button"
        onClick={() => stopActions.addStop()}
        style={{
          alignSelf: 'flex-start',
          cursor: 'pointer',
          color: 'var(--accent)',
          fontSize: 11,
          fontFamily: 'var(--fn)',
          letterSpacing: '.03em',
          background: 'transparent',
          border: 'none',
          padding: 0,
        }}
      >
        + Add stop
      </button>
    </div>
  );
}

function StopCard({
  stop,
  subtotal,
  entriesFor,
  entryActions,
  stopActions,
}: {
  stop: DraftStop;
  subtotal: number;
  entriesFor: Props['entriesFor'];
  entryActions: EntryActions;
  stopActions: StopActions;
}) {
  const { attributes, listeners, setNodeRef: setDragRef, transform, isDragging } = useDraggable({
    id: stop.id,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: stop.id });

  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      style={{
        background: 'var(--panel2)',
        border: `1px solid ${isOver ? 'var(--accent)' : 'var(--line)'}`,
        padding: '9px 10px',
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        opacity: isDragging ? 0.75 : 1,
        zIndex: isDragging ? 5 : undefined,
        position: 'relative',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 9 }}>
        <span
          {...attributes}
          {...listeners}
          title="Drag to reorder"
          style={{
            cursor: 'grab',
            color: 'var(--muted)',
            fontSize: 15,
            flex: 'none',
            lineHeight: 1,
            touchAction: 'none',
          }}
        >
          ⠿
        </span>
        <input
          placeholder="City"
          value={stop.city}
          onChange={(e) => stopActions.setStopCity(stop.id, e.target.value)}
          onBlur={() => stopActions.flushField(`stop:${stop.id}`)}
          style={{
            flex: 1,
            minWidth: 0,
            background: 'transparent',
            border: 'none',
            borderBottom: '1px solid var(--line)',
            outline: 'none',
            color: 'var(--ink)',
            fontFamily: 'var(--fh)',
            fontSize: 15,
            padding: '2px 0',
            letterSpacing: '.01em',
          }}
        />
        <input
          inputMode="numeric"
          placeholder="0"
          value={stop.nights}
          onChange={(e) => stopActions.setStopNights(stop.id, e.target.value)}
          onBlur={() => stopActions.flushField(`stop:${stop.id}`)}
          style={{
            width: 30,
            background: 'transparent',
            border: 'none',
            borderBottom: '1px solid var(--line)',
            outline: 'none',
            color: 'var(--ink)',
            fontFamily: 'var(--fn)',
            fontSize: 13,
            textAlign: 'center',
            padding: '2px 0',
          }}
        />
        <span style={{ color: 'var(--muted)', fontSize: 9, letterSpacing: '.05em' }}>NIGHTS</span>
        <button
          type="button"
          onClick={() => stopActions.removeStop(stop.id)}
          style={{ ...iconButtonStyle, fontSize: 15, padding: '0 2px' }}
        >
          ×
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {ROUTE_STOP_CATEGORIES.map((category) => {
          const config = categoryConfig(category);
          const rows = entriesFor(category, stop.id);
          const combined = rows.find((e) => e.label === null) ?? null;
          const presets = PRESETS[category];
          return (
            <div key={category}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 72,
                    flex: 'none',
                    fontSize: 9.5,
                    letterSpacing: '.04em',
                    textTransform: 'uppercase',
                    color: 'var(--muted)',
                  }}
                >
                  {config.short}
                </span>
                <div
                  className="tl-box"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    flex: 1,
                    minWidth: 0,
                    background: 'var(--field)',
                    border: '1px solid var(--line)',
                    padding: '5px 8px',
                  }}
                >
                  <span style={{ color: 'var(--muted)', fontFamily: 'var(--fn)', fontSize: 12 }}>
                    {CURRENCY}
                  </span>
                  <input
                    inputMode="decimal"
                    placeholder="0"
                    value={combined?.amount ?? ''}
                    onChange={(e) => entryActions.setCombinedAmount(category, stop.id, e.target.value)}
                    onBlur={() => combined && entryActions.flushField(`entry:${combined.id}`)}
                    style={{ ...amountInputStyle, fontSize: 13 }}
                  />
                </div>
                <PerToggle
                  per={combined ? combined.per_person : config.defaultPerPerson}
                  onChange={(per) =>
                    combined
                      ? entryActions.setEntryPer(combined.id, per)
                      : entryActions.setPerForPairing(category, stop.id, per)
                  }
                />
              </div>
              {presets && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 4,
                    margin: '4px 0 2px 80px',
                  }}
                >
                  {presets.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      title="Rough starting point, not live pricing — tap to apply (uses this stop's nights)"
                      onClick={() => entryActions.applyPreset(category, stop.id, p)}
                      style={{ ...presetChipStyle, fontSize: 9, padding: '2px 7px' }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div
        style={{
          marginTop: 7,
          textAlign: 'right',
          fontFamily: 'var(--fn)',
          fontSize: 10.5,
          color: 'var(--muted)',
        }}
      >
        stop subtotal {subtotal > 0 ? formatMoney(subtotal) : '—'}
      </div>
    </div>
  );
}
