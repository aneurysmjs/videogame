import { createFileRoute } from '@tanstack/react-router';
import { Home } from '@/modules/home/components/Home';

export const Route = createFileRoute('/')({
  // Who is signed in and the saved settings live in the browser, so this route only runs there.
  ssr: false,
  component: Home,
});
