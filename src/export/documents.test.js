import { spawnSync } from "node:child_process";
import path from "node:path";

import { loadExportData, loadGameConfig } from "#cli/export";
import { loadGame } from "#cli/util";
import { documents } from "#export/documents";
import { exportJobs } from "#export/names";

const data = { ...loadExportData(), slug: "18Test" };

const list = (changes = {}, configChanges, options, exportData = data) => {
  const game = { ...loadGame("18Test"), ...changes };
  const config = configChanges
    ? { ...loadGameConfig(game), ...configChanges }
    : loadGameConfig(game);
  return documents(game, config, exportData, options);
};

const ids = (docs) => docs.map((doc) => doc.id);
const byId = (docs, id) => docs.find((doc) => doc.id === id);

describe("documents", () => {
  const docs = list();

  it("lists the pdf documents in print order", () => {
    expect(
      docs
        .filter((doc) => doc.formats.includes("pdf") && doc.mode !== "item")
        .map((doc) => doc.basename),
    ).toEqual([
      "background",
      "cards-miniEuroDie",
      "charters",
      "map",
      "map-paginated",
      "market",
      "market-paginated",
      "par",
      "revenue",
      "revenue-paginated",
      "tile-manifest",
      "tiles-die",
      "tokens",
    ]);
  });

  it("gives every document a unique id", () => {
    expect(new Set(ids(docs)).size).toBe(docs.length);
  });

  it("has the route and query of the page", () => {
    expect(byId(docs, "map/paginated")).toMatchObject({
      kind: "map",
      route: "/games/18Test/map",
      query: { paginated: "true" },
      mode: "paginated",
      formats: ["pdf"],
      size: null,
    });
    expect(byId(docs, "tiles/26|T2").route).toBe("/games/18Test/tiles/26%7CT2");
  });

  it("uses the slug in the routes", () => {
    const game = loadGame("18Test");
    const other = documents(game, loadGameConfig(game), {
      ...data,
      slug: "render:18Test",
    });
    expect(
      other.every((doc) => doc.route.startsWith("/games/render:18Test/")),
    ).toBe(true);
  });

  it("has png sizes in inches for single documents and elements", () => {
    expect(byId(docs, "background")).toMatchObject({
      formats: ["pdf", "png"],
      size: { widthIn: 8, heightIn: 10.5 },
      capture: {
        selector: ".printElement",
        viewport: null,
        background: false,
      },
    });
    expect(byId(docs, "market").size.widthIn).toBeCloseTo(13.4);
    expect(byId(docs, "tiles/1")).toMatchObject({
      mode: "item",
      formats: ["png", "svg"],
      size: { widthIn: 2, heightIn: 2 },
      capture: {
        selector: ".printElement",
        viewport: null,
        background: false,
      },
    });
    expect(byId(docs, "tokens/0").size).toEqual({
      widthIn: 2.4,
      heightIn: 0.6,
    });
    expect(byId(docs, "tokens/20").size).toEqual({
      widthIn: 1.2,
      heightIn: 0.6,
    });
    expect(byId(docs, "charters/0").size.heightIn).toBe(5.25);
    // A minor charter is shorter
    expect(byId(docs, "charters/14").size.heightIn).toBe(3.5);
  });

  it("sizes the minor charters of 3x1minors at half width", () => {
    const docs = list(
      {},
      {
        charters: {
          ...loadGameConfig(loadGame("18Test")).charters,
          layout: "3x1minors",
        },
      },
    );
    const major = byId(docs, "charters/0").size;
    const minor = byId(docs, "charters/14").size;
    expect(minor.widthIn).toBeCloseTo(major.widthIn / 2, 5);
  });

  it("only gives the background to the map, market, par, revenue and tile manifest", () => {
    const pngs = docs.filter((doc) => doc.formats.includes("png"));
    expect(
      pngs.filter((doc) => doc.capture.background).map((doc) => doc.id),
    ).toEqual(["map", "market", "par", "revenue", "tile-manifest"]);
    // Cards, charters, tokens, tiles and the background page
    for (const id of [
      "background",
      "cards/number/1",
      "charters/0",
      "tokens/0",
      "tokens/20",
      "tiles/1",
    ]) {
      expect(byId(docs, id).capture).toMatchObject({ background: false });
    }
  });

  it("has no png for the sheets and paginated documents", () => {
    for (const id of [
      "cards:miniEuroDie",
      "charters",
      "tokens:free",
      "tiles:die",
      "map/paginated",
    ]) {
      expect(byId(docs, id).formats).toEqual(["pdf"]);
    }
    expect(byId(docs, "tile-manifest").size).toBeNull();
  });

  it("sizes each type of card by its own size", () => {
    const sized = list(
      {},
      {
        cards: {
          ...loadGameConfig(loadGame("18Test")).cards,
          layout: "free",
          sizes: { private: { width: 200, height: 100 } },
        },
      },
    );
    const plain = byId(sized, "cards/number/1").size;
    expect(plain).not.toEqual(byId(sized, "cards/private/0").size);
    expect(byId(sized, "cards/share/0").size).toEqual(plain);
    expect(byId(sized, "cards/private/0").size).toEqual({
      widthIn: 2,
      heightIn: 1,
    });
  });

  it("has the card images with a bleed when asked for", () => {
    const game = loadGame("18Test");
    const config = loadGameConfig(game);
    const plain = documents(game, config, data);
    const bled = documents(game, config, data, { cardBleed: 12.5 });
    const cards = (docs) => docs.filter((doc) => doc.kind === "card");

    expect(cards(plain).length).toBeGreaterThan(0);
    for (const doc of cards(plain)) expect(doc.query).toEqual({});
    expect(ids(bled)).toEqual(ids(plain));
    cards(bled).forEach((doc, i) => {
      const before = cards(plain)[i];
      expect(doc.query).toEqual({ cardBleed: 12.5 });
      expect(doc.size.widthIn).toBeCloseTo(before.size.widthIn + 0.25);
      expect(doc.size.heightIn).toBeCloseTo(before.size.heightIn + 0.25);
    });
    // Nothing but the card images changes
    const others = (docs) => docs.filter((doc) => doc.kind !== "card");
    expect(others(bled)).toEqual(others(plain));
    expect(documents(game, config, data, { cardBleed: 0 })).toEqual(plain);
  });

  it("has an svg of the map, market, par, revenue, tiles and tokens only", () => {
    const svgs = docs.filter((doc) => doc.formats.includes("svg"));

    expect(
      svgs
        .map((doc) => doc.kind)
        .filter((kind, i, all) => all.indexOf(kind) === i),
    ).toEqual(["map", "market", "par", "revenue", "token", "tile"]);
    // Not the paginated pages, the sheets, the cards, charters, the
    // background and the tile manifest
    expect(svgs.every((doc) => doc.mode !== "paginated")).toBe(true);
    for (const id of [
      "background",
      "tile-manifest",
      "charters/0",
      "cards/number/1",
    ]) {
      expect(byId(docs, id).formats).not.toContain("svg");
    }
    expect(byId(docs, "map").formats).toEqual(["pdf", "png", "svg"]);
    expect(byId(docs, "tokens/0")).toMatchObject({
      formats: ["png", "svg"],
      capture: { selector: ".token .printElement" },
    });
  });

  it("names the elements like the app does", () => {
    expect(byId(docs, "cards/number/1").basename).toBe("card-number-1");
    expect(byId(docs, "cards/private/0").basename).toBe("card-private-1");
    expect(byId(docs, "cards/train/1").basename).toBe("card-train-2-3+1");
    expect(byId(docs, "cards/share/0").basename).toBe("card-share-1-BLRR");
    expect(byId(docs, "charters/0").basename).toBe("charter-1-BLRR");
    expect(byId(docs, "tokens/0").basename).toBe("token-1-BLRR");
    expect(byId(docs, "tokens/20").basename).toBe("token-21");
    expect(byId(docs, "tiles/26|T2").basename).toBe("tile-26_T2");
  });

  it("has the trains of companies last among the train cards", () => {
    const trains = (config) =>
      ids(list({}, config)).filter((id) => id.startsWith("cards/train/"));
    // The fixture's black railroad has two trains to print on the charter
    expect(trains()).toHaveLength(4);
    expect(
      trains({
        charters: {
          ...loadGameConfig(loadGame("18Test")).charters,
          trainCards: "cards",
        },
      }),
    ).toHaveLength(7);
  });

  it("leaves the trains of half width charters to the cards", () => {
    const config = {
      charters: { ...loadGameConfig(loadGame("18Test")).charters },
    };
    const trains = (layout) =>
      ids(
        list({}, { ...config, charters: { ...config.charters, layout } }),
      ).filter((id) => id.startsWith("cards/train/"));
    // 3x1 charters print their own trains, 3x2 charters have no room for them
    expect(trains("3x1")).toHaveLength(4);
    expect(trains("3x2")).toHaveLength(7);
  });

  it("captures a token inside of the wrapper the page has for it", () => {
    expect(byId(docs, "tokens/0").capture.selector).toBe(
      ".token .printElement",
    );
    expect(byId(docs, "cards/train/0").capture.selector).toBe(".printElement");
  });

  it("has the b18 images last", () => {
    const b18 = docs.filter((doc) => doc.formats.includes("b18"));
    expect(b18.map((doc) => doc.basename)).toEqual([
      "Map",
      "Market",
      "Tokens",
      "Undefined",
      "Yellow",
      "Green",
      "Brown",
      "Offboard",
    ]);
    expect(docs.slice(-b18.length)).toEqual(b18);
  });
});

