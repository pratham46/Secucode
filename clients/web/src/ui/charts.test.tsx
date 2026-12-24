import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LineChart, ticksFor, type Point } from './charts';

const points: Point[] = [40, 60, null, 80].map((value, i) => ({ name: `Week ${i}`, short: `${i}`, value, detail: 'd' }));

describe('charts', () => {
  it('uses round steps that cover the highest value', () => {
    expect(ticksFor(100)).toEqual([0, 50, 100]);
    expect(ticksFor(7)).toEqual([0, 2, 4, 6, 8]);
    expect(ticksFor(3)).toEqual([0, 1, 2, 3]);
    expect(ticksFor(0)).toEqual([0]);
    for (const max of [1, 9, 23, 87, 141, 999]) {
      const t = ticksFor(max);
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(max);
      expect(t.length).toBeLessThanOrEqual(5);
    }
  });

  it('breaks the line where there is no value, and reads out positions by keyboard', () => {
    const { container } = render(<LineChart points={points} max={100} unit="%" label="Averages" />);
    expect(container.querySelector('path')!.getAttribute('d')).toBe('M0.5 60L1.5 40M3.5 20');
    const plot = screen.getByRole('img', { name: 'Averages' });
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(screen.getByText('40%')).toBeTruthy();
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(screen.getByText('No marks')).toBeTruthy();
    fireEvent.keyDown(plot, { key: 'Escape' });
    expect(screen.queryByText('No marks')).toBeNull();
  });
});
