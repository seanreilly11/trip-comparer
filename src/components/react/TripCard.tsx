import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import * as api from '../../lib/api';
import { CATEGORIES, ROUTE_STOP_CATEGORIES, categoryConfig, type Preset } from '../../lib/categories';
import { stopSubtotal as calcStopSubtotal } from '../../lib/calc';
import type { Category, TripWithChildren } from '../../lib/database.types';
import {
  entriesFor,
  scalableEntries,
  seedDraft,
  summarize,
  type DraftEntry,
  type TripDraft,
  type TripSummary,
} from '../../lib/draft';
import { formatMoney, parseAmount } from '../../lib/format';
import { useDebouncedActions } from '../../lib/useDebouncedActions';
import { CategorySection, type EntryActions } from './CategorySection';
import { RouteStops, type StopActions } from './RouteStops';
import { iconButtonStyle } from './ui';
import { useSaveStatus } from './saveStatus';

interface Props {
  trip: TripWithChildren;
  isBest: boolean;
  canDuplicate: boolean;
  onRemove: () => void;
  onDuplicate: () => void;
  onSummary: (tripId: string, summary: TripSummary) => void;
  registerSnapshot: (tripId: string, getter: (() => api.TripTreeSnapshot) | null) => void;
}

/**
 * One trip option. The draft (whole subtree) is the client-side source of
 * truth while editing — totals recalculate live on every keystroke (spec §8) —
 * and every edit also fires a persistence call implementing the UI action →
 * DB operation table (spec §12). Row ids are client-generated UUIDs, so new
 * draft rows are born with their real DB id.
 *
 * Per-row writes are serialized through a promise chain keyed by row id, so an
 * INSERT always lands before that row's later UPDATE/DELETE.
 */