describe("data checks", () => {
  const kinds = (docs) => [...new Set(docs.map((doc) => doc.kind))];
  const none = {
    companies: undefined,
    map: undefined,
    players: undefined,
    privates: undefined,
    stock: undefined,
    tiles: undefined,
    tokens: undefined,
    trains: undefined,
  };

  it("only has the background and revenue without data", () => {
    expect(
      kinds(list(none).filter((doc) => !doc.formats.includes("b18"))),
    ).toEqual(["background", "revenue"]);
  });

  it("has cards for any of companies, privates, trains or players", () => {
    for (const key of ["companies", "privates", "trains", "players"]) {
      const game = { ...none, [key]: loadGame("18Test")[key] };
      expect(kinds(list(game))).toContain("cards");
    }
    expect(kinds(list(none))).not.toContain("cards");
  });

  it("has tokens for companies or extra tokens", () => {
    expect(kinds(list({ ...none, tokens: ["Round"] }))).toContain("tokens");
    expect(kinds(list({ ...none, companies: [] }))).toContain("tokens");
    expect(kinds(list(none))).not.toContain("tokens");
  });

  it("has charters for companies only", () => {
    expect(kinds(list({ ...none, tokens: ["Round"] }))).not.toContain(
      "charters",
    );
  });

  it("has the market and par when the stock has them", () => {
    const stock = loadGame("18Test").stock;
    expect(
      kinds(list({ ...none, stock: { ...stock, market: undefined } })),
    ).not.toContain("market");
    expect(
      kinds(list({ ...none, stock: { ...stock, par: undefined } })),
    ).not.toContain("par");
    expect(kinds(list({ ...none, stock }))).toEqual(
      expect.arrayContaining(["market", "par"]),
    );
  });

  it("has tile documents for the tiles of a game", () => {
    expect(kinds(list({ ...none, tiles: { 1: 1 } }))).toEqual(
      expect.arrayContaining(["tile-manifest", "tiles", "tile"]),
    );
  });

  it("does not export a token with a quantity of 0", () => {
    const docs = list({
      companies: undefined,
      tokens: [{ quantity: 0 }, "Round", { quantity: 3 }],
    });
    expect(ids(docs).filter((id) => id.startsWith("tokens/"))).toEqual([
      "tokens/0",
      "tokens/1",
    ]);
  });
});

