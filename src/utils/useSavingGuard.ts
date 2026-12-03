import { useRef, useState } from 'react';

/**
 * Impedisce invii ripetuti (es. doppio clic su "Salva") mentre un salvataggio è in corso.
 * Il ref blocca subito il secondo clic; lo stato serve a disabilitare il pulsante.
 */
export function useSavingGuard() {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);

  const runOnce = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await action();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return { saving, runOnce };
}
