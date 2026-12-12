const { z } = require('zod');

const normalizeVehicleNumber = (val) => String(val || '').trim().toUpperCase().replace(/[\s-]+/g, '');

const vehicleIdParamSchema = z.object({
  vehicleId: z.string().uuid('vehicleId must be a valid UUID'),
});

const listVehiclesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().uuid().optional(),
  is_available: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  is_active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const createVehicleSchema = z.object({
  vehicle_number: z
    .string({ required_error: 'vehicle_number is required' })
    .trim()
    .transform(normalizeVehicleNumber)
    .refine((v) => /^[A-Z0-9]{6,15}$/.test(v), {
      message: 'vehicle_number must be 6-15 alphanumeric characters',
    }),
  brand: z.string().trim().min(1).max(80).optional(),
  make: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(80).optional(),
  category_id: z.string().uuid().optional(),
  vehicle_category: z.string().trim().min(2).max(80).optional(),
  manufacturing_year: z.coerce.number().int().min(1990).max(2035).optional(),
  seating_capacity: z.coerce.number().int().min(1).max(60).optional(),
  fuel_type: z.string().trim().min(2).max(40).optional(),
  ac_required: z.boolean().optional(),
  ac_available: z.boolean().optional(),
  color: z.string().trim().min(2).max(40).optional(),
  vehicle_colour: z.string().trim().min(2).max(40).optional(),
  ownership_type: z.enum(['OWNED', 'LEASED', 'PARTNER']).optional().default('OWNED'),
  vehicle_images: z
    .array(
      z.object({
        photo_type: z.enum(['FRONT', 'BACK', 'LEFT', 'RIGHT', 'INTERIOR', 'NUMBER_PLATE']),
        file_url: z.string().trim().min(1),
      })
    )
    .optional()
    .default([]),
});

const updateVehicleSchema = z.object({
  brand: z.string().trim().min(1).max(80).optional(),
  make: z.string().trim().min(1).max(80).optional(),
  model: z.string().trim().min(1).max(80).optional(),
  category_id: z.string().uuid().optional(),
  vehicle_category: z.string().trim().min(2).max(80).optional(),
  manufacturing_year: z.coerce.number().int().min(1990).max(2035).optional(),
  seating_capacity: z.coerce.number().int().min(1).max(60).optional(),
  fuel_type: z.string().trim().min(2).max(40).optional(),
  ac_required: z.boolean().optional(),
  ac_available: z.boolean().optional(),
  color: z.string().trim().min(2).max(40).optional(),
  vehicle_colour: z.string().trim().min(2).max(40).optional(),
  ownership_type: z.enum(['OWNED', 'LEASED', 'PARTNER']).optional(),
});

const vehicleAvailabilitySchema = z.object({
  is_available: z.boolean({ required_error: 'is_available boolean is required' }),
});

const vehicleDocumentUploadSchema = z
  .object({
    doc_type: z.enum(['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS', 'OWNER_DECLARATION']).optional(),
    photo_type: z.enum(['FRONT', 'BACK', 'LEFT', 'RIGHT', 'INTERIOR', 'NUMBER_PLATE']).optional(),
    document_number: z.string().trim().min(3).max(60).optional(),
    issue_date: z.string().trim().optional(),
    expiry_date: z.string().trim().optional(),
    file_url: z.string().trim().optional(),
  })
  .refine((d) => Boolean(d.doc_type || d.photo_type), {
    message: 'Provide either doc_type or photo_type',
    path: ['doc_type'],
  });

const dashboardQuerySchema = z.object({
  range: z
    .string()
    .trim()
    .optional()
    .default('ALL')
    .transform((v) => v.toUpperCase())
    .refine((v) => ['ALL', 'TODAY', 'THIS_WEEK', 'THIS_MONTH', 'CUSTOM'].includes(v), {
      message: 'range must be ALL, TODAY, THIS_WEEK, THIS_MONTH, or CUSTOM',
    }),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
});

module.exports = {
  vehicleIdParamSchema,
  listVehiclesQuerySchema,
  createVehicleSchema,
  updateVehicleSchema,
  vehicleAvailabilitySchema,
  vehicleDocumentUploadSchema,
  dashboardQuerySchema,
};