describe("layouts", () => {
  it("has a document for each layout of the config", () => {
    const docs = list({}, { export: { allLayouts: true } });

    const cards = docs.filter((doc) => doc.kind === "cards");
    expect(cards.map((doc) => doc.basename)).toEqual(
      data.layouts.cards.map((layout) => `cards-${layout}`),
    );
    expect(cards[0].query).toEqual({
      "config.cards.layout": data.layouts.cards[0],
    });
    expect(
      docs.filter((doc) => doc.kind === "tokens").map((doc) => doc.basename),
    ).toEqual(data.layouts.tokens.map((layout) => `tokens-${layout}`));
    expect(docs.filter((doc) => doc.kind === "tiles")).toHaveLength(
      data.layouts.tiles.length,
    );
  });
});

describe("paginated documents", () => {
  const game = loadGame("18Test");
  const paginated = (paper) =>
    ids(
      documents(game, { ...loadGameConfig(game), paper }, data).filter(
        (doc) => doc.mode === "paginated",
      ),
    );

  it("has no paginated document for what fits on one page", () => {
    // The par of 18Test fits on a letter page, the others do not
    expect(paginated(loadGameConfig(game).paper)).toEqual([
      "map/paginated",
      "market/paginated",
      "revenue/paginated",
    ]);
    expect(paginated({ width: 5000, height: 5000, margins: 25 })).toEqual([]);
  });

  it("has a paginated document for what does not fit on one page", () => {
    expect(paginated({ width: 300, height: 300, margins: 25 })).toEqual([
      "map/paginated",
      "market/paginated",
      "par/paginated",
      "revenue/paginated",
    ]);
  });
});

