import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getI18n } from '@/lib/i18n';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { type Look, LOOK_FIELDS, TONE_CURVES } from '@/modules/game/lib/look';
import { LookSection } from '@/modules/studio/components/LookSection';
import { STUDIO_MESSAGES } from '@/modules/studio/hooks/useStudioTranslation';

const english: Record<string, string> = STUDIO_MESSAGES.en;

/** A look that is no file's: every number off the project's, on a curve that is not its own. */
const OTHER: Look = {
  curve: DEFAULT_LOOK.curve === 'aces' ? 'agx' : 'aces',
  exposure: DEFAULT_LOOK.exposure + 0.5,
  environment: DEFAULT_LOOK.environment + 0.5,
  sky: DEFAULT_LOOK.sky + 0.5,
  sun: DEFAULT_LOOK.sun + 0.5,
  bounce: DEFAULT_LOOK.bounce + 0.5,
  bloom: DEFAULT_LOOK.bloom + 0.5,
  bloomRadius: DEFAULT_LOOK.bloomRadius + 0.25,
  bloomThreshold: DEFAULT_LOOK.bloomThreshold + 0.5,
  occlusion: DEFAULT_LOOK.occlusion - 0.25,
  contrast: DEFAULT_LOOK.contrast + 0.2,
  saturation: DEFAULT_LOOK.saturation + 0.2,
};

interface RenderSectionParams {
  initialLook?: Look;
  asItWas?: boolean;
}

function renderSection({ initialLook = DEFAULT_LOOK, asItWas = false }: RenderSectionParams = {}) {
  const onLookChange = vi.fn<(look: Look) => void>();
  const onAsItWas = vi.fn<(asItWas: boolean) => void>();
  render(
    <I18nextProvider i18n={getI18n('en')}>
      <TooltipProvider>
        <LookSection
          initialLook={initialLook}
          onLookChange={onLookChange}
          asItWas={asItWas}
          onAsItWas={onAsItWas}
        />
      </TooltipProvider>
    </I18nextProvider>,
  );

  return { onLookChange, onAsItWas, section: screen.getByRole('region', { name: 'Look' }) };
}

/** A slider of the section, found through the label that names it (see `EditorSidebar.test`). */
function slider(section: HTMLElement, name: string): HTMLInputElement {
  const label = within(section).getByText(name, { selector: '[data-slot=field-label]' });
  const found = document.querySelector<HTMLInputElement>(
    `input[type=range][aria-labelledby="${label.id}"]`,
  );

  if (!found) {
    throw new Error(`No slider is labelled "${name}"`);
  }

  return found;
}

describe('the look’s text', () => {
  // The locale files' own test holds Spanish and Russian to English's keys.
  it.each(LOOK_FIELDS.map((row) => [row.key, row]))(
    "%s has its label and hint in the studio's text",
    (_, row) => {
      expect(english).toHaveProperty([row.label]);
      expect(english).toHaveProperty([row.hint]);
    },
  );

  it.each(TONE_CURVES)('the %s curve has its name and what it does', (curve) => {
    expect(english).toHaveProperty([`look.curves.${curve}.label`]);
    expect(english).toHaveProperty([`look.curves.${curve}.hint`]);
  });
});

describe('LookSection', () => {
  it('shows the curve, what it does, and a slider for each of the look’s numbers', () => {
    const { section } = renderSection({ initialLook: OTHER });

    expect(within(section).getByRole('combobox', { name: 'Tone curve' })).toHaveTextContent(
      english[`look.curves.${OTHER.curve}.label`],
    );
    expect(within(section).getByText(english[`look.curves.${OTHER.curve}.hint`])).toBeVisible();
    for (const { key, label } of LOOK_FIELDS) {
      expect(slider(section, english[label])).toHaveValue(String(OTHER[key]));
    }
  });

  it('reports the whole look as a slider moves', async () => {
    const user = userEvent.setup();
    const { onLookChange, section } = renderSection();
    const [exposure] = LOOK_FIELDS;

    slider(section, english[exposure.label]).focus();
    await user.keyboard('{ArrowRight}');

    await vi.waitFor(() => expect(onLookChange).toHaveBeenCalled());
    const reported = onLookChange.mock.lastCall?.[0] as Look;
    expect(reported.exposure).toBeCloseTo(DEFAULT_LOOK.exposure + exposure.step, 9);
    expect({ ...reported, exposure: DEFAULT_LOOK.exposure }).toEqual(DEFAULT_LOOK);
  });

  it('reports a curve picked, and says what that curve does', async () => {
    const user = userEvent.setup();
    const { onLookChange, section } = renderSection();
    const picked = OTHER.curve;

    await user.click(within(section).getByRole('combobox', { name: 'Tone curve' }));
    await user.click(
      await screen.findByRole('option', { name: english[`look.curves.${picked}.label`] }),
    );

    await vi.waitFor(() =>
      expect(onLookChange).toHaveBeenLastCalledWith({ ...DEFAULT_LOOK, curve: picked }),
    );
    expect(within(section).getByText(english[`look.curves.${picked}.hint`])).toBeVisible();
  });

  it('offers every curve, the picture as it was among them', async () => {
    const user = userEvent.setup();
    const { section } = renderSection();

    await user.click(within(section).getByRole('combobox', { name: 'Tone curve' }));

    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(
      TONE_CURVES.map((curve) => english[`look.curves.${curve}.label`]),
    );
  });

  it('is marked Changed off the project’s look, and resets to it', async () => {
    const user = userEvent.setup();
    const { onLookChange, section } = renderSection({ initialLook: OTHER });

    expect(within(section).getByText('Changed')).toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: 'Reset all Look settings' }));

    await vi.waitFor(() => expect(onLookChange).toHaveBeenLastCalledWith(DEFAULT_LOOK));
    expect(within(section).queryByText('Changed')).not.toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Reset all Look settings' })).toBeDisabled();
  });

  it('has nothing to reset on the project’s look', () => {
    const { section } = renderSection();

    expect(within(section).queryByText('Changed')).not.toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Reset all Look settings' })).toBeDisabled();
  });

  it('asks for the game as it was, and back, and changes no setting by it', async () => {
    const user = userEvent.setup();
    const { onLookChange, onAsItWas, section } = renderSection({ initialLook: OTHER });
    const asItWas = within(section).getByRole('switch', { name: 'As it was' });

    expect(asItWas).not.toBeChecked();
    await user.click(asItWas);

    expect(onAsItWas).toHaveBeenLastCalledWith(true, expect.anything());
    expect(onLookChange).not.toHaveBeenCalled();
    // The form keeps what it holds: its sliders still say the look it was given.
    for (const { key, label } of LOOK_FIELDS) {
      expect(slider(section, english[label])).toHaveValue(String(OTHER[key]));
    }
  });

  it('shows the switch on while the game is drawn as it was', () => {
    const { section } = renderSection({ asItWas: true });

    expect(within(section).getByRole('switch', { name: 'As it was' })).toBeChecked();
  });
});
