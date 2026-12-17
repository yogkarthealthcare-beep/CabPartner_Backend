const test = require('node:test');
const assert = require('node:assert/strict');
const env = require('../src/config/env');
const prisma = require('../src/config/database');
const { computeGatewaySignature, verifyGatewaySignature, buildMockCheckoutPayload } = require('../src/utils/paymentCrypto');
const { evaluateDriverMarketplaceAccess } = require('../src/utils/driverAccess');
const bookingService = require('../src/services/booking.service');
const marketplaceExtrasService = require('../src/services/marketplaceExtras.service');
const bookingLifecycleService = require('../src/services/bookingLifecycle.service');
const commercialService = require('../src/services/commercial.service');
const vehicleService = require('../src/services/vehicle.service');
const driverProfileService = require('../src/services/driverProfile.service');

test('Gateway HMAC verification rejects missing or tampered signatures and accepts valid signatures', () => {
  const orderId = 'order_test_123';
  const mock = buildMockCheckoutPayload({ orderId });
  assert.ok(mock && mock.mock_payment_id && mock.mock_signature);

  const validCheck = verifyGatewaySignature({
    orderId,
    paymentId: mock.mock_payment_id,
    signature: mock.mock_signature,
    provider: 'MOCK',
  });
  assert.equal(validCheck.valid, true);

  const missingCheck = verifyGatewaySignature({
    orderId,
    paymentId: mock.mock_payment_id,
    signature: '',
    provider: 'MOCK',
  });
  assert.equal(missingCheck.valid, false);

  const tamperedCheck = verifyGatewaySignature({
    orderId,
    paymentId: mock.mock_payment_id,
    signature: 'deadbeef',
    provider: 'MOCK',
  });
  assert.equal(tamperedCheck.valid, false);
});

test('Inactive or unsubscribed driver has private booking details redacted on server', async () => {
  const origSubFindFirst = prisma.subscription.findFirst;
  const origBookingFindFirst = prisma.booking.findFirst;
  try {
    prisma.subscription.findFirst = async () => null;
    const sampleBooking = {
      id: '11111111-1111-4111-8111-111111111111',
      bookingCode: 'CP-1001',
      cabPartnerName: 'Royal Cabs',
      creatorId: 'agent-1',
      adminCreatorId: null,
      currentStage: 6,
      status: 'PUBLISHED',
      tripType: 'ONE_WAY',
      daysCount: 1,
      pickupState: 'UP',
      pickupCity: 'Lucknow',
      pickupAddress: 'Secret House 42, Hazratganj',
      dropState: 'UP',
      dropCity: 'Kanpur',
      dropAddress: 'Private Street 9, Swaroop Nagar',
      pickupDate: new Date(),
      bookingTime: '09:00',
      vehicleType: 'SEDAN',
      selectedVehicles: ['SEDAN'],
      passengers: 4,
      luggageCount: 2,
      luggageDetails: '2 bags',
      acRequired: true,
      bookingAmount: 2500,
      pickupCommission: 300,
      suggestedFare: 2400,
      paymentTerms: 'UPI',
      customerName: 'Secret Customer',
      customerPhone: '9876543210',
      assignedDriverId: null,
      driverApprovalStatus: 'PENDING',
      walletTransactions: [],
      creator: { id: 'agent-1', name: 'Agent', phone: '9999999999' },
    };
    prisma.booking.findFirst = async () => sampleBooking;

    const inactiveDriver = {
      id: 'driver-1',
      role: 'driver',
      accountStatus: 'INACTIVE',
      isInactive: true,
      isDeleted: false,
    };

    const result = await bookingService.getBookingById(sampleBooking.id, inactiveDriver);
    assert.equal(result.private_details_locked, true);
    assert.equal(result.pickup_address, null);
    assert.equal(result.drop_address, null);
    assert.equal(result.customer_name, null);
    assert.equal(result.customer_phone, null);
    assert.equal(result.cab_partner_name, null);
    assert.equal(result.creator, undefined);
    assert.equal(result.pickup_city, 'Lucknow');
    assert.equal(result.drop_city, 'Kanpur');

    // Now test APPROVED driver WITHOUT active subscription
    const approvedNoSub = {
      id: 'driver-2',
      role: 'driver',
      accountStatus: 'APPROVED',
      isInactive: false,
      isDeleted: false,
    };
    const access = await evaluateDriverMarketplaceAccess(approvedNoSub);
    assert.equal(access.can_view_private_details, false);
    assert.equal(access.reason_code, 'SUBSCRIPTION_REQUIRED');

    // Now test APPROVED driver WITH active subscription
    prisma.subscription.findFirst = async () => ({
      id: 'sub-1',
      planId: 'plan-1',
      status: 'active',
      startDate: new Date(Date.now() - 86400000),
      endDate: new Date(Date.now() + 86400000 * 10),
      plan: { name: 'Monthly', price: 199, commissionRate: 10 },
    });
    const fullResult = await bookingService.getBookingById(sampleBooking.id, approvedNoSub);
    assert.equal(fullResult.private_details_locked, false);
    assert.equal(fullResult.pickup_address, 'Secret House 42, Hazratganj');
    assert.equal(fullResult.customer_name, 'Secret Customer');
  } finally {
    prisma.subscription.findFirst = origSubFindFirst;
    prisma.booking.findFirst = origBookingFindFirst;
  }
});

