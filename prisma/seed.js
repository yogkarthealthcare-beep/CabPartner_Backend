require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { ensureDatabaseUrl } = require('../src/config/dbUrl');

ensureDatabaseUrl(process.env);

const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const DEFAULT_SETTINGS = [
  { key: 'app_name', value: 'Cab Partner', type: 'string', group: 'branding' },
  { key: 'role_label_travel_agent', value: 'Travel Agent', type: 'string', group: 'roles' },
  { key: 'role_label_driver', value: 'Cab Driver', type: 'string', group: 'roles' },
  { key: 'support_phone', value: '+91-9876543210', type: 'string', group: 'support' },
  { key: 'support_email', value: 'support@cabpartner.com', type: 'string', group: 'support' },
  { key: 'currency_symbol', value: '₹', type: 'string', group: 'localization' },
  { key: 'date_format', value: 'DD-MM-YYYY', type: 'string', group: 'localization' },
  { key: 'time_format', value: 'HH:mm', type: 'string', group: 'localization' },
  { key: 'datetime_format', value: 'DD-MM-YYYY HH:mm', type: 'string', group: 'localization' },
  { key: 'timezone', value: 'Asia/Kolkata', type: 'string', group: 'localization' },
  {
    key: 'otp_sms_template',
    value: 'Your {{app_name}} OTP is {{otp}}. Valid for 5 minutes.',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'welcome_notification_title',
    value: 'Welcome to {{app_name}}',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'welcome_notification_body',
    value: 'Your {{role_label}} account is registered on {{app_name}} and pending verification.',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'kyc_approved_title',
    value: '{{app_name}} KYC Approved',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'kyc_approved_body',
    value: 'Your verification on {{app_name}} is approved. You can now use all features.',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'booking_confirmed_title',
    value: 'Booking Confirmed - {{app_name}}',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'booking_confirmed_body',
    value: 'Booking {{booking_id}} is confirmed on {{app_name}}.',
    type: 'string',
    group: 'templates'
  },
  { key: 'kyc_name_match_threshold', value: '80', type: 'number', group: 'kyc' },
  { key: 'require_transport_dl', value: 'true', type: 'boolean', group: 'kyc' },
  { key: 'require_commercial_vehicle', value: 'true', type: 'boolean', group: 'kyc' },
  { key: 'auto_approve_drivers', value: 'false', type: 'boolean', group: 'driver' },
  { key: 'require_driver_subscription', value: 'false', type: 'boolean', group: 'driver' },
  { key: 'min_payout_amount', value: '500', type: 'number', group: 'payout' },
  { key: 'max_daily_payout_amount', value: '50000', type: 'number', group: 'payout' },
  { key: 'driver_cancellation_penalty', value: '100', type: 'number', group: 'driver' },
  { key: 'driver_cancellation_limit', value: '3', type: 'number', group: 'driver' },
  { key: 'default_commission_percent', value: '10', type: 'number', group: 'commission' },
  { key: 'free_cancellation_hours', value: '2', type: 'number', group: 'cancellation' },
  { key: 'cancellation_fee_percent', value: '10', type: 'number', group: 'cancellation' },
  {
    key: 'vehicle_required_docs',
    value: '["RC","PUC","INSURANCE","PERMIT","FITNESS"]',
    type: 'json',
    group: 'vehicle'
  },
  {
    key: 'driver_approved_notification_title',
    value: '{{app_name}} Account Approved',
    type: 'string',
    group: 'templates'
  },
  {
    key: 'driver_approved_notification_body',
    value: 'Congratulations! Your {{role_label_driver}} account on {{app_name}} is approved.',
    type: 'string',
    group: 'templates'
  }
];

const DEFAULT_ICONS = [
  { key: 'app_logo', label: 'App Logo', fileName: 'app_logo.svg' },
  { key: 'splash_logo', label: 'Splash Logo', fileName: 'splash_logo.svg' },
  { key: 'tab_home', label: 'Home Tab Icon', fileName: 'tab_home.svg' },
  { key: 'tab_bookings', label: 'Bookings Tab Icon', fileName: 'tab_bookings.svg' },
  { key: 'tab_chat', label: 'Chat Tab Icon', fileName: 'tab_chat.svg' },
  { key: 'tab_wallet', label: 'Wallet Tab Icon', fileName: 'tab_wallet.svg' },
  { key: 'tab_profile', label: 'Profile Tab Icon', fileName: 'tab_profile.svg' },
  { key: 'vehicle_hatchback', label: 'Hatchback Icon', fileName: 'vehicle_hatchback.svg' },
  { key: 'vehicle_sedan', label: 'Sedan Icon', fileName: 'vehicle_sedan.svg' },
  { key: 'vehicle_suv', label: 'SUV Icon', fileName: 'vehicle_suv.svg' },
  { key: 'vehicle_tempo_traveller', label: 'Tempo Traveller Icon', fileName: 'vehicle_tempo_traveller.svg' }
];

