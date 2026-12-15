import { createFileRoute } from '@tanstack/react-router';
import { WorkbenchPage } from '@/modules/studio/components/WorkbenchPage';

export const Route = createFileRoute('/workbench')({
  // Who is signed in lives in the browser, and the workbench draws with WebGL: browser only.
  ssr: false,
  component: WorkbenchPage,
});