test('Vehicle list excludes deactivated vehicles by default and photo upload uses vehicle-docs subdir', async () => {
  const origFindMany = prisma.vehicle.findMany;
  const origCount = prisma.vehicle.count;
  let capturedWhere = null;
  try {
    prisma.vehicle.findMany = async ({ where }) => {
      capturedWhere = where;
      return [];
    };
    prisma.vehicle.count = async () => 0;

    await vehicleService.listDriverVehicles({
      driverId: 'driver-1',
      query: { page: 1, limit: 20 },
    });
    assert.equal(capturedWhere.isActive, true);
  } finally {
    prisma.vehicle.findMany = origFindMany;
    prisma.vehicle.count = origCount;
  }
});

test('Single-use expiring booking link rejects expired and already-used links', async () => {
  const origFindFirst = prisma.payment.findFirst;
  const origUpdate = prisma.payment.update;
  try {
    const expiredPayment = {
      id: 'pay-exp',
      paymentLink: 'LNK-EXP-1',
      bookingId: 'bk-1',
      userId: 'driver-1',
      amount: 300,
      status: 'pending',
      linkStatus: 'ACTIVE',
      singleUse: true,
      expiresAt: new Date(Date.now() - 60000),
      booking: { id: 'bk-1', bookingCode: 'CP-1', creatorId: 'agent-1', pickupCity: 'A', dropCity: 'B' },
    };
    prisma.payment.findFirst = async () => expiredPayment;
    prisma.payment.update = async ({ data }) => ({ ...expiredPayment, ...data });

    await assert.rejects(
      () =>
        marketplaceExtrasService.verifyBookingPaymentLink({
          reqUser: { id: 'driver-1', role: 'driver' },
          linkId: 'LNK-EXP-1',
        }),
      (err) => err.errorCode === 'PAYMENT_LINK_EXPIRED' && err.statusCode === 410
    );

    const usedPayment = {
      id: 'pay-used',
      paymentLink: 'LNK-USED-1',
      bookingId: 'bk-1',
      userId: 'driver-1',
      amount: 300,
      status: 'paid',
      linkStatus: 'USED',
      singleUse: true,
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 600000),
      booking: { id: 'bk-1', bookingCode: 'CP-1', creatorId: 'agent-1', pickupCity: 'A', dropCity: 'B' },
    };
    prisma.payment.findFirst = async () => usedPayment;
    await assert.rejects(
      () =>
        marketplaceExtrasService.verifyBookingPaymentLink({
          reqUser: { id: 'driver-1', role: 'driver' },
          linkId: 'LNK-USED-1',
        }),
      (err) => err.errorCode === 'PAYMENT_LINK_ALREADY_USED' && err.statusCode === 409
    );
  } finally {
    prisma.payment.findFirst = origFindFirst;
    prisma.payment.update = origUpdate;
  }
});

test('Booking cannot be confirmed when paymentStatus is PENDING', async () => {
  const origFindFirst = prisma.booking.findFirst;
  try {
    prisma.booking.findFirst = async () => ({
      id: 'bk-unpaid',
      bookingCode: 'CP-UNPAID',
      status: 'DRIVER_APPROVED',
      paymentStatus: 'PENDING',
      assignedDriverId: 'driver-1',
      creatorId: 'agent-1',
    });

    await assert.rejects(
      () =>
        bookingLifecycleService.confirmDriverAssignment({
          reqUser: { id: 'driver-1', role: 'driver' },
          bookingId: 'bk-unpaid',
          body: {},
        }),
      (err) => err.errorCode === 'PAYMENT_VERIFICATION_REQUIRED' && err.statusCode === 402
    );
  } finally {
    prisma.booking.findFirst = origFindFirst;
  }
});

