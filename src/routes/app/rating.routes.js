const express = require('express');
const marketplaceExtrasController = require('../../controllers/marketplaceExtras.controller');
const validate = require('../../middlewares/validate');
const { authenticate, authorizeRoles } = require('../../middlewares/auth');
const { paginationQuerySchema } = require('../../validators/marketplaceExtras.validator');

const router = express.Router();

router.use(authenticate(), authorizeRoles('travelAgent', 'driver', 'admin'));

router.get('/my', validate({ query: paginationQuerySchema }), marketplaceExtrasController.listMyRatings);
router.get('/user/:userId', validate({ query: paginationQuerySchema }), marketplaceExtrasController.listUserRatings);

module.exports = router;
