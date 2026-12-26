import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../analytics.js", import.meta.url), "utf8");

test("Google click IDs reach only the consented Google page URL without private query data", () => {
  const state = page("https://wroc-love.com/?lang=en&gclid=Google_fixture-123&wbraid=braid_fixture&utm_source=youtube&email=private%40example.com", { ga4MeasurementId: "G-ABC123" });
  assert.equal(state.calls().length, 0);
  assert.equal(state.storage.size, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  const config = state.calls().find(c => c[0] === "config")[2];
  const url = new URL(config.page_location);
  assert.equal(url.searchParams.get("gclid"), "Google_fixture-123");
  assert.equal(url.searchParams.get("wbraid"), "braid_fixture");
  assert.equal(url.searchParams.has("email"), false);
  assert.equal(JSON.stringify([...state.storage]).includes("Google_fixture"), false);
  assert.equal(state.calls().some(c => c[0] === "event" && (c[2].gclid || c[2].wbraid)), false);
  const bad = page("https://wroc-love.com/?gclid=private%40example.com", { ga4MeasurementId: "G-ABC123" });
  bad.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.equal(JSON.stringify(bad.calls()).includes("private"), false);
});

function page(url, config = {}, storage = new Map(), environment = {}) {
  const location = new URL(url);
  const scripts = [];
  const listeners = new Map();
  const document = {
    readyState: "complete",
    referrer: environment.referrer || "",
    documentElement: { lang: location.searchParams.get("lang") || "he" },
    head: { appendChild: (script) => scripts.push(script) },
    createElement: () => ({}),
    getElementById: (id) => id === "demo-map" ? environment.demoMap || null : null,
    addEventListener: (name, handler) => listeners.set(name, handler),
  };
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  const window = { WROC_ANALYTICS_CONFIG: config, innerHeight: 800, innerWidth: 1200 };
  vm.runInNewContext(source, { window, document, location, sessionStorage, URL, URLSearchParams, Date: environment.Date || Date, IntersectionObserver: environment.IntersectionObserver, console });
  const calls = () => Array.from(window.dataLayer || [], (entry) => Array.from(entry));
  return { window, document, scripts, listeners, calls, storage };
}

test("no scripts, storage, or events run without consent and verified IDs", () => {
  const state = page("https://wroc-love.com/?lang=he&utm_source=facebook&utm_campaign=test");
  state.window.WROC_ANALYTICS.track("interactive_maps_click", { target_product: "wroclaw-24-hours" });
  assert.equal(state.scripts.length, 0);
  assert.equal(state.storage.size, 0);
  assert.equal(state.calls().length, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: true });
  assert.equal(state.scripts.length, 0);
  assert.equal(state.calls().length, 0);
});

test("first GA initialization on an internal map receives the consented campaign in standard fields", () => {
  const storage = new Map();
  const landing = page("https://wroc-love.com/?utm_source=fb&utm_medium=paid&utm_campaign=puppet&utm_id=campaign-fixture&utm_content=ad-fixture&utm_term=family", {
    firstPartyEndpoint: "https://api.wroc-love.com/place-events/",
  }, storage);
  landing.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.equal(landing.calls().length, 0); // GA may only become available on the next page.
  const map = page("https://wroc-love.com/products/interactive-maps/guides.html?lang=pl&private=omit", { ga4MeasurementId: "G-ABC123" }, storage, { referrer: "https://wroc-love.com/" });
  assert.equal(map.calls().length, 0);
  map.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const config = map.calls().find(c => c[0] === "config")[2];
  assert.equal(config.campaign_source, "fb");
  assert.equal(config.campaign_medium, "paid");
  assert.equal(config.campaign_name, "puppet");
  assert.equal(config.campaign_id, "campaign-fixture");
  assert.equal(config.campaign_content, "ad-fixture");
  assert.equal(config.campaign_term, "family");
  assert.equal(config.page_location, "https://wroc-love.com/products/interactive-maps/guides.html?lang=pl");
  assert.deepEqual(map.calls().filter(c => c[0] === "event").map(c => c[1]), ["page_view", "map_open"]);
});