describe("map variations", () => {
  it("has the map, and the paginated map, of each variation", () => {
    const map = loadGame("18Test").map;
    const docs = list({ map: [map, map] });

    expect(ids(docs).filter((id) => id.startsWith("map"))).toEqual([
      "map-0",
      "map-0/paginated",
      "map-1",
      "map-1/paginated",
    ]);
    expect(byId(docs, "map-1")).toMatchObject({
      query: { variation: 1 },
      variation: 1,
      basename: "map-1",
    });
    expect(byId(docs, "map-1/paginated")).toMatchObject({
      query: { paginated: "true", variation: 1 },
      basename: "map-1-paginated",
    });
  });
});

describe("sharing with the browser", () => {
  it("has the paths of exportJobs", () => {
    const jobs = exportJobs(loadGame("18Test"), list(), ["pdf", "png"]);
    expect(jobs[0]).toMatchObject({
      format: "pdf",
      path: "18test-background.pdf",
    });
    expect(jobs[1]).toMatchObject({
      format: "png",
      path: "18test-background.png",
    });
  });

  it("names the sheets without their layout when asked to", () => {
    const game = loadGame("18Test");
    const config = loadGameConfig(game);
    const plain = (config) =>
      documents(game, config, { ...data, plainSheetNames: true })
        .filter((doc) => doc.mode === "single" && doc.id.includes(":"))
        .map((doc) => doc.basename);

    expect(plain(config)).toEqual(["cards", "tiles", "tokens"]);
    expect(plain({ ...config, export: { allLayouts: true } })).toContain(
      "cards-free",
    );
  });

  it("runs in Node without the Vite alias", () => {
    const root = path.join(import.meta.dirname, "../..");
    const result = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `await import("#export/documents"); await import("#export/b18"); await import("#export/run"); await import("#util/resolveConfig");`,
      ],
      { cwd: root, encoding: "utf-8" },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});

describe("split cards", () => {
  const cards = (docs) => docs.filter((doc) => doc.kind === "cards");
  const split = { cardSplit: true };

  it("has one sheet when the split is off", () => {
    const docs = list();
    expect(ids(docs)).toContain("cards:miniEuroDie");
    expect(ids(docs).some((id) => id.startsWith("cards:miniEuroDie:"))).toBe(
      false,
    );
  });

  it("has a sheet for each type of card in order", () => {
    const docs = cards(list({}, undefined, split));
    expect(docs.map((doc) => doc.basename)).toEqual([
      "cards-miniEuroDie-privates",
      "cards-miniEuroDie-shares",
      "cards-miniEuroDie-trains",
      "cards-miniEuroDie-numbers",
    ]);
    expect(byId(docs, "cards:miniEuroDie:trains")).toMatchObject({
      kind: "cards",
      query: {
        hidePrivates: "true",
        hideShares: "true",
        hideNumbers: "true",
      },
    });
  });

  it("names them without the layout with plainSheetNames", () => {
    const docs = cards(
      list({}, undefined, split, { ...data, plainSheetNames: true }),
    );
    expect(docs.map((doc) => doc.basename)).toEqual([
      "cards-privates",
      "cards-shares",
      "cards-trains",
      "cards-numbers",
    ]);
  });

  it("has a sheet for each layout and type with every layout", () => {
    const docs = cards(
      list({}, { export: { allLayouts: true } }, split, {
        ...data,
        plainSheetNames: true,
      }),
    );
    expect(docs).toHaveLength(4 * data.layouts.cards.length);
    expect(new Set(ids(docs)).size).toBe(docs.length);
    expect(docs.every((doc) => doc.query["config.cards.layout"])).toBe(true);
    expect(docs.map((doc) => doc.basename)).toContain(
      `cards-${data.layouts.cards[0]}-trains`,
    );
  });

  it("leaves out the numbers when the game has no number cards", () => {
    const docs = cards(list({ numberCards: [] }, undefined, split));
    expect(docs.map((doc) => doc.basename)).not.toContain(
      "cards-miniEuroDie-numbers",
    );
    expect(docs.length).toBeGreaterThan(0);
  });

  it("leaves out a type the game has none of", () => {
    const docs = cards(
      list({ privates: undefined, players: undefined }, undefined, split),
    );
    expect(docs.map((doc) => doc.basename)).toEqual([
      "cards-miniEuroDie-shares",
      "cards-miniEuroDie-trains",
    ]);
    expect(
      cards(
        list(
          {
            companies: undefined,
            privates: undefined,
            trains: undefined,
            players: undefined,
          },
          undefined,
          split,
        ),
      ),
    ).toEqual([]);
  });

  it("counts trains that print on cards", () => {
    const trains = loadGame("18Test").trains.map((train) => ({
      ...train,
      quantity: 0,
      print: undefined,
    }));
    const docs = cards(list({ trains }, undefined, split));
    expect(docs.map((doc) => doc.basename)).not.toContain(
      "cards-miniEuroDie-trains",
    );
  });
});
