import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { generateSitemap, sitemapUrlsFor } from "../tools/generate-sitemap.mjs";

const script = await readFile(new URL("../public-page-seo.js", import.meta.url), "utf8");
const languages = ["he", "en", "pl", "de", "cs"];
const routes = ["/", "/nearby.html", "/experiences.html"];
function page(href, existing = []) {
  const elements = existing;
  const handlers = new Map();
  const element = attributes => ({
    attributes: { ...attributes },
    setAttribute(key, value) { this.attributes[key] = value; },
    hasAttribute(key) { return Object.hasOwn(this.attributes, key); },
  });
  const head = {
    appendChild(node) { elements.push(node); },
    querySelector(selector) {
      const filters = [...selector.matchAll(/\[([^=]+)="([^"]*)"\]/g)];
      return elements.find(node => filters.every(([, key, value]) => node.attributes[key] === value)) || null;
    },
  };
  const location = new URL(href);
  const context = {
    URL, URLSearchParams, location,
    document: { head, createElement: () => element({}), addEventListener: (name, fn) => handlers.set(name, fn) },
    window: { addEventListener: (name, fn) => handlers.set(name, fn) },
  };
  vm.runInNewContext(script, context);
  return { elements, handlers, context, head, element };
}
const canonical = state => state.head.querySelector('link[rel="canonical"]').attributes.href;

test("all reported public routes have one same-language canonical, matching the sitemap", () => {
  for (const route of routes) for (const language of languages) {
    const href = `https://wroc-love.com${route}?lang=${language}&utm_campaign=paid&place=rynek#map`;
    const state = page(href);
    const expected = `https://wroc-love.com${route}${language === "he" ? "" : `?lang=${language}`}`;
    assert.equal(canonical(state), expected);
    assert.equal(state.context.location.href, href, "visitor navigation and attribution remain untouched");
    assert.equal(state.elements.filter(x => x.attributes.rel === "canonical").length, 1);
    assert.deepEqual(sitemapUrlsFor(route === "/" ? "index.html" : route.slice(1), '<head><script data-public-page-seo src="/public-page-seo.js?v=hash"></script></head>'),
      route === "/experiences.html" ? [] : languages.map(code => `https://wroc-love.com${route}${code === "he" ? "" : `?lang=${code}`}`));
  }
});

test("language alternates are reciprocal and include self and a default", () => {
  for (const language of languages) {
    const state = page(`https://wroc-love.com/nearby.html?lang=${language}`);
    const alternates = state.elements.filter(x => x.attributes.rel === "alternate");
    assert.equal(alternates.length, 6);
    for (const code of languages) assert.equal(alternates.find(x => x.attributes.hreflang === code).attributes.href,
      `https://wroc-love.com/nearby.html${code === "he" ? "" : `?lang=${code}`}`);
    assert.equal(alternates.find(x => x.attributes.hreflang === "x-default").attributes.href, "https://wroc-love.com/nearby.html");
  }
});

test("language changes and history navigation update one canonical without adding duplicates", () => {
  const state = page("https://wroc-love.com/?lang=he");
  state.handlers.get("wroc-language-change")({ detail: { language: "pl" } });
  assert.equal(canonical(state), "https://wroc-love.com/?lang=pl");
  state.context.location.search = "?lang=de&utm_source=facebook";
  state.handlers.get("popstate")();
  assert.equal(canonical(state), "https://wroc-love.com/?lang=de");
  vm.runInNewContext(script, state.context);
  assert.equal(state.elements.filter(x => x.attributes.rel).length, 7);
});

test("foreign homepage search and link metadata never retain Hebrew after a language switch", () => {
  const state = page("https://wroc-love.com/?lang=he&utm_source=facebook&utm_content=original");
  const metadata = key => state.head.querySelector(`meta[property="${key}"]`)
    || state.head.querySelector(`meta[name="${key}"]`);
  assert.match(state.context.document.title, /וורוצלב/);
  const initialCount = state.elements.length;
  for (const language of ["en", "pl", "de", "cs", "he", "en"]) {
    state.handlers.get("wroc-language-change")({ detail: { language } });
    assert.equal(state.elements.length, initialCount, "metadata is updated rather than duplicated");
    assert.equal(metadata("og:title").attributes.content, state.context.document.title);
    assert.equal(metadata("twitter:title").attributes.content, state.context.document.title);
    assert.equal(metadata("og:url").attributes.content, canonical(state));
    assert.equal(metadata("description").attributes.content, metadata("og:description").attributes.content);
    assert.equal(metadata("description").attributes.content, metadata("twitter:description").attributes.content);
    if (language !== "he") {
      for (const node of state.elements.filter(x => x.attributes.content)) {
        assert.doesNotMatch(node.attributes.content, /[\u0590-\u05ff]/, JSON.stringify(node.attributes));
      }
    }
  }
  assert.equal(metadata("og:image").attributes.content, "https://wroc-love.com/assets/rynek-market-square.jpg");
  assert.equal(state.context.location.search, "?lang=he&utm_source=facebook&utm_content=original");
});

test("the final rendered language wins over a translated or saved homepage title", () => {
  const state = page("https://wroc-love.com/");
  state.context.document.documentElement = { lang: "en" };
  state.context.document.title = "פחות זמן לתכנן";
  state.handlers.get("DOMContentLoaded")();
  assert.equal(state.context.document.title, "WROC-LOVE | Wrocław and Lower Silesia travel maps");
  assert.equal(canonical(state), "https://wroc-love.com/?lang=en");
  assert.doesNotMatch(state.head.querySelector('meta[name="description"]').attributes.content, /[\u0590-\u05ff]/);
});

test("the public homepage declares the real brand without exposing the owner identity", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json" id="wroc-brand-schema">([\s\S]*?)<\/script>/)[1]);
  const website = schema["@graph"].find(x => x["@type"] === "WebSite");
  const organization = schema["@graph"].find(x => x["@type"] === "Organization");
  assert.equal(website.name, "WROC-LOVE");
  assert.equal(website.url, "https://wroc-love.com/");
  assert.ok(website.alternateName.includes("wroc-love.com"));
  assert.equal(website.publisher["@id"], organization["@id"]);
  assert.doesNotMatch(JSON.stringify(schema), /\b(?:Gil Sher|Rachel Filer)\b|רחל|גיל שר|@gmail\.com/i);
  assert.ok(html.indexOf('<title>') < html.indexOf('data-public-page-seo'), "initial metadata exists before the language updater runs");
});

