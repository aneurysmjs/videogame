import { createFileRoute } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const Route = createFileRoute('/')({
  component: HomePage,
});

function HomePage() {
  return (
    <div className="flex items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>videogame</CardTitle>
          <CardDescription>TanStack Start · Tailwind v4 · shadcn/ui (base-vega)</CardDescription>
        </CardHeader>
        <CardContent>
          <Button>Start</Button>
        </CardContent>
      </Card>
    </div>
  );
}
