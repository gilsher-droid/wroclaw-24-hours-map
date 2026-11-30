(() => {
  'use strict';
  // This public-demo view omits personal portrait media without mutating
  // canonical records, original files, other maps or customer albums.
  const canonical = window.WROC_CATALOG;
  const excludedPhotos = new Set([
    '/assets/full-enrichment-20261022/rynek-01.jpg',
    '/assets/named-wroclaw-oct28/source-033.jpg',
    '/assets/named-wroclaw-oct28/source-034.jpg',
    '/assets/named-wroclaw-oct28/source-001.jpg',
    '/assets/named-wroclaw-oct28/source-002.jpg',
    '/assets/named-wroclaw-oct28/source-003.jpg',
    '/assets/named-wroclaw-oct28/source-004.jpg',
    '/assets/named-wroclaw-oct28/source-005.jpg',
    '/assets/round24h-20261022/japanese-approved-05.jpg',
    '/assets/round24h-20261022/hala-21.jpg'
  ]);
  const demoPlaces = new Set(['rynek', 'czarna-magia', 'university', 'japanese', 'hala', 'fountain']);
  const excludedVideoIds = new Set(['wl_HlDde4n8', 'j8HliEzlKG0']);
  const getPlace = id => {
    const place = canonical.getPlace(id);
    if (!demoPlaces.has(id) || !place?.media) return place;
    return { ...place, media: { ...place.media,
      photos: (place.media.photos || []).filter(src => !excludedPhotos.has(src)),
      videos: (place.media.videos || []).filter(item => {
        const src = typeof item === 'string' ? item : item.src;
        return ![...excludedVideoIds].some(id => String(src || '').includes(id));
      })
    }};
  };
  window.WROC_CATALOG = Object.freeze({ ...canonical, getPlace });
})();
