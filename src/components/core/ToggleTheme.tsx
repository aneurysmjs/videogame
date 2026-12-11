import { Moon, Sun } from 'lucide-react';
import type { FC, ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@/components/providers/ThemeProvider';
import { Button } from '@/components/ui/button';

type ButtonProps = ComponentProps<typeof Button>;

export const ToggleTheme: FC<ButtonProps> = ({ ...props }) => {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();

  function toggleTheme() {
    setTheme(theme === 'light' ? 'dark' : 'light');
  }

  return (
    <Button
      onClick={toggleTheme}
      aria-label={t('app.toggle_theme')}
      variant="ghost"
      className="cursor-pointer"
      {...props}
    >
      {theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
    </Button>
  );
};
