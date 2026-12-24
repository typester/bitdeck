import type { FeedInfo } from "#relay/feed.ts";
import { RELAYS } from "#relay/relays.ts";

const STATUS_ORDER: FeedInfo["status"][] = ["live", "connecting", "reconnecting", "offline"];

/** The status to show: the worst of the feeds'. */
export function combinedInfo(infos: Iterable<FeedInfo>): FeedInfo {
  let worst: FeedInfo | null = null;
  for (const info of infos) {
    if (!worst || STATUS_ORDER.indexOf(info.status) > STATUS_ORDER.indexOf(worst.status)) worst = info;
  }
  return worst ?? { status: "connecting", relay: RELAYS[0].name };
}
