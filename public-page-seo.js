(() => {
  "use strict";
  const languages = ["he", "en", "pl", "de", "cs"];
  const aliases = { "/index.html": "/", "/nearby": "/nearby.html" };
  const pathname = aliases[location.pathname] || location.pathname;
  const guidesPath = "/products/interactive-maps/guides.html";
  const tripsPath = "/products/interactive-maps/excursions.html";
  if (!["/", "/nearby.html", "/experiences.html", guidesPath, tripsPath].includes(pathname)) return;

  const homeCopy = {
    he: {
      title: "וורוצלב ושלזיה התחתונה | מפות ומסלולי טיול",
      description: "מפות אינטראקטיביות לוורוצלב ולשלזיה התחתונה, מסלולי טיול עצמאיים, המלצות, סרטוני הדרכה וחדשות מקומיות.",
      locale: "he_IL", imageAlt: "כיכר השוק של וורוצלב",
    },
    en: {
      title: "WROC-LOVE | Wrocław and Lower Silesia travel maps",
      description: "Explore Wrocław and Lower Silesia with interactive maps, self-guided routes, local recommendations, video guides and travel news.",
      locale: "en_GB", imageAlt: "Wrocław Market Square",
    },
    pl: {
      title: "WROC-LOVE | Mapy Wrocławia i Dolnego Śląska",
      description: "Odkrywaj Wrocław i Dolny Śląsk: interaktywne mapy, trasy samodzielnego zwiedzania, lokalne rekomendacje, filmy i aktualności.",
      locale: "pl_PL", imageAlt: "Rynek we Wrocławiu",
    },
    de: {
      title: "WROC-LOVE | Reisekarten für Breslau und Niederschlesien",
      description: "Breslau und Niederschlesien entdecken: interaktive Karten, selbstgeführte Routen, lokale Tipps, Videoführungen und Reisenachrichten.",
      locale: "de_DE", imageAlt: "Marktplatz in Breslau",
    },
    cs: {
      title: "WROC-LOVE | Mapy Vratislavi a Dolního Slezska",
      description: "Objevujte Vratislav a Dolní Slezsko: interaktivní mapy, trasy pro samostatné poznávání, místní tipy, videoprůvodci a novinky.",
      locale: "cs_CZ", imageAlt: "Vratislavské náměstí Rynek",
    },
  };
  function homeMetadata(language) {
    if (pathname !== "/") return;
    const copy = homeCopy[language];
    document.title = copy.title;
    const values = [
      ["name", "description", copy.description],
      ["property", "og:title", copy.title],
      ["property", "og:description", copy.description],
      ["property", "og:site_name", "WROC-LOVE"],
      ["property", "og:locale", copy.locale],
      ["property", "og:url", canonicalUrl(language)],
      ["property", "og:image", "https://wroc-love.com/assets/rynek-market-square.jpg"],
      ["property", "og:image:alt", copy.imageAlt],
      ["name", "twitter:title", copy.title],
      ["name", "twitter:description", copy.description],
      ["name", "twitter:image", "https://wroc-love.com/assets/rynek-market-square.jpg"],
    ];
    for (const [attribute, key, value] of values) {
      let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
      if (!element) {
        element = document.createElement("meta");
        element.setAttribute(attribute, key);
        document.head.appendChild(element);
      }
      element.setAttribute("content", value);
    }
  }

  const canonicalUrl = language => {
    const query = new URLSearchParams(location.search);
    let target = pathname;
    let experience;
    if (pathname === "/experiences.html") {
      const offerings = window.WROC_HOME_EXPERIENCES || [];
      experience = offerings.find(item => item.id === query.get("experience")) || offerings[0];
      // Match the existing renderer: some offerings redirect to a public map,
      // while real experience stories are separate content, not map filters.
      if (experience?.destinationPath) target = experience.destinationPath;
    }
    const url = new URL(target, "https://wroc-love.com");
    if (language !== "he") url.searchParams.set("lang", language);
    if (experience && !experience.destinationPath) url.searchParams.set("experience", experience.id);
    if (pathname === tripsPath) {
      const trip = window.WROC_LOWER_SILESIA_EXCURSIONS?.excursions?.find(item => item.id === query.get("trip"));
      if (trip) url.searchParams.set("trip", trip.id);
    }
    return url.href;
  };
  const link = (rel, language) => {
    const selector = language
      ? `link[rel="${rel}"][hreflang="${language}"]`
      : `link[rel="${rel}"]`;
    let element = document.head.querySelector(selector);
    if (!element) {
      element = document.createElement("link");
      element.setAttribute("rel", rel);
      if (language) element.setAttribute("hreflang", language);
      element.setAttribute("data-wroc-public-seo", "");
      document.head.appendChild(element);
    }
    return element;
  };
  function update(requestedLanguage) {
    const existing = document.head.querySelector('link[rel="canonical"]');
    // Respect any future server-rendered canonical instead of creating a conflict.
    if (existing && !existing.hasAttribute("data-wroc-public-seo")) return;
    const requested = requestedLanguage || new URLSearchParams(location.search).get("lang");
    const language = languages.includes(requested) ? requested : "he";
    link("canonical").setAttribute("href", canonicalUrl(language));
    for (const code of languages) link("alternate", code).setAttribute("href", canonicalUrl(code));
    link("alternate", "x-default").setAttribute("href", canonicalUrl("he"));
    homeMetadata(language);
    if (pathname !== "/") {
      // Reuse the actual translated page copy; do not change content or navigation.
      const lead = document.querySelector?.("#experience-lead, .guided-lead, .excursions-hero .hero-lead");
      for (const [attribute, key, value] of [
        ["property", "og:url", canonicalUrl(language)],
        ["property", "og:title", document.title],
        ["name", "twitter:title", document.title],
        ...(lead?.textContent?.trim() ? [["name", "description", lead.textContent.trim()], ["property", "og:description", lead.textContent.trim()], ["name", "twitter:description", lead.textContent.trim()]] : []),
      ]) {
        if (!value) continue;
        let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
        if (!element) { element = document.createElement("meta"); element.setAttribute(attribute, key); document.head.appendChild(element); }
        element.setAttribute("content", value);
      }
    }
  }
  update();
  // Reapply after the existing language renderer has finished translating the title.
  document.addEventListener("DOMContentLoaded", () => update(document.documentElement?.lang));
  document.addEventListener("wroc-language-change", event => update(event.detail?.language));
  window.addEventListener("popstate", () => update());
  // Existing map renderers set html.lang after updating their URL and content.
  // Observe that signal rather than patching routing, telemetry or the renderers.
  if (typeof MutationObserver === "function" && document.documentElement) {
    new MutationObserver(() => update(document.documentElement.lang)).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }
})();
