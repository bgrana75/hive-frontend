/**
 * The row rule of every one-line meta line (a post's PostMeta, a snap's SnapMeta, a video card's
 * author line): one line that never wraps, muted, and every word on ONE baseline (`items-baseline`),
 * so a bold name, a smaller number and the muted age line up whatever their size. Callers add the
 * type size. Pictures and pills on such a line (an avatar, a Badge) are centred on it: inline
 * pictures with `align-middle` inside the text (UserLink's byline, CommunityLink's place), a Badge
 * wrapped in `self-center`.
 */
export const META_LINE = "flex min-w-0 items-baseline gap-x-1.5 whitespace-nowrap text-muted-foreground";
