import type { CategoryConfig, Preset } from '../../lib/categories';
import { PRESETS } from '../../lib/categories';
import type { Category } from '../../lib/database.types';
import type { DraftEntry } from '../../lib/draft';
import { CURRENCY, formatMoney } from '../../lib/format';
import {
  amountBoxStyle,
  amountInputStyle,
  iconButtonStyle,
  presetChipStyle,
  segGroupStyle,
  segStyle,
  tabStyle,
} from './ui';

/** Everything a category block can do; implemented by TripCard (spec §12). */
export interface EntryActions {
  setMode(category: Category, stopId: string | null, mode: 'combined' | 'itemized'): void;
  setCombinedAmount(category: Category, stopId: string | null, value: string): void;
  setEntryPer(id: string, per: boolean): void;
  setPerForPairing(category: Category, stopId: string | null, per: boolean): void;
  setItemLabel(id: string, label: string): void;
  setItemAmount(id: string, amount: string): void;
  removeItem(id: string): void;
  addItem(category: Category, stopId: string | null): void;
  applyPreset(category: Category, stopId: string | null, preset: Preset): void;
  flushField(key: string): void;
}

interface Props {
  config: CategoryConfig;
  entries: DraftEntry[];
  stopId: string | null;
  subtotal: number;
  actions: EntryActions;
}

/** Itemized = any labeled row exists, or more than one row (spec §4: row count). */
export function isItemized(entries: DraftEntry[]): boolean {
  return entries.some((e) => e.label !== null) || entries.length > 1;
}

/**
 * One cost category: Combined/Itemized tabs, the combined input or the
 * itemized line list, per-row /pers|total pills, and ballpark preset chips
 * (Accommodation + Food only, spec §7).
 */
export function CategorySection({ config, entries, stopId, subtotal, actions }: Props) {
  const itemized = isItemized(entries);
  const combined = entries.find((e) => e.label === null) ?? null;
  const presets = PRESETS[config.category];

  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '11px 14px' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 9,
        }}
      >
        <span
          style={{
            fontSize: 10,
            letterSpacing: '.09em',
            textTransform: 'uppercase',
            color: 'var(--ink)',
            fontWeight: 600,
            fontFamily: 'var(--fb)',
          }}
        >
          {config.label}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              display: 'inline-flex',
              gap: 2,
              background: 'var(--panel2)',
              border: '1px solid var(--line)',
              borderRadius: 6,
              padding: 2,
            }}
          >
            <button
              type="button"
              style={tabStyle(!itemized)}
              onClick={() => actions.setMode(config.category, stopId, 'combined')}
            >
              Combined
            </button>
            <button
              type="button"
              style={tabStyle(itemized)}
              onClick={() => actions.setMode(config.category, stopId, 'itemized')}
            >
              Itemized
            </button>
          </div>
          <span
            style={{
              fontFamily: 'var(--fn)',
              fontSize: 13,
              color: 'var(--ink)',
              minWidth: 44,
              textAlign: 'right',
            }}
          >
            {subtotal > 0 ? formatMoney(subtotal) : '—'}
          </span>
        </div>
      </div>

      {!itemized && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <div className="tl-box" style={amountBoxStyle}>
            <span style={{ color: 'var(--muted)', fontFamily: 'var(--fn)', fontSize: 13 }}>
              {CURRENCY}
            </span>
            <input
              inputMode="decimal"
              placeholder="0"
              value={combined?.amount ?? ''}
              onChange={(e) => actions.setCombinedAmount(config.category, stopId, e.target.value)}
              onBlur={() => combined && actions.flushField(`entry:${combined.id}`)}
              style={amountInputStyle}
            />
          </div>
          <PerToggle
            per={combined ? combined.per_person : config.defaultPerPerson}
            onChange={(per) =>
              combined
                ? actions.setEntryPer(combined.id, per)
                : actions.setPerForPairing(config.category, stopId, per)
            }
          />
        </div>
      )}

      {itemized && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {entries.map((item) => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                placeholder="Label"
                value={item.label ?? ''}
                onChange={(e) => actions.setItemLabel(item.id, e.target.value)}
                onBlur={() => actions.flushField(`entry:${item.id}`)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'var(--field)',
                  border: '1px solid var(--line)',
                  padding: '7px 9px',
                  outline: 'none',
                  color: 'var(--ink)',
                  fontFamily: 'var(--fb)',
                  fontSize: 12.5,
                }}
              />
              <div
                className="tl-box"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  width: 92,
                  flex: 'none',
                  background: 'var(--field)',
                  border: '1px solid var(--line)',
                  padding: '7px 9px',
                }}
              >
                <span style={{ color: 'var(--muted)', fontFamily: 'var(--fn)', fontSize: 12 }}>
                  {CURRENCY}
                </span>
                <input
                  inputMode="decimal"
                  placeholder="0"
                  value={item.amount}
                  onChange={(e) => actions.setItemAmount(item.id, e.target.value)}
                  onBlur={() => actions.flushField(`entry:${item.id}`)}
                  style={{ ...amountInputStyle, width: '100%', fontSize: 13 }}
                />
              </div>
              <PerToggle per={item.per_person} onChange={(per) => actions.setEntryPer(item.id, per)} />
              <button
                type="button"
                onClick={() => actions.removeItem(item.id)}
                style={{ ...iconButtonStyle, fontSize: 15, padding: '2px 3px' }}
              >
                ×
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => actions.addItem(config.category, stopId)}
              style={{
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
              + line item
            </button>
            <span style={{ fontFamily: 'var(--fn)', fontSize: 11, color: 'var(--muted)' }}>
              subtotal {subtotal > 0 ? formatMoney(subtotal) : '—'}
            </span>
          </div>
        </div>
      )}

      {presets && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 5,
            marginTop: 9,
            alignItems: 'center',
          }}
        >
          <span
            style={{
              fontSize: 9,
              letterSpacing: '.06em',
              textTransform: 'uppercase',
              color: 'var(--muted)',
              fontFamily: 'var(--fn)',
            }}
          >
            ballpark
          </span>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              title="Rough starting point, not live pricing — tap to apply"
              onClick={() => actions.applyPreset(config.category, stopId, p)}
              style={presetChipStyle}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PerToggle({ per, onChange }: { per: boolean; onChange: (per: boolean) => void }) {
  return (
    <div style={segGroupStyle}>
      <button type="button" style={segStyle(per)} onClick={() => onChange(true)}>
        /pers
      </button>
      <button type="button" style={segStyle(!per)} onClick={() => onChange(false)}>
        total
      </button>
    </div>
  );
}
