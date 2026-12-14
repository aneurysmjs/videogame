import { Moon, Sun } from 'lucide-react';
import type { ComponentProps, FC } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/components/providers/ThemeProvider';
import { Button } from '@/components/ui/button';
import { useUpdateTheme } from '@/modules/settings/hooks/useUpdateTheme';

type ButtonProps = ComponentProps<typeof Button>;

/**
 * The header's switch between light and dark: to the other of what the page looks like now, the
 * device's mode included under `system`. It changes the theme as the settings page does
 * (`useUpdateTheme`), so a signed-in player's account keeps it too.
 */
export const ToggleTheme: FC<ButtonProps> = ({ ...props }) => {
  const { t } = useTranslation();
  const { appearance } = useTheme();
  const { set } = useUpdateTheme();

  return (
    <Button
      onClick={() => set(appearance === 'light' ? 'dark' : 'light')}
      aria-label={t('app.toggle_theme')}
      variant="ghost"
      className="cursor-pointer"
      {...props}
    >
      {/* The stylesheet picks the icon, as it picks the colours: right from the first paint,
          the device's mode included, before React knows it. */}
      <Moon size={18} aria-hidden className="hidden dark:block" />
      <Sun size={18} aria-hidden className="dark:hidden" />
    </Button>
  );
};
