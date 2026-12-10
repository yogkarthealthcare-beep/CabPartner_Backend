const VEHICLE_BASE_RATES = {
  HATCHBACK: 1800,
  SEDAN: 2200,
  ERTIGA: 2800,
  SUV: 3200,
  INNOVA: 3600,
  INNOVA_CRYSTA: 4200,
  TEMPO_TRAVELLER: 5500
};

const TRIP_MULTIPLIERS = {
  ONE_WAY: 1.0,
  ROUND_TRIP: 1.75,
  LOCAL: 0.75
};

function getVehicleBaseRate(vehicleType, selectedVehicles = []) {
  const candidates = [];
  if (vehicleType) candidates.push(String(vehicleType).toUpperCase());
  if (Array.isArray(selectedVehicles)) {
    for (const v of selectedVehicles) {
      if (v) candidates.push(String(v).toUpperCase());
    }
  }

  let highest = 0;
  for (const key of candidates) {
    const normalizedKey = key.replace(/[\s-]+/g, '_');
    const rate = VEHICLE_BASE_RATES[normalizedKey];
    if (rate && rate > highest) {
      highest = rate;
    }
  }

  return highest || 2500;
}

function normalizeAcBool(acRequired) {
  if (typeof acRequired === 'boolean') return acRequired;
  if (typeof acRequired === 'string') {
    const upper = acRequired.trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (upper === 'NON_AC' || upper === 'FALSE' || upper === '0' || upper === 'NO') {
      return false;
    }
  }
  return true;
}

function calculateSuggestedPricing({
  trip_type,
  days_count,
  pickup_state,
  drop_state,
  pickup_city,
  drop_city,
  vehicle_type,
  selected_vehicles,
  luggage_count,
  ac_required
} = {}) {
  const tripType = String(trip_type || 'ONE_WAY').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const baseFare = getVehicleBaseRate(vehicle_type, selected_vehicles);

  let tripMultiplier = TRIP_MULTIPLIERS[tripType] || 1.0;
  if (tripType === 'MULTI_DAY') {
    const days = Math.max(Number(days_count) || 2, 2);
    tripMultiplier = Number((days * 1.1).toFixed(2));
  }

  const pState = String(pickup_state || '').trim().toLowerCase();
  const dState = String(drop_state || '').trim().toLowerCase();
  const pCity = String(pickup_city || '').trim().toLowerCase();
  const dCity = String(drop_city || '').trim().toLowerCase();

  let routeMultiplier = 1.0;
  if (pState && dState && pState !== dState) {
    routeMultiplier = 1.15;
  } else if (pCity && dCity && pCity !== dCity) {
    routeMultiplier = 1.1;
  }

  const isAc = normalizeAcBool(ac_required);
  const acMultiplier = isAc ? 1.1 : 1.0;

  const luggage = Math.max(0, Number(luggage_count) || 0);
  const luggageSurcharge = luggage > 3 ? (luggage - 3) * 150 : 0;

  const rawFare = baseFare * tripMultiplier * routeMultiplier * acMultiplier + luggageSurcharge;
  const suggestedFare = Math.round(rawFare / 50) * 50;
  const suggestedPickupCommission = Math.round((suggestedFare * 0.1) / 10) * 10;

  const defaultPaymentTerms = {
    mode: 'SPLIT',
    advance_percent: 20,
    balance_timing: 'AT_PICKUP',
    description: '20% advance on confirmation, 80% balance at pickup'
  };

  return {
    suggested_fare: suggestedFare,
    suggested_pickup_commission: suggestedPickupCommission,
    default_payment_terms: defaultPaymentTerms,
    breakdown: {
      base_vehicle_rate: baseFare,
      trip_type: tripType,
      trip_multiplier: tripMultiplier,
      route_multiplier: routeMultiplier,
      ac_required: isAc,
      ac_multiplier: acMultiplier,
      luggage_count: luggage,
      luggage_surcharge: luggageSurcharge
    }
  };
}

module.exports = {
  calculateSuggestedPricing,
  VEHICLE_BASE_RATES
};
