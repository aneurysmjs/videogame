import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DraftStatus } from '@/modules/studio/components/DraftStatus';

describe('DraftStatus', () => {
  it('says the draft is being saved on the account, then that it is', () => {
    const { rerender } = render(<DraftStatus status="saving" />);

    expect(screen.getByRole('status')).toHaveTextContent('Saving to your account…');

    rerender(<DraftStatus status="saved" />);

    expect(screen.getByRole('status')).toHaveTextContent('Saved to your account');
  });

  it('alerts that it was not saved, and where it is kept instead', () => {
    render(<DraftStatus status="failed" />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not saved to your account yet. It’s kept in this browser and goes with your next change.',
    );
  });

  it('says nothing with no account to save on', () => {
    render(<DraftStatus status={undefined} />);

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
