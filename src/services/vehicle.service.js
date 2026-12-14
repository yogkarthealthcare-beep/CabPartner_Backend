const fs = require('fs');
const path = require('path');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { paginatePrismaQuery } = require('../utils/pagination');
const { toPublicUrl, verifyUploadedFileMagicBytes, getUploadSubdirPath } = require('../config/uploads');
const { encrypt, maskDocumentNumber } = require('../utils/crypto');
const { parseBookingDateInput } = require('../validators/booking.validator');

async function resolveCategoryId(categoryId, vehicleCategoryName) {
  if (categoryId) {
    const cat = await prisma.vehicleCategory.findUnique({ where: { id: categoryId } });
    if (!cat) {
      throw new AppError(`Vehicle category not found for id: ${categoryId}`, 404, null, 'CATEGORY_NOT_FOUND');
    }
    return cat.id;
  }

  const all = await prisma.vehicleCategory.findMany({ where: { isActive: true } });
  if (vehicleCategoryName) {
    const needle = vehicleCategoryName.trim().toLowerCase().replace(/[_-]+/g, ' ');
    const matched = all.find(
      (c) =>
        c.name.toLowerCase() === needle ||
        c.name.toLowerCase().includes(needle) ||
        needle.includes(c.name.toLowerCase())
    );
    if (matched) return matched.id;
  }

  if (all[0]) return all[0].id;
  throw new AppError('No active vehicle categories configured in database', 400, null, 'CATEGORY_REQUIRED');
}

function formatVehicle(v) {
  if (!v) return null;
  return {
    id: v.id,
    driver_id: v.driverId,
    vehicle_number: v.vehicleNumber,
    category_id: v.categoryId,
    vehicle_category: v.category?.name || null,
    brand: v.make || null,
    make: v.make || null,
    model: v.model || null,
    manufacturing_year: v.manufacturingYear ?? null,
    seating_capacity: v.seatingCapacity ?? v.category?.seatingCapacity ?? null,
    fuel_type: v.fuelType || null,
    ac_available: Boolean(v.acAvailable),
    color: v.color || null,
    ownership_type: v.ownershipType || 'OWNED',
    rc_verified: Boolean(v.rcVerified),
    rc_status: v.rcStatus,
    is_verified: Boolean(v.isVerified),
    verification_status: v.isVerified ? 'VERIFIED' : v.rejectionReason ? 'REJECTED' : v.rcStatus,
    is_active: Boolean(v.isActive),
    is_available: Boolean(v.isAvailable),
    verified_at: v.verifiedAt || null,
    rejection_reason: v.rejectionReason || null,
    documents: Array.isArray(v.documents)
      ? v.documents.map((d) => ({
          id: d.id,
          doc_type: d.docType,
          document_number_masked: d.documentNumberMasked || null,
          issue_date: d.issueDate || null,
          expiry_date: d.expiryDate || null,
          file_url: toPublicUrl(d.fileUrl),
          status: d.status,
          rejection_reason: d.rejectionReason || null,
          verified_at: d.verifiedAt || null,
          updated_at: d.updatedAt,
        }))
      : [],
    photos: Array.isArray(v.photos)
      ? v.photos.map((p) => ({
          id: p.id,
          photo_type: p.photoType,
          file_url: toPublicUrl(p.fileUrl),
          created_at: p.createdAt,
        }))
      : [],
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  };
}

