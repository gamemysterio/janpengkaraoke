import { Flame, Globe2, History, Leaf, Mic2, Music2, Sparkles } from "lucide-react";
import type { MessageKey } from "../i18n/messages";

export type GuestCategoryId = "history" | "all" | "new" | "thai" | "lookthung" | "international" | "chill";

export interface GuestCategory {
  id: GuestCategoryId;
  labelKey: MessageKey;
  icon: typeof Music2;
  /** Pool of YouTube queries for random discovery; empty for the local history category. */
  queries: readonly string[];
}

export const GUEST_CATEGORIES: readonly GuestCategory[] = [
  {
    id: "history",
    labelKey: "guest.catHistory",
    icon: History,
    queries: [],
  },
  {
    id: "all",
    labelKey: "guest.catAll",
    icon: Music2,
    queries: [
      "เพลงยอดนิยม",
      "เพลงฮิต ติดชาร์ต",
      "เพลงดัง TikTok",
      "รวมเพลงฮิต คาราโอเกะ",
      "เพลงคาราโอเกะ ยอดฮิต",
      "เพลงฮิตตลอดกาล",
      "bodyslam potato labanoon",
      "palmy polycat cocktail",
    ],
  },
  {
    id: "new",
    labelKey: "guest.catNew",
    icon: Sparkles,
    queries: [
      "เพลงใหม่มาแรง",
      "เพลงไทยใหม่ล่าสุด",
      "เพลงฮิต 2025 2026",
      "new karaoke hits",
      "เพลงมาใหม่ คาราโอเกะ",
      "เพลงดังล่าสุด",
      "t-pop ใหม่ล่าสุด",
      "viral thai songs karaoke",
    ],
  },
  {
    id: "thai",
    labelKey: "guest.catThai",
    icon: Mic2,
    queries: [
      "เพลงไทยเพราะๆ",
      "เพลงร็อค ไทย",
      "เพลงป๊อป ไทย",
      "เพลงเศร้า ไทย",
      "เพลงยุค 90 2000",
      "เพลงรัก ไทย",
      "แกรมมี่ อาร์เอส ฮิต",
      "เพลงเพื่อชีวิต คาราโอเกะ",
    ],
  },
  {
    id: "lookthung",
    labelKey: "guest.catLookthung",
    icon: Flame,
    queries: [
      "ลูกทุ่ง เพราะ",
      "ลูกทุ่ง ฮิต",
      "ลูกทุ่งอีสาน",
      "หมอลำ คาราโอเกะ",
      "ลูกทุ่งใหม่ล่าสุด",
      "ลูกทุ่งเก่า อมตะ",
      "มนต์แคน ต่าย อรทัย ไผ่ พงศธร",
      "ก้อง ห้วยไร่ โจอี้ ภูวศิษฐ์",
    ],
  },
  {
    id: "international",
    labelKey: "guest.catInternational",
    icon: Globe2,
    queries: [
      "popular english songs",
      "classic rock karaoke",
      "90s pop karaoke",
      "2000s hits karaoke",
      "love songs english karaoke",
      "billboard hits karaoke",
      "ed sheeran bruno mars coldplay",
      "queen taylor swift adele",
    ],
  },
  {
    id: "chill",
    labelKey: "guest.catChill",
    icon: Leaf,
    queries: [
      "acoustic easy listening",
      "เพลงฟังสบาย",
      "เพลงชิลล์ คาราโอเกะ",
      "เพลงอินดี้ เพราะๆ",
      "เพลงรัก ฟังสบาย",
      "bossa acoustic thai",
      "scrubb singularity department",
      "soft pop acoustic karaoke",
    ],
  },
];

/** Picks a random item from `queries`, avoiding `previous` when more than one exists. */
export function pickRandomQuery(
  queries: readonly string[],
  previous?: string,
  rng: () => number = Math.random,
): string {
  if (queries.length === 0) return "";
  if (queries.length === 1) return queries[0];
  const pool = previous ? queries.filter((item) => item !== previous) : queries;
  const source = pool.length > 0 ? pool : queries;
  const index = Math.min(source.length - 1, Math.max(0, Math.floor(rng() * source.length)));
  return source[index];
}

/** Returns a Fisher-Yates shuffled copy without mutating the source array. */
export function shuffleItems<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.max(0, Math.floor(rng() * (i + 1))));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
