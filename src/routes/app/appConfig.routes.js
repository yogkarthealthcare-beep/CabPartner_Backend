const express = require('express');
const appConfigController = require('../../controllers/appConfig.controller');

const router = express.Router();

router.get('/config', appConfigController.getAppConfig);

module.exports = router;
