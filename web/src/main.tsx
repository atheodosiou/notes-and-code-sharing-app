import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles.css';
import { App } from './App';
import './lib/prefs';
import type { ApiError } from './lib/api';
import { keys } from './lib/queries';
import { ToastProvider } from './components/Toaster';

const queryClient: QueryClient = new QueryClient({
  // A session that ends while the app is open leads back to the sign-in page.
  queryCache: new QueryCache({
    onError: (err, query) => {
      if ((err as ApiError).status === 401 && query.queryKey[0] !== keys.me[0]) void queryClient.resetQueries({ queryKey: keys.me });
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Coming back to the tab (e.g. after editing at home) shows the latest.
      refetchOnWindowFocus: true,
      retry: 1,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
