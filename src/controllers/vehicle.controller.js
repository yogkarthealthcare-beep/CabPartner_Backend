const asyncHandler = require('../middlewares/asyncHandler');
const { sendSuccess } = require('../utils/response');
const vehicleService = require('../services/vehicle.service');

const listVehicles = asyncHandler(async (req, res) => {
  const data = await vehicleService.listDriverVehicles({
    driverId: req.user.id,
    query: req.query,
  });
  return sendSuccess(res, {
    message: 'Driver vehicles fetched successfully',
    data,
  });
});

const createVehicle = asyncHandler(async (req, res) => {
  const data = await vehicleService.createDriverVehicle({
    driverId: req.user.id,
    body: req.body,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Vehicle added successfully',
    data: { vehicle: data },
  });
});

const getVehicleById = asyncHandler(async (req, res) => {
  const data = await vehicleService.getDriverVehicleById({
    driverId: req.user.id,
    vehicleId: req.params.vehicleId,
    role: req.user.role,
  });
  return sendSuccess(res, {
    message: 'Vehicle details fetched successfully',
    data: { vehicle: data },
  });
});

const updateVehicle = asyncHandler(async (req, res) => {
  const data = await vehicleService.updateDriverVehicle({
    driverId: req.user.id,
    vehicleId: req.params.vehicleId,
    body: req.body,
  });
  return sendSuccess(res, {
    message: 'Vehicle updated successfully',
    data: { vehicle: data },
  });
});

const deleteVehicle = asyncHandler(async (req, res) => {
  const data = await vehicleService.deleteDriverVehicle({
    driverId: req.user.id,
    vehicleId: req.params.vehicleId,
  });
  return sendSuccess(res, {
    message: 'Vehicle deactivated successfully',
    data,
  });
});

const uploadVehicleDocument = asyncHandler(async (req, res) => {
  const data = await vehicleService.uploadVehicleDocumentOrPhoto({
    driverId: req.user.id,
    vehicleId: req.params.vehicleId,
    body: req.body,
    file: req.file,
  });
  return sendSuccess(res, {
    statusCode: 201,
    message:
      data.kind === 'VEHICLE_PHOTO'
        ? 'Vehicle photo uploaded successfully'
        : 'Vehicle document uploaded successfully',
    data,
  });
});

const updateVehicleAvailability = asyncHandler(async (req, res) => {
  const data = await vehicleService.toggleVehicleAvailability({
    driverId: req.user.id,
    vehicleId: req.params.vehicleId,
    isAvailable: req.body.is_available,
  });
  return sendSuccess(res, {
    message: data.is_available ? 'Vehicle marked available' : 'Vehicle marked unavailable',
    data,
  });
});

module.exports = {
  listVehicles,
  createVehicle,
  getVehicleById,
  updateVehicle,
  deleteVehicle,
  uploadVehicleDocument,
  updateVehicleAvailability,
};
