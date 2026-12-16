import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useUnsavedChanges, type SameRecord } from './unsaved-changes';

/**
 * UI-GUARD-001 phase 5: generic "has the user changed this form?" tracking for
 * forms that keep no structural baseline of their own.
 *
 * The form's controls are serialized from the DOM, so controlled and
 * uncontrolled inputs are handled alike. Widgets that keep their value only in
 * React state (wheel date pickers, searchable selects, picked product rows)
 * are covered by passing that state as `values`. Until the user first
 * interacts with the form (`input`, `change`, `pointerdown` or `keydown`
 * inside it) the baseline follows every render, so values filled in by the
 * page itself (loaded records, async defaults) are never reported as edits.
 * After that the form is dirty while its controls or `values` differ from the
 * baseline; typing the original value back makes it clean.
 * `reset()` takes the current values as the new baseline after a stored save.
 * A newly mounted form element (for example a form re-keyed after a save)
 * starts clean.
 */
export function useFormChanges(values?: unknown) {
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const valuesKey = values === undefined ? '' : JSON.stringify(values);
  const valuesRef = useRef(valuesKey);
  valuesRef.current = valuesKey;
  const snapshot = useCallback((element: HTMLFormElement) => `${serializeForm(element)}\u0002${valuesRef.current}`, []);
  const baseline = useRef<string | null>(null);
  const edited = useRef(false);
  const [dirty, setDirty] = useState(false);

  const measure = useCallback(() => {
    if (!form) return;
    const current = snapshot(form);
    if (!edited.current || baseline.current === null) baseline.current = current;
    setDirty(edited.current && current !== baseline.current);
  }, [form, snapshot]);

  // Runs after every render: controlled inputs and added/removed rows change
  // the DOM through React, not through a user event.
  useLayoutEffect(measure);

  useLayoutEffect(() => {
    if (!form) {
      // The form left the page (closed, replaced by a result view): nothing to protect.
      baseline.current = null;
      edited.current = false;
      setDirty(false);
      return undefined;
    }
    baseline.current = snapshot(form);
    edited.current = false;
    setDirty(false);
    // The listener must not update React state itself: it runs before React
    // handles the same event, and a render at that point would put a
    // controlled field back to its old value and lose the keystroke. A
    // controlled change is measured by the render it causes; an uncontrolled
    // one by the measurement in the next task.
    let timer: number | undefined;
    const onEdit = () => {
      edited.current = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 0);
    };
    const events = ['input', 'change', 'pointerdown', 'keydown'] as const;
    for (const type of events) form.addEventListener(type, onEdit);
    return () => {
      window.clearTimeout(timer);
      for (const type of events) form.removeEventListener(type, onEdit);
    };
  }, [form, measure, snapshot]);

  const reset = useCallback(() => {
    edited.current = false;
    baseline.current = form ? snapshot(form) : null;
    setDirty(false);
  }, [form, snapshot]);

  return { ref: setForm, dirty, reset };
}

/** Values of every value-bearing control, in document order. */
export function serializeForm(form: HTMLFormElement): string {
  const parts: string[] = [];
  Array.from(form.elements).forEach((element, index) => {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement
      || element instanceof HTMLTextAreaElement)) return;
    const key = element.name || element.id || `#${index}`;
    if (element instanceof HTMLInputElement) {
      if (element.type === 'submit' || element.type === 'button' || element.type === 'reset') return;
      if (element.type === 'checkbox' || element.type === 'radio') {
        parts.push(`${key}:${element.value}=${element.checked ? 1 : 0}`);
        return;
      }
      if (element.type === 'file') {
        parts.push(`${key}=${Array.from(element.files ?? []).map((file) => `${file.name}/${file.size}`).join(',')}`);
        return;
      }
    }
    if (element instanceof HTMLSelectElement && element.multiple) {
      parts.push(`${key}=${Array.from(element.selectedOptions).map((option) => option.value).join(',')}`);
      return;
    }
    parts.push(`${key}=${element.value}`);
  });
  return parts.join('\u0001');
}

/**
 * A form that registers itself with the UI-GUARD-001 guard: `dirty` while
 * changed, `saving` while changed and `pending`. For in-page forms that close
 * on a successful save: the unmount ends the protection, and a leave held
 * during that save is cancelled (the user stays on the saved page).
 */
export function useGuardedForm(
  pending: boolean,
  label: string,
  { sameRecord, values }: { sameRecord?: SameRecord; values?: unknown } = {},
) {
  const changes = useFormChanges(values);
  const guard = useUnsavedChanges(changes.dirty ? (pending ? 'saving' : 'dirty') : null, label, sameRecord ? { sameRecord } : {});
  return { ...changes, guard };
}
