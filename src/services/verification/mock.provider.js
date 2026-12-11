const crypto = require('crypto');

function mockRef(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function addMonths(months) {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d;
}

function pastMonths(months) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d;
}

async function verifyPan({ panNumber, fullName }) {
  const cleanPan = String(panNumber).trim().toUpperCase();
  const masked = `${cleanPan.slice(0, 2)}XXXXXX${cleanPan.slice(-2)}`;

  if (cleanPan.endsWith('000Z')) {
    return {
      providerName: 'MOCK',
      providerRefId: mockRef('mock_pan'),
      status: 'FAILED',
      isValid: false,
      expiresAt: null,
      failureReason: 'PAN number could not be verified (mock failure trigger)',
      summary: { pan_masked: masked, status: 'INVALID' },
      rawResponse: { status: 'invalid', pan_masked: masked }
    };
  }

  const holderName = (fullName || 'RAMESH KUMAR').trim().toUpperCase();
  return {
    providerName: 'MOCK',
    providerRefId: mockRef('mock_pan'),
    status: 'VERIFIED',
    isValid: true,
    expiresAt: null,
    failureReason: null,
    summary: {
      pan_masked: masked,
      name_on_pan: holderName,
      category: 'Individual',
      pan_aadhaar_linked: true
    },
    rawResponse: { status: 'valid', category: 'Individual', name_as_per_pan: holderName, aadhaar_seeding_status: 'Y' }
  };
}

async function aadhaarInit({ mode = 'OTP', aadhaarNumber, redirectUrl }) {
  if (mode === 'DIGILOCKER') {
    const sessionId = mockRef('mock_dl_sess');
    return {
      providerName: 'MOCK',
      flow: 'DIGILOCKER',
      sessionId,
      referenceId: sessionId,
      authorizationUrl: `https://api.sandbox.co.in/mock-digilocker/authorize?session_id=${sessionId}&redirect_url=${encodeURIComponent(redirectUrl || 'https://cabapi.yogteck.com')}`,
      expiresIn: 600,
      rawResponse: { flow: 'DIGILOCKER', session_id: sessionId, status: 'initiated' }
    };
  }

  const refId = mockRef('mock_aadhaar_ref');
  const last4 = String(aadhaarNumber || '').slice(-4);
  return {
    providerName: 'MOCK',
    flow: 'OTP',
    referenceId: refId,
    aadhaarLast4: last4,
    otpSentToMaskedMobile: 'XXXXXX3210',
    expiresIn: 600,
    mockOtp: '123456',
    rawResponse: { reference_id: refId, aadhaar_last4: last4, message: 'OTP sent successfully' }
  };
}

async function aadhaarVerify({ mode = 'OTP', referenceId, otp, sessionId, aadhaarLast4 = '1234' }) {
  if (mode === 'DIGILOCKER') {
    return {
      providerName: 'MOCK',
      providerRefId: sessionId || referenceId,
      status: 'VERIFIED',
      isValid: true,
      expiresAt: null,
      failureReason: null,
      summary: {
        flow: 'DIGILOCKER',
        aadhaar_last4: aadhaarLast4,
        name: 'Ramesh Kumar',
        dob: '15-05-1992',
        gender: 'M',
        state: 'Delhi',
        pincode: '110075'
      },
      rawResponse: { flow: 'DIGILOCKER', status: 'authenticated', aadhaar_last4: aadhaarLast4 }
    };
  }

  if (String(otp).trim() !== '123456') {
    return {
      providerName: 'MOCK',
      providerRefId: referenceId,
      status: 'FAILED',
      isValid: false,
      expiresAt: null,
      failureReason: 'Invalid Aadhaar OTP (use 123456 in MOCK mode)',
      summary: { flow: 'OTP', reference_id: referenceId, status: 'FAILED' },
      rawResponse: { status: 'failed', message: 'Invalid OTP' }
    };
  }

  return {
    providerName: 'MOCK',
    providerRefId: referenceId,
    status: 'VERIFIED',
    isValid: true,
    expiresAt: null,
    failureReason: null,
    summary: {
      flow: 'OTP',
      aadhaar_last4: aadhaarLast4,
      name: 'Ramesh Kumar',
      dob: '15-05-1992',
      gender: 'M',
      state: 'Delhi',
      pincode: '110075'
    },
    rawResponse: { status: 'VALID', name: 'Ramesh Kumar', gender: 'M', state: 'Delhi' }
  };
}