const DEFAULT_VEHICLE_CATEGORIES = [
  {
    name: 'Hatchback',
    seatingCapacity: 4,
    iconKey: 'vehicle_hatchback',
    requiredDocs: ['RC', 'PUC', 'INSURANCE']
  },
  {
    name: 'Sedan',
    seatingCapacity: 4,
    iconKey: 'vehicle_sedan',
    requiredDocs: ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS']
  },
  {
    name: 'SUV',
    seatingCapacity: 6,
    iconKey: 'vehicle_suv',
    requiredDocs: ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS']
  },
  {
    name: 'Luxury',
    seatingCapacity: 4,
    iconKey: 'vehicle_sedan',
    requiredDocs: ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS']
  },
  {
    name: 'Tempo Traveller',
    seatingCapacity: 12,
    iconKey: 'vehicle_tempo_traveller',
    requiredDocs: ['RC', 'PUC', 'INSURANCE', 'PERMIT', 'FITNESS']
  }
];

const DEFAULT_QUICK_MESSAGES = [
  {
    key: 'REACHING_SHORTLY',
    messageText: 'Reaching your pickup location shortly.',
    suggestedReplies: [
      'Okay, waiting at pickup point.',
      'Please call on arrival.',
      'Take your time, no rush.'
    ],
    sortOrder: 1
  },
  {
    key: 'HEAVY_TRAFFIC',
    messageText: 'Heavy traffic on the way, it will take a little extra time.',
    suggestedReplies: [
      'Okay, thanks for the update.',
      'How many minutes will it take?',
      "No problem, I'm waiting."
    ],
    sortOrder: 2
  },
  {
    key: 'WAIT_AT_PICKUP',
    messageText: 'Please wait at your pickup location, I am on my way.',
    suggestedReplies: [
      'Sure, staying right here.',
      'Sharing my live spot now.',
      'Okay, see you soon.'
    ],
    sortOrder: 3
  },
  {
    key: 'ARRIVED_AT_PICKUP',
    messageText: 'I have arrived at the pickup point.',
    suggestedReplies: [
      'Coming down now.',
      'On my way to the cab.',
      'Please wait 2 minutes.'
    ],
    sortOrder: 4
  }
];

function ensureDefaultIconFiles() {
  const baseUploadDir = path.resolve(process.cwd(), process.env.UPLOAD_BASE_DIR || 'uploads');
  const iconsDir = path.join(baseUploadDir, 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });

  for (const icon of DEFAULT_ICONS) {
    const filePath = path.join(iconsDir, icon.fileName);
    if (!fs.existsSync(filePath)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#0f172a"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#38bdf8" font-family="Arial, sans-serif" font-size="11">${icon.key.slice(0, 6)}</text></svg>`;
      fs.writeFileSync(filePath, svg, 'utf8');
    }
  }
}

async function runSeed() {
  ensureDefaultIconFiles();

  for (const setting of DEFAULT_SETTINGS) {
    await prisma.appSetting.upsert({
      where: { key: setting.key },
      update: {},
      create: setting
    });
  }

  for (const icon of DEFAULT_ICONS) {
    const fileUrl = `/uploads/icons/${icon.fileName}`;
    await prisma.appIcon.upsert({
      where: { key: icon.key },
      update: {},
      create: {
        key: icon.key,
        label: icon.label,
        fileUrl
      }
    });
  }

  for (const category of DEFAULT_VEHICLE_CATEGORIES) {
    await prisma.vehicleCategory.upsert({
      where: { name: category.name },
      update: {},
      create: category
    });
  }

  for (const tpl of DEFAULT_QUICK_MESSAGES) {
    await prisma.quickMessageTemplate.upsert({
      where: { key: tpl.key },
      update: {},
      create: {
        key: tpl.key,
        messageText: tpl.messageText,
        suggestedReplies: tpl.suggestedReplies,
        sortOrder: tpl.sortOrder,
        isActive: true
      }
    });
  }

  const defaultPlans = [
    {
      code: 'DRIVER_STARTER',
      name: 'Driver Starter',
      price: 0,
      durationDays: 30,
      features: ['Up to 10 trips/month', 'Standard marketplace access', 'Standard support'],
      bookingLimit: 10,
      commissionRate: 12,
      applicableRole: 'driver',
      sortOrder: 1
    },
    {
      code: 'DRIVER_PRO',
      name: 'Driver Pro',
      price: 499,
      durationDays: 30,
      features: ['Unlimited trip applications', 'Reduced 8% platform commission', 'Priority alerts'],
      bookingLimit: 999,
      commissionRate: 8,
      applicableRole: 'driver',
      sortOrder: 2
    },
    {
      code: 'AGENT_GOLD',
      name: 'Agent Gold',
      price: 999,
      durationDays: 30,
      features: ['Unlimited booking posts', 'Featured marketplace listings', 'Dedicated priority support'],
      bookingLimit: 999,
      commissionRate: 5,
      applicableRole: 'travelAgent',
      sortOrder: 3
    }
  ];

  for (const plan of defaultPlans) {
    await prisma.subscriptionPlan.upsert({
      where: { name: plan.name },
      update: {
        code: plan.code,
        bookingLimit: plan.bookingLimit,
        commissionRate: plan.commissionRate,
        applicableRole: plan.applicableRole,
        sortOrder: plan.sortOrder
      },
      create: plan
    });
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@cabpartner.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMe@12345';
  const adminName = process.env.ADMIN_NAME || 'Super Admin';

  const existingAdmin = await prisma.adminUser.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.adminUser.create({
      data: {
        name: adminName,
        email: adminEmail,
        passwordHash,
        isActive: true
      }
    });
  }
}

if (require.main === module) {
  runSeed()
    .then(async () => {
      console.log('[seed] Completed successfully');
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('[seed] Failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { runSeed };
