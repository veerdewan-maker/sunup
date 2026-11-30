import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { Exercise } from '../types';
import { FormCheckButton } from '../screens/FormCheck';

// three.js is only downloaded the first time someone opens a demo.
const Demo3D = lazy(() => import('./Demo3D'));

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p className="muted small">The 3D demo could not load, so follow the steps below.</p> : this.props.children;
  }
}

/** An animated 3D figure doing the exercise, with the written how-to underneath. */
export function ExerciseDemo({ ex }: { ex: Exercise }) {
  return (
    <div className="demo-wrap">
      <Guard>
        <Suspense fallback={<div className="demo3d-canvas demo3d-loading">Loading demo…</div>}>
          <Demo3D ex={ex} />
        </Suspense>
      </Guard>
      <p className="how">{ex.how}</p>
      <FormCheckButton ex={ex} />
    </div>
  );
}
