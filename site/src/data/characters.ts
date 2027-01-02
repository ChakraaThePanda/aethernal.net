// Characters tracked on the WoW page.
//
// Modern (and later WoW Forever / Classic) characters are fetched from the Battle.net API by
// scripts/fetch-modern.mjs during each deploy. `namespace` is the Battle.net profile namespace:
// 'profile-us' for modern, 'profile-classic-us' / 'profile-classic1x-us' for Classic flavors.
// `game` picks which game the character shows under on the WoW page; it defaults to 'modern'.
export type BlizzardGame = 'modern' | 'forever';

// The retail game is labelled with the current expansion. Change this when a new expansion launches.
export const CURRENT_EXPANSION = 'Midnight';

export const GAME_LABELS: Record<BlizzardGame, string> = { modern: CURRENT_EXPANSION, forever: 'Forever' };

export interface BlizzardCharacter {
  name: string;
  realm?: string; // realm slug, e.g. 'stormrage'; Forever has no realms, so leave it out there
  region: 'us' | 'eu';
  namespace: string;
  owner: string;
  game?: BlizzardGame;
  // Forever has no servers, just region-wide rulesets, shown in place of the realm.
  // The fetched profile carries the real ruleset; this is only the fallback label.
  // Shown as PVE, PVP, RP-PVE, RP-PVP or Hardcore (see rulesetLabel in src/lib/wow.ts).
  ruleset?: string;
}

