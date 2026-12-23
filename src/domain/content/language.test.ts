import { describe, expect, it } from "vitest";

import { detectLanguage } from "./language";

/**
 * The language detector on samples written like recent Hive posts (shapes from a sample of 1,500
 * posts and 400 snaps read on 2026-12-23: markdown, images, hashtags, bilingual headers).
 */

describe("detectLanguage", () => {
  it("detects Portuguese posts", () => {
    expect(
      detectLanguage(
        "QUE HISTÓRIA É ESSA | O Brasil está em crise econômica?",
        "Uma coisa que eu tenho reparado ultimamente são os comentários sobre uma suposta crise econômica. Basta olhar os números da economia para ver que não é bem assim.\n\n![grafico](https://images.hive.blog/a.png)\n\nO desemprego caiu e a inflação está sob controle. #hive-br #economia",
      ),
    ).toBe("pt");
    expect(
      detectLanguage(
        "Relatório de Curadoria: 2026-12-22",
        "Postagens que receberam aprovação automática do curador @perfilbrasil para 2026-12-22. Se você quer receber o voto, use a tag e escreva em português. Obrigado a todos que estão participando!",
      ),
    ).toBe("pt");
  });

  it("detects Spanish posts", () => {
    expect(
      detectLanguage(
        "Solo necesitaba quedarme.",
        "Pocas veces me he enamorado en mi vida. Nunca he sabido el porqué. No es que no quiera, es que no me pasa. Pero esta vez fue distinto, y por eso quiero contarles lo que me pasó con alguien que me gustaba mucho y que ya no podía seguir guardándomelo.",
      ),
    ).toBe("es");
    expect(
      detectLanguage(
        "Día de Suerte.",
        "Exactamente antier el lunes, asistimos a una fiesta en el centro de comercio de la ciudad. ¿Quién iba a pensar que ese sería nuestro día de suerte? Tal parece que Santa Claus adelantó los regalos este año.",
      ),
    ).toBe("es");
  });

  it("detects English posts", () => {
    expect(
      detectLanguage(
        "Broken Trust",
        "In my place, it is quite rare to see a man going to market to buy ingredients for soup. It is something that is seen as the work of a woman, and I have always wondered why that is the case when we all eat the same food.",
      ),
    ).toBe("en");
    expect(
      detectLanguage(
        "My Actifit Report Card: December 22 2026",
        "It has been a very hot day, no wind, no clouds. It seems a cold front is arriving on the weekend, so I took the chance to walk to the beach and back.\n\n![](https://actifit.io/img.png)\n\nThis report was published via Actifit app.",
      ),
    ).toBe("en");
  });

  it("gives a bilingual post its Portuguese or Spanish part's language, even when the English part is longer", () => {
    expect(
      detectLanguage(
        "[EN/PT] Christmas Is Just Around the Corner!",
        "[EN] Christmas is just around the corner! In just three days, it will be Christmas. The year went by so fast and I can't believe it is almost over. Are you excited for Christmas? I am, because the whole family will be at home with us this year.\n\n---\n\n[PT] O Natal já está batendo na porta! Em apenas três dias será Natal. O ano passou muito rápido e não acredito que já está acabando.",
      ),
    ).toBe("pt");
    expect(
      detectLanguage(
        "En el bucle [ESP/ENG]",
        "Buscando oportunidades de salir adelante tuve que tomar la decisión de volver a vender los helados caseros que hacía mi mamá. No fue fácil, pero era lo que había.\n\n---\n\nLooking for opportunities to get ahead, I had to make the decision to go back to selling the homemade ice pops my mom used to make. It was not easy, but it was what there was.",
      ),
    ).toBe("es");
  });

  it("is undetermined for text too short to tell, as most snaps are", () => {
    expect(detectLanguage("", "Good morning Hive! ☕")).toBe("und");
    expect(detectLanguage("", "Bom dia! ▶ Watch on 3speak.tv")).toBe("und");
    expect(detectLanguage("", "![](https://images.hive.blog/a.jpg) #photography #nature")).toBe("und");
  });

  it("is undetermined for other scripts and other Latin-script languages, never a wrong guess", () => {
    expect(detectLanguage("冬至吃了饺子", "昨天冬至好好享受了一下冬至吃饺子的仪式感，哈哈～我很少记得冬至吃啥，也不怎么在意过冬至，我们这边不是很作兴这个节气！")).toBe("und");
    expect(detectLanguage("Гедзьо-парк в Яремче", "У відпустці заїхав в Яремче і цього разу відвідав Гедзьо-парк. Я був там раніше, ще у 2023 році, і мені дуже сподобалось.")).toBe("und");
    expect(
      detectLanguage(
        "Dziennik #168/2026 - urlop",
        "Dzień dobry. Rozpoczęłam urlop. 11 dni. Nie mam jakiś ambitnych planów. Chcę odpocząć i nie robić głupot. Wyszłam dziś na spacer i było bardzo zimno, ale to jest dla mnie najlepszy czas.",
      ),
    ).toBe("und");
    expect(
      detectLanguage(
        "Guadagni di Più, ma Compri di Meno",
        "Ti hanno aumentato lo stipendio, ma a fine mese te ne rimane di meno. Non è una tua impressione: questo è il problema della inflazione, e anche per questo molto di quello che compri costa più di prima.",
      ),
    ).toBe("und");
    expect(
      detectLanguage(
        "Gibts bei euch Fleisch an Heiligabend?",
        "Hallo liebe Community, ich wollte einmal wissen, ob es bei euch an Heiligabend Fleisch gibt. Bei uns ist das nicht so, wir essen nur Kartoffelsalat mit Würstchen, und das ist auch gut so.",
      ),
    ).toBe("und");
  });

  it("reads the markdown as plain text: links, code and URLs say nothing", () => {
    const code = "```js\nconst the = 'and of to in is that it for was on with';\n```";
    expect(detectLanguage("", `${code}\n\nhttps://the.and.of/to/in/is/that/it/for/was ${code}`)).toBe("und");
  });
});
