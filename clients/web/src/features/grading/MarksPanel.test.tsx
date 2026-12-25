import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { GradeDto } from '../../api/types';
import { MarksForm } from './MarksPanel';

const grade = (manualMarks: number | null, comment: string | null) => ({ manualMarks, comment, autoMarks: 4, maxMarks: 10 }) as GradeDto;
const save = { mutate: vi.fn(), error: null, isError: false, isPending: false, isSuccess: false };

test('a comment being typed survives the refresh after saving the marks; untouched fields follow the server', () => {
  const { rerender } = render(<MarksForm grade={grade(null, null)} save={save} />);
  const marks = screen.getByLabelText<HTMLInputElement>('Marks by hand'), comment = screen.getByLabelText<HTMLTextAreaElement>('Comment for the student');
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save marks' });
  fireEvent.change(marks, { target: { value: '8.0' } });
  fireEvent.submit(marks.form!);
  expect(save.mutate).toHaveBeenCalledWith({ marks: 8, comment: null });
  fireEvent.change(comment, { target: { value: 'Good' } });
  rerender(<MarksForm grade={grade(8, null)} save={save} />);
  expect(comment.value).toBe('Good');
  expect(button.disabled).toBe(false);

  rerender(<MarksForm grade={grade(8, 'Good')} save={save} />);
  expect(button.disabled).toBe(true);
  rerender(<MarksForm grade={grade(6, 'See me')} save={save} />); // someone else
  expect(comment.value).toBe('See me');
});