export function TripCard({
  trip,
  isBest,
  canDuplicate,
  onRemove,
  onDuplicate,
  onSummary,
  registerSnapshot,
}: Props) {
  const { track } = useSaveStatus();
  const { run, flush } = useDebouncedActions(600);

  const [draft, setDraft] = useState<TripDraft>(() => seedDraft(trip));
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Rows known to exist server-side (seeded from the fetch; INSERTs add to it).
  const persistedEntries = useRef(new Set(trip.cost_entries.map((e) => e.id)));
  const persistedStops = useRef(new Set(trip.stops.map((s) => s.id)));
  const chains = useRef(new Map<string, Promise<unknown>>());

  /** Serialize ops per row id so INSERT → UPDATE → DELETE can't reorder. */
  const chain = (rowId: string, op: () => Promise<void>): Promise<void> => {
    const prev = chains.current.get(rowId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(op);
    chains.current.set(rowId, next);
    return next;
  };

  const persist = (work: Promise<void>) => {
    void track(work).catch((err) => console.error('save failed', err));
  };

  // ---- row persistence (read the draft at fire time via draftRef) ----

  const persistEntry = (id: string): Promise<void> =>
    chain(id, async () => {
      const e = draftRef.current.entries.find((x) => x.id === id);
      if (!e) return; // removed from the draft before this fired
      const row = {
        trip_id: trip.id,
        stop_id: e.stop_id,
        category: e.category,
        label: e.label,
        amount: parseAmount(e.amount),
        per_person: e.per_person,
        order_index: e.order_index,
      };
      if (persistedEntries.current.has(id)) {
        await api.updateEntry(id, row);
      } else {
        await api.insertEntry({ id, ...row });
        persistedEntries.current.add(id);
      }
    });

  const persistEntryDelete = (id: string): Promise<void> =>
    chain(id, async () => {
      if (persistedEntries.current.has(id)) {
        await api.deleteEntry(id);
        persistedEntries.current.delete(id);
      }
    });

  /** Ensure the survivor row exists, then merge the rest into it (spec §12). */
  const persistCombine = (
    survivor: DraftEntry,
    patch: { label: null; amount: number; per_person: boolean; stop_id: string | null },
    restIds: string[],
  ): Promise<void> =>
    chain(survivor.id, async () => {
      if (!persistedEntries.current.has(survivor.id)) {
        await api.insertEntry({
          id: survivor.id,
          trip_id: trip.id,
          category: survivor.category,
          order_index: survivor.order_index,
          ...patch,
        });
        persistedEntries.current.add(survivor.id);
      }
      const toDelete = restIds.filter((rid) => persistedEntries.current.has(rid));
      await api.combineEntries(survivor.id, patch, toDelete);
      restIds.forEach((rid) => persistedEntries.current.delete(rid));
    });

  const persistStop = (id: string): Promise<void> =>
    chain(id, async () => {
      const s = draftRef.current.stops.find((x) => x.id === id);
      if (!s) return;
      const row = {
        trip_id: trip.id,
        city: s.city.trim() || null,
        nights: parseIntOrNull(s.nights),
        order_index: s.order_index,
      };
      if (persistedStops.current.has(id)) {
        await api.updateStop(id, row);
      } else {
        await api.insertStop({ id, ...row });
        persistedStops.current.add(id);
      }
    });

  // ---- trip basics ----

  const setTripField = (
    field: 'name' | 'type' | 'days' | 'travelers',
    value: string,
  ) => {
    setDraft((d) => ({ ...d, [field]: value }));
    run(`trip:${field}`, () => {
      const v = draftRef.current[field];
      const patch =
        field === 'name' || field === 'type'
          ? { [field]: v.trim() || null }
          : field === 'days'
            ? { days: v.trim() === '' ? null : parseIntOrNull(v) }
            : { travelers: parseIntOrOne(v) };
      persist(api.updateTrip(trip.id, patch));
    });
  };

  // ---- category / entry actions (spec §12) ----

  const mergeRows = (rows: DraftEntry[]): { amount: number; per_person: boolean } => {
    if (rows.length === 0) return { amount: 0, per_person: true };
    const first = rows[0];
    if (rows.every((r) => r.per_person === first.per_person)) {
      return {
        amount: rows.reduce((s, r) => s + parseAmount(r.amount), 0),
        per_person: first.per_person,
      };
    }
    // Mixed /person + total lines: preserve the value by storing the scaled
    // sum (with today's travelers) as a group total.
    const travelers = parseAmount(draftRef.current.travelers);
    const m = Math.max(1, travelers || 1);
    return {
      amount: rows.reduce((s, r) => s + parseAmount(r.amount) * (r.per_person ? m : 1), 0),
      per_person: false,
    };
  };

  /** Collapse a pairing to one combined row in the draft; returns persistence args. */
  const combinePairing = (
    d: TripDraft,
    category: Category,
    stopId: string | null,
    override?: { amount: number; per_person: boolean },
  ): {
    draft: TripDraft;
    survivor: DraftEntry | null;
    patch: { label: null; amount: number; per_person: boolean; stop_id: string | null };
    restIds: string[];
  } => {
    const rows = entriesFor(d, category, stopId);
    if (rows.length === 0) return { draft: d, survivor: null, patch: null as never, restIds: [] };
    const merged = override ?? mergeRows(rows);
    const survivor: DraftEntry = {
      ...rows[0],
      label: null,
      amount: merged.amount !== 0 ? String(merged.amount) : '',
      per_person: merged.per_person,
      stop_id: stopId,
      order_index: 0,
    };
    const restIds = rows.slice(1).map((r) => r.id);
    const entries = d.entries
      .filter((e) => !(e.category === category && e.stop_id === stopId))
      .concat([survivor]);
    return {
      draft: { ...d, entries },
      survivor,
      patch: { label: null, amount: merged.amount, per_person: merged.per_person, stop_id: stopId },
      restIds,
    };
  };

  const entryActions: EntryActions = {
    setMode: (category, stopId, mode) => {
      flush();
      const d = draftRef.current;
      const rows = entriesFor(d, category, stopId);
      const itemized = rows.some((e) => e.label !== null) || rows.length > 1;

      if (mode === 'itemized' && !itemized) {
        // Existing amount becomes the first labeled line; add one more row.
        const def = categoryConfig(category).defaultPerPerson;
        const added: DraftEntry = {
          id: api.newId(),
          stop_id: stopId,
          category,
          label: '',
          amount: '',
          per_person: def,
          order_index: rows.length > 0 ? rows[0].order_index + 1 : 0,
        };
        const entries = d.entries
          .map((e) => (rows[0] && e.id === rows[0].id ? { ...e, label: e.label ?? '' } : e))
          .concat([added]);
        setDraft({ ...d, entries });
        if (rows[0]) persist(persistEntry(rows[0].id));
        persist(persistEntry(added.id));
      }

      if (mode === 'combined' && itemized) {
        const result = combinePairing(d, category, stopId);
        setDraft(result.draft);
        if (result.survivor) persist(persistCombine(result.survivor, result.patch, result.restIds));
      }
    },

    setCombinedAmount: (category, stopId, value) => {
      const d = draftRef.current;
      const existing = entriesFor(d, category, stopId).find((e) => e.label === null);
      if (existing) {
        setDraft({
          ...d,
          entries: d.entries.map((e) => (e.id === existing.id ? { ...e, amount: value } : e)),
        });
        run(`entry:${existing.id}`, () => persist(persistEntry(existing.id)));
      } else {
        const added: DraftEntry = {
          id: api.newId(),
          stop_id: stopId,
          category,
          label: null,
          amount: value,
          per_person: categoryConfig(category).defaultPerPerson,
          order_index: 0,
        };
        setDraft({ ...d, entries: [...d.entries, added] });
        run(`entry:${added.id}`, () => persist(persistEntry(added.id)));
      }
    },

    setEntryPer: (id, per) => {
      const d = draftRef.current;
      setDraft({
        ...d,
        entries: d.entries.map((e) => (e.id === id ? { ...e, per_person: per } : e)),
      });
      persist(persistEntry(id)); // immediate: flip pill → UPDATE that row
    },

    setPerForPairing: (category, stopId, per) => {
      // Toggled before any amount exists: create the (empty) combined row.
      const d = draftRef.current;
      const added: DraftEntry = {
        id: api.newId(),
        stop_id: stopId,
        category,
        label: null,
        amount: '',
        per_person: per,
        order_index: 0,
      };
      setDraft({ ...d, entries: [...d.entries, added] });
      persist(persistEntry(added.id));
    },

    setItemLabel: (id, label) => {
      const d = draftRef.current;
      setDraft({ ...d, entries: d.entries.map((e) => (e.id === id ? { ...e, label } : e)) });
      run(`entry:${id}`, () => persist(persistEntry(id)));
    },

    setItemAmount: (id, amount) => {
      const d = draftRef.current;
      setDraft({ ...d, entries: d.entries.map((e) => (e.id === id ? { ...e, amount } : e)) });
      run(`entry:${id}`, () => persist(persistEntry(id)));
    },

    removeItem: (id) => {
      const d = draftRef.current;
      setDraft({ ...d, entries: d.entries.filter((e) => e.id !== id) });
      persist(persistEntryDelete(id));
    },

    addItem: (category, stopId) => {
      const d = draftRef.current;
      const rows = entriesFor(d, category, stopId);
      const added: DraftEntry = {
        id: api.newId(),
        stop_id: stopId,
        category,
        label: '',
        amount: '',
        per_person: categoryConfig(category).defaultPerPerson,
        order_index: rows.length > 0 ? Math.max(...rows.map((r) => r.order_index)) + 1 : 0,
      };
      setDraft({ ...d, entries: [...d.entries, added] });
      persist(persistEntry(added.id));
    },

    applyPreset: (category, stopId, preset: Preset) => {
      flush();
      const d = draftRef.current;
      // nights = trip days in By-category mode, that stop's nights in Route mode (§7)
      const nightsSource = stopId ? (d.stops.find((s) => s.id === stopId)?.nights ?? '') : d.days;
      const nights = Math.max(1, Math.floor(parseAmount(nightsSource)) || 1);
      const amount = Math.round(preset.rate * nights);
      const override = { amount, per_person: true };

      const rows = entriesFor(d, category, stopId);
      if (rows.length > 0) {
        const result = combinePairing(d, category, stopId, override);
        setDraft(result.draft);
        if (result.survivor) persist(persistCombine(result.survivor, result.patch, result.restIds));
      } else {
        const added: DraftEntry = {
          id: api.newId(),
          stop_id: stopId,
          category,
          label: null,
          amount: String(amount),
          per_person: true,
          order_index: 0,
        };
        setDraft({ ...d, entries: [...d.entries, added] });
        persist(persistEntry(added.id));
      }
    },

    flushField: (key) => flush(key),
  };

  // ---- Route mode (spec §9): migrate data, don't discard it ----

  const routeOn = () => {
    flush();
    const stopId = api.newId();
    let d: TripDraft = {
      ...draftRef.current,
      mode: 'route',
      stops: [{ id: stopId, city: '', nights: '', order_index: 0 }],
    };
    const combineOps: Array<{
      survivor: DraftEntry;
      patch: { label: null; amount: number; per_person: boolean; stop_id: string | null };
      restIds: string[];
    }> = [];
    for (const category of ROUTE_STOP_CATEGORIES) {
      const result = combinePairing(d, category, null, undefined);
      if (result.survivor) {
        // Re-point the merged row at the new stop ('other' is left alone).
        const moved = { ...result.survivor, stop_id: stopId };
        d = {
          ...result.draft,
          entries: result.draft.entries.map((e) => (e.id === moved.id ? moved : e)),
        };
        combineOps.push({
          survivor: moved,
          patch: { ...result.patch, stop_id: stopId },
          restIds: result.restIds,
        });
      }
    }
    setDraft(d);

    persist(
      (async () => {
        await api.updateTrip(trip.id, { mode: 'route' });
        await chain(stopId, async () => {
          await api.insertStop({ id: stopId, trip_id: trip.id, order_index: 0 });
          persistedStops.current.add(stopId);
        });
        await Promise.all(combineOps.map((op) => persistCombine(op.survivor, op.patch, op.restIds)));
      })(),
    );
  };

  const routeOff = () => {
    flush();
    const stopIds = draftRef.current.stops.map((s) => s.id);
    let d: TripDraft = { ...draftRef.current, mode: 'category', stops: [] };
    const combineOps: Array<{
      survivor: DraftEntry;
      patch: { label: null; amount: number; per_person: boolean; stop_id: string | null };
      restIds: string[];
    }> = [];
    for (const category of ROUTE_STOP_CATEGORIES) {
      // Merge across all stops back into one trip-level combined row.
      const rows = d.entries.filter((e) => e.category === category && e.stop_id !== null);
      const tripLevel = d.entries.filter((e) => e.category === category && e.stop_id === null);
      const all = [...tripLevel, ...rows];
      if (all.length === 0) continue;
      const merged = mergeRows(all);
      const survivor: DraftEntry = {
        ...all[0],
        label: null,
        amount: merged.amount !== 0 ? String(merged.amount) : '',
        per_person: merged.per_person,
        stop_id: null,
        order_index: 0,
      };
      const restIds = all.slice(1).map((r) => r.id);
      d = {
        ...d,
        entries: d.entries.filter((e) => e.category !== category).concat([survivor]),
      };
      combineOps.push({
        survivor,
        patch: { label: null, amount: merged.amount, per_person: merged.per_person, stop_id: null },
        restIds,
      });
    }
    setDraft(d);

    persist(
      (async () => {
        // Entries must be re-pointed/merged BEFORE the stops are deleted,
        // or the stop cascade would take the entries with it.
        await Promise.all(combineOps.map((op) => persistCombine(op.survivor, op.patch, op.restIds)));
        const persisted = stopIds.filter((id) => persistedStops.current.has(id));
        await api.deleteStops(persisted);
        stopIds.forEach((id) => persistedStops.current.delete(id));
        await api.updateTrip(trip.id, { mode: 'category' });
      })(),
    );
  };

  const stopActions: StopActions = {
    setStopCity: (id, city) => {
      const d = draftRef.current;
      setDraft({ ...d, stops: d.stops.map((s) => (s.id === id ? { ...s, city } : s)) });
      run(`stop:${id}`, () => persist(persistStop(id)));
    },
    setStopNights: (id, nights) => {
      const d = draftRef.current;
      setDraft({ ...d, stops: d.stops.map((s) => (s.id === id ? { ...s, nights } : s)) });
      run(`stop:${id}`, () => persist(persistStop(id)));
    },
    addStop: () => {
      const d = draftRef.current;
      const added = { id: api.newId(), city: '', nights: '', order_index: d.stops.length };
      setDraft({ ...d, stops: [...d.stops, added] });
      persist(persistStop(added.id));
    },
    removeStop: (id) => {
      const d = draftRef.current;
      if (d.stops.length <= 1) {
        // Zero stops in Route mode isn't allowed — behave like turning it off (§11).
        routeOff();
        return;
      }
      const stops = d.stops.filter((s) => s.id !== id).map((s, i) => ({ ...s, order_index: i }));
      const removedEntryIds = d.entries.filter((e) => e.stop_id === id).map((e) => e.id);
      setDraft({ ...d, stops, entries: d.entries.filter((e) => e.stop_id !== id) });
      persist(
        (async () => {
          await chain(id, async () => {
            if (persistedStops.current.has(id)) {
              await api.deleteStop(id); // cascades this stop's entries
              persistedStops.current.delete(id);
            }
          });
          removedEntryIds.forEach((eid) => persistedEntries.current.delete(eid));
          await api.reorderStops(stops.map((s) => ({ id: s.id, order_index: s.order_index })));
        })(),
      );
    },
    reorderStops: (from, to) => {
      const d = draftRef.current;
      const stops = [...d.stops];
      const [moved] = stops.splice(from, 1);
      stops.splice(to, 0, moved);
      const renumbered = stops.map((s, i) => ({ ...s, order_index: i }));
      setDraft({ ...d, stops: renumbered });
      persist(api.reorderStops(renumbered.map((s) => ({ id: s.id, order_index: s.order_index }))));
    },
    flushField: (key) => flush(key),
  };

  // ---- live summary + duplicate snapshot ----

  const summary = useMemo(() => summarize(draft), [draft]);
  const lastSummaryJson = useRef('');
  useEffect(() => {
    const json = JSON.stringify(summary);
    if (json !== lastSummaryJson.current) {
      lastSummaryJson.current = json;
      onSummary(trip.id, summary);
    }
  }, [summary, trip.id, onSummary]);

  useEffect(() => {
    registerSnapshot(trip.id, () => {
      const d = draftRef.current;
      return {
        name: d.name.trim() || null,
        type: d.type.trim() || null,
        days: d.days.trim() === '' ? null : parseIntOrNull(d.days),
        travelers: parseIntOrOne(d.travelers),
        mode: d.mode,
        stops: d.stops.map((s) => ({
          id: s.id,
          order_index: s.order_index,
          city: s.city.trim() || null,
          nights: parseIntOrNull(s.nights),
        })),
        entries: d.entries.map((e) => ({
          stop_id: e.stop_id,
          category: e.category,
          label: e.label,
          amount: parseAmount(e.amount),
          per_person: e.per_person,
          order_index: e.order_index,
        })),
      };
    });
    return () => registerSnapshot(trip.id, null);
  }, [trip.id, registerSnapshot]);

  // ---- render ----

  const scalable = useMemo(() => scalableEntries(draft), [draft]);
  const travelersNum = parseAmount(draft.travelers);

  const routeToggleStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '6px 11px',
    cursor: 'pointer',
    fontSize: 9.5,
    letterSpacing: '.07em',
    textTransform: 'uppercase',
    fontFamily: 'var(--fn)',
    flex: 'none',
    ...(draft.mode === 'route'
      ? {
          background: 'var(--accent)',
          color: 'var(--accent-ink)',
          fontWeight: 700,
          border: '1px solid transparent',
        }
      : { color: 'var(--muted)', background: 'transparent', border: '1px solid var(--line)' }),
  };

  return (
    <div>
      <article
        style={{
          background: 'var(--panel)',
          border: 'var(--card-border)',
          position: 'relative',
          boxShadow: 'var(--card-shadow)',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: -8,
            left: '50%',
            transform: 'translateX(-50%) rotate(-2deg)',
            width: 82,
            height: 17,
            background: 'rgba(226,64,43,.16)',
            border: '1px solid rgba(226,64,43,.4)',
            zIndex: 3,
          }}
        />

        <div style={{ padding: '14px 14px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
            <input
              placeholder="Trip name"
              value={draft.name}
              onChange={(e) => setTripField('name', e.target.value)}
              onBlur={() => flush('trip:name')}
              style={nameInput}
            />
            {isBest && (
              <span
                style={{
                  flex: 'none',
                  fontFamily: 'var(--fn)',
                  fontSize: 9,
                  fontWeight: 700,
                  letterSpacing: '.09em',
                  background: 'var(--accent)',
                  color: 'var(--accent-ink)',
                  padding: '3px 7px',
                  borderRadius: 3,
                  whiteSpace: 'nowrap',
                  alignSelf: 'center',
                }}
              >
                LOWEST
              </span>
            )}
            <button
              type="button"
              title="Duplicate this option"
              onClick={onDuplicate}
              disabled={!canDuplicate}
              style={{ ...iconButtonStyle, fontSize: 14, padding: '3px 2px', opacity: canDuplicate ? 1 : 0.35 }}
            >
              ⧉
            </button>
            <button type="button" title="Remove this option" onClick={onRemove} style={iconButtonStyle}>
              ×
            </button>
          </div>

          <input
            placeholder="type / tag — e.g. hostels + trains"
            value={draft.type}
            onChange={(e) => setTripField('type', e.target.value)}
            onBlur={() => flush('trip:type')}
            style={tagInput}
          />

          <div style={{ display: 'flex', gap: 7 }}>
            <div className="tl-box" style={fieldPill}>
              <input
                inputMode="numeric"
                placeholder="0"
                value={draft.days}
                onChange={(e) => setTripField('days', e.target.value)}
                onBlur={() => flush('trip:days')}
                style={pillInput}
              />
              <span style={pillLabel}>DAYS</span>
            </div>
            <div className="tl-box" style={fieldPill}>
              <input
                inputMode="numeric"
                placeholder="1"
                value={draft.travelers}
                onChange={(e) => setTripField('travelers', e.target.value)}
                onBlur={() => flush('trip:travelers')}
                style={pillInput}
              />
              <span style={pillLabel}>TRAVELERS</span>
            </div>
            <button
              type="button"
              style={routeToggleStyle}
              onClick={() => (draft.mode === 'route' ? routeOff() : routeOn())}
            >
              Route
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            borderTop: '1px solid var(--line)',
            borderBottom: '1px solid var(--line)',
            background: 'var(--panel2)',
          }}
        >
          <StatCell label="Total" value={formatMoney(summary.total)} emphasis />
          <StatCell label="Per day" value={summary.perDay != null ? formatMoney(summary.perDay) : '—'} />
          <StatCell
            label="Per person"
            value={summary.total > 0 ? formatMoney(summary.perPerson) : '—'}
            last
          />
        </div>

        {draft.mode === 'category' && (
          <div>
            {CATEGORIES.map((c) => (
              <CategorySection
                key={c.category}
                config={c}
                entries={entriesFor(draft, c.category, null)}
                stopId={null}
                subtotal={summary.catTotals[c.category]}
                actions={entryActions}
              />
            ))}
          </div>
        )}

        {draft.mode === 'route' && (
          <>
            <RouteStops
              stops={draft.stops}
              entriesFor={(category, stopId) => entriesFor(draft, category, stopId)}
              stopSubtotal={(stopId) => calcStopSubtotal(scalable, stopId, travelersNum)}
              entryActions={entryActions}
              stopActions={stopActions}
            />
            {/* 'Other' stays trip-level, underneath the stop list (§9) */}
            <CategorySection
              config={categoryConfig('other')}
              entries={entriesFor(draft, 'other', null)}
              stopId={null}
              subtotal={summary.catTotals.other}
              actions={entryActions}
            />
          </>
        )}
      </article>
    </div>
  );
}

