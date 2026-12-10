import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import * as Toast from '@radix-ui/react-toast';
import { Check } from 'lucide-react';

interface ToastOptions {
  action?: { label: string; onClick: () => void };
  icon?: 'check' | 'none';
}
interface ToastItem extends ToastOptions {
  id: number;
  message: string;
}

const Ctx = createContext<(message: string, opts?: ToastOptions) => void>(() => {});

/** Small messages at the bottom: "Copied", "Moved to Trash · Undo". */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const show = useCallback((message: string, opts: ToastOptions = {}) => {
    setToasts((list) => [...list.slice(-2), { id: Date.now() + Math.random(), message, icon: 'check', ...opts }]);
  }, []);
  const remove = (id: number) => setToasts((list) => list.filter((t) => t.id !== id));

  return (
    <Ctx.Provider value={show}>
      <Toast.Provider swipeDirection="down" duration={4000}>
        {children}
        {toasts.map((t) => (
          <Toast.Root key={t.id} className="toast" duration={t.action ? 6000 : 3000} onOpenChange={(open) => !open && remove(t.id)}>
            {t.icon === 'check' && !t.action && <Check size={16} strokeWidth={2.4} aria-hidden />}
            <Toast.Title className="toast__title">{t.message}</Toast.Title>
            {t.action && (
              <Toast.Action altText={t.action.label} asChild>
                <button className="toast__action" onClick={t.action.onClick}>
                  {t.action.label}
                </button>
              </Toast.Action>
            )}
          </Toast.Root>
        ))}
        <Toast.Viewport className="toast-viewport" />
      </Toast.Provider>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
