import { INTERVENTION_DATA_SCOPES, type InterventionDataScope } from './intervention-filters';
import './intervention-data-scope.css';

const LABELS: Record<InterventionDataScope, string> = {
  ALL: 'Tümü',
  BUSINESS: 'Gerçek veriler',
  DEMO: 'Demo',
};

export function InterventionDataScopeField({ value, onChange }: {
  value: InterventionDataScope;
  onChange: (value: InterventionDataScope) => void;
}) {
  return <label className="intervention-data-scope">
    <span>Veri kapsamı</span>
    <select value={value} onChange={event => {
      const selected = INTERVENTION_DATA_SCOPES.find(scope => scope === event.currentTarget.value);
      if (selected) onChange(selected);
    }}>
      {INTERVENTION_DATA_SCOPES.map(scope => <option key={scope} value={scope}>{LABELS[scope]}</option>)}
    </select>
  </label>;
}
