import { describe, it, expect } from "vitest";
import {
  parseQuery,
  testOneQueryword,
  testQuerywords,
  testQuery,
  createSearchItem,
  createLocalPageSearchItems,
  createPageItems,
  displayTitle,
  rankQuery,
  rankedSearchIndices,
  RANK_TITLE,
  RANK_KEYWORD,
  RANK_SUBSTRING,
  NO_MATCH,
} from "./search-logic.js";

// ─── parseQuery ──────────────────────────────────────────────────────────

describe("parseQuery", () => {
  it("splits and normalizes a simple query", () => {
    expect(parseQuery("Hello World")).toEqual(["hello", "world"]);
  });

  it("removes diacritics", () => {
    expect(parseQuery("café")).toEqual(["cafe"]);
  });

  it("splits on non-word characters", () => {
    expect(parseQuery("one/two-three")).toEqual(["one", "two", "three"]);
  });

  it("filters out empty tokens", () => {
    expect(parseQuery("  ")).toEqual([]);
    expect(parseQuery("")).toEqual([]);
  });

  it("handles punctuation-heavy input", () => {
    expect(parseQuery("a.b,c!d")).toEqual(["a", "b", "c", "d"]);
  });

  it("tokenizes Arabic words instead of dropping them", () => {
    // `\w` is ASCII-only; the regression we're guarding against tokenized
    // every Arabic string to [] and broke search entirely.
    expect(parseQuery("الحمل")).toEqual(["الحمل"]);
    expect(parseQuery("علامات الخطر أثناء الحمل")).toEqual([
      "علامات",
      "الخطر",
      "اثناء",
      "الحمل",
    ]);
  });

  it("folds Arabic alef variants (أ آ إ → ا) via NFD + combining-mark strip", () => {
    // All four queries should normalize to the same token.
    expect(parseQuery("أم")).toEqual(parseQuery("ام"));
    expect(parseQuery("آم")).toEqual(parseQuery("ام"));
    expect(parseQuery("إم")).toEqual(parseQuery("ام"));
  });

  it("folds Arabic ya/alef-maqsura and ta-marbuta", () => {
    expect(parseQuery("إلى")).toEqual(parseQuery("الي"));
    expect(parseQuery("كرة")).toEqual(parseQuery("كره"));
  });

  it("strips Arabic tashkeel (harakat) and tatweel", () => {
    // Fatha, shadda, kasra, etc. should not affect matching.
    expect(parseQuery("كِتَابٌ")).toEqual(parseQuery("كتاب"));
    // Tatweel is a decorative letter-joining character.
    expect(parseQuery("كتـــاب")).toEqual(parseQuery("كتاب"));
  });

  it("splits on Arabic punctuation (comma U+060C, semicolon U+061B, question mark U+061F)", () => {
    // Note: tokens are returned in their normalized form, so ة folds to ه.
    expect(parseQuery("الحمل،الولادة")).toEqual(["الحمل", "الولاده"]);
    expect(parseQuery("ما هذا؟")).toEqual(["ما", "هذا"]);
  });
});

// ─── testOneQueryword ────────────────────────────────────────────────────

describe("testOneQueryword", () => {
  it("matches exact keyword", () => {
    expect(testOneQueryword("hello", ["hello", "world"])).toBe(true);
  });

  it("matches keyword prefix", () => {
    expect(testOneQueryword("hel", ["hello", "world"])).toBe(true);
  });

  it("fails when no keyword starts with query word", () => {
    expect(testOneQueryword("xyz", ["hello", "world"])).toBe(false);
  });

  it("fails on empty keywords list", () => {
    expect(testOneQueryword("hello", [])).toBe(false);
  });
});

// ─── testQuerywords ──────────────────────────────────────────────────────

describe("testQuerywords", () => {
  it("returns true when all query words match", () => {
    expect(testQuerywords(["hel", "wor"], ["hello", "world"])).toBe(true);
  });

  it("returns false when any query word fails", () => {
    expect(testQuerywords(["hel", "xyz"], ["hello", "world"])).toBe(false);
  });

  it("returns false for empty query words", () => {
    expect(testQuerywords([], ["hello"])).toBe(false);
  });

  it("single query word can match any of multiple keywords", () => {
    expect(testQuerywords(["safe"], ["birth", "safe", "pregnancy"])).toBe(true);
  });
});