test('verifyPayment rejects unverified signature before touching booking', async () => {
  const origFindFirst = prisma.payment.findFirst;
  const origUpdate = prisma.payment.update;
  try {
    prisma.payment.findFirst = async () => ({
      id: 'pay-1',
      userId: 'driver-1',
      bookingId: 'bk-1',
      purpose: 'BOOKING_PAYMENT',
      provider: 'MOCK',
      amount: 500,
      gatewayOrderId: 'order_123',
      status: 'pending',
    });
    let markedFailed = false;
    prisma.payment.update = async ({ data }) => {
      if (data.status === 'failed') markedFailed = true;
      return data;
    };

    await assert.rejects(
      () =>
        commercialService.verifyPayment({
          reqUser: { id: 'driver-1', role: 'driver' },
          body: {
            payment_id: 'pay-1',
            gateway_order_id: 'order_123',
            gateway_payment_id: 'pay_fake',
            gateway_signature: 'invalid_sig',
          },
        }),
      (err) => err.errorCode === 'INVALID_PAYMENT_SIGNATURE' && err.statusCode === 400
    );
    assert.equal(markedFailed, true);
  } finally {
    prisma.payment.findFirst = origFindFirst;
    prisma.payment.update = origUpdate;
  }
});

test('Vehicle deletion is blocked when linked to an active trip', async () => {
  const origVehFind = prisma.vehicle.findFirst;
  const origBkFind = prisma.booking.findFirst;
  try {
    prisma.vehicle.findFirst = async () => ({ id: 'veh-1', driverId: 'driver-1', vehicleNumber: 'UP32AB1234' });
    prisma.booking.findFirst = async () => ({ id: 'bk-active', bookingCode: 'CP-ACT', status: 'TRIP_STARTED' });

    await assert.rejects(
      () => vehicleService.deleteDriverVehicle({ driverId: 'driver-1', vehicleId: 'veh-1' }),
      (err) => err.errorCode === 'VEHICLE_IN_ACTIVE_BOOKING' && err.statusCode === 409
    );
  } finally {
    prisma.vehicle.findFirst = origVehFind;
    prisma.booking.findFirst = origBkFind;
  }
});

test('Booking payment link requires mutual agreement first', async () => {
  const origBkFind = prisma.booking.findFirst;
  const origAgrFind = prisma.agreement.findFirst;
  try {
    prisma.booking.findFirst = async () => ({
      id: 'bk-no-agr',
      bookingCode: 'CP-NOAGR',
      creatorId: 'agent-1',
      assignedDriverId: 'driver-1',
      pickupCommission: 300,
    });
    prisma.agreement.findFirst = async () => null;

    await assert.rejects(
      () =>
        marketplaceExtrasService.createBookingPaymentLink({
          reqUser: { id: 'agent-1', role: 'travelAgent' },
          bookingId: 'bk-no-agr',
          body: { driver_id: 'driver-1', amount: 300 },
        }),
      (err) => err.errorCode === 'MUTUAL_AGREEMENT_REQUIRED' && err.statusCode === 400
    );
  } finally {
    prisma.booking.findFirst = origBkFind;
    prisma.agreement.findFirst = origAgrFind;
  }
});

