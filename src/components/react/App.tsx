import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SaveStatusProvider } from './saveStatus';
import { Comparator } from './Comparator';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30_000,
    },
  },
});

/** Root of the comparator island. */
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SaveStatusProvider>
        <Comparator />
      </SaveStatusProvider>
    </QueryClientProvider>
  );
}
