/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { meetingEffect } from './fixtures/meeting-declaration';
import { JobDecisionPanel } from '../src/jobs/JobDecisionPanel';
import type { SubmissionReadiness } from '../src/jobs/jobs-api';
import { deriveMeetingSubmitGate } from '../src/jobs/meeting-submit-gate';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ready: SubmissionReadiness = {
  evaluatedAt: '2026-12-15T10:00:00.000Z', ready: true,
  items: [
    { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
    { code: 'MEETING_TIME_VALID', state: 'met', field: 'meetingAt' },
    { code: 'MEETING_OUTCOME_VALID', state: 'met', field: 'outcome' },
    { code: 'MEETING_SUMMARY_PRESENT', state: 'met', field: 'meetingSummary' },
  ],
};
const meetingMissing: SubmissionReadiness = {
  ...ready, ready: false,
  items: ready.items.map((item) => item.field === 'customerId' ? item : { ...item, state: 'missing' as const }),
};
const customerInvalid: SubmissionReadiness = {
  ...ready, ready: false,
  items: ready.items.map((item) => item.field === 'customerId' ? { ...item, state: 'invalid' as const } : item),
};
const base = {
  type: 'SALES_MEETING' as const, status: 'IN_PROGRESS' as const,
  allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] as const,
  readiness: ready, draftDirty: false, writeUncertain: false, canEditMeeting: true,
};

describe('VISIT-SUBMIT-001 meeting submit gate', () => {
  it('requires the typed form both before a declaration and after a confirmed plan', () => {
    const blocked: SubmissionReadiness = {
      ...ready, ready: false, items: [{ code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'draft' }],
    };
    const confirmed: SubmissionReadiness = {
      ...ready, draftReadiness: { version: 3, cell: 'G14', fields: [], ready: true, confirmed: true, blocker: null,
        preview: meetingEffect(3, 'staff', 14) },
    };
    for (const readiness of [blocked, confirmed]) {
      expect(deriveMeetingSubmitGate({ ...base, readiness })).toMatchObject({
        kind: 'TYPED_FORM_REQUIRED', action: expect.anything(),
      });
    }
    const loaded = { ...base, readiness: confirmed, savedDeclaration: true };
    expect(deriveMeetingSubmitGate(loaded)).toBeNull();
    expect(deriveMeetingSubmitGate({ ...loaded, draftDirty: true })?.kind).toBe('DRAFT_DIRTY');
    expect(deriveMeetingSubmitGate({ ...loaded, writeUncertain: true })?.kind).toBe('WRITE_UNCERTAIN');
  });

  it('is open only for a ready, clean, confirmed meeting', () => {
    expect(deriveMeetingSubmitGate(base)).toBeNull();
  });

  it('does not apply outside an IN_PROGRESS SALES_MEETING that may be submitted', () => {
    expect(deriveMeetingSubmitGate({ ...base, type: 'GENERAL_TASK', readiness: meetingMissing })).toBeNull();
    expect(deriveMeetingSubmitGate({ ...base, type: 'PRODUCT_DELIVERY', readiness: null })).toBeNull();
    expect(deriveMeetingSubmitGate({ ...base, type: 'SALE', readiness: null })).toBeNull();
    expect(deriveMeetingSubmitGate({ ...base, type: 'WEEKLY_REPORT', readiness: null })).toBeNull();
    expect(deriveMeetingSubmitGate({ ...base, status: 'REVISION_REQUESTED', readiness: null })).toBeNull();
    expect(deriveMeetingSubmitGate({ ...base, allowedCommands: ['CANCEL'], readiness: null })).toBeNull();
  });

  it('guides to the meeting editor when a meeting requirement is not met', () => {
    expect(deriveMeetingSubmitGate({ ...base, readiness: meetingMissing })).toEqual({
      kind: 'MEETING_RESULT_MISSING',
      message: 'Kontrole göndermek için önce görüşme sonucunu kaydedin.',
      action: { label: 'Görüşme sonucunu gir' },
    });
  });

  it('blocks without an editor action when a non-meeting requirement is not met', () => {
    expect(deriveMeetingSubmitGate({ ...base, readiness: customerInvalid })).toMatchObject({
      kind: 'REQUIREMENTS_MISSING', action: null,
    });
  });

  it('fails safe when readiness is missing', () => {
    expect(deriveMeetingSubmitGate({ ...base, readiness: null })).toMatchObject({
      kind: 'READINESS_UNKNOWN', action: null,
    });
    expect(deriveMeetingSubmitGate({ ...base, readiness: undefined })?.kind).toBe('READINESS_UNKNOWN');
  });

  it('blocks a dirty draft even when the saved record is ready', () => {
    expect(deriveMeetingSubmitGate({ ...base, draftDirty: true })).toEqual({
      kind: 'DRAFT_DIRTY',
      message: 'Kaydedilmemiş görüşme değişiklikleri var. Kontrole göndermeden önce kaydedin.',
      action: { label: 'Düzenlemeye devam et' },
    });
  });

  it('puts an unresolved meeting write first, then the draft, then readiness', () => {
    expect(deriveMeetingSubmitGate({
      ...base, writeUncertain: true, draftDirty: true, readiness: null,
    })).toMatchObject({ kind: 'WRITE_UNCERTAIN', action: { label: 'Kaydı incele' } });
    expect(deriveMeetingSubmitGate({ ...base, draftDirty: true, readiness: meetingMissing })?.kind)
      .toBe('DRAFT_DIRTY');
  });

  it('offers no editor action to a viewer who cannot edit the meeting result', () => {
    expect(deriveMeetingSubmitGate({ ...base, readiness: meetingMissing, canEditMeeting: false }))
      .toMatchObject({ kind: 'MEETING_RESULT_MISSING', action: null });
  });
});

