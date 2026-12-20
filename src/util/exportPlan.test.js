import { games } from "@/data";
import defaultConfig from "@/defaults.json";
import { DOCS } from "@/export/select.js";
import { validateRequest } from "@/export/service.js";
import {
  exportDefaults,
  exportPages,
  exportablePage,
  planExport,
  planSingle,
} from "@/util/exportPlan";

// 18Test as the app has it loaded
const game = {
  ...games["18Test"],
  meta: { id: "18Test", type: "bundled", slug: "18Test" },
};

const layers = (storedConfig = {}) => ({
  defaultConfig,
  userConfig: {},
  storedConfig,
});

const paths = (request) => request.jobs.map(({ path }) => path);

describe("planExport", () => {
  it("exports the layout of the config with current, also when the config exports every layout", () => {
    const request = planExport(game, layers({ export: { allLayouts: true } }), {
      formats: ["pdf"],
      docs: ["cards"],
      layouts: "current",
    });

    expect(paths(request)).toEqual(["pdf/18test-cards.pdf"]);
  });

  it("exports every layout with all, also when the config does not", () => {
    const request = planExport(
      game,
      layers({ export: { allLayouts: false } }),
      {
        formats: ["pdf"],
        docs: ["cards"],
        layouts: "all",
      },
    );

    expect(paths(request)).toEqual(
      expect.arrayContaining([
        "pdf/18test-cards-free.pdf",
        "pdf/18test-cards-miniEuroDie.pdf",
        "pdf/18test-cards-dtgDie.pdf",
      ]),
    );
    expect(paths(request)).not.toContain("pdf/18test-cards.pdf");
  });

  it("follows the config without a layouts choice", () => {
    const request = planExport(game, layers({ export: { allLayouts: true } }), {
      formats: ["pdf"],
      docs: ["cards"],
    });

    expect(paths(request)).toContain("pdf/18test-cards-free.pdf");
  });

  it("follows the config of the game only when the user allows it", () => {
    const options = { formats: ["pdf"], docs: ["cards"] };

    expect(paths(planExport(game, layers(), options))).not.toContain(
      "pdf/18test-cards-free.pdf",
    );
    expect(
      paths(planExport(game, layers({ allowGameConfig: true }), options)),
    ).toContain("pdf/18test-cards-free.pdf");
  });
});

// The renderer plans, the main process checks and runs: what is planned must be
// a request the main process takes, and survive being sent over IPC
describe("exportPages", () => {
  it("only has pages that can be exported, not the Board18 images", () => {
    expect(exportPages(game, layers()).sort()).toEqual([...DOCS].sort());
  });
});

describe("planned svg requests", () => {
  it("name an svg for each map, market, par, revenue, tile and token", () => {
    const request = planExport(game, layers(), { formats: ["svg"] });
    const names = paths(request);

    expect(names).toEqual(
      expect.arrayContaining([
        "svg/18test-map.svg",
        "svg/18test-market.svg",
        "svg/18test-par.svg",
        "svg/18test-revenue.svg",
        "svg/18test-tile-1.svg",
        "svg/18test-token-1-BLRR.svg",
      ]),
    );
    expect(names.every((name) => name.endsWith(".svg"))).toBe(true);
    expect(names.some((name) => /paginated|cards|charters/.test(name))).toBe(
      false,
    );
  });

  it("only have the documents asked for", () => {
    const request = planExport(game, layers(), {
      formats: ["svg"],
      docs: ["map"],
    });

    expect(paths(request)).toEqual(["svg/18test-map.svg"]);
  });
});

