import { useMutation } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../../api/client';
import { Button, Checkbox, ErrorBar, TextField } from '../../ui';
import { Dialog } from '../../ui/Dialog';

export const textOf = (d: FormData, name: string) => String(d.get(name) ?? '').trim();
export const secretOf = (d: FormData, name: string) => String(d.get(name) ?? ''); // passwords are never trimmed
export const idOf = (d: FormData, name: string) => Number(d.get(name)) || null;

// A form with native, uncontrolled inputs named after the API's fields. The server's messages land next to the field they are
// about; the ones without a field on this form go in the bar.
export function useForm<T>(save: (data: FormData) => Promise<T>, onSaved?: (result: T) => void) {
  const m = useMutation({ mutationFn: save, onSuccess: onSaved, gcTime: 0 }); // the data may hold a password: forget it with the form
  const errors = (m.error instanceof ApiError && m.error.errors) || {};
  const elsewhere = Object.entries(errors).filter(([field]) => !m.variables?.has(field)).flatMap(([, messages]) => messages);
  const barError = elsewhere.length > 0 ? new ApiError(400, 'Not saved.', elsewhere.join(' ')) : Object.keys(errors).length > 0 ? null : m.error;
  return {
    busy: m.isPending,
    reset: m.reset,
    error: (field: string): string | undefined => errors[field]?.[0],
    bar: barError && <ErrorBar error={barError} />,
    onSubmit: (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!m.isPending) m.mutate(new FormData(e.currentTarget));
    },
  };
}

// A dialog with one form (or just a question). It stays mounted, so closing returns the focus to where it was; its inputs start fresh each time.
export function FormDialog({ open, title, action, variant = 'primary', onClose, onSubmit, children }: {
  open: boolean; title: string; action: string; variant?: 'primary' | 'danger';
  onClose(): void; onSubmit(data: FormData): Promise<unknown>; children: ReactNode | ((error: (field: string) => string | undefined) => ReactNode);
}) {
  const id = useId();
  const form = useForm(onSubmit, onClose);
  const { reset } = form;
  useEffect(() => { if (open) reset(); }, [open, reset]);
  const close = () => { if (!form.busy) onClose(); };
  return (
    <Dialog open={open} title={title} onClose={close}
      actions={<>
        <Button onClick={close} disabled={form.busy}>Cancel</Button>
        <Button type="submit" form={id} variant={variant} busy={form.busy}>{action}</Button>
      </>}>
      <form id={id} className="stack" onSubmit={form.onSubmit}>
        {typeof children === 'function' ? children(form.error) : children}
        {form.bar}
      </form>
    </Dialog>
  );
}

// A password or PIN somebody has to get right (and often pass on), so it can be shown.
export function SecretField({ label, name, error, hint, pin = false, required = true, autoFocus }: {
  label: string; name: string; error?: string; hint?: string; pin?: boolean; required?: boolean; autoFocus?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="secret">
      <TextField label={label} name={name} type={show ? 'text' : 'password'} error={error} hint={hint} required={required} autoFocus={autoFocus}
        autoComplete={pin ? 'off' : 'new-password'} spellCheck={false}
        {...(pin ? { inputMode: 'numeric' as const, pattern: '[0-9]{4,6}', maxLength: 6, title: '4 to 6 digits' } : { minLength: 6 })} />
      <Checkbox label={pin ? 'Show PIN' : 'Show password'} checked={show} onChange={setShow} />
    </div>
  );
}
