import type { FC } from 'react';

export const NotFound: FC = () => (
  <div className="flex h-full items-center justify-center">
    <div className="text-center">
      <h1 className="mb-4 text-6xl font-bold">404</h1>
      <p className="mb-6 text-muted-foreground">Page not found</p>
    </div>
  </div>
);