test("unknown language and index alias normalize without copying filters, fragments or tracking", () => {
  assert.equal(canonical(page("https://wroc-love.com/index.html?lang=invalid&next=https://example.com#private")), "https://wroc-love.com/");
  assert.equal(canonical(page("https://wroc-love.com/experiences.html?lang=he&experience=ostrow-tumski-lamplighter")), "https://wroc-love.com/experiences.html");
});

test("private routes and explicit server canonicals are never rewritten", () => {
  for (const route of ["/personal-trip.html", "/owner-dashboard/", "/management/social-analytics/", "/trip-album.html", "/share/he/home.html"]) {
    assert.equal(page(`https://wroc-love.com${route}?lang=en`).elements.length, 0);
  }
  const existing = { attributes: { rel: "canonical", href: "https://wroc-love.com/" }, hasAttribute() { return false; } };
  const state = page("https://wroc-love.com/?lang=en", [existing]);
  assert.equal(canonical(state), "https://wroc-love.com/");
  assert.equal(state.elements.length, 1);
});

test("opt-in is explicit and cannot include private or noindex pages in a sitemap", () => {
  const marker = '<script src="/public-page-seo.js" data-public-page-seo></script>';
  assert.deepEqual(sitemapUrlsFor("index.html", `<head><!-- ${marker} --></head>`), ["https://wroc-love.com/"]);
  assert.deepEqual(sitemapUrlsFor("index.html", `<head><meta name="robots" content="noindex">${marker}</head>`), []);
  assert.deepEqual(sitemapUrlsFor("personal-trip.html", `<head>${marker}</head>`), []);
});