// ─── testQuery ───────────────────────────────────────────────────────────

describe("testQuery", () => {
  it("returns false for empty parsed query", () => {
    expect(testQuery("", [], ["keyword"])).toBe(false);
  });

  it("matches by keyword prefix", () => {
    expect(testQuery("preg", ["preg"], ["pregnancy", "birth"])).toBe(true);
  });

  it("fails when keyword does not prefix-match", () => {
    expect(testQuery("xyz", ["xyz"], ["pregnancy", "birth"])).toBe(false);
  });

  it("matches by title substring (case-insensitive)", () => {
    expect(
      testQuery("Freq", ["freq"], ["unrelated"], "Frequently Asked Questions")
    ).toBe(true);
  });

  it("matches by titleKeywords when title substring fails", () => {
    expect(
      testQuery(
        "freq ask",
        ["freq", "ask"],
        ["unrelated"],
        "FAQ Page",
        ["frequently", "asked", "questions"]
      )
    ).toBe(true);
  });

  it("falls back to keywords when title and titleKeywords fail", () => {
    expect(
      testQuery(
        "birth",
        ["birth"],
        ["birth", "pregnancy"],
        "FAQ Page",
        ["faq", "page"]
      )
    ).toBe(true);
  });

  it("title substring match is case-insensitive", () => {
    expect(
      testQuery("SAFE BIRTH", ["safe", "birth"], [], "Safe Birth Companion")
    ).toBe(true);
  });

  it("handles undefined title and titleKeywords gracefully", () => {
    expect(
      testQuery("preg", ["preg"], ["pregnancy"], undefined, undefined)
    ).toBe(true);
  });
});

// ─── createSearchItem ────────────────────────────────────────────────────

describe("createSearchItem", () => {
  it("maps source fields to search item fields", () => {
    const source = {
      title: "Test Page",
      titleKeywords: ["test", "page"],
      route: "/pages/test",
      sectionId: "sec1",
      keywords: ["foo", "bar"],
    };
    expect(createSearchItem(source)).toEqual({
      title: "Test Page",
      titleKeywords: ["test", "page"],
      path: "/pages/test",
      sectionId: "sec1",
      keywords: ["foo", "bar"],
    });
  });

  it("defaults keywords to empty array when missing", () => {
    const source = { title: "No Keywords", route: "/pages/nk" };
    expect(createSearchItem(source).keywords).toEqual([]);
  });

  it("includes searchTitle when present in source", () => {
    const source = {
      title: "Very Long Title",
      searchTitle: "Short",
      route: "/pages/test",
    };
    const item = createSearchItem(source);
    expect(item.searchTitle).toBe("Short");
    expect(item.title).toBe("Very Long Title");
  });

  it("omits searchTitle when not in source", () => {
    const source = { title: "Normal", route: "/pages/test" };
    const item = createSearchItem(source);
    expect(item.searchTitle).toBeUndefined();
  });
});

// ─── displayTitle ────────────────────────────────────────────────────────

describe("displayTitle", () => {
  it("returns searchTitle when present", () => {
    expect(displayTitle({ title: "Long Title", searchTitle: "Short" })).toBe(
      "Short"
    );
  });

  it("falls back to title when searchTitle is absent", () => {
    expect(displayTitle({ title: "Normal Title" })).toBe("Normal Title");
  });
});

// ─── createLocalPageSearchItems ──────────────────────────────────────────

describe("createLocalPageSearchItems", () => {
  it("creates search items from sections array", () => {
    const sections = [
      { title: "Sec A", route: "/pages/p/a", sectionId: "a", keywords: ["x"] },
      { title: "Sec B", route: "/pages/p/b", sectionId: "b", keywords: ["y"] },
    ];
    const items = createLocalPageSearchItems(sections);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("Sec A");
    expect(items[1].sectionId).toBe("b");
  });
});

// ─── createPageItems ─────────────────────────────────────────────────────