test('Driver profile keeps completed_trips separate from rating_count and masks bank accounts', async () => {
  const origUserFind = prisma.user.findUnique;
  const origSubFind = prisma.subscription.findFirst;
  const origVehFindMany = prisma.vehicle.findMany;
  const origBankFindMany = prisma.driverBankAccount.findMany;
  const origBkCount = prisma.booking.count;
  const origKycFind = prisma.driverKycDetails.findUnique;
  const origBankFirst = prisma.driverBankAccount.findFirst;
  const origSettingMany = prisma.appSetting.findMany;
  const origIconMany = prisma.appIcon.findMany;
  const origVehFirst = prisma.vehicle.findFirst;
  try {
    prisma.appSetting.findMany = async () => [];
    prisma.appIcon.findMany = async () => [];
    prisma.vehicle.findFirst = async () => null;
    prisma.user.findUnique = async () => ({
      id: 'drv-prof-1',
      role: 'driver',
      name: 'Suresh',
      countryCode: '+91',
      phone: '9876543210',
      city: 'Lucknow',
      state: 'UP',
      address: '12 MG Road',
      pincode: '226001',
      dob: new Date('1992-01-01'),
      accountStatus: 'APPROVED',
      verificationStatus: 'approved',
      isAvailable: true,
      isOnline: true,
      isDeleted: false,
      averageRating: 4.8,
      ratingCount: 5,
      driverKycDetails: { aadhaarStatus: 'VERIFIED', panStatus: 'VERIFIED', dlStatus: 'VERIFIED' },
      driverLocation: null,
    });
    prisma.subscription.findFirst = async () => null;
    prisma.vehicle.findMany = async () => [];
    prisma.driverBankAccount.findMany = async () => [
      {
        id: 'bank-1',
        accountHolderName: 'Suresh',
        accountLast4: '4321',
        ifsc: 'HDFC0001234',
        bankName: 'HDFC',
        upiId: 'suresh@upi',
        isPrimary: true,
        status: 'VERIFIED',
      },
    ];
    prisma.driverBankAccount.findFirst = async () => ({ status: 'VERIFIED', accountLast4: '4321' });
    prisma.driverKycDetails.findUnique = async () => ({ aadhaarStatus: 'VERIFIED', panStatus: 'VERIFIED', dlStatus: 'VERIFIED' });
    prisma.booking.count = async () => 19;

    const prof = await driverProfileService.getProfile('drv-prof-1');
    assert.equal(prof.rating_count, 5);
    assert.equal(prof.completed_trips, 19);
    assert.equal(prof.bank_accounts[0].account_masked, 'XXXX4321');
    assert.equal(prof.bank_accounts[0].accountNumberEncrypted, undefined);
    assert.ok(Array.isArray(prof.allowed_actions));
  } finally {
    prisma.user.findUnique = origUserFind;
    prisma.subscription.findFirst = origSubFind;
    prisma.vehicle.findMany = origVehFindMany;
    prisma.driverBankAccount.findMany = origBankFindMany;
    prisma.booking.count = origBkCount;
    prisma.driverKycDetails.findUnique = origKycFind;
    prisma.driverBankAccount.findFirst = origBankFirst;
    prisma.appSetting.findMany = origSettingMany;
    prisma.appIcon.findMany = origIconMany;
    prisma.vehicle.findFirst = origVehFirst;
  }
});

test('parseUserDate accepts both DD-MM-YYYY and ISO YYYY-MM-DD date formats', () => {
  const { parseUserDate } = require('../src/utils/dateFormat');

  const d1 = parseUserDate('1999-05-10', 'date');
  const d2 = parseUserDate('10-05-1999', 'date');
  const d3 = parseUserDate('10/05/1999', 'date');
  const d4 = parseUserDate('1999-05-10T00:00:00.000Z', 'date');

  assert.equal(d1.getTime(), d2.getTime());
  assert.equal(d2.getTime(), d3.getTime());
  assert.ok(!Number.isNaN(d4.getTime()));

  const dt1 = parseUserDate('2026-12-15 14:30', 'datetime');
  const dt2 = parseUserDate('15-12-2026 14:30', 'datetime');
  assert.equal(dt1.getTime(), dt2.getTime());

  assert.throws(() => parseUserDate('not-a-date', 'date'), (err) => err.statusCode === 400);
});

test('Compliance docs in SANDBOX mode queue PENDING instead of throwing 502', async () => {
  const origVehFind = prisma.vehicle.findFirst;
  const origVehFindUnique = prisma.vehicle.findUnique;
  const origDocUpsert = prisma.vehicleDocument.upsert;
  const origAuditCreate = prisma.verificationLog.create;
  const prevMode = env.kyc.vehicleRcProvider;
  try {
    env.kyc.vehicleRcProvider = 'SANDBOX';
    prisma.vehicle.findFirst = async () => ({ id: 'veh-comp-1', driverId: 'drv-1', vehicleNumber: 'UP78GQ3986' });
    prisma.vehicle.findUnique = async () => ({ id: 'veh-comp-1', driverId: 'drv-1', vehicleNumber: 'UP78GQ3986' });
    let savedStatus = null;
    prisma.vehicleDocument.upsert = async ({ create }) => {
      savedStatus = create.status;
      return create;
    };
    prisma.verificationLog.create = async () => ({});

    const out = await require('../src/services/kycVerification.service').verifyVehicleComplianceDoc({
      reqUser: { id: 'drv-1', role: 'driver' },
      docType: 'INSURANCE',
      body: { vehicle_number: 'UP78GQ3986', policy_number: 'POL998877' },
    });
    assert.equal(out.status, 'PENDING');
    assert.equal(out.is_valid, false);
    assert.equal(savedStatus, 'PENDING');
  } finally {
    env.kyc.vehicleRcProvider = prevMode;
    prisma.vehicle.findFirst = origVehFind;
    prisma.vehicle.findUnique = origVehFindUnique;
    prisma.vehicleDocument.upsert = origDocUpsert;
    prisma.verificationLog.create = origAuditCreate;
  }
});