describe("planned requests", () => {
  it("are valid for every format", () => {
    const request = planExport(game, layers(), {
      formats: ["pdf", "png", "svg", "b18"],
      b18: { version: "1.0", author: "Pat" },
    });

    expect(new Set(request.jobs.map(({ format }) => format))).toEqual(
      new Set(["pdf", "png", "svg", "b18"]),
    );
    expect(() => validateRequest(request)).not.toThrow();
    expect(structuredClone(request)).toEqual(request);
  });

  it.each(["pdf", "png"])("are valid for a single %s", (format) => {
    const request = planSingle(
      game,
      layers(),
      { pathname: "/games/18Test/map", search: "?variation=0" },
      format,
    );

    expect(() => validateRequest(request)).not.toThrow();
    expect(structuredClone(request)).toEqual(request);
  });
});

describe("the custom images of a request", () => {
  const assets = { icons: { star: "<svg/>" }, logos: {}, trains: {} };
  const empty = { icons: {}, logos: {}, trains: {} };
  const where = { pathname: "/games/18Test/map", search: "" };

  it("go with the request of a bundled or browser game, and are valid", () => {
    const request = planExport(game, layers(), { formats: ["svg"] }, assets);
    expect(request.assets).toBe(assets);
    expect(() => validateRequest(request)).not.toThrow();
    expect(structuredClone(request)).toEqual(request);
    expect(planSingle(game, layers(), where, "png", assets).assets).toBe(
      assets,
    );
  });

  it("are left out when there are none", () => {
    expect(planExport(game, layers(), {}).assets).toBeUndefined();
    expect(planExport(game, layers(), {}, empty)).not.toHaveProperty("assets");
    expect(planSingle(game, layers(), where, "png")).not.toHaveProperty(
      "assets",
    );
  });

  it("are not sent for a game file, the main process reads its folder", () => {
    const file = { ...game, meta: { ...game.meta, type: "electron" } };
    expect(planExport(file, layers(), {}, assets)).not.toHaveProperty("assets");
    expect(planSingle(file, layers(), where, "pdf", assets)).not.toHaveProperty(
      "assets",
    );
  });
});

