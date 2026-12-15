const fs = require('fs');
const path = require('path');
const asyncHandler = require('../middlewares/asyncHandler');
const prisma = require('../config/database');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { createSafeUploader, verifyUploadedFileMagicBytes, toPublicUrl } = require('../config/uploads');
const { encrypt, maskAadhaar, maskDocumentNumber } = require('../utils/crypto');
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

const listDocuments = asyncHandler(async (req, res) => {
  const [userDocs, vehicleDocs] = await Promise.all([
    prisma.userDocument.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.vehicleDocument.findMany({
      where: { driverId: req.user.id },
      include: { vehicle: { select: { id: true, vehicleNumber: true } } },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  return sendSuccess(res, {
    message: 'Documents fetched successfully',
    data: {
      user_documents: userDocs.map((d) => ({
        id: d.id,
        doc_type: d.docType,
        doc_number_masked: d.docNumberMasked,
        file_url: toPublicUrl(d.fileUrl),
        file_back_url: toPublicUrl(d.fileBackUrl),
        status: d.status,
        rejection_reason: d.rejectionReason || null,
        verified_at: d.verifiedAt || null,
        created_at: d.createdAt,
        updated_at: d.updatedAt,
      })),
      vehicle_documents: vehicleDocs.map((d) => ({
        id: d.id,
        vehicle_id: d.vehicleId,
        vehicle_number: d.vehicle?.vehicleNumber || null,
        doc_type: d.docType,
        document_number_masked: d.documentNumberMasked || null,
        file_url: toPublicUrl(d.fileUrl),
        expiry_date: d.expiryDate || null,
        status: d.status,
        rejection_reason: d.rejectionReason || null,
        verified_at: d.verifiedAt || null,
        updated_at: d.updatedAt,
      })),
    },
  });
});

const uploadDocument = asyncHandler(async (req, res) => {
  const docType = String(req.body.doc_type || '').trim().toLowerCase();
  if (!['aadhaar', 'pan', 'dl', 'rc', 'bank'].includes(docType)) {
    throw new AppError('doc_type must be aadhaar, pan, dl, rc, or bank', 400, null, 'INVALID_DOC_TYPE');
  }
  const consentGiven = req.body.consent_given === true || req.body.consent_given === 'true';
  if (!consentGiven) {
    throw new AppError('User consent (consent_given: true) is required before storing KYC documents', 400, null, 'CONSENT_REQUIRED');
  }

  let fileUrl = req.body.file_url ? String(req.body.file_url).trim() : null;
  if (req.file) {
    verifyUploadedFileMagicBytes(req.file.path, { allowPdf: true });
    fileUrl = `/${env.uploadRelativeDir}/documents/${req.file.filename}`;
  }
  if (!fileUrl) {
    throw new AppError('Document file or file_url is required', 400, null, 'FILE_REQUIRED');
  }

  const docNumber = String(req.body.doc_number || '').trim();
  const masked = docNumber
    ? (docType === 'aadhaar' ? maskAadhaar(docNumber) : maskDocumentNumber(docType, docNumber))
    : '****';
  const encrypted = docNumber && docType !== 'aadhaar' ? encrypt(docNumber) : null;

  const doc = await prisma.userDocument.create({
    data: {
      userId: req.user.id,
      docType,
      docNumberMasked: masked,
      docNumberEncrypted: encrypted,
      fileUrl,
      status: 'pending',
      consentGivenAt: new Date(),
    },
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Document uploaded and queued for verification',
    data: {
      id: doc.id,
      doc_type: doc.docType,
      doc_number_masked: doc.docNumberMasked,
      file_url: toPublicUrl(doc.fileUrl),
      status: doc.status,
      created_at: doc.createdAt,
    },
  });
});

const replaceDocument = asyncHandler(async (req, res) => {
  const { documentId } = req.params;
  const existing = await prisma.userDocument.findFirst({
    where: { id: documentId, userId: req.user.id },
  });

  if (existing) {
    let fileUrl = req.body.file_url ? String(req.body.file_url).trim() : existing.fileUrl;
    if (req.file) {
      verifyUploadedFileMagicBytes(req.file.path, { allowPdf: true });
      fileUrl = `/${env.uploadRelativeDir}/documents/${req.file.filename}`;
    }
    const docNumber = req.body.doc_number ? String(req.body.doc_number).trim() : null;
    const updated = await prisma.userDocument.update({
      where: { id: existing.id },
      data: {
        fileUrl,
        ...(docNumber
          ? {
              docNumberMasked: existing.docType === 'aadhaar' ? maskAadhaar(docNumber) : maskDocumentNumber(existing.docType, docNumber),
              docNumberEncrypted: existing.docType === 'aadhaar' ? null : encrypt(docNumber),
            }
          : {}),
        status: 'pending',
        rejectionReason: null,
        verifiedAt: null,
      },
    });
    return sendSuccess(res, {
      message: 'Document replaced and queued for re-verification',
      data: {
        id: updated.id,
        doc_type: updated.docType,
        file_url: toPublicUrl(updated.fileUrl),
        status: updated.status,
        updated_at: updated.updatedAt,
      },
    });
  }

  const existingVehDoc = await prisma.vehicleDocument.findFirst({
    where: { id: documentId, driverId: req.user.id },
  });
  if (!existingVehDoc) {
    throw new AppError('Document not found in your account', 404, null, 'DOCUMENT_NOT_FOUND');
  }

  let fileUrl = req.body.file_url ? String(req.body.file_url).trim() : existingVehDoc.fileUrl;
  if (req.file) {
    verifyUploadedFileMagicBytes(req.file.path, { allowPdf: true });
    fileUrl = `/${env.uploadRelativeDir}/vehicle-docs/${req.file.filename}`;
  }
  const updatedVehDoc = await prisma.vehicleDocument.update({
    where: { id: existingVehDoc.id },
    data: {
      fileUrl,
      status: 'PENDING',
      rejectionReason: null,
      verifiedAt: null,
    },
  });

  return sendSuccess(res, {
    message: 'Vehicle document replaced and queued for re-verification',
    data: {
      id: updatedVehDoc.id,
      vehicle_id: updatedVehDoc.vehicleId,
      doc_type: updatedVehDoc.docType,
      file_url: toPublicUrl(updatedVehDoc.fileUrl),
      status: updatedVehDoc.status,
      updated_at: updatedVehDoc.updatedAt,
    },
  });
});

const digiLockerCallback = async (req, res) => {
  try {
    const code = req.query.code ? String(req.query.code) : null;
    const state = req.query.state ? String(req.query.state) : null;
    const sessionId = req.query.session_id ? String(req.query.session_id) : null;

    if (!code && !state && !sessionId) {
      return res
        .status(200)
        .type('html')
        .send(
          '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>DigiLocker Returned</title></head><body style="font-family:sans-serif;max-width:480px;margin:48px auto;padding:20px;text-align:center;"><h2>DigiLocker Consent Completed</h2><p>Please return to the Cab Partner app and tap <b>Check Verification Status</b>.</p></body></html>'
        );
    }

    const data = await kycVerificationService.handleDigiLockerCallback({
      code,
      state,
      sessionId,
    });
    const ok = data?.status === 'VERIFIED';
    const title = ok ? 'DigiLocker Verification Successful' : `DigiLocker Status: ${data?.status || 'PENDING'}`;
    const desc = ok
      ? 'Your Aadhaar details have been verified. Please return to the Cab Partner app and tap Check Verification Status.'
      : (data?.failure_reason || 'Please return to the Cab Partner app and tap Check Verification Status.');
    return res
      .status(200)
      .type('html')
      .send(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:sans-serif;max-width:480px;margin:48px auto;padding:20px;text-align:center;"><h2>${title}</h2><p>${desc}</p></body></html>`
      );
  } catch (err) {
    return res
      .status(err.statusCode || 400)
      .type('html')
      .send(
        `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>DigiLocker Callback</title></head><body style="font-family:sans-serif;max-width:480px;margin:48px auto;padding:20px;text-align:center;"><h2>DigiLocker Callback Error</h2><p>${String(err.message || 'Verification could not be completed').replace(/[<>]/g, '')}</p></body></html>`
      );
  }
};

module.exports = {
  verifyPan,
  initAadhaar,
  verifyAadhaar,
  digiLockerCallback,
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
  listDocuments,
  uploadDocument,
  replaceDocument,
};
