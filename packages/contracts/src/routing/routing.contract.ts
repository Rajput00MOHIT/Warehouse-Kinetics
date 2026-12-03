import { z } from 'zod';
import { IsoTimestampSchema, UuidSchema } from '../common/identifiers.js';

export const PathwayNodeTypeSchema = z.enum([
  'aisle_entry',
  'intersection',
  'staging',
  'packing_station',
  'dock',
  'waypoint',
]);
export type PathwayNodeType = z.infer<typeof PathwayNodeTypeSchema>;

export const FacingDirectionSchema = z.enum(['N', 'S', 'E', 'W']);
export type FacingDirection = z.infer<typeof FacingDirectionSchema>;

export const PathwayNodeSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  nodeCode: z.string(),
  nodeType: PathwayNodeTypeSchema,
  zoneId: UuidSchema.nullable(),
  aisleCode: z.string().nullable(),
  coordX: z.number().nonnegative(),
  coordY: z.number().nonnegative(),
  isStartPoint: z.boolean(),
  isActive: z.boolean(),
  createdAt: IsoTimestampSchema,
});
export type PathwayNode = z.infer<typeof PathwayNodeSchema>;

export const PathwayEdgeSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  fromNodeId: UuidSchema,
  fromNodeCode: z.string().optional(),
  toNodeId: UuidSchema,
  toNodeCode: z.string().optional(),
  distanceM: z.number().positive(),
  isBidirectional: z.boolean(),
  isBlocked: z.boolean(),
  blockReason: z.string().nullable(),
  penaltyFactor: z.number().min(1),
  createdAt: IsoTimestampSchema,
});
export type PathwayEdge = z.infer<typeof PathwayEdgeSchema>;

export const LocationSpatialInfoSchema = z.object({
  id: UuidSchema,
  warehouseId: UuidSchema,
  locationCode: z.string(),
  locationType: z.string(),
  zoneId: UuidSchema,
  aisleCode: z.string().nullable(),
  coordX: z.number().nonnegative().nullable(),
  coordY: z.number().nonnegative().nullable(),
  coordZ: z.number().nonnegative().nullable(),
  coordUnit: z.string(),
  facingDirection: FacingDirectionSchema.nullable(),
  spatialNodeId: UuidSchema.nullable(),
  spatialNodeCode: z.string().nullable().optional(),
  isPickingEligible: z.boolean(),
  status: z.string(),
});
export type LocationSpatialInfo = z.infer<typeof LocationSpatialInfoSchema>;

export const CreatePathwayNodeSchema = z.object({
  warehouseId: UuidSchema,
  nodeCode: z.string().trim().min(1).max(48),
  nodeType: PathwayNodeTypeSchema.default('waypoint'),
  zoneId: UuidSchema.nullable().optional(),
  aisleCode: z.string().trim().max(32).nullable().optional(),
  coordX: z.number().nonnegative(),
  coordY: z.number().nonnegative(),
  isStartPoint: z.boolean().default(false),
});
export type CreatePathwayNodeInput = z.infer<typeof CreatePathwayNodeSchema>;

export const CreatePathwayEdgeSchema = z
  .object({
    warehouseId: UuidSchema,
    fromNodeId: UuidSchema,
    toNodeId: UuidSchema,
    distanceM: z.number().positive().optional(),
    isBidirectional: z.boolean().default(true),
    penaltyFactor: z.number().min(1).max(100).default(1),
  })
  .refine((v) => v.fromNodeId !== v.toNodeId, {
    message: 'Self-referencing pathway edges are not allowed.',
  });
export type CreatePathwayEdgeInput = z.infer<typeof CreatePathwayEdgeSchema>;

export const UpdatePathwayEdgeSchema = z.object({
  isBlocked: z.boolean(),
  blockReason: z.string().trim().max(300).nullable().optional(),
});
export type UpdatePathwayEdgeInput = z.infer<typeof UpdatePathwayEdgeSchema>;

export const UpdateLocationSpatialSchema = z.object({
  aisleCode: z.string().trim().max(32).nullable().optional(),
  coordX: z.number().nonnegative().nullable().optional(),
  coordY: z.number().nonnegative().nullable().optional(),
  coordZ: z.number().nonnegative().nullable().optional(),
  facingDirection: FacingDirectionSchema.nullable().optional(),
  spatialNodeId: UuidSchema.nullable().optional(),
});
export type UpdateLocationSpatialInput = z.infer<typeof UpdateLocationSpatialSchema>;

export const CalculateRouteSchema = z.object({
  warehouseId: UuidSchema,
  startNodeId: UuidSchema.optional(),
  locationIds: z.array(UuidSchema).min(1).max(100),
});
export type CalculateRouteInput = z.infer<typeof CalculateRouteSchema>;

export const RouteResultSchema = z.object({
  routeMode: z.enum(['spatial_optimized', 'fallback_code_order']),
  algorithmUsed: z.enum(['dijkstra_exact_tsp', 'dijkstra_nn_2opt', 'fallback_code_order']),
  startNodeId: UuidSchema.nullable(),
  startNodeCode: z.string().nullable(),
  totalDistanceM: z.number().nonnegative().nullable(),
  baselineCodeOrderDistanceM: z.number().nonnegative().nullable(),
  distanceSavedM: z.number().nullable(),
  orderedLocationIds: z.array(UuidSchema),
  orderedLocationCodes: z.array(z.string()),
  pathNodeIds: z.array(UuidSchema),
  missingLocationCodes: z.array(z.string()),
  unreachableLocationCodes: z.array(z.string()),
});
export type RouteResult = z.infer<typeof RouteResultSchema>;