export const blizzardCharacters: BlizzardCharacter[] = [
  // WoW Forever: first + last names, no realms. The API looks characters up by region and a
  // hyphenated slug of the full name: /profile/wow/character/monsieur-fish?namespace=profile-forever-us

  ///// Pat
  // Modern
  { name: 'chakraa', realm: 'stormrage', region: 'us', namespace: 'profile-us', owner: 'Pat' },
  { name: 'clo', realm: 'stormrage', region: 'us', namespace: 'profile-us', owner: 'Pat' },
  { name: 'connard', realm: 'stormrage', region: 'us', namespace: 'profile-us', owner: 'Pat' },
  // Forever - HD
  { name: 'Chakraa Arcana', region: 'us', namespace: 'profile-forever-us', owner: 'Pat', game: 'forever', ruleset: 'PVE' },
  { name: 'Monsieur Fish', region: 'us', namespace: 'profile-forever-us', owner: 'Pat', game: 'forever', ruleset: 'PVE' },
  { name: 'Melodie Arcana', region: 'us', namespace: 'profile-forever-us', owner: 'Pat', game: 'forever', ruleset: 'PVE' },
  { name: 'Monsieur Gouda', region: 'us', namespace: 'profile-forever-us', owner: 'Pat', game: 'forever', ruleset: 'PVE' },
  ///// Mimi
  // Modern
  { name: 'Chiips', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Kotake', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Prout', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Urbossa', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Talanah', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Checks', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Shakala', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Smarties', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Daruk', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  { name: 'Corn', realm: 'frostwolf', region: 'us', namespace: 'profile-us', owner: 'Mimi' },
  // Forever - HD
  { name: 'Madame Chips', region: 'us', namespace: 'profile-forever-us', owner: 'Mimi', game: 'forever', ruleset: 'PVE' },
  { name: 'Madame Feta', region: 'us', namespace: 'profile-forever-us', owner: 'Mimi', game: 'forever', ruleset: 'PVE' },
  ///// Blinky
  // Modern
  { name: 'Biinkky', realm: 'zuljin', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  { name: 'Blinkycast', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  { name: 'Blinkyevo', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  { name: 'Blinkyshield', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  { name: 'Blinkystab', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  { name: 'Blinkysummon', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Blinky' },
  // Forever - HD
  { name: 'Lil Criss', region: 'us', namespace: 'profile-forever-us', owner: 'Blinky', game: 'forever', ruleset: 'PVP' },
  { name: 'Blinky Thedumb', region: 'us', namespace: 'profile-forever-us', owner: 'Blinky', game: 'forever', ruleset: 'PVP' },
  { name: 'Blinky Thewise', region: 'us', namespace: 'profile-forever-us', owner: 'Blinky', game: 'forever', ruleset: 'PVP' },
  { name: 'Blinky Longshot', region: 'us', namespace: 'profile-forever-us', owner: 'Blinky', game: 'forever', ruleset: 'PVP' },
  ///// Mathew
  // Modern
  { name: 'sovya', realm: 'wyrmrest-accord', region: 'us', namespace: 'profile-us', owner: 'Mathew' },
  // Forever - HD
  { name: 'Zaphyel Highwind', region: 'us', namespace: 'profile-forever-us', owner: 'Mathew', game: 'forever', ruleset: 'PVP' },
  ///// Sam
  // Modern
  { name: 'Uchai', realm: 'area-52', region: 'us', namespace: 'profile-us', owner: 'Sam' },
  { name: 'Ukhaibtw', realm: 'area-52', region: 'us', namespace: 'profile-us', owner: 'Sam' },
  // Forever - HD
  { name: 'Uchai Ecksdee', region: 'us', namespace: 'profile-forever-us', owner: 'Sam', game: 'forever', ruleset: 'PVE' },
  ///// Frank
  // Forever - HD
  { name: 'Kriiptankz First', region: 'us', namespace: 'profile-forever-us', owner: 'Frank', game: 'forever', ruleset: 'PVP' },
  { name: 'Kriiptankz Second', region: 'us', namespace: 'profile-forever-us', owner: 'Frank', game: 'forever', ruleset: 'PVP' },
  { name: 'Kriiptankz Fourth', region: 'us', namespace: 'profile-forever-us', owner: 'Frank', game: 'forever', ruleset: 'PVP' },
  ///// Will
  // Forever - SD
  { name: 'Selven Iam', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Selven Summon', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Selven Ski', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Xtremsniper Ninenineight', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Selven Windfury', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Diane Gauthier', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'PVP' },
  { name: 'Selven Moocowski', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'RP-PVP' },
  { name: 'Maggie Moocowski', region: 'us', namespace: 'profile-forever-us', owner: 'Will', game: 'forever', ruleset: 'RP-PVP' },
];

// Forever has both HD (modern) and SD (original) character models. Characters show the HD render and
// portrait unless the owner plays with SD models and is listed here. Games without SD renders
// (Midnight) always show HD. Read by scripts/fetch-modern.mjs during each deploy.
export const SD_OWNERS = ['Will'];

// Who may send /played times: one line per PC, so normally one per person. The Aethernal.net Relay
// installer (aethernal.net/AethernalRelay.zip) shows a PC's key; paste it here with the owner's
// name. A key only counts for that owner's characters, and deleting its line stops (and removes)
// its times. Keys are safe to publish.
// Read by scripts/fetch-modern.mjs during each deploy.
export interface RelayKey { owner: string; key: string }
export const relayKeys: RelayKey[] = [
  { owner: 'Pat', key: 'ELacAzz0QCCQu63BTt5eucpjEBBTyLC7EaZhpq9gseqA5Gta2Om/Qfdf+MgF3NRPDUgelP9hcUMp1H7RioCumA==' },
  { owner: 'Will', key: 'w4DhcwuAn1o70rJoCS1yslI5jRJ9gruVsL5aGEdgaDN/nBCX3DL10syiDt4mPE95WtCZmJq1daNejm/RfuCQeg==' },
  { owner: 'Mimi', key: 'LLBsizVnLMKngGwVWZ8ODnu+9fsxR/KvYyp0+3Tk6kPhD7LS0V4kyASJlmx+z7qcMgOoU7R4jZLn+G9wU5jvGQ==' },
];

// The Aethernal server is shut down for now. While this is false the site hides everything that
// points at it: the menu's Account Panel and Armory tiles, the realm box on the homepage and the
// Aethernal section on /wow (and nothing calls its API). Set it back to true when the server is up.
export const AETHERNAL_ENABLED = false;

// Aethernal characters are fetched live in the browser from the account panel's public API.
// Which characters appear (and their owners) is set on the server: PUBLIC_CHARACTERS in the
// AzerothCore docker-compose.override.yml, as Name:Owner pairs.
export const aethernalApi = 'https://wow.aethernal.net/api/public/characters';
