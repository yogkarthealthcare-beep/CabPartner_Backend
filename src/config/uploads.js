const fs = require('fs');
const path = require('path');
const env = require('./env');

const UPLOAD_SUBDIRS = ['documents', 'icons', 'vehicles', 'temp'];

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

module.exports = {
  UPLOAD_SUBDIRS,
  ensureUploadDirs,
  getUploadSubdirPath,
  toPublicUrl
};
