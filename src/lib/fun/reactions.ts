/** The emoji people can react with on task comments. Stored as { key: [userId, ...] }. */
export const COMMENT_REACTIONS = [
  { key: 'like',  emoji: '👍', label: 'Like' },
  { key: 'love',  emoji: '❤️', label: 'Love' },
  { key: 'laugh', emoji: '😂', label: 'Haha' },
  { key: 'party', emoji: '🎉', label: 'Celebrate' },
  { key: 'fire',  emoji: '🔥', label: 'Fire' },
  { key: 'eyes',  emoji: '👀', label: 'Looking' },
] as const;

export type ReactionKey = (typeof COMMENT_REACTIONS)[number]['key'];
export const REACTION_KEYS = COMMENT_REACTIONS.map((r) => r.key) as [ReactionKey, ...ReactionKey[]];

/** Add my reaction, or take it away if I had already reacted with that emoji. */
export function toggleReaction(current: unknown, key: string, userId: string): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  if (current && typeof current === 'object') {
    for (const [k, v] of Object.entries(current as Record<string, unknown>)) {
      if (Array.isArray(v)) map[k] = v.filter((x): x is string => typeof x === 'string');
    }
  }
  const list = map[key] ?? [];
  map[key] = list.includes(userId) ? list.filter((id) => id !== userId) : [...list, userId];
  if (map[key].length === 0) delete map[key];
  return map;
}
