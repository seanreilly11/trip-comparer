import type { CSSProperties } from 'react';
import { CATEGORIES } from '../../lib/categories';
import type { TripSummary } from '../../lib/draft';
import { formatMoney } from '../../lib/format';

interface Props {
  /** Summaries of trips with a non-empty name, in trip order (spec §6). */
  named: TripSummary[];
  /** How many trips exist overall — for the empty-state prompt wording. */
  totalTrips: number;
}

/**
 * Comparison section (spec §8): bar chart of totals + category-by-category
 * breakdown table, cheapest trip flagged. Hidden behind a prompt until at
 * least two trips are named (spec §11).
 */
export function ComparisonView({ named, totalTrips }: Props) {
  const ready = named.length >= 2;

  const withCost = named.filter((s) => s.total > 0);
  const minTotal = withCost.length ? Math.min(...withCost.map((s) => s.total)) : 0;
  const maxTotal = Math.max(1, ...named.map((s) => s.total));
  const isBest = (s: TripSummary) => s.total > 0 && s.total === minTotal;

  let prompt = '';
  if (named.length === 0) {
    prompt = 'Give at least two trip options a name to see them compared side by side.';
  } else if (named.length === 1) {
    prompt =
      totalTrips === 1
        ? 'One option named so far. Add a second trip to compare totals, per-day and per-person costs.'
        : 'One option named so far. Name a second trip to compare totals, per-day and per-person costs.';
  }

  const dash = (v: number) => (v > 0 ? formatMoney(v) : '—');

  return (
    <section
      style={{
        marginTop: 24,
        background: 'var(--panel)',
        border: 'var(--card-border)',
        padding: '16px 16px 18px',
        boxShadow: 'var(--card-shadow)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 15,
          flexWrap: 'wrap',
        }}
      >
        <h2
          style={{
            margin: 0,
            fontFamily: 'var(--fh)',
            fontSize: 17,
            letterSpacing: '.04em',
            color: 'var(--ink)',
            textTransform: 'uppercase',
          }}
        >
          Comparison
        </h2>
        {ready && (
          <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--fn)' }}>
            {named.length} options
          </span>
        )}
      </div>

      {!ready && (
        <div
          style={{
            padding: '30px 16px',
            textAlign: 'center',
            border: '1px dashed var(--line)',
          }}
        >
          <div
            style={{
              fontFamily: 'var(--fn)',
              fontSize: 13,
              color: 'var(--muted)',
              maxWidth: 360,
              margin: '0 auto',
              lineHeight: 1.5,
            }}
          >
            {prompt}
          </div>
        </div>
      )}

      {ready && (
        <div>
          {/* bar chart */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginBottom: 22 }}>
            {named.map((s, i) => {
              const best = isBest(s);
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                  <span
                    style={{
                      width: 130,
                      flex: 'none',
                      fontSize: 12,
                      color: 'var(--ink)',
                      fontFamily: 'var(--fb)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {s.name}
                  </span>
                  <div
                    style={{
                      flex: 1,
                      height: 22,
                      background: 'var(--panel2)',
                      border: '1px solid var(--line)',
                      borderRadius: 3,
                      overflow: 'hidden',
                      position: 'relative',
                    }}
                  >
                    <div
                      style={{
                        width: `${(s.total / maxTotal) * 100}%`,
                        height: '100%',
                        background: best ? 'var(--accent)' : 'var(--muted)',
                        transition: 'width .25s ease',
                        minWidth: s.total > 0 ? 2 : 0,
                      }}
                    />
                  </div>
                  <span
                    style={{
                      width: 78,
                      flex: 'none',
                      textAlign: 'right',
                      fontFamily: 'var(--fn)',
                      fontSize: 13,
                      fontWeight: best ? 700 : 400,
                      color: best ? 'var(--accent)' : 'var(--ink)',
                    }}
                  >
                    {s.total > 0 ? formatMoney(s.total) : '—'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* breakdown table */}
          <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: 'var(--fn)' }}>
              <thead>
                <tr>
                  <th style={{ ...thLabel }} />
                  {named.map((s, i) => (
                    <th
                      key={i}
                      style={{
                        textAlign: 'right',
                        padding: '7px 9px',
                        fontSize: 11,
                        fontFamily: 'var(--fh)',
                        letterSpacing: '.02em',
                        color: isBest(s) ? 'var(--accent)' : 'var(--ink)',
                        fontWeight: 700,
                        borderBottom: `2px solid ${isBest(s) ? 'var(--accent)' : 'var(--line)'}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((c) => (
                  <tr key={c.category}>
                    <td style={labelCell(false)}>{c.label}</td>
                    {named.map((s, i) => (
                      <td key={i} style={valueCell(isBest(s), false)}>
                        {dash(s.catTotals[c.category])}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td style={labelCell(true)}>Total</td>
                  {named.map((s, i) => (
                    <td key={i} style={valueCell(isBest(s), true)}>
                      {formatMoney(s.total)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td style={labelCell(true)}>Per day</td>
                  {named.map((s, i) => (
                    <td key={i} style={valueCell(isBest(s), false)}>
                      {s.perDay != null && s.total > 0 ? formatMoney(s.perDay) : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td style={labelCell(true)}>Per person</td>
                  {named.map((s, i) => (
                    <td key={i} style={valueCell(isBest(s), false)}>
                      {s.total > 0 ? formatMoney(s.perPerson) : '—'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

const thLabel: CSSProperties = {
  textAlign: 'left',
  padding: '7px 9px',
  fontSize: 9,
  letterSpacing: '.06em',
  textTransform: 'uppercase',
  color: 'var(--muted)',
  fontWeight: 600,
  borderBottom: '1px solid var(--line)',
  whiteSpace: 'nowrap',
};

const labelCell = (emph: boolean): CSSProperties => ({
  textAlign: 'left',
  padding: '6px 9px',
  fontSize: emph ? 11 : 11.5,
  fontFamily: 'var(--fb)',
  color: emph ? 'var(--ink)' : 'var(--muted)',
  fontWeight: emph ? 700 : 500,
  letterSpacing: emph ? '.04em' : 0,
  textTransform: emph ? 'uppercase' : 'none',
  borderBottom: '1px solid var(--line)',
  whiteSpace: 'nowrap',
});

const valueCell = (bestCol: boolean, emph: boolean): CSSProperties => ({
  textAlign: 'right',
  padding: '6px 9px',
  fontSize: 12.5,
  fontFamily: 'var(--fn)',
  color: bestCol ? 'var(--accent)' : 'var(--ink)',
  fontWeight: emph ? 700 : bestCol ? 600 : 400,
  borderBottom: '1px solid var(--line)',
  whiteSpace: 'nowrap',
  background: bestCol ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
});
