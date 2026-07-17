import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import {
  addTrip,
  duplicateTrip,
  fetchComparison,
  getOrCreateComparison,
  removeTrip,
  updateTrip,
  type TripTreeSnapshot,
} from '../../lib/api';
import { ensureSession } from '../../lib/auth';
import type { TripSummary } from '../../lib/draft';
import { formatMoney } from '../../lib/format';
import { isSupabaseConfigured } from '../../lib/supabase';
import { ComparisonView } from './ComparisonView';
import { useSaveStatus } from './saveStatus';
import { TripCard } from './TripCard';
import {
  dashedButtonStyle,
  navBtnStyle,
  reviewBtnStyle,
  stepperNumStyle,
  stepperPillStyle,
} from './ui';

/** Soft cap on trips per comparison (spec §8: 2–5, soft not hard). */
const MAX_TRIPS = 5;

type View = 'focus' | 'all';

export function Comparator() {
  const queryClient = useQueryClient();
  const { track } = useSaveStatus();

  const [view, setView] = useState<View>('focus');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<string, TripSummary>>({});
  const snapshotGetters = useRef(new Map<string, () => TripTreeSnapshot>());

  const handleSummary = useCallback((tripId: string, summary: TripSummary) => {
    setSummaries((prev) => ({ ...prev, [tripId]: summary }));
  }, []);

  const registerSnapshot = useCallback(
    (tripId: string, getter: (() => TripTreeSnapshot) | null) => {
      if (getter) snapshotGetters.current.set(tripId, getter);
      else snapshotGetters.current.delete(tripId);
    },
    [],
  );

  const bootstrap = useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const userId = await ensureSession();
      const comparisonId = await getOrCreateComparison(userId);
      return { userId, comparisonId };
    },
    enabled: isSupabaseConfigured,
    staleTime: Infinity,
  });

  const comparisonId = bootstrap.data?.comparisonId;

  const comparison = useQuery({
    queryKey: ['comparison', comparisonId],
    queryFn: () => fetchComparison(comparisonId as string),
    enabled: Boolean(comparisonId),
  });

  const trips = comparison.data?.trips ?? [];
  const effectiveActiveId = trips.some((t) => t.id === activeId)
    ? (activeId as string)
    : (trips[0]?.id ?? null);
  const activeIndex = trips.findIndex((t) => t.id === effectiveActiveId);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['comparison', comparisonId] });

  const addTripMutation = useMutation({
    mutationFn: () => {
      const nextIndex = trips.length ? Math.max(...trips.map((t) => t.order_index)) + 1 : 0;
      return track(addTrip(comparisonId as string, nextIndex));
    },
    onSuccess: (row) => {
      void invalidate();
      setActiveId(row.id);
      setView('focus');
    },
  });

  const removeTripMutation = useMutation({
    mutationFn: (tripId: string) => track(removeTrip(tripId)),
    onSuccess: () => void invalidate(),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (tripId: string) => {
      const source = trips.find((t) => t.id === tripId);
      const getSnapshot = snapshotGetters.current.get(tripId);
      if (!source || !getSnapshot) throw new Error('Nothing to duplicate');
      return track(
        (async () => {
          // Make room right after the original, then insert the copy there.
          const after = trips.filter((t) => t.order_index > source.order_index);
          await Promise.all(
            after.map((t) => updateTrip(t.id, { order_index: t.order_index + 1 })),
          );
          return duplicateTrip(comparisonId as string, getSnapshot(), source.order_index + 1);
        })(),
      );
    },
    onSuccess: (newTripId) => {
      void invalidate();
      setActiveId(newTripId);
      setView('focus');
    },
  });

  // ---- cross-trip figures (design: LOWEST eligibility needs ≥2 trips with cost) ----
  const totals = trips.map((t) => summaries[t.id]?.total ?? 0);
  const withCost = totals.filter((t) => t > 0);
  const bestEligible = withCost.length >= 2;
  const minTotal = withCost.length ? Math.min(...withCost) : 0;
  const isBestTrip = (tripId: string) => {
    const total = summaries[tripId]?.total ?? 0;
    return bestEligible && total > 0 && total === minTotal;
  };

  const namedSummaries = trips
    .map((t) => summaries[t.id])
    .filter((s): s is TripSummary => Boolean(s && s.name !== ''));

  const canAdd = trips.length < MAX_TRIPS;

  return (
    <div style={{ padding: '20px 18px 64px' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        <Header />

        {!isSupabaseConfigured && <ConfigNotice />}

        {isSupabaseConfigured && (bootstrap.isLoading || bootstrap.isError) && (
          <StatusBlock>
            {bootstrap.isError
              ? `Couldn't start a session: ${errorMessage(bootstrap.error)}`
              : 'Starting your session…'}
          </StatusBlock>
        )}

        {isSupabaseConfigured && bootstrap.isSuccess && (
          <>
            {comparison.isLoading && <StatusBlock>Loading your comparison…</StatusBlock>}
            {comparison.isError && (
              <StatusBlock>
                Couldn't load your comparison: {errorMessage(comparison.error)}
              </StatusBlock>
            )}

            {comparison.isSuccess && trips.length === 0 && (
              <EmptyState
                onAdd={() => addTripMutation.mutate()}
                adding={addTripMutation.isPending}
              />
            )}

            {comparison.isSuccess && trips.length > 0 && (
              <>
                {view === 'focus' && (
                  <div style={{ marginBottom: 14 }}>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 8,
                        alignItems: 'stretch',
                        marginBottom: 11,
                      }}
                    >
                      {trips.map((t, i) => {
                        const active = t.id === effectiveActiveId;
                        const s = summaries[t.id];
                        return (
                          <button
                            key={t.id}
                            type="button"
                            style={stepperPillStyle(active)}
                            onClick={() => {
                              setActiveId(t.id);
                              setView('focus');
                            }}
                          >
                            <span style={stepperNumStyle(active)}>{i + 1}</span>
                            <span
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: 0,
                                lineHeight: 1.25,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11.5,
                                  color: 'var(--ink)',
                                  fontFamily: 'var(--fb)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  maxWidth: 150,
                                }}
                              >
                                {s?.name || `Option ${i + 1}`}
                              </span>
                              <span
                                style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--fn)' }}
                              >
                                {formatMoney(s?.total ?? 0)}
                              </span>
                            </span>
                            {isBestTrip(t.id) && (
                              <span
                                title="Lowest total"
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: 'var(--accent)',
                                  flex: 'none',
                                  alignSelf: 'center',
                                }}
                              />
                            )}
                          </button>
                        );
                      })}
                      {canAdd && (
                        <button
                          type="button"
                          onClick={() => addTripMutation.mutate()}
                          disabled={addTripMutation.isPending}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '0 13px',
                            border: '1px dashed var(--line)',
                            cursor: 'pointer',
                            color: 'var(--muted)',
                            fontFamily: 'var(--fn)',
                            fontSize: 12,
                            background: 'transparent',
                          }}
                        >
                          + Add
                        </button>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 10.5,
                        letterSpacing: '.07em',
                        textTransform: 'uppercase',
                        color: 'var(--muted)',
                        fontFamily: 'var(--fb)',
                      }}
                    >
                      Editing option {activeIndex + 1} of {trips.length}
                    </div>
                  </div>
                )}

                <div
                  style={
                    view === 'focus'
                      ? { maxWidth: 560 }
                      : {
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                          gap: 14,
                          alignItems: 'start',
                        }
                  }
                >
                  {trips.map((trip) => (
                    <div
                      key={trip.id}
                      style={
                        view === 'focus' && trip.id !== effectiveActiveId
                          ? { display: 'none' }
                          : undefined
                      }
                    >
                      <TripCard
                        trip={trip}
                        isBest={isBestTrip(trip.id)}
                        canDuplicate={canAdd && !duplicateMutation.isPending}
                        onRemove={() => removeTripMutation.mutate(trip.id)}
                        onDuplicate={() => duplicateMutation.mutate(trip.id)}
                        onSummary={handleSummary}
                        registerSnapshot={registerSnapshot}
                      />
                    </div>
                  ))}
                </div>

                {view === 'focus' && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 9,
                      marginTop: 16,
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      type="button"
                      style={navBtnStyle(activeIndex > 0)}
                      onClick={() => activeIndex > 0 && setActiveId(trips[activeIndex - 1].id)}
                    >
                      ◀ Previous
                    </button>
                    <button
                      type="button"
                      style={navBtnStyle(activeIndex < trips.length - 1)}
                      onClick={() =>
                        activeIndex < trips.length - 1 && setActiveId(trips[activeIndex + 1].id)
                      }
                    >
                      Next ▶
                    </button>
                    <span style={{ flex: 1, minWidth: 12 }} />
                    <button type="button" style={reviewBtnStyle} onClick={() => setView('all')}>
                      Review all {trips.length} {trips.length === 1 ? 'option' : 'options'} →
                    </button>
                  </div>
                )}

                {view === 'all' && (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginTop: 14,
                        flexWrap: 'wrap',
                      }}
                    >
                      <button type="button" style={navBtnStyle(true)} onClick={() => setView('focus')}>
                        ◀ Back to editing one at a time
                      </button>
                      {canAdd && (
                        <button
                          type="button"
                          onClick={() => addTripMutation.mutate()}
                          disabled={addTripMutation.isPending}
                          style={dashedButtonStyle}
                        >
                          + Add trip option{' '}
                          <span style={{ color: 'var(--muted)' }}>
                            ({trips.length}/{MAX_TRIPS})
                          </span>
                        </button>
                      )}
                    </div>

                    <ComparisonView named={namedSummaries} totalTrips={trips.length} />
                  </>
                )}
              </>
            )}
          </>
        )}

        <div
          style={{
            marginTop: 14,
            fontSize: 10.5,
            color: 'var(--muted)',
            fontFamily: 'var(--fn)',
            letterSpacing: '.02em',
            opacity: 0.7,
          }}
        >
          Every total, per-day and per-person figure recalculates live as you type. Nothing to
          submit.
        </div>
      </div>
    </div>
  );
}

