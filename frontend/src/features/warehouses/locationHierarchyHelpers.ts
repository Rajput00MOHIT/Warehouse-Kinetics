import {
  CodePattern,
  PERMITTED_PARENT_LEVELS,
  type Location,
  type LocationLevelType,
} from '@ops/contracts';

export const LEVEL_CODE_PREFIX: Record<LocationLevelType, string> = {
  zone_area: 'ZA',
  aisle: 'A',
  rack: 'R',
  shelf: 'S',
  bin: 'B',
  floor_bay: 'FB',
  dock: 'DK',
  staging_bay: 'SB',
};

export const LEVEL_DISPLAY_NAME: Record<LocationLevelType, string> = {
  zone_area: 'Zone Area',
  aisle: 'Aisle',
  rack: 'Rack',
  shelf: 'Shelf',
  bin: 'Bin',
  floor_bay: 'Floor Bay',
  dock: 'Dock',
  staging_bay: 'Staging Bay',
};

export function getPermittedParentInfo(levelType: LocationLevelType): {
  allowsRoot: boolean;
  requiredParentLevels: LocationLevelType[];
} {
  const permitted = PERMITTED_PARENT_LEVELS[levelType];
  return {
    allowsRoot: permitted.includes(null),
    requiredParentLevels: permitted.filter((lvl): lvl is LocationLevelType => lvl !== null),
  };
}

export function filterValidParentLocations(
  locations: Location[],
  zoneId: string,
  levelType: LocationLevelType,
): Location[] {
  const { requiredParentLevels } = getPermittedParentInfo(levelType);
  if (requiredParentLevels.length === 0) return [];
  return locations.filter(
    (loc) =>
      loc.zoneId === zoneId &&
      !loc.isLeafStorable &&
      requiredParentLevels.includes(loc.levelType),
  );
}

export function getMissingParentMessage(levelType: LocationLevelType): string | null {
  const { allowsRoot, requiredParentLevels } = getPermittedParentInfo(levelType);
  if (allowsRoot || requiredParentLevels.length === 0) return null;
  const parentName = requiredParentLevels.map((l) => LEVEL_DISPLAY_NAME[l]).join(' or ');
  const childName = LEVEL_DISPLAY_NAME[levelType];
  return `Create a ${parentName} first to add a ${childName}.`;
}

export function suggestLocationCode(
  levelType: LocationLevelType,
  parent: Location | undefined,
  existingLocations: Location[],
): string {
  const prefix = LEVEL_CODE_PREFIX[levelType];
  const basePrefix = parent ? `${parent.locationCode}-${prefix}` : prefix;
  const existingCodes = new Set(existingLocations.map((l) => l.locationCode.toUpperCase()));

  for (let i = 1; i <= 999; i += 1) {
    const candidate = `${basePrefix}${String(i).padStart(2, '0')}`;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return `${basePrefix}01`;
}

export function validateCreateLocationInput(params: {
  zoneId: string;
  levelType: LocationLevelType;
  parentLocationId: string;
  parentLocation: Location | undefined;
  locationCode: string;
  maxWeight: string;
  maxUnits: string;
}): string | null {
  const {
    zoneId,
    levelType,
    parentLocationId,
    parentLocation,
    locationCode,
    maxWeight,
    maxUnits,
  } = params;

  if (!zoneId) {
    return 'Zone is required.';
  }

  const { allowsRoot, requiredParentLevels } = getPermittedParentInfo(levelType);
  if (!parentLocationId) {
    if (!allowsRoot) {
      return `Level type "${levelType}" requires a parent location of type: ${requiredParentLevels.join(', ')}.`;
    }
  } else {
    if (!parentLocation) {
      return 'Selected parent location is invalid.';
    }
    if (parentLocation.zoneId !== zoneId) {
      return 'Parent location must belong to the same zone.';
    }
    if (!requiredParentLevels.includes(parentLocation.levelType)) {
      return `Level type "${levelType}" cannot be placed under parent level "${parentLocation.levelType}".`;
    }
  }

  const normalizedCode = locationCode.trim().toUpperCase();
  if (!CodePattern.test(normalizedCode)) {
    return 'Location code must be 2-48 uppercase alphanumeric characters (A-Z, 0-9, _, -).';
  }
  if (parentLocation && !normalizedCode.startsWith(`${parentLocation.locationCode}-`)) {
    return `Child location code must start with parent code "${parentLocation.locationCode}-".`;
  }

  if (maxWeight.trim() !== '') {
    const w = Number(maxWeight);
    if (!Number.isFinite(w) || w <= 0) {
      return 'Max Weight (kg) must be a positive number.';
    }
  }

  if (maxUnits.trim() !== '') {
    const u = Number(maxUnits);
    if (!Number.isInteger(u) || u <= 0) {
      return 'Max Cartons must be a positive whole number.';
    }
  }

  return null;
}
