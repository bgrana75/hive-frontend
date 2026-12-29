/**
 * The rendered-content torture test for /dev/ui: one Hive body that exercises every rule of the
 * content renderer (src/domain/content/content-renderer.ts) and every style of `.hive-content`.
 * This is fixture data in Hive's own dialect (markdown mixed with HTML), not UI text, so it is not
 * in the messages file. Hostile parts must come out inert: check them in the page source.
 */
export const CONTENT_SAMPLE = `# Heading one becomes h2

Plain paragraph with **bold**, *italic*, ~~struck~~, \`inline code\`, a mention @hiveio, a tag #photography,
a fake mention in an email name@example.com and an [external link](https://example.org/page).
Line breaks are kept,
like this one.

## Links to other Hive frontends stay here

- [A peakd post](https://peakd.com/hive-174578/@hiveio/announcing-the-launch-of-hive-blockchain)
- [An ecency profile](https://ecency.com/@hiveio)
- [A hive.blog community](https://hive.blog/trending/hive-174578)
- https://inleo.io/@hiveio/announcing-the-launch-of-hive-blockchain

### Images

A bare image URL becomes an image:

https://i.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg

<center>
<img src="https://i.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg" width="400" height="300" alt="Centred with size">
<sub>A centred caption</sub>
</center>

<div class="pull-right">

![floated](https://images.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg)

</div>

Text next to a picture floated right (from 640px up; stacked on phones). Lorem ipsum dolor sit amet,
consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.

<div class="text-justify">

A justified paragraph, as many Hive authors write them, with enough words to show the effect across
more than one line of the column at the desktop width.

</div>

### Video: click to load

https://www.youtube.com/watch?v=dQw4w9WgXcQ

https://3speak.tv/watch?v=threespeak/hcrnmzfh

### Table that scrolls in its own box

| Coin | Price | Change | Volume | Market cap | Supply | Notes |
|---|---:|---:|---:|---:|---:|---|
| HIVE | 0.31 | +2.1% | 12,345,678 | 150,000,000 | 480,000,000 | the chain itself |
| HBD | 1.00 | 0.0% | 1,234,567 | 30,000,000 | 30,000,000 | the stable one |

### Code

\`\`\`ts
const answer: number = 42; // <script>alert("not run")</script>
\`\`\`

> A blockquote, with a nested **bold** word.

1. First
2. Second
   - nested bullet

<details><summary>Spoiler</summary>Hidden text</details>

---

### Hostile input (must render inert)

<script>alert("xss")</script>
<img src="x" onerror="alert('xss')">
<a href="javascript:alert('xss')">javascript link</a>
<iframe src="https://evil.example/"></iframe>
<div style="position:fixed;inset:0;background:red">style is dropped</div>
<form action="https://evil.example/"><input name="password"></form>
<svg><script>alert(1)</script></svg>
`;

/**
 * Video files as Hive apps write them (real files, checked 2026-12-23): a Skatehive snap's iframe,
 * a Liketu clip link, and an iframe whose CID is an image (the player falls back to a link). Plus
 * a bare gateway link and a video on a host outside the allow-list, which both stay links.
 */
export const VIDEO_SAMPLE = `Flip for restart 🛹 (Skatehive, as its app writes it)
<iframe src="https://ipfs.skatehive.app/ipfs/bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme"
    title="Gm Gm família" width="100%" height="400" frameborder="0" loading="lazy" allowfullscreen>
</iframe>

🎬 Clip · 0:44 (Liketu)
[Watch clip](https://media.liketu.social/liketu/clips/chireerocks/clip-mxnjvym7-83m1db/play_480p.mp4)

Not a video after all (the CID is a picture): pressing play tries it as a picture through the image proxy, then falls back to a link
<iframe src="https://ipfs.skatehive.app/ipfs/bafkreihm7hwcrjfkvryegi2phwqpiqqfg3v76iepwv4v7lt2yo53s52wta"></iframe>

A bare gateway link stays a link:
https://ipfs.skatehive.app/ipfs/bafybeibv5kyztus3tlnlku7yole7aruaj3lsw2ajzsnitl5k2hertmee3y

<iframe src="https://gateway.pinata.cloud/ipfs/bafybeiexample"></iframe>
`;

/**
 * Snaps for the density checks (fixture data, not UI text): a long formatted one, as some apps
 * write them (a heading, a list, several paragraphs: cut at ten lines in lists, flattened headings),
 * one with a long bare URL (shortened like X) and a named link (left as written), and a short one.
 */
export const SNAP_LONG_SAMPLE = `## Weekend ride report

Took the old coast road this morning, 64 km in total, mostly flat with one nasty climb near the lighthouse.

- Start: 6:10, still dark
- Coffee stop at km 30
- Headwind for the last 15 km, of course

The new tyres were great on the wet patches. Next week I want to try the mountain loop if the weather holds.

Anyone else riding on Sunday? Drop a reply and we can meet at the bridge.

#cycling #hive`;

export const SNAP_LINK_SAMPLE = `Great read on how Hive's resource credits work: https://www.example.com/articles/2026/12/how-resource-credits-really-work-on-hive?ref=snaps

Also my [notes from the meetup](https://example.org/notes/meetup-december-2026-long-address).`;

