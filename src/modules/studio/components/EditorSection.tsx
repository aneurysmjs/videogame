import { RotateCcwIcon } from 'lucide-react';
import { type FC, type ReactNode, useId } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';

/**
 * What every section of the editor's sidebar is drawn with: its header, which stays in view over
 * its settings, and the button that resets a part of it.
 */

/** A reset button with a tooltip that says what it resets; greyed while there is nothing to. */
export const ResetButton: FC<{ label: string; disabled: boolean; onClick: () => void }> = ({
  label,
  disabled,
  onClick,
}) => (
  <Tooltip>
    <TooltipTrigger
      render={
        <Button
          variant="ghost"
          size="icon-xs"
          // Plainly out of play when there is nothing to reset, not just a little fainter.
          className="disabled:text-muted-foreground"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        />
      }
    >
      <RotateCcwIcon />
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

/** A section: a header that stays in view, with a reset for all of it, then what is in it. */
export const Section: FC<{
  title: string;
  description: string;
  icon: ReactNode;
  /** As the project's files have it: nothing to reset, and not marked Changed. */
  pristine: boolean;
  onReset: () => void;
  children: ReactNode;
}> = ({ title, description, icon, pristine, onReset, children }) => {
  const { t } = useStudioTranslation();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="border-b last:border-b-0">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-muted px-4 py-2.5 [&_svg:not([class*='size-'])]:size-4">
        <span aria-hidden className="text-muted-foreground">
          {icon}
        </span>
        <h3 id={headingId} className="flex-1 text-sm font-semibold">
          {title}
        </h3>
        {!pristine && (
          <span
            title={t('editor.changed_hint')}
            className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary"
          >
            {t('editor.changed')}
          </span>
        )}
        <ResetButton
          label={t('editor.reset_section', { section: title })}
          disabled={pristine}
          onClick={onReset}
        />
      </header>
      <div className="flex flex-col gap-4 p-4">
        <p className="text-xs text-muted-foreground">{description}</p>
        {children}
      </div>
    </section>
  );
};