describe("planExport with the exports of a game", () => {
  const exporting = (exports) => ({ ...game, exports });
  const formatsOf = (request) => [
    ...new Set(request.jobs.map(({ format }) => format)),
  ];

  it("takes the options of the game over the defaults of the app", () => {
    const request = planExport(
      exporting({
        formats: ["png", "b18"],
        docs: ["map"],
        png: { dpi: 100 },
        b18: { version: "7", author: "Game" },
      }),
      layers(),
      {},
    );

    expect(formatsOf(request).sort()).toEqual(["b18", "png"]);
    expect(request.dpi).toBe(100);
    expect(request.b18.json).toMatchObject({ version: "7", author: "Game" });
    expect(paths(request)).toContain("png/18test-map.png");
    expect(paths(request).some((path) => path.includes("card"))).toBe(false);
  });

  it("plans the card images with the bleed of the game, or the user's", () => {
    const sizes = (request) =>
      request.jobs
        .filter(({ doc }) => doc.kind === "card")
        .map(({ doc }) => doc.query);
    const withGame = planExport(
      exporting({ formats: ["png"], docs: ["cards"], cards: { bleed: 12.5 } }),
      layers(),
      {},
    );
    expect(sizes(withGame).length).toBeGreaterThan(0);
    expect(sizes(withGame)).toEqual(
      sizes(withGame).map(() => ({ cardBleed: 12.5 })),
    );
    const user = planExport(
      exporting({ formats: ["png"], docs: ["cards"], cards: { bleed: 12.5 } }),
      layers(),
      { cardBleed: 0 },
    );
    expect(sizes(user)).toEqual(sizes(user).map(() => ({})));
  });

  it("splits the cards sheet by type with the user's option or the game's", () => {
    const names = (request) => paths(request).filter((p) => /cards/.test(p));
    const user = planExport(game, layers(), {
      formats: ["pdf"],
      docs: ["cards"],
      cardSplit: true,
    });
    expect(names(user)).toEqual([
      "pdf/18test-cards-privates.pdf",
      "pdf/18test-cards-shares.pdf",
      "pdf/18test-cards-trains.pdf",
      "pdf/18test-cards-numbers.pdf",
    ]);
    const splitting = { ...game, exports: { cards: { split: true } } };
    const fromGame = planExport(splitting, layers(), {
      formats: ["pdf"],
      docs: ["cards"],
    });
    expect(names(fromGame)).toEqual(names(user));
    const off = planExport(splitting, layers(), {
      formats: ["pdf"],
      docs: ["cards"],
      cardSplit: false,
    });
    expect(names(off)).toEqual(["pdf/18test-cards.pdf"]);
  });

  it("takes what the user chose over the game", () => {
    const request = planExport(
      exporting({ formats: ["png"], docs: ["map"], png: { dpi: 100 } }),
      layers(),
      { formats: ["pdf"], docs: ["tokens"], dpi: 50 },
    );

    expect(formatsOf(request)).toEqual(["pdf"]);
    expect(request.dpi).toBe(50);
    expect(paths(request)).toEqual(["pdf/18test-tokens.pdf"]);
  });

  it("has the paginated pdf of a page that does not fit on the paper", () => {
    const options = { formats: ["pdf"], docs: ["map"] };

    expect(paths(planExport(game, layers(), options))).toEqual([
      "pdf/18test-map.pdf",
      "pdf/18test-map-paginated.pdf",
    ]);
    expect(
      paths(
        planExport(
          game,
          layers({ paper: { width: 5000, height: 5000, margins: 25 } }),
          options,
        ),
      ),
    ).toEqual(["pdf/18test-map.pdf"]);
  });

  it("layers: the config of the user over the game, a choice over both", () => {
    const options = { formats: ["pdf"], docs: ["cards"] };
    const every = (request) =>
      paths(request).includes("pdf/18test-cards-free.pdf");

    expect(
      every(planExport(exporting({ layouts: "all" }), layers(), options)),
    ).toBe(true);
    expect(
      every(
        planExport(
          exporting({ layouts: "all" }),
          layers({ export: { allLayouts: false } }),
          options,
        ),
      ),
    ).toBe(false);
    expect(
      every(
        planExport(
          exporting({ layouts: "current" }),
          layers({ export: { allLayouts: false } }),
          { ...options, layouts: "all" },
        ),
      ),
    ).toBe(true);
  });

  it("exports only a variation of the game", () => {
    const variations = {
      ...game,
      map: [game.map, game.map],
      exports: { variation: 1, formats: ["pdf"], docs: ["map"] },
    };

    const request = planExport(variations, layers(), {});

    expect(paths(request).length).toBeGreaterThan(0);
    expect(
      request.jobs.every(
        ({ doc }) => doc.variation === undefined || doc.variation === 1,
      ),
    ).toBe(true);
  });

  it("starts the options panel with them", () => {
    const defaults = exportDefaults(
      exporting({
        formats: ["b18"],
        docs: ["map", "tiles"],
        layouts: "all",
        background: "white",
        png: { dpi: 120 },
        b18: { version: "4", author: "Game" },
      }),
      layers(),
    );

    expect(defaults).toEqual({
      formats: ["b18"],
      docs: ["map", "tiles"],
      layouts: "all",
      background: "white",
      variation: null,
      dpi: 120,
      cardBleed: 0,
      cardSplit: false,
      b18: { version: "4", author: "Game" },
    });
  });

  it("starts the options panel with the defaults of the app without them", () => {
    const defaults = exportDefaults(game, layers());

    expect(defaults).toMatchObject({
      formats: ["pdf"],
      layouts: "current",
      dpi: 300,
      b18: { version: "1.0", author: expect.any(String) },
    });
    expect(defaults.docs).toEqual(exportPages(game, layers()));
  });

  it("plans the background of the game, and the one the user chooses", () => {
    const withGame = { ...game, exports: { background: "transparent" } };

    expect(planExport(game, layers(), {}).background).toBe("white");
    expect(planExport(withGame, layers(), {}).background).toBe("transparent");
    expect(
      planExport(withGame, layers(), { background: "white" }).background,
    ).toBe("white");
    expect(
      planSingle(
        withGame,
        layers(),
        { pathname: "/games/18Test/map", search: "" },
        "png",
      ).background,
    ).toBe("transparent");
  });

  // Only the map, market, par, revenue and tile manifest take the background
  it.each([
    ["map", true],
    ["market", true],
    ["par", true],
    ["revenue", true],
    ["tile-manifest", true],
    ["background", false],
    ["cards/number/1", false],
    ["charters/0", false],
    ["tokens/0", false],
    ["tiles/1", false],
  ])("gives the background to a single png of %s: %s", (page, background) => {
    const { jobs } = planSingle(
      game,
      layers(),
      { pathname: `/games/18Test/${page}`, search: "" },
      "png",
    );
    expect(jobs[0].doc.capture.background).toBe(background);
  });

  it("uses the dpi of the game for a single png", () => {
    const request = planSingle(
      exporting({ png: { dpi: 120 } }),
      layers(),
      { pathname: "/games/18Test/map", search: "" },
      "png",
    );

    expect(request.dpi).toBe(120);
  });
});

