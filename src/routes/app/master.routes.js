const express = require('express');
const masterController = require('../../controllers/master.controller');

const router = express.Router();

router.get('/countries', masterController.getCountries);
router.get('/states', masterController.getStates);
router.get('/cities', masterController.getCities);
router.get('/vehicle-categories', masterController.getVehicleCategories);
router.get('/trip-types', masterController.getTripTypes);
router.get('/payment-terms', masterController.getPaymentTerms);
router.get('/cancellation-reasons', masterController.getCancellationReasons);

module.exports = router;