describe("createPageItems", () => {
  it("creates items for pages with titles", () => {
    const pages = {
      faq: {
        title: "FAQ",
        route: "/pages/faq",
        keywords: ["faq"],
        sections: [
          {
            title: "FAQ: Question 1",
            route: "/pages/faq/q1",
            sectionId: "q1",
            keywords: ["question"],
          },
        ],
      },
    };
    const items = createPageItems(pages);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("FAQ");
    expect(items[1].title).toBe("FAQ: Question 1");
  });

  it("skips pages without titles", () => {
    const pages = {
      hidden: { route: "/pages/hidden", keywords: ["hidden"] },
    };
    expect(createPageItems(pages)).toHaveLength(0);
  });

  it("handles pages without sections", () => {
    const pages = {
      simple: { title: "Simple", route: "/pages/simple", keywords: ["simple"] },
    };
    const items = createPageItems(pages);
    expect(items).toHaveLength(1);
  });
});

// ─── Integration-style tests ─────────────────────────────────────────────

describe("search integration", () => {
  const pages = {
    birth: {
      title: "Safe Birth",
      titleKeywords: ["safe", "birth"],
      route: "/pages/birth",
      keywords: ["pregnancy", "delivery", "labor"],
      sections: [
        {
          title: "Safe Birth: Warning Signs",
          titleKeywords: ["safe", "birth", "warning", "signs"],
          route: "/pages/birth/warning",
          sectionId: "warning",
          keywords: ["danger", "emergency", "bleeding"],
        },
        {
          title: "Safe Birth: After Delivery",
          titleKeywords: ["safe", "birth", "after", "delivery"],
          route: "/pages/birth/after",
          sectionId: "after",
          keywords: ["postpartum", "breastfeeding", "newborn"],
        },
      ],
    },
  };

  it("finds page by keyword prefix", () => {
    const items = createPageItems(pages);
    const q = parseQuery("preg");
    const matches = items.filter((item) =>
      testQuery("preg", q, item.keywords, item.title, item.titleKeywords)
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].title).toBe("Safe Birth");
  });

  it("finds section by its own keywords", () => {
    const items = createPageItems(pages);
    const q = parseQuery("bleed");
    const matches = items.filter((item) =>
      testQuery("bleed", q, item.keywords, item.title, item.titleKeywords)
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].title).toBe("Safe Birth: Warning Signs");
  });

  it("multi-word query where words span titleKeywords and keywords does not match", () => {
    const items = createPageItems(pages);
    const q = parseQuery("warning bleeding");
    const matches = items.filter((item) =>
      testQuery(
        "warning bleeding",
        q,
        item.keywords,
        item.title,
        item.titleKeywords
      )
    );
    // "warning" is in titleKeywords, "bleeding" is in keywords — but testQuery
    // checks each keyword set independently, so no single set satisfies both words.
    expect(matches).toHaveLength(0);
  });

  it("multi-word query matches when all words are in the same keyword set", () => {
    const items = createPageItems(pages);
    const q = parseQuery("danger bleeding");
    const matches = items.filter((item) =>
      testQuery(
        "danger bleeding",
        q,
        item.keywords,
        item.title,
        item.titleKeywords
      )
    );
    // Both "danger" and "bleeding" are in the Warning Signs section keywords
    expect(matches).toHaveLength(1);
    expect(matches[0].title).toBe("Safe Birth: Warning Signs");
  });

  it("multi-word query fails if one word matches nowhere", () => {
    const items = createPageItems(pages);
    const q = parseQuery("warning xyz");
    const matches = items.filter((item) =>
      testQuery(
        "warning xyz",
        q,
        item.keywords,
        item.title,
        item.titleKeywords
      )
    );
    expect(matches).toHaveLength(0);
  });
});

// ─── Ranking ─────────────────────────────────────────────────────────────

// Page items as the build makes them: no titleKeywords, title words folded
// into keywords (unless the page sets data-no-title-keywords).
function pageItem(title, keywords, extra = {}) {
  return { title, path: "/pages/" + title, keywords, ...extra };
}

function sectionItem(title, titleKeywords, keywords) {
  return {
    title,
    titleKeywords,
    path: "/pages/x/" + title,
    sectionId: title,
    keywords,
  };
}

