import type { Content } from '@/modules/game/lib/content';

/**
 * How the studio names the character `id` of `content`: `null` while she is the only one, whom it
 * names in the admin's language ("the player", "you"), as it did before there were characters;
 * else her label (content: shown as her file has it), or her id for one there is not.
 */
export function characterLabel(
  { characters }: Pick<Content, 'characters'>,
  id: string,
): string | null {
  if (characters.length < 2) {
    return null;
  }

  return characters.find((each) => each.id === id)?.label ?? id;
}
