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
