import { describe, expect, it } from 'vitest';
import { setup, wake } from './helpers';

describe('next-step guidance walks the first revival without dead ends', () => {
  it('leads from exploring to waking the first sleeper', () => {
    const t = setup();
    expect(t.sys.guide().title).toBe('Find a sleeper');
    t.sys.allStatues()[0]!.discovered = true;
    expect(t.sys.guide().title).toMatch(/Research Fire Control/);
    for (const id of ['fire_control', 'foraging_lore', 'communal_hearth']) t.techs.add(id);
    expect(t.sys.guide().title).toMatch(/Record Keeping/);
    t.techs.add('record_keeping');
    expect(t.sys.guide().title).toBe('Build a Research Table');
    t.build('research_table');
    expect(t.sys.guide().title).toMatch(/Petrification Studies/);
    t.techs.add('petrification_studies');
    expect(t.sys.guide().title).toMatch(/Restoration Fluid/);
    t.techs.add('revival_fluid');
    expect(t.sys.guide().title).toBe('Build a Revival Basin');
    t.build('revival_basin');
    expect(t.sys.guide().title).toBe('Brew Restoration Fluid');
    expect(t.sys.guide().line).toMatch(/healing herbs/);
    t.inv.add('revival_fluid', 1);
    const g = t.sys.guide();
    expect(g.title).toBe('Wake your first sleeper'); expect(g.line).toMatch(/tissue sample/);
  });
  it('after the first waking it follows the active mission', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss'); t.sys.refreshMissions();
    const g = t.sys.guide(); expect(g.title).not.toBe('Find a sleeper'); expect(g.line.length).toBeGreaterThan(3);
  });
  it('warns about food and beds before waking someone', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    expect(t.sys.checkRevival(s.id).advisories.join(' ')).toMatch(/food/i);
    t.stock.add('food', 10); expect(t.sys.checkRevival(s.id).advisories.join(' ')).not.toMatch(/starving/);
  });
});
