import { Icon } from '../../components/Icon';
import {
  COMMUNITY_RULES,
  COMMUNITY_RULES_ACCEPT,
  COMMUNITY_RULES_ENFORCEMENT,
  COMMUNITY_RULES_INTRO,
  COMMUNITY_RULES_PRIVACY,
  COMMUNITY_RULES_TITLE,
} from '../../lib/communityRules';
import { useState } from 'react';
import { api } from '../../lib/api';
import { setState, useApp } from '../../store/appStore';

export function RulesModal() {
  const show = useApp((s) => s.phase === 'app' && s.showRules);
  const [busy, setBusy] = useState(false);
  if (!show) return null;
  const accept = async () => {
    setBusy(true);
    await api.post('/api/me/rules').catch(() => {});
    setBusy(false);
    setState({ showRules: false });
  };
  return (
    <div className="rules-overlay" role="dialog" aria-labelledby="rules-title">
      <div className="rules-card" id="rules-modal">
        <div className="rules-head">
          <img src="/logo.svg" alt="" />
          <h2 id="rules-title">{COMMUNITY_RULES_TITLE}</h2>
          <p>{COMMUNITY_RULES_INTRO}</p>
        </div>
        <ul className="rules-list">
          {COMMUNITY_RULES.map((rule) => (
            <li key={rule}>
              <span className="rules-x">
                <Icon name="x" size={14} />
              </span>
              {rule}
            </li>
          ))}
        </ul>
        <div className="rules-warning">
          <Icon name="eye" size={18} />
          <span>{COMMUNITY_RULES_PRIVACY}</span>
        </div>
        <div className="rules-warning danger">
          <Icon name="shield" size={18} />
          <span>{COMMUNITY_RULES_ENFORCEMENT}</span>
        </div>
        <button className="btn rules-accept" id="rules-accept" disabled={busy} onClick={accept}>
          {COMMUNITY_RULES_ACCEPT}
        </button>
      </div>
    </div>
  );
}
