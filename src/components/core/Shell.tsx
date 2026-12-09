import type { FC, PropsWithChildren } from 'react';
import { Header } from '@/components/core/Header';

export const Shell: FC<PropsWithChildren> = ({ children }) => {
  return (
    <div className="grid h-screen grid-cols-[1fr] grid-rows-[auto_1fr]">
      <Header className="p-3" />

      {/* `relative`: the scroller must also be the containing block of what is positioned inside
          it. Without one, an absolutely positioned descendant (every `sr-only` label) is placed
          against the page instead, escapes this overflow clip, and adds a second scrollbar. */}
      <main className="relative grid max-w-screen grid-rows-[1fr] overflow-auto">{children}</main>
    </div>
  );
};
