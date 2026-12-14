import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useTheme } from '@/components/providers/ThemeProvider';

/**
 * The toast stack. Mount once, at the root.
 *
 * shadcn generates this against `next-themes`, which this app does not have and should not: the
 * theme here is kept in localStorage and put on `<html>` before the first paint (`ThemeProvider`),
 * which is what stops it flashing the wrong one. So it reads the app's own `useTheme`, what the
 * page looks like, and `next-themes` — which the CLI helpfully installed — is not a dependency.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { appearance } = useTheme();

  return (
    <Sonner
      theme={appearance}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'cn-toast',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