describe('VISIT-SUBMIT-001 JobDecisionPanel submit gate', () => {
  let host: HTMLDivElement;
  let root: Root;
  const submit = {
    command: 'SUBMIT_FOR_APPROVAL' as const, label: 'Kontrole gönder', consequence: '', successMessage: '',
  };
  const cancel = { command: 'CANCEL' as const, label: 'İşi iptal et', consequence: '', successMessage: '' };

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  function buttons() {
    return Array.from(host.querySelectorAll('button')).map((button) => ({
      text: button.textContent?.trim(), disabled: button.disabled,
      primary: button.classList.contains('primary-button'),
      describedBy: button.getAttribute('aria-describedby'),
    }));
  }

  async function render(submitGate: Parameters<typeof JobDecisionPanel>[0]['submitGate'], onCommand = vi.fn()) {
    await act(async () => root.render(<JobDecisionPanel
      primary={submit}
      secondary={[cancel]}
      recordEditAction={null}
      pending={false}
      startLocationCaptureEnabled={false}
      submitGate={submitGate}
      onCommand={onCommand}
    />));
  }

  it('keeps Kontrole gönder as the enabled primary when there is no gate', async () => {
    await render(null);
    expect(buttons()[0]).toMatchObject({ text: 'Kontrole gönder', disabled: false, primary: true });
    expect(host.querySelector('#submit-gate-reason')).toBeNull();
  });

  it('moves the guidance action into the primary slot and disables a described Kontrole gönder', async () => {
    const onAction = vi.fn();
    const onCommand = vi.fn();
    await render({ message: 'Kontrole göndermek için önce görüşme sonucunu kaydedin.', actionLabel: 'Görüşme sonucunu gir', onAction }, onCommand);
    const reason = host.querySelector('#submit-gate-reason');
    expect(reason?.textContent).toBe('Kontrole göndermek için önce görüşme sonucunu kaydedin.');
    expect(reason?.getAttribute('role')).toBe('status');
    expect(buttons()).toEqual([
      { text: 'Görüşme sonucunu gir', disabled: false, primary: true, describedBy: 'submit-gate-reason' },
      { text: 'Kontrole gönder', disabled: true, primary: false, describedBy: 'submit-gate-reason' },
      { text: 'İşi iptal et', disabled: false, primary: false, describedBy: null },
    ]);
    expect(host.querySelectorAll('.primary-button')).toHaveLength(1);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-submit-gate-action]')!.click());
    expect(onAction).toHaveBeenCalledWith(host.querySelector('[data-submit-gate-action]'));
    expect(onCommand).not.toHaveBeenCalled();
  });

  it('keeps a disabled primary Kontrole gönder with its reason when no action can help', async () => {
    await render({ message: 'Kontrole hazırlık maddeleri tamamlanmadan gönderilemez.', actionLabel: null });
    expect(buttons()[0]).toEqual({
      text: 'Kontrole gönder', disabled: true, primary: true, describedBy: 'submit-gate-reason',
    });
    expect(buttons()[1]).toMatchObject({ text: 'İşi iptal et', disabled: false });
  });

  it('reuses the primary DOM node when the gate lifts so returning focus lands on Kontrole gönder', async () => {
    await render({ message: 'x', actionLabel: 'Görüşme sonucunu gir', onAction: vi.fn() });
    const before = host.querySelector('.primary-button');
    await render(null);
    const after = host.querySelector('.primary-button');
    expect(after).toBe(before);
    expect(after?.textContent?.trim()).toBe('Kontrole gönder');
  });
});
