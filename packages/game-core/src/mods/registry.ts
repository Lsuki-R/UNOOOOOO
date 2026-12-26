// packages/game-core/src/mods/registry.ts

import { RuleMod } from '../hooks';
import { ModSummary } from '../protocol';
import { ClassicMod } from './classic';
import { COLLAB_MOD_REGISTRY, createCollabRuleMod } from './collabSdk';
import { SuperStarCollabMod } from './collab-superstar';
import { FlipMod } from './flip';
import { NoMercyMod } from './noMercy';

export const ACTIVE_MODS: RuleMod[] = [
  ClassicMod,
  FlipMod,
  NoMercyMod,
  SuperStarCollabMod,
  ...COLLAB_MOD_REGISTRY.map(createCollabRuleMod),
];

const MOD_ALIASES: Record<string, string> = {
  'uno-classic': 'classic',
  'uno-flip': 'flip',
  'uno-no-mercy': 'no-mercy',
};

export function getModById(modId: string): RuleMod | undefined {
  const normalized = MOD_ALIASES[modId] ?? modId;
  return ACTIVE_MODS.find((m) => m.modId === normalized);
}

export function listModSummaries(): ModSummary[] {
  return ACTIVE_MODS.map((m) => ({
    modId: m.modId,
    modName: m.modName,
    version: m.version,
    description: m.description ?? '',
    available: true,
    badge: m.modId.includes('collab') ? '联名扩展' : '官方标准',
  }));
}
