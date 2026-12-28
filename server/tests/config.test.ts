import { createECDH } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config.js';

const validEnvironment = {
  DATABASE_URL: 'postgresql://servora:servora@localhost:5432/servora_med',
};

const productionBase = {
  ...validEnvironment,
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  CORS_ORIGIN: 'https://app.example.com',
  TRUSTED_PROXY: 'loopback',
  HEALTH_SCHEMA_VERSION: '007_sales_meeting',
  SERVORA_RELEASE_SHA: '6325e44bf774d2cb0de2c4cd27ba93443b57d4c0',
};

const webPushPrivateKeyBytes = Buffer.alloc(32, 0);
webPushPrivateKeyBytes[31] = 1;
const webPushEcdh = createECDH('prime256v1');
webPushEcdh.setPrivateKey(webPushPrivateKeyBytes);
const validWebPushEnvironment = {
  WEB_PUSH_ENABLED: 'true',
  WEB_PUSH_VAPID_SUBJECT: 'mailto:operations@example.com',
  WEB_PUSH_VAPID_PUBLIC_KEY: webPushEcdh.getPublicKey().toString('base64url'),
  WEB_PUSH_VAPID_PRIVATE_KEY: webPushPrivateKeyBytes.toString('base64url'),
};

describe('loadConfig', () => {
  it('keeps the separate BR5 worker disabled unless explicitly configured', () => {
    expect(loadConfig(validEnvironment).backupWorker).toBeUndefined();
    expect(loadConfig({
      ...validEnvironment,
      BACKUP_WORKER_ENABLED: 'false',
      BACKUP_WORKER_LEASE_MS: '60000',
      BACKUP_WORKER_HEARTBEAT_INTERVAL_MS: '15000',
      BACKUP_WORKER_POLL_INTERVAL_MS: '5000',
    }).backupWorker).toEqual({
      enabled: false,
      leaseMs: 60000,
      heartbeatIntervalMs: 15000,
      pollIntervalMs: 5000,
    });
    expect(() => loadConfig({
      ...validEnvironment,
      BACKUP_WORKER_ENABLED: 'true',
      BACKUP_WORKER_LEASE_MS: '1000',
      BACKUP_WORKER_HEARTBEAT_INTERVAL_MS: '1000',
    })).toThrow('BACKUP_WORKER_HEARTBEAT_INTERVAL_MS must be less than BACKUP_WORKER_LEASE_MS');
  });

  it('keeps every Phase U capability disabled by default', () => {
    expect(loadConfig(validEnvironment).capabilities).toEqual({
      overviewDashboard: false,
      calendar: false,
      messaging: false,
      backup: false,
      duplicateCustomerComparison: false,
    });
  });

  it('validates optional authenticated support contact values', () => {
    expect(loadConfig({
      ...validEnvironment,
      SUPPORT_DISPLAY_LABEL: 'Operasyon desteği',
      SUPPORT_EMAIL: 'destek@example.test',
      SUPPORT_HELP_URL: 'https://help.example.test/servora',
    }).support).toEqual({
      displayLabel: 'Operasyon desteği',
      email: 'destek@example.test',
      helpUrl: 'https://help.example.test/servora',
    });
    expect(() => loadConfig({
      ...validEnvironment,
      SUPPORT_HELP_URL: 'http://help.example.test',
    })).toThrow('SUPPORT_HELP_URL must be an https URL');
    expect(() => loadConfig({
      ...validEnvironment,
      SUPPORT_EMAIL: 'support?subject=unsafe@example.test',
    })).toThrow('SUPPORT_EMAIL must be a valid email address');
    expect(() => loadConfig({
      ...validEnvironment,
      SUPPORT_DISPLAY_LABEL: `Destek${String.fromCharCode(10)}kanalı`,
    })).toThrow('SUPPORT_DISPLAY_LABEL must be at most 120 safe characters');
  });

  it('parses explicit values', () => {
    expect(
      loadConfig({
        ...validEnvironment,
        NODE_ENV: 'test',
        HOST: '0.0.0.0',
        PORT: '4100',
        LOG_LEVEL: 'warn',
        CORS_ORIGIN: 'https://med.example.com',
        SESSION_TTL_SECONDS: '7200',
        LOGIN_RATE_LIMIT_MAX: '8',
        RATE_LIMIT_WINDOW_MS: '90000',
        CHANGE_PASSWORD_RATE_LIMIT_MAX: '4',
        TRUSTED_PROXY: '127.0.0.1',
        HEALTH_SCHEMA_VERSION: '007_sales_meeting',
        BACKUP_TEMP_ROOT: '/var/backups/servora-med/br-workspaces',
        BACKUP_FILES_ROOT: '',
      }),
    ).toEqual({
      duplicateComparison: { enabled: false },
      nodeEnv: 'test',
      host: '0.0.0.0',
      port: 4100,
      backupLocalEngine: { tempRoot: '/var/backups/servora-med/br-workspaces', filesRoot: null },
      backupEncryption: { recipient: null },
      backupR2: { accountId: null, accessKeyId: null, secretAccessKey: null, bucket: null, bucketAlias: null, instanceId: null },
      databaseUrl: validEnvironment.DATABASE_URL,
      logLevel: 'warn',
      corsOrigin: 'https://med.example.com',
      sessionTtlSeconds: 7200,
      loginRateLimitMax: 8,
      rateLimitWindowMs: 90000,
      changePasswordRateLimitMax: 4,
      trustedProxy: '127.0.0.1',
      healthSchemaVersion: '007_sales_meeting',
      releaseSha: 'dev',
      actionScopedGeolocationEnabled: false,
      calendarReminderLeadMinutes: 30,
      lifecycleIntentTtlMs: 60000,
      reverseGeocoderProvider: null,
      googleGeocodingApiKey: null,
      reverseGeocoderTimeoutMs: 2000,
      saleDeliveryAttempts: { enabled: false },
      pastMeetingRecovery: { enabled: false },
      outcomeReview: { enabled: false },
      geocodingUserDailyLimit: 15,
      geocodingOrganizationDailyLimit: 250,
      geocodingGlobalMonthlyLimit: 8000,
      submitLocationWarningDistanceMeters: 300,
      submitLocationMaxReliableAccuracyMeters: 100,
      capabilities: {
        overviewDashboard: false,
        calendar: false,
        messaging: false,
        backup: false,
        duplicateCustomerComparison: false,
      },
      support: {
        displayLabel: 'Sistem yöneticiniz',
        email: null,
        helpUrl: null,
      },
      webPush: {
        enabled: false,
        vapidSubject: null,
        vapidPublicKey: null,
        vapidPrivateKey: null,
      },
      backupLocalEngine: { tempRoot: '/var/backups/servora-med/br-workspaces', filesRoot: null },
      backupEncryption: { recipient: null },
      backupR2: { accountId: null, accessKeyId: null, secretAccessKey: null, bucket: null, bucketAlias: null, instanceId: null },
      backupProvider: { provider: 'br5-r2', observationPath: null },
      assignmentWindow: {
        enabled: false,
        offerExpiryPollIntervalMs: 60000,
        offerExpiryBatchSize: 50,
      },
    });
  });

  it('uses safe development defaults', () => {
    expect(loadConfig(validEnvironment)).toEqual({
      duplicateComparison: { enabled: false },
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
      databaseUrl: validEnvironment.DATABASE_URL,
      logLevel: 'info',
      corsOrigin: 'http://127.0.0.1:5173',
      sessionTtlSeconds: 28800,
      loginRateLimitMax: 5,
      rateLimitWindowMs: 60000,
      changePasswordRateLimitMax: 3,
      trustedProxy: 'loopback',
      healthSchemaVersion: null,
      releaseSha: 'dev',
      actionScopedGeolocationEnabled: false,
      calendarReminderLeadMinutes: 30,
      lifecycleIntentTtlMs: 60000,
      reverseGeocoderProvider: null,
      googleGeocodingApiKey: null,
      reverseGeocoderTimeoutMs: 2000,
      saleDeliveryAttempts: { enabled: false },
      pastMeetingRecovery: { enabled: false },
      outcomeReview: { enabled: false },
      geocodingUserDailyLimit: 15,
      geocodingOrganizationDailyLimit: 250,
      geocodingGlobalMonthlyLimit: 8000,
      submitLocationWarningDistanceMeters: 300,
      submitLocationMaxReliableAccuracyMeters: 100,
      capabilities: {
        overviewDashboard: false,
        calendar: false,
        messaging: false,
        backup: false,
        duplicateCustomerComparison: false,
      },
      support: {
        displayLabel: 'Sistem yöneticiniz',
        email: null,
        helpUrl: null,
      },
      webPush: {
        enabled: false,
        vapidSubject: null,
        vapidPublicKey: null,
        vapidPrivateKey: null,
      },
      backupLocalEngine: { tempRoot: null, filesRoot: null },
      backupEncryption: { recipient: null },
      backupR2: { accountId: null, accessKeyId: null, secretAccessKey: null, bucket: null, bucketAlias: null, instanceId: null },
      backupProvider: { provider: 'br5-r2', observationPath: null },
      assignmentWindow: {
        enabled: false,
        offerExpiryPollIntervalMs: 60000,
        offerExpiryBatchSize: 50,
      },
    });
  });

  it('isolates the outcome switch from PM and rejects ambiguous values', () => {
    expect(loadConfig({ ...validEnvironment, JOB_OUTCOME_REVIEW_ENABLED:'true' })).toMatchObject({
      outcomeReview:{ enabled:true }, pastMeetingRecovery:{ enabled:false },
    });
    expect(loadConfig({ ...validEnvironment, PAST_MEETING_RECOVERY_ENABLED:'true' }).outcomeReview).toEqual({ enabled:false });
    expect(() => loadConfig({ ...validEnvironment, JOB_OUTCOME_REVIEW_ENABLED:'yes' })).toThrow(/JOB_OUTCOME_REVIEW_ENABLED/);
  });

  it('reads the JOB-010 release 2b assignment window flag and tuning', () => {
    expect(loadConfig(validEnvironment).assignmentWindow).toEqual({
      enabled: false,
      offerExpiryPollIntervalMs: 60000,
      offerExpiryBatchSize: 50,
    });
    expect(loadConfig({
      ...validEnvironment,
      JOB_ASSIGNMENT_WINDOW_ENABLED: 'true',
      JOB_ASSIGNMENT_OFFER_EXPIRY_POLL_INTERVAL_MS: '15000',
      JOB_ASSIGNMENT_OFFER_EXPIRY_BATCH_SIZE: '10',
    }).assignmentWindow).toEqual({
      enabled: true,
      offerExpiryPollIntervalMs: 15000,
      offerExpiryBatchSize: 10,
    });
    expect(() => loadConfig({
      ...validEnvironment,
      JOB_ASSIGNMENT_WINDOW_ENABLED: 'yes',
    })).toThrow('JOB_ASSIGNMENT_WINDOW_ENABLED must be true or false');
    expect(() => loadConfig({
      ...validEnvironment,
      JOB_ASSIGNMENT_OFFER_EXPIRY_POLL_INTERVAL_MS: '0',
    })).toThrow(
      'JOB_ASSIGNMENT_OFFER_EXPIRY_POLL_INTERVAL_MS must be an integer between 1000 and 3600000',
    );
  });

  it('reads PAST_MEETING_RECOVERY_ENABLED with a false default and strict boolean check', () => {
    expect(loadConfig(validEnvironment).pastMeetingRecovery).toEqual({ enabled: false });
    expect(loadConfig({
      ...validEnvironment,
      PAST_MEETING_RECOVERY_ENABLED: 'true',
    }).pastMeetingRecovery).toEqual({ enabled: true });
    expect(() => loadConfig({
      ...validEnvironment,
      PAST_MEETING_RECOVERY_ENABLED: 'yes',
    })).toThrow('PAST_MEETING_RECOVERY_ENABLED must be true or false');
  });

  it('keeps BR2 local engine paths optional (not configured is not invalid)', () => {
    expect(loadConfig(validEnvironment).backupLocalEngine).toEqual({ tempRoot: null, filesRoot: null });
    expect(() => loadConfig({ ...validEnvironment, BACKUP_TEMP_ROOT: '' })).not.toThrow();
    expect(() => loadConfig({
      ...validEnvironment,
      BACKUP_TEMP_ROOT: '/var/backups/servora-med/br-workspaces',
      BACKUP_FILES_ROOT: '/srv/servora-med/files',
    })).not.toThrow();
  });

  it('keeps BR4 R2 configuration optional, validated-if-present, and secret-safe', () => {
    expect(loadConfig(validEnvironment).backupR2).toEqual({
      accountId: null, accessKeyId: null, secretAccessKey: null, bucket: null, bucketAlias: null, instanceId: null,
    });
    const configured = loadConfig({
      ...validEnvironment,
      BACKUP_R2_ACCOUNT_ID: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
      BACKUP_R2_ACCESS_KEY_ID: 'test-access-key-id',
      BACKUP_R2_SECRET_ACCESS_KEY: 'test-secret',
      BACKUP_R2_BUCKET: 'servora-med-backups',
      BACKUP_R2_BUCKET_ALIAS: 'Servora Backup Bucket',
      BACKUP_INSTANCE_ID: 'b7f3e2a1-9c4d-4e5f-8a6b-2d1c0b9a8e7f',
    }).backupR2;
    expect(configured).toEqual({
      accountId: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
      accessKeyId: 'test-access-key-id',
      secretAccessKey: 'test-secret',
      bucket: 'servora-med-backups',
      bucketAlias: 'Servora Backup Bucket',
      instanceId: 'b7f3e2a1-9c4d-4e5f-8a6b-2d1c0b9a8e7f',
    });
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_ACCOUNT_ID: 'not-hex' }))
      .toThrow('BACKUP_R2_ACCOUNT_ID is not a valid value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_BUCKET: 'Invalid_Bucket!' }))
      .toThrow('BACKUP_R2_BUCKET is not a valid value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_BUCKET: 'servora.backups' }))
      .toThrow('BACKUP_R2_BUCKET is not a valid value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_BUCKET: 'ab' }))
      .toThrow('BACKUP_R2_BUCKET is not a valid value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_ACCOUNT_ID: ` ${'a'.repeat(32)}` }))
      .toThrow('BACKUP_R2_ACCOUNT_ID is not a valid value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_INSTANCE_ID: '../etc' }))
      .toThrow('BACKUP_INSTANCE_ID must be an opaque identifier');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_INSTANCE_ID: 'has space' }))
      .toThrow('BACKUP_INSTANCE_ID must be an opaque identifier');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_INSTANCE_ID: ' padded-id ' }))
      .toThrow('BACKUP_INSTANCE_ID must be an opaque identifier');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_SECRET_ACCESS_KEY: 'line1\nline2' }))
      .toThrow('BACKUP_R2_SECRET_ACCESS_KEY must be a single-line credential value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_SECRET_ACCESS_KEY: ' padded-secret ' }))
      .toThrow('BACKUP_R2_SECRET_ACCESS_KEY must be a single-line credential value');
    expect(() => loadConfig({ ...validEnvironment, BACKUP_R2_BUCKET_ALIAS: 'unsafe\ttab' }))
      .toThrow('BACKUP_R2_BUCKET_ALIAS must be a safe display label');
    // Only the six safe fields exist on the config surface.
    expect(Object.keys(loadConfig(validEnvironment).backupR2).sort()).toEqual(
      ['accessKeyId', 'accountId', 'bucket', 'bucketAlias', 'instanceId', 'secretAccessKey'],
    );
  });

  it('keeps the BR3 encryption recipient optional and public-only', () => {
    expect(loadConfig(validEnvironment).backupEncryption).toEqual({ recipient: null });
    expect(loadConfig({ ...validEnvironment, BACKUP_ENCRYPTION_RECIPIENT: '' }).backupEncryption)
      .toEqual({ recipient: null });
    expect(loadConfig({ ...validEnvironment, BACKUP_ENCRYPTION_RECIPIENT: '  age1pq1qpzry9x8  ' }).backupEncryption)
      .toEqual({ recipient: 'age1pq1qpzry9x8' });
    expect(() => loadConfig({
      ...validEnvironment,
      BACKUP_ENCRYPTION_RECIPIENT: 'age1pq1first\nAGE-SECRET-KEY-PQ-1SECOND',
    })).toThrow('BACKUP_ENCRYPTION_RECIPIENT must be a single-line recipient value');
    // The config surface owns exactly one public field — no private identity
    // path may ever appear here (BR3 key custody contract).
    expect(Object.keys(loadConfig(validEnvironment).backupEncryption)).toEqual(['recipient']);
  });

  it.each([undefined, '', 'false'])(
    'keeps Web Push disabled for %s without requiring VAPID values',
    (value) => {
      expect(loadConfig({
        ...validEnvironment,
        WEB_PUSH_ENABLED: value,
      }).webPush).toEqual({
        enabled: false,
        vapidSubject: null,
        vapidPublicKey: null,
        vapidPrivateKey: null,
      });
    },
  );

  it.each(['TRUE', '1', 'yes', 'enabled'])(
    'rejects invalid Web Push value %s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        WEB_PUSH_ENABLED: value,
      })).toThrow('WEB_PUSH_ENABLED must be true or false');
    },
  );

  it('enables Web Push with a valid, compatible VAPID configuration', () => {
    expect(loadConfig({
      ...validEnvironment,
      ...validWebPushEnvironment,
    }).webPush).toEqual({
      enabled: true,
      vapidSubject: validWebPushEnvironment.WEB_PUSH_VAPID_SUBJECT,
      vapidPublicKey: validWebPushEnvironment.WEB_PUSH_VAPID_PUBLIC_KEY,
      vapidPrivateKey: validWebPushEnvironment.WEB_PUSH_VAPID_PRIVATE_KEY,
    });
  });

  it.each([
    ['WEB_PUSH_VAPID_SUBJECT', 'WEB_PUSH_VAPID_SUBJECT'],
    ['WEB_PUSH_VAPID_PUBLIC_KEY', 'WEB_PUSH_VAPID_PUBLIC_KEY'],
    ['WEB_PUSH_VAPID_PRIVATE_KEY', 'WEB_PUSH_VAPID_PRIVATE_KEY'],
  ] as const)(
    'requires %s when Web Push is enabled',
    (key, label) => {
      expect(() => loadConfig({
        ...validEnvironment,
        ...validWebPushEnvironment,
        [key]: '',
      })).toThrow(`${label} is required when WEB_PUSH_ENABLED=true`);
    },
  );

  it.each([
    'mailto:not-an-address',
    'http://example.com/push',
    'https://localhost/push',
    'https://127.0.0.1/push',
    'not-a-contact',
  ])('rejects malformed Web Push VAPID subject %s', (subject) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...validWebPushEnvironment,
      WEB_PUSH_VAPID_SUBJECT: subject,
    })).toThrow('WEB_PUSH_VAPID_SUBJECT must be a public https URL or mailto address');
  });

  it.each([
    ['WEB_PUSH_VAPID_PUBLIC_KEY', 'not-base64url'],
    ['WEB_PUSH_VAPID_PUBLIC_KEY', 'YQ=='],
    ['WEB_PUSH_VAPID_PRIVATE_KEY', 'not-base64url'],
    ['WEB_PUSH_VAPID_PRIVATE_KEY', 'YQ=='],
  ] as const)('rejects malformed %s', (key, value) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...validWebPushEnvironment,
      [key]: value,
    })).toThrow(`${key} must be a URL-safe Base64 P-256 key`);
  });

  it('rejects mutually incompatible VAPID keys', () => {
    const otherPrivateKey = Buffer.alloc(32, 0);
    otherPrivateKey[31] = 2;

    expect(() => loadConfig({
      ...validEnvironment,
      ...validWebPushEnvironment,
      WEB_PUSH_VAPID_PRIVATE_KEY: otherPrivateKey.toString('base64url'),
    })).toThrow('WEB_PUSH_VAPID_PUBLIC_KEY and WEB_PUSH_VAPID_PRIVATE_KEY must be compatible');
  });

  it('enables action-scoped geolocation only for exact true', () => {
    expect(loadConfig({
      ...validEnvironment,
      ACTION_SCOPED_GEOLOCATION_ENABLED: 'true',
      REVERSE_GEOCODER_PROVIDER: 'google',
      GOOGLE_GEOCODING_API_KEY: 'test-not-a-real-key',
    }).actionScopedGeolocationEnabled).toBe(true);
  });

  it.each([undefined, '', 'false'])(
    'keeps action-scoped geolocation disabled for %s',
    (value) => {
      expect(loadConfig({
        ...validEnvironment,
        ACTION_SCOPED_GEOLOCATION_ENABLED: value,
      }).actionScopedGeolocationEnabled).toBe(false);
    },
  );

  it.each(['TRUE', '1', 'yes', 'enabled'])(
    'rejects invalid action-scoped geolocation value %s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        ACTION_SCOPED_GEOLOCATION_ENABLED: value,
      })).toThrow('ACTION_SCOPED_GEOLOCATION_ENABLED must be true or false');
    },
  );

  const completeGoogleGeolocation = {
    ACTION_SCOPED_GEOLOCATION_ENABLED: 'true',
    REVERSE_GEOCODER_PROVIDER: 'google',
    GOOGLE_GEOCODING_API_KEY: 'test-not-a-real-key',
    REVERSE_GEOCODER_TIMEOUT_MS: '2000',
    GEOCODING_USER_DAILY_LIMIT: '15',
    GEOCODING_ORG_DAILY_LIMIT: '250',
    GEOCODING_GLOBAL_MONTHLY_LIMIT: '8000',
  } as const;

  it('accepts enabled geolocation with a complete Google provider configuration', () => {
    const config = loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
    });
    expect(config.actionScopedGeolocationEnabled).toBe(true);
    expect(config.reverseGeocoderProvider).toBe('google');
    expect(config.googleGeocodingApiKey).toBe('test-not-a-real-key');
    expect(config.reverseGeocoderTimeoutMs).toBe(2000);
    expect(config.geocodingUserDailyLimit).toBe(15);
    expect(config.geocodingOrganizationDailyLimit).toBe(250);
    expect(config.geocodingGlobalMonthlyLimit).toBe(8000);
  });

  it('does not require Google config when geolocation is disabled', () => {
    const config = loadConfig({
      ...validEnvironment,
      ACTION_SCOPED_GEOLOCATION_ENABLED: 'false',
      GOOGLE_GEOCODING_API_KEY: 'ignored-when-disabled',
    });
    expect(config.actionScopedGeolocationEnabled).toBe(false);
    expect(config.reverseGeocoderProvider).toBeNull();
    expect(config.googleGeocodingApiKey).toBeNull();
  });

  it('requires REVERSE_GEOCODER_PROVIDER when geolocation is enabled', () => {
    expect(() => loadConfig({
      ...validEnvironment,
      ACTION_SCOPED_GEOLOCATION_ENABLED: 'true',
      GOOGLE_GEOCODING_API_KEY: 'test-not-a-real-key',
    })).toThrow(
      'REVERSE_GEOCODER_PROVIDER is required when ACTION_SCOPED_GEOLOCATION_ENABLED=true',
    );
  });

  it('rejects an unsupported reverse geocoder provider', () => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      REVERSE_GEOCODER_PROVIDER: 'mapbox',
    })).toThrow('REVERSE_GEOCODER_PROVIDER must be google');
  });

  it.each(['', '   '])('rejects blank Google geocoding API key %j', (key) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      GOOGLE_GEOCODING_API_KEY: key,
    })).toThrow(
      'GOOGLE_GEOCODING_API_KEY is required when ACTION_SCOPED_GEOLOCATION_ENABLED=true',
    );
  });

  it('rejects missing Google geocoding API key when enabled', () => {
    const { GOOGLE_GEOCODING_API_KEY: _omit, ...without } = completeGoogleGeolocation;
    expect(() => loadConfig({
      ...validEnvironment,
      ...without,
    })).toThrow(
      'GOOGLE_GEOCODING_API_KEY is required when ACTION_SCOPED_GEOLOCATION_ENABLED=true',
    );
  });

  it.each(['499', '5001', 'abc', '0'])(
    'rejects invalid reverse geocoder timeout %s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        ...completeGoogleGeolocation,
        REVERSE_GEOCODER_TIMEOUT_MS: value,
      })).toThrow('REVERSE_GEOCODER_TIMEOUT_MS must be an integer between 500 and 5000');
    },
  );

  it.each(['0', '101', 'x'])('rejects invalid user daily limit %s', (value) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      GEOCODING_USER_DAILY_LIMIT: value,
    })).toThrow('GEOCODING_USER_DAILY_LIMIT must be an integer between 1 and 100');
  });

  it.each(['0', '2001'])('rejects invalid organization daily limit %s', (value) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      GEOCODING_ORG_DAILY_LIMIT: value,
    })).toThrow('GEOCODING_ORG_DAILY_LIMIT must be an integer between 1 and 2000');
  });

  it.each(['0', '9001', '10000'])('rejects invalid global monthly limit %s', (value) => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      GEOCODING_GLOBAL_MONTHLY_LIMIT: value,
    })).toThrow('GEOCODING_GLOBAL_MONTHLY_LIMIT must be an integer between 1 and 9000');
  });

  it('rejects user daily limit greater than organization daily limit', () => {
    expect(() => loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      GEOCODING_USER_DAILY_LIMIT: '20',
      GEOCODING_ORG_DAILY_LIMIT: '10',
    })).toThrow('GEOCODING_USER_DAILY_LIMIT must not exceed GEOCODING_ORG_DAILY_LIMIT');
  });

  it('defaults the Slice 2 comparison policy to 300m warning and 100m ceiling', () => {
    const config = loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
    });
    expect(config.submitLocationWarningDistanceMeters).toBe(300);
    expect(config.submitLocationMaxReliableAccuracyMeters).toBe(100);
  });

  it('treats blank Slice 2 policy values as compiled defaults', () => {
    const config = loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      SUBMIT_LOCATION_WARNING_DISTANCE_METERS: '',
      SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS: '',
    });
    expect(config.submitLocationWarningDistanceMeters).toBe(300);
    expect(config.submitLocationMaxReliableAccuracyMeters).toBe(100);
  });

  it.each(['   ', '\t '])('treats whitespace-only Slice 2 policy value %j as default', (value) => {
    const config = loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      SUBMIT_LOCATION_WARNING_DISTANCE_METERS: value,
      SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS: value,
    });
    expect(config.submitLocationWarningDistanceMeters).toBe(300);
    expect(config.submitLocationMaxReliableAccuracyMeters).toBe(100);
  });

  it('starts with geolocation disabled despite blank example-style policy values', () => {
    const config = loadConfig({
      ...validEnvironment,
      ACTION_SCOPED_GEOLOCATION_ENABLED: 'false',
      SUBMIT_LOCATION_WARNING_DISTANCE_METERS: '',
      SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS: '',
    });
    expect(config.actionScopedGeolocationEnabled).toBe(false);
    expect(config.submitLocationWarningDistanceMeters).toBe(300);
    expect(config.submitLocationMaxReliableAccuracyMeters).toBe(100);
  });

  it('accepts explicit Slice 2 comparison policy values', () => {
    const config = loadConfig({
      ...validEnvironment,
      ...completeGoogleGeolocation,
      SUBMIT_LOCATION_WARNING_DISTANCE_METERS: '500',
      SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS: '50',
    });
    expect(config.submitLocationWarningDistanceMeters).toBe(500);
    expect(config.submitLocationMaxReliableAccuracyMeters).toBe(50);
  });

  it.each(['0', '100001', '12.5', 'x'])(
    'rejects invalid submit location warning distance %s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        ...completeGoogleGeolocation,
        SUBMIT_LOCATION_WARNING_DISTANCE_METERS: value,
      })).toThrow(
        'SUBMIT_LOCATION_WARNING_DISTANCE_METERS must be an integer between 1 and 100000',
      );
    },
  );

  it.each(['0', '10001', '12.5', 'x'])(
    'rejects invalid submit location reliability ceiling %s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        ...completeGoogleGeolocation,
        SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS: value,
      })).toThrow(
        'SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS must be an integer between 1 and 10000',
      );
    },
  );

  it('config error messages never include the API key value', () => {
    const secret = 'super-secret-key-value-never-echo';
    try {
      loadConfig({
        ...validEnvironment,
        ...completeGoogleGeolocation,
        GOOGLE_GEOCODING_API_KEY: secret,
        GEOCODING_GLOBAL_MONTHLY_LIMIT: '10000',
      });
      expect.unreachable('expected config validation to throw');
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });

  it('accepts production loopback host with https CORS and trusted proxy', () => {
    expect(loadConfig(productionBase)).toMatchObject({
      nodeEnv: 'production',
      host: '127.0.0.1',
      corsOrigin: 'https://app.example.com',
      trustedProxy: 'loopback',
      healthSchemaVersion: '007_sales_meeting',
      releaseSha: '6325e44bf774d2cb0de2c4cd27ba93443b57d4c0',
    });
  });

  it('requires HEALTH_SCHEMA_VERSION in production', () => {
    const { HEALTH_SCHEMA_VERSION: _omit, ...without } = productionBase;
    expect(() => loadConfig(without)).toThrow(
      'HEALTH_SCHEMA_VERSION is required in production',
    );
  });

  it('requires an exact SERVORA_RELEASE_SHA in production', () => {
    const { SERVORA_RELEASE_SHA: _omit, ...without } = productionBase;
    expect(() => loadConfig(without)).toThrow(
      'SERVORA_RELEASE_SHA must be an exact 40-character lowercase Git SHA in production',
    );
    for (const sha of ['6325e44', 'xyz', '  ']) {
      expect(() => loadConfig({ ...productionBase, SERVORA_RELEASE_SHA: sha })).toThrow(
        'SERVORA_RELEASE_SHA must be an exact 40-character lowercase Git SHA in production',
      );
    }
  });

  it('normalizes the production release SHA deterministically', () => {
    expect(loadConfig({
      ...productionBase,
      SERVORA_RELEASE_SHA: '6325E44BF774D2CB0DE2C4CD27BA93443B57D4C0',
    }).releaseSha).toBe('6325e44bf774d2cb0de2c4cd27ba93443b57d4c0');
  });

  it('falls back to a dev release SHA outside production', () => {
    expect(loadConfig(validEnvironment).releaseSha).toBe('dev');
    expect(loadConfig({ ...validEnvironment, SERVORA_RELEASE_SHA: 'not-a-sha' }).releaseSha).toBe('dev');
    expect(loadConfig({
      ...validEnvironment,
      SERVORA_RELEASE_SHA: '6325e44bf774d2cb0de2c4cd27ba93443b57d4c0',
    }).releaseSha).toBe('6325e44bf774d2cb0de2c4cd27ba93443b57d4c0');
  });

  it('requires a database URL', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL is required');
  });

  it.each(['mysql://localhost/db', 'http://example.com', 'not-a-url'])(
    'rejects non-PostgreSQL database URL %s',
    (databaseUrl) => {
      expect(() => loadConfig({ DATABASE_URL: databaseUrl })).toThrow(
        'DATABASE_URL must be a postgresql:// or postgres:// URL',
      );
    },
  );

  it.each(['0', '65536', 'abc'])('rejects invalid port %s', (port) => {
    expect(() => loadConfig({ ...validEnvironment, PORT: port })).toThrow(
      'PORT must be an integer between 1 and 65535',
    );
  });

  it('rejects an unsupported environment', () => {
    expect(() => loadConfig({ ...validEnvironment, NODE_ENV: 'preview' })).toThrow(
      'NODE_ENV must be development, test, or production',
    );
  });

  it('requires an explicit CORS origin in production', () => {
    expect(() => loadConfig({
      ...validEnvironment,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      TRUSTED_PROXY: 'loopback',
    })).toThrow('CORS_ORIGIN is required in production');
  });

  it('rejects http CORS origin in production', () => {
    expect(() => loadConfig({
      ...productionBase,
      CORS_ORIGIN: 'http://app.example.com',
    })).toThrow('CORS_ORIGIN must use https in production');
  });

  it.each(['*', 'https://med.example.com/path', 'not-a-url'])(
    'rejects unsafe CORS origin %s',
    (corsOrigin) => {
      expect(() => loadConfig({ ...validEnvironment, CORS_ORIGIN: corsOrigin })).toThrow(
        'CORS_ORIGIN must be one http or https origin without a path',
      );
    },
  );

  it.each(['0.0.0.0', '192.168.1.10', '::'])(
    'rejects non-loopback production host %s',
    (host) => {
      expect(() => loadConfig({ ...productionBase, HOST: host })).toThrow(
        'HOST must be 127.0.0.1 or ::1 in production',
      );
    },
  );

  it.each(['verbose', 'tracee'])(
    'rejects invalid log level %s',
    (logLevel) => {
      expect(() => loadConfig({
        ...validEnvironment,
        LOG_LEVEL: logLevel,
      })).toThrow('LOG_LEVEL must be one of fatal, error, warn, info, debug, trace, silent');
    },
  );

  it('requires TRUSTED_PROXY in production', () => {
    expect(() => loadConfig({
      ...validEnvironment,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      CORS_ORIGIN: 'https://app.example.com',
      HEALTH_SCHEMA_VERSION: '007_sales_meeting',
    })).toThrow('TRUSTED_PROXY is required in production');
  });

  it.each(['true', '*', '0.0.0.0/0', '10.0.0.1'])(
    'rejects invalid TRUSTED_PROXY %s',
    (trustedProxy) => {
      expect(() => loadConfig({
        ...productionBase,
        TRUSTED_PROXY: trustedProxy,
      })).toThrow('TRUSTED_PROXY must be loopback, 127.0.0.1, or ::1');
    },
  );

  it('bounds standard sessions at seven days', () => {
    expect(loadConfig({ ...validEnvironment, SESSION_TTL_SECONDS: '604800' }).sessionTtlSeconds).toBe(604800);
    for (const value of ['0', '604801']) {
      expect(() => loadConfig({ ...validEnvironment, SESSION_TTL_SECONDS: value })).toThrow('SESSION_TTL_SECONDS');
    }
  });

  it.each([
    ['LOGIN_RATE_LIMIT_MAX', '-1'],
    ['RATE_LIMIT_WINDOW_MS', 'abc'],
    ['JOB_CARD_LIFECYCLE_INTENT_TTL_MS', '0'],
  ])('rejects invalid positive integer %s=%s', (name, value) => {
    expect(() => loadConfig({ ...validEnvironment, [name]: value })).toThrow(
      `${name} must be a positive integer`,
    );
  });

  it('parses the lifecycle intent TTL', () => {
    expect(loadConfig({
      ...validEnvironment,
      JOB_CARD_LIFECYCLE_INTENT_TTL_MS: '90000',
    })).toMatchObject({ lifecycleIntentTtlMs: 90000 });
    expect(loadConfig({ ...validEnvironment })).toMatchObject({ lifecycleIntentTtlMs: 60000 });
  });

  it('parses the calendar capability and bounded reminder lead', () => {
    expect(loadConfig({
      ...validEnvironment,
      CALENDAR_ENABLED: 'true',
      CALENDAR_REMINDER_LEAD_MINUTES: '45',
    })).toMatchObject({
      capabilities: { calendar: true },
      calendarReminderLeadMinutes: 45,
    });
  });

  it.each(['4', '1441', '1.5', 'soon'])(
    'rejects invalid CALENDAR_REMINDER_LEAD_MINUTES=%s',
    (value) => {
      expect(() => loadConfig({
        ...validEnvironment,
        CALENDAR_REMINDER_LEAD_MINUTES: value,
      })).toThrow(
        'CALENDAR_REMINDER_LEAD_MINUTES must be an integer between 5 and 1440',
      );
    },
  );

  it('ignores a legacy DEMO_DATA_CREATION_ENABLED value without reading or validating it', () => {
    for (const value of ['true', 'false', '', 'yes', '1']) {
      const config = loadConfig({ ...validEnvironment, DEMO_DATA_CREATION_ENABLED: value });
      expect(config).not.toHaveProperty('demoDataCreationEnabled');
      expect(config.capabilities).not.toHaveProperty('demoDatasetCreation');
    }
  });
});
