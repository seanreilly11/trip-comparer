import type { CSSProperties } from 'react';

/**
 * Style helpers ported 1:1 from the Trip Ledger design prototype
 * (Trip Ledger.dc.html): segmented /pers|total pills, Combined/Itemized tabs,
 * stepper pills, nav + review buttons.
 */

const SEG_BASE: CSSProperties = {
  padding: '2px 6px',
  fontSize: 10,
  lineHeight: '15px',
  cursor: 'pointer',
  fontFamily: 'var(--fn)',
  letterSpacing: '.01em',
  userSelect: 'none',
  whiteSpace: 'nowrap',
  border: 'none',
};

export const segStyle = (active: boolean): CSSProperties =>
  active
    ? { ...SEG_BASE, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 700 }
    : { ...SEG_BASE, color: 'var(--muted)', background: 'transparent' };

const TAB_BASE: CSSProperties = {
  padding: '3px 9px',
  fontSize: 9.5,
  letterSpacing: '.06em',
  textTransform: 'uppercase',
  cursor: 'pointer',
  fontFamily: 'var(--fn)',
  borderRadius: 4,
  lineHeight: '15px',
  userSelect: 'none',
  border: 'none',
};

export const tabStyle = (active: boolean): CSSProperties =>
  active
    ? { ...TAB_BASE, background: 'var(--accent)', color: 'var(--accent-ink)', fontWeight: 700 }
    : { ...TAB_BASE, color: 'var(--muted)', background: 'transparent' };

export const stepperPillStyle = (active: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 9,
  padding: '7px 12px 7px 8px',
  cursor: 'pointer',
  border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
  background: active ? 'var(--panel)' : 'transparent',
  boxShadow: active ? 'var(--card-shadow)' : 'none',
  userSelect: 'none',
  fontFamily: 'inherit',
  textAlign: 'left',
});

export const stepperNumStyle = (active: boolean): CSSProperties => ({
  width: 20,
  height: 20,
  flex: 'none',
  borderRadius: 4,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'var(--fn)',
  fontSize: 11,
  fontWeight: 700,
  background: active ? 'var(--accent)' : 'var(--panel2)',
  color: active ? 'var(--accent-ink)' : 'var(--muted)',
  border: `1px solid ${active ? 'transparent' : 'var(--line)'}`,
});

export const navBtnStyle = (enabled: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '9px 14px',
  border: '1px solid var(--line)',
  fontFamily: 'var(--fn)',
  fontSize: 12,
  letterSpacing: '.03em',
  cursor: enabled ? 'pointer' : 'default',
  color: enabled ? 'var(--ink)' : 'var(--muted)',
  opacity: enabled ? 1 : 0.35,
  background: 'transparent',
  userSelect: 'none',
});

export const reviewBtnStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '9px 16px',
  border: '1px solid transparent',
  fontFamily: 'var(--fn)',
  fontSize: 12,
  letterSpacing: '.03em',
  cursor: 'pointer',
  color: 'var(--accent-ink)',
  background: 'var(--accent)',
  fontWeight: 700,
  userSelect: 'none',
};

export const dashedButtonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 7,
  cursor: 'pointer',
  border: '1px dashed var(--line)',
  background: 'transparent',
  padding: '9px 15px',
  color: 'var(--ink)',
  fontFamily: 'var(--fn)',
  fontSize: 12,
  letterSpacing: '.03em',
};

export const iconButtonStyle: CSSProperties = {
  cursor: 'pointer',
  color: 'var(--muted)',
  fontSize: 16,
  flex: 'none',
  padding: '1px 3px',
  lineHeight: 1,
  background: 'transparent',
  border: 'none',
};

export const amountBoxStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  flex: 1,
  minWidth: 0,
  background: 'var(--field)',
  border: '1px solid var(--line)',
  padding: '8px 10px',
};

export const amountInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  background: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'var(--ink)',
  fontFamily: 'var(--fn)',
  fontSize: 14,
  padding: 0,
};

export const segGroupStyle: CSSProperties = {
  display: 'inline-flex',
  border: '1px solid var(--line)',
  borderRadius: 5,
  overflow: 'hidden',
  flex: 'none',
};

export const presetChipStyle: CSSProperties = {
  cursor: 'pointer',
  fontSize: 10,
  fontFamily: 'var(--fn)',
  color: 'var(--muted)',
  border: '1px dashed var(--line)',
  borderRadius: 20,
  padding: '3px 9px',
  background: 'transparent',
};
