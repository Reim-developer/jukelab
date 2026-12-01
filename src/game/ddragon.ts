// Data Dragon access. Champion and spell icons are loaded from Riot's
// public CDN at runtime; nothing Riot-owned is bundled with this repo.

const VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
export const FALLBACK_VERSION = '16.23.1';

let cached: Promise<string> | null = null;

/** Latest Data Dragon version, or the pinned fallback when offline. */
export function getDdragonVersion(): Promise<string> {
  if (!cached) {
    cached = (async () => {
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
  return cached;
}

export function championIconUrl(version: string, championId: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/${championId}.png`;
}

export function flashIconUrl(version: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/SummonerFlash.png`;
}
