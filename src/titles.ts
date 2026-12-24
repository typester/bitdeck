// What each page is called and said to be, in the browser's tab and wherever its link is shown.

import type { Page } from "./page.ts";

export const TITLES: Record<Page, { title: string; description: string }> = {
  map: {
    title: "BitDeck: live map of BitCraft",
    description: "The whole world of BitCraft Online, live: resources and creatures by tier, claims by market and tier, and the quickest way by sea for your boat and the wind.",
  },
  race: {
    title: "BitDeck: skill race",
    description: "A live skill race for BitCraft Online: pick a skill and players, and watch their levels, XP and XP an hour.",
  },
  about: { title: "About BitDeck", description: "What BitDeck is, where its data comes from and what it keeps." },
};
