const crypto = require('crypto');
const env = require('../config/env');

function getAesKeyBuffer() {
  const raw = env.encryptionKey || '';
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

function encrypt(plainText) {
  if (plainText === null || plainText === undefined) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(payload) {
  if (!payload) return null;
  const parts = String(payload).split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getAesKeyBuffer(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function generateNumericOtp(digits = 6) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits);
  return String(crypto.randomInt(min, max));
}

function maskAadhaar(aadhaarNumber) {
  const cleaned = String(aadhaarNumber || '').replace(/\s+/g, '');
  const last4 = cleaned.slice(-4);
  return `XXXX-XXXX-${last4}`;
}

function maskDocumentNumber(docType, docNumber) {
  const cleaned = String(docNumber || '').trim().toUpperCase();
  if (!cleaned) return '';
  if (docType === 'aadhaar') {
    return maskAadhaar(cleaned);
  }
  if (cleaned.length <= 4) {
    return 'X'.repeat(cleaned.length);
  }
  if (docType === 'pan' && cleaned.length >= 8) {
    return `${cleaned.slice(0, 2)}${'X'.repeat(cleaned.length - 4)}${cleaned.slice(-2)}`;
  }
  return `${'X'.repeat(cleaned.length - 4)}${cleaned.slice(-4)}`;
}

module.exports = {
  encrypt,
  decrypt,
  sha256,
  generateNumericOtp,
  maskAadhaar,
  maskDocumentNumber
};
