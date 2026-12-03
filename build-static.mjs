import {generatePlaceAnalyticsCatalog} from './tools/generate-place-analytics-catalog.mjs';
import { generateSitemap } from "./tools/generate-sitemap.mjs";
import {syncMapNearbyPrivate} from './tools/sync-map-nearby-private.mjs';
import {versionNearbyAssets} from './tools/version-nearby-assets.mjs';
import { generateGuideMap } from "./tools/generate-guide-map.mjs";
import { generateHomeExperiences } from "./tools/generate-home-experiences.mjs";
import { generateHomeExcursions } from "./tools/generate-home-excursions.mjs";
import { versionScriptUrls } from "./tools/version-script-urls.mjs";
import { cp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
await (await import("./tools/generate-community-places.mjs")).generateCommunityPlaces(root);
await syncMapNearbyPrivate(root);
await generatePlaceAnalyticsCatalog(root);
await generateGuideMap(root);
await generateHomeExcursions(root);
await generateHomeExperiences(root);
const client = resolve(root, "dist/client");
const server = resolve(root, "dist/server");
const interactiveMaps = resolve(client, "products/interactive-maps");

await rm(resolve(root, "dist"), { recursive: true, force: true });
await mkdir(client, { recursive: true });
await mkdir(server, { recursive: true });
await mkdir(resolve(client, "data"), { recursive: true });
await mkdir(resolve(client, "assets"), { recursive: true });
await mkdir(interactiveMaps, { recursive: true });

for (const file of [
  "google1a600331b0bedb9c.html",
  "index.html",
  "public-page-seo.js",
  "nearby.html",
  "nearby.js",
  "nearby-model.js",
  "nearby-chat-client.js",
  "nearby-chat-config.js",
  "nearby-copy.js",
  "nearby.css",
  "home-shell.css",
  "home-discovery.css",
  "home-discovery.js",
  "community.html",
  "community-app.js",
  "map-tiles.js",
  "map-nearby.js",
  "map-nearby.css",
  "map-tiles.css",
  "community-copy.js",
  "community.css",
  "place-ai-model.js",
  "place-ai.js",
  "place-ai.css",
  "guides.html",
  "guide-map.js",
  "guide-map-model.js",
  "guide-map.css",
  "home-maps.js",
  "home-maps.css",
  "experiences.html",
  "experiences.js",
  "experiences.css",
  "place-panel.js",
  "place-visit-updates.js",
  "place-panel.css",
  "place-panel-copy.js",
  "styles.css",
  "home-excursions.css",
  "home-experiences.css",
  "home-experiences.js",
  "home-excursions.js",
  "site-i18n.js",
  "site-actions.css",
  "site-actions.js",
  "personal-trip.html",
  "personal-map-payment.html",
  "personal-map-payment.js",
  "personal-map-payment-copy.js",
  "personal-map-payment.css",
  "trip-album.html",
  "personal-trip.css",
  "personal-trip-copy.js",
  "personal-trip-pricing.js",
  "personal-trip.js",
  "demo-place-catalog.js",
  "public-photo-pin.js",
  "analytics-config.js",
  "analytics.js",
  "place-telemetry.js",
  "consent.css",
  "consent.js",
  "privacy.html",
  "privacy.js",
  "now-in-wroclaw.css",
  "now-in-wroclaw.js",
  "place-amenities.css",
  "place-popup-photo.css",
  "place-popup-photo.js",
  "popup-viewport.js",
  "guide-video.css",
  "guide-video.js",
  "youtube-video.js",
  "campaign-access.js",
  "map-styles.css",
  "app.js",
  "access.html",
  "access.css",
  "checkout.html",
  "checkout-personal-maps.js",
  "premium.css",
  "premium.js",
  "lifestyle.css",
  "lifestyle.js",
  "cultural.css",
  "cultural.js",
  "excursions.css",
  "excursions.js",
]) {
  await cp(resolve(root, file), resolve(client, file));
}

// These root pages also consume generated experience data. Content-address the
// scripts so a returning visitor does not keep an older experience list.
const homeExperienceScripts = await Promise.all([
  "/public-page-seo.js",
  "/map-tiles.js", "/community-app.js", "/community-copy.js",
  "/site-actions.js", "/home-maps.js",
  "/data/excursion-city-walks.js", "/data/home-experiences.js", "/home-experiences.js", "/data/home-excursions.js", "/home-excursions.js",
  "/data/canonical-experiences.js", "/data/place-catalog.js", "/data/youtube-video-hosting.js",
  "/place-popup-photo.js", "/data/place-visit-updates.js", "/place-visit-updates.js", "/place-panel.js", "/place-panel-copy.js", "/place-ai.js", "/place-ai-model.js", "/analytics.js", "/analytics-config.js", "/place-telemetry.js", "/consent.js",
  "/experiences.js", "/guide-video.js", "/youtube-video.js",
].map(async (url) => [url, await readFile(resolve(root, url.slice(1)))]));
for (const file of ["index.html", "experiences.html", "community.html"]) {
  await writeFile(resolve(client, file), versionScriptUrls(await readFile(resolve(root, file), "utf8"), homeExperienceScripts));
}

await versionNearbyAssets(root,client);

// Phase 1: access.js, checkout.js, admin.html and admin.js are deliberately
// retained in source control for reversibility, but are not shipped publicly.

for (const file of ["map.html", "premium.html", "moshe.html", "lifestyle.html", "excursions.html", "cultural.html", "guides.html"]) {
  let html = await readFile(resolve(root, file), "utf8");
  if (["guides.html", "excursions.html"].includes(file)) html = html.replace(/<\/head\s*>/i, '<script src="/public-page-seo.js" data-public-page-seo></script></head>');
  const scripts = await Promise.all(["/public-page-seo.js", "/analytics.js", "/analytics-config.js", "/place-telemetry.js", "/consent.js", "/data/place-visit-updates.js", "/place-visit-updates.js", "/place-panel.js", "/place-panel-copy.js", "/map-tiles.js", "/place-popup-photo.js", "/place-ai-model.js", "/place-ai.js", "/site-actions.js", "/guide-map.js", "/guide-map-model.js", "/data/guide-map-places.js", "/popup-viewport.js", "/data/locations.js", "/data/moshe-route.js", "/data/lifestyle-places.js", "/data/cultural-places.js", "/data/canonical-experiences.js", "/cultural.js", "/data/place-catalog.js", "/data/youtube-video-hosting.js", "/youtube-video.js", "/guide-video.js", "/data/location-media.js", "/data/premium-route.js", "/app.js", "/premium.js", "/lifestyle.js", "/excursions.js"].map(async (url) => [url, await readFile(resolve(root, url.slice(1)))]));
  await writeFile(resolve(interactiveMaps, file), versionScriptUrls(html, scripts));
}

const legacyRedirect = (target, title) => `<!doctype html>
<html lang="he" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="refresh" content="0; url=${target}" />
    <title>${title} | Wroc-love</title>
    <link rel="canonical" href="https://wroc-love.com${target}" />
    <script>location.replace(${JSON.stringify(target)} + location.search + location.hash);</script>
  </head>
  <body><p><a href="${target}">המשך למפה</a></p></body>
</html>\n`;

await writeFile(resolve(client, "map.html"), legacyRedirect("/products/interactive-maps/map.html", "מסלול 24 שעות"));
await writeFile(resolve(client, "premium.html"), legacyRedirect("/products/interactive-maps/premium.html", "מסלול 4 ימים"));
await writeFile(resolve(client, "moshe.html"), legacyRedirect("/products/interactive-maps/moshe.html", "מסלול כריסמס"));
await writeFile(resolve(client, "lifestyle.html"), legacyRedirect("/products/interactive-maps/lifestyle.html", "לאכול, לשתות, לקנות ולישון"));
await writeFile(resolve(client, "excursions.html"), legacyRedirect("/products/interactive-maps/excursions.html", "טיולי יום מוורוצלב"));
await writeFile(resolve(client, "cultural.html"), legacyRedirect("/products/interactive-maps/cultural.html", "ההרפתקה התרבותית"));
await writeFile(resolve(client, "guides.html"), legacyRedirect("/products/interactive-maps/guides.html", "ללכת עם המדריך שלנו"));
await cp(resolve(root, "data"), resolve(client, "data"), { recursive: true });
// Exclude reviewed personal-focused Morskie Oko frames from public artifacts; preserve source backups.
const morskiePersonalAssets = new Set(["morskie-oko-21.jpg", "morskie-oko-27.jpg", "morskie-oko-30.jpg", "morskie-oko-32.jpg", "arche-klasztor-11.jpg"]);
await cp(resolve(root, "assets"), resolve(client, "assets"), { recursive: true, filter: (source) => !/\.(?:mp4|mov|webm|m4v|avi)$/i.test(source) && !morskiePersonalAssets.has(source.split(/[\\/]/).pop()) && !/experiences[\\/]tram[\\/]IMG_(?:4409|4474|4728)\.jpg$/.test(source) });
await cp(resolve(root, "news"), resolve(client, "news"), { recursive: true });
await cp(resolve(root, "management"), resolve(client, "management"), { recursive: true });
await writeFile(resolve(client, ".nojekyll"), "");

// Social crawlers do not execute the site's client-side language switch.
// Stable language URLs give every shared map its own native-language preview.
const shareCopy = {
  he: { locale: "he_IL", open: "פתחו את המפה", title: "פחות זמן לתכנן, יותר זמן להתאהב בעיר", description: "מפות אינטראקטיביות לוורוצלב ולשלזיה התחתית, סיפורים מקומיים וסרטוני הדרכה.", maps: ["מפת 24 שעות בוורוצלב", "מפת ארבעה ימים בוורוצלב", "מפת הכריסמס בוורוצלב", "מפת הלייף סטייל בוורוצלב", "מפת הטיולים מוורוצלב", "מפת התרבות בוורוצלב"] },
  en: { locale: "en_GB", open: "Open the map", title: "Less time planning, more time falling in love with the city", description: "Interactive maps of Wrocław and Lower Silesia, local stories and short video guides.", maps: ["24 hours in Wrocław", "Four days in Wrocław", "Christmas in Wrocław", "Wrocław lifestyle map", "Excursions from Wrocław", "Wrocław culture map"] },
  pl: { locale: "pl_PL", open: "Otwórz mapę", title: "Mniej planowania, więcej czasu na zakochanie się w mieście", description: "Interaktywne mapy Wrocławia i Dolnego Śląska, lokalne historie i krótkie filmy z przewodnikiem.", maps: ["Wrocław w 24 godziny", "Cztery dni we Wrocławiu", "Boże Narodzenie we Wrocławiu", "Wrocław — mapa stylu życia", "Wycieczki z Wrocławia", "Mapa kultury Wrocławia"] },
  de: { locale: "de_DE", open: "Karte öffnen", title: "Weniger planen, mehr Zeit, sich in die Stadt zu verlieben", description: "Interaktive Karten von Breslau und Niederschlesien, lokale Geschichten und kurze Videoführungen.", maps: ["Breslau in 24 Stunden", "Vier Tage in Breslau", "Weihnachten in Breslau", "Breslaus Lifestyle-Karte", "Ausflüge ab Breslau", "Breslaus Kulturkarte"] },
  cs: { locale: "cs_CZ", open: "Otevřít mapu", title: "Méně plánování, více času zamilovat se do města", description: "Interaktivní mapy Vratislavi a Dolního Slezska, místní příběhy a krátká videa s průvodcem.", maps: ["Vratislav za 24 hodin", "Čtyři dny ve Vratislavi", "Vánoce ve Vratislavi", "Vratislav — mapa životního stylu", "Výlety z Vratislavi", "Kulturní mapa Vratislavi"] },
};
const shareMaps = ["map", "premium", "moshe", "lifestyle", "excursions", "cultural"];
const nearbyShareTitles = { he: "מה סביבי? מפה של המקומות שלנו", en: "Discover places on our map", pl: "Odkrywaj miejsca na naszej mapie", de: "Orte auf unserer Karte entdecken", cs: "Objevujte místa na naší mapě" };
const personalShareTitles = { he: "הטיול האישי שלכם", en: "Your personal Wrocław trip", pl: "Twoja osobista podróż do Wrocławia", de: "Ihre persönliche Reise nach Wrocław", cs: "Váš osobní výlet do Vratislavi" };
const personalShareDescriptions = {
  he: "בקשו הצעת מחיר למסלול ומפה אישית לוורוצלב, לפי התאריכים, תחומי העניין והקצב שלכם. התכנון בתשלום ומתחיל לאחר אישור ההצעה והתשלום.",
  en: "Request a tailored Wrocław itinerary and personal map. Tell us your dates, interests and pace to receive an individual quote before paid planning begins.",
  pl: "Poproś o indywidualną wycenę planu podróży i mapy Wrocławia, dopasowanych do Twoich dat, zainteresowań i tempa. Płatne planowanie rozpoczyna się po przyjęciu oferty i opłaceniu usługi.",
  de: "Fragen Sie ein individuelles Angebot für Ihren Reiseplan und Ihre persönliche Wrocław-Karte an, passend zu Reisedaten, Interessen und Tempo. Die kostenpflichtige Planung beginnt nach Annahme des Angebots und Bezahlung.",
  cs: "Požádejte o individuální cenovou nabídku itineráře a osobní mapy Vratislavi podle termínu, zájmů a tempa. Placené plánování začíná po schválení nabídky a zaplacení."
};
const personalShareActions = {he:"בקשו הצעת מחיר",en:"Request a quote",pl:"Poproś o wycenę",de:"Angebot anfragen",cs:"Požádat o nabídku"};
const escapeHtml = value => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
for (const [lang, copy] of Object.entries(shareCopy)) {
  const folder = resolve(client, "share", lang);
  await mkdir(folder, { recursive: true });
  for (const name of ["home", ...shareMaps, "nearby", "personal-trip"]) {
    const target = name === "home" ? `/?lang=${lang}` : name === "personal-trip" ? `/personal-trip.html?lang=${lang}` : name === "nearby" ? `/nearby.html?lang=${lang}` : `/products/interactive-maps/${name}.html?lang=${lang}`;
    const title = name === "home" ? copy.title : name === "personal-trip" ? personalShareTitles[lang] : name === "nearby" ? nearbyShareTitles[lang] : copy.maps[shareMaps.indexOf(name)];
    const description = name === "personal-trip" ? personalShareDescriptions[lang] : copy.description;
    const image = name === "personal-trip" ? "https://wroc-love.com/assets/rynek-market-square.jpg" : "https://wroc-love.com/assets/logo.png";
    const open = name === "personal-trip" ? personalShareActions[lang] : copy.open;
    const shareUrl = `https://wroc-love.com/share/${lang}/${name}.html`;
    await writeFile(resolve(folder, `${name}.html`), `<!doctype html>
<html lang="${lang}" dir="${lang === "he" ? "rtl" : "ltr"}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:locale" content="${copy.locale}">
<meta property="og:type" content="website"><meta property="og:url" content="${shareUrl}">
<meta property="og:image" content="${image}">
${name === "personal-trip" ? '<meta property="og:image:alt" content="Wrocław Market Square">\n<meta property="og:image:width" content="1280">\n<meta property="og:image:height" content="960">\n<meta name="twitter:image" content="'+image+'">' : ''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<link rel="canonical" href="https://wroc-love.com${target}">
<script>const target=new URL(${JSON.stringify(target)},location.origin);for(const [key,value] of new URLSearchParams(location.search))if(key!=="lang")target.searchParams.set(key,value);location.replace(target.href+location.hash);</script>
</head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p><a href="${target}">${open}</a></body></html>\n`);
  }
}
await cp(resolve(root, "worker/site-worker.js"), resolve(server, "index.js"));

await generateSitemap(client);

console.log("Static site built in dist/");