test("the three actual page heads opt in and their metadata script is shipped and versioned", async () => {
  for (const file of ["index.html", "nearby.html", "experiences.html"]) {
    const html = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    const head = html.split("</head>")[0];
    assert.match(head, /<script src="\/public-page-seo\.js" data-public-page-seo><\/script>/);
    assert.doesNotMatch(head, /rel=["']canonical["']/);
  }
  const build = await readFile(new URL("../build-static.mjs", import.meta.url), "utf8");
  assert.match(build, /"public-page-seo\.js"/);
  assert.match(build, /"\/public-page-seo\.js"/);
});

test("built sitemap excludes the redirecting experience index and retains ten home/map variants", async () => {
  const root = await mkdtemp(join(tmpdir(), "wroc-public-seo-"));
  // Temp fixtures contain only these small public HTML files.
  try {
    for (const file of ["index.html", "nearby.html", "experiences.html"]) {
      await writeFile(join(root, file), await readFile(new URL(`../${file}`, import.meta.url), "utf8"));
    }
    const urls = await generateSitemap(root);
    assert.equal(urls.length, 10);
    assert.equal(new Set(urls).size, 10);
    assert.ok(urls.includes("https://wroc-love.com/nearby.html?lang=en"));
    assert.ok(!urls.includes("https://wroc-love.com/experiences.html"));
    assert.ok(urls.every(url => !/experience=|place=|utm_|#/.test(url)));
  } finally {
    const { rm } = await import("node:fs/promises");
    await rm(root, { recursive: true, force: true });
  }
});


test("real experience stories keep distinct canonical IDs and reciprocal same-story languages", () => {
  for (const id of ["wroclaw-history-trail", "wroclaw-prague-public-transport", "ostrow-tumski-lamplighter"]) {
    const original = `https://wroc-love.com/experiences.html?lang=pl&experience=${id}&utm_source=facebook#experience-gallery`;
    const state = page(original);
    state.context.window.WROC_HOME_EXPERIENCES = [{ id }];
    state.context.document.documentElement = { lang: "pl" };
    state.handlers.get("DOMContentLoaded")();
    assert.equal(canonical(state), `https://wroc-love.com/experiences.html?lang=pl&experience=${id}`);
    for (const language of languages) assert.equal(state.head.querySelector(`link[rel="alternate"][hreflang="${language}"]`).attributes.href,
      `https://wroc-love.com/experiences.html?${language === "he" ? "" : `lang=${language}&`}experience=${id}`);
    assert.equal(state.context.location.href, original);
    state.context.location.search = `?lang=en&experience=${id}&utm_source=facebook`;
    state.handlers.get("wroc-language-change")({ detail: { language: "en" } });
    assert.equal(canonical(state), `https://wroc-love.com/experiences.html?lang=en&experience=${id}`);
    assert.equal(state.elements.filter(x => x.attributes.rel === "canonical").length, 1);
  }
});

test("redirecting experience offerings name their actual map destination", () => {
  for (const query of ["", "&experience=walk-with-our-guide", "&experience=unknown"]) {
    const state = page("https://wroc-love.com/experiences.html?lang=en" + query);
    state.context.window.WROC_HOME_EXPERIENCES = [{ id: "walk-with-our-guide", destinationPath: "/products/interactive-maps/guides.html" }];
    state.context.document.documentElement = { lang: "en" };
    state.handlers.get("DOMContentLoaded")();
    assert.equal(canonical(state), "https://wroc-love.com/products/interactive-maps/guides.html?lang=en");
  }
});

test("the reported extensionless nearby alias and public map pages receive canonical coverage", () => {
  assert.equal(canonical(page("https://wroc-love.com/nearby?lang=de&utm_medium=organic&place=zoo-wroclaw")), "https://wroc-love.com/nearby.html?lang=de");
  for (const route of ["guides", "excursions"]) for (const language of languages) {
    const original = `https://wroc-love.com/products/interactive-maps/${route}.html?lang=${language}&utm_source=facebook&place=zoo-wroclaw`;
    const state = page(original);
    assert.equal(canonical(state), `https://wroc-love.com/products/interactive-maps/${route}.html${language === "he" ? "" : `?lang=${language}`}`);
    assert.equal(state.context.location.href, original);
  }
  const state = page("https://wroc-love.com/products/interactive-maps/excursions.html?lang=pl&trip=wroclaw-torun-copernicus-day-trip&utm_campaign=trip");
  state.context.window.WROC_LOWER_SILESIA_EXCURSIONS = { excursions: [{ id: "wroclaw-torun-copernicus-day-trip" }] };
  state.context.document.documentElement = { lang: "pl" };
  state.handlers.get("DOMContentLoaded")();
  assert.equal(canonical(state), "https://wroc-love.com/products/interactive-maps/excursions.html?lang=pl&trip=wroclaw-torun-copernicus-day-trip");
});

test("sitemap publishes distinct stories and trips, excluding alias offerings and tracking", async () => {
  const root = await mkdtemp(join(tmpdir(), "wroc-content-seo-"));
  try {
    await mkdir(join(root, "data"));
    await mkdir(join(root, "products/interactive-maps"), { recursive: true });
    const html = '<head><script src="/public-page-seo.js" data-public-page-seo></script></head>';
    await writeFile(join(root, "experiences.html"), html);
    await writeFile(join(root, "products/interactive-maps/guides.html"), html);
    await writeFile(join(root, "products/interactive-maps/excursions.html"), html);
    await writeFile(join(root, "data/home-experiences.js"), 'window.WROC_HOME_EXPERIENCES = [{id:"walk-with-our-guide", destinationPath:"/products/interactive-maps/guides.html"},{id:"wroclaw-prague-public-transport"}];');
    await writeFile(join(root, "data/lower-silesia-excursions.js"), 'window.WROC_LOWER_SILESIA_EXCURSIONS = {excursions:[{id:"wroclaw-torun-copernicus-day-trip"}]};');
    const urls = await generateSitemap(root);
    assert.equal(urls.length, 20);
    assert.ok(urls.includes("https://wroc-love.com/experiences.html?lang=pl&experience=wroclaw-prague-public-transport"));
    assert.ok(urls.includes("https://wroc-love.com/products/interactive-maps/excursions.html?lang=pl&trip=wroclaw-torun-copernicus-day-trip"));
    assert.ok(!urls.some(url => url.includes("experience=walk-with-our-guide") || /utm_|place=|#/.test(url)));
    assert.ok(!urls.some(url => /experiences\.html(?:\?lang=[a-z]+)?$/.test(url)));
  } finally { const { rm } = await import("node:fs/promises"); await rm(root, { recursive: true, force: true }); }
});
