const asyncHandler = require('../middlewares/asyncHandler');
const prisma = require('../config/database');
const { sendSuccess } = require('../utils/response');
const settingsService = require('../services/settings.service');

const COUNTRIES = [
  { code: 'IN', name: 'India', dial_code: '+91', currency: 'INR', is_active: true },
];

const STATES_AND_CITIES = [
  { code: 'DL', name: 'Delhi', cities: ['New Delhi', 'Dwarka', 'Rohini', 'Saket', 'Karol Bagh'] },
  { code: 'HR', name: 'Haryana', cities: ['Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Karnal', 'Hisar'] },
  { code: 'UP', name: 'Uttar Pradesh', cities: ['Noida', 'Greater Noida', 'Ghaziabad', 'Lucknow', 'Agra', 'Varanasi', 'Mathura', 'Kanpur', 'Meerut', 'Prayagraj'] },
  { code: 'RJ', name: 'Rajasthan', cities: ['Jaipur', 'Udaipur', 'Jodhpur', 'Ajmer', 'Kota', 'Bikaner'] },
  { code: 'PB', name: 'Punjab', cities: ['Chandigarh', 'Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala'] },
  { code: 'UK', name: 'Uttarakhand', cities: ['Dehradun', 'Haridwar', 'Rishikesh', 'Nainital', 'Haldwani', 'Mussoorie'] },
  { code: 'HP', name: 'Himachal Pradesh', cities: ['Shimla', 'Manali', 'Dharamshala', 'Kullu', 'Solan'] },
  { code: 'MH', name: 'Maharashtra', cities: ['Mumbai', 'Pune', 'Nagpur', 'Nashik', 'Lonavala', 'Shirdi'] },
  { code: 'GJ', name: 'Gujarat', cities: ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Gandhinagar'] },
  { code: 'KA', name: 'Karnataka', cities: ['Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi'] },
  { code: 'TN', name: 'Tamil Nadu', cities: ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli'] },
  { code: 'TS', name: 'Telangana', cities: ['Hyderabad', 'Warangal', 'Nizamabad'] },
  { code: 'WB', name: 'West Bengal', cities: ['Kolkata', 'Siliguri', 'Darjeeling', 'Durgapur'] },
  { code: 'MP', name: 'Madhya Pradesh', cities: ['Bhopal', 'Indore', 'Gwalior', 'Ujjain', 'Jabalpur'] },
  { code: 'BR', name: 'Bihar', cities: ['Patna', 'Gaya', 'Muzaffarpur', 'Bhagalpur'] },
  { code: 'JK', name: 'Jammu and Kashmir', cities: ['Jammu', 'Srinagar', 'Katra'] },
];

const TRIP_TYPES = [
  { code: 'ONE_WAY', label: 'One Way', supports_return_date: false, supports_days_count: false },
  { code: 'ROUND_TRIP', label: 'Round Trip', supports_return_date: true, supports_days_count: true },
  { code: 'LOCAL', label: 'Local / Hourly', supports_return_date: false, supports_days_count: false },
  { code: 'AIRPORT_TRANSFER', label: 'Airport Transfer', supports_return_date: false, supports_days_count: false },
  { code: 'MULTI_DAY', label: 'Multi-Day Outstation', supports_return_date: true, supports_days_count: true },
];

const PAYMENT_TERMS = [
  { code: 'PAY_AT_PICKUP', label: 'Pay at Pickup', description: 'Customer/Agent settles fare at pickup' },
  { code: 'ADVANCE_PLUS_BALANCE', label: 'Advance + Balance on Drop', description: 'Partial advance at confirmation and balance on trip completion' },
  { code: 'WALLET_SETTLEMENT', label: 'CabPartner Wallet Settlement', description: 'Escrow settlement via CabPartner Wallet' },
  { code: 'FULL_ADVANCE', label: 'Full Advance', description: '100% fare settled in advance before trip start' },
];

const CANCELLATION_REASONS = [
  { code: 'PLAN_CHANGED', label: 'Customer plan changed', applicable_role: 'travelAgent' },
  { code: 'DRIVER_DELAY', label: 'Driver delayed or unreachable', applicable_role: 'travelAgent' },
  { code: 'VEHICLE_BREAKDOWN', label: 'Vehicle breakdown / emergency', applicable_role: 'driver' },
  { code: 'CUSTOMER_NO_SHOW', label: 'Customer did not show up at pickup', applicable_role: 'driver' },
  { code: 'WRONG_LOCATION', label: 'Incorrect pickup or drop address', applicable_role: 'ALL' },
  { code: 'OTHER', label: 'Other reason', applicable_role: 'ALL' },
];

const getCountries = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    message: 'Countries fetched successfully',
    data: { items: COUNTRIES },
  });
});

const getStates = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const items = STATES_AND_CITIES.filter((s) =>
    search ? s.name.toLowerCase().includes(search) || s.code.toLowerCase().includes(search) : true
  ).map((s) => ({
    code: s.code,
    name: s.name,
    city_count: s.cities.length,
  }));

  return sendSuccess(res, {
    message: 'States fetched successfully',
    data: { items },
  });
});

const getCities = asyncHandler(async (req, res) => {
  const stateFilter = String(req.query.state || '').trim().toLowerCase();
  const search = String(req.query.search || '').trim().toLowerCase();

  const matchingStates = stateFilter
    ? STATES_AND_CITIES.filter(
        (s) => s.name.toLowerCase() === stateFilter || s.code.toLowerCase() === stateFilter
      )
    : STATES_AND_CITIES;

  const items = [];
  for (const s of matchingStates) {
    for (const city of s.cities) {
      if (search && !city.toLowerCase().includes(search)) continue;
      items.push({ name: city, state: s.name, state_code: s.code });
    }
  }

  return sendSuccess(res, {
    message: 'Cities fetched successfully',
    data: { items },
  });
});

const getVehicleCategories = asyncHandler(async (_req, res) => {
  const categories = await prisma.vehicleCategory.findMany({
    where: { isActive: true },
    orderBy: [{ seatingCapacity: 'asc' }, { name: 'asc' }],
  });

  const iconsMap = await settingsService.getIconsMap();
  const items = categories.map((c) => ({
    id: c.id,
    name: c.name,
    seating_capacity: c.seatingCapacity,
    icon_key: c.iconKey,
    icon_url: iconsMap[c.iconKey] || null,
    required_docs: c.requiredDocs || [],
    is_active: c.isActive,
  }));

  return sendSuccess(res, {
    message: 'Vehicle categories fetched successfully',
    data: { items },
  });
});

const getTripTypes = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    message: 'Trip types fetched successfully',
    data: { items: TRIP_TYPES },
  });
});

const getPaymentTerms = asyncHandler(async (_req, res) => {
  return sendSuccess(res, {
    message: 'Payment terms fetched successfully',
    data: { items: PAYMENT_TERMS },
  });
});

const getCancellationReasons = asyncHandler(async (req, res) => {
  const role = String(req.query.role || '').trim();
  const items = CANCELLATION_REASONS.filter(
    (r) => !role || r.applicable_role === 'ALL' || r.applicable_role === role
  );
  return sendSuccess(res, {
    message: 'Cancellation reasons fetched successfully',
    data: { items },
  });
});

module.exports = {
  getCountries,
  getStates,
  getCities,
  getVehicleCategories,
  getTripTypes,
  getPaymentTerms,
  getCancellationReasons,
};
