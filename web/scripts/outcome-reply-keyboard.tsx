import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OutcomeReview, useOutcomeReview } from '../src/jobs/OutcomeReview';
import type { JobCard } from '../src/jobs/jobs-api';
import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import '../src/styles.css';

const job = {
  id: 'job', version: 3, assignee: { name: 'Görevli' },
  type: 'PRODUCT_DELIVERY', status: 'NEW', outcomeReader: true,
} as JobCard;

function Reply() {
  const review = useOutcomeReview(job, true);
  return <OutcomeReview job={job} review={review} disabled={false}
    setBusy={() => {}} onUnknown={() => {}} onCommitted={async () => {}} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><RealtimeProvider eventSourceFactory={() => null}><Reply /></RealtimeProvider></StrictMode>,
);