function StatCell({
  label,
  value,
  emphasis,
  last,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  last?: boolean;
}) {
  return (
    <div
      style={{
        flex: emphasis ? 1.3 : 1,
        padding: '9px 12px',
        borderRight: last ? 'none' : '1px solid var(--line)',
      }}
    >
      <div
        style={{
          fontSize: 8.5,
          letterSpacing: '.09em',
          textTransform: 'uppercase',
          color: 'var(--muted)',
          marginBottom: 3,
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontFamily: 'var(--fn)',
          fontSize: emphasis ? 20 : 14,
          color: 'var(--ink)',
          fontWeight: emphasis ? 600 : 400,
        }}
      >
        {value}
      </div>
    </div>
  );
}

function parseIntOrNull(value: string): number | null {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

function parseIntOrOne(value: string): number {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 1;
}

const nameInput: CSSProperties = {
  flex: 1,
  minWidth: 0,
  background: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'var(--ink)',
  fontFamily: 'var(--fh)',
  fontSize: 20,
  padding: 0,
  letterSpacing: '.01em',
};

const tagInput: CSSProperties = {
  width: '100%',
  background: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'var(--muted)',
  fontFamily: 'var(--fb)',
  fontSize: 12,
  padding: '3px 0 0',
  marginBottom: 11,
};

const fieldPill: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  background: 'var(--field)',
  border: '1px solid var(--line)',
  padding: '6px 9px',
};

const pillInput: CSSProperties = {
  width: 30,
  background: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'var(--ink)',
  fontFamily: 'var(--fn)',
  fontSize: 14,
  padding: 0,
};

const pillLabel: CSSProperties = {
  color: 'var(--muted)',
  fontSize: 9.5,
  letterSpacing: '.06em',
};
