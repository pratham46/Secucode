import { Link, useSearchParams } from 'react-router-dom';

// The same address with some parameters changed; '' removes one.
export function withParams(params: URLSearchParams, patch: Record<string, string>): string {
  const next = new URLSearchParams(params);
  for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
  return `?${next}`;
}

export function BackToPeople() {
  const [params] = useSearchParams();
  return <Link className="back" to={withParams(params, { person: '', view: '', added: '' })}>← People</Link>;
}
