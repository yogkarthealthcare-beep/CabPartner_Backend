const express = require('express');
const appConfigRoutes = require('./app/appConfig.routes');
const authRoutes = require('./app/auth.routes');
const adminAuthRoutes = require('./admin/adminAuth.routes');

const router = express.Router();

// Public app config
router.use('/app', appConfigRoutes);

// App auth
router.use('/auth', authRoutes);

// Admin auth
router.use('/admin/auth', adminAuthRoutes);

module.exports = router;