describe("exportablePage", () => {
  it.each([
    "/games/18Test/cards",
    "/games/18Test/map",
    "/games/18Test/cards/train/0",
    "/games/18Test/charters/1",
    "/games/18Test/tiles/57",
    "/games/18Test/tokens/0",
  ])("is true for %s", (pathname) => {
    expect(exportablePage(pathname, "18Test")).toBe(true);
  });

  it.each([
    ["/games/18Test", "18Test"],
    ["/games/18Test/problems", "18Test"],
    ["/games/18Test/history", "18Test"],
    ["/games/18Test/b18/map", "18Test"],
    ["/games/1889/map", "18Test"],
    ["/docs", "18Test"],
  ])("is false for %s", (pathname, slug) => {
    expect(exportablePage(pathname, slug)).toBe(false);
  });
});

describe("planSingle", () => {
  it("names an element after its page, and shows it in render mode", () => {
    const { jobs } = planSingle(
      game,
      layers(),
      { pathname: "/games/18Test/cards/share/0", search: "" },
      "png",
    );

    expect(jobs).toEqual([
      expect.objectContaining({
        format: "png",
        path: "18test-cards-share-0.png",
        doc: expect.objectContaining({
          route: "/games/render:18Test/cards/share/0",
          query: {},
        }),
      }),
    ]);
  });
});

describe("the variation of an export", () => {
  const varied = {
    ...game,
    map: [
      { ...game.map, name: "North" },
      { ...game.map, name: "South" },
    ],
  };
  const maps = (request) =>
    paths(request).filter(
      (p) => p.includes("-map-") && !p.includes("paginated"),
    );

  it("starts as the variation of the game file, every one without it", () => {
    expect(exportDefaults(varied, layers()).variation).toBe(null);
    expect(
      exportDefaults({ ...varied, exports: { variation: 1 } }, layers())
        .variation,
    ).toBe(1);
    // A variation the game does not have
    expect(
      exportDefaults({ ...varied, exports: { variation: 5 } }, layers())
        .variation,
    ).toBe(null);
    expect(
      exportDefaults({ ...game, exports: { variation: 1 } }, layers())
        .variation,
    ).toBe(null);
  });

  it("is the one of the game file, or the one that is chosen, or every one with null", () => {
    const withFile = { ...varied, exports: { variation: 1 } };
    const options = { formats: ["pdf"], docs: ["map"] };

    expect(maps(planExport(withFile, layers(), options))).toEqual([
      "pdf/18test-map-1.pdf",
    ]);
    expect(
      maps(planExport(withFile, layers(), { ...options, variation: 0 })),
    ).toEqual(["pdf/18test-map-0.pdf"]);
    expect(
      maps(planExport(withFile, layers(), { ...options, variation: null })),
    ).toEqual(["pdf/18test-map-0.pdf", "pdf/18test-map-1.pdf"]);
  });
});