async function listDriverVehicles({ driverId, query }) {
  const where = {
    driverId,
    isActive: typeof query.is_active === 'boolean' ? query.is_active : true,
  };
  if (typeof query.is_available === 'boolean') {
    where.isAvailable = query.is_available;
  }

  const paginated = await paginatePrismaQuery({
    model: prisma.vehicle,
    where,
    include: {
      category: true,
      documents: { orderBy: { docType: 'asc' } },
      photos: { orderBy: { photoType: 'asc' } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    page: query.page,
    limit: query.limit,
    cursor: query.cursor,
  });

  return {
    items: paginated.items.map(formatVehicle),
    pagination: paginated.pagination,
  };
}

async function createDriverVehicle({ driverId, body }) {
  const existing = await prisma.vehicle.findUnique({
    where: { vehicleNumber: body.vehicle_number },
  });
  if (existing) {
    throw new AppError(
      `Vehicle ${body.vehicle_number} is already registered`,
      409,
      null,
      'VEHICLE_ALREADY_EXISTS'
    );
  }

  const categoryId = await resolveCategoryId(body.category_id, body.vehicle_category);

  const created = await prisma.$transaction(async (tx) => {
    const vehicle = await tx.vehicle.create({
      data: {
        driverId,
        vehicleNumber: body.vehicle_number,
        categoryId,
        make: body.brand || body.make || null,
        model: body.model || null,
        manufacturingYear: body.manufacturing_year ?? null,
        seatingCapacity: body.seating_capacity ?? null,
        fuelType: body.fuel_type || null,
        acAvailable: body.ac_available ?? body.ac_required ?? true,
        color: body.vehicle_colour || body.color || null,
        ownershipType: body.ownership_type || 'OWNED',
        isActive: true,
        isAvailable: true,
      },
      include: { category: true, documents: true, photos: true },
    });

    if (Array.isArray(body.vehicle_images) && body.vehicle_images.length > 0) {
      for (const img of body.vehicle_images) {
        await tx.vehiclePhoto.upsert({
          where: {
            vehicleId_photoType: { vehicleId: vehicle.id, photoType: img.photo_type },
          },
          update: { fileUrl: img.file_url },
          create: {
            vehicleId: vehicle.id,
            driverId,
            photoType: img.photo_type,
            fileUrl: img.file_url,
          },
        });
      }
      return tx.vehicle.findUnique({
        where: { id: vehicle.id },
        include: { category: true, documents: true, photos: true },
      });
    }

    return vehicle;
  });

  return formatVehicle(created);
}

async function getDriverVehicleById({ driverId, vehicleId, role }) {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    include: {
      category: true,
      documents: { orderBy: { docType: 'asc' } },
      photos: { orderBy: { photoType: 'asc' } },
    },
  });
  if (!vehicle) {
    throw new AppError('Vehicle not found', 404, null, 'VEHICLE_NOT_FOUND');
  }
  if (role !== 'admin' && vehicle.driverId !== driverId) {
    throw new AppError('Not authorized to access this vehicle', 403, null, 'FORBIDDEN');
  }
  return formatVehicle(vehicle);
}

async function updateDriverVehicle({ driverId, vehicleId, body }) {
  const existing = await prisma.vehicle.findFirst({ where: { id: vehicleId, driverId } });
  if (!existing) {
    throw new AppError('Vehicle not found in your account', 404, null, 'VEHICLE_NOT_FOUND');
  }

  let categoryId = existing.categoryId;
  if (body.category_id || body.vehicle_category) {
    categoryId = await resolveCategoryId(body.category_id, body.vehicle_category);
  }

  const updated = await prisma.vehicle.update({
    where: { id: existing.id },
    data: {
      categoryId,
      ...(body.brand !== undefined || body.make !== undefined
        ? { make: body.brand ?? body.make }
        : {}),
      ...(body.model !== undefined ? { model: body.model } : {}),
      ...(body.manufacturing_year !== undefined ? { manufacturingYear: body.manufacturing_year } : {}),
      ...(body.seating_capacity !== undefined ? { seatingCapacity: body.seating_capacity } : {}),
      ...(body.fuel_type !== undefined ? { fuelType: body.fuel_type } : {}),
      ...(body.ac_available !== undefined || body.ac_required !== undefined
        ? { acAvailable: body.ac_available ?? body.ac_required }
        : {}),
      ...(body.color !== undefined || body.vehicle_colour !== undefined
        ? { color: body.vehicle_colour ?? body.color }
        : {}),
      ...(body.ownership_type !== undefined ? { ownershipType: body.ownership_type } : {}),
    },
    include: { category: true, documents: true, photos: true },
  });

  return formatVehicle(updated);
}

async function deleteDriverVehicle({ driverId, vehicleId }) {
  const existing = await prisma.vehicle.findFirst({ where: { id: vehicleId, driverId } });
  if (!existing) {
    throw new AppError('Vehicle not found in your account', 404, null, 'VEHICLE_NOT_FOUND');
  }

  const activeBooking = await prisma.booking.findFirst({
    where: {
      assignedVehicleId: existing.id,
      status: {
        in: [
          'DRIVER_APPROVED',
          'LINK_SENT',
          'PAYMENT_PENDING',
          'CONFIRMED',
          'ARRIVED',
          'STARTED',
          'TRIP_STARTED',
          'confirmed',
          'started',
        ],
      },
    },
    select: { id: true, bookingCode: true, status: true },
  });

  if (activeBooking) {
    throw new AppError(
      `Cannot delete or deactivate vehicle linked to active booking ${activeBooking.bookingCode || activeBooking.id}`,
      409,
      null,
      'VEHICLE_IN_ACTIVE_BOOKING'
    );
  }

  const updated = await prisma.vehicle.update({
    where: { id: existing.id },
    data: { isActive: false, isAvailable: false },
  });

  return {
    vehicle_id: updated.id,
    vehicle_number: updated.vehicleNumber,
    is_active: updated.isActive,
    is_available: updated.isAvailable,
  };
}

