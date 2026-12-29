/** Bundled, original artwork. Paths resolve locally in both Tauri and browser builds. */
export type AssetKind = 'illustration' | 'certificate' | 'texture' | 'icon';
export interface AssetEntry { readonly src: `/assets/${string}`; readonly kind: AssetKind; readonly alt: string; }
const asset = (src: AssetEntry['src'], kind: AssetKind, alt: string): AssetEntry => Object.freeze({src,kind,alt});
export const assets = {
  titleDiorama: asset('/assets/title-diorama.webp','illustration','Sunset construction-site diorama'),
  loadingSplash: asset('/assets/loading-splash.webp','illustration','Mountain roadwork loading scene'),
  cards: {
    garage: asset('/assets/card-garage.webp','illustration','Workshop with a friendly utility truck'),
    quarry: asset('/assets/card-quarry.webp','illustration','Rock quarry with a dozer and haul truck'),
    road: asset('/assets/card-road.webp','illustration','Freshly paved winding road'),
    skyscraper: asset('/assets/card-skyscraper.webp','illustration','Tower crane above a city build'),
    snowplow: asset('/assets/card-snowplow.webp','illustration','Snowplow clearing an alpine road'),
    goldmine: asset('/assets/card-goldmine.webp','illustration','Excavator at a glowing mineral dig')
  },
  certificateBorder: asset('/assets/cert-border.png','certificate','Decorative certificate border'),
  certificateSeal: asset('/assets/cert-gold-seal.png','certificate','Original gold builder seal'),
  masterFrame: asset('/assets/cert-master-frame.png','certificate','Master builder certificate frame'),
  textures: {
    gravel: asset('/assets/tex-gravel.webp','texture','Seamless fine gravel'),
    dirt: asset('/assets/tex-dirt.webp','texture','Seamless warm earth'),
    snow: asset('/assets/tex-snow.webp','texture','Seamless packed snow'),
    asphalt: asset('/assets/tex-asphalt.webp','texture','Seamless road asphalt'),
    grass: asset('/assets/tex-grass.webp','texture','Seamless meadow grass'),
    concrete: asset('/assets/tex-concrete.webp','texture','Seamless poured concrete')
  },
  appIcon: asset('/assets/app-icon-source.png','icon','Original construction vehicle app icon'),
  iconsSheet: asset('/assets/icons-sheet.svg','icon','Original interface icon collection')
} as const;
export type AssetName = keyof typeof assets;
