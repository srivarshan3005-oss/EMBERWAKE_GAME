import type { StackSpec } from '@/gameplay/contracts/types';
import type { BlueprintDef } from '@/gameplay/data/blueprints';
import type { RecipeDef } from '@/gameplay/data/recipes';
import type { TechDef } from '@/gameplay/data/tech';
import type { ItemDef } from '@/gameplay/inventory/items';
import { ageOfTech } from './ages';
import { TECH_EFFECTS, describeEffects } from './effects';

export type InventionKind = 'item' | 'structure';
export type InventionStatus = 'locked' | 'available' | 'built' | 'proven';

export interface InventionDef {
  id: string;
  name: string;
  kind: InventionKind;
  /** The recipe or blueprint that makes it. */
  sourceId: string;
  tech?: string;
  techName?: string;
  ageIndex: number;
  /** Station or condition needed to make it. */
  requirements: string[];
  materials: StackSpec[];
  /** How it is crafted or constructed. */
  process: string;
  /** What it actually does in play. */
  gameplayFunction: string;
  unlockCondition: string;
  /** Knowledge awarded by a successful field test. */
  testKnowledge: number;
}

const title = (id: string): string => id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export interface InventionContext {
  techs: readonly TechDef[];
  recipes: readonly RecipeDef[];
  blueprints: readonly BlueprintDef[];
  items: readonly ItemDef[];
}

/** Builds the invention catalogue straight from recipe and blueprint data, so it can never drift from gameplay. */
export function buildInventions(c: InventionContext): InventionDef[] {
  const techById = new Map(c.techs.map((t) => [t.id, t]));
  const itemName = new Map(c.items.map((i) => [i.id, i.name]));
  const itemById = new Map(c.items.map((i) => [i.id, i]));
  const consumers = new Map<string, string[]>();
  const noteUse = (itemId: string, user: string): void => { const l = consumers.get(itemId) ?? []; if (!l.includes(user)) l.push(user); consumers.set(itemId, l); };
  for (const r of c.recipes) for (const i of r.inputs) noteUse(i.itemId, r.name);
  for (const b of c.blueprints) for (const i of b.cost) noteUse(i.itemId, b.name);
  const out: InventionDef[] = [];
  const unlock = (tech?: string): { tech?: string; techName?: string; ageIndex: number; unlockCondition: string } => {
    const t = tech ? techById.get(tech) : undefined;
    return { ...(t ? { tech: t.id, techName: t.name } : {}), ageIndex: t ? (ageOfTech(t.id)?.index ?? 1) : 1, unlockCondition: t ? `Research ${t.name}${t.itemCost?.length ? ` (needs ${t.itemCost.map((s) => `${itemName.get(s.itemId) ?? s.itemId} ×${s.count}`).join(', ')})` : ''}` : 'Known from the start' };
  };
  for (const r of c.recipes) {
    const main = r.outputs[0];
    if (!main) continue;
    const def = itemById.get(main.itemId);
    const u = unlock(r.requiredTech);
    let fn: string;
    if (def?.tool) fn = `${title(def.tool.kind)} tool, tier ${def.tool.tier}, ${def.tool.durability} uses.`;
    else if (def?.consumable) fn = `Consumable: ${Object.entries(def.consumable).map(([k, v]) => `${k} ${v === true ? '✓' : v}`).join(', ')}.`;
    else if (def?.fuelSeconds) fn = `Burns for ${def.fuelSeconds} seconds in a fuelled station.`;
    else { const used = (consumers.get(main.itemId) ?? []).filter((n) => n !== r.name).slice(0, 3); fn = used.length ? `Material for ${used.join(', ')}.` : 'Material used in later production chains.'; }
    out.push({
      id: `recipe:${r.id}`, name: r.name, kind: 'item', sourceId: r.id, ...u,
      requirements: [`${title(r.station)} station`, ...(r.requiredDiscovery ? ['A matching compound-trial discovery'] : [])],
      materials: r.inputs.map((s) => ({ ...s })),
      process: r.process ? `${r.process.method} ${r.process.stages.join(' → ')}` : `Crafted at the ${title(r.station)} in ${r.craftSeconds}s.`,
      gameplayFunction: fn, testKnowledge: 1 + u.ageIndex * 0.5,
    });
  }
  for (const b of c.blueprints) {
    const p = b.provides;
    const f: string[] = [];
    if (p.stations?.length) f.push(`Provides ${p.stations.map(title).join(', ')} station`);
    if (p.housing) f.push(`houses ${p.housing}`);
    if (p.storageSlots) f.push(`${p.storageSlots} storage slots`);
    if (p.comfort) f.push(`comfort +${p.comfort}`);
    if (p.defense) f.push(`defense +${p.defense}`);
    if (p.warmth) f.push(`warms ${p.warmth.radius} m`);
    if (p.irrigationRadius) f.push(`irrigates ${p.irrigationRadius} m`);
    if (p.power?.output) f.push(`generates ${p.power.output.kw} kW (${p.power.output.source})`);
    if (p.power?.use) f.push(`draws ${p.power.use} kW`);
    if (p.power?.storage) f.push(`stores ${p.power.storage} kW·s`);
    if (p.power && !p.power.output && !p.power.use && !p.power.storage) f.push('extends the power grid');
    if (p.machine) f.push(`automated production at ×${p.machine.speed}`);
    if (p.passive) f.push(`yields ${p.passive.amount} ${itemName.get(p.passive.itemId) ?? p.passive.itemId} every ${p.passive.every}s`);
    if (p.commRadius) f.push(`communication radius ${p.commRadius} m`);
    if (p.clinic) f.push(`clinic quality ${p.clinic.quality}`);
    if (p.fuelCapacity) f.push('needs fuel');
    const u = unlock(b.requiredTech);
    const tech = b.requiredTech ? techById.get(b.requiredTech) : undefined;
    const effects = tech && TECH_EFFECTS[tech.id] ? ` Researching it also grants ${describeEffects(TECH_EFFECTS[tech.id] ?? [])}.` : '';
    out.push({
      id: `blueprint:${b.id}`, name: b.name, kind: 'structure', sourceId: b.id, ...u,
      requirements: [`Open ground ${b.footprint.w}×${b.footprint.d} m`, `${b.buildWork} work units`],
      materials: b.cost.map((s) => ({ ...s })),
      process: `Place the site, supply the materials, then build it with ${b.buildWork} units of work (the player and villagers contribute).`,
      gameplayFunction: (f.length ? f.join('; ') : 'Settlement building') + `.${effects}`, testKnowledge: 1.5 + u.ageIndex * 0.6,
    });
  }
  return out;
}