async function uploadVehicleDocumentOrPhoto({ driverId, vehicleId, body, file }) {
  const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, driverId } });
  if (!vehicle) {
    throw new AppError('Vehicle not found in your account', 404, null, 'VEHICLE_NOT_FOUND');
  }

  let resolvedUrl = body.file_url || null;
  if (file) {
    const isPhotoOnly = Boolean(body.photo_type && !body.doc_type);
    verifyUploadedFileMagicBytes(file.path, { allowPdf: !isPhotoOnly });
    if (isPhotoOnly) {
      const vehiclesDir = getUploadSubdirPath('vehicles');
      const targetPath = path.join(vehiclesDir, file.filename);
      if (file.path !== targetPath && fs.existsSync(file.path)) {
        fs.renameSync(file.path, targetPath);
      }
      resolvedUrl = `/${env.uploadRelativeDir}/vehicles/${file.filename}`;
    } else {
      resolvedUrl = `/${env.uploadRelativeDir}/vehicle-docs/${file.filename}`;
    }
  }

  if (!resolvedUrl) {
    throw new AppError('Either uploaded file or file_url is required', 400, null, 'FILE_REQUIRED');
  }

  if (body.photo_type) {
    const photo = await prisma.vehiclePhoto.upsert({
      where: {
        vehicleId_photoType: { vehicleId: vehicle.id, photoType: body.photo_type },
      },
      update: { fileUrl: resolvedUrl },
      create: {
        vehicleId: vehicle.id,
        driverId,
        photoType: body.photo_type,
        fileUrl: resolvedUrl,
      },
    });
    return {
      kind: 'VEHICLE_PHOTO',
      id: photo.id,
      vehicle_id: photo.vehicleId,
      photo_type: photo.photoType,
      file_url: toPublicUrl(photo.fileUrl),
      created_at: photo.createdAt,
    };
  }

  const issueDate = body.issue_date ? parseBookingDateInput(body.issue_date, 'issue_date') : null;
  const expiryDate = body.expiry_date ? parseBookingDateInput(body.expiry_date, 'expiry_date') : null;
  const maskedNumber = body.document_number
    ? maskDocumentNumber(body.doc_type.toLowerCase(), body.document_number)
    : null;
  const encryptedNumber = body.document_number ? encrypt(body.document_number) : null;

  const doc = await prisma.vehicleDocument.upsert({
    where: {
      vehicleId_docType: { vehicleId: vehicle.id, docType: body.doc_type },
    },
    update: {
      fileUrl: resolvedUrl,
      ...(maskedNumber ? { documentNumberMasked: maskedNumber } : {}),
      ...(encryptedNumber ? { documentNumberEncrypted: encryptedNumber } : {}),
      ...(issueDate ? { issueDate } : {}),
      ...(expiryDate ? { expiryDate } : {}),
      status: 'PENDING',
      rejectionReason: null,
    },
    create: {
      vehicleId: vehicle.id,
      driverId,
      docType: body.doc_type,
      documentNumberMasked: maskedNumber,
      documentNumberEncrypted: encryptedNumber,
      issueDate,
      expiryDate,
      fileUrl: resolvedUrl,
      status: 'PENDING',
    },
  });

  return {
    kind: 'VEHICLE_DOCUMENT',
    id: doc.id,
    vehicle_id: doc.vehicleId,
    doc_type: doc.docType,
    document_number_masked: doc.documentNumberMasked,
    issue_date: doc.issueDate,
    expiry_date: doc.expiryDate,
    file_url: toPublicUrl(doc.fileUrl),
    status: doc.status,
    updated_at: doc.updatedAt,
  };
}

async function toggleVehicleAvailability({ driverId, vehicleId, isAvailable }) {
  const vehicle = await prisma.vehicle.findFirst({ where: { id: vehicleId, driverId } });
  if (!vehicle) {
    throw new AppError('Vehicle not found in your account', 404, null, 'VEHICLE_NOT_FOUND');
  }
  if (!vehicle.isActive && isAvailable) {
    throw new AppError('Cannot make a deactivated vehicle available', 400, null, 'VEHICLE_INACTIVE');
  }

  const updated = await prisma.vehicle.update({
    where: { id: vehicle.id },
    data: { isAvailable },
  });

  return {
    vehicle_id: updated.id,
    vehicle_number: updated.vehicleNumber,
    is_available: updated.isAvailable,
    is_active: updated.isActive,
  };
}

module.exports = {
  formatVehicle,
  listDriverVehicles,
  createDriverVehicle,
  getDriverVehicleById,
  updateDriverVehicle,
  deleteDriverVehicle,
  uploadVehicleDocumentOrPhoto,
  toggleVehicleAvailability,
};
