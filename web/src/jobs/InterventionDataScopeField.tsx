import { INTERVENTION_DATA_SCOPES, INTERVENTION_DATA_SCOPE_LABELS, type InterventionDataScope } from './intervention-filters';
import './intervention-data-scope.css';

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
      {INTERVENTION_DATA_SCOPES.map(scope => <option key={scope} value={scope}>{INTERVENTION_DATA_SCOPE_LABELS[scope]}</option>)}
    </select>
  </label>;
}