test("a fresh campaign replaces inherited campaign fields instead of mixing ads", () => {
  const storage = new Map();
  const first = page("https://wroc-love.com/?utm_source=fb&utm_medium=paid&utm_campaign=old&utm_id=old-id&utm_content=old-ad", { ga4MeasurementId: "G-ABC123" }, storage);
  first.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const next = page("https://wroc-love.com/products/interactive-maps/map.html?utm_source=ig&utm_medium=paid&utm_campaign=new", { ga4MeasurementId: "G-ABC123" }, storage);
  next.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const config = next.calls().find(c => c[0] === "config")[2];
  assert.equal(config.campaign_source, "ig");
  assert.equal(config.campaign_name, "new");
  assert.equal(config.campaign_id, undefined);
  assert.equal(config.campaign_content, undefined);
});

test("external organic arrival and expired or withdrawn consent do not inherit a paid GA campaign", () => {
  for (const scenario of ["organic", "expired", "withdrawn"]) {
    const storage = new Map();
    let now = 1800000000000;
    class Clock extends Date { static now() { return now; } }
    const landing = page("https://wroc-love.com/?utm_source=fb&utm_medium=paid&utm_campaign=old", { ga4MeasurementId: "G-ABC123" }, storage, { Date: Clock });
    landing.window.WROC_ANALYTICS.setConsent({ analytics: true });
    if (scenario === "expired") now += 30 * 60 * 1000;
    if (scenario === "withdrawn") landing.window.WROC_ANALYTICS.setConsent({ analytics: false });
    const next = page("https://wroc-love.com/products/interactive-maps/map.html", { ga4MeasurementId: "G-ABC123" }, storage, {
      Date: Clock, referrer: scenario === "organic" ? "https://www.google.com/" : "https://wroc-love.com/",
    });
    next.window.WROC_ANALYTICS.setConsent({ analytics: true });
    const config = next.calls().find(c => c[0] === "config")[2];
    assert.equal(config.campaign_source, undefined, scenario);
    assert.equal(config.campaign_name, undefined, scenario);
  }
});

test("campaign overrides reject personal text and unresolved ad macros", () => {
  const state = page("https://wroc-love.com/products/interactive-maps/map.html?utm_source=fb&utm_medium=paid&utm_campaign=private%40example.com&utm_content=%7B%7Bad.id%7D%7D&utm_id=valid-id", { ga4MeasurementId: "G-ABC123" });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const config = state.calls().find(c => c[0] === "config")[2];
  assert.equal(config.campaign_source, "fb");
  assert.equal(config.campaign_id, "valid-id");
  assert.equal(config.campaign_name, undefined);
  assert.equal(config.campaign_content, undefined);
  assert.equal(JSON.stringify(state.calls()).includes("private"), false);
});

test("consent starts one page view and one map_open per provider", () => {
  const state = page("https://wroc-love.com/products/interactive-maps/map.html?lang=pl&utm_source=instagram&utm_medium=paid_social&utm_campaign=water-tower&private=omit", {
    ga4MeasurementId: "G-ABC123", metaPixelId: "1234567890",
  });
  assert.equal(state.scripts.length, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  assert.deepEqual(state.scripts.map((item) => item.src), ["https://www.googletagmanager.com/gtag/js?id=G-ABC123"]);
  const events = state.calls().filter((item) => item[0] === "event");
  assert.deepEqual(events.map((item) => item[1]), ["page_view", "map_open"]);
  assert.equal(events[1][2].product_id, "wroclaw-24-hours");
  assert.equal(events[1][2].language, "pl");
  assert.equal(events[1][2].site_language, "pl");
  assert.equal(events[1][2].utm_source, "instagram");
  assert.equal(events[0][2].page_location.includes("private=omit"), false);
  assert.equal(state.calls().find((item) => item[0] === "config")[2].page_location.includes("private=omit"), false);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: true });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: true });
  assert.equal(state.scripts.length, 2);
  assert.deepEqual(Array.from(state.window.fbq.queue, (item) => Array.from(item)).filter((item) => item[0] === "track").map((item) => item[1]), ["PageView", "ViewContent"]);
});

test("attribution survives internal navigation and events use current language", () => {
  const storage = new Map();
  const landing = page("https://wroc-love.com/?lang=he&utm_source=facebook&utm_medium=paid_social&utm_campaign=water-tower&utm_content=water-tower-he", { ga4MeasurementId: "G-ABC123" }, storage);
  landing.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  const map = page("https://wroc-love.com/products/interactive-maps/premium.html?lang=de", { ga4MeasurementId: "G-ABC123" }, storage);
  map.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  map.document.documentElement.lang = "cs";
  map.window.WROC_ANALYTICS.track("place_open", { canonical_place_id: "opera" });
  const event = map.calls().filter((item) => item[1] === "place_open")[0][2];
  assert.equal(event.language, "cs");
  assert.equal(event.site_language, "cs");
  assert.equal(event.product_id, "wroclaw-four-days");
  assert.equal(event.utm_source, "facebook");
  assert.equal(event.utm_campaign, "water-tower");
  assert.equal(event.utm_content, "water-tower-he");
});

