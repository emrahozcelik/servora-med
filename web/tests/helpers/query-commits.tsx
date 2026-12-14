import { Profiler, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

// Sample the committed DOM before passive effects. Checking only after act()
// would miss a stale page that the loading effect immediately replaces.
export function QueryCommits({ children, sample }: {
  children: ReactNode;
  sample: (search: string) => void;
}) {
  const { search } = useLocation();
  return <Profiler id="query" onRender={() => sample(search)}>{children}</Profiler>;
}