async function verifyDl({ dlNumber, dob }) {
  const cleanDl = String(dlNumber).trim().toUpperCase().replace(/[\s-]+/g, '');
  const masked = cleanDl.length > 4 ? `${'X'.repeat(cleanDl.length - 4)}${cleanDl.slice(-4)}` : 'XXXX';

  if (cleanDl.endsWith('0000') || cleanDl.includes('EXPIRED')) {
    const expiredDate = pastMonths(6);
    return {
      providerName: 'MOCK',
      providerRefId: mockRef('mock_dl'),
      status: 'EXPIRED',
      isValid: false,
      expiresAt: expiredDate,
      failureReason: 'Driving licence validity has expired',
      summary: {
        dl_masked: masked,
        holder_name: 'RAMESH KUMAR',
        dob: dob || '15-05-1992',
        vehicle_classes: ['LMV'],
        valid_upto: expiredDate.toISOString().slice(0, 10),
        is_expired: true
      },
      rawResponse: { status: 'EXPIRED', dl_masked: masked }
    };
  }

  const validUpto = addMonths(48);
  return {
    providerName: 'MOCK',
    providerRefId: mockRef('mock_dl'),
    status: 'VERIFIED',
    isValid: true,
    expiresAt: validUpto,
    failureReason: null,
    summary: {
      dl_masked: masked,
      holder_name: 'RAMESH KUMAR',
      dob: dob || '15-05-1992',
      issue_date: '10-01-2016',
      valid_upto_nt: '09-01-2036',
      valid_upto_tr: '09-01-2030',
      vehicle_classes: ['LMV', 'LMV-TR', 'TRANS'],
      rto: cleanDl.slice(0, 4),
      is_expired: false
    },
    rawResponse: { status: 'ACTIVE', dl_masked: masked, cov: ['LMV', 'LMV-TR', 'TRANS'] }
  };
}

async function verifyVehicleRc({ vehicleNumber }) {
  const cleanReg = String(vehicleNumber).trim().toUpperCase().replace(/[\s-]+/g, '');

  if (cleanReg.endsWith('0000')) {
    const expiredDate = pastMonths(3);
    return {
      providerName: 'MOCK',
      providerRefId: mockRef('mock_rc'),
      status: 'EXPIRED',
      isValid: false,
      isExpired: true,
      expiresAt: expiredDate,
      failureReason: 'Vehicle RC fitness/registration validity has expired',
      summary: {
        vehicle_number: cleanReg,
        owner_name: 'RAMESH KUMAR',
        make: 'MARUTI SUZUKI',
        model: 'DZIRE TOUR',
        vehicle_class: 'MOTOR CAB',
        fuel_type: 'CNG',
        rc_status: 'EXPIRED',
        is_expired: true,
        blacklist_flag: false
      },
      rawResponse: { rc_status: 'EXPIRED', vehicle_number: cleanReg }
    };
  }

  const validUpto = addMonths(60);
  return {
    providerName: 'MOCK',
    providerRefId: mockRef('mock_rc'),
    status: 'VERIFIED',
    isValid: true,
    isExpired: false,
    expiresAt: validUpto,
    failureReason: null,
    summary: {
      vehicle_number: cleanReg,
      owner_name: 'RAMESH KUMAR',
      make: 'MARUTI SUZUKI',
      model: 'ERTIGA TOUR M',
      vehicle_class: 'MOTOR CAB',
      vehicle_category: 'ERTIGA',
      fuel_type: 'CNG/PETROL',
      registration_date: '15-03-2022',
      rc_valid_upto: '14-03-2037',
      fitness_upto: '14-03-2030',
      insurance_upto: '14-03-2027',
      puc_upto: '14-06-2027',
      rc_status: 'ACTIVE',
      is_expired: false,
      blacklist_flag: false,
      noc_flag: false
    },
    rawResponse: { rc_status: 'ACTIVE', vehicle_number: cleanReg, vehicle_class: 'MOTOR CAB' }
  };
}

async function verifyPollutionPuc({ vehicleNumber, pucNumber }) {
  const cleanReg = String(vehicleNumber).trim().toUpperCase().replace(/[\s-]+/g, '');
  const cleanPuc = pucNumber ? String(pucNumber).trim().toUpperCase() : `PUC-${cleanReg}-2026`;

  if (cleanReg.endsWith('0000') || cleanPuc.includes('EXP')) {
    const expiredDate = pastMonths(1);
    return {
      providerName: 'MOCK',
      providerRefId: mockRef('mock_puc'),
      status: 'EXPIRED',
      isValid: false,
      isPucExpired: true,
      expiresAt: expiredDate,
      failureReason: 'Pollution Under Control (PUC) certificate is expired',
      summary: {
        vehicle_number: cleanReg,
        puc_number: cleanPuc,
        emission_norms: 'BS-VI',
        puc_status: 'EXPIRED',
        is_puc_expired: true
      },
      rawResponse: { status: 'EXPIRED', vehicle_number: cleanReg, puc_number: cleanPuc }
    };
  }

  const validUpto = addMonths(6);
  return {
    providerName: 'MOCK',
    providerRefId: mockRef('mock_puc'),
    status: 'VERIFIED',
    isValid: true,
    isPucExpired: false,
    expiresAt: validUpto,
    failureReason: null,
    summary: {
      vehicle_number: cleanReg,
      puc_number: cleanPuc,
      emission_norms: 'BS-VI',
      valid_from: '10-12-2026',
      valid_upto: '09-06-2027',
      puc_status: 'VALID',
      is_puc_expired: false
    },
    rawResponse: { status: 'VALID', vehicle_number: cleanReg, puc_number: cleanPuc }
  };
}

module.exports = {
  verifyPan,
  aadhaarInit,
  aadhaarVerify,
  verifyDl,
  verifyVehicleRc,
  verifyPollutionPuc
};
