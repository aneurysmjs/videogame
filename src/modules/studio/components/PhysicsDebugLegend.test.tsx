import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import { PhysicsDebugLegend } from '@/modules/studio/components/PhysicsDebugLegend';
import { STUDIO_MESSAGES } from '@/modules/studio/hooks/useStudioTranslation';

describe('PhysicsDebugLegend', () => {
  it("says what the colours are in the studio's own text, in English", () => {
    render(<PhysicsDebugLegend />);

    const legend = screen.getByRole('region', {
      name: STUDIO_MESSAGES.en['editor.physics_debug.label'],
    });

    expect(legend).toHaveTextContent(STUDIO_MESSAGES.en['editor.physics_debug.sight']);
  });

  it('and in the language of the page', () => {
    render(
      <I18nextProvider i18n={getI18n('ru')}>
        <PhysicsDebugLegend />
      </I18nextProvider>,
    );

    const legend = screen.getByRole('region', {
      name: STUDIO_MESSAGES.ru['editor.physics_debug.label'],
    });

    expect(legend).toHaveTextContent(STUDIO_MESSAGES.ru['editor.physics_debug.colliders']);
    expect(legend).not.toHaveTextContent('editor.physics_debug');
  });
});
