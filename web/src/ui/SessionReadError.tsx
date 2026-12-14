import { useEffect } from 'react';

import { ResultState } from './antd/ResultState';

// Only mounted for a current read. The shell owns single-flight identity
// checks and sign-out. Never replay a read or a write on its behalf.
export function SessionReadError({ onRevalidate, onRetry, headingLevel }: {
  onRevalidate?: () => void;
  onRetry: () => void;
  headingLevel?: 1 | 2;
}) {
  useEffect(() => { onRevalidate?.(); }, [onRevalidate]);
  return <ResultState status="warning" title="Oturum doğrulanamadı" headingLevel={headingLevel}
    description={<span className="text-muted">Oturumunuz sona ermiş olabilir. Giriş ekranı açılmazsa tekrar deneyin.</span>}
    action={<button className="secondary-button" type="button" onClick={onRetry}>Tekrar dene</button>} />;
}
