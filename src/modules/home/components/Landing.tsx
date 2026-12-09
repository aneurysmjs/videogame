import { BotIcon, CrosshairIcon, DroneIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { SignInButton } from '@/modules/auth/components/SignInButton';

const FEATURES: { icon: ReactNode; title: string; text: string }[] = [
  {
    icon: <DroneIcon />,
    title: 'Drones on your side',
    text: 'A squad of drones circles you and fires at any robot that gets close.',
  },
  {
    icon: <BotIcon />,
    title: 'Robots that hunt',
    text: 'They patrol, spot you, call each other in and take turns to shoot.',
  },
  {
    icon: <CrosshairIcon />,
    title: 'Mouse and keyboard',
    text: 'The mouse aims and shoots, WASD moves, Space jumps.',
  },
];

/** What a signed-out visitor sees at `/`: what the game is, and the way in. */
export function Landing() {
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
            Robots are coming. Your drones have your back.
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">
            Run, jump and shoot your way through an arena of patrolling robots, with your drones
            circling you the whole time.
          </p>
        </div>

        <div className="flex flex-col items-center gap-2">
          <SignInButton size="lg" label="Sign in with Google to play" />
          <p className="text-sm text-muted-foreground">
            {state.status === 'unavailable'
              ? 'Sign-in isn’t available right now. Try again later.'
              : 'New here? Signing in with Google creates your account.'}
          </p>
        </div>

        <ul className="grid gap-4 text-left sm:grid-cols-3">
          {FEATURES.map(({ icon, title, text }) => (
            <li
              key={title}
              className="flex flex-col gap-2 rounded-xl border border-border p-4 [&_svg]:size-5 [&_svg]:text-muted-foreground"
            >
              {icon}
              <h2 className="font-semibold">{title}</h2>
              <p className="text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