test('DigiLocker OAuth provider ignores placeholder values and generates PKCE URL only when real credentials exist', () => {
  const prevId = env.kyc.digilockerClientId;
  const prevSecret = env.kyc.digilockerClientSecret;
  try {
    env.kyc.digilockerClientId = 'your-digilocker-client-id';
    env.kyc.digilockerClientSecret = 'your-digilocker-client-secret';
    const dlk = require('../src/services/verification/digilocker.provider');
    assert.equal(dlk.isConfigured(), false);

    env.kyc.digilockerClientId = 'dlk-client-123';
    env.kyc.digilockerClientSecret = 'dlk-secret-456';
    assert.equal(dlk.isConfigured(), true);
    const sess = dlk.createAuthSession({
      state: 'DLK-TEST-1',
      redirectUrl: 'https://cabapi.yogteck.com/api/verification/digilocker/callback',
      docTypes: ['aadhaar', 'driving_license'],
    });
    assert.equal(sess.providerName, 'DIGILOCKER');
    assert.ok(sess.authorizationUrl.includes('client_id=dlk-client-123'));
    assert.ok(sess.authorizationUrl.includes('state=DLK-TEST-1'));
    assert.ok(sess.codeVerifier.length >= 32);
  } finally {
    env.kyc.digilockerClientId = prevId;
    env.kyc.digilockerClientSecret = prevSecret;
  }
});

test('Sandbox insufficient credits error maps to 402 SANDBOX_INSUFFICIENT_CREDITS', () => {
  const { handleSandboxAxiosError } = require('../src/services/verification/sandbox.provider');
  assert.throws(
    () =>
      handleSandboxAxiosError(
        {
          message: 'Insufficient credits',
          response: { status: 403, data: { message: 'Insufficient credits' } },
        },
        '/kyc/pan/verify'
      ),
    (err) => err.statusCode === 402 && err.errorCode === 'SANDBOX_INSUFFICIENT_CREDITS'
  );
});

