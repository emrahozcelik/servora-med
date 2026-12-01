import { Tabs } from 'antd';
import { Link } from 'react-router-dom';
import type { KeyboardEvent, ReactNode } from 'react';

export type SettingsTab = {
  key: string;
  label: string;
  to: string;
};

export type SettingsTabsProps = {
  items: SettingsTab[];
  activeKey: string;
  ariaLabel?: string;
  panelId?: string;
};

function focusTab(event: KeyboardEvent<HTMLAnchorElement>) {
  const links = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLAnchorElement>('[role="tab"]') ?? []);
  const current = links.indexOf(event.currentTarget);
  const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
  let target: HTMLAnchorElement | undefined;
  if (event.key === 'Home') target = links[0];
  if (event.key === 'End') target = links.at(-1);
  if (Object.hasOwn(offsets, event.key)) {
    target = links[(current + offsets[event.key as keyof typeof offsets] + links.length) % links.length];
  }
  if (target || event.key === ' ') event.preventDefault();
  target?.focus();
}

export function SettingsTabs({
  items,
  activeKey,
  ariaLabel,
  panelId,
}: SettingsTabsProps): ReactNode {
  if (panelId) return (
    <div className="servora-settings-tabs servora-settings-tabs--wrap" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <Link
          key={item.key}
          id={`${panelId}-${item.key}-tab`}
          role="tab"
          aria-selected={item.key === activeKey}
          aria-controls={`${panelId}-${item.key}`}
          tabIndex={item.key === activeKey ? 0 : -1}
          to={item.to}
          preventScrollReset
          onKeyDown={focusTab}
          onKeyUp={(event) => {
            if (event.key === ' ') {
              event.preventDefault();
              event.currentTarget.click();
            }
          }}
        >{item.label}</Link>
      ))}
    </div>
  );

  const tabItems = items.map((item) => ({
    key: item.key,
    label: <Link to={item.to}>{item.label}</Link>,
  }));

  return (
    <Tabs
      className="servora-settings-tabs"
      items={tabItems}
      activeKey={activeKey}
      aria-label={ariaLabel}
    />
  );
}
