import type { Draft, DraftValue, Issues } from '../lib/case-draft';
import { read } from '../lib/case-draft';
import { sentence } from '../lib/format';

export interface FormBinding {
  draft: Draft;
  issues: Issues;
  onChange: (path: string, value: DraftValue) => void;
}

interface Props {
  form: FormBinding;
  path: string;
  label: string;
  type?: 'text' | 'email' | 'date' | 'number';
  options?: readonly string[];
}

export function FormField({ form, path, label, type = 'text', options }: Props) {
  const value = read(form.draft, path);
  const issue = form.issues[path];
  const id = `field-${path.replaceAll('.', '-')}`;

  if (typeof value === 'boolean') {
    return (
      <label className="checkbox">
        <input
          type="checkbox"
          checked={value}
          onChange={(e) => form.onChange(path, e.target.checked)}
        />
        {label}
      </label>
    );
  }

  const shared = {
    id,
    value: typeof value === 'object' ? '' : (value ?? ''),
    'aria-invalid': Boolean(issue),
    'aria-describedby': issue ? `${id}-issue` : undefined,
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select {...shared} onChange={(e) => form.onChange(path, e.target.value)}>
          {options.map((option) => (
            <option key={option} value={option}>
              {sentence(option)}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...shared}
          type={type}
          onChange={(e) => {
            const text = e.target.value;
            form.onChange(path, type === 'number' && text !== '' ? Number(text) : text);
          }}
        />
      )}
      {issue && (
        <span id={`${id}-issue`} className="field-issue">
          {issue}
        </span>
      )}
    </div>
  );
}
