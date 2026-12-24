import { describe, expect, it } from 'vitest';
import { pinchZoomFactor, resolveActionKey } from '../src/ui/input';

describe('F4: keyboard shortcut mapping', () => {
  it('maps the documented tactical keys', () => {
    expect(resolveActionKey(' ', 'Space')).toBe('pause_or_start');
    expect(resolveActionKey('1', 'Digit1')).toBe('speed_1');
    expect(resolveActionKey('4', 'Digit4')).toBe('speed_4');
    expect(resolveActionKey('Tab', 'Tab')).toBe('next_unit');
    expect(resolveActionKey('f', 'KeyF')).toBe('follow');
    expect(resolveActionKey('Home', 'Home')).toBe('overview');
    expect(resolveActionKey('+', 'Equal')).toBe('zoom_in');
    expect(resolveActionKey('-', 'Minus')).toBe('zoom_out');
    expect(resolveActionKey('q', 'KeyQ')).toBe('next_formation');
    expect(resolveActionKey('e', 'KeyE')).toBe('prev_formation');
    expect(resolveActionKey('h', 'KeyH')).toBe('toggle_hold_fire');
    expect(resolveActionKey('g', 'KeyG')).toBe('toggle_ai');
    expect(resolveActionKey('Delete', 'Delete')).toBe('clear_target');
    expect(resolveActionKey('Escape', 'Escape')).toBe('escape');
  });

  it('returns null for unbound keys', () => {
    expect(resolveActionKey('z', 'KeyZ')).toBeNull();
    expect(resolveActionKey('Enter', 'Enter')).toBeNull();
  });

  it('falls back to the key character when the code is missing', () => {
    expect(resolveActionKey('2', '')).toBe('speed_2');
    expect(resolveActionKey('4', 'Unidentified')).toBe('speed_4');
  });
});

describe('F4: pinch zoom factor', () => {
  it('zooms in when fingers spread and out when they close', () => {
    expect(pinchZoomFactor(100, 150)).toBeCloseTo(0.6667, 3);
    expect(pinchZoomFactor(150, 100)).toBeCloseTo(1.5, 3);
  });

  it('ignores degenerate distances and clamps extreme jumps', () => {
    expect(pinchZoomFactor(0, 100)).toBe(1);
    expect(pinchZoomFactor(100, 0)).toBe(1);
    expect(pinchZoomFactor(100, 1000)).toBe(0.5);
    expect(pinchZoomFactor(1000, 100)).toBe(2);
  });
});
