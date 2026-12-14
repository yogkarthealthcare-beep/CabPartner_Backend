const prisma = require('../config/database');
const env = require('../config/env');
const { toPublicUrl } = require('../config/uploads');
const logger = require('../utils/logger');

class SettingsService {
  constructor() {
    this.settingsCache = new Map();
    this.iconsCache = new Map();
    this.loaded = false;
    this.loadingPromise = null;
  }

  async loadCache() {
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    this.loadingPromise = (async () => {
      try {
        const [settings, icons] = await Promise.all([
          prisma.appSetting.findMany(),
          prisma.appIcon.findMany()
        ]);

        const nextSettings = new Map();
        for (const s of settings) {
          nextSettings.set(s.key, s);
        }

        const nextIcons = new Map();
        for (const icon of icons) {
          nextIcons.set(icon.key, icon);
        }

        this.settingsCache = nextSettings;
        this.iconsCache = nextIcons;
        this.loaded = true;
        logger.debug(
          { settingsCount: nextSettings.size, iconsCount: nextIcons.size },
          'Settings and icons cache loaded'
        );
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  async ensureLoaded() {
    if (!this.loaded) {
      await this.loadCache();
    }
  }

  async invalidateCache() {
    this.loaded = false;
    await this.loadCache();
  }

  parseSettingValue(record) {
    if (!record) return undefined;
    const { value, type } = record;
    if (type === 'number') {
      const n = Number(value);
      return Number.isNaN(n) ? value : n;
    }
    if (type === 'boolean') {
      return value === 'true' || value === '1';
    }
    if (type === 'json') {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
    return value;
  }

  getCachedSetting(key, fallback = undefined) {
    const record = this.settingsCache.get(key);
    if (!record) return fallback;
    const parsed = this.parseSettingValue(record);
    return parsed === undefined ? fallback : parsed;
  }

  async getSetting(key, fallback = undefined) {
    await this.ensureLoaded();
    return this.getCachedSetting(key, fallback);
  }

  async getAllSettings() {
    await this.ensureLoaded();
    return Array.from(this.settingsCache.values());
  }

  async updateSetting(key, { value, type, group }) {
    const existing = await prisma.appSetting.findUnique({ where: { key } });
    const stringValue = typeof value === 'string' ? value : JSON.stringify(value);

    const updated = await prisma.appSetting.upsert({
      where: { key },
      update: {
        value: stringValue,
        ...(type ? { type } : {}),
        ...(group ? { group } : {})
      },
      create: {
        key,
        value: stringValue,
        type: type || existing?.type || 'string',
        group: group || existing?.group || 'general'
      }
    });

    await this.invalidateCache();
    return updated;
  }

  async updateSettingsBulk(items) {
    const updated = await prisma.$transaction(
      items.map((item) => {
        const stringValue = typeof item.value === 'string' ? item.value : JSON.stringify(item.value);
        return prisma.appSetting.upsert({
          where: { key: item.key },
          update: {
            value: stringValue,
            ...(item.type ? { type: item.type } : {}),
            ...(item.group ? { group: item.group } : {})
          },
          create: {
            key: item.key,
            value: stringValue,
            type: item.type || 'string',
            group: item.group || 'general'
          }
        });
      })
    );

    await this.invalidateCache();
    return updated;
  }

  async getAllIcons() {
    await this.ensureLoaded();
    return Array.from(this.iconsCache.values()).map((icon) => ({
      ...icon,
      fullUrl: toPublicUrl(icon.fileUrl)
    }));
  }

  async upsertIcon(key, { label, fileUrl }) {
    const icon = await prisma.appIcon.upsert({
      where: { key },
      update: {
        ...(label ? { label } : {}),
        fileUrl
      },
      create: {
        key,
        label: label || key,
        fileUrl
      }
    });

    await this.invalidateCache();
    return {
      ...icon,
      fullUrl: toPublicUrl(icon.fileUrl)
    };
  }

  async getIconsMap() {
    await this.ensureLoaded();
    const icons = {};
    for (const [key, icon] of this.iconsCache.entries()) {
      icons[key] = toPublicUrl(icon.fileUrl);
    }
    return icons;
  }

  async getAppConfig() {
    const icons = await this.getIconsMap();

    return {
      appName: this.getCachedSetting('app_name', 'Cab Partner'),
      roleLabels: {
        travelAgent: this.getCachedSetting('role_label_travel_agent', 'Travel Agent'),
        driver: this.getCachedSetting('role_label_driver', 'Cab Driver')
      },
      icons,
      dateFormat: this.getCachedSetting('date_format', 'DD-MM-YYYY'),
      timeFormat: this.getCachedSetting('time_format', 'HH:mm'),
      dateTimeFormat: this.getCachedSetting('datetime_format', 'DD-MM-YYYY HH:mm'),
      timezone: this.getCachedSetting('timezone', 'Asia/Kolkata'),
      currencySymbol: this.getCachedSetting('currency_symbol', '₹'),
      support: {
        phone: this.getCachedSetting('support_phone', ''),
        email: this.getCachedSetting('support_email', '')
      },
      integrations: {
        otp_mode: env.otp.mode,
        payment_mode: env.payment.mode,
        razorpay_key_id: env.payment.mode === 'razorpay' ? (env.payment.razorpayKeyId || null) : null,
        kyc_provider_mode: env.kyc.providerMode,
        fcm_enabled: env.fcm.mode === 'live' && Boolean(env.fcm.serverKey),
        ws_chat_path: '/ws/chat'
      }
    };
  }

  async getRoleLabel(role) {
    await this.ensureLoaded();
    if (role === 'travelAgent') {
      return this.getCachedSetting('role_label_travel_agent', 'Travel Agent');
    }
    if (role === 'driver') {
      return this.getCachedSetting('role_label_driver', 'Cab Driver');
    }
    if (role === 'admin') {
      return 'Admin';
    }
    return role;
  }

  async renderTemplate(templateOrKey, vars = {}, { isKey = true, fallbackTemplate = '' } = {}) {
    await this.ensureLoaded();
    const rawTemplate = isKey
      ? this.getCachedSetting(templateOrKey, fallbackTemplate)
      : templateOrKey;

    if (!rawTemplate) return '';

    const context = {};
    for (const [k, record] of this.settingsCache.entries()) {
      context[k] = this.parseSettingValue(record);
    }
    Object.assign(context, vars);

    return String(rawTemplate).replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
      if (context[key] !== undefined && context[key] !== null) {
        return String(context[key]);
      }
      return match;
    });
  }
}

module.exports = new SettingsService();