test("all five supported languages are included in map events", () => {
  for (const language of ["he", "en", "pl", "de", "cs"]) {
    const state = page(`https://wroc-love.com/products/interactive-maps/map.html?lang=${language}`, { ga4MeasurementId: "G-ABC123" });
    state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
    const events = state.calls().filter((item) => item[0] === "event");
    assert.deepEqual(events.map((item) => item[1]), ["page_view", "map_open"]);
    assert.equal(events[1][2].language, language);
    assert.equal(events[1][2].site_language, language);
  }
});

test("withdrawal stops later events and clears stored attribution", () => {
  const state = page("https://wroc-love.com/?lang=en&utm_source=facebook", { ga4MeasurementId: "G-ABC123" });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  assert.equal(state.storage.has("wroc-analytics-attribution"), true);
  const before = state.calls().length;
  state.window.WROC_ANALYTICS.setConsent({ analytics: false, marketing: false });
  state.window.WROC_ANALYTICS.track("interactive_maps_click", { target_product: "wroclaw-24-hours" });
  assert.equal(state.storage.has("wroc-analytics-attribution"), false);
  assert.equal(state.calls().filter((item) => item[0] === "event").length, 1);
  assert.equal(state.calls().length, before + 1); // consent update only
});

test("a successful personal-map request emits one consented Meta Lead without customer fields", () => {
  const state = page("https://wroc-love.com/personal-trip.html?lang=en&utm_source=ig&utm_medium=paid_social&utm_campaign=personal-maps&utm_content=ad-fixture", {
    ga4MeasurementId: "G-ABC123", metaPixelId: "1234567890",
  });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: true });
  const pixelEvents = () => Array.from(state.window.fbq.queue, entry => Array.from(entry)).filter(entry => entry[0] === "track");
  assert.deepEqual(pixelEvents().map(entry => entry[1]), ["PageView"]);
  state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: "personal_trip", email: "private@example.com", name: "Private Customer", reference: "WL-PRIVATE", arrival: "2027-01-01" });
  state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: "personal_trip" });
  assert.deepEqual(pixelEvents(), [["track", "PageView"], ["track", "Lead"]]);
  const request = state.calls().find(entry => entry[0] === "event" && entry[1] === "personal_map_request");
  assert.equal(request[2].utm_content, "ad-fixture");
  assert.equal(request[2].site_language, "en");
  assert.doesNotMatch(JSON.stringify(state.calls()) + JSON.stringify(pixelEvents()), /private@|Private Customer|WL-PRIVATE|2027-01-01/);
});

test("Meta Lead requires marketing consent independently of analytics and is never replayed later", () => {
  const state = page("https://wroc-love.com/personal-trip.html?lang=en", { metaPixelId: "1234567890" });
  state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: "personal_trip" });
  assert.equal(state.scripts.length, 0);
  assert.equal(state.storage.size, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: false, marketing: true });
  const leadCount = () => Array.from(state.window.fbq.queue, entry => Array.from(entry)).filter(entry => entry[0] === "track" && entry[1] === "Lead").length;
  assert.equal(leadCount(), 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: false, marketing: false });
  state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: "personal_trip" });
  assert.equal(leadCount(), 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: false, marketing: true });
  assert.equal(leadCount(), 0);
  state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: "personal_trip" });
  assert.equal(leadCount(), 1);
  assert.equal(state.calls().length, 0);
  assert.equal(state.storage.size, 0);
});

test("other actions, pages, excluded sessions and analytics-only consent cannot create Meta leads", () => {
  for (const scenario of ["other-page", "wrong-surface", "analytics-only", "excluded", "test"]) {
    const url = scenario === "other-page" ? "https://wroc-love.com/" : `https://wroc-love.com/personal-trip.html${scenario === "excluded" ? "?analytics_exclude=1" : scenario === "test" ? "?analytics_test=1" : ""}`;
    const state = page(url, { ga4MeasurementId: "G-ABC123", metaPixelId: "1234567890" });
    state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: scenario !== "analytics-only" });
    state.window.WROC_ANALYTICS.track("page_view", { source_surface: "personal_trip" });
    state.window.WROC_ANALYTICS.track("personal_map_request", { source_surface: scenario === "wrong-surface" ? "website" : "personal_trip" });
    const leads = Array.from(state.window.fbq?.queue || [], entry => Array.from(entry)).filter(entry => entry[0] === "track" && entry[1] === "Lead");
    assert.equal(leads.length, 0, scenario);
  }
});

