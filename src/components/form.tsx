import { DateBox } from './DateBox';

type Opt = string | { value: string; label: string };
const ov = (o: Opt) => (typeof o === 'string' ? { value: o, label: o } : o);

export function Field({ label, name, type = 'text', defaultValue, required, placeholder, hint, step, min, wide, ...rest }: {
  label: string; name: string; type?: string; defaultValue?: string | number | null; required?: boolean; placeholder?: string;
  hint?: string; step?: string; min?: string; wide?: boolean; autoComplete?: string; disabled?: boolean;
}) {
  return (
    <label className={`fld ${wide ? 'wide' : ''}`}>
      <span>{label}{required && <span className="late" title="Must be filled in"> *</span>}</span>
      {type === 'textarea'
        ? <textarea name={name} defaultValue={defaultValue ?? ''} required={required} placeholder={placeholder} {...rest} />
        : type === 'date' || type === 'datetime-local'
        ? <DateBox name={name} time={type !== 'date'} defaultValue={defaultValue == null ? null : String(defaultValue)} required={required} {...rest} />
        : <input name={name} type={type} defaultValue={defaultValue ?? ''} required={required} placeholder={placeholder} step={step ?? (type === 'number' ? 'any' : undefined)} min={min} {...rest} />}
      {hint && <span className="stamp">{hint}</span>}
    </label>
  );
}

export function Select({ label, name, options, defaultValue, blank, required, wide, disabled }: {
  label: string; name: string; options: readonly Opt[]; defaultValue?: string | null; blank?: string; required?: boolean; wide?: boolean; disabled?: boolean;
}) {
  return (
    <label className={`fld ${wide ? 'wide' : ''}`}>
      <span>{label}{required && <span className="late" title="Must be filled in"> *</span>}</span>
      <select name={name} defaultValue={defaultValue ?? ''} required={required} disabled={disabled}>
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((o) => { const x = ov(o); return <option key={x.value} value={x.value}>{x.label}</option>; })}
      </select>
    </label>
  );
}

export function Check({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean | null }) {
  return (
    <label className="fld tick">
      <input type="checkbox" name={name} defaultChecked={!!defaultChecked} />
      {label}
    </label>
  );
}

export { Popover } from './Popover';

export const Back = ({ to }: { to: string }) => <input type="hidden" name="back" value={to} />;
