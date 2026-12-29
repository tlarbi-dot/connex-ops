'use client';
import { useEffect, useRef } from 'react';
import { showDate, showDateTime, toIsoDate, toIsoDateTime } from '@/lib/format';
import { Icon } from './Icon';

/**
 * A date box that always reads DD/MM/YYYY (with HH:MM for a time), whatever the language of the computer or phone.
 * The browser's own date box follows the device and may show the month first. Its calendar is still there, behind the button.
 * The form sends what is written; the server reads it with toIsoDate / toIsoDateTime.
 * onIso = the value is kept by the parent (YYYY-MM-DD) instead of by the form.
 */
export function DateBox({ time = false, defaultValue, onIso, className, ...rest }: {
  time?: boolean; defaultValue?: string | null; onIso?: (iso: string) => void;
} & Omit<React.ComponentProps<'input'>, 'defaultValue' | 'type' | 'ref'>) {
  const box = useRef<HTMLInputElement>(null), pick = useRef<HTMLInputElement>(null);
  const show = time ? showDateTime : showDate, iso = time ? toIsoDateTime : toIsoDate;
  const start = show(defaultValue);

  // The parent changed the value ("Use it"): show it.
  useEffect(() => { if (onIso && box.current && document.activeElement !== box.current) box.current.value = start; }, [onIso, start]);

  const put = (v: string) => {
    const el = box.current!;
    el.value = v; el.setCustomValidity('');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  /** Tidies 5/1/27 to 05/01/2027, and says so when it is not a date. */
  const tidy = () => {
    const el = box.current!, v = el.value.trim();
    const ok = !v || iso(v);
    if (ok) { const t = show(iso(v)); if (t !== el.value) put(t); el.setCustomValidity(''); onIso?.(iso(v) ?? ''); return; }
    el.setCustomValidity(`Write the date as ${time ? 'DD/MM/YYYY HH:MM' : 'DD/MM/YYYY'}`);
    if (onIso) { el.reportValidity(); el.setCustomValidity(''); put(start); }
  };
  return (
    <span className={`datebox ${className ?? ''}`}>
      <input {...rest} ref={box} className="input" type="text" inputMode={time ? 'text' : 'numeric'} autoComplete="off" maxLength={16} placeholder={time ? 'DD/MM/YYYY HH:MM' : 'DD/MM/YYYY'} defaultValue={start}
        onInput={(e) => {
          const el = e.currentTarget; el.setCustomValidity('');
          // Slashes come by themselves on a phone's number pad.
          if ((e.nativeEvent as InputEvent).inputType === 'insertText' && el.selectionStart === el.value.length && /^(\d{2}|\d{2}\/\d{2})$/.test(el.value)) el.value += '/';
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') tidy(); }} onBlur={tidy} />
      <span className="datebtn"><Icon name="calendar" size={18} />
        <input ref={pick} type={time ? 'datetime-local' : 'date'} tabIndex={-1} aria-label="Open the calendar" disabled={rest.disabled}
          onClick={(e) => { const p = e.currentTarget; p.value = iso(box.current!.value)?.slice(0, 16) ?? ''; try { p.showPicker(); } catch { /* the browser opens it by itself */ } }}
          onChange={(e) => { put(show(e.currentTarget.value)); onIso?.(e.currentTarget.value); }} />
      </span>
    </span>
  );
}