function Header() {
  const { state, savedAt } = useSaveStatus();

  let label = 'Saved automatically';
  if (state === 'saving') label = 'Saving…';
  else if (state === 'error') label = 'Save failed — will retry on next edit';
  else if (state === 'saved' && savedAt) {
    label = `Saved · ${new Date(savedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }

  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 16,
        flexWrap: 'wrap',
        marginBottom: 18,
        paddingBottom: 14,
        borderBottom: '1px solid var(--line)',
      }}
    >
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <span
            style={{ width: 20, height: 20, background: 'var(--accent)', display: 'inline-block' }}
          />
          <a
            href="/"
            style={{
              fontFamily: 'var(--fh)',
              fontSize: 22,
              letterSpacing: '.04em',
              textTransform: 'uppercase',
              color: 'var(--ink)',
              textDecoration: 'none',
            }}
          >
            Trip Ledger
          </a>
        </div>
        <div
          style={{
            fontSize: 12.5,
            color: 'var(--muted)',
            marginTop: 6,
            maxWidth: 540,
            fontFamily: 'var(--fb)',
          }}
        >
          Enter the real cost of each option. See which trip is actually cheaper — and exactly why.
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: state === 'error' ? 'var(--muted)' : 'var(--accent)',
            display: 'inline-block',
          }}
        />
        <span
          style={{
            fontSize: 10.5,
            color: 'var(--muted)',
            fontFamily: 'var(--fn)',
            letterSpacing: '.02em',
          }}
        >
          {label}
        </span>
      </div>
    </header>
  );
}

function EmptyState({ onAdd, adding }: { onAdd: () => void; adding: boolean }) {
  return (
    <div
      style={{
        padding: '44px 20px',
        textAlign: 'center',
        border: '1px dashed var(--line)',
        background: 'var(--panel)',
      }}
    >
      <div
        style={{
          fontFamily: 'var(--fn)',
          fontSize: 13,
          color: 'var(--muted)',
          maxWidth: 380,
          margin: '0 auto 18px',
          lineHeight: 1.5,
        }}
      >
        No trip options yet. Add your first one — a name, how many days and travelers, and a rough
        cost per category.
      </div>
      <button
        type="button"
        onClick={onAdd}
        disabled={adding}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          background: 'var(--accent)',
          color: 'var(--accent-ink)',
          fontFamily: 'var(--fn)',
          fontWeight: 700,
          fontSize: 13,
          letterSpacing: '.02em',
          padding: '11px 18px',
          border: 'var(--card-border)',
          boxShadow: 'var(--card-shadow)',
        }}
      >
        + Add your first trip
      </button>
    </div>
  );
}

function StatusBlock({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        padding: '30px 16px',
        textAlign: 'center',
        border: '1px dashed var(--line)',
        fontFamily: 'var(--fn)',
        fontSize: 13,
        color: 'var(--muted)',
      }}
    >
      {children}
    </div>
  );
}

function ConfigNotice() {
  return (
    <div
      style={{
        padding: '24px 20px',
        border: 'var(--card-border)',
        background: 'var(--panel)',
        boxShadow: 'var(--card-shadow)',
        fontFamily: 'var(--fn)',
        fontSize: 13,
        color: 'var(--ink)',
        lineHeight: 1.6,
      }}
    >
      <strong>Supabase isn't configured yet.</strong>
      <div style={{ color: 'var(--muted)', marginTop: 8 }}>
        Copy <code>.env.example</code> to <code>.env</code> and fill in{' '}
        <code>PUBLIC_SUPABASE_URL</code> and <code>PUBLIC_SUPABASE_ANON_KEY</code> from your Supabase
        project (Settings → API), then restart the dev server.
      </div>
    </div>
  );
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
