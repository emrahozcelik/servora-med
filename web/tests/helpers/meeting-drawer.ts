import { act } from 'react';

export async function openMeetingDrawer(host: ParentNode) {
  if (host.querySelector('.meeting-result-form')) return;
  const trigger = Array.from(host.querySelectorAll<HTMLButtonElement>('.meeting-summary-header button'))
    .find((button) => !button.disabled);
  if (trigger) await act(async () => trigger.click());
}
