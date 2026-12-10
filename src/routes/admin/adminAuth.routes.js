const express = require('express');
const authController = require('../../controllers/auth.controller');
const validate = require('../../middlewares/validate');
const { authLimiter } = require('../../middlewares/rateLimiter');
const { adminLoginSchema } = require('../../validators/auth.validator');

const router = express.Router();

router.post('/login', authLimiter, validate({ body: adminLoginSchema }), authController.adminLogin);

module.exports = router;
