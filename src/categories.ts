// Built-in shortcuts to a game's main folders. Which folder holds what follows the category tables of RE Asset Library
// (its RE-Asset-Library-Collection repository); it has none for Dragon's Dogma 2, whose folders are listed here by us.
import type { t } from "nsh/i18n";

import { currentArchive } from "./store";
import { currentGame } from "./lists";

export const CATEGORY_SOURCE = { name: "RE Asset Library", url: "https://github.com/NSACloud/RE-Asset-Library-Collection" };

/** A category, by its name's key under `categories` in the locale files. */
type CategoryId = Parameters<typeof t>[0] extends infer Key ? (Key extends `categories.${infer Id}` ? Id : never) : never;
/** The folder of each category, under `natives/STM`. */
type Folders = Partial<Record<CategoryId, string>>;

const RE2: Folders = {
  players: "sectionroot/character/player",
  enemies: "sectionroot/character/enemy",
  weapons: "sectionroot/character/weapon",
  accessories: "sectionroot/character/accessory",
  items: "objectroot/setmodel/sm7x_item",
  props: "objectroot/setmodel",
  stages: "sectionroot/environment/location",
  vfx: "vfx",
};

const FROM_SOURCE: Record<string, Folders> = {
  mhrise: {
    maleArmor: "player/mod/m",
    femaleArmor: "player/mod/f",
    weapons: "weapon",
    monsters: "enemy",
    endemicLife: "environmentCreature",
    npcs: "npc/mod",
    palico: "otomo/OtAirou/mod",
    palamute: "otomo/OtDog/mod",
    items: "item",
    stages: "stage",
    vfx: "vfx",
  },
  mhwilds: {
    maleArmor: "art/model/character/ch02",
    femaleArmor: "art/model/character/ch03",
    weaponsItems: "art/model/item",
    largeMonsters: "art/model/character/ch90",
    smallMonsters: "art/model/character/ch91",
    endemicLife: "art/model/character/ch80",
    npcs: "art/model/character/ch04",
    palico: "art/model/character/ch05",
    seikret: "art/model/character/ch07",
    props: "art/model/stagemodel",
    stages: "gamedesign/stage",
    vfx: "art/vfx",
  },
  pragmata: {
    characters: "character/ch",
    items: "item/model",
    props: "environment/sm",
    stages: "environment/st",
    vfx: "vfx",
  },
  re2: RE2,
  re2rt: RE2,
  re4: {
    characters: "_chainsaw/character/ch",
    weapons: "_chainsaw/character/wp",
    accessories: "_chainsaw/character/ac",
    items: "_chainsaw/environment/sm/sm7x",
    props: "_chainsaw/environment/sm",
    stages: "_chainsaw/environment/st",
  },
  re9: {
    characters: "character/ch",
    weapons: "character/wp",
    keyItems: "environment/sm/sm9x/sm90",
    props: "environment/sm",
    stages: "environment/optimization",
    vfx: "vfx",
  },
  sf6: {
    fighters: "product/model/esf",
    npcs: "product/model/npc",
    avatars: "product/model/wcs",
    animals: "product/model/mob",
    stages: "product/environment/stage",
    props: "product/environment/props",
    vfx: "product/vfx",
  },
};

const OURS: Record<string, Folders> = {
  dd2: {
    characters: "character/ch",
    equipment: "character/_kit/_equipment",
    weapons: "character/wp",
    items: "character/it",
    props: "environment/props",
    vfx: "vfx",
  },
};

export interface Category {
  id: CategoryId;
  node: number;
}

/** The categories of the open archive's game, those whose folder it has. */
export const categories = (): Category[] => {
  const archive = currentArchive();
  const folders = FROM_SOURCE[currentGame() ?? ""] ?? OURS[currentGame() ?? ""];
  if (!archive || !folders) return [];
  return (Object.entries(folders) as [CategoryId, string][]).flatMap(([id, path]) => {
    // The first Resident Evil 2 release keeps its files under x64.
    const node = archive.resolve(`natives/STM/${path}`) ?? archive.resolve(`natives/x64/${path}`);
    return node == null ? [] : { id, node };
  });
};

/** Whether the open game's categories are the ones of `CATEGORY_SOURCE`, for the sidebar to say so. */
export const categoriesFromSource = () => (currentGame() ?? "") in FROM_SOURCE;
