import { describe, expect, it } from 'vitest';
import { EXERCISES } from '../data/exercises';
import { poseAt } from './Demo3D';
import { demoFor } from './poses';

describe('exercise demos', () => {
  it('every exercise has an animation with finite joint angles all the way through', () => {
    for (const ex of EXERCISES) {
      const demo = demoFor(ex);
      expect(demo.frames.length, ex.id).toBeGreaterThanOrEqual(2);
      expect(demo.seconds).toBeGreaterThan(0);
      for (let k = 0; k <= 20; k++) {
        const p = poseAt(demo, (k / 20 - 0.3) * demo.seconds * 1.5);
        for (const [key, v] of Object.entries(p)) expect(Number.isFinite(v), `${ex.id} ${key}`).toBe(true);
      }
    }
  });
  it('gives barbell lifts a bar and dumbbell lifts dumbbells', () => {
    const by = (id: string) => demoFor(EXERCISES.find((e) => e.id === id)!);
    expect(by('back-squat').props).toContain('barBack');
    expect(by('deadlift').props).toContain('barHands');
    expect(by('db-curl').props).toContain('dumbbells');
    expect(by('pull-up').props).toContain('pullBar');
    expect(by('bench-press').props).toContain('bench');
    expect(by('push-up').props).not.toContain('bench');
  });
});