/** A snap from an app that wraps its text in a block: its paragraphs keep the snap's 6px gap. */
export const SNAP_WRAPPED_SAMPLE = `<div class="text-justify">

First paragraph of a snap written in a front-end that wraps the text in a block.

Second paragraph: the gap above it is the same as in any other snap.

</div>`;

export const SNAP_SHORT_SAMPLE = "Morning everyone ☀️ coffee first, then code.";

/**
 * A long post for the reading-density check (/dev/ui/post): the usual shape of a Hive post, with
 * sections, a list, a quote, code and a picture. Fixture data, not UI text.
 */
export const LONG_POST_SAMPLE = `Winter came early this year, and with it the question every hobby painter dreads: how do you paint snow without it looking like a sheet of paper? I spent the last three weekends on one small canvas, and these are my notes.

## Start with the shadows

Snow is never white. In the morning light the shadows go blue, almost violet, and the lit parts take a warm cream from the low sun. I mixed three greys before touching any white at all.

- A cold grey: ultramarine, burnt umber, a little white
- A warm grey: yellow ochre, a touch of red, white
- A neutral grey to tie the two together

Once those were down, the white only had to go where the light actually hits.

## The squirrel problem

> Paint what you see, not what you know.

> Squint until only the values are left.

> The light decides the colour, not the object.

I knew squirrels are brown. What I saw, against the snow, was almost black on the shadow side and a bright copper edge where the sun caught the fur. Painting the copper edge first made the whole animal sit in the scene.

### Brushes and settings

For anyone who asked in the comments last time, this is the whole kit:

\`\`\`
Flat 12   – sky and large snow areas
Round 4   – branches
Rigger 1  – fur edge, twigs
Medium    – 1 part linseed, 2 parts solvent
\`\`\`

![The finished canvas](https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image)

## What I would do differently

I would block in the background trees much darker. They ended up the same value as the snow shadows, so the depth flattens out halfway up the canvas. Next time I will squint more and trust the values over the colours.

Thanks for reading, and if you paint snow too, tell me how you handle the whites. I read every comment.`;

/**
 * A post as PeakD and other front-ends often write it (reader report, 2026-12-28): the whole text in
 * a `<div class="text-justify">`, paragraphs as `<p>&emsp; …</p>` (an indent), pictures in
 * `<center>` with a `<sub>` caption and an empty `<p></p>` spacer, a link closed with a typed
 * `<\a>`, a linked banner and a centred footer. /dev/ui/post shows it after LONG_POST_SAMPLE: its
 * paragraphs must have the same gap as the ones above and normal size after the captions.
 * Fixture data, not UI text.
 */
export const WRAPPED_POST_SAMPLE = `<div class = "text-justify">

<p>&emsp; The second half of these notes I wrote on my phone, in another app, so it comes wrapped the way those apps write a post: every paragraph its own HTML block, with an indent.</p>

<p>&emsp; The gap between these paragraphs must be the same as above, and the text after the caption below must be the normal size, not the caption's.</p>

<center>
![](https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image)
</center>

<div class="text-center"><sub><a href="https://hivebr.app/@hiveio">The same canvas, a week later.</a></sub> </div>
<p></p>

<p>&emsp; A link closed by mistake with a backslash, like this <a href="https://peakd.com/@hiveio"> post <\\a> still ends where the author meant, and the rest of the sentence is plain text.</p>

<p>&emsp; Thanks again for reading. @hiveio</p>

<center>[![](https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image)](https://example.org/gallery)</center>
<center><sub> Banner made in my notebook </sub> </center>
<p></p>

____

<center><div>

**Let's connect:** [My gallery](https://example.org/gallery) | [Discord](https://example.org/discord)

**Elsewhere:** [Notes](https://example.org/notes) | [Shop](https://example.org/shop)

</div></center>

</div>`;

export const LONG_COMMENT_SAMPLE = `This is so helpful, thank you for writing the brush list down.

I had the same problem with the background trees last winter. What worked for me was painting them in one pass with a single dark mix, then knocking back the farthest ones with a thin glaze of the sky colour.

Also +1 on the warm cream for lit snow, it changes everything.`;

/** One line and a tall picture, as Threads and Waves often post: never cut (the picture does not count). */
export const SNAP_PICTURE_SAMPLE = `Sunset from the pier tonight, no filter.

![](https://i.ecency.com/DQmb1Dypd4NLmUMUAh9xzfvp6gh7xEKpRQ1cT52hgMoGuM2/1000035056.jpg)`;

/** Long text with a picture at the end: the text is cut at ten lines, the picture stays whole under it. */
export const SNAP_LONG_PICTURE_SAMPLE = `Quick update from the garden project, since a few of you asked last week.

The tomatoes finally came in. We planted them late because of the rain in October, so I had given up on them, but the last three weeks of sun did the trick.

The beans were a disaster: something ate every single leaf in two nights. My neighbour swears it was snails, I think it was the rabbits.

Next season I want to try raised beds along the fence, with a proper drip line so I stop forgetting to water on weekends.

The compost bin is the one thing that worked from day one. Kitchen scraps, dry leaves from the street, a turn every Sunday, and after two months it already looks like soil. I am almost proud of it.

I also tried growing basil indoors on the kitchen window. It grew fast, then the cat discovered it. We now have a cat that smells of pesto and no basil.

For the winter I will keep it simple: garlic in the long bed, a cover crop everywhere else, and a lot of reading about soil.

If anyone has a cheap drip kit they like, tell me which one.

![](https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image)`;
