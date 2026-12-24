// How each page's own connections to the relays are, for the badge in the top bar: null while a page asks for nothing live.

import { Watched } from "#lib/watched.ts";
import type { FeedInfo } from "#relay/feed.ts";

export const links = { map: new Watched<FeedInfo | null>(null), race: new Watched<FeedInfo | null>(null), about: new Watched<FeedInfo | null>(null) };
