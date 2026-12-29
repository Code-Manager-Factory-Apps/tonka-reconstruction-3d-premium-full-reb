/**
 * Core game domain types for Tonka Reconstruction 3D.
 */

export const SITE_IDS = [
  "garage",
  "quarry",
  "road",
  "skyscraper",
  "snowplow",
  "goldmine",
] as const;

export type SiteId = (typeof SITE_IDS)[number];

export type QualityLevel = "high" | "medium" | "low";

export type AppScreen = "title" | "town-map" | "site" | "certificate" | "master-builder";

export type CertificateAwardId = SiteId | "master-builder";

export interface SiteMetadata {
  id: SiteId;
  order: number;
  name: string;
  subtitle: string;
  primaryVehicle: string;
  totalSteps: number;
  hint: string;
  certificateTitle: string;
}

export const SITES_METADATA: Record<SiteId, SiteMetadata> = {
  garage: {
    id: "garage",
    order: 1,
    name: "Repair Garage",
    subtitle: "Fix all 4 broken machines",
    primaryVehicle: "Service Bay & Tools",
    totalSteps: 4,
    hint: "Pick the matching tool for each machine until all 4 engines start!",
    certificateTitle: "Master Mechanic Certificate",
  },
  quarry: {
    id: "quarry",
    order: 2,
    name: "Rock Quarry",
    subtitle: "Crush 10 boulders & haul 3 loads",
    primaryVehicle: "Bulldozer & Dump Truck",
    totalSteps: 13,
    hint: "Crush 10 boulders with the dozer, then haul 3 gravel loads to the crusher.",
    certificateTitle: "Quarry Foreman Certificate",
  },
  road: {
    id: "road",
    order: 3,
    name: "Road Builder",
    subtitle: "Finish all 12 highway segments",
    primaryVehicle: "Grader, Paver & Roller",
    totalSteps: 12,
    hint: "Clear rubble, pour fresh asphalt, and roll all 12 road segments smooth.",
    certificateTitle: "Highway Engineer Certificate",
  },
  skyscraper: {
    id: "skyscraper",
    order: 4,
    name: "Skyscraper",
    subtitle: "Build 6 full steel floors",
    primaryVehicle: "Tower Crane",
    totalSteps: 6,
    hint: "Swing, hoist, and drop girders onto each 3-bay floor up to floor 6.",
    certificateTitle: "Skyline Architect Certificate",
  },
  snowplow: {
    id: "snowplow",
    order: 5,
    name: "Snow Plow",
    subtitle: "Clear the switchback & free the truck",
    primaryVehicle: "Heavy Snow Plow",
    totalSteps: 4,
    hint: "Plow through 3 mountain checkpoints to rescue the stranded delivery truck.",
    certificateTitle: "Alpine Rescue Certificate",
  },
  goldmine: {
    id: "goldmine",
    order: 6,
    name: "Gold Mine",
    subtitle: "Dig & deliver 6 gold nuggets",
    primaryVehicle: "Excavator & Ore Cart",
    totalSteps: 6,
    hint: "Dig the 9 mine spots for sparkling nuggets and haul 6 to the sorting pan.",
    certificateTitle: "Master Prospector Certificate",
  },
};

export const MASTER_BUILDER_CERTIFICATE_TITLE = "Master Builder Grand Certificate";

export interface CertificateRecord {
  awardId: CertificateAwardId;
  title: string;
  playerName: string;
  awardedAt: string;
  siteId?: SiteId;
}

export interface SiteProgress {
  completed: boolean;
  completedAt?: string;
  currentStep: number;
  totalSteps: number;
  counters?: Record<string, number>;
}

export interface ProfileSettings {
  muted: boolean;
  quality: QualityLevel;
}

export interface PlayerProfile {
  id: string;
  slotIndex: 0 | 1 | 2 | 3;
  name: string;
  avatarColor: string;
  createdAt: string;
  updatedAt: string;
  sites: Record<SiteId, SiteProgress>;
  certificates: CertificateRecord[];
  masterBuilderUnlocked: boolean;
  settings: ProfileSettings;
}
