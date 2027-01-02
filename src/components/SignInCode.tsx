'use client';
import { useActionState } from 'react';
import { connectPhone, enterCode, type Connect } from '@/app/code-actions';
import { Icon } from './Icon';
import { SubmitButton } from './SubmitButton';

const Problem = ({ text }: { text?: string }) => (text ? <div className="callout red" role="alert"><Icon name="alert" /> <span>{text}</span></div> : null);
const CodeBox = () => <label className="fld">6-number code<input name="code" className="code-box" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus /></label>;

export function EnterCode() {
  const [s, send] = useActionState(enterCode, {});
  return (
    <form action={send} className="stack">
      <Problem text={s.err} />
      <CodeBox />
      <SubmitButton className="btn acc" busy="Checking…">Continue</SubmitButton>
    </form>
  );
}

export function ConnectPhone({ label = 'Connect my phone' }: { label?: string }) {
  const [s, send] = useActionState<Connect, FormData>(connectPhone, {});
  return (
    <form action={send} className="stack">
      {!s.id ? <><Problem text={s.err} /><div><SubmitButton className="btn acc" busy="One moment…">{label}</SubmitButton></div></> : <>
        <ol className="code-steps">
          <li>On your phone, install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b>. Both are free.</li>
          <li>In that app press <b>+</b>, choose to scan a QR code, and point the camera at this square.
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.qr} alt="QR code to scan with the authenticator app" width={190} height={190} className="code-qr" />
            <details><summary>Using only this phone, or the camera does not work?</summary><p className="small">Choose “Enter a setup key” in the app. Account: CONNEX. Key:</p><code className="mono code-key">{s.key}</code></details></li>
          <li>Type the 6 numbers the app shows. They change every 30 seconds.</li>
        </ol>
        <Problem text={s.err} />
        <CodeBox />
        <div><SubmitButton className="btn acc" busy="Checking…">Finish</SubmitButton></div>
      </>}
    </form>
  );
}
