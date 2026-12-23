import { useState } from 'react';

/** What was last drawn, and whether it went down to it. */
interface Drawn {
  value: number;
  emptying: boolean;
}

/**
 * Whether `value` went down at its last change: a charge's mark eases only as it empties (let go
 * of, or after its shot) and follows the game step by step as it fills. What was drawn before is
 * kept in state and compared while drawing, so it needs no effect.
 */
export function useEmptying(value: number): boolean {
  const [drawn, setDrawn] = useState<Drawn>({ value, emptying: false });

  if (drawn.value !== value) {
    setDrawn({ value, emptying: value < drawn.value });
  }

  return drawn.value === value ? drawn.emptying : value < drawn.value;
}