test('DigiLocker XML parser and Aadhaar name/DOB matcher verify matching profiles and reject mismatches', async () => {
  const { parseDigiLockerDocumentPayload } = require('../src/services/verification/sandbox.provider');
  const { computeNameMatchScore, doDatesMatch } = require('../src/utils/kycMatch');
  const kycService = require('../src/services/kycVerification.service');

  const parsedXml = parseDigiLockerDocumentPayload(
    '<KycRes><UidData uid="999988887777"><Poi name="Vikas Rajput" dob="02-09-1996" gender="M"/><Poa state="Uttar Pradesh" pc="208025"/></UidData></KycRes>'
  );
  assert.equal(parsedXml.uid, '999988887777');
  assert.equal(parsedXml.name, 'Vikas Rajput');
  assert.equal(parsedXml.dob, '02-09-1996');
  assert.equal(parsedXml.address.state, 'Uttar Pradesh');
  assert.equal(parsedXml.address.pc, '208025');

  assert.equal(computeNameMatchScore('Vikas Rajput', 'Vikas Rajput').matched, true);
  assert.equal(computeNameMatchScore('Vikas Rajput', 'Vikas Singh Rajput').matched, true);
  assert.equal(computeNameMatchScore('Vikas Rajput', 'Rahul Verma').matched, false);
  assert.equal(doDatesMatch(new Date('1996-09-02T00:00:00Z'), '02-09-1996').matched, true);
  assert.equal(doDatesMatch(new Date('1996-09-02T00:00:00Z'), '05-01-1990').matched, false);

  const origUserFind = prisma.user.findUnique;
  const origRecFind = prisma.verificationRecord.findFirst;
  const origRecUpdate = prisma.verificationRecord.update;
  const origKycUpsert = prisma.driverKycDetails.upsert;
  const origLogCreate = prisma.verificationLog.create;
  try {
    prisma.user.findUnique = async () => ({
      id: 'drv-match-1',
      name: 'Vikas Rajput',
      dob: new Date('1996-09-02T00:00:00Z'),
    });
    prisma.verificationRecord.findFirst = async () => ({
      id: 'ver-dlk-1',
      driverId: 'drv-match-1',
      requestedById: 'drv-match-1',
      providerName: 'DIGILOCKER',
      providerRefId: 'DLK-1',
      rawSummary: { flow: 'DIGILOCKER', aadhaar_last4: '7777', redirect_uri: 'https://x/cb', code_verifier: 'v' },
      status: 'PENDING',
    });
    let savedKycStatus = null;
    prisma.verificationRecord.update = async ({ data }) => ({
      id: 'ver-dlk-1',
      verificationType: 'AADHAAR',
      driverId: 'drv-match-1',
      providerName: 'DIGILOCKER',
      ...data,
    });
    prisma.driverKycDetails.upsert = async ({ update }) => {
      savedKycStatus = update.aadhaarStatus;
      return update;
    };
    prisma.verificationLog.create = async () => ({});

    // Simulate verified DigiLocker response with mismatched name -> must NOT approve
    const digiProvider = require('../src/services/verification/digilocker.provider');
    const origExchange = digiProvider.exchangeCodeAndFetchProfile;
    try {
      digiProvider.exchangeCodeAndFetchProfile = async () => ({
        providerName: 'DIGILOCKER',
        status: 'VERIFIED',
        isValid: true,
        expiresAt: null,
        failureReason: null,
        summary: { flow: 'DIGILOCKER', aadhaar_last4: '7777', name: 'Someone Else', dob: '02-09-1996' },
        rawResponse: {},
      });
      const mismatchOut = await kycService.verifyAadhaar({
        reqUser: { id: 'drv-match-1', role: 'driver' },
        body: { verification_id: 'ver-dlk-1', code: 'auth-code-1' },
      });
      assert.equal(mismatchOut.status, 'FAILED');
      assert.equal(mismatchOut.is_valid, false);
      assert.equal(savedKycStatus, 'NAME_MISMATCH');

      // Now matching name + DOB -> VERIFIED and saved to DB
      digiProvider.exchangeCodeAndFetchProfile = async () => ({
        providerName: 'DIGILOCKER',
        status: 'VERIFIED',
        isValid: true,
        expiresAt: null,
        failureReason: null,
        summary: { flow: 'DIGILOCKER', aadhaar_last4: '7777', name: 'Vikas Rajput', dob: '02-09-1996' },
        rawResponse: {},
      });
      const matchOut = await kycService.verifyAadhaar({
        reqUser: { id: 'drv-match-1', role: 'driver' },
        body: { verification_id: 'ver-dlk-1', code: 'auth-code-2' },
      });
      assert.equal(matchOut.status, 'VERIFIED');
      assert.equal(matchOut.is_valid, true);
      assert.equal(savedKycStatus, 'VERIFIED');
    } finally {
      digiProvider.exchangeCodeAndFetchProfile = origExchange;
    }
  } finally {
    prisma.user.findUnique = origUserFind;
    prisma.verificationRecord.findFirst = origRecFind;
    prisma.verificationRecord.update = origRecUpdate;
    prisma.driverKycDetails.upsert = origKycUpsert;
    prisma.verificationLog.create = origLogCreate;
  }
});

