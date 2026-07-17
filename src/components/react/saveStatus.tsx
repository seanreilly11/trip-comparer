import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface SaveStatusValue {
  state: SaveState;
  savedAt: number | null;
  /** Wrap any persistence promise so the header reflects saving / saved / error. */
  track: <T>(work: Promise<T>) => Promise<T>;
}

const SaveStatusContext = createContext<SaveStatusValue | null>(null);

export function SaveStatusProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const inFlight = useRef(0);

  const track = useCallback(async <T,>(work: Promise<T>): Promise<T> => {
    inFlight.current += 1;
    setState('saving');
    try {
      const result = await work;
      inFlight.current -= 1;
      if (inFlight.current === 0) {
        setSavedAt(Date.now());
        setState('saved');
      }
      return result;
    } catch (err) {
      inFlight.current = Math.max(0, inFlight.current - 1);
      setState('error');
      throw err;
    }
  }, []);

  const value = useMemo(() => ({ state, savedAt, track }), [state, savedAt, track]);
  return <SaveStatusContext.Provider value={value}>{children}</SaveStatusContext.Provider>;
}

export function useSaveStatus(): SaveStatusValue {
  const ctx = useContext(SaveStatusContext);
  if (!ctx) throw new Error('useSaveStatus must be used within a SaveStatusProvider');
  return ctx;
}
