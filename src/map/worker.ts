import { Feeds } from "./feeds.ts";
import type { Ask, Told } from "./messages.ts";

const TICK_MS = 200;

/** Seconds since the page began, as the page counts them: it gives its beginning as the worker's name. */
const clock = () => (performance.timeOrigin + performance.now() - Number(self.name)) / 1000;

const feeds = new Feeds(clock, (told: Told, ...give) => postMessage(told, { transfer: give as Transferable[] }));
setInterval(() => feeds.tick(), TICK_MS);
onmessage = ({ data }: MessageEvent<Ask>) => feeds.ask(data);