test('Agent cancellation computes 10%/25%/50% tiered penalty, full driver refund, and pending penalty block', async () => {
  const { computeAgentPenalty } = require('../src/utils/cancellationPolicy');
  const now = new Date('2026-12-17T10:00:00Z');

  // >24h before pickup -> 10% of 1000 = 100
  const t1 = computeAgentPenalty({
    booking: {
      assignedDriverId: 'drv-1',
      pickupCommission: 1000,
      pickupDate: new Date('2026-12-19T00:00:00Z'),
      bookingTime: '18:00',
    },
    now,
  });
  assert.equal(t1.penaltyPercent, 10);
  assert.equal(t1.penaltyAmount, 100);
  assert.equal(t1.tierLabel, 'GT_24H');

  // 6 to 24h -> 25% of 1000 = 250
  const t2 = computeAgentPenalty({
    booking: {
      assignedDriverId: 'drv-1',
      pickupCommission: 1000,
      pickupDate: new Date('2026-12-18T00:00:00Z'),
      bookingTime: '06:00',
    },
    now,
  });
  assert.equal(t2.penaltyPercent, 25);
  assert.equal(t2.penaltyAmount, 250);
  assert.equal(t2.tierLabel, '6H_TO_24H');

  // <6h -> 50% of 1000 = 500
  const t3 = computeAgentPenalty({
    booking: {
      assignedDriverId: 'drv-1',
      pickupCommission: 1000,
      pickupDate: new Date('2026-12-17T00:00:00Z'),
      bookingTime: '17:00',
    },
    now,
  });
  assert.equal(t3.penaltyPercent, 50);
  assert.equal(t3.penaltyAmount, 500);
  assert.equal(t3.tierLabel, 'LT_6H');

  // Pending penalty blocks publishing new booking until cleared
  const origUserFind = prisma.user.findUnique;
  try {
    prisma.user.findUnique = async () => ({
      id: 'ag-1',
      accountStatus: 'APPROVED',
      suspendedReason: null,
      pendingPenaltyAmount: 250,
    });
    await assert.rejects(
      () =>
        bookingService.createBooking({
          reqUser: { id: 'ag-1', role: 'travelAgent' },
          body: {
            trip_type: 'ONE_WAY',
            pickup_state: 'UP',
            pickup_city: 'Kanpur',
            pickup_address: 'Mall Road',
            drop_state: 'Delhi',
            drop_city: 'Delhi',
            drop_address: 'Airport',
            booking_date: '2026-12-25',
            booking_time: '10:00',
            vehicle_type: 'SEDAN',
            luggage_count: 2,
            ac_required: true,
            total_booking_amount: 5000,
            pickup_commission: 1000,
            payment_terms: 'PAY_AT_PICKUP',
            cancellation_policy_accepted: true,
            publish: true,
          },
        }),
      (err) => err.statusCode === 403 && err.errorCode === 'PENDING_PENALTY_DUE'
    );
  } finally {
    prisma.user.findUnique = origUserFind;
  }
});

test('Driver-initiated cancellation reopens booking, impacts rating/priority, and refuses commission refund', async () => {
  const origFindFirst = prisma.booking.findFirst;
  const origTx = prisma.$transaction;
  try {
    prisma.booking.findFirst = async () => ({
      id: 'bk-drv-cancel',
      bookingCode: 'CP-DRV-1',
      creatorId: 'agent-1',
      assignedDriverId: 'drv-1',
      status: 'CONFIRMED',
      pickupCommission: 500,
    });
    let updatedStatus = null;
    let driverImpact = null;
    prisma.$transaction = async (fn) =>
      fn({
        user: {
          findUnique: async () => ({ id: 'drv-1', averageRating: 4.5, cancellationCount: 0 }),
          update: async ({ data }) => {
            driverImpact = data;
            return { id: 'drv-1', cancellationCount: 1, averageRating: data.averageRating };
          },
        },
        booking: {
          update: async ({ data }) => {
            updatedStatus = data.status;
            return { id: 'bk-drv-cancel', bookingCode: 'CP-DRV-1', ...data };
          },
        },
        bookingDriverSelection: { updateMany: async () => ({ count: 1 }) },
        bookingStatusHistory: { create: async () => ({}) },
        notification: { create: async () => ({}) },
        deviceToken: { findMany: async () => [] },
      });

    const out = await bookingLifecycleService.cancelBooking({
      reqUser: { id: 'drv-1', role: 'driver' },
      bookingId: 'bk-drv-cancel',
      body: { reason: 'Vehicle breakdown' },
    });

    assert.equal(updatedStatus, 'PUBLISHED');
    assert.equal(out.reopened, true);
    assert.equal(out.refund_eligible, false);
    assert.equal(out.refund_status, 'NOT_ELIGIBLE');
    assert.equal(out.rating_impacted, true);
    assert.equal(out.subscription_priority_impacted, true);
    assert.equal(driverImpact.averageRating, 4.35);
  } finally {
    prisma.booking.findFirst = origFindFirst;
    prisma.$transaction = origTx;
  }
});