describe("rankQuery", () => {
  const rank = (query, item) => rankQuery(query, parseQuery(query), item);

  it("ranks a title word prefix first", () => {
    expect(rank("sour", pageItem("Sources", ["references", "sources"]))).toBe(
      RANK_TITLE
    );
  });

  it("uses titleKeywords for sections", () => {
    const s = sectionItem(
      "Warning signs: Heavy bleeding",
      ["warning", "signs", "heavy", "bleeding"],
      ["hemorrhage"]
    );
    expect(rank("bleed", s)).toBe(RANK_TITLE);
    expect(rank("hemor", s)).toBe(RANK_KEYWORD);
  });

  it("ranks a keyword-only match second", () => {
    expect(
      rank("pill", pageItem("Global Resources", ["global", "resources", "pills"]))
    ).toBe(RANK_KEYWORD);
  });

  it("ranks a match inside a title word last", () => {
    expect(
      rank("sources", pageItem("Global Resources", ["global", "resources"]))
    ).toBe(RANK_SUBSTRING);
  });

  it("does not rank by title for a page that opts out of title keywords", () => {
    // data-no-title-keywords: the title is not among the keywords, so its
    // words only reach the raw substring check, as with testQuery
    const p = pageItem("After your abortion", ["recovery"]);
    expect(rank("abort", p)).toBe(RANK_SUBSTRING);
    expect(rank("your abortion", p)).toBe(RANK_SUBSTRING);
    expect(rank("abortion after", p)).toBe(NO_MATCH);
  });

  it("needs every query word in the same set, like testQuery", () => {
    const s = sectionItem(
      "Safe Birth: Warning Signs",
      ["safe", "birth", "warning", "signs"],
      ["danger", "bleeding"]
    );
    expect(rank("warning signs", s)).toBe(RANK_TITLE);
    expect(rank("danger bleed", s)).toBe(RANK_KEYWORD);
    expect(rank("warning bleeding", s)).toBe(NO_MATCH);
  });

  it("returns NO_MATCH for an empty query", () => {
    expect(rank("  ", pageItem("Sources", ["sources"]))).toBe(NO_MATCH);
  });

  it("matches exactly the items testQuery matches", () => {
    const items = [
      pageItem("Sources", ["references", "sources"]),
      pageItem("Global Resources", ["global", "resources", "pills"]),
      pageItem("After your abortion", ["recovery"]),
      sectionItem("More resources: Videos", ["more", "resources", "videos"], ["film"]),
    ];
    for (const query of ["sources", "res", "pill", "film", "abort", "after your", "xyz"]) {
      const q = parseQuery(query);
      for (const item of items) {
        const tested = testQuery(query, q, item.keywords, item.title, item.titleKeywords);
        expect(rankQuery(query, q, item) !== NO_MATCH).toBe(tested);
      }
    }
  });
});

describe("rankedSearchIndices", () => {
  it("puts the Sources page before Resources titles for 'sources'", () => {
    const items = [
      pageItem("Global Resources", ["global", "resources"]),
      sectionItem("More resources: Videos", ["more", "resources", "videos"], []),
      pageItem("Sources", ["references", "sources"]),
      pageItem("Pills", ["pills"]),
    ];
    expect(rankedSearchIndices("sources", items)).toEqual([2, 0, 1]);
  });

  it("orders by tier, then pages before sections, then index", () => {
    const items = [
      sectionItem("Bleeding", ["bleeding"], []), // 0: title, section
      pageItem("Getting ready", ["getting", "ready", "bleeding"]), // 1: keyword, page
      pageItem("Heavy bleeding", ["heavy", "bleeding"]), // 2: title, page
      sectionItem("Return of monthly bleeding", ["return", "of", "monthly", "bleeding"], []), // 3: title, section
      sectionItem("Signs", ["signs"], ["bleeding"]), // 4: keyword, section
    ];
    expect(rankedSearchIndices("bleed", items)).toEqual([2, 0, 3, 1, 4]);
  });

  it("leaves out skipped items", () => {
    const items = [pageItem("Sources", ["sources"]), pageItem("Sources 2", ["sources"])];
    expect(
      rankedSearchIndices("sources", items, (item) => item.title === "Sources")
    ).toEqual([1]);
  });

  it("returns nothing for an empty query", () => {
    expect(rankedSearchIndices("", [pageItem("Sources", ["sources"])])).toEqual([]);
  });
});
