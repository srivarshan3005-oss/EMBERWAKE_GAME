export interface RevivalLoreEntry { id: string; title: string; text: string }

/** Original lore for the Stilling. Unlocked by missions, discoveries and conversations. */
export const REVIVAL_LORE: readonly RevivalLoreEntry[] = [
  { id: 'the_stilling', title: 'The Stilling', text: 'Most of humanity was caught still, in the middle of whatever it was doing, and wrapped in a skin of pale stone. They did not die. They are waiting.' },
  { id: 'stone_skin', title: 'Stone Skin', text: 'Samples show the shell is mineral deposited around living tissue, not a replacement for it. Faint organic layers survive beneath, as a seed survives in clay.' },
  { id: 'warm_water', title: 'Warm Water, Patient Hands', text: 'The crust softens in a herbal infusion. The sleeper wakes slowly, stiff and starving, but whole. Revival is chemistry and care, not wonder.' },
  { id: 'the_first_woken', title: 'The First Woken', text: 'The first person you wake remembers a pale light and nothing else. Every person woken after that remembers it a little differently.' },
  { id: 'meridian_pattern', title: 'The Meridian Pattern', text: 'The sleepers are not scattered. Plotted on a map they follow long lines between the seven regions, as if they were placed to be found in order.' },
  { id: 'stilling_mechanism', title: 'How the Stilling Worked', text: 'A lattice of buried stone released a pulse that fixed living bodies in a mineral shell. It was not an accident: the structure shows deliberate design and careful tuning.' },
  { id: 'cradle_protocol', title: 'The Cradle Protocol', text: 'The Stilling was a last resort: a plan to outlast a long ash winter by stopping the world\'s clocks. The instructions say: wake us when the ground is warm and the fields are green.' },
  { id: 'cradle_protocol_full', title: 'The Cradle Protocol, Complete', text: 'The protocol names its authors and its conditions for waking. It also names a failure mode: sleepers woken too early, to a world that cannot feed them. Feed people first. Everything else follows.' },
  { id: 'the_long_waking', title: 'The Long Waking', text: 'No one remembers how long they slept. The settlement you have built is the first new thing in the world for a very long time.' },
];
export const REVIVAL_LORE_BY_ID: ReadonlyMap<string, RevivalLoreEntry> = new Map(REVIVAL_LORE.map((l) => [l.id, l]));
