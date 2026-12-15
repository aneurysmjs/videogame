import { render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { getI18n, type MessageKey, RESOURCES } from '@/lib/i18n';
import { CAMERA_FIELDS } from '@/modules/game/lib/camera';
import { TUNING_FIELDS, type TuningField } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';
import { SettingSlider } from '@/modules/studio/components/SettingSlider';

const TABLES: [string, readonly TuningField[]][] = [
  ['TUNING_FIELDS.character', TUNING_FIELDS.character],
  ['TUNING_FIELDS.drones', TUNING_FIELDS.drones],
  ['TUNING_FIELDS.enemies', TUNING_FIELDS.enemies],
  ['HOLD_FIELDS', HOLD_FIELDS],
  ['WEAPON_FIELDS', WEAPON_FIELDS],
  ['CAMERA_FIELDS', CAMERA_FIELDS],
];

const english: Record<string, string> = RESOURCES.en.translation;

describe.each(TABLES)('%s', (_, rows) => {
  // The locale files' own test holds Spanish and Russian to English's keys.
  it.each(rows.map((row) => [row.key, row]))(
    '%s has its label and hint in the locale files',
    (_, row) => {
      expect(english).toHaveProperty([row.label]);
      expect(english).toHaveProperty([row.hint]);
    },
  );
});

interface SpeedFormProps {
  value: number;
}

const speed = TUNING_FIELDS.character.find(({ key }) => key === 'speed') as TuningField;

function SpeedForm({ value }: SpeedFormProps) {
  const { control } = useForm({ defaultValues: { speed: value } });

  return <SettingSlider name="speed" field={speed} defaultValue={6} control={control} />;
}

describe('SettingSlider', () => {
  it("shows the row in the player's language, unit included", () => {
    const russian = getI18n('ru');
    const label = russian.t(speed.label as MessageKey);

    render(
      <I18nextProvider i18n={russian}>
        <SpeedForm value={7.5} />
      </I18nextProvider>,
    );

    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText(russian.t(speed.hint as MessageKey))).toBeInTheDocument();
    expect(screen.getByText('7.5 м/с')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Сбросить «${label}» до 6.0 м/с` })).toBeEnabled();
  });
});
