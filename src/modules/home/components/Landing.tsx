import { BotIcon, CrosshairIcon, DroneIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageKey } from '@/lib/i18n';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { SignInButton } from '@/modules/auth/components/SignInButton';

interface Feature {
  icon: ReactNode;
  title: MessageKey;
  text: MessageKey;
}

const FEATURES: readonly Feature[] = [
  {
    icon: <DroneIcon />,
    title: 'home.feature.drones.title',
    text: 'home.feature.drones.text',
  },
  {
    icon: <BotIcon />,
    title: 'home.feature.robots.title',
    text: 'home.feature.robots.text',
  },
  {
    icon: <CrosshairIcon />,
    title: 'home.feature.controls.title',
    text: 'home.feature.controls.text',
  },
];

/** What a signed-out visitor sees at `/`: what the game is, and the way in. */
export function Landing() {
  const { t } = useTranslation();
  const { state } = useAuth();

  return (
    <div className="grid overflow-auto">
      <section
        aria-labelledby="landing-title"
        className="mx-auto flex max-w-3xl flex-col items-center justify-center gap-10 px-6 py-16 text-center"
      >
        <div className="flex flex-col items-center gap-4">
          <h1
            id="landing-title"
            className="text-4xl font-bold tracking-tight text-balance sm:text-5xl"
          >
            {t('home.title')}
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">{t('home.intro')}</p>
        </div>

        <div className="flex flex-col items-center gap-2">
          <SignInButton size="lg" label={t('home.sign_in')} />
          <p className="text-sm text-muted-foreground">
            {state.status === 'unavailable' ? t('home.sign_in_unavailable') : t('home.new_here')}
          </p>
        </div>

        <ul className="grid gap-4 text-left sm:grid-cols-3">
          {FEATURES.map(({ icon, title, text }) => (
            <li
              key={title}
              className="flex flex-col gap-2 rounded-xl border border-border p-4 [&_svg]:size-5 [&_svg]:text-muted-foreground"
            >
              {icon}
              <h2 className="font-semibold">{t(title)}</h2>
              <p className="text-sm text-muted-foreground">{t(text)}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
