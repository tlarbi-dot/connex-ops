'use client';
import { useEffect, useRef } from 'react';
import { useFormStatus } from 'react-dom';

/** The save button of every form. While it works it says so and cannot be pressed twice; afterwards it closes the dialog it is in. */
export function SubmitButton({ busy = 'Saving…', children, disabled, ...rest }: { busy?: string } & React.ComponentProps<'button'>) {
  const { pending, data } = useFormStatus();
  const ref = useRef<HTMLButtonElement>(null), was = useRef(false);
  useEffect(() => {
    // A save that never arrived keeps its dialog open (see SendForm).
    if (was.current && !pending && !ref.current?.form?.dataset.lost) ref.current?.closest('dialog')?.close();
    was.current = pending;
  }, [pending]);
  const mine = pending && (!rest.name || data?.get(rest.name) === rest.value);
  return <button {...rest} ref={ref} type="submit" disabled={disabled || pending} aria-busy={mine || undefined}>{mine ? busy : children}</button>;
}
