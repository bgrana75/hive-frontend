import { routes } from "@/config/routes";

import type { TopicRef } from "./post";

/**
 * The ONE place a tag becomes a TopicRef (post pages, cards, the author's pending post). Apart from
 * post.ts because src/config/routes.ts imports post.ts.
 */
export const toTopicRef = (tag: string): TopicRef => ({ tag, url: routes.topic(tag) });