test("link events use product IDs, ticker IDs, and domains without query strings", () => {
  const state = page("https://wroc-love.com/?lang=en", { ga4MeasurementId: "G-ABC123" });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true, marketing: false });
  const click = state.listeners.get("click");
  const product = { href: "https://wroc-love.com/products/interactive-maps/cultural.html?lang=en", closest: () => null };
  click({ target: { closest: () => product } });
  const ticker = {};
  const news = {
    href: "https://example.com/story?secret=omit",
    dataset: { newsId: "update-1", newsCategory: "event", canonicalPlaceId: "opera", canonicalExperienceId: "" },
    closest: (selector) => selector === "#wroc-now-in-wroclaw" ? ticker : null,
  };
  click({ target: { closest: () => news } });
  const events = state.calls().filter((item) => item[0] === "event").slice(1);
  assert.deepEqual(events.map((item) => item[1]), ["interactive_maps_click", "news_ticker_click", "outbound_link_click"]);
  assert.equal(events[0][2].target_product, "cultural-adventure");
  assert.equal(events[1][2].news_id, "update-1");
  assert.equal(events[2][2].destination_domain, "example.com");
  assert.equal(JSON.stringify(events).includes("secret=omit"), false);
});


test("guided map deep links measure the selected canonical place only after consent", () => {
  const storage = new Map();
  const state = page("https://wroc-love.com/products/interactive-maps/guides.html?lang=he&place=pergola&utm_source=meta&utm_medium=paid_social&utm_campaign=pergola_he_israel_oct31_2026&utm_content=reel_story", { ga4MeasurementId: "G-ABC123" }, storage);
  state.document.getElementById = (id) => id === "guided-place-pergola" ? { dataset: { canonicalPlaceId: "pergola" } } : null;
  assert.equal(state.calls().length, 0);
  assert.equal(storage.size, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const events = state.calls().filter(c => c[0] === "event");
  assert.deepEqual(events.map(c => c[1]), ["page_view", "map_open", "place_open"]);
  assert.equal(events[2][2].canonical_place_id, "pergola");
  assert.equal(events[2][2].product_id, "guided-city-map");
  assert.equal(events[2][2].utm_content, "reel_story");
  assert.equal(events[2][2].utm_campaign, "pergola_he_israel_oct31_2026");
  const next = page("https://wroc-love.com/products/interactive-maps/cultural.html?lang=he", { ga4MeasurementId: "G-ABC123" }, storage);
  next.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.equal(next.calls().find(c => c[1] === "map_open")[2].utm_campaign, "pergola_he_israel_oct31_2026");
  assert.equal(next.calls().find(c => c[1] === "map_open")[2].canonical_place_id, undefined);
});

test("unknown guide place IDs do not create place_open events", () => {
  const state = page("https://wroc-love.com/products/interactive-maps/guides.html?lang=de&place=unknown", { ga4MeasurementId: "G-ABC123" });
  state.document.getElementById = () => null;
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.deepEqual(state.calls().filter(c => c[0] === "event").map(c => c[1]), ["page_view", "map_open"]);
});

test("manual campaign IDs survive sanitizing and consented navigation without leaking click or private IDs", () => {
  const storage = new Map();
  const landing = page("https://wroc-love.com/products/interactive-maps/guides.html?lang=en&utm_source=fb&utm_medium=paid&utm_campaign=sample&utm_id=campaign-fixture&utm_content=ad-fixture&fbclid=private-click&email=private@example.com#private-token", { ga4MeasurementId: "G-ABC123" }, storage);
  assert.equal(storage.size, 0);
  assert.equal(landing.calls().length, 0);
  landing.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const config = landing.calls().find(c => c[0] === "config")[2];
  assert.equal(new URL(config.page_location).searchParams.get("utm_id"), "campaign-fixture");
  const event = landing.calls().find(c => c[1] === "map_open")[2];
  assert.equal(event.utm_id, "campaign-fixture");
  assert.equal(event.utm_content, "ad-fixture");
  assert.equal(event.traffic_source, "facebook");
  assert.equal(event.utm_source, "fb");
  assert.equal(JSON.stringify(landing.calls()).includes("private"), false);
  const next = page("https://wroc-love.com/products/interactive-maps/lifestyle.html?lang=pl", { ga4MeasurementId: "G-ABC123" }, storage);
  next.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.equal(next.calls().find(c => c[1] === "map_open")[2].utm_id, "campaign-fixture");
  next.window.WROC_ANALYTICS.setConsent({ analytics: false });
  assert.equal(storage.has("wroc-analytics-attribution"), false);
});

test("Meta source aliases group correctly without rewriting campaign attribution", () => {
  for (const [source, grouped] of [["ig", "instagram"], ["fb", "facebook"], ["instagram", "instagram"], ["facebook", "facebook"], ["meta", "other"]]) {
    const state = page(`https://wroc-love.com/?utm_source=${source}`, { ga4MeasurementId: "G-ABC123" });
    state.window.WROC_ANALYTICS.setConsent({ analytics: true });
    const event = state.calls().find(c => c[1] === "page_view")[2];
    assert.equal(event.traffic_source, grouped);
    assert.equal(event.utm_source, source);
  }
});

function demoEnvironment({ visible = false, rendered = true } = {}) {
  let top = visible ? 100 : 1500, callback, disconnected = false;
  const demoMap = {
    classList: { contains: name => rendered && name === "leaflet-container" },
    getBoundingClientRect: () => ({ top, bottom: top + 470, left: 0, right: 600, height: 470, width: 600 }),
  };
  class IntersectionObserver {
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() { disconnected = true; }
  }
  return { demoMap, IntersectionObserver, show: () => { top = 100; callback?.(); }, callback: () => callback?.(), disconnected: () => disconnected };
}

test("a tagged landing is not a map open until its rendered demo is visible", () => {
  const env = demoEnvironment();
  const state = page("https://wroc-love.com/personal-trip.html?lang=pl&utm_source=ig&utm_medium=paid_social&utm_campaign=sample&utm_id=campaign-fixture&utm_content=ad-fixture", { ga4MeasurementId: "G-ABC123" }, new Map(), env);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.deepEqual(state.calls().filter(c => c[0] === "event").map(c => c[1]), ["page_view"]);
  env.show(); env.callback(); state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  const maps = state.calls().filter(c => c[1] === "map_open");
  assert.equal(maps.length, 1);
  assert.equal(maps[0][2].product_id, "personal-map-demo");
  assert.equal(maps[0][2].source_surface, "personal_trip_demo");
  assert.equal(maps[0][2].utm_content, "ad-fixture");
  assert.equal(maps[0][2].utm_id, "campaign-fixture");
  assert.equal(env.disconnected(), true);
});

test("visible demo waits for analytics consent and never replays an unseen withdrawn view", () => {
  const env = demoEnvironment({ visible: true });
  const state = page("https://wroc-love.com/personal-trip.html?lang=en", { ga4MeasurementId: "G-ABC123" }, new Map(), env);
  assert.equal(state.calls().length, 0);
  state.window.WROC_ANALYTICS.setConsent({ marketing: true });
  assert.equal(state.calls().length, 0);
  state.window.WROC_ANALYTICS.setConsent({ analytics: true });
  assert.equal(state.calls().filter(c => c[1] === "map_open").length, 1);
  const hidden = demoEnvironment();
  const other = page("https://wroc-love.com/personal-trip.html", { ga4MeasurementId: "G-ABC123" }, new Map(), hidden);
  other.window.WROC_ANALYTICS.setConsent({ analytics: true });
  other.window.WROC_ANALYTICS.setConsent({ analytics: false });
  hidden.show();
  assert.equal(other.calls().filter(c => c[1] === "map_open").length, 0);
});

test("missing or unrendered demos and excluded QA never produce demo map opens", () => {
  for (const [url, env] of [
    ["https://wroc-love.com/personal-trip.html", {}],
    ["https://wroc-love.com/personal-trip.html", demoEnvironment({ visible: true, rendered: false })],
    ["https://wroc-love.com/personal-trip.html?analytics_exclude=1", demoEnvironment({ visible: true })],
  ]) {
    const state = page(url, { ga4MeasurementId: "G-ABC123" }, new Map(), env);
    state.window.WROC_ANALYTICS.setConsent({ analytics: true });
    env.show?.();
    assert.equal(state.calls().filter(c => c[1] === "map_open").length, 0);
  }
});
