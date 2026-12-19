/** Distinct daily routines for the named characters. Places resolve to settlement landmarks (see WorldSystem.place). */
export type PlaceKind = 'hearth' | 'storage' | 'watch';
export interface ScheduleBlock { from: number; to: number; place: PlaceKind; note: string }
export interface Profile {
  story: string; name: string; temperament: string; schedule: ScheduleBlock[]; companionBond: number;
  /** Short lines a companion says unprompted (idle, night, danger, healing). Picked deterministically. */
  barks: { idle: string[]; night: string[]; danger: string[]; heal: string[]; hungry: string[] };
  /** What this companion does for you when things go wrong. */
  role: 'healer' | 'builder' | 'navigator' | 'scout';
}

export const PROFILES: readonly Profile[] = [
  { story: 'mira', name: 'Mira', role: 'healer', temperament: 'warm, observant, afraid of hoping too hard', companionBond: 15, schedule: [
    { from: 6, to: 8, place: 'storage', note: 'sorting dried herbs' }, { from: 12, to: 13, place: 'hearth', note: 'sharing the midday meal' },
    { from: 18, to: 21, place: 'hearth', note: 'telling marsh stories by the fire' } ],
    barks: { idle: ['“Everything here is edible if you are brave and wrong.”', '“Do you hear that? The ground is humming again.”'], night: ['“We should rest soon. Tired people make brave mistakes.”'], danger: ['“Stay behind me. I mean it.”'], heal: ['“Hold still. This will sting.”'], hungry: ['“You are pale. Eat something, please.”'] } },
  { story: 'doran', name: 'Doran', role: 'builder', temperament: 'blunt, exacting, secretly sentimental', companionBond: 18, schedule: [
    { from: 6, to: 7, place: 'storage', note: 'checking tools' }, { from: 9, to: 10, place: 'storage', note: 'measuring timber' }, { from: 12, to: 13, place: 'hearth', note: 'eating and complaining about joints' },
    { from: 19, to: 21, place: 'hearth', note: 'sharpening by the fire' } ],
    barks: { idle: ['“That tree has a good lean. Wasted on the forest.”', '“Do not step on the joint stones. I counted them.”'], night: ['“Dark is for sleeping. Or for fixing what you broke in daylight.”'], danger: ['“Behind the stone. Now.”'], heal: ['“Take this. And do not tell Mira I carried it.”'], hungry: ['“Eat. A hungry builder builds crooked.”'] } },
  { story: 'sena', name: 'Sena', role: 'navigator', temperament: 'restless, funny, haunted by the reef', companionBond: 15, schedule: [
    { from: 5, to: 7, place: 'hearth', note: 'watching the last stars fade' }, { from: 15, to: 17, place: 'watch', note: 'scanning the horizon from the edge of camp' },
    { from: 20, to: 22, place: 'hearth', note: 'drawing star charts' } ],
    barks: { idle: ['“Every direction feels like a coast if you squint.”', '“I am not lost. I am sampling alternatives.”'], night: ['“The cold stars are out. Left of the tall one is home.”'], danger: ['“Something is wrong with the wind. Move.”'], heal: ['“Here. Windward cure: sit, drink, stop arguing.”'], hungry: ['“Sailors say a quiet stomach is a lying stomach. Eat.”'] } },
  { story: 'taven', name: 'Taven', role: 'scout', temperament: 'quiet, dutiful, slow to trust', companionBond: 18, schedule: [
    { from: 9, to: 10, place: 'watch', note: 'checking the road' }, { from: 21, to: 24, place: 'watch', note: 'keeping the evening watch' }, { from: 0, to: 5, place: 'watch', note: 'keeping the night watch' } ],
    barks: { idle: ['“Quiet. Good. Do not trust it.”', '“Tracks. Old. Probably.”'], night: ['“I will take first watch. You will not argue.”'], danger: ['“Tracks, fresh. Stay close.”'], heal: ['“Bind it. Walk it off. Then rest.”'], hungry: ['“You are walking like a hungry person. Eat.”'] } },
];
export const PROFILE_BY_STORY: ReadonlyMap<string, Profile> = new Map(PROFILES.map((p) => [p.story, p]));
export const MAX_COMPANIONS = 2;
