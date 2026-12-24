import { EditorView } from '@codemirror/view';
import { render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { CodeEditor } from './CodeEditor';

const fire = (target: Element, type: string) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('CodeEditor', () => {
  it('shows the code and labels the editable area', () => {
    const { container } = render(<CodeEditor value={'print(1)'} language="Python" label="Your code" />);
    const content = container.querySelector('.cm-content')!;
    expect(content.textContent).toContain('print(1)');
    expect(content.getAttribute('aria-label')).toBe('Your code');
  });

  it('blocks clipboard, drop and the context menu when locked', () => {
    const { container } = render(<CodeEditor value="" language="Python" label="Code" locked />);
    const content = container.querySelector('.cm-content')!;
    for (const type of ['paste', 'copy', 'cut', 'drop', 'contextmenu']) expect(fire(content, type)).toBe(true);
  });

  it('keeps what is typed on a slow computer', async () => {
    function Page() {
      const [code, setCode] = useState('');
      for (const end = performance.now() + 15; performance.now() < end;); // longer than React's 5 ms slice, so keys get in between render and effects
      return <><CodeEditor value={code} language="Python" onChange={setCode} label="Code" /><output>{code}</output></>;
    }
    const { container } = render(<Page />);
    const editor = EditorView.findFromDOM(container.querySelector('.cm-editor')!)!;
    const output = container.querySelector('output')!;
    const type = (text: string) => editor.dispatch({ changes: { from: editor.state.doc.length, insert: text } });
    // The next key arrives right after the page shows the first one, before React has run its effects.
    const next = new MutationObserver(() => { if (output.textContent === 'f') { next.disconnect(); type('o'); } });
    next.observe(output, { childList: true, characterData: true, subtree: true });
    type('f');
    await waitFor(() => expect(output.textContent).not.toBe('f'));
    await new Promise(r => setTimeout(r, 50));
    expect([editor.state.doc.toString(), output.textContent]).toEqual(['fo', 'fo']);
  });

  it('leaves the context menu alone when not locked', () => {
    const { container } = render(<CodeEditor value="" language="Python" label="Code" />);
    expect(fire(container.querySelector('.cm-content')!, 'contextmenu')).toBe(false);
  });
});
