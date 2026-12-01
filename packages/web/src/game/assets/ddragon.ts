// Data Dragon access. Champion icons, ability icons, splash art and
// the Flash icon are loaded from Riot's public CDN at runtime; nothing
// Riot-owned is bundled with this repo. Every loader degrades to a
// pinned fallback when the CDN is unreachable.

const VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
export const FALLBACK_VERSION = '16.23.1';

let cachedVersion: Promise<string> | null = null;

/** Latest Data Dragon version, or the pinned fallback when offline. */
export function getDdragonVersion(): Promise<string> {
  if (!cachedVersion) {
    cachedVersion = (async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res = await fetch(VERSIONS_URL, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) return FALLBACK_VERSION;
        const versions: unknown = await res.json();
        if (Array.isArray(versions) && typeof versions[0] === 'string') {
          return versions[0];
        }
        return FALLBACK_VERSION;
      } catch {
        return FALLBACK_VERSION;
      }
    })();
  }
  return cachedVersion;
}

export function championIconUrl(version: string, championId: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${championId}.png`;
}

export function flashIconUrl(version: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/SummonerFlash.png`;
}

export function spellIconUrl(version: string, spellId: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${spellId}.png`;
}

/** Base-skin splash art (unversioned CDN path). */
export function splashUrl(championId: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${championId}_0.jpg`;
}

export interface SpellIds {
  Q: string;
  W: string;
}

/** Spell ids pinned from Data Dragon 16.23.1, used when the champion
 *  JSON fetch fails. The live fetch below stays the source of truth. */
export const FALLBACK_SPELL_IDS: Record<string, SpellIds> = {
  Lux: { Q: 'LuxLightBinding', W: 'LuxPrismaticWave' },
  Ezreal: { Q: 'EzrealQ', W: 'EzrealW' },
  Morgana: { Q: 'MorganaQ', W: 'MorganaW' },
  Blitzcrank: { Q: 'RocketGrab', W: 'Overdrive' },
  Thresh: { Q: 'ThreshQ', W: 'ThreshW' },
  Xerath: { Q: 'XerathArcanopulseChargeUp', W: 'XerathArcaneBarrage2' },
  Brand: { Q: 'BrandQ', W: 'BrandW' },
  Ahri: { Q: 'AhriQ', W: 'AhriW' },
};

let cachedSpellIds: Promise<Record<string, SpellIds>> | null = null;

/** Q/W spell ids for the given champions, read from each champion's
 *  Data Dragon JSON (spells[0] is Q, spells[1] is W). */
export function getSpellIds(championIds: string[]): Promise<Record<string, SpellIds>> {
  if (!cachedSpellIds) {
    cachedSpellIds = (async () => {
      const version = await getDdragonVersion();
      const out: Record<string, SpellIds> = {};
      await Promise.all(
        championIds.map(async (id) => {
          out[id] = FALLBACK_SPELL_IDS[id] ?? { Q: '', W: '' };
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 4000);
            const res = await fetch(
              `https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion/${id}.json`,
              { signal: ctrl.signal },
            );
            clearTimeout(timer);
            if (!res.ok) return;
            const json: unknown = await res.json();
            const data = (json as { data?: Record<string, { spells?: { id?: unknown }[] }> }).data;
            const spells = data?.[id]?.spells;
            const q = spells?.[0]?.id;
            const w = spells?.[1]?.id;
            if (typeof q === 'string' && typeof w === 'string') {
              out[id] = { Q: q, W: w };
            }
          } catch {
            // Keep the pinned fallback for this champion.
          }
        }),
      );
      return out;
    })();
  }
  return cachedSpellIds;
}
