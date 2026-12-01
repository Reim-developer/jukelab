import { describe, expect, it } from 'vitest';
import { REACTION_MIN_MS, ReactionSampler } from '../src/reaction';

describe('ReactionSampler', () => {
  it('records no sample for an input before any telegraph', () => {
    const s = new ReactionSampler();
    s.onInput(100);
    expect(s.count()).toBe(0);
    expect(s.average()).toBeNull();
    expect(s.best()).toBeNull();
  });

  it('discards an input 30ms after the telegraph as a pre-input', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(1000);
    s.onInput(1030);
    expect(s.count()).toBe(0);
  });

  it('discards a 50ms input: below the visual-reaction floor', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(1000);
    s.onInput(1050);
    expect(s.count()).toBe(0);
    s.onInput(1200);
    expect(s.best()).toBe(200);
  });

  it('records an input 150ms after the telegraph', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(1000);
    s.onInput(1150);
    expect(s.count()).toBe(1);
    expect(s.average()).toBe(150);
    expect(s.best()).toBe(150);
  });

  it('keeps the telegraph open after a pre-input so a later input counts', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(1000);
    s.onInput(1020); // pre-input, discarded
    s.onInput(1185); // genuine reaction
    expect(s.count()).toBe(1);
    expect(s.best()).toBe(185);
  });

  it('accepts a sample exactly at the minimum threshold', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(0);
    s.onInput(REACTION_MIN_MS);
    expect(s.count()).toBe(1);
    expect(s.best()).toBe(REACTION_MIN_MS);
  });

  it('best is the minimum of valid samples, average covers valid only', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(0);
    s.onInput(200);
    s.onTelegraphStart(1000);
    s.onInput(1010); // pre-input, must not pollute the stats
    s.onInput(1120);
    s.onTelegraphStart(2000);
    s.onInput(2300);
    expect(s.count()).toBe(3);
    expect(s.best()).toBe(120);
    expect(s.average()).toBe(Math.round((200 + 120 + 300) / 3));
  });

  it('one input resolves every telegraph started before it', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(0);
    s.onTelegraphStart(100);
    s.onInput(250);
    expect(s.count()).toBe(2);
    expect(s.best()).toBe(150);
  });

  it('dropped telegraphs never record', () => {
    const s = new ReactionSampler();
    const id = s.onTelegraphStart(0);
    s.drop(id);
    s.onInput(500);
    expect(s.count()).toBe(0);
  });

  it('reset clears samples and pending telegraphs', () => {
    const s = new ReactionSampler();
    s.onTelegraphStart(0);
    s.onInput(150);
    s.onTelegraphStart(1000);
    s.reset();
    s.onInput(1200);
    expect(s.count()).toBe(0);
    expect(s.average()).toBeNull();
  });
});
