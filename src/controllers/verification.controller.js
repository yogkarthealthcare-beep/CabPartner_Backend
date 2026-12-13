const fs = require('fs');
const path = require('path');
const asyncHandler = require('../middlewares/asyncHandler');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const kycVerificationService = require('../services/kycVerification.service');

const verifyPan = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyPan({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.status === 'VERIFIED'
        ? 'PAN verified successfully'
        : 'PAN verification completed with failure status',
    data,
  });
});

const initAadhaar = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.initAadhaar({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.flow === 'DIGILOCKER'
        ? 'DigiLocker Aadhaar session initiated successfully'
        : 'Aadhaar verification OTP sent successfully',
    data,
  });
});

const verifyAadhaar = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyAadhaar({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.status === 'VERIFIED'
        ? 'Aadhaar verified successfully'
        : data.status === 'PENDING'
          ? 'Aadhaar verification is pending completion'
          : 'Aadhaar verification failed',
    data,
  });
});

const verifyDl = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyDl({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.status === 'VERIFIED'
        ? 'Driving Licence verified successfully'
        : data.status === 'EXPIRED'
          ? 'Driving Licence has expired'
          : 'Driving Licence verification failed',
    data,
  });
});

const verifyVehicleRc = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyVehicleRc({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.status === 'VERIFIED'
        ? 'Vehicle RC verified successfully'
        : data.status === 'EXPIRED'
          ? 'Vehicle RC is expired'
          : 'Vehicle RC verification failed',
    data,
  });
});

const verifyPollutionPuc = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyPollutionPuc({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message:
      data.status === 'VERIFIED'
        ? 'Vehicle Pollution/PUC is valid and verified'
        : data.status === 'EXPIRED'
          ? 'Vehicle Pollution/PUC certificate is expired'
          : 'Vehicle Pollution/PUC verification failed',
    data,
  });
});

const listVerificationHistory = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.listVerificationHistory({
    reqUser: req.user,
    query: req.query,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Verification history fetched successfully',
    data,
  });
});

const getVerificationById = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.getVerificationById({
    reqUser: req.user,
    id: req.params.id,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Verification record fetched successfully',
    data,
  });
});

const getKycSummary = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.getKycSummary({
    reqUser: req.user,
    driverId: req.query.driver_id,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'KYC verification summary fetched successfully',
    data,
  });
});

const resubmitDocument = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.resubmitRejectedDocument({
    reqUser: req.user,
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Document resubmitted for verification',
    data,
  });
});

const verifyInsurance = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyVehicleComplianceDoc({
    reqUser: req.user,
    docType: 'INSURANCE',
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: data.is_expired ? 'Vehicle insurance certificate is expired' : 'Vehicle insurance verified successfully',
    data,
  });
});

const verifyFitness = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyVehicleComplianceDoc({
    reqUser: req.user,
    docType: 'FITNESS',
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: data.is_expired ? 'Vehicle fitness certificate is expired' : 'Vehicle fitness verified successfully',
    data,
  });
});

const verifyPermit = asyncHandler(async (req, res) => {
  const data = await kycVerificationService.verifyVehicleComplianceDoc({
    reqUser: req.user,
    docType: 'PERMIT',
    body: req.body,
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: data.is_expired ? 'Commercial permit is expired' : 'Commercial permit verified successfully',
    data,
  });
});

const getPrivateDocumentFile = asyncHandler(async (req, res) => {
  const rawPath = String(req.query.path || '').trim();
  if (!rawPath) {
    throw new AppError('Document path query parameter is required', 400, null, 'DOCUMENT_PATH_REQUIRED');
  }

  const relativePrefix = `/${env.uploadRelativeDir}/`;
  const normalized = rawPath.startsWith(relativePrefix)
    ? rawPath.slice(relativePrefix.length)
    : rawPath.replace(/^\/+/, '');

  const baseDir = path.resolve(env.uploadBaseDir);
  const fullPath = path.resolve(baseDir, normalized);
  if (!fullPath.startsWith(baseDir + path.sep)) {
    throw new AppError('Invalid document path', 403, null, 'FORBIDDEN');
  }

  if (req.user.role !== 'admin') {
    const candidateUrls = [rawPath, `${relativePrefix}${normalized}`, `/${normalized}`];
    const [vehicleDoc, userDoc] = await Promise.all([
      prisma.vehicleDocument.findFirst({
        where: { driverId: req.user.id, OR: [{ fileUrl: { in: candidateUrls } }, { fileBackUrl: { in: candidateUrls } }] }
      }),
      prisma.userDocument.findFirst({
        where: { userId: req.user.id, OR: [{ fileUrl: { in: candidateUrls } }, { fileBackUrl: { in: candidateUrls } }] }
      })
    ]);
    if (!vehicleDoc && !userDoc) {
      throw new AppError('Not authorized to access this private document', 403, null, 'FORBIDDEN');
    }
  }

  if (!fs.existsSync(fullPath)) {
    throw new AppError('Document file not found', 404, null, 'DOCUMENT_NOT_FOUND');
  }

  return res.sendFile(fullPath);
});

module.exports = {
  verifyPan,
  initAadhaar,
  verifyAadhaar,
  verifyDl,
  verifyVehicleRc,
  verifyPollutionPuc,
  listVerificationHistory,
  getVerificationById,
  getKycSummary,
  resubmitDocument,
  verifyInsurance,
  verifyFitness,
  verifyPermit,
  getPrivateDocumentFile,
};
