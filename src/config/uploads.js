const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('./env');
const AppError = require('../utils/AppError');

const UPLOAD_SUBDIRS = ['documents', 'icons', 'vehicles', 'profiles', 'vehicle-docs', 'temp'];
const PRIVATE_UPLOAD_SUBDIRS = ['documents', 'vehicle-docs', 'temp'];

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function ensureUploadDirs() {
  fs.mkdirSync(env.uploadBaseDir, { recursive: true });
  for (const dir of UPLOAD_SUBDIRS) {
    fs.mkdirSync(path.join(env.uploadBaseDir, dir), { recursive: true });
  }
}

function getUploadSubdirPath(subdir) {
  const target = path.join(env.uploadBaseDir, subdir);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

function toPublicUrl(relativeOrUrl) {
  if (!relativeOrUrl) return null;
  if (/^https?:\/\//i.test(relativeOrUrl)) {
    return relativeOrUrl;
  }
  const normalized = relativeOrUrl.startsWith('/') ? relativeOrUrl : `/${relativeOrUrl}`;
  return `${env.publicBaseUrl}${normalized}`;
}

function detectFileTypeFromMagicBytes(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);
    if (bytesRead < 4) return null;

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
    // PDF: %PDF (25 50 44 46)
    if (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46
    ) {
      return 'application/pdf';
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function verifyUploadedFileMagicBytes(filePath, { allowPdf = true } = {}) {
  const detected = detectFileTypeFromMagicBytes(filePath);
  const allowed = allowPdf ? ['image/jpeg', 'image/png', 'application/pdf'] : ['image/jpeg', 'image/png'];

  if (!detected || !allowed.includes(detected)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore unlink error
    }
    throw new AppError(
      allowPdf
        ? 'Invalid file signature. Only valid JPG, JPEG, PNG, or PDF files are allowed.'
        : 'Invalid image signature. Only valid JPG, JPEG, or PNG images are allowed.',
      400,
      null,
      'INVALID_FILE_SIGNATURE'
    );
  }
  return detected;
}

function createSafeUploader({ subdir, allowPdf = true, maxFiles = 10 } = {}) {
  const allowedExts = allowPdf ? ['.jpg', '.jpeg', '.png', '.pdf'] : ['.jpg', '.jpeg', '.png'];
  const allowedMimes = allowPdf
    ? ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']
    : ['image/jpeg', 'image/jpg', 'image/png'];

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, getUploadSubdirPath(subdir));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = allowedExts.includes(ext) ? ext : allowPdf ? '.bin' : '.jpg';
      const randomName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${safeExt}`;
      cb(null, randomName);
    }
  });

  const fileFilter = (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!allowedExts.includes(ext) || !allowedMimes.includes(mime)) {
      return cb(
        new AppError(
          allowPdf
            ? 'Invalid file type. Allowed formats: jpg, jpeg, png, pdf'
            : 'Invalid image type. Allowed formats: jpg, jpeg, png',
          400,
          null,
          'INVALID_FILE_TYPE'
        )
      );
    }
    return cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: {
      fileSize: MAX_UPLOAD_BYTES,
      files: maxFiles
    }
  });
}

module.exports = {
  UPLOAD_SUBDIRS,
  PRIVATE_UPLOAD_SUBDIRS,
  MAX_UPLOAD_BYTES,
  ensureUploadDirs,
  getUploadSubdirPath,
  toPublicUrl,
  detectFileTypeFromMagicBytes,
  verifyUploadedFileMagicBytes,
  createSafeUploader
};
